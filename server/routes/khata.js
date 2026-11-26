const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

router.use(authenticateToken);

// Ensure idempotency_key column exists on khata_transactions for duplicate-payment protection
(async () => {
  try {
    await pool.query(`ALTER TABLE khata_transactions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100)`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_khata_trans_idempotency ON khata_transactions(idempotency_key) WHERE idempotency_key IS NOT NULL`);
  } catch (err) {
    console.warn('Khata idempotency column check warning:', err.message);
  }
})();

// ==========================================
// 1. KHATA CUSTOMERS CRUD
// ==========================================

// GET all Khata customers (with optional search, status filter)
router.get('/customers', async (req, res) => {
  try {
    const { search, status } = req.query;
    let whereClauses = [];
    let params = [];

    if (status && status !== 'all') {
      params.push(status);
      whereClauses.push(`c.status = $${params.length}`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      whereClauses.push(`(LOWER(c.name) LIKE $${params.length} OR LOWER(c.phone) LIKE $${params.length})`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const query = `
      SELECT 
        c.*,
        p.name as package_name,
        (SELECT COUNT(*) FROM khata_customer_discounts d WHERE d.customer_id = c.id AND d.is_active = true) as active_custom_rules_count
      FROM khata_customers c
      LEFT JOIN discount_packages p ON c.discount_package_id = p.id
      ${whereStr}
      ORDER BY c.name ASC
    `;

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching khata customers:', err);
    res.status(500).json({ error: 'Failed to fetch khata customers: ' + err.message });
  }
});

// GET active Khata customers for POS dropdown
router.get('/active-customers', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.id, c.name, c.phone, c.address, c.balance, c.default_discount, 
             c.discount_mode, c.discount_package_id, p.name as package_name
      FROM khata_customers c
      LEFT JOIN discount_packages p ON c.discount_package_id = p.id
      WHERE LOWER(COALESCE(c.status, 'active')) = 'active'
      ORDER BY c.name ASC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET single customer by ID with full profile & custom rules
router.get('/customers/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const custRes = await pool.query(`
      SELECT c.*, p.name as package_name, p.rules as package_rules
      FROM khata_customers c
      LEFT JOIN discount_packages p ON c.discount_package_id = p.id
      WHERE c.id = $1
    `, [id]);

    if (custRes.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Fetch custom discounts
    const rulesRes = await pool.query(`
      SELECT d.*, 
             cat.name as category_name, 
             it.name as item_name
      FROM khata_customer_discounts d
      LEFT JOIN categories cat ON d.category_id = cat.id
      LEFT JOIN items it ON d.item_id = it.id
      WHERE d.customer_id = $1
      ORDER BY d.created_at DESC
    `, [id]);

    res.json({
      customer: custRes.rows[0],
      customDiscounts: rulesRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST register new Khata customer (Admin / Developer only)
router.post('/customers', isAdmin, async (req, res) => {
  const { name, phone, address, notes, default_discount, status = 'Active', discount_mode = 'none', discount_package_id } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ error: 'Customer Name is required' });
  if (!phone || !phone.trim()) return res.status(400).json({ error: 'Phone number is required' });

  try {
    const result = await pool.query(`
      INSERT INTO khata_customers (
        name, phone, address, notes, default_discount, 
        status, discount_mode, discount_package_id, total_credit, total_paid, balance
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 0, 0)
      RETURNING *
    `, [
      name.trim(),
      phone.trim(),
      address ? address.trim() : null,
      notes ? notes.trim() : null,
      parseFloat(default_discount) || 0,
      status || 'Active',
      discount_mode || 'none',
      discount_package_id ? parseInt(discount_package_id) : null
    ]);

    res.status(201).json({ success: true, customer: result.rows[0] });
  } catch (err) {
    console.error('Error creating khata customer:', err);
    res.status(500).json({ error: 'Failed to create customer: ' + err.message });
  }
});

// PUT update customer details (Admin / Developer only)
router.put('/customers/:id', isAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, phone, address, notes, default_discount, status, discount_mode, discount_package_id } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ error: 'Customer Name is required' });
  if (!phone || !phone.trim()) return res.status(400).json({ error: 'Phone number is required' });

  try {
    const result = await pool.query(`
      UPDATE khata_customers
      SET name = $1,
          phone = $2,
          address = $3,
          notes = $4,
          default_discount = $5,
          status = $6,
          discount_mode = $7,
          discount_package_id = $8,
          updated_at = NOW()
      WHERE id = $9
      RETURNING *
    `, [
      name.trim(),
      phone.trim(),
      address ? address.trim() : null,
      notes ? notes.trim() : null,
      parseFloat(default_discount) || 0,
      status || 'Active',
      discount_mode || 'none',
      discount_package_id ? parseInt(discount_package_id) : null,
      id
    ]);

    if (result.rows.length === 0) return res.status(404).json({ error: 'Customer not found' });
    res.json({ success: true, customer: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update customer: ' + err.message });
  }
});

// ==========================================
// 2. KHATA TRANSACTIONS, ORDERS & PAYMENTS
// ==========================================

// GET order history for a specific customer
router.get('/customers/:id/orders', async (req, res) => {
  const { id } = req.params;
  try {
    const query = `
      SELECT o.id, o.slip_number, o.order_type, o.table_number, o.customer_name,
             o.subtotal, o.discount, o.grand_total, o.status, o.khata_customer_id,
             o.order_taker, o.created_at, o.discount_details,
             (SELECT COALESCE(SUM(oi.qty), 0) FROM order_items oi WHERE oi.order_id = o.id) as total_items_qty
      FROM orders o
      WHERE o.khata_customer_id = $1
         OR o.id IN (
           SELECT DISTINCT order_id FROM khata_transactions
           WHERE customer_id = $1 AND order_id IS NOT NULL
         )
      ORDER BY o.created_at DESC, o.id DESC
    `;
    const result = await pool.query(query, [id]);
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching customer order history:', err);
    res.status(500).json({ error: 'Failed to fetch customer order history: ' + err.message });
  }
});

// GET transactions for a specific customer
router.get('/customers/:id/transactions', async (req, res) => {
  const { id } = req.params;
  const { from, to } = req.query;

  let whereClauses = ['t.customer_id = $1'];
  let params = [id];

  if (from && to) {
    params.push(from, to);
    whereClauses.push(`DATE(t.created_at) >= $2 AND DATE(t.created_at) <= $3`);
  }

  try {
    const query = `
      SELECT t.*, o.slip_number, o.grand_total as order_total, o.created_at as order_date,
             o.status as order_status,
             (SELECT oi.item_name FROM order_items oi WHERE oi.order_id = t.order_id ORDER BY oi.id ASC LIMIT 1) as first_item_name
      FROM khata_transactions t
      LEFT JOIN orders o ON t.order_id = o.id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY t.created_at DESC, t.id DESC
    `;
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST add payment against customer Khata account (DEBIT transaction)
router.post('/customers/:id/payment', async (req, res) => {
  const { id } = req.params;
  const { amount, payment_method = 'Cash', notes, date, idempotency_key } = req.body;

  if (!amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
    return res.status(400).json({ error: 'Please enter a valid payment amount greater than 0.' });
  }

  const payAmount = parseFloat(parseFloat(amount).toFixed(2));
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Idempotency guard against repeated clicks / network retries
    if (idempotency_key) {
      const existing = await client.query(
        'SELECT * FROM khata_transactions WHERE idempotency_key = $1',
        [idempotency_key]
      );
      if (existing.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Payment already recorded.',
          transaction: existing.rows[0],
          newBalance: parseFloat(existing.rows[0].balance_after)
        });
      }
    }

    // 1. Lock customer row for balance update
    const custRes = await client.query('SELECT * FROM khata_customers WHERE id = $1 FOR UPDATE', [id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }
    const customer = custRes.rows[0];
    const currentBalance = parseFloat((parseFloat(customer.balance) || 0).toFixed(2));

    if (currentBalance <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Customer has no outstanding balance to settle.' });
    }

    if (Math.round(payAmount * 100) > Math.round(currentBalance * 100)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Payment amount (Rs ${payAmount.toFixed(2)}) cannot exceed the current outstanding balance (Rs ${currentBalance.toFixed(2)}).`
      });
    }

    const newBalance = Math.max(0, parseFloat((currentBalance - payAmount).toFixed(2)));
    const newTotalPaid = parseFloat(((parseFloat(customer.total_paid) || 0) + payAmount).toFixed(2));

    // 2. Insert DEBIT transaction
    const transRes = await client.query(`
      INSERT INTO khata_transactions (
        customer_id, type, amount, balance_after, payment_method, notes, recorded_by, created_at, idempotency_key
      )
      VALUES ($1, 'Debit', $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()), $8)
      RETURNING *
    `, [
      id,
      payAmount,
      newBalance,
      payment_method || 'Cash',
      notes && notes.trim() ? notes.trim() : 'Payment Received',
      req.user?.username || 'Staff',
      date ? `${date}T12:00:00Z` : null,
      idempotency_key || null
    ]);

    // 3. Update customer balance
    await client.query(`
      UPDATE khata_customers
      SET balance = $1,
          total_paid = $2,
          updated_at = NOW()
      WHERE id = $3
    `, [newBalance, newTotalPaid, id]);

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      message: `Payment of Rs ${payAmount.toFixed(2)} recorded successfully!`,
      transaction: transRes.rows[0],
      previousBalance: currentBalance,
      newBalance
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording khata payment:', err);
    res.status(500).json({ error: 'Failed to record payment: ' + err.message });
  } finally {
    client.release();
  }
});

// POST clear full outstanding dues for a Khata customer (DEBIT transaction)
router.post('/customers/:id/clear-dues', async (req, res) => {
  const { id } = req.params;
  const { payment_method = 'Cash', notes, idempotency_key } = req.body;

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    if (idempotency_key) {
      const existing = await client.query(
        'SELECT * FROM khata_transactions WHERE idempotency_key = $1',
        [idempotency_key]
      );
      if (existing.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Dues already cleared.',
          transaction: existing.rows[0],
          newBalance: parseFloat(existing.rows[0].balance_after)
        });
      }
    }

    const custRes = await client.query('SELECT * FROM khata_customers WHERE id = $1 FOR UPDATE', [id]);
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Customer not found' });
    }

    const customer = custRes.rows[0];
    const currentBalance = parseFloat((parseFloat(customer.balance) || 0).toFixed(2));

    if (currentBalance <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Customer outstanding balance is already zero.' });
    }

    const payAmount = currentBalance;
    const newTotalPaid = parseFloat(((parseFloat(customer.total_paid) || 0) + payAmount).toFixed(2));

    const transNotes = notes && notes.trim() ? `Clear Dues - ${notes.trim()}` : 'Clear Dues';

    const transRes = await client.query(`
      INSERT INTO khata_transactions (
        customer_id, type, amount, balance_after, payment_method, notes, recorded_by, created_at, idempotency_key
      )
      VALUES ($1, 'Debit', $2, 0, $3, $4, $5, NOW(), $6)
      RETURNING *
    `, [
      id,
      payAmount,
      payment_method || 'Cash',
      transNotes,
      req.user?.username || 'Staff',
      idempotency_key || null
    ]);

    await client.query(`
      UPDATE khata_customers
      SET balance = 0,
          total_paid = $1,
          updated_at = NOW()
      WHERE id = $2
    `, [newTotalPaid, id]);

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      message: `Dues of Rs ${payAmount.toFixed(2)} cleared! Balance is now Rs 0.`,
      transaction: transRes.rows[0],
      newBalance: 0
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error clearing khata dues:', err);
    res.status(500).json({ error: 'Failed to clear dues: ' + err.message });
  } finally {
    client.release();
  }
});

// POST reverse transaction (Admin / Developer)
router.post('/transactions/:id/reverse', isAdmin, async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'Reversal reason is required.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const transRes = await client.query('SELECT * FROM khata_transactions WHERE id = $1 FOR UPDATE', [id]);
    if (transRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Transaction not found' });
    }
    const trans = transRes.rows[0];
    if (trans.is_reversed) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Transaction has already been reversed.' });
    }

    const custRes = await client.query('SELECT * FROM khata_customers WHERE id = $1 FOR UPDATE', [trans.customer_id]);
    const cust = custRes.rows[0];

    const amt = parseFloat(trans.amount);
    let newBalance = parseFloat(cust.balance);
    let newTotalCredit = parseFloat(cust.total_credit);
    let newTotalPaid = parseFloat(cust.total_paid);

    if (trans.type === 'Credit') {
      // Reversing a credit reduces credit and balance
      newTotalCredit -= amt;
      newBalance -= amt;
    } else if (trans.type === 'Payment' || trans.type === 'Debit') {
      // Reversing a payment/debit reduces paid and increases balance
      newTotalPaid -= amt;
      newBalance += amt;
    }

    // Mark original transaction reversed
    await client.query(`
      UPDATE khata_transactions
      SET is_reversed = true,
          reversed_at = NOW(),
          reversed_by = $1,
          reversal_reason = $2
      WHERE id = $3
    `, [req.user?.username || 'Admin', reason.trim(), id]);

    // Insert reversal audit entry
    await client.query(`
      INSERT INTO khata_transactions (
        customer_id, order_id, type, amount, balance_after, payment_method, notes, recorded_by
      )
      VALUES ($1, $2, 'Adjustment', $3, $4, 'System Reversal', $5, $6)
    `, [
      trans.customer_id,
      trans.order_id,
      -amt,
      newBalance,
      `Reversal of Transaction #${trans.id} (${trans.type}): ${reason.trim()}`,
      req.user?.username || 'Admin'
    ]);

    // Update customer balances
    await client.query(`
      UPDATE khata_customers
      SET balance = $1,
          total_credit = $2,
          total_paid = $3,
          updated_at = NOW()
      WHERE id = $4
    `, [newBalance, newTotalCredit, newTotalPaid, trans.customer_id]);

    await client.query('COMMIT');
    res.json({ success: true, message: 'Transaction reversed successfully', newBalance });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error reversing khata transaction:', err);
    res.status(500).json({ error: 'Failed to reverse transaction: ' + err.message });
  } finally {
    client.release();
  }
});

// GET customer printable statement data
router.get('/customers/:id/statement', async (req, res) => {
  const { id } = req.params;
  const { from, to } = req.query;

  try {
    const custRes = await pool.query('SELECT * FROM khata_customers WHERE id = $1', [id]);
    if (custRes.rows.length === 0) return res.status(404).json({ error: 'Customer not found' });

    let whereClauses = ['t.customer_id = $1'];
    let params = [id];
    if (from && to) {
      params.push(from, to);
      whereClauses.push(`DATE(t.created_at) >= $2 AND DATE(t.created_at) <= $3`);
    }

    const transRes = await pool.query(`
      SELECT t.*, o.slip_number
      FROM khata_transactions t
      LEFT JOIN orders o ON t.order_id = o.id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY t.created_at ASC
    `, params);

    res.json({
      success: true,
      customer: custRes.rows[0],
      dateRange: { from: from || null, to: to || null },
      transactions: transRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. DISCOUNT PACKAGES CRUD
// ==========================================

// GET all discount packages
router.get('/packages', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT p.*, COUNT(c.id) as assigned_customers_count
      FROM discount_packages p
      LEFT JOIN khata_customers c ON c.discount_package_id = p.id
      GROUP BY p.id
      ORDER BY p.name ASC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create discount package
router.post('/packages', isAdmin, async (req, res) => {
  const { name, description, rules = [], status = 'Active' } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Package Name is required' });

  try {
    const result = await pool.query(`
      INSERT INTO discount_packages (name, description, rules, status)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [name.trim(), description ? description.trim() : null, JSON.stringify(rules), status || 'Active']);

    res.status(201).json({ success: true, package: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A package with this name already exists.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT update discount package
router.put('/packages/:id', isAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, description, rules, status } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Package Name is required' });

  try {
    const result = await pool.query(`
      UPDATE discount_packages
      SET name = $1,
          description = $2,
          rules = $3,
          status = $4,
          updated_at = NOW()
      WHERE id = $5
      RETURNING *
    `, [name.trim(), description ? description.trim() : null, JSON.stringify(rules || []), status || 'Active', id]);

    if (result.rows.length === 0) return res.status(404).json({ error: 'Package not found' });
    res.json({ success: true, package: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A package with this name already exists.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST duplicate discount package
router.post('/packages/:id/duplicate', isAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const orig = await pool.query('SELECT * FROM discount_packages WHERE id = $1', [id]);
    if (orig.rows.length === 0) return res.status(404).json({ error: 'Original package not found' });

    const p = orig.rows[0];
    const newName = `Copy of ${p.name} (${Date.now().toString().slice(-4)})`;

    const ins = await pool.query(`
      INSERT INTO discount_packages (name, description, rules, status)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [newName, p.description, JSON.stringify(p.rules), p.status]);

    res.status(201).json({ success: true, package: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE discount package
router.delete('/packages/:id', isAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    // Unassign customers first or check
    await pool.query('UPDATE khata_customers SET discount_package_id = NULL WHERE discount_package_id = $1', [id]);
    const delRes = await pool.query('DELETE FROM discount_packages WHERE id = $1 RETURNING *', [id]);
    if (delRes.rows.length === 0) return res.status(404).json({ error: 'Package not found' });
    res.json({ success: true, message: 'Package deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST assign package to multiple customers
router.post('/packages/:id/assign', isAdmin, async (req, res) => {
  const { id } = req.params;
  const { customer_ids = [] } = req.body;

  if (!Array.isArray(customer_ids) || customer_ids.length === 0) {
    return res.status(400).json({ error: 'Customer IDs array is required' });
  }

  try {
    await pool.query(`
      UPDATE khata_customers
      SET discount_package_id = $1,
          discount_mode = 'package',
          updated_at = NOW()
      WHERE id = ANY($2::int[])
    `, [id, customer_ids]);

    res.json({ success: true, message: `Package assigned to ${customer_ids.length} customer(s).` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 4. CUSTOMER CUSTOM DISCOUNT RULES
// ==========================================

// POST add customer discount rule
router.post('/customers/:id/discounts', isAdmin, async (req, res) => {
  const { id } = req.params;
  const { applies_to, category_id, item_id, discount_type = 'percent', discount_value, discount_percent, fixed_discount, start_date, expiry_date, is_active = true } = req.body;

  const validApplies = ['entire_order', 'category', 'item'];
  if (!validApplies.includes(applies_to)) {
    return res.status(400).json({ error: `applies_to must be one of: ${validApplies.join(', ')}` });
  }

  const dType = discount_type === 'fixed' ? 'fixed' : 'percent';
  const rawVal = discount_value !== undefined && discount_value !== '' ? discount_value : (dType === 'fixed' ? fixed_discount : discount_percent);
  const val = parseFloat(rawVal);
  if (isNaN(val) || val <= 0) {
    return res.status(400).json({ error: 'Please enter a valid positive discount amount.' });
  }
  if (dType === 'percent' && val > 100) {
    return res.status(400).json({ error: 'Discount percent must be between 1 and 100.' });
  }

  try {
    const result = await pool.query(`
      INSERT INTO khata_customer_discounts (
        customer_id, applies_to, category_id, item_id, discount_type, discount_value, 
        discount_percent, fixed_discount, start_date, expiry_date, is_active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `, [
      id,
      applies_to,
      applies_to === 'category' ? category_id : null,
      applies_to === 'item' ? item_id : null,
      dType,
      val,
      dType === 'percent' ? val : 0,
      dType === 'fixed' ? val : 0,
      start_date || null,
      expiry_date || null,
      is_active !== undefined ? is_active : true
    ]);

    res.status(201).json({ success: true, discountRule: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update customer discount rule
router.put('/customers/:id/discounts/:ruleId', isAdmin, async (req, res) => {
  const { id, ruleId } = req.params;
  const { applies_to, category_id, item_id, discount_type, discount_value, discount_percent, fixed_discount, start_date, expiry_date, is_active } = req.body;

  const dType = discount_type === 'fixed' ? 'fixed' : (discount_type === 'percent' ? 'percent' : undefined);
  const rawVal = discount_value !== undefined && discount_value !== '' ? discount_value : (dType === 'fixed' ? fixed_discount : discount_percent);
  const val = rawVal !== undefined ? parseFloat(rawVal) : undefined;

  try {
    const result = await pool.query(`
      UPDATE khata_customer_discounts
      SET applies_to = COALESCE($1, applies_to),
          category_id = $2,
          item_id = $3,
          discount_type = COALESCE($4, discount_type),
          discount_value = COALESCE($5, discount_value),
          discount_percent = CASE WHEN $4 = 'percent' OR ($4 IS NULL AND discount_type = 'percent') THEN COALESCE($5, discount_percent) ELSE 0 END,
          fixed_discount = CASE WHEN $4 = 'fixed' OR ($4 IS NULL AND discount_type = 'fixed') THEN COALESCE($5, fixed_discount) ELSE 0 END,
          start_date = $6,
          expiry_date = $7,
          is_active = COALESCE($8, is_active)
      WHERE id = $9 AND customer_id = $10
      RETURNING *
    `, [
      applies_to,
      category_id || null,
      item_id || null,
      dType,
      val,
      start_date,
      expiry_date,
      is_active,
      ruleId,
      id
    ]);

    if (result.rows.length === 0) return res.status(404).json({ error: 'Discount rule not found' });
    res.json({ success: true, discountRule: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE customer discount rule
router.delete('/customers/:id/discounts/:ruleId', isAdmin, async (req, res) => {
  const { id, ruleId } = req.params;
  try {
    const result = await pool.query('DELETE FROM khata_customer_discounts WHERE id = $1 AND customer_id = $2 RETURNING *', [ruleId, id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Rule not found' });
    res.json({ success: true, message: 'Discount rule deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 5. DISCOUNT CALCULATION ENGINE
// ==========================================

// Helper: Calculate discounts based on Priority:
// 1. Customer-specific custom discount
// 2. Assigned discount package
// 3. No discount (default discount fallback)
// Prevents unintended stacking
router.post('/calculate-discount', async (req, res) => {
  const { customer_id, items = [] } = req.body;

  const rawSubtotal = parseFloat(items.reduce((s, i) => s + (parseFloat(i.price || 0) * parseFloat(i.qty || 1)), 0).toFixed(2));

  if (!customer_id) {
    return res.json({
      success: true,
      discountMode: 'none',
      totalDiscount: 0,
      subtotal: rawSubtotal,
      finalTotal: rawSubtotal,
      overallDiscountType: 'None',
      appliedRules: [],
      itemDiscounts: items.map(it => ({
        id: it.id,
        name: it.name,
        qty: it.qty,
        unitPrice: it.price,
        originalTotal: parseFloat((it.price * it.qty).toFixed(2)),
        discountType: 'none',
        discountPercent: 0,
        discountAmount: 0,
        finalPrice: parseFloat((it.price * it.qty).toFixed(2)),
        ruleApplied: 'No Customer'
      }))
    });
  }

  try {
    const custRes = await pool.query(`
      SELECT c.*, p.name as package_name, p.rules as package_rules, p.status as package_status
      FROM khata_customers c
      LEFT JOIN discount_packages p ON c.discount_package_id = p.id
      WHERE c.id = $1
    `, [customer_id]);

    if (custRes.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const customer = custRes.rows[0];
    const discountMode = customer.discount_mode || 'none'; // 'custom', 'package', 'none'
    const today = new Date().toISOString().slice(0, 10);

    // Fetch items with category_id and category_name
    const itemIds = items.map(i => i.id).filter(Boolean);
    let itemMap = new Map();
    let categoryNamesMap = new Map();

    if (itemIds.length > 0) {
      const itemsDbRes = await pool.query(`
        SELECT i.id, i.name, i.category_id, c.name as category_name
        FROM items i
        LEFT JOIN categories c ON i.category_id = c.id
        WHERE i.id = ANY($1::int[])
      `, [itemIds]);

      itemsDbRes.rows.forEach(r => {
        itemMap.set(r.id, r);
        if (r.category_id && r.category_name) {
          categoryNamesMap.set(r.category_id, r.category_name);
        }
      });
    }

    let activeRules = [];
    if (discountMode === 'custom') {
      const customRulesRes = await pool.query(`
        SELECT * FROM khata_customer_discounts 
        WHERE customer_id = $1 AND is_active = true
          AND (start_date IS NULL OR start_date <= $2)
          AND (expiry_date IS NULL OR expiry_date >= $2)
      `, [customer_id, today]);
      activeRules = customRulesRes.rows.map(r => ({
        ...r,
        type: r.applies_to,
        target_id: r.applies_to === 'item' ? r.item_id : (r.applies_to === 'category' ? r.category_id : null),
        discount_type: r.discount_type || 'percent',
        discount_value: parseFloat(r.discount_value !== null && r.discount_value !== undefined ? r.discount_value : (r.discount_type === 'fixed' ? r.fixed_discount : r.discount_percent)) || 0
      }));
    } else if (discountMode === 'package' && customer.discount_package_id && customer.package_status === 'Active') {
      const rawPackageRules = Array.isArray(customer.package_rules) ? customer.package_rules : [];
      activeRules = rawPackageRules.map(r => ({
        ...r,
        applies_to: r.type,
        discount_type: r.discount_type || 'percent',
        discount_value: parseFloat(r.discount_value !== undefined ? r.discount_value : (r.discount_percent || r.fixed_discount || 0)) || 0
      }));
    }

    let calculatedItemDiscounts = [];
    let appliedRulesMap = new Map();
    let totalDiscountAmount = 0;

    for (const item of items) {
      const dbItem = itemMap.get(item.id) || {};
      const itemCatId = dbItem.category_id;
      const catName = dbItem.category_name || categoryNamesMap.get(itemCatId) || 'Category';
      const originalLineTotal = parseFloat((item.price * item.qty).toFixed(2));

      // Priority 1: Specific Item Rule
      let matchedRule = null;
      if (activeRules.length > 0) {
        matchedRule = activeRules.find(r => (r.type === 'item' || r.applies_to === 'item') && parseInt(r.target_id || r.item_id) === item.id);
        // Priority 2: Specific Category Rule
        if (!matchedRule) {
          matchedRule = activeRules.find(r => (r.type === 'category' || r.applies_to === 'category') && parseInt(r.target_id || r.category_id) === itemCatId);
        }
        // Priority 3: Entire Order Rule
        if (!matchedRule) {
          matchedRule = activeRules.find(r => r.type === 'entire_order' || r.applies_to === 'entire_order');
        }
      }

      // Priority 4: Fallback to customer default discount if no specific rule matched
      if (!matchedRule && parseFloat(customer.default_discount || 0) > 0) {
        matchedRule = {
          type: 'entire_order',
          applies_to: 'entire_order',
          discount_type: customer.default_discount_type || 'percent',
          discount_value: parseFloat(customer.default_discount),
          target_name: 'Customer Default'
        };
      }

      if (matchedRule && matchedRule.discount_value > 0) {
        const dType = matchedRule.discount_type || 'percent';
        const dVal = parseFloat(matchedRule.discount_value) || 0;
        let lineDiscount = 0;
        let rateFormatted = '';
        let targetLabel = '';

        if (dType === 'percent') {
          lineDiscount = parseFloat(((originalLineTotal * dVal) / 100).toFixed(2));
          rateFormatted = `${dVal}%`;
        } else {
          // Fixed discount per unit
          lineDiscount = parseFloat(Math.min(originalLineTotal, dVal * item.qty).toFixed(2));
          rateFormatted = `Rs. ${dVal}`;
        }

        lineDiscount = Math.min(originalLineTotal, Math.max(0, lineDiscount));
        totalDiscountAmount += lineDiscount;

        if (matchedRule.type === 'item' || matchedRule.applies_to === 'item') {
          targetLabel = item.name;
        } else if (matchedRule.type === 'category' || matchedRule.applies_to === 'category') {
          targetLabel = `${catName} Category`;
        } else {
          targetLabel = 'Order';
        }

        const summaryDisplay = `${targetLabel} – ${rateFormatted} Discount`;
        const ruleKey = `${dType}_${matchedRule.type || matchedRule.applies_to}_${matchedRule.target_id || matchedRule.item_id || matchedRule.category_id || 'order'}`;

        if (!appliedRulesMap.has(ruleKey)) {
          appliedRulesMap.set(ruleKey, {
            description: `${targetLabel} Discount`,
            targetLabel,
            discountType: dType,
            rate: dVal,
            rateFormatted,
            summaryDisplay,
            totalAmount: 0,
            itemCount: 0
          });
        }
        const ruleAgg = appliedRulesMap.get(ruleKey);
        ruleAgg.totalAmount = parseFloat((ruleAgg.totalAmount + lineDiscount).toFixed(2));
        ruleAgg.itemCount += item.qty;

        calculatedItemDiscounts.push({
          id: item.id,
          name: item.name,
          qty: item.qty,
          unitPrice: item.price,
          originalTotal: originalLineTotal,
          discountType: dType,
          discountValue: dVal,
          discountRateLabel: rateFormatted,
          discountAmount: lineDiscount,
          finalPrice: parseFloat((originalLineTotal - lineDiscount).toFixed(2)),
          ruleApplied: summaryDisplay
        });
      } else {
        calculatedItemDiscounts.push({
          id: item.id,
          name: item.name,
          qty: item.qty,
          unitPrice: item.price,
          originalTotal: originalLineTotal,
          discountType: 'none',
          discountValue: 0,
          discountRateLabel: '0%',
          discountAmount: 0,
          finalPrice: originalLineTotal,
          ruleApplied: 'None'
        });
      }
    }

    const appliedRules = Array.from(appliedRulesMap.values()).map(r => ({
      ...r,
      slipDisplay: r.discountType === 'percent'
        ? `${r.rateFormatted} (Rs. ${r.totalAmount.toFixed(2)})`
        : `Rs. ${r.totalAmount.toFixed(2)}`
    }));

    const hasPercent = appliedRules.some(r => r.discountType === 'percent' && r.totalAmount > 0);
    const hasFixed = appliedRules.some(r => r.discountType === 'fixed' && r.totalAmount > 0);

    let overallDiscountType = 'None';
    if (hasPercent && hasFixed) {
      overallDiscountType = 'Both';
    } else if (hasPercent) {
      overallDiscountType = 'Percentage';
    } else if (hasFixed) {
      overallDiscountType = 'Fixed Amount';
    }

    const subtotal = rawSubtotal;
    const totalDiscount = parseFloat(totalDiscountAmount.toFixed(2));
    const finalTotal = parseFloat(Math.max(0, subtotal - totalDiscount).toFixed(2));

    res.json({
      success: true,
      customerId: customer.id,
      customerName: customer.name,
      discountMode,
      packageName: customer.package_name || null,
      subtotal,
      totalDiscount,
      finalTotal,
      overallDiscountType,
      appliedRules,
      itemDiscounts: calculatedItemDiscounts
    });
  } catch (err) {
    console.error('Error calculating discounts:', err);
    res.status(500).json({ error: 'Failed to calculate discounts: ' + err.message });
  }
});

module.exports = router;
