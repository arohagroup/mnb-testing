import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS hr_attendance (
      id          TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL DEFAULT '',
      employee    TEXT NOT NULL,
      department  TEXT NOT NULL DEFAULT '',
      branch      TEXT NOT NULL DEFAULT '',
      date        TEXT NOT NULL,
      check_in    TEXT,
      check_out   TEXT,
      total_hours NUMERIC(5,2) DEFAULT 0,
      status      TEXT NOT NULL DEFAULT 'Present',
      notes       TEXT DEFAULT '',
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  const { rows } = await q(`SELECT COUNT(*) FROM hr_attendance`);
  if (!seedDemoData || Number(rows[0].count) > 0) return;

  const employees = [
    { name: "Ahmed Al-Farsi",   dept: "Kitchen",        branch: "Restaurant 1", empId: "EMP-001" },
    { name: "Sarah Johnson",    dept: "Front of House", branch: "Restaurant 2", empId: "EMP-002" },
    { name: "Mohammed Ali",     dept: "Delivery",       branch: "Restaurant 1", empId: "EMP-003" },
    { name: "Fatima Noor",      dept: "Front of House", branch: "Restaurant 3", empId: "EMP-004" },
    { name: "Raj Patel",        dept: "Kitchen",        branch: "Restaurant 2", empId: "EMP-005" },
    { name: "Elena Rodriguez",  dept: "Management",     branch: "Restaurant 1", empId: "EMP-006" },
    { name: "Omar Hassan",      dept: "Front of House", branch: "Restaurant 4", empId: "EMP-007" },
    { name: "Layla Ahmed",      dept: "Kitchen",        branch: "Restaurant 3", empId: "EMP-008" },
    { name: "James Kim",        dept: "Delivery",       branch: "Restaurant 2", empId: "EMP-009" },
    { name: "Nadia Sultan",     dept: "Management",     branch: "Restaurant 4", empId: "EMP-010" },
  ];

  // Generate attendance for last 14 days
  const dates = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date("2026-08-11");
    d.setDate(d.getDate() - i);
    dates.push(d.toISOString().slice(0, 10));
  }

  const statusOpts: Array<[string, string|null, string|null, number]> = [
    ["Present",  "08:00", "17:00", 9],
    ["Present",  "08:15", "17:30", 9.25],
    ["Present",  "07:45", "16:45", 9],
    ["Late",     "09:20", "18:00", 8.67],
    ["Late",     "10:05", "19:00", 8.92],
    ["Absent",   null,    null,    0],
    ["Holiday",  null,    null,    0],
    ["Present",  "08:00", "16:00", 8],
  ];

  let seq = 1;
  const friday = [4]; // Fridays are off
  for (const emp of employees) {
    for (const date of dates) {
      const dow = new Date(date).getDay();
      let pick: typeof statusOpts[0];
      if (dow === 5) {
        pick = ["Holiday", null, null, 0];
      } else {
        // weighted random seeded by name+date hash
        const hash = (emp.name.charCodeAt(0) + date.charCodeAt(8)) % 8;
        pick = statusOpts[Math.min(hash, statusOpts.length - 1)];
      }
      const id = `att-${String(seq++).padStart(4,"0")}`;
      await q(
        `INSERT INTO hr_attendance(id,employee_id,employee,department,branch,date,check_in,check_out,total_hours,status)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
        [id, emp.empId, emp.name, emp.dept, emp.branch, date, pick[1], pick[2], pick[3], pick[0]]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

// GET /api/hr/attendance?date=&employee=&branch=&department=&status=
router.get("/hr/attendance", async (req, res) => {
  try {
    const { date, employee, branch, department, status } = req.query as Record<string, string>;
    const clauses: string[] = [];
    const params: any[] = [];
    const scope = hrBranchScope(req.staff!, branch);
    if (scope) { params.push(scope); clauses.push(`branch = ANY($${params.length}::text[])`); }
    if (date)       { params.push(date);       clauses.push(`date=$${params.length}`); }
    if (employee)   { params.push(`%${employee}%`); clauses.push(`employee ILIKE $${params.length}`); }
    if (branch)     { params.push(branch);     clauses.push(`branch=$${params.length}`); }
    if (department) { params.push(department); clauses.push(`department=$${params.length}`); }
    if (status)     { params.push(status);     clauses.push(`status=$${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const { rows } = await q(`SELECT * FROM hr_attendance ${where} ORDER BY date DESC, employee`, params);
    res.json(rows.map(r => ({
      id: r.id, employeeId: r.employee_id, employee: r.employee, department: r.department,
      branch: r.branch, date: r.date, checkIn: r.check_in, checkOut: r.check_out,
      totalHours: Number(r.total_hours), status: r.status, notes: r.notes,
    })));
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

// GET /api/hr/attendance/summary
router.get("/hr/attendance/summary", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, req.query.branch as string | undefined);
    const params = scope ? [scope] : [];
    const where = scope ? "WHERE branch = ANY($1::text[])" : "";
    const { rows } = await q(`
      SELECT
        status,
        COUNT(*)::int AS count
      FROM hr_attendance
      ${where}
      GROUP BY status
    `, params);
    const total = rows.reduce((s, r) => s + r.count, 0);
    const map: Record<string, number> = {};
    rows.forEach(r => { map[r.status] = r.count; });
    res.json({
      total, present: map.Present ?? 0, late: map.Late ?? 0,
      absent: map.Absent ?? 0, holiday: map.Holiday ?? 0,
      attendanceRate: total > 0 ? Math.round(((map.Present ?? 0) + (map.Late ?? 0)) / total * 100) : 0,
    });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

// GET /api/hr/attendance/by-employee — aggregate per employee
router.get("/hr/attendance/by-employee", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, req.query.branch as string | undefined);
    const params = scope ? [scope] : [];
    const where = scope ? "WHERE branch = ANY($1::text[])" : "";
    const { rows } = await q(`
      SELECT
        employee, department, branch,
        COUNT(*)::int                                                            AS total_days,
        COUNT(*) FILTER (WHERE status='Present')::int                            AS present,
        COUNT(*) FILTER (WHERE status='Late')::int                               AS late,
        COUNT(*) FILTER (WHERE status='Absent')::int                             AS absent,
        ROUND(AVG(total_hours) FILTER (WHERE status IN ('Present','Late')), 2)::float AS avg_hours
      FROM hr_attendance
      ${where}
      GROUP BY employee, department, branch
      ORDER BY employee
    `, params);
    res.json(rows);
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

// POST /api/hr/attendance — mark single attendance record
router.post("/hr/attendance", async (req, res) => {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    const b = req.body;
    const employeeId = String(b.employeeId ?? "").trim();
    if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ||
        !["Present", "Late", "Absent", "Holiday"].includes(b.status ?? "Present")) {
      res.status(400).json({ error: "Select an employee, date, and valid attendance status." });
      return;
    }
    const { rows: employeeRows } = await q(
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
    const parseTime = (value: unknown) => {
      if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
      const [hour, minute] = value.split(":").map(Number);
      return hour < 24 && minute < 60 ? hour * 60 + minute : null;
    };
    const checkInMinutes = parseTime(b.checkIn);
    const checkOutMinutes = parseTime(b.checkOut);
    const calculatedHours = ["Absent", "Holiday"].includes(b.status) ? 0
      : checkInMinutes !== null && checkOutMinutes !== null
        ? ((checkOutMinutes - checkInMinutes + 1440) % 1440) / 60
        : 0;
    const hours = Number(b.totalHours ?? calculatedHours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) {
      res.status(400).json({ error: "Hours must be between 0 and 24." });
      return;
    }
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`,
      [String(employee.emp_id), String(b.date)],
    );
    const existing = await client.query(
      `SELECT id FROM hr_attendance
       WHERE date=$1
         AND (employee_id = ANY($2::text[])
              OR (COALESCE(employee_id,'')='' AND LOWER(employee)=LOWER($3)))
       LIMIT 1`,
      [b.date, [String(employee.emp_id), String(employee.id)], employee.full_name],
    );
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "Attendance is already recorded for this employee on this date. Edit the existing record instead." });
      return;
    }
    const id = `att-${randomUUID()}`;
    const { rows } = await client.query(
      `INSERT INTO hr_attendance(id,employee_id,employee,department,branch,date,check_in,check_out,total_hours,status,notes)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [id, employee.emp_id, employee.full_name, employee.department, employee.branch,
       b.date, ["Absent", "Holiday"].includes(b.status) ? null : b.checkIn ?? null,
       ["Absent", "Holiday"].includes(b.status) ? null : b.checkOut ?? null,
       hours, b.status ?? "Present", String(b.notes ?? "").slice(0, 1000)]
    );
    await client.query("COMMIT");
    transactionOpen = false;
    const r = rows[0];
    res.status(201).json({ id: r.id, employee: r.employee, date: r.date, status: r.status, checkIn: r.check_in, checkOut: r.check_out, totalHours: Number(r.total_hours) });
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK");
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

// PATCH /api/hr/attendance/:id
router.patch("/hr/attendance/:id", async (req, res) => {
  try {
    const b = req.body;
    const { rows: currentRows } = await q(`SELECT * FROM hr_attendance WHERE id=$1`, [req.params.id]);
    if (!currentRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, currentRows[0].branch);
    const sets: string[] = []; const vals: any[] = []; let i = 1;
    if (b.status    !== undefined) {
      if (!["Present", "Late", "Absent", "Holiday"].includes(b.status)) {
        res.status(400).json({ error: "Invalid attendance status" });
        return;
      }
      sets.push(`status=$${i++}`); vals.push(b.status);
    }
    if (b.checkIn   !== undefined) { sets.push(`check_in=$${i++}`);    vals.push(b.checkIn); }
    if (b.checkOut  !== undefined) { sets.push(`check_out=$${i++}`);   vals.push(b.checkOut); }
    if (b.totalHours!== undefined) {
      const hours = Number(b.totalHours);
      if (!Number.isFinite(hours) || hours < 0 || hours > 24) {
        res.status(400).json({ error: "Hours must be between 0 and 24." });
        return;
      }
      sets.push(`total_hours=$${i++}`); vals.push(hours);
    }
    if (b.notes     !== undefined) { sets.push(`notes=$${i++}`);       vals.push(b.notes); }
    if (!sets.length) {
      res.status(400).json({ error: "Nothing to update" });
      return;
    }
    vals.push(req.params.id);
    const { rows } = await q(`UPDATE hr_attendance SET ${sets.join(",")} WHERE id=$${i} RETURNING *`, vals);
    if (!rows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const r = rows[0];
    res.json({ id: r.id, employee: r.employee, date: r.date, status: r.status, checkIn: r.check_in, checkOut: r.check_out, totalHours: Number(r.total_hours) });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

export default router;
