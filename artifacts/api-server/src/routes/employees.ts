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
    ["dateOfBirth", 10], ["gender", 40], ["maritalStatus", 40], ["payType", 60],
    ["bankName", 120], ["bankAccount", 80], ["accountName", 120], ["iban", 80],
    ["probationConfirmedDate", 10], ["passportReference", 120],
  ] as const;
  for (const [field, maxLength] of textFields) {
    const text = details[field];
    if (text != null && (typeof text !== "string" || text.length > maxLength)) return null;
  }
  for (const field of ["startDate", "dateOfBirth", "probationConfirmedDate"] as const) {
    const date = details[field];
    if (typeof date === "string" && date !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  }
  if (details.workingHoursPerDay != null && !isFiniteNonNegative(details.workingHoursPerDay, 24)) return null;
  if (details.probationMonths != null && !isFiniteNonNegative(details.probationMonths, 60)) return null;
  if (details.onCostPercent != null && !isFiniteNonNegative(details.onCostPercent, 1000)) return null;
  if (details.internalCost != null && !isFiniteNonNegative(details.internalCost, 1_000_000_000_000)) return null;
  for (const field of ["emailPayroll", "registeredInLmra", "temporary", "leftEmployee", "probationConfirmed"] as const) {
    if (details[field] != null && typeof details[field] !== "boolean") return null;
  }

  let salaryComponents: EmployeeSalaryComponent[] | undefined;
  let documents: EmployeeHrDetails["documents"];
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
  if (details.documents != null) {
    if (!Array.isArray(details.documents) || details.documents.length > 50) return null;
    documents = [];
    const documentIds = new Set<string>();
    for (const raw of details.documents) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const document = raw as Record<string, unknown>;
      if (typeof document.id !== "string" || !document.id.trim() || document.id.length > 80 ||
          documentIds.has(document.id) ||
          typeof document.documentType !== "string" || !document.documentType.trim() || document.documentType.length > 100) return null;
      documentIds.add(document.id);
      const textKeys = ["cutoffNumber", "currentNumber", "heldBy"] as const;
      for (const field of textKeys) {
        if (document[field] != null && (typeof document[field] !== "string" || String(document[field]).length > 120)) return null;
      }
      const dateKeys = ["cutoffIssueDate", "cutoffExpiryDate", "currentIssueDate", "currentExpiryDate"] as const;
      for (const field of dateKeys) {
        const date = document[field];
        if (date != null && (typeof date !== "string" || (date !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(date)))) return null;
      }
      documents.push({
        id: document.id,
        documentType: document.documentType.trim(),
        cutoffNumber: String(document.cutoffNumber ?? ""),
        cutoffIssueDate: String(document.cutoffIssueDate ?? ""),
        cutoffExpiryDate: String(document.cutoffExpiryDate ?? ""),
        currentNumber: String(document.currentNumber ?? ""),
        currentIssueDate: String(document.currentIssueDate ?? ""),
        currentExpiryDate: String(document.currentExpiryDate ?? ""),
        heldBy: String(document.heldBy ?? ""),
      });
    }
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
    dateOfBirth: details.dateOfBirth as string | undefined,
    gender: details.gender as string | undefined,
    maritalStatus: details.maritalStatus as string | undefined,
    payType: details.payType as string | undefined,
    bankName: details.bankName as string | undefined,
    bankAccount: details.bankAccount as string | undefined,
    accountName: details.accountName as string | undefined,
    iban: details.iban as string | undefined,
    registeredInLmra: details.registeredInLmra as boolean | undefined,
    temporary: details.temporary as boolean | undefined,
    leftEmployee: details.leftEmployee as boolean | undefined,
    probationConfirmed: details.probationConfirmed as boolean | undefined,
    probationConfirmedDate: details.probationConfirmedDate as string | undefined,
    passportReference: details.passportReference as string | undefined,
    documents,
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
