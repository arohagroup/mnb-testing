import { Router } from "express";
import { pool } from "@workspace/db";
import { isGlobalStaff } from "../middlewares/authorization";
import { getPosPaymentTotals } from "../lib/pos-payments";
import { getSalesReportStartDate, SALES_REPORT_START_DATE } from "../lib/sales-report-cutoff";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);

type SalesReportLocationScope =
  | { ok: true; branches: string[] | null }
  | { ok: false; error: string; status: 400 | 403 };

function salesReportBranches(req: any, requestedLocation: string): SalesReportLocationScope {
  if (requestedLocation !== "all" && !(RESTAURANT_OUTLETS as readonly string[]).includes(requestedLocation)) {
    return { ok: false, error: "Choose a valid restaurant location.", status: 400 };
  }

  const staff = req.staff;
  const assignedLocations = staff && !isGlobalStaff(staff)
    ? recordBranchesForOutlets(staff.outlets ?? [])
    : null;
  const selectedLocations = requestedLocation === "all"
    ? null
    : recordBranchesForOutlets([requestedLocation]);

  if (assignedLocations && selectedLocations?.some(location => !assignedLocations.includes(location))) {
    return { ok: false, error: "You can only access reports for your assigned locations.", status: 403 };
  }

  return { ok: true, branches: selectedLocations ?? assignedLocations };
}

router.get("/reports/payment-totals", async (req, res): Promise<void> => {
  const { from, to, location: requestedLocation = "all", scope } = req.query as Record<string, string>;
  const validDate = (value: string | undefined) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };

  if (!validDate(from) || !validDate(to) || from > to) {
    res.status(400).json({ error: "A valid from/to date range is required." });
    return;
  }

  try {
    const locationScope = salesReportBranches(req, requestedLocation);
    if (!locationScope.ok) {
      res.status(locationScope.status).json({ error: locationScope.error });
      return;
    }
    const reportFrom = scope === "sales-report" ? getSalesReportStartDate(from) : from;
    const totals = await getPosPaymentTotals(reportFrom, to, locationScope.branches);
    res.json(totals);
  } catch (error: any) {
    req.log.error({ err: error }, "Unable to load POS payment totals");
    res.status(500).json({ error: "Unable to load POS payment totals." });
  }
});

/* ─── SALES REPORT ─── */
// orders: id, order_no, date(text YYYY-MM-DD), location, amount, status (Served/Preparing/Ready)
// order_items: id, order_id, item_name, quantity, unit_price
router.get("/reports/sales", async (req, res) => {
  try {
    const {
      from: requestedFrom = SALES_REPORT_START_DATE,
      to = SALES_REPORT_START_DATE,
      location: requestedLocation = "all",
    } = req.query as Record<string, string>;
    const locationScope = salesReportBranches(req, requestedLocation);
    if (!locationScope.ok) {
      res.status(locationScope.status).json({ error: locationScope.error });
      return;
    }
    const from = getSalesReportStartDate(requestedFrom);
    const locationClause = locationScope.branches ? "AND location = ANY($3::text[])" : "";
    const orderLocationClause = locationScope.branches ? "AND o.location = ANY($3::text[])" : "";
    const queryParams = locationScope.branches ? [from, to, locationScope.branches] : [from, to];
    const { rows: itemTableCheck } = await q(
      "SELECT to_regclass('public.order_items') IS NOT NULL AS available",
    );
    const scopedTopItemsQuery = itemTableCheck[0]?.available
      ? q(`SELECT
           oi.item_name,
           SUM(oi.quantity) AS qty,
           SUM(oi.quantity * oi.unit_price) AS revenue
         FROM order_items oi
         JOIN orders o ON oi.order_id = o.id
         WHERE o.date BETWEEN $1 AND $2
           AND o.status = 'Served'
           ${orderLocationClause}
         GROUP BY oi.item_name ORDER BY revenue DESC LIMIT 10`, queryParams)
      : Promise.resolve({ rows: [] as any[] });

    const [summary, daily, topItems, byBranch, byStatus] = await Promise.all([
      q(`SELECT
          COUNT(*)                                    AS total_orders,
          COALESCE(SUM(amount), 0)                    AS total_revenue,
          COALESCE(AVG(amount), 0)                    AS avg_order_value,
          COUNT(*) FILTER (WHERE status = 'Served')   AS served,
          COUNT(*) FILTER (WHERE status = 'Preparing') AS preparing,
          COALESCE(SUM(amount) FILTER (WHERE status = 'Served'), 0) AS served_revenue
         FROM orders
         WHERE date BETWEEN $1 AND $2 ${locationClause}`, queryParams),

      q(`SELECT
          date AS day,
          COUNT(*)                                   AS orders,
          COALESCE(SUM(amount), 0)                   AS revenue,
          COALESCE(AVG(amount), 0)                   AS avg_value,
          COUNT(*) FILTER (WHERE status = 'Served')  AS served
         FROM orders
         WHERE date BETWEEN $1 AND $2 ${locationClause}
         GROUP BY date ORDER BY date`, queryParams),

      scopedTopItemsQuery,

      q(`SELECT
          location,
          COUNT(*)             AS orders,
          COALESCE(SUM(amount), 0) AS revenue
         FROM orders
         WHERE date BETWEEN $1 AND $2 ${locationClause}
         GROUP BY location ORDER BY revenue DESC`, queryParams),

      q(`SELECT status, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
         FROM orders
         WHERE date BETWEEN $1 AND $2 ${locationClause}
         GROUP BY status ORDER BY count DESC`, queryParams),
    ]);

    const s = summary.rows[0];
    res.json({
      summary: {
        totalOrders: Number(s.total_orders),
        totalRevenue: Number(s.total_revenue),
        avgOrderValue: Number(Number(s.avg_order_value).toFixed(3)),
        served: Number(s.served),
        completed: Number(s.served),
        preparing: Number(s.preparing),
        servedRevenue: Number(s.served_revenue),
      },
      daily: daily.rows.map(r => ({
        day: r.day, orders: Number(r.orders),
        revenue: Number(r.revenue), avgValue: Number(Number(r.avg_value).toFixed(3)),
        served: Number(r.served),
        completed: Number(r.served),
      })),
      topItems: topItems.rows.map(r => ({ name: r.item_name, qty: Number(r.qty), revenue: Number(r.revenue) })),
      byBranch: byBranch.rows.map(r => ({ location: r.location, orders: Number(r.orders), revenue: Number(r.revenue) })),
      byStatus: byStatus.rows.map(r => ({
        status: r.status === "Served" ? "completed" : r.status === "Preparing" || r.status === "Ready" ? "active" : String(r.status).toLowerCase(),
        count: Number(r.count),
        total: Number(r.total),
      })),
      dateRange: { from, to },
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── PROCUREMENT REPORT ─── */
// purchase_entries: id, no, vendor, date(text), item, category, quantity, unit_price, vat, total, status
// goods_receiving: id, no, date(text), vendor, branch, status, lines(jsonb)
// purchase_requests: id, no, date(text), requested_by, branch, category, status, lines(jsonb)
router.get("/reports/procurement", async (req, res) => {
  try {
    const { from = "2026-01-01", to = "2026-08-11" } = req.query as Record<string, string>;

    const [summary, byVendor, entries, grnCount, reqSummary] = await Promise.all([
      q(`SELECT
          COUNT(*)                                         AS total_entries,
          COALESCE(SUM(total), 0)                         AS total_spend,
          COALESCE(AVG(total), 0)                         AS avg_po_value,
          COUNT(*) FILTER (WHERE status = 'Approved')     AS approved,
          COUNT(*) FILTER (WHERE status = 'Received')     AS received,
          COUNT(*) FILTER (WHERE status = 'Draft')        AS draft,
          COUNT(*) FILTER (WHERE status = 'Paid')         AS paid
         FROM purchase_entries
         WHERE date BETWEEN $1 AND $2`, [from, to]),

      q(`SELECT
          vendor,
          COUNT(*)             AS po_count,
          COALESCE(SUM(total), 0) AS total_spend,
          COUNT(*) FILTER (WHERE status = 'Draft') AS pending
         FROM purchase_entries
         WHERE date BETWEEN $1 AND $2
         GROUP BY vendor ORDER BY total_spend DESC LIMIT 10`, [from, to]),

      q(`SELECT id, no, vendor, total, vat, status, category, date
         FROM purchase_entries
         WHERE date BETWEEN $1 AND $2
         ORDER BY date DESC LIMIT 50`, [from, to]),

      q(`SELECT
          COUNT(*) AS total_grn,
          COUNT(*) FILTER (WHERE status = 'Completed') AS completed_grn,
          COUNT(*) FILTER (WHERE status = 'Draft') AS draft_grn
         FROM goods_receiving
         WHERE date BETWEEN $1 AND $2`, [from, to]),

      q(`SELECT
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status = 'Approved') AS approved,
          COUNT(*) FILTER (WHERE status = 'Pending') AS pending,
          COUNT(*) FILTER (WHERE status = 'Rejected') AS rejected
         FROM purchase_requests
         WHERE date BETWEEN $1 AND $2`, [from, to]),
    ]);

    const s   = summary.rows[0];
    const grn = grnCount.rows[0];
    const rq  = reqSummary.rows[0];

    res.json({
      summary: {
        totalEntries: Number(s.total_entries),
        totalSpend: Number(s.total_spend),
        avgPoValue: Number(Number(s.avg_po_value).toFixed(3)),
        approved: Number(s.approved),
        received: Number(s.received),
        paid: Number(s.paid),
        draft: Number(s.draft),
        totalGrn: Number(grn.total_grn),
        completedGrn: Number(grn.completed_grn),
        totalRequests: Number(rq.total),
        approvedRequests: Number(rq.approved),
        pendingRequests: Number(rq.pending),
      },
      byVendor: byVendor.rows.map(r => ({ vendor: r.vendor, poCount: Number(r.po_count), totalSpend: Number(r.total_spend), pending: Number(r.pending) })),
      entries: entries.rows.map(r => ({ id: r.id, poNumber: r.no, vendor: r.vendor, amount: Number(r.total), vat: Number(r.vat), status: r.status, category: r.category, date: r.date })),
      dateRange: { from, to },
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── HR REPORT ─── */
// hr_attendance: date(text), status (Present/Late/Absent/Holiday)
// hr_leaves: start_date(text), status (Pending/Approved/Rejected), days
// hr_performance: period(text), overall_rating, kpi_score
// payroll_entries: period(text), basic_salary, allowances, overtime, deductions, social_insurance
router.get("/reports/hr", async (req, res) => {
  try {
    const { month = "2026-08" } = req.query as Record<string, string>;
    const monthPrefix = month + "%";

    const [empSummary, byDept, attendance, leaves, performance, payroll] = await Promise.all([
      q(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status='Active') AS active,
          COUNT(*) FILTER (WHERE status='Inactive') AS inactive,
          COUNT(DISTINCT department) AS departments
         FROM employees`),

      q(`SELECT department, COUNT(*) AS count,
          COUNT(*) FILTER (WHERE status='Active') AS active
         FROM employees GROUP BY department ORDER BY count DESC`),

      q(`SELECT
          COUNT(*) AS total_records,
          COUNT(*) FILTER (WHERE status='Present') AS present,
          COUNT(*) FILTER (WHERE status='Late') AS late,
          COUNT(*) FILTER (WHERE status='Absent') AS absent,
          COUNT(*) FILTER (WHERE status='Holiday') AS holiday
         FROM hr_attendance
         WHERE date LIKE $1`, [monthPrefix]),

      q(`SELECT
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status='Approved') AS approved,
          COUNT(*) FILTER (WHERE status='Pending') AS pending,
          COUNT(*) FILTER (WHERE status='Rejected') AS rejected,
          COALESCE(SUM(days), 0) AS total_days
         FROM hr_leaves
         WHERE start_date LIKE $1 OR end_date LIKE $1`, [monthPrefix]),

      q(`SELECT
          COUNT(*) AS total_reviews,
          ROUND(AVG(overall_rating), 1) AS avg_rating,
          ROUND(AVG(kpi_score), 1) AS avg_kpi,
          COUNT(*) FILTER (WHERE overall_rating >= 4) AS high_performers,
          COUNT(*) FILTER (WHERE overall_rating < 3) AS low_performers
         FROM hr_performance`),

      q(`SELECT
          COUNT(*) AS total_employees,
          COALESCE(SUM(basic_salary), 0) AS total_basic,
          COALESCE(SUM(basic_salary + allowances + overtime), 0) AS total_gross,
          COALESCE(SUM(deductions + social_insurance), 0) AS total_deductions,
          COALESCE(SUM(basic_salary + allowances + overtime - deductions - social_insurance), 0) AS total_net
         FROM payroll_entries
         WHERE period LIKE $1`, [monthPrefix]),
    ]);

    const emp = empSummary.rows[0];
    const att = attendance.rows[0];
    const lv  = leaves.rows[0];
    const pf  = performance.rows[0];
    const py  = payroll.rows[0];

    const attTotal = Math.max(1, Number(att.total_records));
    res.json({
      employees: { total: Number(emp.total), active: Number(emp.active), inactive: Number(emp.inactive), departments: Number(emp.departments) },
      byDepartment: byDept.rows.map(r => ({ dept: r.department, count: Number(r.count), active: Number(r.active) })),
      attendance: {
        total: Number(att.total_records), present: Number(att.present), late: Number(att.late),
        absent: Number(att.absent), holiday: Number(att.holiday),
        attendanceRate: Number(((Number(att.present) + Number(att.late)) / attTotal * 100).toFixed(1)),
      },
      leaves: { total: Number(lv.total), approved: Number(lv.approved), pending: Number(lv.pending), rejected: Number(lv.rejected), totalDays: Number(lv.total_days) },
      performance: { totalReviews: Number(pf.total_reviews), avgRating: Number(pf.avg_rating), avgKpi: Number(pf.avg_kpi), highPerformers: Number(pf.high_performers), lowPerformers: Number(pf.low_performers) },
      payroll: { totalEmployees: Number(py.total_employees), totalBasic: Number(py.total_basic), totalGross: Number(py.total_gross), totalDeductions: Number(py.total_deductions), totalNet: Number(py.total_net) },
      month,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── FINANCIAL REPORT ─── */
// journal_entries: no, date(text), description, status, lines(jsonb)
// invoices: no, date(text), total, vat, status (Paid/Unpaid)
// purchase_entries: total, date(text)
// cash_closings: date(text), total_sales, cash_sales, card_sales
router.get("/reports/financial", async (req, res) => {
  try {
    const { from = "2026-01-01", to = "2026-08-11" } = req.query as Record<string, string>;

    const [revenueRow, purchasesRow, journalRow, recentJournals, invoiceRow, cashRow] = await Promise.all([
      // Revenue from served orders
      q(`SELECT
          COALESCE(SUM(amount), 0) AS total_revenue,
          COUNT(*) AS total_orders,
          COUNT(*) FILTER (WHERE status = 'Served') AS served_orders
         FROM orders WHERE date BETWEEN $1 AND $2`, [from, to]),

      // Total purchases (cost of goods)
      q(`SELECT
          COALESCE(SUM(total), 0) AS total_spend,
          COALESCE(SUM(vat), 0) AS total_vat_paid,
          COUNT(*) AS total_pos,
          COUNT(*) FILTER (WHERE status = 'Paid') AS paid_pos
         FROM purchase_entries WHERE date BETWEEN $1 AND $2`, [from, to]),

      // Journal entries count
      q(`SELECT
          COUNT(*) AS total_entries,
          COUNT(*) FILTER (WHERE status = 'Posted') AS posted,
          COUNT(*) FILTER (WHERE status = 'Draft') AS draft,
          COUNT(*) FILTER (WHERE status = 'Approved') AS approved
         FROM journal_entries WHERE date BETWEEN $1 AND $2`, [from, to]),

      // Recent journal entries
      q(`SELECT id, no, date, description, status, branch
         FROM journal_entries
         WHERE date BETWEEN $1 AND $2
         ORDER BY date DESC LIMIT 20`, [from, to]),

      // Invoice summary
      q(`SELECT
          COUNT(*) AS total_invoices,
          COALESCE(SUM(total) FILTER (WHERE status = 'Paid'), 0) AS paid_total,
          COALESCE(SUM(vat) FILTER (WHERE status = 'Paid'), 0) AS vat_collected,
          COALESCE(SUM(total) FILTER (WHERE status = 'Unpaid'), 0) AS unpaid_total,
          COUNT(*) FILTER (WHERE status = 'Unpaid') AS unpaid_count
         FROM invoices WHERE date BETWEEN $1 AND $2`, [from, to]),

      // Cash closings
      q(`SELECT
          COUNT(*) AS closing_count,
          COALESCE(SUM(total_sales), 0) AS total_sales,
          COALESCE(SUM(cash_sales), 0) AS cash_sales,
          COALESCE(SUM(card_sales), 0) AS card_sales
         FROM cash_closings WHERE date BETWEEN $1 AND $2`, [from, to]),
    ]);

    const rev = revenueRow.rows[0];
    const pur = purchasesRow.rows[0];
    const je  = journalRow.rows[0];
    const inv = invoiceRow.rows[0];
    const cc  = cashRow.rows[0];

    const revenue     = Number(rev.total_revenue);
    const totalSpend  = Number(pur.total_spend);
    const grossProfit = revenue - totalSpend;

    res.json({
      pnl: {
        revenue, totalOrders: Number(rev.total_orders), servedOrders: Number(rev.served_orders),
        totalSpend, grossProfit,
        grossMargin: revenue > 0 ? Number(((grossProfit / revenue) * 100).toFixed(1)) : 0,
      },
      purchases: {
        totalSpend: Number(pur.total_spend), vatPaid: Number(pur.total_vat_paid),
        totalPos: Number(pur.total_pos), paidPos: Number(pur.paid_pos),
      },
      journals: {
        totalEntries: Number(je.total_entries), posted: Number(je.posted),
        draft: Number(je.draft), approved: Number(je.approved),
      },
      recentJournals: recentJournals.rows.map(r => ({ id: r.id, no: r.no, date: r.date, description: r.description, status: r.status, branch: r.branch })),
      invoices: {
        total: Number(inv.total_invoices), paidTotal: Number(inv.paid_total),
        vatCollected: Number(inv.vat_collected), unpaidTotal: Number(inv.unpaid_total),
        unpaidCount: Number(inv.unpaid_count),
      },
      cash: {
        closingCount: Number(cc.closing_count), totalSales: Number(cc.total_sales),
        cashSales: Number(cc.cash_sales), cardSales: Number(cc.card_sales),
      },
      dateRange: { from, to },
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
