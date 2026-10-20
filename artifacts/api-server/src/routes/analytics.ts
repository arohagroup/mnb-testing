import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const REPORT_START_DATE = "2026-10-02";

// ── GET /api/analytics/sales ─────────────────────────────────────────
// Sales summary: KPIs, orders by day, top items, by-location breakdown
router.get("/analytics/sales", async (_req, res) => {
  try {
    const [kpiRes, byDayRes, byLocRes, topItemsRes, byStatusRes, byChannelRes] = await Promise.all([
      // Overall KPIs
      pool.query(`
        SELECT
          SUM(amount)::float                           AS total_revenue,
          COUNT(*)::int                                AS total_orders,
          AVG(amount)::float                           AS avg_order_value,
          COUNT(DISTINCT location)::int                AS location_count
        FROM orders
        WHERE date >= $1
      `, [REPORT_START_DATE]),
      // Revenue by day of week
      pool.query(`
        SELECT
          day_of_week,
          SUM(amount)::float  AS revenue,
          COUNT(*)::int       AS orders
        FROM orders
        WHERE date >= $1
        GROUP BY day_of_week
        ORDER BY CASE day_of_week
          WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3
          WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 WHEN 'Sat' THEN 6 WHEN 'Sun' THEN 7
        END
      `, [REPORT_START_DATE]),
      // Revenue by location
      pool.query(`
        SELECT
          location,
          SUM(amount)::float  AS revenue,
          COUNT(*)::int       AS orders,
          AVG(amount)::float  AS avg_order_value
        FROM orders
        WHERE date >= $1
        GROUP BY location
        ORDER BY revenue DESC
      `, [REPORT_START_DATE]),
      // Top selling items (from order_items)
      pool.query(`
        SELECT
          oi.item_name,
          SUM(oi.quantity)::int       AS total_qty,
          SUM(oi.quantity * oi.unit_price)::float AS total_revenue,
          COUNT(DISTINCT oi.order_id)::int        AS order_count
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.date >= $1
        GROUP BY oi.item_name
        ORDER BY total_qty DESC
        LIMIT 10
      `, [REPORT_START_DATE]),
      // Orders by status
      pool.query(`
        SELECT status, COUNT(*)::int AS count, SUM(amount)::float AS revenue
        FROM orders
        WHERE date >= $1
        GROUP BY status
        ORDER BY count DESC
      `, [REPORT_START_DATE]),
      // Revenue by channel (from product_mix_data)
      pool.query(`
        SELECT
          channel,
          SUM(qty_sold * selling_price)::float AS revenue,
          SUM(qty_sold)::int                   AS qty
        FROM product_mix_data
        GROUP BY channel
        ORDER BY revenue DESC
      `),
    ]);

    res.json({
      kpis: kpiRes.rows[0],
      byDay: byDayRes.rows,
      byLocation: byLocRes.rows,
      topItems: topItemsRes.rows,
      byStatus: byStatusRes.rows,
      byChannel: byChannelRes.rows,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/revenue ────────────────────────────────────────
router.get("/analytics/revenue", async (_req, res) => {
  try {
    const [trendRes, byLocRes, byCatRes, byShiftRes, monthlyTrendRes] = await Promise.all([
      // Weekly revenue trend (day-of-week)
      pool.query(`
        SELECT
          day_of_week   AS day,
          SUM(amount)::float AS revenue,
          COUNT(*)::int      AS orders
        FROM orders
        WHERE date >= $1
        GROUP BY day_of_week
        ORDER BY CASE day_of_week
          WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3
          WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 WHEN 'Sat' THEN 6 WHEN 'Sun' THEN 7
        END
      `, [REPORT_START_DATE]),
      // Revenue by location
      pool.query(`
        SELECT location, SUM(amount)::float AS revenue, COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1
        GROUP BY location ORDER BY revenue DESC
      `, [REPORT_START_DATE]),
      // Revenue by category (from product_mix_data)
      pool.query(`
        SELECT
          category,
          SUM(qty_sold * selling_price)::float AS revenue,
          SUM(qty_sold)::int                   AS qty,
          AVG((selling_price - recipe_cost) / selling_price * 100)::float AS avg_margin_pct
        FROM product_mix_data
        GROUP BY category
        ORDER BY revenue DESC
      `),
      // Revenue by shift
      pool.query(`
        SELECT
          shift,
          SUM(qty_sold * selling_price)::float AS revenue,
          SUM(qty_sold)::int                   AS qty
        FROM product_mix_data
        GROUP BY shift
        ORDER BY revenue DESC
      `),
      pool.query(`
        SELECT
          TO_CHAR(DATE_TRUNC('month', date::date), 'Mon') AS month,
          SUM(amount)::float AS revenue,
          COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1
        GROUP BY DATE_TRUNC('month', date::date)
        ORDER BY DATE_TRUNC('month', date::date)
      `, [REPORT_START_DATE]),
    ]);

    res.json({
      weeklyTrend: trendRes.rows,
      monthlyTrend: monthlyTrendRes.rows,
      byLocation: byLocRes.rows,
      byCategory: byCatRes.rows,
      byShift: byShiftRes.rows,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/performance ────────────────────────────────────
router.get("/analytics/performance", async (_req, res) => {
  try {
    const [locRes, tableRes, topItemByLocRes] = await Promise.all([
      // Per-location order stats
      pool.query(`
        SELECT
          location,
          SUM(amount)::float  AS revenue,
          COUNT(*)::int       AS orders,
          AVG(amount)::float  AS avg_order_value,
          MAX(amount)::float  AS max_order,
          MIN(amount)::float  AS min_order
        FROM orders
        WHERE date >= $1
        GROUP BY location
        ORDER BY revenue DESC
      `, [REPORT_START_DATE]),
      // Table stats per location
      pool.query(`
        SELECT
          location,
          COUNT(*)::int                                             AS total_tables,
          COUNT(*) FILTER (WHERE status='Occupied')::int            AS occupied,
          COUNT(*) FILTER (WHERE status='Reserved')::int            AS reserved,
          COUNT(*) FILTER (WHERE status='Available')::int           AS available,
          AVG(capacity)::float                                      AS avg_capacity
        FROM restaurant_tables
        GROUP BY location
        ORDER BY location
      `),
      // Top item per location from product_mix_data
      pool.query(`
        SELECT DISTINCT ON (branch)
          branch,
          name    AS top_item,
          qty_sold,
          (qty_sold * selling_price)::float AS item_revenue
        FROM product_mix_data
        ORDER BY branch, qty_sold DESC
      `),
    ]);

    // Merge location data
    const tableMap: Record<string, any> = {};
    for (const t of tableRes.rows) tableMap[t.location] = t;
    const topMap: Record<string, any> = {};
    for (const t of topItemByLocRes.rows) topMap[t.branch] = t;

    const locations = locRes.rows.map((r: any) => ({
      ...r,
      tables: tableMap[r.location] || null,
      topItem: topMap[r.location] || null,
      occupancy_pct: tableMap[r.location]
        ? Math.round(
            ((tableMap[r.location].occupied + tableMap[r.location].reserved) /
              tableMap[r.location].total_tables) * 100
          )
        : 0,
    }));

    // Overall KPIs
    const totalRevenue = locations.reduce((s: number, l: any) => s + l.revenue, 0);
    const totalOrders  = locations.reduce((s: number, l: any) => s + l.orders,  0);
    const totalTables  = locRes.rows.length
      ? Object.values(tableMap).reduce((s: number, t: any) => s + t.total_tables, 0)
      : 0;

    res.json({ locations, totalRevenue, totalOrders, totalTables });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/inventory ──────────────────────────────────────
router.get("/analytics/inventory", async (_req, res) => {
  try {
    const [kpiRes, byStatusRes, byCatRes, byLocRes, alertsRes] = await Promise.all([
      // Overall inventory value & counts
      pool.query(`
        SELECT
          COUNT(*)::int                                             AS total_items,
          SUM(current_stock::float * unit_cost::float)::float      AS total_value,
          COUNT(*) FILTER (WHERE status='Critical')::int            AS critical_count,
          COUNT(*) FILTER (WHERE status='Low')::int                 AS low_count,
          COUNT(*) FILTER (WHERE status='OK')::int                  AS ok_count
        FROM inventory_items
      `),
      // By status breakdown
      pool.query(`
        SELECT
          status,
          COUNT(*)::int                                         AS count,
          SUM(current_stock::float * unit_cost::float)::float  AS value
        FROM inventory_items
        GROUP BY status
        ORDER BY CASE status WHEN 'Critical' THEN 1 WHEN 'Low' THEN 2 ELSE 3 END
      `),
      // By category
      pool.query(`
        SELECT
          category,
          COUNT(*)::int                                         AS items,
          SUM(current_stock::float * unit_cost::float)::float  AS value,
          AVG(unit_cost::float)::float                         AS avg_cost,
          COUNT(*) FILTER (WHERE status IN ('Critical','Low'))::int AS alerts
        FROM inventory_items
        GROUP BY category
        ORDER BY value DESC
        LIMIT 10
      `),
      // By location
      pool.query(`
        SELECT
          location,
          COUNT(*)::int                                         AS items,
          SUM(current_stock::float * unit_cost::float)::float  AS value,
          COUNT(*) FILTER (WHERE status='Critical')::int        AS critical,
          COUNT(*) FILTER (WHERE status='Low')::int             AS low
        FROM inventory_items
        GROUP BY location
        ORDER BY value DESC
      `),
      // Alert items (Critical + Low), top 20
      pool.query(`
        SELECT id, item, category, location, current_stock, min_stock, unit, status, unit_cost::float
        FROM inventory_items
        WHERE status IN ('Critical','Low')
        ORDER BY CASE status WHEN 'Critical' THEN 1 ELSE 2 END, category
        LIMIT 20
      `),
    ]);

    res.json({
      kpis: kpiRes.rows[0],
      byStatus: byStatusRes.rows,
      byCategory: byCatRes.rows,
      byLocation: byLocRes.rows,
      alerts: alertsRes.rows,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/executive ─────────────────────────────────────
router.get("/analytics/executive", async (_req, res) => {
  try {
    const [salesRes, invRes, locPerfRes, topProdRes, channelRes] = await Promise.all([
      // Sales KPIs
      pool.query(`
        SELECT
          SUM(amount)::float            AS total_revenue,
          COUNT(*)::int                 AS total_orders,
          AVG(amount)::float            AS avg_order_value,
          COUNT(DISTINCT location)::int AS locations
        FROM orders
        WHERE date >= $1
      `, [REPORT_START_DATE]),
      // Inventory KPIs
      pool.query(`
        SELECT
          COUNT(*)::int                                         AS total_items,
          SUM(current_stock::float * unit_cost::float)::float  AS stock_value,
          COUNT(*) FILTER (WHERE status IN ('Critical','Low'))::int AS at_risk
        FROM inventory_items
      `),
      // Location performance (revenue + orders)
      pool.query(`
        SELECT location, SUM(amount)::float AS revenue, COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1
        GROUP BY location
        ORDER BY revenue DESC
      `, [REPORT_START_DATE]),
      // Top 5 products by revenue
      pool.query(`
        SELECT
          name,
          SUM(qty_sold * selling_price)::float AS revenue,
          SUM(qty_sold)::int                   AS qty,
          AVG((selling_price - recipe_cost) / selling_price * 100)::float AS margin_pct
        FROM product_mix_data
        GROUP BY name
        ORDER BY revenue DESC
        LIMIT 5
      `),
      // Channel split
      pool.query(`
        SELECT channel, SUM(qty_sold * selling_price)::float AS revenue
        FROM product_mix_data
        GROUP BY channel ORDER BY revenue DESC
      `),
    ]);

    // Estimate food cost from product_mix_data
    const costRes = await pool.query(`
      SELECT SUM(qty_sold * recipe_cost)::float AS total_food_cost,
             SUM(qty_sold * selling_price)::float AS total_pm_revenue,
             AVG((selling_price - recipe_cost) / selling_price * 100)::float AS avg_margin_pct
      FROM product_mix_data
    `);

    res.json({
      sales: salesRes.rows[0],
      inventory: invRes.rows[0],
      locationPerformance: locPerfRes.rows,
      topProducts: topProdRes.rows,
      channels: channelRes.rows,
      costs: costRes.rows[0],
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
