import { randomUUID } from "node:crypto";
import { Router } from "express";
import { pool } from "@workspace/db";
import { decideApproval, ensureApprovalLinkSchema, submitForApprovalInTransaction } from "../lib/approval-links";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { shiftOverlapsHrLeave, unpackHrShiftAssignment, validHrIsoDate } from "../lib/hr-leave-rules";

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
    const scope = hrBranchScope(req.staff!, req.query.branch as string | undefined);
    if (scope) { params.push(scope); clauses.push(`branch = ANY($${params.length}::text[])`); }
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
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

// GET /api/hr/leaves/balances — compute leave balance per employee
router.get("/hr/leaves/balances", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, req.query.branch as string | undefined);
    const params = scope ? [scope] : [];
    const where = scope ? "AND branch = ANY($1::text[])" : "";
    const { rows } = await q(`
      SELECT employee, branch, leave_type, SUM(days)::int AS used
      FROM hr_leaves
      WHERE status = 'Approved'
      ${where}
      GROUP BY employee, branch, leave_type
      ORDER BY employee, branch, leave_type
    `, params);
    // Group by employee
    const map: Record<string, { employee: string; branch: string; used: Record<string, number> }> = {};
    rows.forEach((r: any) => {
      const key = `${r.employee}::${r.branch}`;
      if (!map[key]) map[key] = { employee: r.employee, branch: r.branch, used: {} };
      map[key].used[r.leave_type] = r.used;
    });
    const result = Object.values(map).map(({ employee, branch, used }) => ({
      employee,
      branch,
      balances: LEAVE_TYPES.map(type => ({
        type, entitlement: ENTITLEMENTS[type] ?? 0,
        used: used[type] ?? 0,
        remaining: (ENTITLEMENTS[type] ?? 0) - (used[type] ?? 0),
      })),
    }));
    res.json(result);
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

// POST /api/hr/leaves
router.post("/hr/leaves", async (req, res) => {
  const client = await pool.connect();
  try {
    const b = req.body;
    const employeeId = String(b.employeeId ?? "").trim();
    if (!employeeId || !LEAVE_TYPES.includes(b.leaveType) ||
        !validHrIsoDate(b.startDate) ||
        !validHrIsoDate(b.endDate) ||
        new Date(`${b.endDate}T00:00:00Z`) < new Date(`${b.startDate}T00:00:00Z`)) {
      res.status(400).json({ error: "Select an employee, leave type, and valid date range." });
      return;
    }
    const days = Number(b.days);
    if (!Number.isInteger(days) || days < 1) {
      res.status(400).json({ error: "Leave days must be a positive whole number." });
      return;
    }
    const dateSpanDays = Math.floor(
      (Date.parse(`${b.endDate}T00:00:00.000Z`) - Date.parse(`${b.startDate}T00:00:00.000Z`)) / 86_400_000,
    ) + 1;
    if (days > dateSpanDays) {
      res.status(400).json({ error: "Leave days cannot exceed the selected date range." });
      return;
    }
    const { rows: employeeRows } = await client.query(
      `SELECT id,emp_id,full_name,department,branch,status
       FROM employees WHERE id=$1 OR emp_id=$1 LIMIT 2`,
      [employeeId],
    );
    if (employeeRows.length !== 1 || employeeRows[0].status !== "Active") {
      res.status(400).json({ error: "Select one active employee from Employee Management." });
      return;
    }
    const employee = employeeRows[0];
    assertHrBranchAccess(req.staff!, employee.branch);
    const id = `lv-${randomUUID()}`;
    await ensureApprovalLinkSchema();
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO hr_leaves(id,employee,employee_id,department,branch,leave_type,start_date,end_date,days,reason,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Pending') RETURNING *`,
      [id, employee.full_name, employee.emp_id, employee.department, employee.branch,
       b.leaveType, b.startDate, b.endDate, days, String(b.reason ?? "").slice(0, 1000)]
    );
    const r = rows[0];
    await submitForApprovalInTransaction(client, {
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
    await client.query("COMMIT");
    res.status(201).json({ id: r.id, employee: r.employee, leaveType: r.leave_type, status: r.status, days: r.days });
  } catch (e: any) {
    await client.query("ROLLBACK");
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

// PATCH /api/hr/leaves/:id/status
router.patch("/hr/leaves/:id/status", async (req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM hr_leaves WHERE id=$1`, [req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, rows[0].branch);
    res.status(400).json({ error: "Leave status must be changed through its linked approval workflow." });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.post("/hr/leaves/:id/decision", async (req, res) => {
  try {
    const status = req.body?.status;
    if (status !== "Approved" && status !== "Rejected") {
      res.status(400).json({ error: "Choose Approved or Rejected." });
      return;
    }
    const { rows: leaveRows } = await q(`SELECT * FROM hr_leaves WHERE id=$1`, [req.params.id]);
    const leave = leaveRows[0];
    if (!leave) { res.status(404).json({ error: "Leave request not found." }); return; }
    assertHrBranchAccess(req.staff!, leave.branch);
    const { rows: approvalRows } = await q(
      `SELECT id,submitted_by_id FROM approvals WHERE source_type='leave_request' AND source_id=$1`,
      [leave.id],
    );
    if (!approvalRows[0]) {
      res.status(409).json({ error: "This leave request has no linked approval record." });
      return;
    }
    if (approvalRows[0].submitted_by_id === req.staff!.id) {
      res.status(403).json({ error: "The employee who submitted a leave request cannot approve or reject it." });
      return;
    }
    if (status === "Approved") {
      const { rows: employeeRows } = await q(
        `SELECT id FROM employees WHERE id=$1 OR emp_id=$1 LIMIT 1`,
        [leave.employee_id],
      );
      const leaveWithEmployeeId = { ...leave, employee_record_id: employeeRows[0]?.id ?? "" };
      const { rows: shifts } = await q(
        `SELECT id,name,start_time,end_time,assigned_employees
         FROM shifts
         WHERE assigned_employees IS NOT NULL`,
      );
      const conflicts = shifts.filter((shift: any) => shiftOverlapsHrLeave(shift, leaveWithEmployeeId))
        .map((shift: any) => {
          const assignment = unpackHrShiftAssignment(shift.assigned_employees);
          return {
            id: shift.id,
            name: shift.name,
            date: assignment.workDate,
            startTime: shift.start_time,
            endTime: shift.end_time,
          };
        });
      if (conflicts.length && req.body?.confirmShiftConflict !== true) {
        res.status(409).json({
          error: `This leave overlaps ${conflicts.length} dated shift(s). Review the roster conflict before deciding.`,
          requiresShiftConflictConfirmation: true,
          conflicts,
        });
        return;
      }
    }
    const comment = String(req.body?.comment ?? "").slice(0, 1000);
    const result = await decideApproval(approvalRows[0].id, status, comment, {
      id: req.staff!.id,
      name: req.staff!.name,
    });
    res.json({ id: leave.id, status: result.status, approvedBy: result.decided_by });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

export default router;
