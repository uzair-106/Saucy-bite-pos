const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticateToken } = require('../middleware/auth');

const BUSINESS_TZ = process.env.BUSINESS_TIMEZONE || 'Asia/Karachi';

// GET comprehensive stats for Dashboard
router.get('/', authenticateToken, async (req, res) => {
  try {
    // Total Saleh (Today's completed orders grand total in business timezone)
    const totalSaleResult = await pool.query(`
      SELECT COALESCE(SUM(grand_total), 0) as total_sale
      FROM orders
      WHERE (created_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date
        AND status = 'Completed'
        AND COALESCE(is_deleted, false) = false
    `, [BUSINESS_TZ]);

    // Daily Revenue (Today's Sales - Produce Cost)
    const dailyRevenueResult = await pool.query(`
      WITH recipe_costs AS (
        SELECT 
          r.item_id,
          SUM(r.quantity_used * s.price_per_unit) as produce_cost_per_unit
        FROM recipes r
        JOIN stock s ON r.stock_id = s.id
        GROUP BY r.item_id
      ),
      day_items AS (
        SELECT 
          oi.item_id,
          SUM(oi.qty) as total_qty,
          SUM(oi.qty * oi.unit_price) as total_price,
          SUM(CASE 
            WHEN o.subtotal > 0 THEN (oi.qty * oi.unit_price / o.subtotal) * o.discount 
            ELSE 0 
          END) as total_discount
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        WHERE o.status = 'Completed'
          AND COALESCE(o.is_deleted, false) = false
          AND (o.created_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date
        GROUP BY oi.item_id
      )
      SELECT 
        COALESCE(SUM((s.total_price - s.total_discount) - (COALESCE(rc.produce_cost_per_unit, 0) * s.total_qty)), 0) as revenue,
        COALESCE(SUM(COALESCE(rc.produce_cost_per_unit, 0) * s.total_qty), 0) as product_cost
      FROM day_items s
      LEFT JOIN recipe_costs rc ON s.item_id = rc.item_id
    `, [BUSINESS_TZ]);

    // Total fulfilled orders today
    const totalOrdersResult = await pool.query(`
      SELECT COUNT(*) as count FROM orders
      WHERE (created_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date
        AND status = 'Completed'
        AND COALESCE(is_deleted, false) = false
    `, [BUSINESS_TZ]);

    // Guest Today (Today's total orders excluding cancelled)
    const guestsTodayResult = await pool.query(`
      SELECT COUNT(*) as count FROM orders
      WHERE (created_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date
        AND status != 'Cancelled'
        AND COALESCE(is_deleted, false) = false
    `, [BUSINESS_TZ]);

    // Yesterday's completed orders & sales for comparison
    const yesterdayResult = await pool.query(`
      SELECT 
        COALESCE(SUM(grand_total), 0) as yesterday_sale,
        COUNT(*) as yesterday_orders
      FROM orders
      WHERE (created_at AT TIME ZONE $1)::date = ((NOW() AT TIME ZONE $1)::date - INTERVAL '1 day')::date
        AND status = 'Completed'
        AND COALESCE(is_deleted, false) = false
    `, [BUSINESS_TZ]);

    // Yesterday's product cost & net profit
    const yesterdayRevenueResult = await pool.query(`
      WITH recipe_costs AS (
        SELECT 
          r.item_id,
          SUM(r.quantity_used * s.price_per_unit) as produce_cost_per_unit
        FROM recipes r
        JOIN stock s ON r.stock_id = s.id
        GROUP BY r.item_id
      ),
      day_items AS (
        SELECT 
          oi.item_id,
          SUM(oi.qty) as total_qty,
          SUM(oi.qty * oi.unit_price) as total_price,
          SUM(CASE 
            WHEN o.subtotal > 0 THEN (oi.qty * oi.unit_price / o.subtotal) * o.discount 
            ELSE 0 
          END) as total_discount
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        WHERE o.status = 'Completed'
          AND COALESCE(o.is_deleted, false) = false
          AND (o.created_at AT TIME ZONE $1)::date = ((NOW() AT TIME ZONE $1)::date - INTERVAL '1 day')::date
        GROUP BY oi.item_id
      )
      SELECT 
        COALESCE(SUM(COALESCE(rc.produce_cost_per_unit, 0) * s.total_qty), 0) as product_cost
      FROM day_items s
      LEFT JOIN recipe_costs rc ON s.item_id = rc.item_id
    `, [BUSINESS_TZ]);

    const yesterdaySale = parseFloat(yesterdayResult.rows[0]?.yesterday_sale) || 0;
    const yesterdayProductCost = parseFloat(yesterdayRevenueResult.rows[0]?.product_cost) || 0;
    const yesterdayNetProfit = Math.max(0, yesterdaySale - yesterdayProductCost);
    const yesterdayOrders = parseInt(yesterdayResult.rows[0]?.yesterday_orders) || 0;

    // Last 7 days sales data guaranteed using Postgres generate_series in business timezone
    const last7DaysQuery = await pool.query(`
      SELECT 
        TO_CHAR(d.date, 'Mon DD') as label,
        COALESCE(SUM(o.grand_total), 0) as total
      FROM (
        SELECT ((NOW() AT TIME ZONE $1)::date - i) as date
        FROM generate_series(6, 0, -1) i
      ) d
      LEFT JOIN orders o 
        ON (o.created_at AT TIME ZONE $1)::date = d.date
       AND o.status = 'Completed'
       AND COALESCE(o.is_deleted, false) = false
      GROUP BY d.date
      ORDER BY d.date ASC
    `, [BUSINESS_TZ]);

    const days = last7DaysQuery.rows.map(r => ({
      label: r.label,
      total: parseFloat(r.total)
    }));

    // Top selling items overall
    const topItems = await pool.query(`
      SELECT item_name, SUM(qty) as total_qty
      FROM order_items
      GROUP BY item_name
      ORDER BY total_qty DESC
      LIMIT 6
    `);

    // Target Revenue from database
    let targetRevenue = 15000;
    try {
      const targetRes = await pool.query("SELECT value FROM system_settings WHERE key = 'target_revenue'");
      if (targetRes.rows.length > 0 && targetRes.rows[0].value) {
        const val = targetRes.rows[0].value;
        const parsed = typeof val === 'object' ? parseFloat(val.target ?? val.value ?? 15000) : parseFloat(val);
        if (!isNaN(parsed) && parsed > 0) targetRevenue = parsed;
      }
    } catch (tErr) {
      console.warn('Could not read target_revenue setting:', tErr.message);
    }

    const totalSale = parseFloat(totalSaleResult.rows[0].total_sale) || 0;
    const totalProductCost = parseFloat(dailyRevenueResult.rows[0].product_cost) || 0;
    // Net profit = Completed Sales minus Product Ingredient Cost
    const netProfit = Math.max(0, totalSale - totalProductCost);

    res.json({
      totalSale: totalSale,
      dailyRevenue: totalSale, // Revenue is Total Sales
      netProfit: netProfit, // Net Profit is Sales - Product Cost
      totalProductCost: totalProductCost, // Food & Product Cost
      targetRevenue: targetRevenue,
      totalOrders: parseInt(totalOrdersResult.rows[0].count) || 0,
      guestsToday: parseInt(guestsTodayResult.rows[0].count) || 0,
      yesterdaySale: yesterdaySale,
      yesterdayNetProfit: yesterdayNetProfit,
      yesterdayOrders: yesterdayOrders,
      last7Days: days,
      topItems: topItems.rows.map(r => ({
        name: r.item_name,
        value: parseInt(r.total_qty),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
