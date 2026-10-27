import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { isSyntheticHrRecord } from "../lib/hr-demo-records";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

function unpackShiftEmployees(value: any): { branch: string | null; workDate: string | null; employees: any[] } {
  if (Array.isArray(value)) return { branch: null, workDate: null, employees: value };
  if (value && typeof value === "object") {
    return {
      branch: typeof value.__hrBranch === "string" ? value.__hrBranch : null,
      workDate: typeof value.__hrDate === "string" ? value.__hrDate : null,
      employees: Array.isArray(value.employees) ? value.employees : [],
    };
  }
  return { branch: null, workDate: null, employees: [] };
}

function employeeForAssignment(value: any, employees: any[]) {
  const key = String(value?.id ?? "");
  return employees.find(employee => employee.id === key || employee.emp_id === key);
}

function validIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function timeInMinutes(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

function shiftInterval(date: string, startTime: string, endTime: string) {
  const start = timeInMinutes(startTime);
  const rawEnd = timeInMinutes(endTime);
  if (!validIsoDate(date) || start === null || rawEnd === null || start === rawEnd) return null;
  const dayStart = Date.parse(`${date}T00:00:00.000Z`) / 60_000;
  const end = rawEnd <= start ? rawEnd + 1_440 : rawEnd;
  return { start: dayStart + start, end: dayStart + end };
}

function intervalsOverlap(a: { start: number; end: number }, b: { start: number; end: number }) {
  return a.start < b.end && b.start < a.end;
}

async function outletEmployees() {
  const { rows } = await q(`SELECT id,emp_id,full_name,job_title,department,branch,status FROM employees`);
  return rows;
}

// Create table + seed on startup
async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS shifts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      assigned_employees JSONB DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Seed 4 default shifts if table is empty
  const { rows } = await q(`SELECT COUNT(*) FROM shifts`);
  if (seedDemoData && Number(rows[0].count) === 0) {
    const seeds = [
      { id: "s1", name: "Morning Shift", start_time: "06:00", end_time: "14:00",
        employees: [{ id: "8", name: "Grace Reyes", role: "Cashier" }, { id: "12", name: "Ravi Patel", role: "Prep Cook" }] },
      { id: "s2", name: "Afternoon Shift", start_time: "14:00", end_time: "22:00",
        employees: [{ id: "3", name: "Maria Santos", role: "Waitstaff" }, { id: "9", name: "Bishal Gurung", role: "Line Cook" }] },
      { id: "s3", name: "Evening Shift", start_time: "16:00", end_time: "00:00",
        employees: [{ id: "1", name: "Mohammed Al-Dosari", role: "Manager" }, { id: "2", name: "Rajesh Kumar", role: "Head Chef" }, { id: "4", name: "Prakash Thapa", role: "Driver" }] },
      { id: "s4", name: "Night Shift", start_time: "22:00", end_time: "06:00",
        employees: [{ id: "6", name: "Fatima Noor", role: "Manager" }] },
    ];
    for (const s of seeds) {
      await q(
        `INSERT INTO shifts (id, name, start_time, end_time, assigned_employees) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [s.id, s.name, s.start_time, s.end_time, JSON.stringify(s.employees)]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

router.get("/shifts", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, req.query.branch as string | undefined);
    const { rows } = await q(`SELECT * FROM shifts ORDER BY start_time`);
    const employees = await outletEmployees();
    const visible = rows.flatMap(r => {
      const stored = unpackShiftEmployees(r.assigned_employees);
      const assignments = stored.employees.map((entry: any) => employeeForAssignment(entry, employees))
        .filter(Boolean);
      if (scope && stored.branch && !scope.includes(stored.branch)) return [];
      const scopedAssignments = scope
        ? assignments.filter((employee: any) => scope.includes(employee.branch))
        : assignments;
      if (scope && !stored.branch && assignments.length > 0 && scopedAssignments.length === 0) return [];
      const assignmentBranches = [...new Set(scopedAssignments.map((employee: any) => employee.branch))];
      const branch = stored.branch ?? (assignmentBranches.length === 1 ? assignmentBranches[0] : "");
      const allKnownAssignmentsAreScoped = assignments.length > 0 &&
        assignments.every((employee: any) => scope?.includes(employee.branch));
      return [{
        id: r.id,
        name: r.name,
        startTime: r.start_time,
        endTime: r.end_time,
        workDate: stored.workDate,
        branch,
        canEdit: !scope || (stored.branch ? scope.includes(stored.branch) : assignments.length === 0 || allKnownAssignmentsAreScoped),
        assignedEmployees: scopedAssignments.map((employee: any) => ({
          id: employee.id,
          name: employee.full_name,
          role: employee.job_title ?? "",
          branch: employee.branch,
          status: employee.status,
          isDemo: isSyntheticHrRecord(employee),
        })),
      }];
    });
    res.json(visible);
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.post("/shifts", async (req, res) => {
  try {
    const { name, startTime, endTime, workDate } = req.body ?? {};
    const branch = String(req.body?.branch ?? "").trim();
    if (!String(name ?? "").trim() || timeInMinutes(startTime) === null ||
        timeInMinutes(endTime) === null || startTime === endTime || !validIsoDate(workDate)) {
      res.status(400).json({ error: "Enter a shift name, valid start and end times, and a work date." });
      return;
    }
    if (!branch) {
      res.status(400).json({ error: "Choose an outlet for this dated shift." });
      return;
    }
    assertHrBranchAccess(req.staff!, branch);
    const id = `s-${randomUUID()}`;
    const { rows } = await q(
      `INSERT INTO shifts (id, name, start_time, end_time, assigned_employees) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, String(name).trim().slice(0, 120), startTime, endTime, JSON.stringify({ __hrBranch: branch, __hrDate: workDate, employees: [] })]
    );
    const r = rows[0];
    res.status(201).json({ id: r.id, name: r.name, startTime: r.start_time, endTime: r.end_time, workDate, branch, canEdit: true, assignedEmployees: [] });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.put("/shifts/:id", async (req, res) => {
  try {
    const { rows: currentRows } = await q(`SELECT * FROM shifts WHERE id=$1`, [req.params.id]);
    const current = currentRows[0];
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const existing = unpackShiftEmployees(current.assigned_employees);
    const branch = String(req.body?.branch ?? existing.branch ?? "").trim();
    const workDate = req.body?.workDate ?? existing.workDate;
    if (!branch) {
      res.status(400).json({ error: "Choose an outlet for this dated shift." });
      return;
    }
    if (!validIsoDate(workDate)) {
      res.status(400).json({ error: "Choose a valid work date for this shift." });
      return;
    }
    assertHrBranchAccess(req.staff!, branch);
    const employees = await outletEmployees();
    const inputAssignments = Array.isArray(req.body?.assignedEmployees) ? req.body.assignedEmployees : [];
    const requestedIds = [...new Set(inputAssignments.map((employee: any) => String(employee.id ?? "").trim()).filter(Boolean))];
    const assigned = employees.filter((employee: any) =>
      requestedIds.includes(String(employee.id)) || requestedIds.includes(String(employee.emp_id)));
    if (assigned.length !== requestedIds.length) {
      res.status(400).json({ error: "One or more assigned employees no longer exist." });
      return;
    }
    if (assigned.some((employee: any) => employee.status !== "Active")) {
      res.status(400).json({ error: "Only active employees can be assigned to a shift." });
      return;
    }
    if (assigned.some((employee: any) => employee.branch !== branch)) {
      res.status(400).json({ error: "All assigned employees must belong to the selected outlet." });
      return;
    }
    const { name, startTime, endTime } = req.body ?? {};
    if (!String(name ?? "").trim() || timeInMinutes(startTime) === null ||
        timeInMinutes(endTime) === null || startTime === endTime) {
      res.status(400).json({ error: "Enter a shift name and valid start and end times." });
      return;
    }
    const candidateInterval = shiftInterval(workDate, startTime, endTime)!;
    const assignedIds = new Set(assigned.map((employee: any) => String(employee.id)));
    const previouslyAssignedIds = new Set(existing.employees
      .map((entry: any) => employeeForAssignment(entry, employees)?.id)
      .filter(Boolean)
      .map((id: string) => String(id)));
    const lockEmployeeIds = new Set([...assignedIds, ...previouslyAssignedIds]);
    let savedRow: any;
    let assignedEmployees: any[] = [];
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const employeeId of [...lockEmployeeIds].sort()) {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`,
          ["hr-shift-assignment", employeeId],
        );
      }
      let hasConflict = false;
      if (assignedIds.size) {
        const { rows: otherShifts } = await client.query(
          `SELECT id,start_time,end_time,assigned_employees FROM shifts WHERE id<>$1`,
          [req.params.id],
        );
        for (const other of otherShifts) {
          const otherAssignment = unpackShiftEmployees(other.assigned_employees);
          if (!otherAssignment.workDate) continue;
          const otherEmployeeIds = new Set(otherAssignment.employees
            .map((entry: any) => employeeForAssignment(entry, employees)?.id)
            .filter(Boolean)
            .map((id: string) => String(id)));
          if (![...assignedIds].some(id => otherEmployeeIds.has(id))) continue;
          const otherInterval = shiftInterval(otherAssignment.workDate, other.start_time, other.end_time);
          if (otherInterval && intervalsOverlap(candidateInterval, otherInterval)) {
            hasConflict = true;
            break;
          }
        }
      }
      if (hasConflict) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "One or more employees already have an overlapping shift." });
        return;
      }
      assignedEmployees = assigned.map((employee: any) => ({
        id: employee.id, name: employee.full_name, role: employee.job_title ?? "", branch: employee.branch,
        status: employee.status,
        isDemo: isSyntheticHrRecord(employee),
      }));
      const { rows } = await client.query(
        `UPDATE shifts SET name=$1, start_time=$2, end_time=$3, assigned_employees=$4, updated_at=NOW() WHERE id=$5 RETURNING *`,
        [String(name).trim().slice(0, 120), startTime, endTime, JSON.stringify({ __hrBranch: branch, __hrDate: workDate, employees: assignedEmployees }), req.params.id]
      );
      savedRow = rows[0];
      await client.query("COMMIT");
      res.json({ id: savedRow.id, name: savedRow.name, startTime: savedRow.start_time, endTime: savedRow.end_time, workDate, branch, canEdit: true, assignedEmployees });
    } catch (e: any) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.delete("/shifts/:id", async (req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM shifts WHERE id=$1`, [req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const stored = unpackShiftEmployees(rows[0].assigned_employees);
    const scope = hrBranchScope(req.staff!, stored.branch);
    if (scope && !stored.branch) {
      const employees = await outletEmployees();
      const assigned = stored.employees.map((entry: any) => employeeForAssignment(entry, employees)).filter(Boolean);
      if (!assigned.length || assigned.some((employee: any) => !scope.includes(employee.branch))) {
        res.status(403).json({ error: "This shared or legacy shift cannot be deleted from a single-outlet account." });
        return;
      }
    }
    if (scope && stored.branch) assertHrBranchAccess(req.staff!, stored.branch);
    await q(`DELETE FROM shifts WHERE id=$1`, [req.params.id]);
    res.json({ ok: true });
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

export default router;
