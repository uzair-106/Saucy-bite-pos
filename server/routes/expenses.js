const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken, isAdmin } = require('../middleware/auth');

router.use(authenticateToken);
router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        try { require('../services/syncService').notifyDataMutation('expenses'); } catch (_) {}
      }
    });
  }
  next();
});

const BUSINESS_TZ = process.env.BUSINESS_TIMEZONE || 'Asia/Karachi';
function getBusinessDateStr(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

// Helper to fetch expenses settings
async function getExpensesSettings() {
  const res = await pool.query("SELECT value FROM system_settings WHERE key = 'expenses_settings'");
  const defaults = {
    enable_salary: true,
    enable_manual_production_cost: true,
    enable_auto_production_cost: false,
    roles_expenses_edit: ['Admin', 'Developer']
  };
  if (res.rows.length === 0 || !res.rows[0].value) return defaults;
  return { ...defaults, ...res.rows[0].value };
}

// GET all expenses with filtering & summary totals
router.get('/', async (req, res) => {
  try {
    const { from, to, preset, category, search } = req.query;
    const settings = await getExpensesSettings();

    let startDate, endDate;
    const now = new Date();
    const todayBizStr = getBusinessDateStr(now);

    if (preset === 'today') {
      startDate = todayBizStr;
      endDate = todayBizStr;
    } else if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = getBusinessDateStr(y);
      startDate = yStr;
      endDate = yStr;
    } else if (preset === 'this_week') {
      const curr = new Date(now);
      const first = curr.getDate() - curr.getDay(); // First day is Sunday
      const firstDay = new Date(curr.setDate(first));
      startDate = getBusinessDateStr(firstDay);
      endDate = todayBizStr;
    } else if (preset === 'this_month') {
      const [yr, mo] = todayBizStr.split('-');
      startDate = `${yr}-${mo}-01`;
      endDate = todayBizStr;
    } else if (from && to) {
      startDate = from;
      endDate = to;
    } else {
      // Default: this month
      const [yr, mo] = todayBizStr.split('-');
      startDate = `${yr}-${mo}-01`;
      endDate = todayBizStr;
    }

    // Build conditions for expenses query
    let whereClauses = ['is_deleted = false'];
    let params = [];

    if (startDate && endDate) {
      params.push(startDate, endDate);
      whereClauses.push(`expense_date >= $${params.length - 1} AND expense_date <= $${params.length}`);
    }

    if (category && category !== 'all') {
      params.push(category);
      whereClauses.push(`category = $${params.length}`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      whereClauses.push(`(LOWER(expense_name) LIKE $${params.length} OR LOWER(notes) LIKE $${params.length} OR LOWER(subcategory) LIKE $${params.length})`);
    }

    // If salary is disabled in settings, hide Salary from normal query unless user explicitly filters for it
    if (!settings.enable_salary && (!category || category === 'all')) {
      whereClauses.push("category != 'Salary'");
    }

    const query = `
      SELECT id, category, subcategory, expense_name, amount, quantity, billing_period, 
             expense_date, notes, user_id, user_name, reference_id, edit_history, created_at
      FROM expenses
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY expense_date DESC, created_at DESC
    `;
    const result = await pool.query(query, params);

    // Compute category-wise totals for selected date range
    let summaryWhere = ['is_deleted = false'];
    let summaryParams = [startDate, endDate];
    summaryWhere.push('expense_date >= $1 AND expense_date <= $2');

    const catQuery = `
      SELECT category, subcategory, SUM(amount) as total_amount, COUNT(*) as count
      FROM expenses
      WHERE ${summaryWhere.join(' AND ')}
      GROUP BY category, subcategory
    `;
    const catResult = await pool.query(catQuery, summaryParams);

    const categoryTotals = {
      Utility: 0,
      Fuel: 0,
      Cylinder: 0,
      Salary: 0,
      Other: 0,
      ManualProductionCost: 0,
      AutoProductionCost: 0,
      GrandTotal: 0
    };

    const utilityBreakdown = {
      'Gas Bill': 0,
      'Electricity Bill': 0,
      'Internet Bill': 0,
      'Other Utility': 0
    };

    catResult.rows.forEach(r => {
      const amt = parseFloat(r.total_amount) || 0;
      if (r.category === 'Utility') {
        categoryTotals.Utility += amt;
        if (utilityBreakdown.hasOwnProperty(r.subcategory)) {
          utilityBreakdown[r.subcategory] += amt;
        } else {
          utilityBreakdown['Other Utility'] += amt;
        }
      } else if (r.category === 'Fuel') {
        categoryTotals.Fuel += amt;
      } else if (r.category === 'Cylinder') {
        categoryTotals.Cylinder += amt;
      } else if (r.category === 'Salary') {
        if (settings.enable_salary) {
          categoryTotals.Salary += amt;
        }
      } else if (r.category === 'Production Cost') {
        // Direct production cost expense entries
        categoryTotals.ManualProductionCost += amt;
      } else {
        categoryTotals.Other += amt;
      }
    });

    // Check manual production cost from daily_production_consumption if setting is enabled
    // Note: if manual consumption is synced to expenses via reference_id, it is already in categoryTotals.ManualProductionCost
    // If not recorded in expenses directly, we calculate from daily_production_consumption:
    if (settings.enable_manual_production_cost) {
      const manualProdQuery = await pool.query(`
        SELECT COALESCE(SUM(production_cost + wastage_cost), 0) as total_manual_cost
        FROM daily_production_consumption
        WHERE consumption_date >= $1 AND consumption_date <= $2 AND is_finalized = true
      `, [startDate, endDate]);
      const manualProdTotal = parseFloat(manualProdQuery.rows[0]?.total_manual_cost) || 0;

      // Use whichever is tracked (if expenses already has prod_manual_ records, take max to avoid double-counting)
      if (categoryTotals.ManualProductionCost === 0 && manualProdTotal > 0) {
        categoryTotals.ManualProductionCost = manualProdTotal;
      }
    } else {
      categoryTotals.ManualProductionCost = 0;
    }

    // Automatic production cost calculation from order_item_usage
    if (settings.enable_auto_production_cost) {
      const autoProdQuery = await pool.query(`
        SELECT COALESCE(SUM(quantity_used * cost_at_time), 0) as total_auto_cost
        FROM order_item_usage
        WHERE DATE(created_at) >= $1 AND DATE(created_at) <= $2
      `, [startDate, endDate]);
      categoryTotals.AutoProductionCost = parseFloat(autoProdQuery.rows[0]?.total_auto_cost) || 0;
    } else {
      categoryTotals.AutoProductionCost = 0;
    }

    // Grand total expenses calculation
    categoryTotals.GrandTotal = 
      categoryTotals.Utility + 
      categoryTotals.Fuel + 
      categoryTotals.Cylinder + 
      (settings.enable_salary ? categoryTotals.Salary : 0) + 
      categoryTotals.Other + 
      (settings.enable_manual_production_cost ? categoryTotals.ManualProductionCost : 0) + 
      (settings.enable_auto_production_cost ? categoryTotals.AutoProductionCost : 0);

    // Fuel Specific Summary (Today vs Monthly in business timezone)
    const todayStr = getBusinessDateStr(now);
    const [bYr, bMo] = todayStr.split('-');
    const monthStartStr = `${bYr}-${bMo}-01`;

    const fuelStats = await pool.query(`
      SELECT 
        COALESCE(SUM(CASE WHEN expense_date = $1 THEN amount ELSE 0 END), 0) as today_fuel,
        COALESCE(SUM(CASE WHEN expense_date >= $2 AND expense_date <= $1 THEN amount ELSE 0 END), 0) as monthly_fuel
      FROM expenses
      WHERE category = 'Fuel' AND is_deleted = false
    `, [todayStr, monthStartStr]);

    // Cylinder Specific Summary (Today vs Monthly)
    const cylinderStats = await pool.query(`
      SELECT 
        COALESCE(SUM(CASE WHEN expense_date = $1 THEN amount ELSE 0 END), 0) as today_cylinder,
        COALESCE(SUM(CASE WHEN expense_date >= $2 AND expense_date <= $1 THEN amount ELSE 0 END), 0) as monthly_cylinder,
        COALESCE(SUM(CASE WHEN expense_date >= $2 AND expense_date <= $1 THEN quantity ELSE 0 END), 0) as monthly_qty
      FROM expenses
      WHERE category = 'Cylinder' AND is_deleted = false
    `, [todayStr, monthStartStr]);

    // Today's total expenses
    const todayExpensesRes = await pool.query(`
      SELECT COALESCE(SUM(amount), 0) as today_total
      FROM expenses
      WHERE expense_date = $1 AND is_deleted = false
      ${!settings.enable_salary ? "AND category != 'Salary'" : ""}
    `, [todayStr]);

    res.json({
      success: true,
      settings,
      dateRange: { startDate, endDate, preset },
      expenses: result.rows,
      categoryTotals,
      utilityBreakdown,
      fuelSummary: {
        todayTotal: parseFloat(fuelStats.rows[0]?.today_fuel) || 0,
        monthlyTotal: parseFloat(fuelStats.rows[0]?.monthly_fuel) || 0
      },
      cylinderSummary: {
        todayTotal: parseFloat(cylinderStats.rows[0]?.today_cylinder) || 0,
        monthlyTotal: parseFloat(cylinderStats.rows[0]?.monthly_cylinder) || 0,
        monthlyQty: parseFloat(cylinderStats.rows[0]?.monthly_qty) || 0
      },
      todayTotalExpenses: parseFloat(todayExpensesRes.rows[0]?.today_total) || 0
    });
  } catch (err) {
    console.error('Error fetching expenses:', err);
    res.status(500).json({ error: 'Failed to fetch expenses: ' + err.message });
  }
});

// POST create expense
router.post('/', async (req, res) => {
  const { category, subcategory, expense_name, amount, quantity, billing_period, expense_date, notes } = req.body;

  if (!category || !amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
    return res.status(400).json({ error: 'Category and valid amount (> 0) are required.' });
  }

  const validCategories = ['Utility', 'Fuel', 'Cylinder', 'Salary', 'Other', 'Production Cost'];
  if (!validCategories.includes(category)) {
    return res.status(400).json({ error: `Invalid category. Must be one of: ${validCategories.join(', ')}` });
  }

  const finalDate = expense_date || getBusinessDateStr();
  const finalAmount = parseFloat(amount);
  const finalQty = quantity ? parseFloat(quantity) : (category === 'Cylinder' ? 1 : 1);
  const finalName = expense_name && expense_name.trim() 
    ? expense_name.trim() 
    : (subcategory ? `${subcategory} - Rs ${finalAmount}` : `${category} Expense`);

  // Prevent duplicate billing periods for recurring utilities (Gas, Electricity, Internet)
  if (category === 'Utility' && ['Gas Bill', 'Electricity Bill', 'Internet Bill'].includes(subcategory)) {
    if (!billing_period || !billing_period.trim()) {
      return res.status(400).json({ error: `Billing period (e.g. YYYY-MM) is required for ${subcategory}.` });
    }

    const checkDupe = await pool.query(
      `SELECT id, expense_name, amount, expense_date 
       FROM expenses 
       WHERE category = 'Utility' 
         AND subcategory = $1 
         AND billing_period = $2 
         AND is_deleted = false`,
      [subcategory, billing_period.trim()]
    );

    if (checkDupe.rows.length > 0) {
      const existing = checkDupe.rows[0];
      return res.status(409).json({
        error: `A bill for ${subcategory} for billing period "${billing_period}" already exists (Recorded: Rs ${existing.amount} on ${new Date(existing.expense_date).toISOString().slice(0,10)}). To update this bill, edit the existing entry.`
      });
    }
  }

  const client = await pool.connect();
  try {
    const userId = req.user?.id || null;
    const userName = req.user?.username || 'Staff';

    const insertResult = await client.query(`
      INSERT INTO expenses (
        category, subcategory, expense_name, amount, quantity, 
        billing_period, expense_date, notes, user_id, user_name
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `, [
      category,
      subcategory || null,
      finalName,
      finalAmount,
      finalQty,
      billing_period ? billing_period.trim() : null,
      finalDate,
      notes || null,
      userId,
      userName
    ]);

    res.status(201).json({ success: true, expense: insertResult.rows[0] });
  } catch (err) {
    console.error('Error creating expense:', err);
    res.status(500).json({ error: 'Failed to record expense: ' + err.message });
  } finally {
    client.release();
  }
});

// PUT update expense (Admin & Developer with audit trail)
router.put('/:id', isAdmin, async (req, res) => {
  const { id } = req.params;
  const { category, subcategory, expense_name, amount, quantity, billing_period, expense_date, notes } = req.body;

  if (amount && (isNaN(parseFloat(amount)) || parseFloat(amount) <= 0)) {
    return res.status(400).json({ error: 'Amount must be greater than 0.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query('SELECT * FROM expenses WHERE id = $1 AND is_deleted = false FOR UPDATE', [id]);
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense record not found or already deleted.' });
    }
    const current = existingRes.rows[0];

    // Check duplicate billing period if subcategory or billing_period changed
    const newSubcat = subcategory !== undefined ? subcategory : current.subcategory;
    const newPeriod = billing_period !== undefined ? (billing_period ? billing_period.trim() : null) : current.billing_period;
    const newCat = category || current.category;

    if (newCat === 'Utility' && ['Gas Bill', 'Electricity Bill', 'Internet Bill'].includes(newSubcat) && newPeriod) {
      const dupeCheck = await client.query(
        `SELECT id FROM expenses 
         WHERE category = 'Utility' AND subcategory = $1 AND billing_period = $2 AND id != $3 AND is_deleted = false`,
        [newSubcat, newPeriod, id]
      );
      if (dupeCheck.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: `Another record for ${newSubcat} for period "${newPeriod}" already exists.` });
      }
    }

    // Prepare audit trail
    const editHistory = Array.isArray(current.edit_history) ? current.edit_history : [];
    editHistory.push({
      edited_at: new Date().toISOString(),
      edited_by: req.user?.username || 'Admin',
      previous_data: {
        category: current.category,
        subcategory: current.subcategory,
        expense_name: current.expense_name,
        amount: current.amount,
        quantity: current.quantity,
        billing_period: current.billing_period,
        expense_date: current.expense_date,
        notes: current.notes
      }
    });

    const updateRes = await client.query(`
      UPDATE expenses
      SET category = COALESCE($1, category),
          subcategory = $2,
          expense_name = COALESCE($3, expense_name),
          amount = COALESCE($4, amount),
          quantity = COALESCE($5, quantity),
          billing_period = $6,
          expense_date = COALESCE($7, expense_date),
          notes = $8,
          edit_history = $9
      WHERE id = $10
      RETURNING *
    `, [
      category || current.category,
      newSubcat,
      expense_name || current.expense_name,
      amount ? parseFloat(amount) : current.amount,
      quantity !== undefined ? parseFloat(quantity) : current.quantity,
      newPeriod,
      expense_date || current.expense_date,
      notes !== undefined ? notes : current.notes,
      JSON.stringify(editHistory),
      id
    ]);

    await client.query('COMMIT');
    res.json({ success: true, expense: updateRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error updating expense:', err);
    res.status(500).json({ error: 'Failed to update expense: ' + err.message });
  } finally {
    client.release();
  }
});

// DELETE soft delete expense (Admin & Developer)
router.delete('/:id', isAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      UPDATE expenses
      SET is_deleted = true,
          deleted_at = NOW(),
          deleted_by = $1
      WHERE id = $2 AND is_deleted = false
      RETURNING id, expense_name, amount
    `, [req.user?.username || 'Admin', id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Expense record not found or already deleted.' });
    }

    res.json({ success: true, message: 'Expense deleted successfully', deleted: result.rows[0] });
  } catch (err) {
    console.error('Error deleting expense:', err);
    res.status(500).json({ error: 'Failed to delete expense: ' + err.message });
  }
});

// GET category breakdown / chart data for reporting
router.get('/reports/breakdown', async (req, res) => {
  try {
    const { year = new Date().getFullYear(), month } = req.query;

    let dateFilter = `EXTRACT(YEAR FROM expense_date) = $1`;
    let params = [year];

    if (month) {
      params.push(month);
      dateFilter += ` AND EXTRACT(MONTH FROM expense_date) = $2`;
    }

    const result = await pool.query(`
      SELECT 
        TO_CHAR(expense_date, 'YYYY-MM-DD') as day,
        category,
        SUM(amount) as daily_total
      FROM expenses
      WHERE is_deleted = false AND ${dateFilter}
      GROUP BY TO_CHAR(expense_date, 'YYYY-MM-DD'), category
      ORDER BY day ASC
    `, params);

    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
