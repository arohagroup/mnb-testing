import { randomUUID } from "node:crypto";
import { Router } from "express";
import { pool } from "@workspace/db";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { hasModulePermission, type StaffPrincipal } from "../middlewares/authorization";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { isGroup } from "../lib/accounting-rules";
import { isHrPayrollReviewConfirmed } from "../lib/hr-payroll-rules";
import { isSyntheticHrRecord, requireSyntheticPayrollOptIn } from "../lib/hr-demo-records";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);

function mapPayrollRow(row: any) {
  return {
    ...row,
    employeeId: row.employeeId ?? row.employee_id,
    name: row.name,
    department: row.department,
    branch: row.branch,
    period: row.period,
    basicSalary: Number(row.basicSalary ?? row.basic_salary ?? 0),
    allowances: Number(row.allowances ?? 0),
    overtime: Number(row.overtime ?? 0),
    deductions: Number(row.deductions ?? 0),
    socialInsurance: Number(row.socialInsurance ?? row.social_insurance ?? 0),
    financePostingStatus: row.financePostingStatus ?? row.finance_posting_status ?? null,
    financePostingReason: row.financePostingReason ?? row.finance_posting_reason ?? null,
    isDemo: Boolean(row.isDemo ?? row.is_demo ?? false),
  };
}

async function isDemoPayrollEntry(
  row: any,
  query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> = q,
): Promise<boolean> {
  if (isSyntheticHrRecord(row)) return true;
  const employeeId = String(row.employee_id ?? row.employeeId ?? "").trim();
  if (!employeeId) return false;
  const { rows } = await query(
    `SELECT id,emp_id,full_name,job_title,department,branch
     FROM employees WHERE id=$1 OR emp_id=$1 LIMIT 2`,
    [employeeId],
  );
  return rows.some((employee: any) => isSyntheticHrRecord(employee));
}

function numericAmount(value: unknown, label: string): number {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount < 0 || Math.abs(Math.round(amount * 1000) - amount * 1000) > 1e-7) {
    throw Object.assign(new Error(`${label} must be a non-negative amount with up to three decimal places.`), { statusCode: 400 });
  }
  return amount;
}

function validIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function payrollPeriodKey(value: unknown): string {
  const period = String(value ?? "").trim();
  const isoMonth = /^(\d{4}-\d{2})/.exec(period);
  if (isoMonth) return isoMonth[1];
  const parsed = new Date(`${period} 1`);
  return Number.isNaN(parsed.getTime())
    ? period.toLowerCase()
    : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}`;
}

function todayBahrainIso() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

async function postPayrollApproval(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  row: any,
  actor: { id: string; name: string },
) {
  const { rows } = await client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  let mappings: any = {};
  try { mappings = resolveFinanceMappings(rows[0]?.value, row.branch); } catch { mappings = {}; }
  const amount = Number(row.basic_salary ?? row.basicSalary ?? 0) +
    Number(row.allowances ?? 0) + Number(row.overtime ?? 0);
  const deductions = Number(row.deductions ?? 0);
  const social = Number(row.social_insurance ?? row.socialInsurance ?? 0);
  const lines = deductions === 0 && social === 0 && mappings.payrollExpense && mappings.payrollPayable && Number.isFinite(amount) && amount > 0
    ? [{ accountId: mappings.payrollExpense, debit: amount, credit: 0 }, { accountId: mappings.payrollPayable, debit: 0, credit: amount }]
    : undefined;
  return createFinancePostingEvent(client, {
    sourceType: "payroll", sourceId: String(row.id), eventType: "approved",
    sourcePayload: {
      basic_salary: row.basic_salary ?? row.basicSalary,
      allowances: row.allowances,
      overtime: row.overtime,
      deductions: row.deductions,
      social_insurance: row.social_insurance ?? row.socialInsurance,
      hr_review_confirmed: true,
    },
    lines,
    reason: lines ? undefined : deductions !== 0 || social !== 0
      ? "Payroll deductions or social insurance require explicit liability mappings"
      : "Payroll-expense and payroll-payable mappings are required",
    description: `Payroll ${row.period || row.id}`,
    date: todayBahrainIso(),
    branch: row.branch,
    createdBy: actor.name,
  }, actor);
}

async function getPayrollRow(id: string, lock = false) {
  const result = await q(
    `SELECT p.*, f.status AS finance_posting_status, f.reason AS finance_posting_reason
     FROM payroll_entries p
     LEFT JOIN finance_posting_events f
       ON f.source_type='payroll' AND f.source_id=p.id AND f.event_type='approved'
     WHERE p.id=$1${lock ? " FOR UPDATE OF p" : ""}`,
    [id],
  );
  return result.rows[0] ?? null;
}

function requireFinanceAccess(staff: StaffPrincipal | undefined) {
  if (!hasModulePermission(staff, "finance")) {
    throw Object.assign(new Error("Accounts & Finance permission is required to record a payroll payment."), { statusCode: 403 });
  }
}

async function mappedBankAccounts(branch: string) {
  const [{ rows: settings }, { rows: banks }, { rows: accounts }] = await Promise.all([
    q(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]),
    q(`SELECT id,code,name,bank_name,branch FROM bank_accounts ORDER BY code`),
    q(`SELECT * FROM accounts`),
  ]);
  let mappings: any = {};
  try { mappings = resolveFinanceMappings(settings[0]?.value, branch); } catch { mappings = {}; }

  return banks.flatMap((bank: any) => {
    const accountId = mappings.bankAccounts?.[String(bank.id)];
    const account = accounts.find((candidate: any) => String(candidate.id) === String(accountId));
    if (!account || account.type !== "Assets" || account.status !== "Active" || isGroup(account, accounts)) return [];
    if (account.branch && ![branch, "All Branches"].includes(account.branch)) return [];
    return [{
      id: String(bank.id),
      code: bank.code,
      name: bank.name,
      bankName: bank.bank_name,
    }];
  });
}

router.get("/payroll", async (req, res) => {
  try {
    const branch = typeof req.query.branch === "string" ? req.query.branch : undefined;
    const scope = hrBranchScope(req.staff!, branch);
    const params = scope ? [scope] : [];
    const where = scope ? "WHERE p.branch = ANY($1::text[])" : "";
    const { rows } = await q(
      `SELECT p.*, f.status AS finance_posting_status, f.reason AS finance_posting_reason
       FROM payroll_entries p
       LEFT JOIN finance_posting_events f
         ON f.source_type='payroll' AND f.source_id=p.id AND f.event_type='approved'
       ${where}
       ORDER BY p.name`,
      params,
    );
    const employeeIds = rows.map((row: any) => String(row.employee_id ?? "")).filter(Boolean);
    const { rows: employeeRows } = await q(
      `SELECT id,emp_id,full_name,job_title,department,branch
       FROM employees WHERE id=ANY($1::text[]) OR emp_id=ANY($1::text[])`,
      [employeeIds],
    );
    res.json(rows.map((row: any) => {
      const employee = employeeRows.find((candidate: any) =>
        String(candidate.id) === String(row.employee_id) ||
        String(candidate.emp_id) === String(row.employee_id),
      );
      return mapPayrollRow({
        ...row,
        isDemo: isSyntheticHrRecord(row) || isSyntheticHrRecord(employee),
      });
    }));
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.post("/payroll", async (req, res) => {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    const b = req.body ?? {};
    const employeeId = String(b.employeeId ?? "").trim();
    const period = String(b.period ?? "").trim();
    if (!employeeId || !period || period.length > 30) {
      res.status(400).json({ error: "Select an employee and payroll period." });
      return;
    }
    const { rows: employeeRows } = await client.query(
      `SELECT id,emp_id,full_name,department,branch,basic_salary,status
       FROM employees WHERE id=$1 OR emp_id=$1 LIMIT 2`,
      [employeeId],
    );
    if (employeeRows.length !== 1 || employeeRows[0].status !== "Active") {
      res.status(400).json({ error: "Select one active employee from Employee Management." });
      return;
    }
    const employee = employeeRows[0];
    const isDemo = isSyntheticHrRecord(employee);
    requireSyntheticPayrollOptIn(req.staff, b.includeDemo, isDemo);
    assertHrBranchAccess(req.staff!, employee.branch);
    const values = {
      basic: numericAmount(employee.basic_salary, "Basic salary"),
      allowances: numericAmount(b.allowances, "Allowances"),
      overtime: numericAmount(b.overtime, "Overtime"),
      deductions: numericAmount(b.deductions, "Deductions"),
      social: numericAmount(b.socialInsurance ?? b.social_insurance, "Social insurance"),
    };

    await client.query("BEGIN");
    transactionOpen = true;
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`,
      [String(employee.emp_id), payrollPeriodKey(period)],
    );
    const existing = await client.query(
      `SELECT period FROM payroll_entries
       WHERE employee_id = ANY($1::text[])`,
      [[String(employee.emp_id), String(employee.id)]],
    );
    if (existing.rows.some((row: any) => payrollPeriodKey(row.period) === payrollPeriodKey(period))) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "A payroll entry already exists for this employee and period." });
      return;
    }

    const id = `PR-${randomUUID()}`;
    const { rows } = await client.query(
      `INSERT INTO payroll_entries
         (id,employee_id,name,department,branch,period,basic_salary,allowances,overtime,deductions,social_insurance,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Draft')
       RETURNING *`,
      [id, employee.emp_id, employee.full_name, employee.department, employee.branch, period,
       values.basic, values.allowances, values.overtime, values.deductions, values.social],
    );
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json(mapPayrollRow({ ...rows[0], isDemo }));
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK");
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.put("/payroll/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const currentResult = await client.query(`SELECT * FROM payroll_entries WHERE id=$1 FOR UPDATE`, [req.params.id]);
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Payroll entry not found." });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    if (current.status !== "Draft") {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Only draft payroll entries can be edited." });
      return;
    }
    const b = req.body ?? {};
    const isDemo = await isDemoPayrollEntry(current, (sql, params) => client.query(sql, params));
    requireSyntheticPayrollOptIn(req.staff, b.includeDemo, isDemo);
    const period = String(b.period ?? current.period).trim();
    if (!period) throw Object.assign(new Error("Payroll period is required."), { statusCode: 400 });
    const allowances = numericAmount(b.allowances ?? current.allowances, "Allowances");
    const overtime = numericAmount(b.overtime ?? current.overtime, "Overtime");
    const deductions = numericAmount(b.deductions ?? current.deductions, "Deductions");
    const social = numericAmount(b.socialInsurance ?? b.social_insurance ?? current.social_insurance, "Social insurance");
    const { rows } = await client.query(
      `UPDATE payroll_entries
       SET period=$1,allowances=$2,overtime=$3,deductions=$4,social_insurance=$5,updated_at=NOW()
       WHERE id=$6 RETURNING *`,
      [period, allowances, overtime, deductions, social, req.params.id],
    );
    await client.query("COMMIT");
    res.json(mapPayrollRow({ ...rows[0], isDemo }));
  } catch (e: any) {
    await client.query("ROLLBACK");
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.patch("/payroll/:id/status", async (req, res) => {
  const client = await pool.connect();
  try {
    const status = String(req.body?.status ?? "");
    if (status !== "Approved") {
      res.status(400).json({ error: "Payroll can only be approved here. Use Record Bank Payment to mark an approved entry paid." });
      return;
    }
    if (!isHrPayrollReviewConfirmed(req.body?.hrReviewConfirmed)) {
      res.status(409).json({ error: "Confirm that the employee's shift, leave, attendance, timesheet, and fixed salary checks were reviewed before approving payroll." });
      return;
    }
    await client.query("BEGIN");
    const { rows: currentRows } = await client.query(`SELECT * FROM payroll_entries WHERE id=$1 FOR UPDATE`, [req.params.id]);
    const current = currentRows[0];
    if (!current) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Payroll entry not found." });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    const isDemo = await isDemoPayrollEntry(current, (sql, params) => client.query(sql, params));
    requireSyntheticPayrollOptIn(req.staff, req.body?.includeDemo, isDemo);
    if (current.status !== "Draft") {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Only draft payroll entries can be approved." });
      return;
    }
    const { rows } = await client.query(
      `UPDATE payroll_entries SET status='Approved',updated_at=NOW() WHERE id=$1 RETURNING *`,
      [req.params.id],
    );
    const posting = await postPayrollApproval(client, rows[0], { id: req.staff!.id, name: req.staff!.name });
    if (posting.status !== "Posted") {
      throw Object.assign(
        new Error(posting.reason || "Payroll cannot be approved until its Finance posting is ready."),
        { statusCode: 409 },
      );
    }
    await client.query("COMMIT");
    res.json({ ...mapPayrollRow({ ...rows[0], isDemo }), financePostingStatus: "Posted", financePostingReason: null });
  } catch (e: any) {
    await client.query("ROLLBACK");
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.get("/payroll/:id/payment-options", async (req, res) => {
  try {
    requireFinanceAccess(req.staff);
    const row = await getPayrollRow(req.params.id);
    if (!row) { res.status(404).json({ error: "Payroll entry not found." }); return; }
    assertHrBranchAccess(req.staff!, row.branch);
    const isDemo = await isDemoPayrollEntry(row);
    requireSyntheticPayrollOptIn(req.staff, req.query.includeDemo === "true", isDemo);
    if (row.status !== "Approved") {
      res.status(409).json({ error: "Only approved payroll entries can be paid." });
      return;
    }
    if (Number(row.deductions) !== 0 || Number(row.social_insurance) !== 0) {
      res.status(409).json({ error: "This payroll has deductions or social insurance that still need explicit liability mappings." });
      return;
    }
    if (row.finance_posting_status !== "Posted") {
      res.status(409).json({ error: row.finance_posting_reason || "Post the payroll expense and payroll payable before recording payment." });
      return;
    }
    const banks = await mappedBankAccounts(row.branch);
    res.json({
      banks,
      amount: Number(row.basic_salary) + Number(row.allowances) + Number(row.overtime),
      period: row.period,
      branch: row.branch,
      isDemo,
    });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.post("/payroll/:id/payment", async (req, res) => {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    requireFinanceAccess(req.staff);
    const bankAccountId = String(req.body?.bankAccountId ?? "").trim();
    const paymentDate = req.body?.paymentDate;
    const reference = String(req.body?.reference ?? "").trim().slice(0, 120);
    if (!bankAccountId || !validIsoDate(paymentDate)) {
      res.status(400).json({ error: "Select a bank account and valid payment date." });
      return;
    }

    await client.query("BEGIN");
    transactionOpen = true;
    const { rows: currentRows } = await client.query(
      `SELECT p.*,f.status AS finance_posting_status,f.reason AS finance_posting_reason
       FROM payroll_entries p
       LEFT JOIN finance_posting_events f
         ON f.source_type='payroll' AND f.source_id=p.id AND f.event_type='approved'
       WHERE p.id=$1 FOR UPDATE OF p`,
      [req.params.id],
    );
    const row = currentRows[0];
    if (!row) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Payroll entry not found." });
      return;
    }
    assertHrBranchAccess(req.staff!, row.branch);
    const isDemo = await isDemoPayrollEntry(row, (sql, params) => client.query(sql, params));
    requireSyntheticPayrollOptIn(req.staff, req.body?.includeDemo, isDemo);
    if (row.status !== "Approved") throw Object.assign(new Error("Only approved payroll entries can be paid."), { statusCode: 409 });
    if (row.finance_posting_status !== "Posted") {
      throw Object.assign(new Error(row.finance_posting_reason || "Payroll expense and payable must be posted before payment."), { statusCode: 409 });
    }
    if (Number(row.deductions) !== 0 || Number(row.social_insurance) !== 0) {
      throw Object.assign(new Error("This payroll has deductions or social insurance that still need explicit liability mappings."), { statusCode: 409 });
    }
    const [{ rows: settings }, { rows: banks }, { rows: accounts }] = await Promise.all([
      client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]),
      client.query(`SELECT id,code,name,bank_name,branch FROM bank_accounts WHERE id=$1`, [bankAccountId]),
      client.query(`SELECT * FROM accounts`),
    ]);
    const bank = banks[0];
    if (!bank) throw Object.assign(new Error("The selected bank account is not available."), { statusCode: 404 });
    let mappings: any = {};
    try { mappings = resolveFinanceMappings(settings[0]?.value, row.branch); } catch { mappings = {}; }
    const bankLedgerAccount = mappings.bankAccounts?.[String(bank.id)];
    const payableAccount = mappings.payrollPayable;
    const amount = Number(row.basic_salary) + Number(row.allowances) + Number(row.overtime);
    if (!bankLedgerAccount || !payableAccount || !Number.isFinite(amount) || amount <= 0) {
      throw Object.assign(new Error("Configure this branch's bank-account and payroll-payable mappings before recording payment."), { statusCode: 409 });
    }
    const posting = await createFinancePostingEvent(client, {
      sourceType: "payroll",
      sourceId: String(row.id),
      eventType: "paid",
      sourcePayload: {
        bankAccountId: bank.id,
        paymentReference: reference,
        amount,
        paymentDate,
        branch: row.branch,
      },
      lines: [
        { accountId: payableAccount, debit: amount, credit: 0 },
        { accountId: bankLedgerAccount, debit: 0, credit: amount },
      ],
      description: `Payroll payment ${row.period} — ${row.name}`,
      date: paymentDate,
      branch: row.branch,
      createdBy: req.staff!.name,
    }, { id: req.staff!.id, name: req.staff!.name });
    if (posting.status !== "Posted") {
      throw Object.assign(new Error(posting.reason || "The payroll payment journal could not be posted."), { statusCode: 409 });
    }
    const { rows } = await client.query(
      `UPDATE payroll_entries SET status='Paid',updated_at=NOW() WHERE id=$1 RETURNING *`,
      [req.params.id],
    );
    await client.query("COMMIT");
    transactionOpen = false;
    res.json({
      ...mapPayrollRow({ ...rows[0], isDemo }),
      financePostingStatus: row.finance_posting_status,
      paymentPostingStatus: posting.status,
      paymentReference: reference,
      paymentDate,
      bankAccountId: bank.id,
    });
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK");
    res.status(httpStatus(e)).json({ error: e.message });
  } finally {
    client.release();
  }
});

export default router;
