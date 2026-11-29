const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

// Allow Admin, Developer, and Stock Manager to access stock routes
const allowAdminOrStockManager = (req, res, next) => {
  const role = (req.user?.role || '').toLowerCase();
  if (['admin', 'developer', 'stock manager'].includes(role)) {
    return next();
  }
  return res.status(403).json({ error: 'Access denied. Admin or Stock Manager role required.' });
};

const checkStockManagerMinusPerm = async (req, res, next) => {
  const role = (req.user?.role || '').toLowerCase();
  if (['admin', 'developer'].includes(role)) {
    return next();
  }
  try {
    const permRes = await pool.query("SELECT value FROM system_settings WHERE key = 'stock_manager_permissions'");
    if (permRes.rows[0]?.value?.allow_minus) {
      return next();
    }
    return res.status(403).json({ error: 'Permission denied: Stock Manager is not allowed to remove/minus stock.' });
  } catch (err) {
    return res.status(403).json({ error: 'Permission check failed.' });
  }
};

router.use(authenticateToken);
router.use(allowAdminOrStockManager);
router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        try { require('../services/syncService').notifyDataMutation('stock'); } catch (_) {}
      }
    });
  }
  next();
});

// GET stock alerts (low stock)
router.get('/alerts', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, quantity, unit, low_stock_threshold, low_stock_at 
       FROM stock 
       WHERE quantity <= low_stock_threshold 
       AND low_stock_threshold > 0 
       AND is_dismissed = false 
       ORDER BY low_stock_at DESC`
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching stock alerts:', error);
    res.status(500).json({ error: 'Failed to fetch stock alerts' });
  }
});

// POST clear all stock alerts
router.post('/alerts/clear', authenticateToken, async (req, res) => {
  try {
    await pool.query(
      'UPDATE stock SET is_dismissed = true WHERE quantity <= low_stock_threshold AND low_stock_threshold > 0'
    );
    res.json({ success: true, message: 'All alerts cleared' });
  } catch (error) {
    console.error('Error clearing all alerts:', error);
    res.status(500).json({ error: 'Failed to clear alerts' });
  }
});

// POST clear individual stock alert
router.post('/alerts/:id/clear', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('UPDATE stock SET is_dismissed = true WHERE id = $1', [id]);
    res.json({ success: true, message: 'Alert cleared' });
  } catch (error) {
    console.error('Error clearing alert:', error);
    res.status(500).json({ error: 'Failed to clear alert' });
  }
});

// GET all stock items
router.get('/', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM stock ORDER BY created_at DESC, id DESC');
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching stock:', error);
    res.status(500).json({ error: 'Failed to fetch stock' });
  }
});

// CREATE stock item (Single - No pricing required)
router.post('/', async (req, res) => {
  const { name, unit, low_stock_threshold, enable_auto_deduct } = req.body;
  if (!name || !name.trim() || !unit) {
    return res.status(400).json({ error: 'Item Name and Unit are required' });
  }

  try {
    const threshold = parseFloat(low_stock_threshold) || 0;
    const autoDeduct = enable_auto_deduct !== undefined ? Boolean(enable_auto_deduct) : true;
    const result = await pool.query(
      'INSERT INTO stock (name, unit, low_stock_threshold, quantity, price_per_unit, enable_auto_deduct) VALUES ($1, $2, $3, 0, 0, $4) RETURNING *',
      [name.trim(), unit.trim(), threshold, autoDeduct]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating stock item:', error);
    if (error.code === '23505') { // unique violation
      return res.status(409).json({ error: 'Stock item with this name already exists' });
    }
    res.status(500).json({ error: 'Failed to create stock item' });
  }
});

// BULK CREATE stock items (No pricing required)
router.post('/bulk', async (req, res) => {
  const { items } = req.body;
  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No items provided for bulk creation' });
  }

  const cleanItems = [];
  const seenNames = new Set();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const name = item.name ? String(item.name).trim() : '';
    const unit = item.unit ? String(item.unit).trim() : '';
    const threshold = parseFloat(item.low_stock_threshold) || 0;

    if (!name || !unit) {
      return res.status(400).json({ error: `Row ${i + 1}: Item Name and Unit are required` });
    }
    const lowerName = name.toLowerCase();
    if (seenNames.has(lowerName)) {
      return res.status(409).json({ error: `Duplicate item name in list: "${name}"` });
    }
    seenNames.add(lowerName);
    cleanItems.push({ name, unit, low_stock_threshold: threshold });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Check against existing names in DB
    const existingCheck = await client.query(
      'SELECT name FROM stock WHERE LOWER(name) = ANY($1)',
      [cleanItems.map(i => i.name.toLowerCase())]
    );
    if (existingCheck.rows.length > 0) {
      await client.query('ROLLBACK');
      const dupeNames = existingCheck.rows.map(r => r.name).join(', ');
      return res.status(409).json({ error: `Item(s) already exist in stock: ${dupeNames}` });
    }

    const createdItems = [];
    for (const item of cleanItems) {
      const insertResult = await client.query(
        'INSERT INTO stock (name, unit, low_stock_threshold, quantity, price_per_unit) VALUES ($1, $2, $3, 0, 0) RETURNING *',
        [item.name, item.unit, item.low_stock_threshold]
      );
      createdItems.push(insertResult.rows[0]);
    }

    await client.query('COMMIT');
    res.status(201).json({ success: true, count: createdItems.length, items: createdItems });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error bulk creating stock items:', error);
    if (error.code === '23505') {
      return res.status(409).json({ error: 'An item with this name already exists' });
    }
    res.status(500).json({ error: 'Failed to bulk create stock items' });
  } finally {
    client.release();
  }
});

// UPDATE stock item
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, unit, low_stock_threshold, quantity, price_per_unit, enable_auto_deduct } = req.body;

  try {
    const checkItem = await pool.query('SELECT * FROM stock WHERE id = $1', [id]);
    if (checkItem.rows.length === 0) {
      return res.status(404).json({ error: 'Stock item not found' });
    }

    const result = await pool.query(
      `UPDATE stock 
       SET name = COALESCE($1, name), 
           unit = COALESCE($2, unit), 
           low_stock_threshold = COALESCE($3, low_stock_threshold),
           quantity = COALESCE($4, quantity), 
           price_per_unit = COALESCE($5, price_per_unit),
           enable_auto_deduct = COALESCE($6, enable_auto_deduct),
           updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [
        name ? name.trim() : null,
        unit ? unit.trim() : null,
        low_stock_threshold !== undefined ? parseFloat(low_stock_threshold) : null,
        quantity !== undefined ? parseFloat(quantity) : null,
        price_per_unit !== undefined ? parseFloat(price_per_unit) : null,
        enable_auto_deduct !== undefined ? Boolean(enable_auto_deduct) : null,
        id
      ]
    );

    if (result.rows.length > 0) {
      const currentQty = parseFloat(result.rows[0].quantity) || 0;
      const threshold = parseFloat(result.rows[0].low_stock_threshold) || 0;
      
      // Reset alert state if quantity is now above threshold
      if (currentQty > threshold) {
        await pool.query(
          'UPDATE stock SET low_stock_at = NULL, is_dismissed = false WHERE id = $1',
          [id]
        );
      }
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating stock item:', error);
    if (error.code === '23505') {
       return res.status(409).json({ error: 'Stock item with this name already exists' });
    }
    res.status(500).json({ error: 'Failed to update stock item' });
  }
});

// DELETE stock item
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    // Note: Due to ON DELETE RESTRICT in recipes, it will fail if attached to recipes
    const result = await pool.query('DELETE FROM stock WHERE id = $1 RETURNING *', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Stock item not found' });
    }
    res.json({ message: 'Stock item deleted successfully', deleted: result.rows[0] });
  } catch (error) {
    console.error('Error deleting stock item:', error);
    if (error.code === '23503') { // foreign key violation
      return res.status(409).json({ error: 'Cannot delete stock item because it is referenced in a recipe.' });
    }
    res.status(500).json({ error: 'Failed to delete stock item' });
  }
});

// GET today's stock history
router.get('/history', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT sh.*, s.name as stock_name 
      FROM stock_history sh
      JOIN stock s ON sh.stock_id = s.id
      WHERE sh.created_at >= CURRENT_DATE
      ORDER BY sh.created_at DESC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching stock history:', error);
    res.status(500).json({ error: 'Failed to fetch stock history' });
  }
});

// ADD daily stock (increment quantity and record history)
router.post('/add-daily', async (req, res) => {
  const { stock_id, quantity, price_per_unit, total_price } = req.body;
  const qtyNum = parseFloat(quantity);
  const ppuNum = parseFloat(price_per_unit);
  const totalNum = parseFloat(total_price);
  if (!stock_id || isNaN(qtyNum) || qtyNum <= 0 || isNaN(ppuNum) || ppuNum < 0 || isNaN(totalNum) || totalNum < 0) {
    return res.status(400).json({ error: 'Valid stock_id, positive quantity, and non-negative prices are required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Get current unit from stock
    const stockCheck = await client.query('SELECT unit, low_stock_threshold FROM stock WHERE id = $1', [stock_id]);
    if (stockCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Stock item not found' });
    }
    const unit = stockCheck.rows[0].unit;

    // 2. Update stock quantity and unit price
    const updateResult = await client.query(
      'UPDATE stock SET quantity = quantity + $1, price_per_unit = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
      [quantity, price_per_unit, stock_id]
    );

    // Reset alert state if quantity is now above threshold
    if (updateResult.rows.length > 0) {
      const currentQty = parseFloat(updateResult.rows[0].quantity) || 0;
      const threshold = parseFloat(updateResult.rows[0].low_stock_threshold) || 0;
      
      if (currentQty > threshold) {
        await client.query(
          'UPDATE stock SET low_stock_at = NULL, is_dismissed = false WHERE id = $1',
          [stock_id]
        );
      }
    }

    // 3. Record in history
    const historyResult = await client.query(
      `INSERT INTO stock_history (stock_id, quantity, remaining_quantity, unit, price_per_unit, total_price) 
       VALUES ($1, $2, $2, $3, $4, $5) RETURNING *`,
      [stock_id, quantity, unit, price_per_unit, total_price]
    );

    await client.query('COMMIT');
    res.status(201).json({ 
      success: true, 
      stock: updateResult.rows[0], 
      history: historyResult.rows[0] 
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error adding daily stock:', error);
    res.status(500).json({ error: 'Failed to add daily stock' });
  } finally {
    client.release();
  }
});

// BULK ADD daily stock (increment quantities and record histories for multiple items)
router.post('/bulk-add-daily', async (req, res) => {
  const { entries } = req.body;
  if (!entries || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'No stock entries provided' });
  }

  // Pre-validate entries
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const qty = parseFloat(entry.quantity);
    const total = parseFloat(entry.total_price);
    if (!entry.stock_id) {
      return res.status(400).json({ error: `Row ${i + 1}: Stock item is required` });
    }
    if (isNaN(qty) || qty <= 0) {
      return res.status(400).json({ error: `Row ${i + 1}: Quantity must be greater than 0` });
    }
    if (isNaN(total) || total < 0) {
      return res.status(400).json({ error: `Row ${i + 1}: Total price cannot be negative` });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const updatedStock = [];
    const createdHistory = [];

    for (const entry of entries) {
      const stock_id = parseInt(entry.stock_id);
      const quantity = parseFloat(entry.quantity);
      const total_price = parseFloat(entry.total_price);
      const price_per_unit = quantity > 0 ? parseFloat((total_price / quantity).toFixed(2)) : 0;

      // 1. Get stock item
      const stockCheck = await client.query('SELECT id, name, unit, low_stock_threshold FROM stock WHERE id = $1', [stock_id]);
      if (stockCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: `Stock item #${stock_id} not found` });
      }
      const unit = stockCheck.rows[0].unit;

      // 2. Update stock quantity & price_per_unit
      const updateResult = await client.query(
        'UPDATE stock SET quantity = quantity + $1, price_per_unit = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
        [quantity, price_per_unit, stock_id]
      );

      // Reset alert state if quantity is now above threshold
      if (updateResult.rows.length > 0) {
        const currentQty = parseFloat(updateResult.rows[0].quantity) || 0;
        const threshold = parseFloat(updateResult.rows[0].low_stock_threshold) || 0;
        if (currentQty > threshold) {
          await client.query(
            'UPDATE stock SET low_stock_at = NULL, is_dismissed = false WHERE id = $1',
            [stock_id]
          );
        }
      }

      // 3. Record in stock_history
      const historyResult = await client.query(
        `INSERT INTO stock_history (stock_id, quantity, remaining_quantity, unit, price_per_unit, total_price) 
         VALUES ($1, $2, $2, $3, $4, $5) RETURNING *`,
        [stock_id, quantity, unit, price_per_unit, total_price]
      );

      updatedStock.push(updateResult.rows[0]);
      createdHistory.push(historyResult.rows[0]);
    }

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      count: updatedStock.length,
      stock: updatedStock,
      history: createdHistory
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error bulk adding daily stock:', error);
    res.status(500).json({ error: 'Failed to bulk add daily stock' });
  } finally {
    client.release();
  }
});

// PATCH update threshold
router.patch('/:id/threshold', async (req, res) => {
  const { id } = req.params;
  const { threshold } = req.body;
  try {
    const result = await pool.query(
      'UPDATE stock SET low_stock_threshold = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [threshold, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Stock item not found' });
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating threshold:', error);
    res.status(500).json({ error: 'Failed to update threshold' });
  }
});

// GET waste history (last 30 days)
router.get('/waste', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT w.*, s.name as stock_name, s.unit
      FROM stock_waste_history w
      JOIN stock s ON w.stock_id = s.id
      WHERE w.created_at >= NOW() - INTERVAL '30 days'
      ORDER BY w.created_at DESC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching waste history:', error);
    res.status(500).json({ error: 'Failed to fetch waste history' });
  }
});

// GET batches for a specific stock item
router.get('/:id/batches', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      SELECT * FROM stock_history
      WHERE stock_id = $1 AND remaining_quantity > 0
      ORDER BY created_at ASC
    `, [id]);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching batches:', error);
    res.status(500).json({ error: 'Failed to fetch batches' });
  }
});

// POST minus stock
router.post('/minus', checkStockManagerMinusPerm, async (req, res) => {
  const { stock_id, stock_history_id, quantity, reason } = req.body;
  if (!stock_id || !quantity || !reason) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const deductQty = parseFloat(quantity);
  if (deductQty <= 0) {
    return res.status(400).json({ error: 'Quantity to deduct must be greater than 0' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 0. Pre-check: read current global stock quantity to prevent going negative
    const stockCheck = await client.query('SELECT quantity, name FROM stock WHERE id = $1', [stock_id]);
    if (stockCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Stock item not found' });
    }
    const currentQty = parseFloat(stockCheck.rows[0].quantity);
    const itemName = stockCheck.rows[0].name;

    if (deductQty > currentQty) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot deduct ${deductQty}. Only ${currentQty.toFixed(3)} of ${itemName} remaining in stock.`
      });
    }

    // 1. Check selected batch quantity if provided
    if (stock_history_id) {
      const batchCheck = await client.query('SELECT remaining_quantity FROM stock_history WHERE id = $1', [stock_history_id]);
      if (batchCheck.rows.length > 0) {
        const batchRemaining = parseFloat(batchCheck.rows[0].remaining_quantity);
        if (deductQty > batchRemaining) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: `Cannot deduct ${deductQty} from this batch. Only ${batchRemaining.toFixed(3)} remaining in that batch.`
          });
        }
        await client.query(
          'UPDATE stock_history SET remaining_quantity = remaining_quantity - $1 WHERE id = $2',
          [deductQty, stock_history_id]
        );
      }
    }

    // 2. Deduct from global stock
    const stockUpdate = await client.query(
      'UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [deductQty, stock_id]
    );

    // 3. Record in waste history
    const wasteResult = await client.query(
      `INSERT INTO stock_waste_history (stock_id, stock_history_id, quantity, reason) 
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [stock_id, stock_history_id || null, deductQty, reason]
    );

    await client.query('COMMIT');
    res.json({ success: true, stock: stockUpdate.rows[0], waste: wasteResult.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error in minus stock:', error);
    res.status(500).json({ error: 'Failed to minus stock' });
  } finally {
    client.release();
  }
});

// BULK MINUS / REMOVE REMAINING STOCK (FIFO batch deduction + waste history)
router.post('/bulk-minus', checkStockManagerMinusPerm, async (req, res) => {
  const { entries, reason: globalReason } = req.body;
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'No items selected for stock removal' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let processedCount = 0;

    for (const entry of entries) {
      const stock_id = entry.stock_id;
      const deductQty = parseFloat(entry.quantity);
      const reasonText = (entry.reason || globalReason || 'Bulk Remove Remaining Stock').trim();

      if (!stock_id || isNaN(deductQty) || deductQty <= 0) continue;

      const stockCheck = await client.query('SELECT quantity, name FROM stock WHERE id = $1 FOR UPDATE', [stock_id]);
      if (stockCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: `Stock item ID ${stock_id} not found` });
      }

      const currentQty = parseFloat(stockCheck.rows[0].quantity) || 0;
      const itemName = stockCheck.rows[0].name;

      if (deductQty > currentQty + 0.0001) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Cannot remove ${deductQty} of ${itemName}. Only ${currentQty.toFixed(3)} remaining.`
        });
      }

      // FIFO deduct from stock_history batches
      let remainingToDeduct = deductQty;
      const batches = await client.query(
        `SELECT id, remaining_quantity FROM stock_history
         WHERE stock_id = $1 AND remaining_quantity > 0
         ORDER BY created_at ASC, id ASC FOR UPDATE`,
        [stock_id]
      );

      for (const batch of batches.rows) {
        if (remainingToDeduct <= 0) break;
        const batchRem = parseFloat(batch.remaining_quantity) || 0;
        const take = Math.min(batchRem, remainingToDeduct);
        if (take > 0) {
          await client.query(
            'UPDATE stock_history SET remaining_quantity = remaining_quantity - $1 WHERE id = $2',
            [take, batch.id]
          );
          remainingToDeduct -= take;
        }
      }

      await client.query(
        'UPDATE stock SET quantity = GREATEST(0, quantity - $1), updated_at = NOW() WHERE id = $2',
        [deductQty, stock_id]
      );

      await client.query(
        `INSERT INTO stock_waste_history (stock_id, stock_history_id, quantity, reason)
         VALUES ($1, NULL, $2, $3)`,
        [stock_id, deductQty, reasonText]
      );

      processedCount++;
    }

    if (processedCount === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Please enter a valid quantity greater than 0 for at least one item' });
    }

    await client.query('COMMIT');
    res.json({ success: true, count: processedCount, message: `Removed remaining stock for ${processedCount} item(s).` });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error in bulk-minus stock:', error);
    res.status(500).json({ error: 'Failed to remove remaining stock: ' + error.message });
  } finally {
    client.release();
  }
});

// PUT update stock history (added stock)
router.put('/history/:id', async (req, res) => {
  const { id } = req.params;
  const { quantity, price_per_unit, total_price } = req.body;
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Get existing history
    const historyCheck = await client.query('SELECT * FROM stock_history WHERE id = $1', [id]);
    if (historyCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'History record not found' });
    }
    
    const oldRecord = historyCheck.rows[0];
    const oldQuantity = parseFloat(oldRecord.quantity);
    const oldRemaining = parseFloat(oldRecord.remaining_quantity);
    const consumed = oldQuantity - oldRemaining;
    const newQuantity = parseFloat(quantity);
    
    if (newQuantity < consumed) {
       await client.query('ROLLBACK');
       return res.status(400).json({ error: 'Cannot update quantity below what has already been consumed by orders.' });
    }
    
    const diff = newQuantity - oldQuantity;
    const newRemaining = oldRemaining + diff;
    
    // Update history
    const updateHistory = await client.query(
      'UPDATE stock_history SET quantity = $1, remaining_quantity = $2, price_per_unit = $3, total_price = $4 WHERE id = $5 RETURNING *',
      [newQuantity, newRemaining, price_per_unit, total_price, id]
    );
    
    // Update global stock
    await client.query(
      'UPDATE stock SET quantity = quantity + $1, updated_at = NOW() WHERE id = $2',
      [diff, oldRecord.stock_id]
    );

    await client.query('COMMIT');
    res.json({ success: true, history: updateHistory.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error updating stock history:', error);
    res.status(500).json({ error: 'Failed to update stock history' });
  } finally {
    client.release();
  }
});

// DELETE stock history
router.delete('/history/:id', async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    const historyCheck = await client.query('SELECT * FROM stock_history WHERE id = $1', [id]);
    if (historyCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'History record not found' });
    }
    const record = historyCheck.rows[0];
    
    // Deduct remaining quantity from global stock
    await client.query(
      'UPDATE stock SET quantity = quantity - $1, updated_at = NOW() WHERE id = $2',
      [record.remaining_quantity, record.stock_id]
    );
    
    // Delete history
    await client.query('DELETE FROM stock_history WHERE id = $1', [id]);
    
    await client.query('COMMIT');
    res.json({ success: true, message: 'Stock history deleted' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error deleting stock history:', error);
    res.status(500).json({ error: 'Failed to delete stock history' });
  } finally {
    client.release();
  }
});

module.exports = router;
