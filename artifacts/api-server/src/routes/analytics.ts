import { Router } from "express";
import { pool } from "@workspace/db";
import { GetExecutiveOverviewResponse } from "@workspace/api-zod";
import { assignedBranch, isGlobalStaff } from "../middlewares/authorization";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { branchScopedAccountBalance } from "../lib/branch-position-balance";
import { toJournalAccountingException } from "../lib/journal-integrity";
import { BRANCH_LOCATION_NAMES_SQL } from "../lib/branch-options";
import { buildLocationPerformance, buildOverviewTrend, summarizePnl, validOverviewRange } from "../lib/executive-overview-metrics";
import { buildWorkforceOverview } from "../lib/hr-workforce-overview";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";

const router = Router();
import { reportingStartDate } from "../lib/reporting-start-date";
const PNL_TYPES = ["Revenue", "Cost of Goods Sold", "Expenses", "Other Income", "Other Expenses"];
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const INVENTORY_STOCK_NUMERIC_SQL = "current_stock::text ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'";
const INVENTORY_COST_NUMERIC_SQL = "unit_cost::text ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'";
const INVENTORY_VALUE_SQL = `CASE
  WHEN (${INVENTORY_STOCK_NUMERIC_SQL}) AND (${INVENTORY_COST_NUMERIC_SQL}) THEN
    CASE WHEN current_stock::numeric >= 0 AND unit_cost::numeric >= 0
      THEN current_stock::numeric * unit_cost::numeric ELSE 0 END
  ELSE 0
END`;
const INVENTORY_REVIEW_SQL = `CASE
  WHEN (${INVENTORY_STOCK_NUMERIC_SQL}) AND (${INVENTORY_COST_NUMERIC_SQL})
    THEN current_stock::numeric < 0 OR unit_cost::numeric < 0
  ELSE TRUE
END`;
const INVENTORY_STATUS_SQL = `CASE
  WHEN ${INVENTORY_REVIEW_SQL} THEN 'Needs Valuation Review'
  ELSE status
END`;
const INVENTORY_VALID_COST_SQL = `CASE
  WHEN (${INVENTORY_COST_NUMERIC_SQL}) THEN
    CASE WHEN unit_cost::numeric >= 0 THEN unit_cost::numeric ELSE NULL END
  ELSE NULL
END`;
const finiteNumber = (value: unknown) => {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function bahrainBusinessDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

function isValidBusinessDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

type AnalyticsScope = {
  ok: true;
  from: string;
  to: string;
  locations: string[] | null;
  recordBranches: string[] | null;
};

type AnalyticsScopeError = { ok: false; status: 400 | 403; error: string };

function resolveAnalyticsScope(req: any, minimumDate?: string): AnalyticsScope | AnalyticsScopeError {
  const requestedFrom = typeof req.query.from === "string" ? req.query.from : minimumDate ?? "1970-01-01";
  const to = typeof req.query.to === "string" ? req.query.to : bahrainBusinessDate();
  const requestedLocation = typeof req.query.location === "string" ? req.query.location : "all";

  if (!isValidBusinessDate(requestedFrom) || !isValidBusinessDate(to) || requestedFrom > to) {
    return { ok: false, status: 400, error: "Choose a valid date range." };
  }
  if (requestedLocation !== "all" && !RESTAURANT_OUTLETS.includes(requestedLocation as typeof RESTAURANT_OUTLETS[number])) {
    return { ok: false, status: 400, error: "Choose a valid restaurant location." };
  }

  const permitted = req.staff && !isGlobalStaff(req.staff) ? req.staff.outlets : null;
  if (permitted && requestedLocation !== "all" && !permitted.includes(requestedLocation)) {
    return { ok: false, status: 403, error: "You can only view assigned locations." };
  }

  const from = minimumDate && requestedFrom < minimumDate ? minimumDate : requestedFrom;
  if (from > to) {
    return { ok: false, status: 400, error: `No report data is available before ${minimumDate}.` };
  }
  const locations = requestedLocation === "all" ? permitted : [requestedLocation];
  return {
    ok: true,
    from,
    to,
    locations,
    recordBranches: locations === null ? null : recordBranchesForOutlets(locations),
  };
}

const outletByRecordBranch = new Map<string, string>();
for (const outlet of RESTAURANT_OUTLETS) {
  for (const recordBranch of recordBranchesForOutlets([outlet])) {
    outletByRecordBranch.set(recordBranch, outlet);
  }
}

function canonicalLocation(value: unknown): string {
  const location = String(value ?? "");
  return outletByRecordBranch.get(location) ?? location;
}

function mergeLocationRows(rows: any[]) {
  const merged = new Map<string, any>();
  for (const row of rows) {
    const location = canonicalLocation(row.location);
    const revenue = Number(row.revenue ?? 0);
    const orders = Number(row.orders ?? 0);
    const current = merged.get(location);
    if (!current) {
      merged.set(location, {
        ...row,
        location,
        revenue,
        orders,
        avg_order_value: Number(row.avg_order_value ?? 0),
        max_order: Number(row.max_order ?? 0),
        min_order: Number(row.min_order ?? 0),
      });
      continue;
    }
    const previousOrders = Number(current.orders);
    current.revenue += revenue;
    current.orders += orders;
    current.avg_order_value = current.orders
      ? ((Number(current.avg_order_value) * previousOrders) + (Number(row.avg_order_value ?? 0) * orders)) / current.orders
      : 0;
    if (row.max_order != null) current.max_order = Math.max(Number(current.max_order), Number(row.max_order));
    if (row.min_order != null) current.min_order = Math.min(Number(current.min_order), Number(row.min_order));
  }
  return [...merged.values()].sort((a, b) => Number(b.revenue) - Number(a.revenue));
}

function mergeInventoryLocationRows(rows: any[]) {
  const merged = new Map<string, any>();
  for (const row of rows) {
    const location = canonicalLocation(row.location);
    const current = merged.get(location) ?? {
      location, items: 0, value: 0, critical: 0, low: 0,
    };
    current.items += Number(row.items ?? 0);
    current.value += Number(row.value ?? 0);
    current.critical += Number(row.critical ?? 0);
    current.low += Number(row.low ?? 0);
    merged.set(location, current);
  }
  return [...merged.values()].sort((a, b) => Number(b.value) - Number(a.value));
}

async function readPostedPnlRows(from: string, to: string, locations: string[] | null) {
  const params: unknown[] = [from, to, PNL_TYPES];
  const branchFilter = locations === null ? "" : ` AND j.branch=ANY($4::text[])`;
  if (branchFilter) params.push(locations);
  const { rows } = await pool.query(
    `SELECT j.date, j.branch, a.type,
            SUM(COALESCE(NULLIF(line->>'debit','')::numeric,0) -
                COALESCE(NULLIF(line->>'credit','')::numeric,0))::float AS movement
       FROM journal_entries j
       CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(j.lines)='array' THEN j.lines ELSE '[]'::jsonb END
       ) AS line
       JOIN accounts a ON a.id=COALESCE(line->>'accountId',line->>'account_id')
      WHERE j.status='Posted'
        AND j.date >= $1 AND j.date <= $2
        AND a.type = ANY($3::text[])
        AND COALESCE(j.reference_no,'') NOT LIKE 'YE-CLOSE:%'
        AND COALESCE(j.reference_no,'') NOT LIKE 'REVERSAL:YE-CLOSE:%'${branchFilter}
      GROUP BY j.date,j.branch,a.type
      ORDER BY j.date,j.branch`,
    params,
  );
  return rows as Array<{ date: string; branch: string; type: string; movement: number }>;
}

// ── GET /api/analytics/sales ─────────────────────────────────────────
// Sales summary: KPIs, orders by day, top items, by-location breakdown
router.get("/analytics/sales", async (req, res) => {
  try {
    const reportStartDate = await reportingStartDate(pool);
    const scope = resolveAnalyticsScope(req, reportStartDate);
    if (!scope.ok) {
      res.status(scope.status).json({ error: scope.error });
      return;
    }
    const orderParams = [scope.from, scope.to, scope.recordBranches];
    const [kpiRes, byLocRes, topItemsRes, byStatusRes, byChannelRes, pnlRows, branchNameRes] = await Promise.all([
      pool.query(`
        SELECT SUM(amount)::float AS total_revenue,
               COUNT(*)::int AS total_orders,
               AVG(amount)::float AS avg_order_value,
               COUNT(DISTINCT location)::int AS location_count
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
      `, orderParams),
      pool.query(`
        SELECT location, SUM(amount)::float AS revenue, COUNT(*)::int AS orders,
               AVG(amount)::float AS avg_order_value
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY location ORDER BY revenue DESC
      `, orderParams),
      pool.query(`
        SELECT oi.item_name, SUM(oi.quantity)::int AS total_qty,
               SUM(oi.quantity * oi.unit_price)::float AS total_revenue,
               COUNT(DISTINCT oi.order_id)::int AS order_count
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.date >= $1 AND o.date <= $2
          AND ($3::text[] IS NULL OR o.location=ANY($3::text[]))
        GROUP BY oi.item_name ORDER BY total_qty DESC LIMIT 10
      `, orderParams),
      pool.query(`
        SELECT status, COUNT(*)::int AS count, SUM(amount)::float AS revenue
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY status ORDER BY count DESC
      `, orderParams),
      pool.query(`
        SELECT channel, SUM(qty_sold * selling_price)::float AS revenue,
               SUM(qty_sold)::int AS qty
        FROM product_mix_data
        WHERE ($1::text[] IS NULL OR branch=ANY($1::text[]))
        GROUP BY channel ORDER BY revenue DESC
      `, [scope.recordBranches]),
      readPostedPnlRows(scope.from, scope.to, scope.recordBranches),
      scope.locations === null
        ? pool.query(BRANCH_LOCATION_NAMES_SQL)
        : Promise.resolve({ rows: scope.locations.map(name => ({ name })) }),
    ]);

    const locationPerformance = buildLocationPerformance(
      scope.locations ?? branchNameRes.rows.map((row: any) => String(row.name)),
      pnlRows,
      [],
      byLocRes.rows,
    );
    const byLocation = locationPerformance
      .filter(row => RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]))
      .map(row => ({ location: row.name, revenue: row.revenue, orders: row.orders }));
    const supportLocations = locationPerformance
      .filter(row => !RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]));
    const revenueByDay = new Map(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => [day, 0]));
    for (const row of pnlRows) {
      if (row.type !== "Revenue") continue;
      const date = String(row.date).slice(0, 10);
      const day = new Date(`${date}T00:00:00.000Z`)
        .toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      revenueByDay.set(day, (revenueByDay.get(day) ?? 0) - Number(row.movement ?? 0));
    }
    res.json({
      kpis: {
        ...kpiRes.rows[0],
        total_revenue: summarizePnl(pnlRows).revenue,
      },
      byDay: [...revenueByDay].map(([day_of_week, revenue]) => ({ day_of_week, revenue: round3(revenue) })),
      byLocation,
      supportLocationCount: supportLocations.length,
      supportLocationRevenue: round3(supportLocations.reduce((total, row) => total + row.revenue, 0)),
      topItems: topItemsRes.rows,
      byStatus: byStatusRes.rows,
      byChannel: byChannelRes.rows,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/revenue ────────────────────────────────────────
router.get("/analytics/revenue", async (req, res) => {
  try {
    const reportStartDate = await reportingStartDate(pool);
    const scope = resolveAnalyticsScope(req, reportStartDate);
    if (!scope.ok) {
      res.status(scope.status).json({ error: scope.error });
      return;
    }
    const orderParams = [scope.from, scope.to, scope.recordBranches];
    const [trendRes, byLocRes, byCatRes, byShiftRes, monthlyOrderRes, pnlRows, branchNameRes] = await Promise.all([
      pool.query(`
        SELECT day_of_week AS day, SUM(amount)::float AS pos_gross_revenue, COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY day_of_week
        ORDER BY CASE day_of_week
          WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3
          WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 WHEN 'Sat' THEN 6 WHEN 'Sun' THEN 7
        END
      `, orderParams),
      pool.query(`
        SELECT location, SUM(amount)::float AS pos_gross_revenue, COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY location ORDER BY pos_gross_revenue DESC
      `, orderParams),
      pool.query(`
        SELECT category, SUM(qty_sold * selling_price)::float AS revenue,
          SUM(qty_sold)::int AS qty,
          AVG((selling_price - recipe_cost) / selling_price * 100)::float AS avg_margin_pct
        FROM product_mix_data
        WHERE ($1::text[] IS NULL OR branch=ANY($1::text[]))
        GROUP BY category ORDER BY revenue DESC
      `, [scope.recordBranches]),
      pool.query(`
        SELECT shift, SUM(qty_sold * selling_price)::float AS revenue,
          SUM(qty_sold)::int AS qty
        FROM product_mix_data
        WHERE ($1::text[] IS NULL OR branch=ANY($1::text[]))
        GROUP BY shift ORDER BY revenue DESC
      `, [scope.recordBranches]),
      pool.query(`
        SELECT TO_CHAR(DATE_TRUNC('month', date::date), 'YYYY-MM') AS month_key,
               TO_CHAR(DATE_TRUNC('month', date::date), 'Mon') AS month,
               COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY DATE_TRUNC('month', date::date)
        ORDER BY DATE_TRUNC('month', date::date)
      `, orderParams),
      readPostedPnlRows(scope.from, scope.to, scope.recordBranches),
      scope.locations === null
        ? pool.query(BRANCH_LOCATION_NAMES_SQL)
        : Promise.resolve({ rows: scope.locations.map(name => ({ name })) }),
    ]);

    const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const ordersByDay = new Map(trendRes.rows.map((row: any) => [String(row.day), Number(row.orders ?? 0)]));
    const revenueByDay = new Map(weekdays.map(day => [day, 0]));
    const revenueByMonth = new Map<string, number>();
    for (const row of pnlRows) {
      if (row.type !== "Revenue") continue;
      const amount = -Number(row.movement ?? 0);
      const date = String(row.date).slice(0, 10);
      const day = new Date(`${date}T00:00:00.000Z`)
        .toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      revenueByDay.set(day, (revenueByDay.get(day) ?? 0) + amount);
      const monthKey = date.slice(0, 7);
      revenueByMonth.set(monthKey, (revenueByMonth.get(monthKey) ?? 0) + amount);
    }
    const weeklyTrend = weekdays.map(day => ({
      day,
      revenue: round3(revenueByDay.get(day) ?? 0),
      orders: ordersByDay.get(day) ?? 0,
    }));
    const totalOrders = trendRes.rows.reduce((sum: number, row: any) => sum + Number(row.orders ?? 0), 0);
    const grossPosOrderAmount = trendRes.rows.reduce(
      (sum: number, row: any) => sum + Number(row.pos_gross_revenue ?? 0),
      0,
    );
    const orderMonths = new Map(monthlyOrderRes.rows.map((row: any) => [String(row.month_key), row]));
    const monthKeys = [...new Set([...orderMonths.keys(), ...revenueByMonth.keys()])].sort();
    const monthlyTrend = monthKeys.map(monthKey => {
      const orderMonth = orderMonths.get(monthKey) as any;
      const month = orderMonth?.month
        ?? new Date(`${monthKey}-01T00:00:00.000Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
      return {
        month,
        revenue: round3(revenueByMonth.get(monthKey) ?? 0),
        orders: Number(orderMonth?.orders ?? 0),
      };
    });
    const ordersByLocation = new Map<string, number>();
    for (const row of byLocRes.rows) {
      const location = canonicalLocation(row.location);
      ordersByLocation.set(location, (ordersByLocation.get(location) ?? 0) + Number(row.orders ?? 0));
    }
    const locationPerformance = buildLocationPerformance(
      [...new Set((scope.locations ?? branchNameRes.rows.map((row: any) => String(row.name))).map(canonicalLocation))],
      pnlRows.map(row => ({ ...row, branch: canonicalLocation(row.branch) })),
      [],
      [...ordersByLocation].map(([location, orders]) => ({
        location,
        orders,
        previous_orders: 0,
        today_orders: 0,
        yesterday_orders: 0,
      })),
    );
    const byLocation = locationPerformance
      .filter(row => RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]))
      .map(row => ({ location: row.name, revenue: row.revenue, orders: row.orders }))
      .sort((a, b) => b.revenue - a.revenue);
    const supportLocations = locationPerformance
      .filter(row => !RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]));

    res.json({
      kpis: {
        postedRevenue: summarizePnl(pnlRows).revenue,
        totalOrders,
        grossPosOrderAmount: round3(grossPosOrderAmount),
        avgPosOrderValue: totalOrders ? round3(grossPosOrderAmount / totalOrders) : 0,
      },
      weeklyTrend,
      monthlyTrend,
      byLocation,
      supportLocationCount: supportLocations.length,
      supportLocationRevenue: round3(supportLocations.reduce((total, row) => total + row.revenue, 0)),
      byCategory: byCatRes.rows,
      byShift: byShiftRes.rows,
      productMixHasDate: false,
    });
  } catch (e: any) {
    console.error("Revenue analytics request failed:", e);
    res.status(500).json({ error: e.message });
  }
});

// ── GET /api/analytics/performance ────────────────────────────────────
router.get("/analytics/performance", async (req, res) => {
  try {
    const reportStartDate = await reportingStartDate(pool);
    const scope = resolveAnalyticsScope(req, reportStartDate);
    if (!scope.ok) {
      res.status(scope.status).json({ error: scope.error });
      return;
    }
    const orderParams = [scope.from, scope.to, scope.recordBranches];
    const [locRes, tableRes, topItemByLocRes, pnlRows] = await Promise.all([
      pool.query(`
        SELECT location, SUM(amount)::float AS revenue, COUNT(*)::int AS orders,
               AVG(amount)::float AS avg_order_value,
               MAX(amount)::float AS max_order, MIN(amount)::float AS min_order
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY location ORDER BY revenue DESC
      `, orderParams),
      pool.query(`
        SELECT location, COUNT(*)::int AS total_tables,
               COUNT(*) FILTER (WHERE status='Occupied')::int AS occupied,
               COUNT(*) FILTER (WHERE status='Reserved')::int AS reserved,
               COUNT(*) FILTER (WHERE status='Available')::int AS available,
               AVG(capacity)::float AS avg_capacity
        FROM restaurant_tables
        WHERE ($1::text[] IS NULL OR location=ANY($1::text[]))
        GROUP BY location ORDER BY location
      `, [scope.recordBranches]),
      pool.query(`
        SELECT o.location, oi.item_name AS top_item,
               SUM(oi.quantity)::int AS qty_sold,
               SUM(oi.quantity * oi.unit_price)::float AS item_revenue
        FROM order_items oi
        JOIN orders o ON o.id=oi.order_id
        WHERE o.date >= $1 AND o.date <= $2
          AND ($3::text[] IS NULL OR o.location=ANY($3::text[]))
        GROUP BY o.location, oi.item_name
        ORDER BY o.location, qty_sold DESC
      `, orderParams),
      readPostedPnlRows(scope.from, scope.to, scope.recordBranches),
    ]);

    const salesByLocation = new Map(mergeLocationRows(locRes.rows).map((row: any) => [row.location, row]));
    const tableMap: Record<string, any> = {};
    for (const table of tableRes.rows) {
      const location = canonicalLocation(table.location);
      const current = tableMap[location] ?? {
        total_tables: 0, occupied: 0, reserved: 0, available: 0, avg_capacity: 0,
      };
      const previousTableCount = current.total_tables;
      const addedTableCount = Number(table.total_tables ?? 0);
      current.total_tables += Number(table.total_tables ?? 0);
      current.occupied += Number(table.occupied ?? 0);
      current.reserved += Number(table.reserved ?? 0);
      current.available += Number(table.available ?? 0);
      current.avg_capacity = current.total_tables
        ? ((Number(current.avg_capacity) * previousTableCount) + (Number(table.avg_capacity ?? 0) * addedTableCount)) / current.total_tables
        : 0;
      tableMap[location] = current;
    }
    const itemTotalsByLocation: Record<string, Map<string, any>> = {};
    for (const item of topItemByLocRes.rows) {
      const location = canonicalLocation(item.location);
      itemTotalsByLocation[location] ??= new Map<string, any>();
      const current = itemTotalsByLocation[location].get(item.top_item) ?? {
        ...item,
        location,
        qty_sold: 0,
        item_revenue: 0,
      };
      current.qty_sold += Number(item.qty_sold ?? 0);
      current.item_revenue += Number(item.item_revenue ?? 0);
      itemTotalsByLocation[location].set(item.top_item, current);
    }
    const topMap: Record<string, any> = {};
    for (const [location, items] of Object.entries(itemTotalsByLocation)) {
      topMap[location] = [...items.values()].sort((a, b) => b.qty_sold - a.qty_sold)[0];
    }
    const orderCounts = [...salesByLocation.values()].map((row: any) => ({
      location: row.location,
      orders: Number(row.orders ?? 0),
      previous_orders: 0,
      today_orders: 0,
      yesterday_orders: 0,
    }));
    const allLocations = buildLocationPerformance(
      scope.locations ?? [...RESTAURANT_OUTLETS],
      pnlRows.map(row => ({ ...row, branch: canonicalLocation(row.branch) })),
      [],
      orderCounts,
    );
    const supportLocations = allLocations.filter(
      row => !RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]),
    );
    const locations = allLocations
      .filter(row => RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]))
      .map(row => {
        const sales = salesByLocation.get(row.name);
        const tables = tableMap[row.name] ?? null;
        return {
          ...row,
          location: row.name,
          avg_order_value: Number(sales?.avg_order_value ?? 0),
          max_order: Number(sales?.max_order ?? 0),
          min_order: Number(sales?.min_order ?? 0),
          tables,
          topItem: topMap[row.name] ?? null,
          occupancy_pct: tables?.total_tables
            ? Math.round(((tables.occupied + tables.reserved) / tables.total_tables) * 100)
            : 0,
        };
      });

    const totalRevenue = summarizePnl(pnlRows).revenue;
    const totalRestaurantRevenue = locations.reduce((sum: number, row: any) => sum + Number(row.revenue ?? 0), 0);
    const totalOrders = [...salesByLocation.values()].reduce((sum: number, row: any) => sum + Number(row.orders ?? 0), 0);
    const totalTables = Object.values(tableMap).reduce((sum: number, row: any) => sum + Number(row.total_tables ?? 0), 0);
    res.json({
      locations,
      totalRevenue,
      totalRestaurantRevenue: round3(totalRestaurantRevenue),
      totalOrders,
      totalTables,
      supportLocationCount: supportLocations.length,
      supportLocationRevenue: round3(supportLocations.reduce((sum, row) => sum + row.revenue, 0)),
      tableSnapshot: true,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/inventory ──────────────────────────────────────
router.get("/analytics/inventory", async (req, res) => {
  try {
    const scope = resolveAnalyticsScope(req);
    if (!scope.ok) {
      res.status(scope.status).json({ error: scope.error });
      return;
    }
    const [kpiRes, byStatusRes, byCatRes, byLocRes, alertsRes, movementRes] = await Promise.all([
      pool.query(`
        SELECT COUNT(*)::int AS total_items,
          COALESCE(SUM(${INVENTORY_VALUE_SQL}),0)::float AS total_value,
          COUNT(*) FILTER (WHERE ${INVENTORY_REVIEW_SQL})::int AS valuation_review_count,
          COUNT(*) FILTER (WHERE status='Critical')::int AS critical_count,
          COUNT(*) FILTER (WHERE status='Low')::int AS low_count,
          COUNT(*) FILTER (WHERE status='OK' AND NOT (${INVENTORY_REVIEW_SQL}))::int AS ok_count
        FROM inventory_items
        WHERE ($1::text[] IS NULL OR location=ANY($1::text[]))
      `, [scope.recordBranches]),
      pool.query(`
        SELECT ${INVENTORY_STATUS_SQL} AS status, COUNT(*)::int AS count,
          COALESCE(SUM(${INVENTORY_VALUE_SQL}),0)::float AS value
        FROM inventory_items
        WHERE ($1::text[] IS NULL OR location=ANY($1::text[]))
        GROUP BY ${INVENTORY_STATUS_SQL}
        ORDER BY CASE ${INVENTORY_STATUS_SQL}
          WHEN 'Critical' THEN 1 WHEN 'Low' THEN 2 WHEN 'Needs Valuation Review' THEN 3 ELSE 4 END
      `, [scope.recordBranches]),
      pool.query(`
        SELECT category, COUNT(*)::int AS items,
          COALESCE(SUM(${INVENTORY_VALUE_SQL}),0)::float AS value,
          AVG(${INVENTORY_VALID_COST_SQL})::float AS avg_cost,
          COUNT(*) FILTER (WHERE status IN ('Critical','Low'))::int AS alerts
        FROM inventory_items
        WHERE ($1::text[] IS NULL OR location=ANY($1::text[]))
        GROUP BY category
        ORDER BY value DESC
        LIMIT 10
      `, [scope.recordBranches]),
      pool.query(`
        SELECT location, COUNT(*)::int AS items,
          COALESCE(SUM(${INVENTORY_VALUE_SQL}),0)::float AS value,
          COUNT(*) FILTER (WHERE status='Critical')::int AS critical,
          COUNT(*) FILTER (WHERE status='Low')::int             AS low
        FROM inventory_items
        WHERE ($1::text[] IS NULL OR location=ANY($1::text[]))
        GROUP BY location
        ORDER BY value DESC
      `, [scope.recordBranches]),
      pool.query(`
        SELECT id, item, category, location, current_stock, min_stock, unit, status,
          (${INVENTORY_VALID_COST_SQL})::float AS unit_cost
        FROM inventory_items
        WHERE status IN ('Critical','Low')
          AND ($1::text[] IS NULL OR location=ANY($1::text[]))
        ORDER BY CASE status WHEN 'Critical' THEN 1 ELSE 2 END, category
        LIMIT 20
      `, [scope.recordBranches]),
      pool.query(`
        SELECT TO_CHAR(created_at AT TIME ZONE 'Asia/Bahrain', 'YYYY-MM-DD') AS date,
               item_name, branch, event_type, source_type, quantity::float AS quantity, unit
        FROM inventory_transactions
        WHERE status='Posted'
          AND (created_at AT TIME ZONE 'Asia/Bahrain')::date >= $1::date
          AND (created_at AT TIME ZONE 'Asia/Bahrain')::date <= $2::date
          AND ($3::text[] IS NULL OR branch=ANY($3::text[]))
        ORDER BY created_at DESC
        LIMIT 100
      `, [scope.from, scope.to, scope.recordBranches]),
    ]);

    res.json({
      kpis: kpiRes.rows[0],
      byStatus: byStatusRes.rows,
      byCategory: byCatRes.rows,
      byLocation: mergeInventoryLocationRows(byLocRes.rows),
      alerts: alertsRes.rows,
      stockActivity: movementRes.rows,
      snapshotAsOfNow: true,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/analytics/floor-tables ──────────────────────────────────
router.get("/analytics/floor-tables", async (req, res): Promise<void> => {
  try {
    const requestedLocation = typeof req.query.location === "string" ? req.query.location : "all";
    const permitted = req.staff && !isGlobalStaff(req.staff) ? req.staff.outlets : null;
    if (permitted && requestedLocation !== "all" && !permitted.includes(requestedLocation)) {
      res.status(403).json({ error: "You can only view assigned locations." });
      return;
    }

    const scope = requestedLocation === "all" ? permitted : [requestedLocation];
    const { rows } = await pool.query(
      `SELECT id,number,zone,location,capacity,status
         FROM restaurant_tables${scope === null ? "" : " WHERE location=ANY($1::text[])"}
        ORDER BY location,zone,number`,
      scope === null ? [] : [scope],
    );
    res.json(rows);
  } catch (error) {
    req.log.error({ error }, "Unable to load executive floor tables");
    res.status(500).json({ error: "Floor status could not be loaded." });
  }
});

// ── GET /api/analytics/executive-overview ─────────────────────────────
router.get("/analytics/executive-overview", async (req, res): Promise<void> => {
  try {
    const REPORT_START_DATE = await reportingStartDate(pool);
    const requestedLocation = typeof req.query.location === "string" ? req.query.location : "all";
    const location = assignedBranch(req) ?? requestedLocation;
    const permitted = req.staff && !isGlobalStaff(req.staff) ? req.staff.outlets : null;
    if (permitted && requestedLocation !== "all" && !permitted.includes(requestedLocation)) {
      res.status(403).json({ error: "You can only view assigned locations." });
      return;
    }
    const scope = location === "all" ? permitted : [location];
    const from = req.query.from;
    const to = req.query.to;
    const compareFrom = req.query.compareFrom;
    const compareTo = req.query.compareTo;
    const granularity = typeof req.query.granularity === "string" ? req.query.granularity : "day";

    if (![from, to, compareFrom, compareTo].every(isValidBusinessDate)
      || !validOverviewRange(from as string, to as string)
      || !validOverviewRange(compareFrom as string, compareTo as string)) {
      res.status(400).json({ error: "Valid current and comparison date ranges of up to ten years are required." });
      return;
    }
    if (!["day", "week", "month", "year"].includes(granularity)) {
      res.status(400).json({ error: "Granularity must be day, week, month, or year." });
      return;
    }

    const businessDate = bahrainBusinessDate();
    const priorDay = new Date(`${businessDate}T00:00:00.000Z`);
    priorDay.setUTCDate(priorDay.getUTCDate() - 1);
    const yesterday = priorDay.toISOString().slice(0, 10);
    const [periodRows, comparisonRows, todayRows, yesterdayRows] = await Promise.all([
      readPostedPnlRows(from as string, to as string, scope),
      readPostedPnlRows(compareFrom as string, compareTo as string, scope),
      readPostedPnlRows(businessDate, businessDate, scope),
      readPostedPnlRows(yesterday, yesterday, scope),
    ]);

    const periodSummary = summarizePnl(periodRows);
    const comparisonSummary = summarizePnl(comparisonRows);
    const todaySummary = summarizePnl(todayRows);
    const yesterdaySummary = summarizePnl(yesterdayRows);
    const trend = buildOverviewTrend(periodRows, from as string, to as string, granularity);
    const comparisonTrend = buildOverviewTrend(comparisonRows, compareFrom as string, compareTo as string, granularity);

    const today = businessDate;
    const locationParams: unknown[] = [];
    const tableWhere = scope === null ? "" : " WHERE location=ANY($1::text[])";
    if (scope !== null) locationParams.push(scope);
    const [orderRes, tableRes, inventoryRes, approvalRes, financeReviewRes, journalIntegrityRes, accountRes, mappingRes, branchRes, workforceRes] = await Promise.all([
      pool.query(
        `SELECT location,
                COUNT(*) FILTER (WHERE date=$1)::int AS today_orders,
                COUNT(*) FILTER (WHERE date=$2)::int AS yesterday_orders,
                COUNT(*) FILTER (WHERE date BETWEEN $3 AND $4)::int AS orders,
                COUNT(*) FILTER (WHERE date BETWEEN $5 AND $6)::int AS previous_orders
           FROM orders WHERE status='Served' AND date >= $7
             AND ($8::text[] IS NULL OR location=ANY($8::text[]))
          GROUP BY location`,
        [today, yesterday, from, to, compareFrom, compareTo, REPORT_START_DATE, scope],
      ),
      pool.query(
        `SELECT id,number,zone,location,capacity,status
           FROM restaurant_tables${tableWhere} ORDER BY location,zone,number`,
        locationParams,
      ),
      pool.query(
        `SELECT item,location,status,current_stock,min_stock,unit,unit_cost
           FROM inventory_items${scope === null ? "" : " WHERE location=ANY($1::text[])"}
          ORDER BY CASE WHEN status='Critical' THEN 0 ELSE 1 END, item`,
        scope === null ? [] : [scope],
      ),
      pool.query(
        `WITH pending AS (
          SELECT DISTINCT a.id,COALESCE(a.source_no,a.id) AS reference,a.description,a.created_at,
                 COALESCE(j.branch,pc.branch,f.source_payload->>'branch','Not specified') AS branch
           FROM approvals a
           LEFT JOIN journal_entries j
             ON a.source_type='journal_entry' AND a.source_id=j.id
           LEFT JOIN petty_cash_vouchers pc
             ON a.source_type='petty_cash_voucher' AND a.source_id=pc.id
           LEFT JOIN finance_posting_events f
             ON a.source_type=f.source_type AND a.source_id=f.source_id
          WHERE a.status='Pending'
             AND ($1::text[] IS NULL OR COALESCE(j.branch,pc.branch,f.source_payload->>'branch')=ANY($1::text[]))
         )
         SELECT *,COUNT(*) OVER()::int AS total_count FROM pending ORDER BY created_at DESC LIMIT 8`,
        [scope],
      ),
      pool.query(
        `SELECT f.source_type,f.source_id,COALESCE(f.reason,'Needs finance review') AS reason,
                 COALESCE(j.branch,f.source_payload->>'branch','Not specified') AS branch,
                COUNT(*) OVER()::int AS total_count
           FROM finance_posting_events f
           LEFT JOIN journal_entries j ON j.id=f.journal_id
          WHERE f.status='NeedsReview'
             AND ($1::text[] IS NULL OR COALESCE(j.branch,f.source_payload->>'branch')=ANY($1::text[]))
          ORDER BY f.updated_at DESC
          LIMIT 8`,
        [scope],
      ),
      pool.query(
        `WITH journal_lines AS (
           SELECT j.id,j.no,j.date,j.branch,j.description,
                  line.item AS line,
                  CASE WHEN COALESCE(line.item->>'debit','0') ~ '^[0-9]+([.][0-9]{1,3})?$'
                       THEN COALESCE(line.item->>'debit','0')::numeric END AS debit,
                  CASE WHEN COALESCE(line.item->>'credit','0') ~ '^[0-9]+([.][0-9]{1,3})?$'
                       THEN COALESCE(line.item->>'credit','0')::numeric END AS credit,
                  account.id AS matched_account_id
             FROM journal_entries j
             LEFT JOIN LATERAL jsonb_array_elements(
               CASE WHEN jsonb_typeof(j.lines)='array' THEN j.lines ELSE '[]'::jsonb END
             ) AS line(item) ON TRUE
             LEFT JOIN accounts account
               ON account.id=COALESCE(line.item->>'accountId',line.item->>'account_id')
            WHERE j.status='Posted'
               AND ($1::text[] IS NULL OR j.branch=ANY($1::text[]))
         ),
         journal_totals AS (
           SELECT id,no,date,branch,description,
                  COUNT(line)::int AS line_count,
                  COUNT(*) FILTER (
                    WHERE line IS NOT NULL
                      AND (debit IS NULL OR credit IS NULL OR ((debit > 0) = (credit > 0)))
                  )::int AS invalid_line_count,
                  COUNT(*) FILTER (
                    WHERE line IS NOT NULL AND matched_account_id IS NULL
                  )::int AS missing_account_count,
                  COALESCE(SUM(COALESCE(debit,0)),0)::numeric AS debit_total,
                  COALESCE(SUM(COALESCE(credit,0)),0)::numeric AS credit_total
             FROM journal_lines
            GROUP BY id,no,date,branch,description
         )
         SELECT *,COUNT(*) OVER()::int AS total_count
           FROM journal_totals
          WHERE line_count < 2
             OR invalid_line_count > 0
             OR missing_account_count > 0
             OR ABS(debit_total-credit_total) >= 0.001
          ORDER BY date DESC,no DESC
          LIMIT 8`,
        [scope],
      ),
      pool.query(
        `WITH later AS (
           SELECT COALESCE(line->>'accountId',line->>'account_id') AS account_id,
                  SUM(COALESCE(NULLIF(line->>'debit','')::numeric,0) -
                      COALESCE(NULLIF(line->>'credit','')::numeric,0)) AS movement
             FROM journal_entries j
             CROSS JOIN LATERAL jsonb_array_elements(
               CASE WHEN jsonb_typeof(j.lines)='array' THEN j.lines ELSE '[]'::jsonb END
             ) AS line
            WHERE j.status='Posted' AND j.date > $1
            GROUP BY COALESCE(line->>'accountId',line->>'account_id')
         )
         SELECT a.id,a.branch,
                (a.balance - COALESCE(l.movement,0) *
                  CASE WHEN a.type IN ('Liabilities','Equity','Revenue','Other Income') THEN -1 ELSE 1 END)::float AS balance
           FROM accounts a LEFT JOIN later l ON l.account_id=a.id`,
        [businessDate],
      ),
      pool.query(`SELECT value FROM company_settings WHERE key='finance_account_mappings' LIMIT 1`),
      pool.query(BRANCH_LOCATION_NAMES_SQL),
      pool.query(
        `SELECT e.id,e.emp_id,e.branch,e.department,e.status,e.nationality,
                EXISTS (
                  SELECT 1
                    FROM hr_leaves l
                   WHERE LOWER(COALESCE(l.status,''))='approved'
                     AND l.start_date <= $1
                     AND l.end_date >= $1
                     AND (
                       l.employee_id::text IN (e.id::text,e.emp_id::text)
                       OR LOWER(COALESCE(l.employee,''))=LOWER(COALESCE(e.full_name,''))
                     )
                ) AS approved_leave_today
           FROM employees e
          WHERE $2::text[] IS NULL OR e.branch=ANY($2::text[])
          ORDER BY e.branch,e.emp_id`,
        [businessDate, scope],
      ),
    ]);
    const workforce = buildWorkforceOverview(workforceRes.rows, businessDate);
    const locationPerformance = buildLocationPerformance(
      scope ?? branchRes.rows.map((row: any) => String(row.name)),
      periodRows, comparisonRows, orderRes.rows,
    );
    const orderTotal = (field: "orders" | "previous_orders" | "today_orders" | "yesterday_orders") =>
      orderRes.rows.reduce((total: number, row: any) => total + Number(row[field] ?? 0), 0);

    const inventoryAlerts = inventoryRes.rows
      .filter((item: any) => ["Critical", "Low"].includes(String(item.status)))
      .slice(0, 8)
      .map((item: any) => ({
        item: String(item.item ?? ""),
        location: String(item.location ?? ""),
        status: String(item.status ?? ""),
        currentStock: String(item.current_stock ?? ""),
        minStock: String(item.min_stock ?? ""),
        unit: String(item.unit ?? ""),
      }));
    const inventoryValueRows = inventoryRes.rows.map((item: any) => ({
      stock: finiteNumber(item.current_stock),
      cost: finiteNumber(item.unit_cost),
    }));
    const inventoryReviewCount = inventoryValueRows.filter(item => item.stock === null || item.cost === null || item.stock < 0 || item.cost < 0).length;
    const inventoryValue = round3(inventoryValueRows.reduce(
      (total, item) => item.stock === null || item.cost === null || item.stock < 0 || item.cost < 0
        ? total
        : total + item.stock * item.cost,
      0,
    ));

    const settingValue = mappingRes.rows[0]?.value;
    let mappingConfig: any = {};
    try {
      mappingConfig = typeof settingValue === "string" ? JSON.parse(settingValue) : (settingValue ?? {});
    } catch {
      mappingConfig = {};
    }
    const accountById = new Map(accountRes.rows.map((account: any) => [String(account.id), account]));
    const branchNames = scope === null
      ? [...new Set([
          "Head Office",
          ...accountRes.rows.map((account: any) => String(account.branch ?? "")).filter(Boolean),
          ...Object.keys(mappingConfig.branchMappings ?? {}),
        ])]
      : scope;
    const makePositionIds = () => ({
      cashBank: new Set<string>(),
      accountsReceivable: new Set<string>(),
      accountsPayable: new Set<string>(),
    });
    const positionIds = makePositionIds();
    const positionIdsByBranch = new Map<string, ReturnType<typeof makePositionIds>>();
    const mappingWarnings: string[] = [];
    const unavailableAreas = new Set<keyof typeof positionIds>();
    for (const branch of branchNames) {
      const branchPositionIds = makePositionIds();
      positionIdsByBranch.set(branch, branchPositionIds);
      let mapping: any = {};
      try {
        mapping = resolveFinanceMappings(mappingConfig, branch);
      } catch {
        mapping = {};
      }
      const addMapped = (area: keyof typeof positionIds, accountId: unknown) => {
        if (typeof accountId === "string" && accountId) {
          positionIds[area].add(accountId);
          branchPositionIds[area].add(accountId);
          if (!accountById.has(accountId) || finiteNumber(accountById.get(accountId)?.balance) === null) {
            unavailableAreas.add(area);
            mappingWarnings.push(`${branch}: mapped ${area === "cashBank" ? "cash/bank" : area === "accountsReceivable" ? "receivables" : "payables"} account was not found or has no valid balance`);
          }
        }
      };
      addMapped("cashBank", mapping.cashOnHand);
      addMapped("cashBank", mapping.pettyCash);
      for (const accountId of Object.values(mapping.bankAccounts ?? {})) addMapped("cashBank", accountId);
      addMapped("accountsReceivable", mapping.accountsReceivable);
      addMapped("accountsPayable", mapping.accountsPayable);
      if (!mapping.cashOnHand && !Object.keys(mapping.bankAccounts ?? {}).length && !mapping.pettyCash) {
        unavailableAreas.add("cashBank"); mappingWarnings.push(`${branch}: cash/bank accounts are not mapped`);
      }
      if (!mapping.accountsReceivable) {
        unavailableAreas.add("accountsReceivable"); mappingWarnings.push(`${branch}: receivables account is not mapped`);
      }
      if (!mapping.accountsPayable) {
        unavailableAreas.add("accountsPayable"); mappingWarnings.push(`${branch}: payables account is not mapped`);
      }
    }
    const sumMapped = (area: keyof typeof positionIds) => {
      const ids = positionIds[area];
      if (!ids.size || unavailableAreas.has(area)) return null;
      return round3([...ids].reduce((total, id) => {
        const account = accountById.get(id) as any;
        if (!account) return total;
        return total + (Number(account.balance) || 0);
      }, 0));
    };
    const positionAccountIds = [...new Set(Object.values(positionIds).flatMap(ids => [...ids]))];
    const branchPositionMovementRes = scope !== null && positionAccountIds.length
      ? await pool.query(
          `SELECT j.branch,
                  COALESCE(line.item->>'accountId',line.item->>'account_id') AS account_id,
                  COALESCE(SUM(
                    COALESCE(NULLIF(line.item->>'debit','')::numeric,0) -
                    COALESCE(NULLIF(line.item->>'credit','')::numeric,0)
                  ),0)::float AS movement
             FROM journal_entries j
             CROSS JOIN LATERAL jsonb_array_elements(
               CASE WHEN jsonb_typeof(j.lines)='array' THEN j.lines ELSE '[]'::jsonb END
             ) AS line(item)
            WHERE j.status='Posted' AND j.date <= $1
              AND COALESCE(line.item->>'accountId',line.item->>'account_id')=ANY($2::text[])
            GROUP BY j.branch,COALESCE(line.item->>'accountId',line.item->>'account_id')`,
          [businessDate, positionAccountIds],
        )
      : { rows: [] };
    const movementsByAccount = new Map<string, { branch: string; movement: number }[]>();
    for (const row of branchPositionMovementRes.rows) {
      const accountId = String(row.account_id ?? "");
      const rows = movementsByAccount.get(accountId) ?? [];
      rows.push({ branch: String(row.branch ?? ""), movement: finiteNumber(row.movement) ?? 0 });
      movementsByAccount.set(accountId, rows);
    }
    const sumBranchMapped = (area: keyof typeof positionIds) => {
      if (unavailableAreas.has(area)) return null;
      let total = 0;
      let hasValue = false;
      for (const branch of branchNames) {
        const ids = positionIdsByBranch.get(branch)?.[area];
        if (!ids?.size) return null;
        for (const id of ids) {
          const account = accountById.get(id) as any;
          if (!account) return null;
          const accountBranch = String(account.branch ?? "");
          const label = area === "accountsReceivable" ? "receivables" : area === "accountsPayable" ? "payables" : "cash/bank";
          const branchBalance = branchScopedAccountBalance({
            accountBalance: finiteNumber(account.balance),
            accountBranch,
            branch,
            accountType: String(account.type ?? ""),
            movements: movementsByAccount.get(id) ?? [],
          });
          if (branchBalance === null) {
            mappingWarnings.push(`${branch}: ${label} has an opening balance not assigned to this branch`);
            return null;
          }
          if (accountBranch && accountBranch !== branch) {
            mappingWarnings.push(`${branch}: ${label} is mapped to ${accountBranch}; only ${branch}-tagged posted activity is counted`);
          }
          if (area === "cashBank" && /petty\s*cash/i.test(String(account.name ?? "")) && branchBalance < 0) {
            mappingWarnings.push(`${branch}: petty cash is negative (BHD ${branchBalance.toFixed(3)}); check its opening float or refill posting`);
          }
          total += branchBalance;
          hasValue = true;
        }
      }
      return hasValue ? round3(total) : null;
    };
    const positionBalance = (area: keyof typeof positionIds) =>
      scope === null ? sumMapped(area) : sumBranchMapped(area);
    const financialPosition = {
      cashBank: positionBalance("cashBank"),
      accountsReceivable: positionBalance("accountsReceivable"),
      accountsPayable: positionBalance("accountsPayable"),
      asOf: businessDate,
      inventoryValue,
      mappingWarnings: [...new Set(mappingWarnings)].slice(0, 12),
      inventoryReviewCount,
    };
    const totalTables = tableRes.rows.length;
    const occupiedTables = tableRes.rows.filter((row: any) => row.status === "Occupied").length;
    const reservedTables = tableRes.rows.filter((row: any) => row.status === "Reserved").length;
    const availableTables = tableRes.rows.filter((row: any) => row.status === "Available").length;

    const response = {
      businessDate,
      location,
      range: { from, to },
      comparison: { range: { from: compareFrom, to: compareTo }, summary: comparisonSummary, orders: orderTotal("previous_orders"), trend: comparisonTrend },
      today: { revenue: todaySummary.revenue, orders: orderTotal("today_orders"), previousRevenue: yesterdaySummary.revenue, previousOrders: orderTotal("yesterday_orders") },
      periodOrders: orderTotal("orders"),
      summary: periodSummary,
      trend,
      locationPerformance,
      financialPosition,
      operations: {
        activeTables: occupiedTables + reservedTables,
        occupiedTables,
        reservedTables,
        availableTables,
        totalTables,
        inventoryAlertCount: inventoryRes.rows.filter((item: any) => ["Critical", "Low"].includes(String(item.status))).length,
        tables: tableRes.rows,
      },
      alerts: {
        pendingApprovals: Number(approvalRes.rows[0]?.total_count ?? 0),
        pendingApprovalItems: approvalRes.rows.map((row: any) => ({
          id: String(row.id), reference: String(row.reference), description: String(row.description ?? ""), branch: String(row.branch),
        })),
        financeReviewCount: Number(financeReviewRes.rows[0]?.total_count ?? 0),
        financeReviews: financeReviewRes.rows.map((row: any) => ({
          sourceType: String(row.source_type ?? ""),
          sourceId: String(row.source_id ?? ""),
          reason: String(row.reason ?? ""),
          branch: String(row.branch ?? "Not specified"),
        })),
        accountingExceptionCount: Number(journalIntegrityRes.rows[0]?.total_count ?? 0),
        accountingExceptions: journalIntegrityRes.rows
          .map((row: any) => toJournalAccountingException(row))
          .filter((row: any) => row !== null),
        inventoryAlerts,
      },
      workforce,
      dataNotes: [
        "Revenue and profitability use posted journal movements, excluding year-end closing entries; revenue is not cash collections.",
        `Order counts include served POS orders from ${REPORT_START_DATE}; earlier POS orders are outside this reporting cutoff.`,
        "Financial position, inventory valuation, alerts and table status are current live snapshots, not historical period balances.",
        ...(journalIntegrityRes.rows.length ? ["Posted accounting exceptions exist. Review the attention panel before relying on financial totals."] : []),
      ],
    };
    GetExecutiveOverviewResponse.parse(response);
    res.json(response);
  } catch (error: any) {
    req.log.error({ err: error }, "Failed to build executive overview");
    res.status(500).json({ error: "Executive overview data could not be loaded." });
  }
});

// ── GET /api/analytics/executive ─────────────────────────────────────
router.get("/analytics/executive", async (req, res) => {
  try {
    const reportStartDate = await reportingStartDate(pool);
    const scope = resolveAnalyticsScope(req, reportStartDate);
    if (!scope.ok) {
      res.status(scope.status).json({ error: scope.error });
      return;
    }
    const orderParams = [scope.from, scope.to, scope.recordBranches];
    const [salesRes, invRes, locOrderRes, topProdRes, channelRes, pnlRows] = await Promise.all([
      pool.query(`
        SELECT SUM(amount)::float AS gross_pos_revenue,
          COUNT(*)::int AS total_orders,
          AVG(amount)::float AS avg_order_value,
          COUNT(DISTINCT location)::int AS locations
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
      `, orderParams),
      pool.query(`
        SELECT COUNT(*)::int AS total_items,
          COALESCE(SUM(${INVENTORY_VALUE_SQL}),0)::float AS stock_value,
          COUNT(*) FILTER (WHERE ${INVENTORY_REVIEW_SQL})::int AS valuation_review_count,
          COUNT(*) FILTER (WHERE status IN ('Critical','Low'))::int AS at_risk
        FROM inventory_items
        WHERE ($1::text[] IS NULL OR location=ANY($1::text[]))
      `, [scope.recordBranches]),
      pool.query(`
        SELECT location, COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1 AND date <= $2
          AND ($3::text[] IS NULL OR location=ANY($3::text[]))
        GROUP BY location
      `, orderParams),
      pool.query(`
        SELECT oi.item_name AS name,
          SUM(oi.quantity * oi.unit_price)::float AS revenue,
          SUM(oi.quantity)::int AS qty,
          NULL::float AS margin_pct
        FROM order_items oi
        JOIN orders o ON o.id=oi.order_id
        WHERE o.date >= $1 AND o.date <= $2
          AND ($3::text[] IS NULL OR o.location=ANY($3::text[]))
        GROUP BY oi.item_name ORDER BY revenue DESC LIMIT 5
      `, orderParams),
      pool.query(`
        SELECT channel, SUM(qty_sold * selling_price)::float AS revenue
        FROM product_mix_data
        WHERE ($1::text[] IS NULL OR branch=ANY($1::text[]))
        GROUP BY channel ORDER BY revenue DESC
      `, [scope.recordBranches]),
      readPostedPnlRows(scope.from, scope.to, scope.recordBranches),
    ]);

    const costRes = await pool.query(`
      SELECT SUM(qty_sold * recipe_cost)::float AS total_food_cost,
             SUM(qty_sold * selling_price)::float AS total_pm_revenue,
             AVG((selling_price - recipe_cost) / selling_price * 100)::float AS avg_margin_pct
      FROM product_mix_data
      WHERE ($1::text[] IS NULL OR branch=ANY($1::text[]))
    `, [scope.recordBranches]);

    const orderCounts = mergeLocationRows(locOrderRes.rows).map((row: any) => ({
      location: row.location,
      orders: Number(row.orders ?? 0),
      previous_orders: 0,
      today_orders: 0,
      yesterday_orders: 0,
    }));
    const allLocationPerformance = buildLocationPerformance(
      scope.locations ?? [...RESTAURANT_OUTLETS],
      pnlRows.map(row => ({ ...row, branch: canonicalLocation(row.branch) })),
      [],
      orderCounts,
    );
    const supportLocations = allLocationPerformance.filter(
      row => !RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]),
    );
    const locationPerformance = allLocationPerformance
      .filter(row => RESTAURANT_OUTLETS.includes(row.name as typeof RESTAURANT_OUTLETS[number]))
      .map(row => ({ ...row, location: row.name }));

    res.json({
      sales: {
        ...salesRes.rows[0],
        total_revenue: summarizePnl(pnlRows).revenue,
        locations: orderCounts.filter(row =>
          RESTAURANT_OUTLETS.includes(row.location as typeof RESTAURANT_OUTLETS[number]),
        ).length,
      },
      inventory: invRes.rows[0],
      locationPerformance,
      supportLocationCount: supportLocations.length,
      supportLocationRevenue: round3(supportLocations.reduce((sum, row) => sum + row.revenue, 0)),
      topProducts: topProdRes.rows,
      channels: channelRes.rows,
      costs: costRes.rows[0],
      productMixHasDate: false,
      stockSnapshotAsOfNow: true,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
