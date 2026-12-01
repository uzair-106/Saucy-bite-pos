const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const net = require('net');
const QRCode = require('qrcode');
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');
const { getLanIPv4Addresses, getMdnsHostname } = require('../utils/lanDiscovery');

function hashSecret(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

function isPrivateIp(ip = '') {
  const clean = String(ip).replace(/^::ffff:/, '').trim();
  return (
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean.startsWith('192.168.') ||
    clean.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)
  );
}

async function ensureMobileTables() {
  try {
    await pool.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`).catch(() => {});
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mobile_pairing_tokens (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        token_hash TEXT UNIQUE NOT NULL,
        created_by INTEGER,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mobile_devices (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        device_name VARCHAR(120) NOT NULL,
        device_type VARCHAR(60) DEFAULT 'Mobile Browser',
        device_secret_hash TEXT NOT NULL,
        assigned_user_id INTEGER,
        assigned_username VARCHAR(100),
        assigned_role VARCHAR(50),
        ip_address VARCHAR(64),
        printer_config JSONB DEFAULT '{}'::jsonb,
        status VARCHAR(30) DEFAULT 'paired',
        is_connected BOOLEAN DEFAULT FALSE,
        last_active_at TIMESTAMPTZ DEFAULT NOW(),
        paired_at TIMESTAMPTZ DEFAULT NOW(),
        revoked_at TIMESTAMPTZ
      )
    `);
  } catch (err) {
    console.warn('[MobileAccess] ensureMobileTables warning:', err.message);
  }
}

async function getMobileConfig() {
  await ensureMobileTables();
  const res = await pool.query("SELECT value FROM system_settings WHERE key = 'mobile_access_config'");
  const defaults = {
    enabled: false,
    staticHostOverride: ''
  };
  return res.rows[0]?.value ? { ...defaults, ...res.rows[0].value } : defaults;
}

async function saveMobileConfig(cfg) {
  await pool.query(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ('mobile_access_config', $1, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify(cfg)]
  );
}

function buildPairingUrl(token, cfg) {
  const port = process.env.PORT || 5000;
  const lanAddrs = getLanIPv4Addresses();
  const host = (cfg.staticHostOverride && cfg.staticHostOverride.trim()) || lanAddrs[0]?.address || getMdnsHostname();
  const mdns = getMdnsHostname();
  return {
    pairingUrl: `http://${host}:${port}/mobile?pair=${encodeURIComponent(token)}&mdns=${encodeURIComponent(`http://${mdns}:${port}`)}`,
    host,
    mdnsHost: mdns,
    port,
    lanIps: lanAddrs.map(a => a.address)
  };
}

// Public LAN discovery/status endpoint so paired mobile devices can auto-recover if IP changed
router.get('/status', async (req, res) => {
  try {
    const cfg = await getMobileConfig();
    const lanAddrs = getLanIPv4Addresses();
    res.json({
      ok: true,
      mobileAccessEnabled: Boolean(cfg.enabled),
      mdnsHost: getMdnsHostname(),
      lanIps: lanAddrs.map(a => a.address),
      port: Number(process.env.PORT || 5000)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Pair a mobile device using a one-time / active admin QR pairing token
router.post('/pair', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket?.remoteAddress || '';
    if (!isPrivateIp(clientIp)) {
      return res.status(403).json({ error: 'Mobile pairing is restricted to the local Wi-Fi / LAN network.' });
    }

    const cfg = await getMobileConfig();
    if (!cfg.enabled) {
      return res.status(403).json({ error: 'Mobile Access is currently disabled by the administrator.' });
    }

    const { pairingToken, deviceName = 'Mobile Device', deviceType = 'Smartphone' } = req.body || {};
    if (!pairingToken) {
      return res.status(400).json({ error: 'Pairing token is required.' });
    }

    const tokenHash = hashSecret(pairingToken);
    const tokRes = await pool.query(
      `SELECT id, expires_at, revoked FROM mobile_pairing_tokens WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    if (tokRes.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid QR pairing token. Ask administrator for a fresh QR code.' });
    }
    const tok = tokRes.rows[0];
    if (tok.revoked) {
      return res.status(401).json({ error: 'This QR code has been revoked. Ask administrator to generate a new one.' });
    }
    if (new Date(tok.expires_at).getTime() < Date.now()) {
      return res.status(401).json({ error: 'This QR code has expired. Ask administrator to regenerate the QR code.' });
    }

    const deviceSecret = crypto.randomBytes(32).toString('hex');
    const deviceSecretHash = hashSecret(deviceSecret);
    const cleanIp = String(clientIp).replace(/^::ffff:/, '');

    const ins = await pool.query(
      `INSERT INTO mobile_devices (
         device_name, device_type, device_secret_hash, ip_address, status, is_connected, last_active_at, paired_at
       )
       VALUES ($1, $2, $3, $4, 'paired', true, NOW(), NOW())
       RETURNING id, device_name, device_type, ip_address, status, paired_at`,
      [String(deviceName).slice(0, 110), String(deviceType).slice(0, 50), deviceSecretHash, cleanIp]
    );

    const lanAddrs = getLanIPv4Addresses();
    res.status(201).json({
      success: true,
      deviceId: ins.rows[0].id,
      deviceToken: deviceSecret,
      device: ins.rows[0],
      serverInfo: {
        mdnsHost: getMdnsHostname(),
        lanIps: lanAddrs.map(a => a.address),
        port: Number(process.env.PORT || 5000)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Verify paired device status + update active user & IP (called after login or reconnect)
router.post('/heartbeat', authenticateToken, async (req, res) => {
  try {
    const deviceId = req.headers['x-device-id'];
    const deviceToken = req.headers['x-device-token'];
    if (!deviceId || !deviceToken) {
      return res.status(400).json({ error: 'Device pairing headers missing.' });
    }
    const cleanIp = String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
    const upd = await pool.query(
      `UPDATE mobile_devices
       SET assigned_user_id = $1,
           assigned_username = $2,
           assigned_role = $3,
           ip_address = $4,
           is_connected = true,
           last_active_at = NOW()
       WHERE id = $5 AND device_secret_hash = $6 AND status = 'paired' AND revoked_at IS NULL
       RETURNING id, device_name, device_type, assigned_username, assigned_role, printer_config, status`,
      [req.user?.id || null, req.user?.username || null, req.user?.role || null, cleanIp, deviceId, hashSecret(deviceToken)]
    );
    if (upd.rows.length === 0) {
      return res.status(401).json({ error: 'Device pairing revoked or invalid. Please re-pair with admin QR code.' });
    }
    res.json({ success: true, device: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get / Update per-device network printer configuration
router.get('/device-printer', authenticateToken, async (req, res) => {
  try {
    const deviceId = req.headers['x-device-id'];
    if (!deviceId) return res.json({ success: true, printerConfig: {} });
    const r = await pool.query('SELECT printer_config FROM mobile_devices WHERE id = $1', [deviceId]);
    res.json({ success: true, printerConfig: r.rows[0]?.printer_config || {} });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/device-printer', authenticateToken, async (req, res) => {
  try {
    const deviceId = req.headers['x-device-id'];
    const deviceToken = req.headers['x-device-token'];
    if (!deviceId || !deviceToken) {
      return res.status(400).json({ error: 'Paired device credentials required.' });
    }
    const cfg = req.body || {};
    const r = await pool.query(
      `UPDATE mobile_devices SET printer_config = $1, last_active_at = NOW()
       WHERE id = $2 AND device_secret_hash = $3 AND status = 'paired'
       RETURNING printer_config`,
      [JSON.stringify(cfg), deviceId, hashSecret(deviceToken)]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Device not found or revoked.' });
    res.json({ success: true, printerConfig: r.rows[0].printer_config });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Discover LAN thermal printers listening on port 9100 (scans current /24 subnet)
router.get('/printers/discover', authenticateToken, async (req, res) => {
  try {
    const lanAddrs = getLanIPv4Addresses();
    const primary = lanAddrs[0]?.address;
    const discovered = [];

    if (primary) {
      const prefix = primary.split('.').slice(0, 3).join('.');
      const probe = (ip) => new Promise((resolve) => {
        const sock = new net.Socket();
        sock.setTimeout(220);
        sock.connect(9100, ip, () => {
          discovered.push({ ip, port: 9100, name: `LAN Thermal Printer (${ip})` });
          sock.destroy();
          resolve();
        });
        sock.on('error', () => { sock.destroy(); resolve(); });
        sock.on('timeout', () => { sock.destroy(); resolve(); });
      });

      const batchSize = 32;
      for (let start = 1; start <= 254; start += batchSize) {
        const tasks = [];
        for (let i = start; i < start + batchSize && i <= 254; i++) {
          tasks.push(probe(`${prefix}.${i}`));
        }
        await Promise.all(tasks);
      }
    }

    // Also include saved desktop printer_settings if network printer is configured
    const savedRes = await pool.query("SELECT value FROM system_settings WHERE key = 'printer_settings'").catch(() => ({ rows: [] }));
    const saved = savedRes.rows[0]?.value;
    if (saved?.printer_type === 'network' && saved?.printer_ip) {
      if (!discovered.some(d => d.ip === saved.printer_ip)) {
        discovered.unshift({
          ip: saved.printer_ip,
          port: Number(saved.printer_port) || 9100,
          name: `Desktop Configured Printer (${saved.printer_ip})`
        });
      }
    }

    res.json({ success: true, printers: discovered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send ESC/POS Kitchen Ticket or Customer Receipt to a LAN thermal printer from desktop server
router.post('/print-ticket', authenticateToken, async (req, res) => {
  const { ip, port = 9100, text } = req.body || {};
  if (!ip || !text) {
    return res.status(400).json({ error: 'Printer IP and ticket text are required.' });
  }

  const client = new net.Socket();
  let responded = false;
  client.setTimeout(4000);

  client.connect(Number(port) || 9100, ip, () => {
    const initCmd = Buffer.from([0x1b, 0x40]);
    const cutCmd = Buffer.from([0x1d, 0x56, 0x00]);
    const body = Buffer.from(String(text), 'utf8');
    client.write(Buffer.concat([initCmd, body, Buffer.from('\n\n\n\n'), cutCmd]), () => {
      client.end();
      if (!responded) {
        responded = true;
        res.json({ success: true, message: `Printed to ${ip}:${port}` });
      }
    });
  });

  client.on('error', (err) => {
    if (!responded) {
      responded = true;
      res.status(502).json({ error: `Printer ${ip}:${port} unreachable: ${err.message}` });
    }
  });
  client.on('timeout', () => {
    client.destroy();
    if (!responded) {
      responded = true;
      res.status(504).json({ error: `Printer ${ip}:${port} timed out` });
    }
  });
});

// ---------------- ADMIN-ONLY MANAGEMENT ENDPOINTS ----------------
router.get('/config', authenticateToken, isAdmin, async (req, res) => {
  try {
    const cfg = await getMobileConfig();
    const devicesRes = await pool.query(
      `SELECT id, device_name, device_type, assigned_user_id, assigned_username, assigned_role,
              ip_address, status, is_connected, last_active_at, paired_at, revoked_at, printer_config
       FROM mobile_devices
       ORDER BY last_active_at DESC NULLS LAST, paired_at DESC`
    );

    // Check latest active non-revoked pairing token or generate one if enabled and none exists
    let activeTokenMeta = await pool.query(
      `SELECT id, expires_at FROM mobile_pairing_tokens
       WHERE revoked = FALSE AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`
    );

    res.json({
      success: true,
      enabled: Boolean(cfg.enabled),
      staticHostOverride: cfg.staticHostOverride || '',
      mdnsHost: getMdnsHostname(),
      lanIps: getLanIPv4Addresses().map(a => a.address),
      port: Number(process.env.PORT || 5000),
      hasActiveToken: activeTokenMeta.rows.length > 0,
      tokenExpiresAt: activeTokenMeta.rows[0]?.expires_at || null,
      devices: devicesRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/toggle', authenticateToken, isAdmin, async (req, res) => {
  try {
    const cfg = await getMobileConfig();
    const next = { ...cfg, enabled: Boolean(req.body?.enabled) };
    await saveMobileConfig(next);
    res.json({ success: true, config: next });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/static-host', authenticateToken, isAdmin, async (req, res) => {
  try {
    const cfg = await getMobileConfig();
    const next = { ...cfg, staticHostOverride: String(req.body?.staticHostOverride || '').trim() };
    await saveMobileConfig(next);
    res.json({ success: true, config: next });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/regenerate-qr', authenticateToken, isAdmin, async (req, res) => {
  try {
    const cfg = await getMobileConfig();
    await pool.query('UPDATE mobile_pairing_tokens SET revoked = TRUE WHERE revoked = FALSE');

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashSecret(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO mobile_pairing_tokens (token_hash, created_by, expires_at)
       VALUES ($1, $2, $3)`,
      [tokenHash, req.user?.id || null, expiresAt]
    );

    const netInfo = buildPairingUrl(rawToken, cfg);
    const qrDataUrl = await QRCode.toDataURL(netInfo.pairingUrl, { width: 260, margin: 2 });

    res.json({
      success: true,
      qrDataUrl,
      pairingUrl: netInfo.pairingUrl,
      expiresAt: expiresAt.toISOString(),
      ...netInfo
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/revoke-qr', authenticateToken, isAdmin, async (req, res) => {
  try {
    await pool.query('UPDATE mobile_pairing_tokens SET revoked = TRUE WHERE revoked = FALSE');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/:id/disconnect', authenticateToken, isAdmin, async (req, res) => {
  try {
    await pool.query('UPDATE mobile_devices SET is_connected = FALSE WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/:id/revoke', authenticateToken, isAdmin, async (req, res) => {
  try {
    await pool.query(
      `UPDATE mobile_devices SET status = 'revoked', is_connected = FALSE, revoked_at = NOW() WHERE id = $1`,
      [req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/devices/:id/repair', authenticateToken, isAdmin, async (req, res) => {
  try {
    await pool.query(
      `UPDATE mobile_devices SET status = 'paired', revoked_at = NULL WHERE id = $1`,
      [req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.hashSecret = hashSecret;
