import { Router } from "express";
import { randomUUID } from "node:crypto";
import { db, pool } from "@workspace/db";
import { employees } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { isSyntheticHrRecord } from "../lib/hr-demo-records";
import { submitForApprovalInTransaction, ensureApprovalLinkSchema } from "../lib/approval-links";
import {
  validateEmployeeRecord,
  type EmployeeHrDetails,
  type EmployeeRecordInput,
  type EmployeeSalaryComponent,
} from "../lib/employee-validation";

const router = Router();

async function assertUniqueEmployeeIdentity(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  record: EmployeeRecordInput,
  empId: string,
  excludedEmployeeId = "",
  excludedRequestId = "",
) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`employee-cpr:${record.cprNumber.toLowerCase()}`]);
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`employee-id:${empId.toLowerCase()}`]);
  const currentConflict = await client.query(
    `SELECT id FROM employees
     WHERE id<>$3 AND (lower(cpr_number)=lower($1) OR lower(emp_id)=lower($2))
     LIMIT 1`,
    [record.cprNumber, empId, excludedEmployeeId],
  );
  const pendingConflict = await client.query(
    `SELECT id FROM employee_change_requests
     WHERE status IN ('Pending','Returned') AND employee_id<>$1 AND id<>$2
       AND (lower(proposed_data->>'cprNumber')=lower($3)
         OR lower(proposed_data->>'empId')=lower($4))
     LIMIT 1`,
    [excludedEmployeeId, excludedRequestId, record.cprNumber, empId],
  );
  if (currentConflict.rows.length || pendingConflict.rows.length) {
    throw Object.assign(new Error("This CPR or staff number is already used by another employee or pending request."), { statusCode: 409 });
  }
}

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
        openingAmount: Number(component.openingAmount),
        currentAmount: Number(component.currentAmount),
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
    const { rows: requestRows } = await pool.query(
      `SELECT DISTINCT ON (employee_id) id,employee_id,status,submitted_by_id
       FROM employee_change_requests
       ORDER BY employee_id,created_at DESC`,
    );
    const requestByEmployee = new Map(requestRows.map((row: any) => [row.employee_id, row]));
    res.json(rows.map(row => {
      const request = requestByEmployee.get(row.id) as any;
      return {
        ...row,
        isDemo: isSyntheticHrRecord(row),
        approvalStatus: request?.status === "Approved" ? null : request?.status ?? null,
        approvalRequestId: request?.id ?? null,
        approvalSubmitterId: request?.submitted_by_id ?? null,
      };
    }));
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
    const { rows: requests } = await pool.query(
      `SELECT id,status,submitted_by_id FROM employee_change_requests WHERE employee_id=$1 ORDER BY created_at DESC LIMIT 1`,
      [row.id],
    );
    res.json({
      ...row,
      isDemo: isSyntheticHrRecord(row),
      approvalStatus: requests[0]?.status === "Approved" ? null : requests[0]?.status ?? null,
      approvalRequestId: requests[0]?.id ?? null,
      approvalSubmitterId: requests[0]?.submitted_by_id ?? null,
    });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.post("/employees", async (req, res) => {
  const client = await pool.connect();
  try {
    if (!req.staff?.id) {
      res.status(401).json({ error: "Sign in before adding an employee." });
      return;
    }
    const parsed = validateEmployeeRecord(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const hrDetails = parseEmployeeHrDetails(parsed.value.hrDetails);
    if (hrDetails == null) {
      res.status(400).json({ error: "Employee HR details are invalid." });
      return;
    }
    const record = { ...parsed.value, hrDetails };
    assertHrBranchAccess(req.staff, record.branch);
    await ensureApprovalLinkSchema();
    await client.query("BEGIN");
    const empId = record.empId || `EMP-${randomUUID().slice(0, 8).toUpperCase()}`;
    await assertUniqueEmployeeIdentity(client, record, empId);
    const employeeId = `employee-${randomUUID()}`;
    const requestId = `employee-change-${randomUUID()}`;
    const proposedData = { ...record, empId };
    const [row] = (await client.query(
      `INSERT INTO employees (
         id,emp_id,full_name,cpr_number,passport_number,visa_number,nationality,department,branch,
         manager,job_title,date_of_joining,status,basic_salary,employment_type,phone,email,hr_details
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'Inactive',$13,$14,$15,$16,$17::jsonb)
       RETURNING *`,
      [
        employeeId, empId, record.fullName, record.cprNumber, record.passportNumber, record.visaNumber,
        record.nationality, record.department, record.branch, record.manager, record.jobTitle,
        record.dateOfJoining, record.basicSalary, record.employmentType, record.phone, record.email,
        JSON.stringify(record.hrDetails),
      ],
    )).rows;
    await client.query(
      `INSERT INTO employee_change_requests
         (id,employee_id,action,branch,proposed_data,status,submitted_by_id,submitted_by)
       VALUES ($1,$2,'Create',$3,$4::jsonb,'Pending',$5,$6)`,
      [requestId, employeeId, record.branch, JSON.stringify(proposedData), req.staff.id, req.staff.name],
    );
    await submitForApprovalInTransaction(client, {
      type: "Employee Change",
      sourceType: "employee_change",
      sourceId: requestId,
      sourceNo: empId,
      sourcePath: `/hr/employees?review=${encodeURIComponent(requestId)}`,
      submittedById: req.staff.id,
      submittedBy: req.staff.name,
      date: record.dateOfJoining,
      amount: null,
      description: `New employee ${record.fullName} · ${record.branch}`,
    });
    await client.query("COMMIT");
    res.status(201).json({
      ...row,
      isDemo: isSyntheticHrRecord(row),
      approvalStatus: "Pending",
      approvalRequestId: requestId,
    });
  } catch (e: any) {
    await client.query("ROLLBACK");
    if (e?.code === "23505") {
      res.status(409).json({ error: "This CPR or staff number is already in use." });
      return;
    }
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.put("/employees/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    if (!req.staff?.id) {
      res.status(401).json({ error: "Sign in before updating an employee." });
      return;
    }
    await ensureApprovalLinkSchema();
    await client.query("BEGIN");
    const { rows: currentRows } = await client.query("SELECT * FROM employees WHERE id=$1 FOR UPDATE", [req.params.id]);
    const current = currentRows[0];
    if (!current) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    const parsed = validateEmployeeRecord(req.body);
    if (!parsed.ok) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: parsed.error });
      return;
    }
    const hrDetails = parseEmployeeHrDetails(parsed.value.hrDetails);
    if (hrDetails == null) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Employee HR details are invalid." });
      return;
    }
    const record: EmployeeRecordInput = { ...parsed.value, empId: current.emp_id, hrDetails };
    assertHrBranchAccess(req.staff, record.branch);
    if (isSyntheticHrRecord(current) && !isSyntheticHrRecord({ ...current, fullName: record.fullName, full_name: record.fullName })) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Keep the demo or synthetic label on this employee record." });
      return;
    }
    const activeRequestResult = await client.query(
      `SELECT * FROM employee_change_requests
       WHERE employee_id=$1 AND status IN ('Pending','Returned')
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [current.id],
    );
    const existingRequest = activeRequestResult.rows[0];
    if (existingRequest?.status === "Pending") {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "This employee already has a change awaiting approval." });
      return;
    }
    if (existingRequest?.status === "Returned" && existingRequest.submitted_by_id !== req.staff.id) {
      await client.query("ROLLBACK");
      res.status(403).json({ error: "Only the original submitter can edit and resubmit this returned change." });
      return;
    }

    const requestId = existingRequest?.id ?? `employee-change-${randomUUID()}`;
    const proposedData = { ...record, empId: current.emp_id };
    await assertUniqueEmployeeIdentity(client, record, current.emp_id, current.id, requestId);
    if (existingRequest?.status === "Returned") {
      await client.query(
        `UPDATE employee_change_requests
         SET proposed_data=$1::jsonb, branch=$2, comment='', updated_at=NOW()
         WHERE id=$3`,
        [JSON.stringify(proposedData), current.branch, requestId],
      );
    } else {
      await client.query(
        `INSERT INTO employee_change_requests
           (id,employee_id,action,branch,proposed_data,status,submitted_by_id,submitted_by)
         VALUES ($1,$2,'Edit',$3,$4::jsonb,'Pending',$5,$6)`,
        [requestId, current.id, current.branch, JSON.stringify(proposedData), req.staff.id, req.staff.name],
      );
    }
    await submitForApprovalInTransaction(client, {
      type: "Employee Change",
      sourceType: "employee_change",
      sourceId: requestId,
      sourceNo: current.emp_id,
      sourcePath: `/hr/employees?review=${encodeURIComponent(requestId)}`,
      submittedById: req.staff.id,
      submittedBy: req.staff.name,
      date: record.dateOfJoining,
      amount: null,
      description: `Changes for ${record.fullName} · ${current.branch}`,
    });
    const { rows: currentRow } = await client.query("SELECT * FROM employees WHERE id=$1", [current.id]);
    await client.query("COMMIT");
    if (!currentRow[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({
      ...currentRow[0],
      isDemo: isSyntheticHrRecord(currentRow[0]),
      approvalStatus: "Pending",
      approvalRequestId: requestId,
    });
  } catch (e: any) {
    await client.query("ROLLBACK");
    if (e?.code === "23505") {
      res.status(409).json({ error: "This CPR or staff number is already in use." });
      return;
    }
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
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
    res.status(409).json({ error: "Employee records are retained for audit. Submit an Inactive status change for approval instead." });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

export default router;
