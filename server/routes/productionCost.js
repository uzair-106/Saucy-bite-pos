const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

router.use(authenticateToken);

// Helper to fetch expenses settings
async function getExpensesSettings() {
  const res = await pool.query("SELECT value FROM system_settings WHERE key = 'expenses_settings'");
  const defaults = {
    enable_salary: true,
    enable_manual_production_cost: true,
    enable_auto_production_cost: false,
    roles_expenses_edit: ['Admin', 'Developer']
  };
  if (res.rows.length === 0 || !res.rows[0].value) return defaults;
  return { ...defaults, ...res.rows[0].value };
}

// GET daily manual consumption sheet for a specific date
router.get('/daily', async (req, res) => {
  try {
    const targetDate = req.query.date || new Date().toISOString().slice(0, 10);

    // 1. Fetch all stock items that have manual deduction (or all stock items if specified)
    // By default, fetch all stock items where enable_auto_deduct = false, but also allow filter=all
    const filter = req.query.filter || 'manual';
    let stockQuery = 'SELECT * FROM stock';
    if (filter === 'manual') {
      stockQuery += ' WHERE enable_auto_deduct = false';
    }
    stockQuery += ' ORDER BY name ASC';

    const stockItemsRes = await pool.query(stockQuery);
    const stockItems = stockItemsRes.rows;

    // 2. Fetch existing daily consumption records for targetDate
    const existingConsRes = await pool.query(
      'SELECT * FROM daily_production_consumption WHERE consumption_date = $1',
      [targetDate]
    );
    const existingMap = new Map();
    existingConsRes.rows.forEach(r => existingMap.set(r.stock_id, r));

    // 3. Fetch added stock on targetDate for each stock item
    const addedRes = await pool.query(`
      SELECT stock_id, SUM(quantity) as total_added, AVG(price_per_unit) as avg_price
      FROM stock_history
      WHERE DATE(created_at) = $1
      GROUP BY stock_id
    `, [targetDate]);
    const addedMap = new Map();
    addedRes.rows.forEach(r => {
      addedMap.set(r.stock_id, {
        added: parseFloat(r.total_added) || 0,
        avgPrice: parseFloat(r.avg_price) || 0
      });
    });

    // 4. Fetch previous day's remaining stock for opening stock baseline
    const prevDateRes = await pool.query(`
      SELECT stock_id, remaining_stock 
      FROM daily_production_consumption 
      WHERE consumption_date = ($1::date - INTERVAL '1 day')::date
    `, [targetDate]);
    const prevMap = new Map();
    prevDateRes.rows.forEach(r => prevMap.set(r.stock_id, parseFloat(r.remaining_stock) || 0));

    let totalDailyProductionCost = 0;
    let totalDailyWastageCost = 0;
    let isFullyFinalized = existingConsRes.rows.length > 0;

    const items = stockItems.map(s => {
      const existing = existingMap.get(s.id);
      const addedData = addedMap.get(s.id) || { added: 0, avgPrice: 0 };
      const currentStockQty = parseFloat(s.quantity) || 0;
      const pricePerUnit = addedData.avgPrice > 0 
        ? addedData.avgPrice 
        : (parseFloat(s.price_per_unit) || 0);

      let openingStock, addedStock, remainingStock, consumedQty, wastageQty, isFinalized;

      if (existing) {
        openingStock = parseFloat(existing.opening_stock) || 0;
        addedStock = parseFloat(existing.added_stock) || 0;
        remainingStock = parseFloat(existing.remaining_stock) || 0;
        consumedQty = parseFloat(existing.consumed_quantity) || 0;
        wastageQty = parseFloat(existing.wastage_quantity) || 0;
        isFinalized = Boolean(existing.is_finalized);
        if (!isFinalized) isFullyFinalized = false;
      } else {
        // Calculate smart defaults for opening stock
        if (prevMap.has(s.id)) {
          openingStock = prevMap.get(s.id);
        } else {
          // If no previous record, baseline is current stock minus today's additions
          openingStock = Math.max(0, currentStockQty - addedData.added);
        }
        addedStock = addedData.added;
        remainingStock = Math.max(0, openingStock + addedStock);
        consumedQty = 0;
        wastageQty = 0;
        isFinalized = false;
        isFullyFinalized = false;
      }

      const itemProdCost = consumedQty * pricePerUnit;
      const itemWastageCost = wastageQty * pricePerUnit;

      totalDailyProductionCost += itemProdCost;
      totalDailyWastageCost += itemWastageCost;

      return {
        stock_id: s.id,
        name: s.name,
        unit: s.unit,
        enable_auto_deduct: s.enable_auto_deduct,
        price_per_unit: pricePerUnit,
        opening_stock: openingStock,
        added_stock: addedStock,
        remaining_stock: remainingStock,
        consumed_quantity: consumedQty,
        wastage_quantity: wastageQty,
        production_cost: parseFloat(itemProdCost.toFixed(2)),
        wastage_cost: parseFloat(itemWastageCost.toFixed(2)),
        total_cost: parseFloat((itemProdCost + itemWastageCost).toFixed(2)),
        is_finalized: isFinalized,
        record_id: existing?.id || null
      };
    });

    res.json({
      success: true,
      date: targetDate,
      items,
      summary: {
        totalProductionCost: parseFloat(totalDailyProductionCost.toFixed(2)),
        totalWastageCost: parseFloat(totalDailyWastageCost.toFixed(2)),
        combinedCost: parseFloat((totalDailyProductionCost + totalDailyWastageCost).toFixed(2)),
        isFinalized: isFullyFinalized && items.length > 0
      }
    });
  } catch (err) {
    console.error('Error fetching daily production cost:', err);
    res.status(500).json({ error: 'Failed to fetch daily production cost: ' + err.message });
  }
});

// POST save or finalize daily manual stock consumption
router.post('/save-daily', isAdmin, async (req, res) => {
  const { date, items, finalize = false } = req.body;

  if (!date || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Date and consumption items array are required.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const settings = await getExpensesSettings();
    const username = req.user?.username || 'Admin';

    let totalDailyProdCost = 0;
    let totalDailyWastageCost = 0;

    for (const item of items) {
      const stockId = parseInt(item.stock_id);
      const opening = Math.max(0, parseFloat(item.opening_stock) || 0);
      const added = Math.max(0, parseFloat(item.added_stock) || 0);
      const remaining = Math.max(0, parseFloat(item.remaining_stock) || 0);
      const consumed = Math.max(0, parseFloat(item.consumed_quantity) || 0);
      const wastage = Math.max(0, parseFloat(item.wastage_quantity) || 0);
      const pricePerUnit = Math.max(0, parseFloat(item.price_per_unit) || 0);
      const available = parseFloat((opening + added).toFixed(3));

      // Strict validation checks
      if (consumed < 0 || wastage < 0 || remaining < 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Quantities cannot be negative for stock item #${stockId}.` });
      }

      if (consumed > available) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Consumed quantity (${consumed}) cannot exceed available stock (${available}) for stock item #${stockId}.` });
      }

      if (wastage > available) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Wastage quantity (${wastage}) cannot exceed available stock (${available}) for stock item #${stockId}.` });
      }

      if (parseFloat((consumed + wastage).toFixed(3)) > available) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Combined consumed (${consumed}) and wastage (${wastage}) exceeds available stock (${available}) for stock item #${stockId}.` });
      }

      const balanceSum = parseFloat((consumed + wastage + remaining).toFixed(3));
      if (Math.abs(balanceSum - available) > 0.02) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Invalid stock balance for stock item #${stockId}: Consumed (${consumed}) + Wastage (${wastage}) + Remaining (${remaining}) must equal Available Stock (${available}).` });
      }

      // Use the entered consumed and remaining, validating non-negativity
      const prodCost = parseFloat((consumed * pricePerUnit).toFixed(2));
      const wastageCost = parseFloat((wastage * pricePerUnit).toFixed(2));
      const totalCost = parseFloat((prodCost + wastageCost).toFixed(2));

      totalDailyProdCost += prodCost;
      totalDailyWastageCost += wastageCost;

      // Upsert into daily_production_consumption
      const upsertRes = await client.query(`
        INSERT INTO daily_production_consumption (
          consumption_date, stock_id, opening_stock, added_stock, 
          remaining_stock, consumed_quantity, wastage_quantity, 
          price_per_unit, production_cost, wastage_cost, total_cost,
          is_finalized, finalized_at, finalized_by, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 
                CASE WHEN $12 = true THEN NOW() ELSE NULL END,
                CASE WHEN $12 = true THEN $13 ELSE NULL END,
                NOW())
        ON CONFLICT (consumption_date, stock_id)
        DO UPDATE SET
          opening_stock = EXCLUDED.opening_stock,
          added_stock = EXCLUDED.added_stock,
          remaining_stock = EXCLUDED.remaining_stock,
          consumed_quantity = EXCLUDED.consumed_quantity,
          wastage_quantity = EXCLUDED.wastage_quantity,
          price_per_unit = EXCLUDED.price_per_unit,
          production_cost = EXCLUDED.production_cost,
          wastage_cost = EXCLUDED.wastage_cost,
          total_cost = EXCLUDED.total_cost,
          is_finalized = EXCLUDED.is_finalized,
          finalized_at = CASE WHEN EXCLUDED.is_finalized = true THEN NOW() ELSE daily_production_consumption.finalized_at END,
          finalized_by = CASE WHEN EXCLUDED.is_finalized = true THEN EXCLUDED.finalized_by ELSE daily_production_consumption.finalized_by END,
          updated_at = NOW()
        RETURNING *
      `, [
        date, stockId, opening, added, remaining, consumed, wastage, 
        pricePerUnit, prodCost, wastageCost, totalCost, finalize, username
      ]);

      if (finalize) {
        // 1. Update stock table remaining quantity
        await client.query(
          'UPDATE stock SET quantity = $1, updated_at = NOW() WHERE id = $2',
          [remaining, stockId]
        );

        // 2. If wastage > 0, log in stock_waste_history
        if (wastage > 0) {
          await client.query(`
            INSERT INTO stock_waste_history (stock_id, quantity, reason, created_at)
            VALUES ($1, $2, $3, NOW())
          `, [stockId, wastage, `Daily consumption wastage on ${date}`]);
        }
      }
    }

    // If finalizing and Manual Production Cost in Expenses is ON:
    // Sync into expenses table using unique reference_id per date to prevent duplicates
    if (finalize && settings.enable_manual_production_cost) {
      const refId = `prod_manual_${date}`;
      const combinedProdCost = totalDailyProdCost + totalDailyWastageCost;

      if (combinedProdCost > 0) {
        // Upsert expense record with reference_id
        await client.query(`
          INSERT INTO expenses (
            category, subcategory, expense_name, amount, quantity,
            expense_date, notes, user_id, user_name, reference_id, is_deleted
          )
          VALUES (
            'Production Cost', 'Manual Stock Consumption',
            $1, $2, 1, $3, $4, $5, $6, $7, false
          )
          ON CONFLICT (reference_id) WHERE reference_id IS NOT NULL AND is_deleted = false
          DO UPDATE SET
            expense_name = EXCLUDED.expense_name,
            amount = EXCLUDED.amount,
            expense_date = EXCLUDED.expense_date,
            notes = EXCLUDED.notes,
            user_name = EXCLUDED.user_name
        `, [
          `Daily Manual Production Cost (${date})`,
          combinedProdCost,
          date,
          `Production Cost: Rs ${totalDailyProdCost.toFixed(2)}, Wastage Cost: Rs ${totalDailyWastageCost.toFixed(2)} (Finalized by ${username})`,
          req.user?.id || null,
          username,
          refId
        ]);
      }
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      message: finalize ? 'Daily stock consumption finalized successfully!' : 'Daily stock draft saved successfully.',
      finalized: finalize,
      totalProductionCost: totalDailyProdCost,
      totalWastageCost: totalDailyWastageCost
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error saving daily production consumption:', err);
    res.status(500).json({ error: 'Failed to save daily production consumption: ' + err.message });
  } finally {
    client.release();
  }
});

// GET consumption history across dates
router.get('/history', async (req, res) => {
  try {
    const { from, to } = req.query;
    let whereClauses = [];
    let params = [];

    if (from && to) {
      params.push(from, to);
      whereClauses.push(`c.consumption_date >= $1 AND c.consumption_date <= $2`);
    }

    const query = `
      SELECT 
        c.consumption_date,
        COUNT(DISTINCT c.stock_id) as items_count,
        SUM(c.consumed_quantity) as total_consumed_qty,
        SUM(c.wastage_quantity) as total_wastage_qty,
        SUM(c.production_cost) as total_prod_cost,
        SUM(c.wastage_cost) as total_wastage_cost,
        SUM(c.total_cost) as total_combined_cost,
        BOOL_AND(c.is_finalized) as is_all_finalized,
        MAX(c.finalized_by) as finalized_by,
        MAX(c.finalized_at) as finalized_at
      FROM daily_production_consumption c
      ${whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : ''}
      GROUP BY c.consumption_date
      ORDER BY c.consumption_date DESC
    `;

    const result = await pool.query(query, params);
    res.json({ success: true, history: result.rows });
  } catch (err) {
    console.error('Error fetching consumption history:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET automatic stock deduction cost from order_item_usage
router.get('/auto-deduction-cost', async (req, res) => {
  try {
    const { from, to } = req.query;
    let whereClauses = [];
    let params = [];

    if (from && to) {
      params.push(from, to);
      whereClauses.push(`DATE(u.created_at) >= $1 AND DATE(u.created_at) <= $2`);
    }

    const query = `
      SELECT 
        DATE(u.created_at) as usage_date,
        COUNT(DISTINCT u.order_item_id) as total_order_items,
        SUM(u.quantity_used) as total_qty_used,
        SUM(u.quantity_used * u.cost_at_time) as total_auto_cost
      FROM order_item_usage u
      ${whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : ''}
      GROUP BY DATE(u.created_at)
      ORDER BY usage_date DESC
    `;

    const result = await pool.query(query, params);
    res.json({ success: true, usageHistory: result.rows });
  } catch (err) {
    console.error('Error fetching auto deduction cost:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
