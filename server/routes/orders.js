const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

// Helper to deduct stock based on recipe (FIFO)
async function deductStock(orderId, client) {
  const orderItems = await client.query('SELECT id, item_id, qty FROM order_items WHERE order_id = $1', [orderId]);
  for (const item of orderItems.rows) {
    if (!item.item_id) continue;
    
    const recipe = await client.query('SELECT stock_id, quantity_used FROM recipes WHERE item_id = $1', [item.item_id]);
    for (const ingredient of recipe.rows) {
      let requiredQty = ingredient.quantity_used * item.qty;
      
      // FIFO: find oldest batches with remaining stock
      const batches = await client.query(
        'SELECT id, remaining_quantity, price_per_unit FROM stock_history WHERE stock_id = $1 AND remaining_quantity > 0 ORDER BY created_at ASC',
        [ingredient.stock_id]
      );

      for (const batch of batches.rows) {
        if (requiredQty <= 0) break;

        const take = Math.min(requiredQty, batch.remaining_quantity);
        
        // Update batch
        await client.query(
          'UPDATE stock_history SET remaining_quantity = remaining_quantity - $1 WHERE id = $2',
          [take, batch.id]
        );

        // Record usage
        await client.query(
          'INSERT INTO order_item_usage (order_item_id, stock_history_id, quantity_used, cost_at_time) VALUES ($1, $2, $3, $4)',
          [item.id, batch.id, take, batch.price_per_unit]
        );

        requiredQty -= take;
      }

      // Update aggregate stock quantity
      const stockUpdate = await client.query(
        'UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE id = $2 RETURNING quantity, low_stock_threshold',
        [ingredient.quantity_used * item.qty, ingredient.stock_id]
      );

      if (stockUpdate.rows.length > 0) {
        const { quantity, low_stock_threshold } = stockUpdate.rows[0];
        const currentQty = parseFloat(quantity) || 0;
        const threshold = parseFloat(low_stock_threshold) || 0;

        if (currentQty <= threshold && threshold > 0) {
          await client.query(
            'UPDATE stock SET low_stock_at = COALESCE(low_stock_at, NOW()), is_dismissed = false WHERE id = $1',
            [ingredient.stock_id]
          );
        }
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
    await client.query(
      'UPDATE stock_history SET remaining_quantity = remaining_quantity + $1 WHERE id = $2',
      [usage.quantity_used, usage.stock_history_id]
    );

    // Get stock_id for aggregate update
    const batch = await client.query('SELECT stock_id FROM stock_history WHERE id = $1', [usage.stock_history_id]);
    const stockId = batch.rows[0].stock_id;

    // Restore aggregate
    await client.query(
      'UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE id = $2',
      [usage.quantity_used, stockId]
    );
  }

  // Delete usage records
  await client.query('DELETE FROM order_item_usage WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)', [orderId]);
}

// POST create order atomically
router.post('/', authenticateToken, async (req, res) => {
  const { items, subtotal, tax, grand_total, payment_method, customer_name, customer_phone, customer_address, discount, client_order_id, order_type, table_number, order_taker, delivery_boy, order_note } = req.body;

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

    let slipNumber = null;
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
        // Calculate resetting slip number based on last daily closing
        const closingResult = await client.query('SELECT MAX(created_at) as last_closing FROM daily_closings');
        const lastClosing = closingResult.rows[0]?.last_closing;

        let slipQuery = `SELECT COALESCE(MAX(slip_number), 0) + 1 as next_slip FROM orders`;
        const queryParams = [];
        if (lastClosing) {
          slipQuery += ` WHERE created_at > $1`;
          queryParams.push(lastClosing);
        } else {
          slipQuery += ` WHERE created_at >= CURRENT_DATE`;
        }
        const slipResult = await client.query(slipQuery, queryParams);
        slipNumber = slipResult.rows[0]?.next_slip || 1;
      }
    }

    // Insert order
    const orderResult = await client.query(
      `INSERT INTO orders (subtotal, tax, grand_total, status, customer_name, customer_phone, customer_address, discount, client_order_id, cancel_requested, cancel_reason, slip_number, is_edited, order_type, table_number, order_taker, delivery_boy, order_note) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, NULL, $10, FALSE, $11, $12, $13, $14, $15) RETURNING *`,
      [subtotal, tax, grand_total, status, customer_name || null, customer_phone || null, customer_address || null, discount || 0, client_order_id || null, slipNumber, order_type || 'Delivery / Takeaway', table_number || null, order_taker || null, delivery_boy || null, order_note || null]
    );
    const order = orderResult.rows[0];

    // Insert order items
    for (const item of items) {
      await client.query(
        `INSERT INTO order_items (order_id, item_id, item_name, qty, unit_price) 
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, item.id, item.name, item.qty, item.price]
      );
    }

    // Insert transaction
    await client.query(
      `INSERT INTO transactions (order_id, payment_method, amount) 
       VALUES ($1, $2, $3)`,
      [order.id, payment_method || 'Cash', grand_total]
    );

    // Deduct stock if order is Completed
    if (status === 'Completed') {
      await deductStock(order.id, client);
    }

    await client.query('COMMIT');
    res.status(201).json({ success: true, order });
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
    
    res.status(500).json({ error: err.message });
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
      const orderIds = result.rows.map(r => parseInt(r.id, 10));
      const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = ANY($1::int[])', [orderIds]);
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
      'UPDATE orders SET status=$1 WHERE id=$2 RETURNING *',
      [status, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH pay held order
router.patch('/:id/pay', authenticateToken, async (req, res) => {
  const { payment_method } = req.body;
  if (!['Cash', 'Card', 'Online'].includes(payment_method)) {
    return res.status(400).json({ error: 'Invalid payment method' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Update order status to Completed
    const orderResult = await client.query(
      `UPDATE orders SET status = 'Completed' WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    
    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }
    
    // Update transaction to Cash/Card
    await client.query(
      `UPDATE transactions SET payment_method = $1 WHERE order_id = $2`,
      [payment_method, req.params.id]
    );
    
    // Deduct stock now that it's paid/completed
    await deductStock(req.params.id, client);

    await client.query('COMMIT');
    res.json({ success: true, order: orderResult.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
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
      `UPDATE orders SET status = $1, cancel_requested = FALSE, cancel_reason = $2 WHERE id = $3 RETURNING *`,
      [updateTo, reason || null, req.params.id]
    );
    
    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }
    
    // Update transaction
    await client.query(
      `UPDATE transactions SET payment_method = $1 WHERE order_id = $2`,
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
    res.status(500).json({ error: err.message });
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
      'UPDATE orders SET cancel_requested = TRUE, cancel_reason = $1 WHERE id = $2 RETURNING *',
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
         `UPDATE orders SET status = 'Cancelled', cancel_requested = FALSE, cancel_reason = NULL WHERE id = $1 RETURNING *`,
         [req.params.id]
       );
       if (orderResult.rows.length === 0) {
         await client.query('ROLLBACK');
         return res.status(404).json({ error: 'Order not found' });
       }
       await client.query(
         `UPDATE transactions SET payment_method = 'Cancelled' WHERE order_id = $1`,
         [req.params.id]
       );
       await client.query('COMMIT');
       return res.json({ success: true, message: 'Cancellation request approved', order: orderResult.rows[0] });
    } else {
       // Reject: Just clear the request
       const result = await pool.query(
         'UPDATE orders SET cancel_requested = FALSE, cancel_reason = NULL WHERE id = $1 RETURNING *',
         [req.params.id]
       );
       await client.query('COMMIT');
       return res.json({ success: true, message: 'Cancellation request rejected', order: result.rows[0] });
    }
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PUT update order
router.put('/:id', authenticateToken, async (req, res) => {
  const { items, subtotal, tax, grand_total, payment_method, customer_name, customer_phone, customer_address, discount, client_order_id, order_type, table_number, order_taker, delivery_boy, order_note } = req.body;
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
    const existingOrderRes = await client.query('SELECT status, slip_number, created_at FROM orders WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (existingOrderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }
    const existingOrder = existingOrderRes.rows[0];

    // Determine status (Held orders becoming Complete should be finalized)
    let status = existingOrder.status;
    let slipNumber = existingOrder.slip_number;
    if (status === 'Hold' && (req.body.status === 'Completed' || (payment_method && payment_method !== 'Hold'))) {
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

    // Update main order
    await client.query(
      `UPDATE orders SET subtotal = $1, tax = $2, grand_total = $3, status = $4, 
           customer_name = $5, customer_phone = $6, customer_address = $7, discount = $8, client_order_id = $9,
           order_type = $10, table_number = $11, order_taker = $12, delivery_boy = $13,
           order_note = $14,
           is_edited = TRUE, slip_number = COALESCE(slip_number, $16)
       WHERE id = $15`,
      [subtotal, tax, grand_total, status, customer_name || null, customer_phone || null, customer_address || null, discount || 0, client_order_id || null, order_type || 'Delivery / Takeaway', table_number || null, order_taker || null, delivery_boy || null, order_note || null, req.params.id, slipNumber]
    );

    // Replace order items: Delete existing and insert new
    await client.query('DELETE FROM order_items WHERE order_id = $1', [req.params.id]);
    for (const item of items) {
      await client.query(
        `INSERT INTO order_items (order_id, item_id, item_name, qty, unit_price) 
         VALUES ($1, $2, $3, $4, $5)`,
        [req.params.id, item.id, item.name, item.qty, item.price]
      );
    }

    // Update transaction
    await client.query(
      `UPDATE transactions 
       SET payment_method = $1, amount = $2 
       WHERE order_id = $3`,
      [payment_method || 'Cash', grand_total, req.params.id]
    );

    const updatedOrderRes = await client.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true, order: updatedOrderRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = router;
