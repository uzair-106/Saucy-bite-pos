const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

// Trigger near-instant background push + immediate local SSE broadcast (for Desktop <-> Mobile LAN sync)
router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        try {
          const syncService = require('../services/syncService');
          syncService.notifyDataMutation('orders');
          syncService.emit('sync-pulled', { pulled: 1, tables: ['orders', 'transactions'], source: 'local-lan' });
        } catch (_) {}
      }
    });
  }
  next();
});

// Helper to deduct stock based on recipe (FIFO) and stock deduction policies
async function deductStock(orderId, client) {
  // 1. Prevent duplicate stock deductions for the same order
  const existingUsage = await client.query(
    'SELECT id FROM order_item_usage WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1) LIMIT 1',
    [orderId]
  );
  if (existingUsage.rows.length > 0) {
    return; // Already deducted for this order
  }

  // 2. Fetch stock deduction policy from system_settings
  const settingRes = await client.query(
    "SELECT value FROM system_settings WHERE key = 'stock_deduction_settings'"
  );
  const settingVal = settingRes.rows[0]?.value;
  const policy = (typeof settingVal === 'object' && settingVal !== null ? settingVal.policy : settingVal) || 'protect_negative';

  // Option 1: Disable Automatic Stock Deduction
  if (policy === 'disabled') {
    return;
  }

  // 3. Get all items in this order
  const orderItems = await client.query('SELECT id, item_id, item_name, qty FROM order_items WHERE order_id = $1', [orderId]);
  if (orderItems.rows.length === 0) return;

  // Calculate required ingredients
  // Structure: Map of stock_id -> { stock_id, totalNeeded, details: [{ order_item_id, neededQty }] }
  const stockRequirements = new Map();

  for (const item of orderItems.rows) {
    if (!item.item_id) continue;

    // Check item-wise stock deduction policy
    if (policy === 'custom_item_wise') {
      const itemCheck = await client.query('SELECT COALESCE(deduct_stock, true) as deduct_stock FROM items WHERE id = $1', [item.item_id]);
      if (itemCheck.rows.length > 0 && !itemCheck.rows[0].deduct_stock) {
        continue; // Skip this menu item
      }
    }

    // Extract size label if present, e.g. "Pizza (S)" -> "S"
    const sizeMatch = item.item_name ? item.item_name.match(/\(([^)]+)\)$/) : null;
    const sizeLabel = sizeMatch ? sizeMatch[1].trim() : null;

    // Fetch recipes for this item
    const recipeQuery = await client.query(
      `SELECT r.id, r.stock_id, r.quantity_used, r.size_label, 
              COALESCE(r.deduct_stock, true) as deduct_stock,
              COALESCE(s.enable_auto_deduct, true) as enable_auto_deduct
       FROM recipes r
       JOIN stock s ON r.stock_id = s.id
       WHERE r.item_id = $1`,
      [item.item_id]
    );

    // Filter matching ingredients by size
    const applicable = recipeQuery.rows.filter(r => {
      // Exclude items where auto stock deduction is disabled
      if (r.enable_auto_deduct === false) {
        return false;
      }
      // In custom_item_wise, check ingredient level toggle
      if (policy === 'custom_item_wise' && !r.deduct_stock) {
        return false;
      }
      if (sizeLabel && r.size_label) {
        return r.size_label.toLowerCase() === sizeLabel.toLowerCase();
      }
      return !r.size_label; // All Sizes
    });

    for (const ing of applicable) {
      const needed = parseFloat(ing.quantity_used) * parseFloat(item.qty);
      if (needed <= 0) continue;

      if (!stockRequirements.has(ing.stock_id)) {
        stockRequirements.set(ing.stock_id, {
          stock_id: ing.stock_id,
          totalNeeded: 0,
          details: []
        });
      }
      const req = stockRequirements.get(ing.stock_id);
      req.totalNeeded += needed;
      req.details.push({
        order_item_id: item.id,
        neededQty: needed
      });
    }
  }

  if (stockRequirements.size === 0) return;

  // Option 2: Enable Stock Deduction & Prevent Negative Stock
  if (policy === 'protect_negative') {
    for (const [stock_id, req] of stockRequirements.entries()) {
      const stockRes = await client.query(
        'SELECT id, name, quantity, unit FROM stock WHERE id = $1 FOR UPDATE',
        [stock_id]
      );
      if (stockRes.rows.length === 0) continue;

      const stockItem = stockRes.rows[0];
      const available = parseFloat(stockItem.quantity) || 0;
      if (available < req.totalNeeded) {
        const error = new Error(
          `Insufficient stock for "${stockItem.name}". Required: ${req.totalNeeded.toFixed(3)} ${stockItem.unit}, Available: ${available.toFixed(3)} ${stockItem.unit}. Order blocked by stock protection policy.`
        );
        error.statusCode = 400;
        throw error;
      }
    }
  }

  // Execute the deduction (for Option 2, Option 3, and Option 4)
  for (const [stock_id, req] of stockRequirements.entries()) {
    // 1. FIFO: find oldest batches with remaining stock
    const batches = await client.query(
      'SELECT id, remaining_quantity, price_per_unit FROM stock_history WHERE stock_id = $1 AND remaining_quantity > 0 ORDER BY created_at ASC FOR UPDATE',
      [stock_id]
    );

    let batchIdx = 0;
    for (const det of req.details) {
      let neededForDetail = det.neededQty;

      while (neededForDetail > 0 && batchIdx < batches.rows.length) {
        const batch = batches.rows[batchIdx];
        const batchRemaining = parseFloat(batch.remaining_quantity) || 0;
        if (batchRemaining <= 0) {
          batchIdx++;
          continue;
        }

        const take = Math.min(neededForDetail, batchRemaining);
        batch.remaining_quantity -= take;
        neededForDetail -= take;

        await client.query(
          'UPDATE stock_history SET remaining_quantity = remaining_quantity - $1 WHERE id = $2',
          [take, batch.id]
        );

        await client.query(
          'INSERT INTO order_item_usage (id, order_item_id, stock_history_id, quantity_used, cost_at_time, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())',
          [crypto.randomUUID(), det.order_item_id, batch.id, take, batch.price_per_unit]
        );

        if (batch.remaining_quantity <= 0) {
          batchIdx++;
        }
      }

      // If more is needed than available batches (e.g. under allow_negative policy), record usage with latest batch or null
      if (neededForDetail > 0) {
        const latestBatch = batches.rows[batches.rows.length - 1];
        const costAtTime = latestBatch ? latestBatch.price_per_unit : 0;
        await client.query(
          'INSERT INTO order_item_usage (id, order_item_id, stock_history_id, quantity_used, cost_at_time, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())',
          [crypto.randomUUID(), det.order_item_id, latestBatch ? latestBatch.id : null, neededForDetail, costAtTime]
        );
      }
    }

    // 2. Update aggregate stock quantity
    const stockUpdate = await client.query(
      'UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE id = $2 RETURNING quantity, low_stock_threshold',
      [req.totalNeeded, stock_id]
    );

    if (stockUpdate.rows.length > 0) {
      const { quantity, low_stock_threshold } = stockUpdate.rows[0];
      const currentQty = parseFloat(quantity) || 0;
      const threshold = parseFloat(low_stock_threshold) || 0;

      if (currentQty <= threshold && threshold > 0) {
        await client.query(
          'UPDATE stock SET low_stock_at = COALESCE(low_stock_at, NOW()), is_dismissed = false WHERE id = $1',
          [stock_id]
        );
      }
    }
  }
}

// Helper to return stock based on usage records (for reversals)
async function returnStock(orderId, client) {
  // Find all usage records for this order
  const usages = await client.query(`
    SELECT ou.*, oi.order_id 
    FROM order_item_usage ou
    JOIN order_items oi ON ou.order_item_id = oi.id
    WHERE oi.order_id = $1
  `, [orderId]);

  for (const usage of usages.rows) {
    // Restore batch
    if (usage.stock_history_id) {
      await client.query(
        'UPDATE stock_history SET remaining_quantity = remaining_quantity + $1 WHERE id = $2',
        [usage.quantity_used, usage.stock_history_id]
      );

      // Get stock_id for aggregate update
      const batch = await client.query('SELECT stock_id FROM stock_history WHERE id = $1', [usage.stock_history_id]);
      if (batch.rows.length > 0) {
        const stockId = batch.rows[0].stock_id;
        await client.query(
          'UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE id = $2',
          [usage.quantity_used, stockId]
        );
      }
    }
  }

  // Delete usage records
  await client.query('DELETE FROM order_item_usage WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)', [orderId]);
}

// POST create order atomically
router.post('/', authenticateToken, async (req, res) => {
  const { 
    items, subtotal, tax, grand_total, payment_method, customer_name, 
    customer_phone, customer_address, discount, client_order_id, 
    order_type, table_number, order_taker, delivery_boy, order_note,
    khata_customer_id, discount_details
  } = req.body;

  // Khata Payment Validation: Must select an active Khata customer
  if (payment_method === 'Khata' && !khata_customer_id) {
    return res.status(400).json({ error: 'Please select a registered Khata customer to confirm a Khata order.' });
  }

  // Strict Discount & Order Amount Security Validation
  const numDiscount = parseFloat(discount) || 0;
  const numSubtotal = parseFloat(subtotal) || 0;
  const numTax = parseFloat(tax) || 0;

  if (numDiscount < 0) {
    return res.status(400).json({ error: 'Discount amount cannot be negative.' });
  }

  if (numDiscount > numSubtotal) {
    return res.status(400).json({ 
      error: `Invalid discount! Discount amount (${numDiscount}) cannot exceed order subtotal (${numSubtotal}).` 
    });
  }

  if ((numSubtotal + numTax - numDiscount) < 0 || parseFloat(grand_total) < 0) {
    return res.status(400).json({ error: 'Total payable amount cannot be negative.' });
  }

  const client = await pool.connect();
  try {
    // Idempotency check: If client_order_id exists, return existing order
    if (client_order_id) {
       const existing = await client.query('SELECT * FROM orders WHERE client_order_id = $1', [client_order_id]);
       if (existing.rows.length > 0) {
         console.log('--- Duplicate Order Detected ---', client_order_id);
         return res.status(200).json({ success: true, order: existing.rows[0], duplicated: true });
       }
    }

    await client.query('BEGIN');

    const status = req.body.status || (payment_method === 'Hold' ? 'Hold' : 'Completed');

    // Fetch system slip settings
    let enableSlip = true;
    let customNext = null;
    let fullPosSettings = null;
    try {
      const settingRes = await client.query("SELECT value FROM system_settings WHERE key = 'pos_discount'");
      if (settingRes.rows.length > 0 && settingRes.rows[0].value) {
        fullPosSettings = settingRes.rows[0].value;
        if (fullPosSettings.enableSlipNumber === false) {
          enableSlip = false;
        }
        if (fullPosSettings.nextSlipNumber !== undefined && fullPosSettings.nextSlipNumber !== null && fullPosSettings.nextSlipNumber !== '') {
          const parsed = parseInt(fullPosSettings.nextSlipNumber, 10);
          if (!isNaN(parsed) && parsed > 0) {
            customNext = parsed;
          }
        }
      }
    } catch (setErr) {
      console.warn('Could not read pos_discount settings for slip number:', setErr.message);
    }

    const orderSource = process.env.ELECTRON_DESKTOP === 'true' ? 'D' : 'W';
    const orderId = crypto.randomUUID();

    let slipNumber = null;
    let orderNumber = null;
    if (enableSlip) {
      if (customNext !== null) {
        slipNumber = customNext;
        try {
          const updatedSettings = { ...fullPosSettings, nextSlipNumber: customNext + 1 };
          await client.query(
            `UPDATE system_settings SET value = $1, updated_at = NOW() WHERE key = 'pos_discount'`,
            [JSON.stringify(updatedSettings)]
          );
        } catch (updErr) {
          console.warn('Could not auto-increment nextSlipNumber in system_settings:', updErr.message);
        }
      } else {
        // Calculate resetting sequential number per source (-D for Desktop, -W for Web) based on last daily closing
        const closingResult = await client.query('SELECT MAX(created_at) as last_closing FROM daily_closings');
        const lastClosing = closingResult.rows[0]?.last_closing;

        let slipQuery = `
          SELECT COALESCE(MAX(NULLIF(regexp_replace(order_number, '-[WD]$', ''), '')::int), COALESCE(MAX(slip_number), 0)) + 1 AS next_slip
          FROM orders
          WHERE (order_number LIKE '%-' || $1 OR order_number IS NULL)
        `;
        const queryParams = [orderSource];
        if (lastClosing) {
          slipQuery += ` AND created_at > $2`;
          queryParams.push(lastClosing);
        } else {
          slipQuery += ` AND created_at >= CURRENT_DATE`;
        }
        const slipResult = await client.query(slipQuery, queryParams);
        slipNumber = slipResult.rows[0]?.next_slip || 1;
      }
      orderNumber = `${slipNumber}-${orderSource}`;
    } else {
      // Even if slip numbering is disabled, assign a conflict-free sequential order_number
      const seqRes = await client.query(
        `SELECT COALESCE(MAX(NULLIF(regexp_replace(order_number, '-[WD]$', ''), '')::int), 0) + 1 AS next_num
         FROM orders WHERE order_number LIKE '%-' || $1`,
        [orderSource]
      );
      orderNumber = `${seqRes.rows[0]?.next_num || 1}-${orderSource}`;
    }

    // Insert order with UUID id, conflict-free order_number (-W / -D), khata_customer_id and discount_details
    const orderResult = await client.query(
      `INSERT INTO orders (
        id, subtotal, tax, grand_total, status, customer_name, customer_phone, 
        customer_address, discount, client_order_id, cancel_requested, cancel_reason, 
        slip_number, order_number, order_source, is_edited, order_type, table_number, order_taker, delivery_boy, 
        order_note, khata_customer_id, discount_details, updated_at
      ) 
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, NULL, $11, $12, $13, FALSE, $14, $15, $16, $17, $18, $19, $20, NOW()) 
      RETURNING *`,
      [
        orderId, subtotal, tax, grand_total, status, customer_name || null, customer_phone || null, 
        customer_address || null, discount || 0, client_order_id || null, slipNumber, orderNumber, orderSource,
        order_type || 'Delivery / Takeaway', table_number || null, order_taker || null, 
        delivery_boy || null, order_note || null, khata_customer_id ? parseInt(khata_customer_id) : null,
        discount_details ? JSON.stringify(discount_details) : '{}'
      ]
    );
    const order = orderResult.rows[0];

    // Insert order items (ensure item_id exists in local items table to prevent FK errors)
    for (const item of items) {
      let validItemId = item.id || null;
      if (validItemId !== null) {
        const itemCheck = await client.query('SELECT id FROM items WHERE id = $1', [validItemId]);
        if (itemCheck.rows.length === 0) {
          validItemId = null;
        }
      }
      await client.query(
        `INSERT INTO order_items (id, order_id, item_id, item_name, qty, unit_price, updated_at) 
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [crypto.randomUUID(), order.id, validItemId, item.name, item.qty, item.price]
      );
    }

    // Insert transaction
    await client.query(
      `INSERT INTO transactions (id, order_id, payment_method, amount, updated_at) 
       VALUES ($1, $2, $3, $4, NOW())`,
      [crypto.randomUUID(), order.id, payment_method || 'Cash', grand_total]
    );

    // If Khata: Update customer account and record credit transaction
    if (payment_method === 'Khata' && khata_customer_id) {
      const custLock = await client.query('SELECT * FROM khata_customers WHERE id = $1 FOR UPDATE', [khata_customer_id]);
      if (custLock.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Selected Khata customer not found.' });
      }
      const cust = custLock.rows[0];
      const newBalance = (parseFloat(cust.balance) || 0) + parseFloat(grand_total);
      const newCredit = (parseFloat(cust.total_credit) || 0) + parseFloat(grand_total);

      await client.query(
        'UPDATE khata_customers SET balance = $1, total_credit = $2, updated_at = NOW() WHERE id = $3',
        [newBalance, newCredit, khata_customer_id]
      );

      await client.query(`
        INSERT INTO khata_transactions (
          id, customer_id, order_id, type, amount, balance_after, payment_method, notes, recorded_by, updated_at
        )
        VALUES ($1, $2, $3, 'Credit', $4, $5, 'Khata', $6, $7, NOW())
      `, [
        crypto.randomUUID(),
        khata_customer_id,
        order.id,
        parseFloat(grand_total),
        newBalance,
        `Order #${orderNumber || slipNumber || order.id}`,
        req.user?.username || 'Staff'
      ]);
    }

    // Deduct stock if order is Completed
    if (status === 'Completed') {
      await deductStock(order.id, client);
    }

    await client.query('COMMIT');

    const syncService = require('../services/syncService');
    const appMode = syncService.config?.appMode || (syncService.isOnlineSyncEnabled() ? 'live_system' : 'desktop_only');
    let synced = false;
    let syncPending = false;

    if (appMode === 'live_system' && syncService.isOnlineSyncEnabled()) {
      const syncResult = await Promise.race([
        syncService.syncSingleOrderNow(order.id),
        new Promise((resolve) => setTimeout(() => resolve({ synced: false }), 2500))
      ]);
      synced = Boolean(syncResult?.synced);
      syncPending = !synced;
    }

    res.status(201).json({ success: true, order, appMode, synced, syncPending });
  } catch (err) {
    console.error('❌ Order insertion failed:', err);
    await client.query('ROLLBACK');
    
    if (err.code === '23505' && err.constraint === 'orders_client_order_id_key' && client_order_id) {
      console.log('--- Recovered Race Condition Duplicate ---', client_order_id);
      const existing = await pool.query('SELECT * FROM orders WHERE client_order_id = $1', [client_order_id]);
      if (existing.rows.length > 0) {
        return res.status(200).json({ success: true, order: existing.rows[0], duplicated: true });
      }
    }
    
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// GET all orders with pagination
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { status, limit = 50, cancel_requested } = req.query;
    let query = 'SELECT * FROM orders WHERE 1=1';
    const params = [];

    if (status) {
      params.push(status);
      query += ` AND status = $${params.length}`;
    }
    
    if (cancel_requested === 'true') {
      query += ` AND cancel_requested = TRUE`;
    }

    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await pool.query(query, params);

    if (result.rows.length > 0) {
      const orderIds = result.rows.map(r => r.id);
      const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = ANY($1::uuid[])', [orderIds]);
      const itemsByOrder = {};
      itemsResult.rows.forEach(item => {
        if (!itemsByOrder[item.order_id]) itemsByOrder[item.order_id] = [];
        itemsByOrder[item.order_id].push(item);
      });
      result.rows.forEach(order => {
        order.items = itemsByOrder[order.id] || [];
      });
    }

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET delayed orders (> 30 minutes) for Takeaway & Delivery orders only
router.get('/delayed-alerts', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, slip_number, order_type, customer_name, customer_phone, grand_total, status, created_at,
             ROUND(EXTRACT(EPOCH FROM (NOW() - created_at)) / 60)::int AS elapsed_minutes
      FROM orders
      WHERE status = 'Hold'
        AND LOWER(TRIM(COALESCE(order_type, ''))) IN ('takeaway', 'delivery')
        AND EXTRACT(EPOCH FROM (NOW() - created_at)) >= 1800
        AND COALESCE(delay_alert_dismissed, FALSE) = FALSE
      ORDER BY created_at ASC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching delayed order alerts:', err);
    res.status(500).json({ error: 'Failed to fetch delayed order alerts' });
  }
});

// POST clear all delayed alerts
router.post('/delayed-alerts/clear', authenticateToken, async (req, res) => {
  try {
    await pool.query(`
      UPDATE orders
      SET delay_alert_dismissed = TRUE
      WHERE status = 'Hold'
        AND LOWER(TRIM(COALESCE(order_type, ''))) IN ('takeaway', 'delivery')
        AND EXTRACT(EPOCH FROM (NOW() - created_at)) >= 1800
    `);
    res.json({ success: true, message: 'All delayed alerts cleared' });
  } catch (err) {
    console.error('Error clearing delayed alerts:', err);
    res.status(500).json({ error: 'Failed to clear delayed alerts' });
  }
});

// POST clear individual delayed alert
router.post('/delayed-alerts/:id/clear', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('UPDATE orders SET delay_alert_dismissed = TRUE WHERE id = $1', [id]);
    res.json({ success: true, message: 'Delayed alert cleared' });
  } catch (err) {
    console.error('Error clearing delayed alert:', err);
    res.status(500).json({ error: 'Failed to clear delayed alert' });
  }
});

// GET order by ID with items
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    
    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [req.params.id]);
    
    res.json({
      ...orderResult.rows[0],
      items: itemsResult.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH update status
router.patch('/:id/status', authenticateToken, async (req, res) => {
  const { status } = req.body;
  try {
    const result = await pool.query(
      'UPDATE orders SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *',
      [status, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH pay held order
router.patch('/:id/pay', authenticateToken, async (req, res) => {
  const { payment_method, khata_customer_id } = req.body;
  const validMethods = ['Cash', 'Card', 'Credit', 'Online', 'Khata'];
  if (!validMethods.includes(payment_method)) {
    return res.status(400).json({ error: 'Invalid payment method' });
  }

  if (payment_method === 'Khata' && !khata_customer_id) {
    return res.status(400).json({ error: 'Please select a registered Khata customer to confirm this order.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Update order status to Completed
    const orderResult = await client.query(
      `UPDATE orders 
       SET status = 'Completed',
           khata_customer_id = COALESCE($1, khata_customer_id),
           updated_at = NOW()
       WHERE id = $2 RETURNING *`,
      [khata_customer_id ? parseInt(khata_customer_id) : null, req.params.id]
    );
    
    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }
    const order = orderResult.rows[0];
    
    // Update transaction
    await client.query(
      `UPDATE transactions SET payment_method = $1, updated_at = NOW() WHERE order_id = $2`,
      [payment_method, req.params.id]
    );

    // If Khata: update customer balance and record transaction
    const targetCustId = khata_customer_id || order.khata_customer_id;
    if (payment_method === 'Khata' && targetCustId) {
      const custLock = await client.query('SELECT * FROM khata_customers WHERE id = $1 FOR UPDATE', [targetCustId]);
      if (custLock.rows.length > 0) {
        const cust = custLock.rows[0];
        const grandTotal = parseFloat(order.grand_total) || 0;
        const newBalance = (parseFloat(cust.balance) || 0) + grandTotal;
        const newCredit = (parseFloat(cust.total_credit) || 0) + grandTotal;

        await client.query(
          'UPDATE khata_customers SET balance = $1, total_credit = $2, updated_at = NOW() WHERE id = $3',
          [newBalance, newCredit, targetCustId]
        );

        await client.query(`
          INSERT INTO khata_transactions (
            id, customer_id, order_id, type, amount, balance_after, payment_method, notes, recorded_by, updated_at
          )
          VALUES ($1, $2, $3, 'Credit', $4, $5, 'Khata', $6, $7, NOW())
        `, [
          crypto.randomUUID(),
          targetCustId,
          order.id,
          grandTotal,
          newBalance,
          `Order #${order.order_number || order.slip_number || order.id}`,
          req.user?.username || 'Staff'
        ]);
      }
    }
    
    // Deduct stock now that it's paid/completed
    await deductStock(req.params.id, client);

    await client.query('COMMIT');
    res.json({ success: true, order: orderResult.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PATCH cancel or return order
router.patch('/:id/void', authenticateToken, async (req, res) => {
  const { type, reason } = req.body;
  const updateTo = ['Cancelled', 'Returned'].includes(type) ? type : 'Cancelled';

  const client = await pool.connect();
  try {
    const orderCheck = await client.query('SELECT status FROM orders WHERE id = $1', [req.params.id]);
    if (orderCheck.rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    
    // Operators can only directly void if status is not 'Completed'
    if (req.user.role !== 'Admin' && req.user.role !== 'Developer') {
      if (orderCheck.rows[0].status === 'Completed') {
        client.release();
        return res.status(403).json({ error: 'Operators cannot directly void completed orders.'});
      }
    }

    await client.query('BEGIN');
    
    // Update order status and clear cancellation request if any
    const orderResult = await client.query(
      `UPDATE orders SET status = $1, cancel_requested = FALSE, cancel_reason = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [updateTo, reason || null, req.params.id]
    );
    
    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }
    
    // Update transaction
    await client.query(
      `UPDATE transactions SET payment_method = $1, updated_at = NOW() WHERE order_id = $2`,
      [updateTo, req.params.id]
    );
    
    // Return stock if it was previously deducted (i.e. if order was Completed)
    // Actually, safest is to check previous status or just return if it's currently Completed
    // But since this route is for voiding, we can assume it was completed.
    await returnStock(req.params.id, client);

    await client.query('COMMIT');
    res.json({ success: true, order: orderResult.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PATCH request cancellation
router.patch('/:id/request-cancel', authenticateToken, async (req, res) => {
  const { reason } = req.body;
  try {
    const orderCheck = await pool.query('SELECT status FROM orders WHERE id = $1', [req.params.id]);
    if (orderCheck.rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    
    // Only Completed orders need requests. Held ones are voided directly.
    if (orderCheck.rows[0].status !== 'Completed' && orderCheck.rows[0].status !== 'Hold') {
      return res.status(400).json({ error: 'Order cannot be requested for cancellation' });
    }

    const result = await pool.query(
      'UPDATE orders SET cancel_requested = TRUE, cancel_reason = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [reason || 'No reason provided', req.params.id]
    );
    res.json({ success: true, order: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH handle cancellation request (Admin Only)
router.patch('/:id/handle-cancel-request', authenticateToken, isAdmin, async (req, res) => {
  const { action } = req.body; // 'approve' or 'reject'
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    if (action === 'approve') {
       // Similar to void but specifically for requests
       const orderResult = await client.query(
         `UPDATE orders SET status = 'Cancelled', cancel_requested = FALSE, cancel_reason = NULL, updated_at = NOW() WHERE id = $1 RETURNING *`,
         [req.params.id]
       );
       if (orderResult.rows.length === 0) {
         await client.query('ROLLBACK');
         return res.status(404).json({ error: 'Order not found' });
       }
       await client.query(
         `UPDATE transactions SET payment_method = 'Cancelled', updated_at = NOW() WHERE order_id = $1`,
         [req.params.id]
       );
       await client.query('COMMIT');
       return res.json({ success: true, message: 'Cancellation request approved', order: orderResult.rows[0] });
    } else {
       // Reject: Just clear the request
       const result = await pool.query(
         'UPDATE orders SET cancel_requested = FALSE, cancel_reason = NULL, updated_at = NOW() WHERE id = $1 RETURNING *',
         [req.params.id]
       );
       await client.query('COMMIT');
       return res.json({ success: true, message: 'Cancellation request rejected', order: result.rows[0] });
    }
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// POST daily closing
router.post('/daily-closing', authenticateToken, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // We retain Hold orders in Hold status (they are not cancelled during daily closing)
    await client.query('INSERT INTO daily_closings DEFAULT VALUES');
    
    await client.query('COMMIT');
    res.json({ success: true, message: 'Daily closing complete.' });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// DELETE order
router.delete('/:id', authenticateToken, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Check if order exists
    const orderCheck = await client.query('SELECT status FROM orders WHERE id = $1', [req.params.id]);
    if (orderCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }

    // Delete order items first (foreign key constraint)
    await client.query('DELETE FROM order_items WHERE order_id = $1', [req.params.id]);
    
    // Delete transactions
    await client.query('DELETE FROM transactions WHERE order_id = $1', [req.params.id]);
    
    // Delete order
    await client.query('DELETE FROM orders WHERE id = $1', [req.params.id]);
    
    await client.query('COMMIT');
    res.json({ success: true, message: 'Order deleted successfully' });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PUT update order
router.put('/:id', authenticateToken, async (req, res) => {
  const { items, subtotal, tax, grand_total, payment_method, customer_name, customer_phone, customer_address, discount, client_order_id, order_type, table_number, order_taker, delivery_boy, order_note, khata_customer_id, discount_details } = req.body;
  if (!items || !Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Order items are required' });

  // Strict Discount & Order Amount Security Validation
  const numDiscount = parseFloat(discount) || 0;
  const numSubtotal = parseFloat(subtotal) || 0;
  const numTax = parseFloat(tax) || 0;

  if (numDiscount < 0) {
    return res.status(400).json({ error: 'Discount amount cannot be negative.' });
  }

  if (numDiscount > numSubtotal) {
    return res.status(400).json({ 
      error: `Invalid discount! Discount amount (${numDiscount}) cannot exceed order subtotal (${numSubtotal}).` 
    });
  }

  if ((numSubtotal + numTax - numDiscount) < 0 || parseFloat(grand_total) < 0) {
    return res.status(400).json({ error: 'Total payable amount cannot be negative.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingOrderRes = await client.query('SELECT status, slip_number, created_at, khata_customer_id FROM orders WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (existingOrderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }
    const existingOrder = existingOrderRes.rows[0];

    // Determine status: explicit 'Hold' always preserves held/booked table state;
    // held orders become 'Completed' only when explicitly completed/settled.
    const explicitStatus = req.body.status;
    const wasHold = existingOrder.status === 'Hold';
    let status = existingOrder.status;
    let slipNumber = existingOrder.slip_number;
    if (explicitStatus === 'Hold') {
      status = 'Hold';
    } else if (wasHold && (explicitStatus === 'Completed' || (!explicitStatus && payment_method && payment_method !== 'Hold'))) {
      status = 'Completed';
      if (!slipNumber) {
        let enableSlip = true;
        let customNext = null;
        let fullPosSettings = null;
        try {
          const settingRes = await client.query("SELECT value FROM system_settings WHERE key = 'pos_discount'");
          if (settingRes.rows.length > 0 && settingRes.rows[0].value) {
            fullPosSettings = settingRes.rows[0].value;
            if (fullPosSettings.enableSlipNumber === false) {
              enableSlip = false;
            }
            if (fullPosSettings.nextSlipNumber !== undefined && fullPosSettings.nextSlipNumber !== null && fullPosSettings.nextSlipNumber !== '') {
              const parsed = parseInt(fullPosSettings.nextSlipNumber, 10);
              if (!isNaN(parsed) && parsed > 0) {
                customNext = parsed;
              }
            }
          }
        } catch (setErr) {
          console.warn('Could not read pos_discount settings for slip number:', setErr.message);
        }

        if (enableSlip) {
          if (customNext !== null) {
            slipNumber = customNext;
            try {
              const updatedSettings = { ...fullPosSettings, nextSlipNumber: customNext + 1 };
              await client.query(
                `UPDATE system_settings SET value = $1, updated_at = NOW() WHERE key = 'pos_discount'`,
                [JSON.stringify(updatedSettings)]
              );
            } catch (updErr) {
              console.warn('Could not auto-increment nextSlipNumber in system_settings:', updErr.message);
            }
          } else {
            const closingRes = await client.query('SELECT MAX(created_at) as last_closing FROM daily_closings');
            const lastClosing = closingRes.rows[0]?.last_closing;
            let slipQuery = `SELECT COALESCE(MAX(slip_number), 0) + 1 AS next_slip FROM orders`;
            const queryParams = [];
            if (lastClosing) {
              slipQuery += ` WHERE created_at > $1`;
              queryParams.push(lastClosing);
            } else {
              slipQuery += ` WHERE DATE(created_at AT TIME ZONE 'UTC') = CURRENT_DATE`;
            }
            const slipRes = await client.query(slipQuery, queryParams);
            slipNumber = slipRes.rows[0]?.next_slip || 1;
          }
        }
      }
    }

    const parsedKhataId = khata_customer_id ? parseInt(khata_customer_id, 10) : null;
    const serializedDiscountDetails = discount_details ? JSON.stringify(discount_details) : null;

    // Update main order (preserves original created_at booking time and marks is_edited = TRUE)
    await client.query(
      `UPDATE orders SET subtotal = $1, tax = $2, grand_total = $3, status = $4, 
           customer_name = $5, customer_phone = $6, customer_address = $7, discount = $8, client_order_id = $9,
           order_type = $10, table_number = $11, order_taker = $12, delivery_boy = $13,
           order_note = $14,
           is_edited = TRUE, slip_number = COALESCE(slip_number, $16),
           khata_customer_id = COALESCE($17, khata_customer_id),
           discount_details = COALESCE($18, discount_details),
           updated_at = NOW()
       WHERE id = $15`,
      [subtotal, tax, grand_total, status, customer_name || null, customer_phone || null, customer_address || null, discount || 0, client_order_id || null, order_type || 'Delivery / Takeaway', table_number || null, order_taker || null, delivery_boy || null, order_note || null, req.params.id, slipNumber, parsedKhataId, serializedDiscountDetails]
    );

    // Replace order items: Delete existing and insert new
    await client.query('DELETE FROM order_items WHERE order_id = $1', [req.params.id]);
    for (const item of items) {
      let validItemId = item.id || null;
      if (validItemId !== null) {
        const itemCheck = await client.query('SELECT id FROM items WHERE id = $1', [validItemId]);
        if (itemCheck.rows.length === 0) validItemId = null;
      }
      await client.query(
        `INSERT INTO order_items (id, order_id, item_id, item_name, qty, unit_price, updated_at) 
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [crypto.randomUUID(), req.params.id, validItemId, item.name, item.qty, item.price]
      );
    }

    // Update transaction
    await client.query(
      `UPDATE transactions 
       SET payment_method = $1, amount = $2, updated_at = NOW()
       WHERE order_id = $3`,
      [payment_method || (status === 'Hold' ? 'Hold' : 'Cash'), grand_total, req.params.id]
    );

    // If a held order transitions to Completed with Khata, debit customer ledger
    const targetCustId = parsedKhataId || existingOrder.khata_customer_id;
    if (wasHold && status === 'Completed' && payment_method === 'Khata' && targetCustId) {
      const custLock = await client.query('SELECT * FROM khata_customers WHERE id = $1 FOR UPDATE', [targetCustId]);
      if (custLock.rows.length > 0) {
        const cust = custLock.rows[0];
        const finalAmt = parseFloat(grand_total) || 0;
        const newBalance = (parseFloat(cust.balance) || 0) + finalAmt;
        const newCredit = (parseFloat(cust.total_credit) || 0) + finalAmt;
        await client.query(
          'UPDATE khata_customers SET balance = $1, total_credit = $2, updated_at = NOW() WHERE id = $3',
          [newBalance, newCredit, targetCustId]
        );
        await client.query(
          `INSERT INTO khata_transactions (id, customer_id, order_id, type, amount, balance_after, payment_method, notes, recorded_by, updated_at)
           VALUES ($1, $2, $3, 'Credit', $4, $5, 'Khata', $6, $7, NOW())`,
          [crypto.randomUUID(), targetCustId, req.params.id, finalAmt, newBalance, `Order #${slipNumber || req.params.id}`, req.user?.username || 'Staff']
        );
      }
    }

    // Adjust stock if order is Completed
    if (status === 'Completed') {
      await returnStock(req.params.id, client);
      await deductStock(req.params.id, client);
    }

    const updatedOrderRes = await client.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true, order: updatedOrderRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.statusCode || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = router;
