import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

function unpackShiftEmployees(value: any): { branch: string | null; employees: any[] } {
  if (Array.isArray(value)) return { branch: null, employees: value };
  if (value && typeof value === "object") {
    return {
      branch: typeof value.__hrBranch === "string" ? value.__hrBranch : null,
      employees: Array.isArray(value.employees) ? value.employees : [],
    };
  }
  return { branch: null, employees: [] };
}

function employeeForAssignment(value: any, employees: any[]) {
  const key = String(value?.id ?? "");
  return employees.find(employee => employee.id === key || employee.emp_id === key);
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
      if (scope && !stored.branch && scopedAssignments.length === 0) return [];
      const assignmentBranches = [...new Set(scopedAssignments.map((employee: any) => employee.branch))];
      const branch = stored.branch ?? (assignmentBranches.length === 1 ? assignmentBranches[0] : "");
      const allKnownAssignmentsAreScoped = assignments.length > 0 &&
        assignments.every((employee: any) => scope?.includes(employee.branch));
      return [{
        id: r.id,
        name: r.name,
        startTime: r.start_time,
        endTime: r.end_time,
        branch,
        canEdit: !scope || (stored.branch ? scope.includes(stored.branch) : allKnownAssignmentsAreScoped),
        assignedEmployees: scopedAssignments.map((employee: any) => ({
          id: employee.id,
          name: employee.full_name,
          role: employee.job_title ?? "",
          branch: employee.branch,
        })),
      }];
    });
    res.json(visible);
  } catch (e: any) { res.status(httpStatus(e)).json({ error: e.message }); }
});

router.post("/shifts", async (req, res) => {
  try {
    const { name, startTime, endTime } = req.body ?? {};
    if (!String(name ?? "").trim() || !/^\d{2}:\d{2}$/.test(String(startTime)) || !/^\d{2}:\d{2}$/.test(String(endTime))) {
      res.status(400).json({ error: "Enter a shift name, start time, and end time." });
      return;
    }
    const scope = hrBranchScope(req.staff!, req.body?.branch);
    let branch: string | null = req.body?.branch ? String(req.body.branch) : null;
    if (scope) {
      branch ||= req.staff!.outlets.length === 1 ? req.staff!.outlets[0] : "";
      if (!branch) {
        res.status(400).json({ error: "Choose the outlet for this shift." });
        return;
      }
      assertHrBranchAccess(req.staff!, branch);
    }
    const id = `s-${randomUUID()}`;
    const { rows } = await q(
      `INSERT INTO shifts (id, name, start_time, end_time, assigned_employees) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, String(name).trim().slice(0, 120), startTime, endTime, JSON.stringify({ __hrBranch: branch, employees: [] })]
    );
    const r = rows[0];
    res.status(201).json({ id: r.id, name: r.name, startTime: r.start_time, endTime: r.end_time, branch, canEdit: true, assignedEmployees: [] });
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
    const scope = hrBranchScope(req.staff!, req.body?.branch ?? existing.branch);
    const employees = await outletEmployees();
    const existingAssignmentRows = existing.employees.map((entry: any) => employeeForAssignment(entry, employees)).filter(Boolean);
    if (scope && !existing.branch && (
      existingAssignmentRows.length === 0 ||
      existingAssignmentRows.some((employee: any) => !scope.includes(employee.branch))
    )) {
      res.status(403).json({ error: "This shared or legacy shift cannot be changed from a single-outlet account." });
      return;
    }
    let branch: string | null = req.body?.branch ? String(req.body.branch) : existing.branch;
    if (scope) {
      branch ||= existingAssignmentRows[0]?.branch ?? (req.staff!.outlets.length === 1 ? req.staff!.outlets[0] : "");
      if (!branch) {
        res.status(400).json({ error: "Choose the outlet for this shift." });
        return;
      }
      assertHrBranchAccess(req.staff!, branch);
    }
    const inputAssignments = Array.isArray(req.body?.assignedEmployees) ? req.body.assignedEmployees : [];
    const requestedIds = [...new Set(inputAssignments.map((employee: any) => String(employee.id ?? "").trim()).filter(Boolean))];
    const assigned = employees.filter((employee: any) =>
      requestedIds.includes(String(employee.id)) || requestedIds.includes(String(employee.emp_id)));
    if (assigned.length !== requestedIds.length) {
      res.status(400).json({ error: "One or more assigned employees no longer exist." });
      return;
    }
    if (scope && assigned.some((employee: any) => !scope.includes(employee.branch))) {
      res.status(403).json({ error: "A shift can only include employees from your assigned outlets." });
      return;
    }
    const selectedOutletScope = branch ? hrBranchScope(req.staff!, branch) : null;
    if (scope && selectedOutletScope && assigned.some((employee: any) => !selectedOutletScope.includes(employee.branch))) {
      res.status(400).json({ error: "All assigned employees must belong to the selected outlet." });
      return;
    }
    const { name, startTime, endTime } = req.body ?? {};
    if (!String(name ?? "").trim() || !/^\d{2}:\d{2}$/.test(String(startTime)) || !/^\d{2}:\d{2}$/.test(String(endTime))) {
      res.status(400).json({ error: "Enter a shift name, start time, and end time." });
      return;
    }
    const assignedEmployees = assigned.map((employee: any) => ({
      id: employee.id, name: employee.full_name, role: employee.job_title ?? "", branch: employee.branch,
    }));
    const { rows } = await q(
      `UPDATE shifts SET name=$1, start_time=$2, end_time=$3, assigned_employees=$4, updated_at=NOW() WHERE id=$5 RETURNING *`,
      [String(name).trim().slice(0, 120), startTime, endTime, JSON.stringify({ __hrBranch: branch, employees: assignedEmployees }), req.params.id]
    );
    const r = rows[0];
    res.json({ id: r.id, name: r.name, startTime: r.start_time, endTime: r.end_time, branch, canEdit: true, assignedEmployees });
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
