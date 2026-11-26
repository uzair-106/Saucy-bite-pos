const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken } = require('../middleware/auth');

router.use(authenticateToken);

// Ensure saved_orders table exists
(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS saved_orders (
        id SERIAL PRIMARY KEY,
        reference_no VARCHAR(50) NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        username VARCHAR(100),
        items JSONB NOT NULL DEFAULT '[]',
        customer_info JSONB NOT NULL DEFAULT '{}',
        discount_mode VARCHAR(20) DEFAULT 'percent',
        discount_val VARCHAR(50) DEFAULT '',
        payment_method VARCHAR(30) DEFAULT 'Cash',
        hold_payment_method VARCHAR(30) DEFAULT 'Cash',
        selected_khata_customer JSONB,
        item_count INTEGER NOT NULL DEFAULT 0,
        total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        idempotency_key VARCHAR(100),
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_saved_orders_user ON saved_orders(user_id)`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_orders_idem ON saved_orders(idempotency_key) WHERE idempotency_key IS NOT NULL`);
  } catch (err) {
    console.warn('saved_orders table init warning:', err.message);
  }
})();

// GET all saved draft orders for the authenticated user
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM saved_orders
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching saved orders:', err);
    res.status(500).json({ error: 'Failed to load saved orders: ' + err.message });
  }
});

// POST save current cart as a draft order (does NOT confirm, bill, or deduct stock)
router.post('/', async (req, res) => {
  const {
    items = [],
    customer_info = {},
    discount_mode = 'percent',
    discount_val = '',
    payment_method = 'Cash',
    hold_payment_method = 'Cash',
    selected_khata_customer = null,
    total_amount = 0,
    idempotency_key = null
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Cannot save an empty cart.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (idempotency_key) {
      const existing = await client.query(
        'SELECT * FROM saved_orders WHERE idempotency_key = $1',
        [idempotency_key]
      );
      if (existing.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(200).json({
          success: true,
          duplicate: true,
          savedOrder: existing.rows[0]
        });
      }
    }

    const itemCount = items.reduce((s, i) => s + (parseInt(i.qty, 10) || 1), 0);
    const totalAmt = parseFloat(parseFloat(total_amount || 0).toFixed(2));
    const tempRef = `DRAFT-${Date.now().toString().slice(-4)}`;

    const ins = await client.query(
      `INSERT INTO saved_orders (
        reference_no, user_id, username, items, customer_info,
        discount_mode, discount_val, payment_method, hold_payment_method,
        selected_khata_customer, item_count, total_amount, idempotency_key
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *`,
      [
        tempRef,
        req.user.id,
        req.user.username || req.user.name || 'Staff',
        JSON.stringify(items),
        JSON.stringify(customer_info || {}),
        discount_mode || 'percent',
        discount_val !== undefined && discount_val !== null ? String(discount_val) : '',
        payment_method || 'Cash',
        hold_payment_method || 'Cash',
        selected_khata_customer ? JSON.stringify(selected_khata_customer) : null,
        itemCount,
        totalAmt,
        idempotency_key || null
      ]
    );

    const savedId = ins.rows[0].id;
    const finalRef = `Draft #${savedId}`;
    const updated = await client.query(
      'UPDATE saved_orders SET reference_no = $1 WHERE id = $2 RETURNING *',
      [finalRef, savedId]
    );

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      message: `Order saved as ${finalRef}`,
      savedOrder: updated.rows[0]
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error saving draft order:', err);
    res.status(500).json({ error: 'Failed to save order: ' + err.message });
  } finally {
    client.release();
  }
});

// POST resume a saved order (atomically removes it from saved_orders and returns its data)
router.post('/:id/resume', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM saved_orders WHERE id = $1 AND user_id = $2 RETURNING *',
      [id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Saved order not found or already resumed.' });
    }
    res.json({ success: true, savedOrder: result.rows[0] });
  } catch (err) {
    console.error('Error resuming saved order:', err);
    res.status(500).json({ error: 'Failed to resume saved order: ' + err.message });
  }
});

// DELETE a saved order
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM saved_orders WHERE id = $1 AND user_id = $2 RETURNING id, reference_no',
      [id, req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Saved order not found.' });
    }
    res.json({ success: true, message: `${result.rows[0].reference_no} deleted.` });
  } catch (err) {
    console.error('Error deleting saved order:', err);
    res.status(500).json({ error: 'Failed to delete saved order: ' + err.message });
  }
});

module.exports = router;
