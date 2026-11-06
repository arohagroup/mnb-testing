import { Router } from "express";
import { db } from "@workspace/db";
import { employees, type EmployeeHrDetails, type EmployeeSalaryComponent } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { isSyntheticHrRecord } from "../lib/hr-demo-records";

const router = Router();

const isFiniteNonNegative = (value: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;

function parseEmployeeHrDetails(value: unknown): EmployeeHrDetails | null {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const details = value as Record<string, unknown>;
  const textFields = [
    ["arabicName", 200], ["division", 100], ["qprJobTitle", 120], ["startDate", 10],
    ["grade", 80], ["loginUser", 120], ["sponsor", 160], ["workLocation", 160],
  ] as const;
  for (const [field, maxLength] of textFields) {
    const text = details[field];
    if (text != null && (typeof text !== "string" || text.length > maxLength)) return null;
  }
  if (typeof details.startDate === "string" && details.startDate !== "" &&
      !/^\d{4}-\d{2}-\d{2}$/.test(details.startDate)) return null;
  if (details.workingHoursPerDay != null && !isFiniteNonNegative(details.workingHoursPerDay, 24)) return null;
  if (details.probationMonths != null && !isFiniteNonNegative(details.probationMonths, 60)) return null;
  if (details.onCostPercent != null && !isFiniteNonNegative(details.onCostPercent, 1000)) return null;
  if (details.internalCost != null && !isFiniteNonNegative(details.internalCost, 1_000_000_000_000)) return null;
  if (details.emailPayroll != null && typeof details.emailPayroll !== "boolean") return null;

  let salaryComponents: EmployeeSalaryComponent[] | undefined;
  if (details.salaryComponents != null) {
    if (!Array.isArray(details.salaryComponents) || details.salaryComponents.length > 100) return null;
    salaryComponents = [];
    const ids = new Set<string>();
    for (const raw of details.salaryComponents) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const component = raw as Record<string, unknown>;
      if (typeof component.id !== "string" || !component.id.trim() || component.id.length > 80 ||
          ids.has(component.id) ||
          (component.type !== "Allowance" && component.type !== "Deduction") ||
          (component.unit !== "Monthly" && component.unit !== "Hourly" && component.unit !== "Percentage") ||
          typeof component.name !== "string" || !component.name.trim() || component.name.length > 100 ||
          !isFiniteNonNegative(component.openingAmount, 1_000_000_000_000) ||
          !isFiniteNonNegative(component.currentAmount, 1_000_000_000_000)) return null;
      ids.add(component.id);
      salaryComponents.push({
        id: component.id,
        type: component.type,
        unit: component.unit,
        name: component.name.trim(),
        openingAmount: component.openingAmount,
        currentAmount: component.currentAmount,
      });
    }
    const basicSalaryRows = salaryComponents.filter(component =>
      component.id === "basic-salary" || component.name.toLowerCase() === "basic salary",
    );
    if (basicSalaryRows.length > 1 ||
        (basicSalaryRows.length === 1 &&
          (basicSalaryRows[0].type !== "Allowance" || basicSalaryRows[0].unit !== "Monthly"))) return null;
  }

  return {
    arabicName: details.arabicName as string | undefined,
    division: details.division as string | undefined,
    qprJobTitle: details.qprJobTitle as string | undefined,
    startDate: details.startDate as string | undefined,
    workingHoursPerDay: details.workingHoursPerDay as number | null | undefined,
    grade: details.grade as string | undefined,
    probationMonths: details.probationMonths as number | null | undefined,
    loginUser: details.loginUser as string | undefined,
    sponsor: details.sponsor as string | undefined,
    workLocation: details.workLocation as string | undefined,
    emailPayroll: details.emailPayroll as boolean | undefined,
    onCostPercent: details.onCostPercent as number | undefined,
    internalCost: details.internalCost as number | undefined,
    salaryComponents,
  };
}

router.get("/employees", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, typeof req.query.branch === "string" ? req.query.branch : undefined);
    const rows = await db.select().from(employees)
      .where(scope ? inArray(employees.branch, scope) : undefined)
      .orderBy(employees.fullName);
    res.json(rows.map(row => ({ ...row, isDemo: isSyntheticHrRecord(row) })));
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.get("/employees/:id", async (req, res) => {
  try {
    const [row] = await db.select().from(employees).where(eq(employees.id, req.params.id));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, row.branch);
    res.json({ ...row, isDemo: isSyntheticHrRecord(row) });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.post("/employees", async (req, res) => {
  try {
    const { id, ...body } = req.body;
    assertHrBranchAccess(req.staff!, body.branch);
    const hrDetails = parseEmployeeHrDetails(body.hrDetails);
    if (hrDetails == null) {
      res.status(400).json({ error: "Employee HR details or salary components are invalid." });
      return;
    }
    const newId = id || `EMP-${String(Date.now()).slice(-6)}`;
    const empId = body.empId || newId;
    const [row] = await db.insert(employees).values({
      id: newId,
      empId,
      ...body,
      ...(body.hrDetails == null ? {} : { hrDetails }),
    }).returning();
    res.status(201).json({ ...row, isDemo: isSyntheticHrRecord(row) });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.put("/employees/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(employees).where(eq(employees.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    const { id, createdAt, updatedAt, ...body } = req.body;
    if (body.hrDetails !== undefined) {
      const hrDetails = parseEmployeeHrDetails(body.hrDetails);
      if (hrDetails == null) {
        res.status(400).json({ error: "Employee HR details or salary components are invalid." });
        return;
      }
      body.hrDetails = hrDetails;
    }
    if (isSyntheticHrRecord(current) && !isSyntheticHrRecord({ ...current, ...body })) {
      res.status(409).json({ error: "Keep the demo or synthetic label on this employee record." });
      return;
    }
    if (body.branch !== undefined) assertHrBranchAccess(req.staff!, body.branch);
    const [row] = await db.update(employees).set({ ...body, updatedAt: new Date() })
      .where(eq(employees.id, req.params.id)).returning();
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ ...row, isDemo: isSyntheticHrRecord(row) });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.delete("/employees/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(employees).where(eq(employees.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    await db.delete(employees).where(eq(employees.id, req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

export default router;
