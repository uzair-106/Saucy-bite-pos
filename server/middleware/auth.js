const jwt = require('jsonwebtoken');

// Middleware to authenticate JWT token
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Access denied' });

  jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret', async (err, user) => {
    if (err) return res.status(403).json({ error: 'Session expired. Please sign in again.' });
    req.user = user;

    // Check system lock for non-developers
    if (user?.role?.toLowerCase() !== 'developer') {
      try {
        const pool = require('../db');
        const result = await pool.query("SELECT value FROM system_settings WHERE key = 'system_locked'");
        if (result.rows.length > 0 && result.rows[0].value && result.rows[0].value.value === true) {
          return res.status(423).json({ error: 'System is locked due to pending payments.' });
        }
      } catch (dbErr) {
        console.error('Error checking system lock:', dbErr);
      }
    }

    next();
  });
};

const isAdmin = (req, res, next) => {
  const role = req.user?.role?.toLowerCase();
  if (role === 'admin' || role === 'developer') {
    next();
  } else {
    res.status(403).json({ error: 'Admin access required' });
  }
};

module.exports = { authenticateToken, isAdmin };
