const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken } = require('../middleware/auth');

router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        try { require('../services/syncService').notifyDataMutation('items'); } catch (_) {}
      }
    });
  }
  next();
});

// GET all items with category name
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { category, search } = req.query;
    let query = `
      SELECT i.*, c.name as category_name 
      FROM items i
      LEFT JOIN categories c ON i.category_id = c.id
      WHERE COALESCE(i.is_deleted, false) = false
    `;
    const params = [];

    if (category && category !== 'All') {
      params.push(category);
      query += ` AND c.name = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      query += ` AND i.name ILIKE $${params.length}`;
    }

    query += ' ORDER BY i.id';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET single item
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT i.*, c.name as category_name FROM items i LEFT JOIN categories c ON i.category_id = c.id WHERE i.id = $1',
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Item not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create item
router.post('/', authenticateToken, async (req, res) => {
  const { category_id, name, price, image_url, size_options, status } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO items (category_id, name, price, image_url, size_options, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING *`,
      [category_id, name, price, image_url || '', size_options || [], status || 'Active']
    );
    if (image_url && /^https?:\/\//i.test(image_url)) {
      try { require('../services/syncService').downloadImageToCache(image_url).catch(() => {}); } catch (_) {}
    }
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update item
router.put('/:id', authenticateToken, async (req, res) => {
  const role = (req.user?.role || '').toLowerCase();
  if (!['admin', 'developer'].includes(role)) {
    try {
      const permRes = await pool.query("SELECT value FROM system_settings WHERE key = 'operator_item_permissions'");
      if (!permRes.rows[0]?.value?.allow_edit) {
        return res.status(403).json({ error: 'Permission denied: Operator is not allowed to edit items.' });
      }
    } catch (e) {
      return res.status(403).json({ error: 'Permission check failed.' });
    }
  }
  const { category_id, name, price, image_url, size_options, status } = req.body;
  try {
    const result = await pool.query(
      `UPDATE items SET category_id=$1, name=$2, price=$3, image_url=$4, size_options=$5, status=$6, updated_at=NOW()
       WHERE id=$7 RETURNING *`,
      [category_id, name, price, image_url || '', size_options || [], status || 'Active', req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Item not found' });
    if (image_url && /^https?:\/\//i.test(image_url)) {
      try { require('../services/syncService').downloadImageToCache(image_url).catch(() => {}); } catch (_) {}
    }
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE item
router.delete('/:id', authenticateToken, async (req, res) => {
  const role = (req.user?.role || '').toLowerCase();
  if (!['admin', 'developer'].includes(role)) {
    try {
      const permRes = await pool.query("SELECT value FROM system_settings WHERE key = 'operator_item_permissions'");
      if (!permRes.rows[0]?.value?.allow_delete) {
        return res.status(403).json({ error: 'Permission denied: Operator is not allowed to delete items.' });
      }
    } catch (e) {
      return res.status(403).json({ error: 'Permission check failed.' });
    }
  }
  try {
    await pool.query('DELETE FROM items WHERE id = $1', [req.params.id]);
    res.json({ message: 'Item deleted successfully' });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({ error: 'Item is mapped to past orders/recipes. Please set status to "Inactive" instead.' });
    }
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
