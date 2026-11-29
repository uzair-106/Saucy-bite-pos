const jwt = require('jsonwebtoken');
const crypto = require('crypto');

function hashDeviceSecret(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

// Middleware to authenticate JWT token (and paired mobile device token if present)
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Access denied' });

  jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret', async (err, user) => {
    if (err) return res.status(403).json({ error: 'Session expired. Please sign in again.' });
    req.user = user;

    const pool = require('../db');

    // Enforce mobile device pairing validity when request comes from a paired mobile client
    const deviceId = req.headers['x-device-id'];
    const deviceToken = req.headers['x-device-token'];
    if (deviceId || deviceToken) {
      if (!deviceId || !deviceToken) {
        return res.status(401).json({ error: 'Incomplete mobile device pairing credentials.' });
      }
      try {
        const cfgRes = await pool.query("SELECT value FROM system_settings WHERE key = 'mobile_access_config'");
        if (cfgRes.rows[0]?.value?.enabled === false) {
          return res.status(403).json({ error: 'Mobile Access has been disabled by the administrator.' });
        }
        const devRes = await pool.query(
          `SELECT id, status, revoked_at FROM mobile_devices
           WHERE id = $1 AND device_secret_hash = $2 LIMIT 1`,
          [deviceId, hashDeviceSecret(deviceToken)]
        );
        if (devRes.rows.length === 0 || devRes.rows[0].status !== 'paired' || devRes.rows[0].revoked_at) {
          return res.status(401).json({ error: 'Device pairing revoked. Please scan the admin QR code again.' });
        }
        pool.query('UPDATE mobile_devices SET last_active_at = NOW(), is_connected = true WHERE id = $1', [deviceId]).catch(() => {});
      } catch (devErr) {
        return res.status(500).json({ error: 'Device verification failed.' });
      }
    }

    // Check system lock for non-developers
    if (user?.role?.toLowerCase() !== 'developer') {
      try {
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
