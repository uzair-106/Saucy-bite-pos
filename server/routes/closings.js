const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken } = require('../middleware/auth');

// Auto-migrate daily_closings table (run once on load)
pool.query('ALTER TABLE daily_closings ADD COLUMN closed_by VARCHAR(100)').catch(e => { /* Ignore if exists */ });
pool.query('ALTER TABLE daily_closings ADD COLUMN total_sales NUMERIC(10, 2) DEFAULT 0').catch(e => { /* Ignore if exists */ });


// POST /api/closings/shift
// Fetches the logged in user's shift data and saves it.
router.post('/shift', authenticateToken, async (req, res) => {
  const username = req.user.username; 
  const client = await pool.connect();
  
  try {
    const lastCloseRes = await client.query('SELECT end_time FROM shift_closings WHERE username = $1 ORDER BY end_time DESC LIMIT 1', [username]);
    let lastCloseTime = lastCloseRes.rows.length > 0 ? lastCloseRes.rows[0].end_time : null;
    
    if (!lastCloseTime) {
       const today = new Date();
       today.setHours(0,0,0,0);
       lastCloseTime = today;
    }
    const now = new Date();

    const salesQuery = `
      SELECT 
        COUNT(DISTINCT o.id) as total_orders,
        SUM(t.amount) as total_sales,
        SUM(CASE WHEN t.payment_method = 'Cash' THEN t.amount ELSE 0 END) as cash_sales,
        SUM(CASE WHEN t.payment_method = 'Online' THEN t.amount ELSE 0 END) as online_sales
      FROM orders o
      LEFT JOIN transactions t ON o.id = t.order_id
      WHERE o.order_taker = $1 
      AND o.created_at > $2 
      AND o.created_at <= $3
      AND o.status = 'Completed'
    `;

    const salesRes = await client.query(salesQuery, [username, lastCloseTime, now]);
    const { total_orders, total_sales, cash_sales, online_sales } = salesRes.rows[0];

    const insertQuery = `
      INSERT INTO shift_closings (username, start_time, end_time, total_sales, total_orders, cash_sales, online_sales)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `;
    const insertRes = await client.query(insertQuery, [
      username, 
      lastCloseTime, 
      now, 
      total_sales || 0, 
      total_orders || 0, 
      cash_sales || 0, 
      online_sales || 0
    ]);

    res.status(200).json({ success: true, closing: insertRes.rows[0] });
  } catch (err) {
    console.error('Shift close error:', err);
    res.status(500).json({ error: 'Server error during shift close' });
  } finally {
    client.release();
  }
});

// POST /api/closings/daily
router.post('/daily', authenticateToken, async (req, res) => {
  const username = req.user.username;
  const client = await pool.connect();
  
  try {
    const lastCloseRes = await client.query('SELECT created_at FROM daily_closings ORDER BY created_at DESC LIMIT 1');
    const lastCloseTime = lastCloseRes.rows.length > 0 ? lastCloseRes.rows[0].created_at : new Date(0);
    const now = new Date();

    const salesQuery = `
      SELECT SUM(grand_total) as total_sales
      FROM orders
      WHERE created_at > $1 AND created_at <= $2
      AND status = 'Completed'
    `;
    const salesRes = await client.query(salesQuery, [lastCloseTime, now]);
    const total_sales = salesRes.rows[0].total_sales || 0;

    const insertQuery = `
      INSERT INTO daily_closings (closed_by, total_sales, created_at)
      VALUES ($1, $2, $3)
      RETURNING *
    `;
    const insertRes = await client.query(insertQuery, [username, total_sales, now]);

    res.status(200).json({ success: true, closing: insertRes.rows[0] });
  } catch (err) {
    console.error('Daily close error:', err);
    res.status(500).json({ error: 'Server error during daily close' });
  } finally {
    client.release();
  }
});

// GET /api/closings/shift/preview
router.get('/shift/preview', authenticateToken, async (req, res) => {
  const username = req.user.username;
  const client = await pool.connect();
  
  try {
    const lastCloseRes = await client.query('SELECT end_time FROM shift_closings WHERE username = $1 ORDER BY end_time DESC LIMIT 1', [username]);
    let lastCloseTime = lastCloseRes.rows.length > 0 ? lastCloseRes.rows[0].end_time : null;
    
    if (!lastCloseTime) {
       const today = new Date();
       today.setHours(0,0,0,0);
       lastCloseTime = today;
    }
    const now = new Date();

    const salesQuery = `
      SELECT 
        COUNT(DISTINCT o.id) as total_orders,
        SUM(t.amount) as total_sales,
        SUM(CASE WHEN t.payment_method = 'Cash' THEN t.amount ELSE 0 END) as cash_sales,
        SUM(CASE WHEN t.payment_method = 'Online' THEN t.amount ELSE 0 END) as online_sales,
        MIN(o.slip_number) as min_slip,
        MAX(o.slip_number) as max_slip
      FROM orders o
      LEFT JOIN transactions t ON o.id = t.order_id
      WHERE o.order_taker = $1 
      AND o.created_at > $2 
      AND o.created_at <= $3
      AND o.status = 'Completed' 
    `;
    const salesRes = await client.query(salesQuery, [username, lastCloseTime, now]);
    const data = salesRes.rows[0];

    res.status(200).json({ 
      success: true, 
      preview: {
        username,
        start_time: lastCloseTime,
        end_time: now,
        total_sales: data.total_sales || 0,
        total_orders: data.total_orders || 0,
        cash_sales: data.cash_sales || 0,
        online_sales: data.online_sales || 0,
        min_slip: data.min_slip,
        max_slip: data.max_slip
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Preview error' });
  } finally {
    client.release();
  }
});

// GET /api/closings/daily/preview
router.get('/daily/preview', authenticateToken, async (req, res) => {
  const username = req.user.username;
  const client = await pool.connect();
  
  try {
    const lastCloseRes = await client.query('SELECT created_at FROM daily_closings ORDER BY created_at DESC LIMIT 1');
    const lastCloseTime = lastCloseRes.rows.length > 0 ? lastCloseRes.rows[0].created_at : new Date(0);
    const now = new Date();

    const salesQuery = `
      SELECT 
        SUM(grand_total) as total_sales,
        COUNT(DISTINCT id) as total_orders,
        MIN(slip_number) as min_slip,
        MAX(slip_number) as max_slip
      FROM orders
      WHERE created_at > $1 AND created_at <= $2
      AND status = 'Completed'
    `;
    const salesRes = await client.query(salesQuery, [lastCloseTime, now]);
    const data = salesRes.rows[0];

    res.status(200).json({ 
      success: true, 
      preview: {
        closed_by: username,
        start_time: lastCloseTime,
        end_time: now,
        total_sales: data.total_sales || 0,
        total_orders: data.total_orders || 0,
        min_slip: data.min_slip,
        max_slip: data.max_slip
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Preview error' });
  } finally {
    client.release();
  }
});

module.exports = router;
