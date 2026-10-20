import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS hr_performance (
      id               TEXT PRIMARY KEY,
      employee         TEXT NOT NULL,
      employee_id      TEXT NOT NULL DEFAULT '',
      department       TEXT NOT NULL DEFAULT '',
      branch           TEXT NOT NULL DEFAULT '',
      period           TEXT NOT NULL,
      reviewer         TEXT NOT NULL DEFAULT '',
      punctuality      INTEGER NOT NULL DEFAULT 3,
      quality          INTEGER NOT NULL DEFAULT 3,
      teamwork         INTEGER NOT NULL DEFAULT 3,
      customer_service INTEGER NOT NULL DEFAULT 3,
      productivity     INTEGER NOT NULL DEFAULT 3,
      overall_rating   NUMERIC(3,1) NOT NULL DEFAULT 3.0,
      kpi_score        INTEGER NOT NULL DEFAULT 70,
      strengths        TEXT DEFAULT '',
      areas_to_improve TEXT DEFAULT '',
      goals            TEXT DEFAULT '',
      status           TEXT NOT NULL DEFAULT 'Draft',
      created_at       TIMESTAMPTZ DEFAULT NOW(),
      updated_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  const { rows } = await q(`SELECT COUNT(*) FROM hr_performance`);
  if (!seedDemoData || Number(rows[0].count) > 0) return;

  const seeds = [
    { id:"pr-001", emp:"Ahmed Al-Farsi",   empId:"EMP-001", dept:"Kitchen",        branch:"Restaurant 1", period:"Q2 2026", reviewer:"Elena Rodriguez", punc:4, qual:5, team:4, cs:4, prod:5, kpi:88, strengths:"Excellent dish consistency, creative specials, fast service during peaks", areas:"Could improve documentation of new recipes", goals:"Train 2 junior chefs by Q3 2026", status:"Reviewed" },
    { id:"pr-002", emp:"Sarah Johnson",    empId:"EMP-002", dept:"Front of House", branch:"Restaurant 2", period:"Q2 2026", reviewer:"Nadia Sultan",    punc:3, qual:4, team:5, cs:5, prod:4, kpi:82, strengths:"Outstanding guest relations, upselling skills", areas:"Occasionally late for opening shifts", goals:"Achieve 95% customer satisfaction score", status:"Reviewed" },
    { id:"pr-003", emp:"Mohammed Ali",     empId:"EMP-003", dept:"Delivery",       branch:"Restaurant 1", period:"Q2 2026", reviewer:"Elena Rodriguez", punc:4, qual:3, team:3, cs:4, prod:4, kpi:74, strengths:"Reliable, knows all delivery routes well",       areas:"Order accuracy needs improvement",           goals:"Zero incorrect deliveries for 30 days",    status:"Reviewed" },
    { id:"pr-004", emp:"Fatima Noor",      empId:"EMP-004", dept:"Front of House", branch:"Restaurant 3", period:"Q2 2026", reviewer:"Nadia Sultan",    punc:5, qual:4, team:4, cs:4, prod:4, kpi:84, strengths:"Always punctual, calm under pressure",           areas:"Should take more initiative",               goals:"Lead at least 1 team training session",    status:"Submitted" },
    { id:"pr-005", emp:"Raj Patel",        empId:"EMP-005", dept:"Kitchen",        branch:"Restaurant 2", period:"Q2 2026", reviewer:"Elena Rodriguez", punc:3, qual:5, team:4, cs:3, prod:4, kpi:79, strengths:"Exceptional food preparation skills",            areas:"Communication with FOH team",               goals:"Reduce prep waste by 10%",                 status:"Submitted" },
    { id:"pr-006", emp:"Elena Rodriguez",  empId:"EMP-006", dept:"Management",     branch:"Restaurant 1", period:"Q2 2026", reviewer:"GM Office",       punc:5, qual:5, team:5, cs:5, prod:5, kpi:96, strengths:"Exceptional leadership and operational control", areas:"Can delegate more to senior staff",          goals:"Open Restaurant 5 by Q4 2026",             status:"Reviewed" },
    { id:"pr-007", emp:"Omar Hassan",      empId:"EMP-007", dept:"Front of House", branch:"Restaurant 4", period:"Q2 2026", reviewer:"Nadia Sultan",    punc:2, qual:3, team:3, cs:4, prod:3, kpi:62, strengths:"Good with customers, friendly personality",      areas:"Punctuality and following dress code",       goals:"No late arrivals for 60 days",             status:"Reviewed" },
    { id:"pr-008", emp:"Layla Ahmed",      empId:"EMP-008", dept:"Kitchen",        branch:"Restaurant 3", period:"Q2 2026", reviewer:"Elena Rodriguez", punc:4, qual:4, team:5, cs:3, prod:4, kpi:80, strengths:"Team player, excellent at high-volume service",  areas:"Recipe accuracy during busy periods",       goals:"Obtain food safety Level 3 certificate",   status:"Draft" },
    { id:"pr-009", emp:"James Kim",        empId:"EMP-009", dept:"Delivery",       branch:"Restaurant 2", period:"Q2 2026", reviewer:"Nadia Sultan",    punc:3, qual:3, team:3, cs:3, prod:3, kpi:65, strengths:"Familiar with delivery platforms",              areas:"Overall attitude and responsiveness",       goals:"Achieve 4.5 star delivery rating",         status:"Draft" },
    { id:"pr-010", emp:"Nadia Sultan",     empId:"EMP-010", dept:"Management",     branch:"Restaurant 4", period:"Q2 2026", reviewer:"GM Office",       punc:4, qual:4, team:4, cs:4, prod:4, kpi:85, strengths:"Strong administrative skills and scheduling",   areas:"Cost management needs attention",           goals:"Reduce overtime costs by 15%",             status:"Reviewed" },
    // Q1 2026 reviews
    { id:"pr-011", emp:"Ahmed Al-Farsi",   empId:"EMP-001", dept:"Kitchen",        branch:"Restaurant 1", period:"Q1 2026", reviewer:"Elena Rodriguez", punc:4, qual:4, team:4, cs:4, prod:4, kpi:82, strengths:"Consistent performance and leadership",          areas:"Time management during busy hours",          goals:"Train junior cooks",                       status:"Reviewed" },
    { id:"pr-012", emp:"Sarah Johnson",    empId:"EMP-002", dept:"Front of House", branch:"Restaurant 2", period:"Q1 2026", reviewer:"Nadia Sultan",    punc:4, qual:4, team:4, cs:5, prod:4, kpi:84, strengths:"Customer-focused, great upselling",             areas:"Speed during peak hours",                   goals:"Increase tips by 20%",                     status:"Reviewed" },
    { id:"pr-013", emp:"Elena Rodriguez",  empId:"EMP-006", dept:"Management",     branch:"Restaurant 1", period:"Q1 2026", reviewer:"GM Office",       punc:5, qual:5, team:5, cs:5, prod:4, kpi:94, strengths:"Smooth operations management",                  areas:"Document processes better",                 goals:"Implement new POS system",                 status:"Reviewed" },
  ];

  for (const s of seeds) {
    const overall = parseFloat(((s.punc + s.qual + s.team + s.cs + s.prod) / 5).toFixed(1));
    await q(
      `INSERT INTO hr_performance(id,employee,employee_id,department,branch,period,reviewer,punctuality,quality,teamwork,customer_service,productivity,overall_rating,kpi_score,strengths,areas_to_improve,goals,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT DO NOTHING`,
      [s.id, s.emp, s.empId, s.dept, s.branch, s.period, s.reviewer,
       s.punc, s.qual, s.team, s.cs, s.prod, overall, s.kpi, s.strengths, s.areas, s.goals, s.status]
    );
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

// GET /api/hr/performance?period=&employee=&department=&status=
router.get("/hr/performance", async (req, res) => {
  try {
    const { period, employee, department, status } = req.query as Record<string, string>;
    const clauses: string[] = []; const params: any[] = [];
    if (period)     { params.push(period);          clauses.push(`period=$${params.length}`); }
    if (employee)   { params.push(`%${employee}%`); clauses.push(`employee ILIKE $${params.length}`); }
    if (department) { params.push(department);      clauses.push(`department=$${params.length}`); }
    if (status)     { params.push(status);          clauses.push(`status=$${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const { rows } = await q(`SELECT * FROM hr_performance ${where} ORDER BY period DESC, overall_rating DESC`, params);
    res.json(rows.map(r => ({
      id: r.id, employee: r.employee, employeeId: r.employee_id,
      department: r.department, branch: r.branch, period: r.period, reviewer: r.reviewer,
      punctuality: r.punctuality, quality: r.quality, teamwork: r.teamwork,
      customerService: r.customer_service, productivity: r.productivity,
      overallRating: Number(r.overall_rating), kpiScore: r.kpi_score,
      strengths: r.strengths, areasToImprove: r.areas_to_improve, goals: r.goals, status: r.status,
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// GET /api/hr/performance/periods
router.get("/hr/performance/periods", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT DISTINCT period FROM hr_performance ORDER BY period DESC`);
    res.json(rows.map(r => r.period));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// POST /api/hr/performance
router.post("/hr/performance", async (req, res) => {
  try {
    const b = req.body;
    const id = `pr-${Date.now()}`;
    const overall = parseFloat((
      ((b.punctuality ?? 3) + (b.quality ?? 3) + (b.teamwork ?? 3) + (b.customerService ?? 3) + (b.productivity ?? 3)) / 5
    ).toFixed(1));
    const { rows } = await q(
      `INSERT INTO hr_performance(id,employee,employee_id,department,branch,period,reviewer,punctuality,quality,teamwork,customer_service,productivity,overall_rating,kpi_score,strengths,areas_to_improve,goals,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'Draft') RETURNING *`,
      [id, b.employee, b.employeeId ?? "", b.department ?? "", b.branch ?? "", b.period,
       b.reviewer ?? "", b.punctuality ?? 3, b.quality ?? 3, b.teamwork ?? 3,
       b.customerService ?? 3, b.productivity ?? 3, overall, b.kpiScore ?? 70,
       b.strengths ?? "", b.areasToImprove ?? "", b.goals ?? ""]
    );
    const r = rows[0];
    res.status(201).json({ id: r.id, employee: r.employee, period: r.period, overallRating: Number(r.overall_rating), status: r.status });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// PATCH /api/hr/performance/:id/status
router.patch("/hr/performance/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ["Draft", "Submitted", "Reviewed"];
    if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid status" });
    const { rows } = await q(
      `UPDATE hr_performance SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
      [status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json({ id: rows[0].id, status: rows[0].status });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
