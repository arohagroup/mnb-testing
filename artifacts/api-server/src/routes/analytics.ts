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

const router = Router();
import { reportingStartDate } from "../lib/reporting-start-date";
const SALES_ANALYTICS_START_DATE = "2026-07-26";
const PNL_TYPES = ["Revenue", "Cost of Goods Sold", "Expenses", "Other Income", "Other Expenses"];
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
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
      `, [SALES_ANALYTICS_START_DATE]),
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
      `, [SALES_ANALYTICS_START_DATE]),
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
      `, [SALES_ANALYTICS_START_DATE]),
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
      `, [SALES_ANALYTICS_START_DATE]),
      // Orders by status
      pool.query(`
        SELECT status, COUNT(*)::int AS count, SUM(amount)::float AS revenue
        FROM orders
        WHERE date >= $1
        GROUP BY status
        ORDER BY count DESC
      `, [SALES_ANALYTICS_START_DATE]),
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
      `, [SALES_ANALYTICS_START_DATE]),
      // Revenue by location
      pool.query(`
        SELECT location, SUM(amount)::float AS revenue, COUNT(*)::int AS orders
        FROM orders
        WHERE date >= $1
        GROUP BY location ORDER BY revenue DESC
      `, [SALES_ANALYTICS_START_DATE]),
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
      `, [SALES_ANALYTICS_START_DATE]),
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
    const REPORT_START_DATE = await reportingStartDate(pool);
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
        `Order counts include served POS orders from ${REPORT_START_DATE}; older sales shown on Sales Reports are not included here.`,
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
router.get("/analytics/executive", async (_req, res) => {
  try {
    const REPORT_START_DATE = await reportingStartDate(pool);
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
