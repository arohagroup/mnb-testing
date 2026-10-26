import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS timesheets (
      id TEXT PRIMARY KEY,
      employee TEXT NOT NULL,
      role TEXT DEFAULT '',
      department TEXT DEFAULT '',
      date TEXT NOT NULL,
      project TEXT DEFAULT '',
      description TEXT DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      total_hours NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'Submitted',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  const { rows } = await q(`SELECT COUNT(*) FROM timesheets`);
  if (seedDemoData && Number(rows[0].count) === 0) {
    const seeds = [
      { id: "ts1", employee: "Ahmed Al-Farsi", role: "Head Chef", department: "Kitchen", date: "15 Jun 2026", project: "Dinner Service", description: "Regular shift + prep", start_time: "14:00", end_time: "23:00", total_hours: 9, status: "Approved" },
      { id: "ts2", employee: "Sarah Johnson", role: "Waitstaff", department: "Front of House", date: "15 Jun 2026", project: "Lunch Shift", description: "Lunch service", start_time: "11:00", end_time: "16:00", total_hours: 5, status: "Submitted" },
      { id: "ts3", employee: "Mohammed Ali", role: "Delivery Driver", department: "Delivery", date: "14 Jun 2026", project: "Evening Deliveries", description: "Juffair routes", start_time: "18:00", end_time: "23:30", total_hours: 5.5, status: "Approved" },
      { id: "ts4", employee: "Fatima Noor", role: "Cashier", department: "Front of House", date: "15 Jun 2026", project: "Morning Shift", description: "Opening & register", start_time: "08:00", end_time: "14:00", total_hours: 6, status: "Draft" },
      { id: "ts5", employee: "Raj Patel", role: "Line Cook", department: "Kitchen", date: "14 Jun 2026", project: "Prep Shift", description: "Vegetable and meat prep", start_time: "07:00", end_time: "16:00", total_hours: 9, status: "Approved" },
      { id: "ts6", employee: "Elena Rodriguez", role: "Restaurant Manager", department: "Management", date: "15 Jun 2026", project: "Full Day", description: "Admin and dinner service", start_time: "10:00", end_time: "20:00", total_hours: 10, status: "Submitted" },
      { id: "ts7", employee: "Omar Hassan", role: "Waitstaff", department: "Front of House", date: "13 Jun 2026", project: "Dinner Service", description: "Arrived late due to traffic", start_time: "18:30", end_time: "23:30", total_hours: 5, status: "Rejected" },
      { id: "ts8", employee: "Ahmed Al-Farsi", role: "Head Chef", department: "Kitchen", date: "14 Jun 2026", project: "Menu Planning", description: "New summer menu tasting", start_time: "10:00", end_time: "19:00", total_hours: 9, status: "Approved" },
    ];
    for (const s of seeds) {
      await q(
        `INSERT INTO timesheets (id,employee,role,department,date,project,description,start_time,end_time,total_hours,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
        [s.id, s.employee, s.role, s.department, s.date, s.project, s.description, s.start_time, s.end_time, s.total_hours, s.status]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

router.get("/timesheets", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, req.query.branch as string | undefined);
    const where = scope ? "WHERE employee_record.branch = ANY($1::text[])" : "";
    const { rows } = await q(
      `SELECT t.*, employee_record.id AS employee_record_id, employee_record.branch AS employee_branch
       FROM timesheets t
       LEFT JOIN LATERAL (
         SELECT e.id,e.branch
         FROM employees e
         WHERE e.id=t.employee OR e.emp_id=t.employee OR LOWER(e.full_name)=LOWER(t.employee)
         ORDER BY CASE WHEN e.id=t.employee THEN 0 WHEN e.emp_id=t.employee THEN 1 ELSE 2 END
         LIMIT 1
       ) employee_record ON TRUE
       ${where}
       ORDER BY t.created_at DESC`,
      scope ? [scope] : [],
    );
    res.json(rows.map(r => ({
      id: r.id, employee: r.employee, role: r.role, department: r.department,
      date: r.date, project: r.project, description: r.description,
      startTime: r.start_time, endTime: r.end_time,
      totalHours: Number(r.total_hours), status: r.status, branch: r.employee_branch,
      employeeId: r.employee_record_id,
    })));
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.post("/timesheets", async (req, res) => {
  try {
    const b = req.body;
    const employeeId = String(b.employeeId ?? "").trim();
    if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.date))) {
      res.status(400).json({ error: "Select an employee and a valid timesheet date." });
      return;
    }
    const { rows: employeeRows } = await q(
      `SELECT id,emp_id,full_name,department,job_title,branch,status
       FROM employees WHERE id=$1 OR emp_id=$1 LIMIT 2`,
      [employeeId],
    );
    if (employeeRows.length !== 1 || employeeRows[0].status !== "Active") {
      res.status(400).json({ error: "Select one active employee from Employee Management." });
      return;
    }
    const employee = employeeRows[0];
    assertHrBranchAccess(req.staff!, employee.branch);
    const parseTime = (value: unknown) => {
      if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
      const [hour, minute] = value.split(":").map(Number);
      return hour < 24 && minute < 60 ? hour * 60 + minute : null;
    };
    const start = parseTime(b.startTime);
    const end = parseTime(b.endTime);
    if (start === null || end === null || start === end) {
      res.status(400).json({ error: "Enter valid start and end times." });
      return;
    }
    const hours = ((end - start + 1440) % 1440) / 60;
    const id = `ts-${randomUUID()}`;
    const { rows } = await q(
      `INSERT INTO timesheets (id,employee,role,department,date,project,description,start_time,end_time,total_hours,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [id, employee.full_name, employee.job_title ?? "", employee.department ?? "", b.date, String(b.project ?? "Regular Shift").slice(0, 120),
       String(b.description ?? "").slice(0, 1000), b.startTime, b.endTime, hours, "Submitted"]
    );
    const r = rows[0];
    res.status(201).json({
      id: r.id, employee: r.employee, role: r.role, department: r.department,
      date: r.date, project: r.project, description: r.description,
      startTime: r.start_time, endTime: r.end_time,
      totalHours: Number(r.total_hours), status: r.status, branch: employee.branch, employeeId: employee.id,
    });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.patch("/timesheets/:id/status", async (req, res) => {
  try {
    const { rows: currentRows } = await q(
      `SELECT t.*, employee_record.id AS employee_record_id, employee_record.branch AS employee_branch
       FROM timesheets t
       LEFT JOIN LATERAL (
         SELECT e.id,e.branch
         FROM employees e
         WHERE e.id=t.employee OR e.emp_id=t.employee OR LOWER(e.full_name)=LOWER(t.employee)
         ORDER BY CASE WHEN e.id=t.employee THEN 0 WHEN e.emp_id=t.employee THEN 1 ELSE 2 END
         LIMIT 1
       ) employee_record ON TRUE
       WHERE t.id=$1`,
      [req.params.id],
    );
    const current = currentRows[0];
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, current.employee_branch);
    const transitions: Record<string, string[]> = {
      Draft: ["Submitted"],
      Submitted: ["Approved", "Rejected"],
      Rejected: ["Submitted"],
    };
    if (!transitions[current.status]?.includes(req.body.status)) {
      res.status(409).json({ error: `Cannot change timesheet status from ${current.status} to ${req.body.status}.` });
      return;
    }
    const { rows } = await q(
      `UPDATE timesheets SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
      [req.body.status, req.params.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const r = rows[0];
    res.json({
      id: r.id, employee: r.employee, role: r.role, department: r.department,
      date: r.date, project: r.project, description: r.description,
      startTime: r.start_time, endTime: r.end_time,
      totalHours: Number(r.total_hours), status: r.status, branch: current.employee_branch,
      employeeId: current.employee_record_id,
    });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

export default router;
