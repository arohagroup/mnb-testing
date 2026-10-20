import { Router } from "express";
import { pool } from "@workspace/db";
import { submitForApproval } from "../lib/approval-links";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

const LEAVE_TYPES = ["Annual Leave", "Sick Leave", "Emergency Leave", "Unpaid Leave", "Maternity Leave", "Hajj Leave"];
const ENTITLEMENTS: Record<string, number> = {
  "Annual Leave": 30, "Sick Leave": 15, "Emergency Leave": 5,
  "Unpaid Leave": 99, "Maternity Leave": 60, "Hajj Leave": 15,
};

async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS hr_leaves (
      id           TEXT PRIMARY KEY,
      employee     TEXT NOT NULL,
      employee_id  TEXT NOT NULL DEFAULT '',
      department   TEXT NOT NULL DEFAULT '',
      branch       TEXT NOT NULL DEFAULT '',
      leave_type   TEXT NOT NULL,
      start_date   TEXT NOT NULL,
      end_date     TEXT NOT NULL,
      days         INTEGER NOT NULL DEFAULT 1,
      reason       TEXT DEFAULT '',
      status       TEXT NOT NULL DEFAULT 'Pending',
      approved_by  TEXT DEFAULT '',
      notes        TEXT DEFAULT '',
      created_at   TIMESTAMPTZ DEFAULT NOW(),
      updated_at   TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  const { rows } = await q(`SELECT COUNT(*) FROM hr_leaves`);
  if (!seedDemoData || Number(rows[0].count) > 0) return;

  const seeds = [
    { id:"lv-001", employee:"Ahmed Al-Farsi",   empId:"EMP-001", dept:"Kitchen",        branch:"Restaurant 1", type:"Annual Leave",    start:"2026-08-20", end:"2026-08-27", days:6, reason:"Family vacation to Jordan",               status:"Approved",  approvedBy:"Elena Rodriguez" },
    { id:"lv-002", employee:"Sarah Johnson",    empId:"EMP-002", dept:"Front of House", branch:"Restaurant 2", type:"Sick Leave",      start:"2026-08-10", end:"2026-08-12", days:2, reason:"Flu and fever, medical certificate attached", status:"Approved",  approvedBy:"Nadia Sultan" },
    { id:"lv-003", employee:"Mohammed Ali",     empId:"EMP-003", dept:"Delivery",       branch:"Restaurant 1", type:"Emergency Leave", start:"2026-08-09", end:"2026-08-09", days:1, reason:"Family emergency — urgent travel",           status:"Approved",  approvedBy:"Elena Rodriguez" },
    { id:"lv-004", employee:"Fatima Noor",      empId:"EMP-004", dept:"Front of House", branch:"Restaurant 3", type:"Annual Leave",    start:"2026-09-01", end:"2026-09-10", days:8, reason:"Eid holiday travel",                         status:"Pending",   approvedBy:"" },
    { id:"lv-005", employee:"Raj Patel",        empId:"EMP-005", dept:"Kitchen",        branch:"Restaurant 2", type:"Annual Leave",    start:"2026-09-15", end:"2026-09-22", days:6, reason:"India home visit",                           status:"Pending",   approvedBy:"" },
    { id:"lv-006", employee:"Omar Hassan",      empId:"EMP-007", dept:"Front of House", branch:"Restaurant 4", type:"Sick Leave",      start:"2026-08-11", end:"2026-08-13", days:2, reason:"Back injury, physiotherapy required",        status:"Pending",   approvedBy:"" },
    { id:"lv-007", employee:"Elena Rodriguez",  empId:"EMP-006", dept:"Management",     branch:"Restaurant 1", type:"Annual Leave",    start:"2026-09-05", end:"2026-09-12", days:6, reason:"Summer vacation",                           status:"Approved",  approvedBy:"GM Office" },
    { id:"lv-008", employee:"Layla Ahmed",      empId:"EMP-008", dept:"Kitchen",        branch:"Restaurant 3", type:"Maternity Leave", start:"2026-10-01", end:"2026-11-30", days:45, reason:"Maternity leave per Bahrain Labor Law",     status:"Approved",  approvedBy:"Elena Rodriguez" },
    { id:"lv-009", employee:"James Kim",        empId:"EMP-009", dept:"Delivery",       branch:"Restaurant 2", type:"Unpaid Leave",    start:"2026-08-25", end:"2026-08-26", days:2, reason:"Personal affairs",                          status:"Rejected",  approvedBy:"Nadia Sultan" },
    { id:"lv-010", employee:"Nadia Sultan",     empId:"EMP-010", dept:"Management",     branch:"Restaurant 4", type:"Hajj Leave",      start:"2026-12-01", end:"2026-12-15", days:12, reason:"Annual Hajj pilgrimage",                   status:"Approved",  approvedBy:"GM Office" },
    { id:"lv-011", employee:"Ahmed Al-Farsi",   empId:"EMP-001", dept:"Kitchen",        branch:"Restaurant 1", type:"Sick Leave",      start:"2026-07-14", end:"2026-07-15", days:2, reason:"Stomach infection",                         status:"Approved",  approvedBy:"Elena Rodriguez" },
    { id:"lv-012", employee:"Fatima Noor",      empId:"EMP-004", dept:"Front of House", branch:"Restaurant 3", type:"Emergency Leave", start:"2026-07-28", end:"2026-07-28", days:1, reason:"Child school emergency",                    status:"Approved",  approvedBy:"Nadia Sultan" },
    { id:"lv-013", employee:"Raj Patel",        empId:"EMP-005", dept:"Kitchen",        branch:"Restaurant 2", type:"Sick Leave",      start:"2026-08-05", end:"2026-08-06", days:2, reason:"High fever, doctor's rest advised",         status:"Approved",  approvedBy:"Elena Rodriguez" },
    { id:"lv-014", employee:"Mohammed Ali",     empId:"EMP-003", dept:"Delivery",       branch:"Restaurant 1", type:"Annual Leave",    start:"2026-10-10", end:"2026-10-17", days:6, reason:"National Day travel to Muscat",             status:"Pending",   approvedBy:"" },
    { id:"lv-015", employee:"James Kim",        empId:"EMP-009", dept:"Delivery",       branch:"Restaurant 2", type:"Annual Leave",    start:"2026-11-01", end:"2026-11-08", days:6, reason:"Korea family visit",                        status:"Pending",   approvedBy:"" },
  ];
  for (const s of seeds) {
    await q(
      `INSERT INTO hr_leaves(id,employee,employee_id,department,branch,leave_type,start_date,end_date,days,reason,status,approved_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING`,
      [s.id, s.employee, s.empId, s.dept, s.branch, s.type, s.start, s.end, s.days, s.reason, s.status, s.approvedBy]
    );
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

// GET /api/hr/leaves?status=&employee=&type=
router.get("/hr/leaves", async (req, res) => {
  try {
    const { status, employee, type } = req.query as Record<string, string>;
    const clauses: string[] = []; const params: any[] = [];
    if (status)   { params.push(status);          clauses.push(`status=$${params.length}`); }
    if (employee) { params.push(`%${employee}%`); clauses.push(`employee ILIKE $${params.length}`); }
    if (type)     { params.push(type);            clauses.push(`leave_type=$${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const { rows } = await q(`SELECT * FROM hr_leaves ${where} ORDER BY created_at DESC`, params);
    res.json(rows.map(r => ({
      id: r.id, employee: r.employee, employeeId: r.employee_id,
      department: r.department, branch: r.branch, leaveType: r.leave_type,
      startDate: r.start_date, endDate: r.end_date, days: r.days,
      reason: r.reason, status: r.status, approvedBy: r.approved_by, notes: r.notes,
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// GET /api/hr/leaves/balances — compute leave balance per employee
router.get("/hr/leaves/balances", async (_req, res) => {
  try {
    const { rows } = await q(`
      SELECT employee, leave_type, SUM(days)::int AS used
      FROM hr_leaves
      WHERE status = 'Approved'
      GROUP BY employee, leave_type
      ORDER BY employee, leave_type
    `);
    // Group by employee
    const map: Record<string, Record<string, number>> = {};
    rows.forEach((r: any) => {
      if (!map[r.employee]) map[r.employee] = {};
      map[r.employee][r.leave_type] = r.used;
    });
    const result = Object.entries(map).map(([employee, used]) => ({
      employee,
      balances: LEAVE_TYPES.map(type => ({
        type, entitlement: ENTITLEMENTS[type] ?? 0,
        used: used[type] ?? 0,
        remaining: (ENTITLEMENTS[type] ?? 0) - (used[type] ?? 0),
      })),
    }));
    res.json(result);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// POST /api/hr/leaves
router.post("/hr/leaves", async (req, res) => {
  try {
    const b = req.body;
    const id = `lv-${Date.now()}`;
    const { rows } = await q(
      `INSERT INTO hr_leaves(id,employee,employee_id,department,branch,leave_type,start_date,end_date,days,reason,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Pending') RETURNING *`,
      [id, b.employee, b.employeeId ?? "", b.department ?? "", b.branch ?? "",
       b.leaveType, b.startDate, b.endDate, b.days ?? 1, b.reason ?? ""]
    );
    const r = rows[0];
    await submitForApproval({
      type: "Leave Request",
      sourceType: "leave_request",
      sourceId: r.id,
      sourceNo: r.id,
      sourcePath: "/hr/leave-management",
      submittedById: req.staff!.id,
      submittedBy: req.staff!.name,
      date: r.start_date,
      amount: null,
      description: `${r.leave_type} (${r.days} day${Number(r.days) === 1 ? "" : "s"}) for ${r.employee}: ${r.reason || "No reason provided"}`,
    });
    res.status(201).json({ id: r.id, employee: r.employee, leaveType: r.leave_type, status: r.status, days: r.days });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// PATCH /api/hr/leaves/:id/status
router.patch("/hr/leaves/:id/status", async (req, res) => {
  try {
    const { status, approvedBy, notes } = req.body;
    const allowed = ["Approved", "Rejected", "Cancelled", "Pending"];
    if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid status" });
    if (["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({ error: "Use Approval Workflow to approve or reject this leave request" });
    }
    const { rows } = await q(
      `UPDATE hr_leaves SET status=$1, approved_by=$2, notes=$3, updated_at=NOW() WHERE id=$4 RETURNING *`,
      [status, approvedBy ?? "", notes ?? "", req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const r = rows[0];
    res.json({ id: r.id, employee: r.employee, status: r.status, approvedBy: r.approved_by });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
