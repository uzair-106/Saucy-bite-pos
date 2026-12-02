const express = require('express');
const router = express.Router();
const net = require('net');
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

// Default Print Slip Settings (Developer Only)
const DEFAULT_PRINT_SLIP_SETTINGS = {
  show_logo: true,
  show_name_top: true,
  restaurant_name: 'Saucy Bite',
  show_tagline: true,
  restaurant_tagline: 'THE TASTE SPECIALIST',
  show_opening_time: true,
  opening_time: '11:00 AM - 01:00 AM',
  show_address_top: true,
  restaurant_address: 'Ahmad Town, Jaranwala Road, Khurrianwala',

  // Bottom Section
  show_name_bottom: true,
  show_address_bottom: true,
  show_contact_number: true,
  restaurant_phone: '0306-7086964 / 0306-4446961',
  show_additional_contact: true,
  additional_contact: '0329-4265308',

  // Company / Developer Branding (Developer Only)
  show_company_website: true,
  company_website: 'aziboptic.com',
  show_company_phone: true,
  company_phone: '0300-1234567'
};

// Default Basic Printer Settings (Accessible by Admin and Developer)
const DEFAULT_PRINTER_SETTINGS = {
  printer_type: 'usb', // 'usb' or 'network'
  printer_ip: '',
  printer_port: 9100
};

// Default Expenses and Khata Settings
const DEFAULT_EXPENSES_SETTINGS = {
  enable_salary: true,
  enable_manual_production_cost: true,
  enable_auto_production_cost: false,
  roles_expenses_edit: ['Admin', 'Developer'],
  roles_khata_access: ['Admin', 'Operator', 'Developer'],
  roles_khata_manage: ['Admin', 'Developer'],
  roles_discount_manage: ['Admin', 'Developer']
};

// GET setting by key
router.get('/:key', async (req, res) => {
  try {
    const { key } = req.params;
    const result = await pool.query('SELECT value FROM system_settings WHERE key = $1', [key]);
    if (result.rows.length === 0) {
      if (key === 'print_slip_settings') {
        return res.json({ success: true, value: DEFAULT_PRINT_SLIP_SETTINGS });
      }
      if (key === 'printer_settings') {
        return res.json({ success: true, value: DEFAULT_PRINTER_SETTINGS });
      }
      if (key === 'expenses_settings') {
        return res.json({ success: true, value: DEFAULT_EXPENSES_SETTINGS });
      }
      if (key === 'single_item_click_behavior') {
        return res.json({ success: true, value: 'direct' });
      }
      if (key === 'duplicate_item_protection') {
        return res.json({ success: true, value: true });
      }
      if (key === 'stock_deduction_settings') {
        return res.json({ success: true, value: { policy: 'protect_negative' } });
      }
      if (key === 'operator_item_permissions') {
        return res.json({ success: true, value: { allow_edit: false, allow_delete: false } });
      }
      if (key === 'stock_manager_permissions') {
        return res.json({ success: true, value: { allow_minus: false } });
      }
      if (key === 'show_menu_images') {
        return res.json({ success: true, value: { enabled: true } });
      }
      if (key === 'table_selection_settings') {
        return res.json({ success: true, value: { enabled: true } });
      }
      return res.json({ success: true, value: null });
    }

    let val = result.rows[0].value;
    if (key === 'print_slip_settings') {
      val = { ...DEFAULT_PRINT_SLIP_SETTINGS, ...val };
    } else if (key === 'printer_settings') {
      val = { ...DEFAULT_PRINTER_SETTINGS, ...val };
    } else if (key === 'expenses_settings') {
      val = { ...DEFAULT_EXPENSES_SETTINGS, ...val };
    } else if (key === 'single_item_click_behavior') {
      val = val?.behavior || val || 'direct';
    } else if (key === 'duplicate_item_protection') {
      val = typeof val === 'object' && val !== null ? (val.enabled ?? true) : Boolean(val);
    } else if (key === 'stock_deduction_settings') {
      val = typeof val === 'object' && val !== null ? val : { policy: val || 'protect_negative' };
    }
    res.json({ success: true, value: val });
  } catch (err) {
    console.error('Error getting setting:', err);
    res.status(500).json({ error: err.message });
  }
});

// Network Print Proxy endpoint
router.post('/print/network', authenticateToken, async (req, res) => {
  const { ip, port = 9100, text, rawData } = req.body;
  if (!ip) {
    return res.status(400).json({ error: 'Thermal Printer IP address is required' });
  }

  const client = new net.Socket();
  let responded = false;

  client.setTimeout(4000);

  client.connect(Number(port) || 9100, ip, () => {
    // ESC/POS initialize: ESC @ (0x1B, 0x40)
    const initCmd = Buffer.from([0x1b, 0x40]);
    // Cut paper command: GS V 0 (0x1D, 0x56, 0x00)
    const cutCmd = Buffer.from([0x1d, 0x56, 0x00]);

    const content = Buffer.from(text || rawData || 'Test Print', 'utf-8');
    const fullBuffer = Buffer.concat([initCmd, content, Buffer.from('\n\n\n\n'), cutCmd]);

    client.write(fullBuffer, () => {
      client.end();
      if (!responded) {
        responded = true;
        return res.json({ success: true, message: `Slip sent to network printer at ${ip}:${port}` });
      }
    });
  });

  client.on('error', (err) => {
    console.error('Thermal network printer error:', err.message);
    if (!responded) {
      responded = true;
      return res.status(500).json({ error: `Failed to connect to printer at ${ip}: ${err.message}` });
    }
  });

  client.on('timeout', () => {
    client.destroy();
    if (!responded) {
      responded = true;
      return res.status(504).json({ error: `Connection to thermal printer at ${ip} timed out` });
    }
  });
});

// POST setting by key
router.post('/:key', authenticateToken, (req, res, next) => {
  const { key } = req.params;
  const userRole = (req.user?.role || '').toLowerCase();

  // Developer-only settings
  if (key === 'print_slip_settings' || key === 'single_item_click_behavior' || key === 'duplicate_item_protection') {
    if (userRole !== 'developer') {
      return res.status(403).json({ error: 'Developer role required to access or modify this setting.' });
    }
    return next();
  }

  // system_locked, target_revenue, operator_item_permissions, and stock_manager_permissions require Admin or Developer
  if (key === 'system_locked' || key === 'target_revenue' || key === 'operator_item_permissions' || key === 'stock_manager_permissions') {
    return isAdmin(req, res, next);
  }

  next();
}, async (req, res) => {
  try {
    const { key } = req.params;
    const value = req.body;

    await pool.query(
      `INSERT INTO system_settings (key, value, updated_at) 
       VALUES ($1, $2, NOW()) 
       ON CONFLICT (key) 
       DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, JSON.stringify(value)]
    );
    if (!['desktop_sync_config', 'desktop_db_config'].includes(key)) {
      try {
        const syncService = require('../services/syncService');
        syncService.notifyDataMutation('system_settings');
        syncService.emit('sync-pulled', { pulled: 1, tables: ['system_settings'], source: 'local-lan' });
      } catch (_) { }
    }
    res.json({ success: true, key, value });
  } catch (err) {
    console.error('Error saving setting:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
