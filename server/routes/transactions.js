const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

const BUSINESS_TZ = process.env.BUSINESS_TIMEZONE || 'Asia/Karachi';

// GET transactions with date filter
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { from, to } = req.query;
    let query = `
      SELECT t.*, o.grand_total, o.subtotal, o.tax, o.status as order_status, o.slip_number, o.is_edited, o.order_taker, o.cancel_requested,
             (SELECT string_agg(qty || 'x ' || item_name, ', ') FROM order_items WHERE order_id = o.id) as items
      FROM transactions t
      JOIN orders o ON t.order_id = o.id
      WHERE COALESCE(t.is_deleted, false) = false
        AND COALESCE(o.is_deleted, false) = false
    `;
    const params = [];

    if (from) {
      params.push(from, BUSINESS_TZ);
      query += ` AND (t.created_at AT TIME ZONE $${params.length})::date >= $${params.length - 1}::date`;
    }
    if (to) {
      params.push(to, BUSINESS_TZ);
      query += ` AND (t.created_at AT TIME ZONE $${params.length})::date <= $${params.length - 1}::date`;
    }

    query += ' ORDER BY t.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET summary (cash vs card totals for date range)
router.get('/summary', authenticateToken, async (req, res) => {
  try {
    const { from, to } = req.query;
    let whereClause = 'WHERE COALESCE(is_deleted, false) = false';
    const params = [];

    if (from) {
      params.push(from, BUSINESS_TZ);
      whereClause += ` AND (created_at AT TIME ZONE $${params.length})::date >= $${params.length - 1}::date`;
    }
    if (to) {
      params.push(to, BUSINESS_TZ);
      whereClause += ` AND (created_at AT TIME ZONE $${params.length})::date <= $${params.length - 1}::date`;
    }

    const result = await pool.query(
      `SELECT 
        payment_method, 
        COUNT(*) as count, 
        SUM(amount) as total 
       FROM transactions 
       ${whereClause}
       GROUP BY payment_method`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
