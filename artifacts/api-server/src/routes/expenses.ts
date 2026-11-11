import { Router } from "express";
import { db, pool } from "@workspace/db";
import { expenses } from "@workspace/db";
import { and, inArray, ne, sql } from "drizzle-orm";
import { expenseBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";
import { ensureApprovalLinkSchema, submitForApprovalInTransaction } from "../lib/approval-links";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { isGroup } from "../lib/accounting-rules";
import { resolveExpensePaymentAccountId, type ExpensePaymentMethod } from "../lib/expense-payment-accounting";
import { createExpensePaymentPosting } from "../lib/expense-payment-posting";

const router = Router();
const EDITABLE_APPROVAL_STATUSES = new Set(["Pending", "Returned", "Rejected"]);
const EXPENSE_CATEGORIES = new Set(["Rent", "Utilities", "Maintenance", "Marketing", "Insurance", "Professional Fees", "Miscellaneous"]);
const EXPENSE_METHODS = new Set(["Bank Transfer", "Cheque", "Cash"]);
const PAYMENT_STATUSES = new Set(["Paid", "Unpaid"]);

function validDate(value: unknown): value is string {
  const date = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function canAccessBranch(staff: any, branch: string) {
  if (!staff) return false;
  if (staff.branch === "All Branches" || (staff.outlets?.length ?? 0) >= RESTAURANT_OUTLETS.length) return true;
  return staff.branch === branch || expenseBranchesForOutlets(staff.outlets ?? []).includes(branch);
}

function validateExpenseInput(body: any, defaultPaymentStatus = false) {
  const date = String(body?.date ?? "").trim();
  const branch = String(body?.branch ?? "").trim();
  const category = String(body?.category ?? "").trim();
  const description = String(body?.description ?? "").trim();
  const supplier = String(body?.supplier ?? "").trim();
  const method = String(body?.method ?? "").trim();
  const paymentStatus = String(body?.paymentStatus ?? (defaultPaymentStatus ? "Unpaid" : "")).trim();
  const paymentDate = String(body?.paymentDate ?? "").trim();
  const paymentReference = String(body?.paymentReference ?? "").trim();
  const paymentBankAccountId = String(body?.paymentBankAccountId ?? "").trim();
  const amount = Number(body?.amount);

  if (!validDate(date)) {
    return { error: "Enter a valid expense date." };
  }
  if (!branch || !EXPENSE_CATEGORIES.has(category) || !description || !supplier) {
    return { error: "Branch, category, description, and supplier are required." };
  }
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 1e-7) {
    return { error: "Enter a positive amount with no more than three decimal places." };
  }
  if (!EXPENSE_METHODS.has(method)) return { error: "Choose a valid payment method." };
  if (!PAYMENT_STATUSES.has(paymentStatus)) return { error: "Choose Paid or Unpaid as the payment status." };
  if (paymentStatus === "Paid" && !validDate(paymentDate || date)) {
    return { error: "Enter a valid payment date for a paid expense." };
  }
  if (paymentStatus === "Paid" && method === "Cheque" && !paymentReference) {
    return { error: "Enter the cheque number in Payment Reference." };
  }

  return {
    value: {
      date,
      branch,
      category,
      description,
      supplier,
      amount,
      method,
      reference: String(body?.reference ?? "").trim() || null,
      paymentStatus,
      paymentDate: paymentStatus === "Paid" ? paymentDate || date : null,
      paymentReference: paymentStatus === "Paid" ? paymentReference || null : null,
      paymentBankAccountId: paymentStatus === "Paid" && method !== "Cash" ? paymentBankAccountId || null : null,
    },
  };
}

function mapExpenseRow(row: any) {
  return {
    id: row.id,
    no: row.no,
    date: row.date,
    branch: row.branch,
    category: row.category,
    description: row.description,
    amount: Number(row.amount),
    method: row.method,
    supplier: row.supplier,
    reference: row.reference ?? null,
    paymentStatus: row.payment_status !== undefined ? row.payment_status : row.paymentStatus ?? "Unpaid",
    paymentAccountId: row.payment_account_id ?? row.paymentAccountId ?? null,
    paymentBankAccountId: row.payment_bank_account_id ?? row.paymentBankAccountId ?? null,
    paymentDate: row.payment_date ?? row.paymentDate ?? null,
    paymentReference: row.payment_reference ?? row.paymentReference ?? null,
    paidAt: row.paid_at ?? row.paidAt ?? null,
    paidById: row.paid_by_id ?? row.paidById ?? null,
    paidBy: row.paid_by ?? row.paidBy ?? null,
    approvalStatus: row.approval_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function resolvePaymentAccount(
  client: any,
  branch: string,
  method: ExpensePaymentMethod,
  bankAccountId?: string | null,
): Promise<{ accountId?: string; bankAccountId?: string; error?: string }> {
  const settings = await client.query(`SELECT value FROM company_settings WHERE key='finance_account_mappings'`);
  let mappings: Record<string, any>;
  try {
    const stored = settings.rows[0]?.value;
    mappings = resolveFinanceMappings(typeof stored === "string" ? JSON.parse(stored) : stored ?? {}, branch);
  } catch {
    return { error: "Finance account mappings could not be read for this branch." };
  }

  if (method !== "Cash") {
    if (!bankAccountId) return { error: `Select the bank account used for this ${method.toLowerCase()} payment.` };
    const bank = await client.query(
      `SELECT id FROM bank_accounts WHERE id=$1 AND branch=$2 AND COALESCE(status,'Active')='Active' FOR SHARE`,
      [bankAccountId, branch],
    );
    if (!bank.rows[0]) return { error: "Choose an active bank account assigned to this expense branch." };
  }

  const accountId = resolveExpensePaymentAccountId(method, mappings, bankAccountId);
  if (!accountId) {
    return {
      error: method === "Cash"
        ? `No Cash on hand account is mapped for ${branch}.`
        : `The selected bank account has no ledger mapping for ${branch}.`,
    };
  }
  const accountResult = await client.query(`SELECT * FROM accounts WHERE id=$1 FOR SHARE`, [accountId]);
  const account = accountResult.rows[0];
  const accounts = account
    ? (await client.query(`SELECT * FROM accounts`)).rows
    : [];
  if (!account || account.status !== "Active" || account.type !== "Assets" ||
      isGroup(account, accounts) || ![branch, "All Branches"].includes(String(account.branch))) {
    return { error: "The selected payment destination must map to an active, branch-compatible Assets posting account." };
  }
  return { accountId, bankAccountId: method === "Cash" ? undefined : bankAccountId ?? undefined };
}

function requestedOutlets(raw: unknown): string[] {
  const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  return [...new Set(
    values
      .flatMap((value) => String(value).split(","))
      .map((value) => value.trim())
      .filter(Boolean),
  )];
}

router.get("/expenses/summary", async (req, res): Promise<void> => {
  try {
    const staff = req.staff;
    const requested = requestedOutlets(req.query.locations);
    const isGlobalStaff = Boolean(
      staff && (staff.branch === "All Branches" || staff.outlets.length === RESTAURANT_OUTLETS.length),
    );
    const requestedAllLocations = requested.length === 0 || requested.includes("all");
    const scopedOutlets = requestedAllLocations
      ? (isGlobalStaff ? [] : staff?.outlets ?? [])
      : requested;

    if (!isGlobalStaff && scopedOutlets.length === 0) {
      res.json({ total: 0, recordCount: 0, outlets: [] });
      return;
    }

    if (!isGlobalStaff && scopedOutlets.some((outlet) => !staff?.outlets.includes(outlet))) {
      res.status(403).json({
        error: "You can only access finance data for your assigned outlets.",
        code: "BRANCH_SCOPE_DENIED",
      });
      return;
    }

    const expenseBranches = expenseBranchesForOutlets(scopedOutlets);
    const [summary] = await db
      .select({
        total: sql<string>`COALESCE(SUM(${expenses.amount}), 0)`,
        recordCount: sql<number>`COUNT(*)`,
      })
      .from(expenses)
      .where(and(
        ne(expenses.approvalStatus, "Cancelled"),
        ...(expenseBranches.length > 0 ? [inArray(expenses.branch, expenseBranches)] : []),
      ));

    res.json({
      total: Number(summary?.total ?? 0),
      recordCount: Number(summary?.recordCount ?? 0),
      outlets: scopedOutlets,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/expenses", async (req, res) => {
  try {
    const rows = await db.select().from(expenses).orderBy(expenses.date);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/expenses", async (req, res) => {
  let client: any;
  try {
    const staff = req.staff;
    if (!staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const parsed = validateExpenseInput(req.body, true);
    if (parsed.error || !parsed.value) { res.status(400).json({ error: parsed.error }); return; }
    const value = parsed.value;
    if (!canAccessBranch(staff, value.branch)) {
      res.status(403).json({ error: "You can only submit expenses for your assigned branches." });
      return;
    }
    await ensureApprovalLinkSchema();
    client = await pool.connect();
    await client.query("BEGIN");
    const count = await client.query(`SELECT COUNT(*)::int AS count FROM expenses`);
    const newNo = String(req.body?.no ?? "") ||
      `EXP-${new Date().getFullYear()}-${String(Number(count.rows[0]?.count ?? 0) + 1).padStart(3, "0")}`;
    const newId = String(req.body?.id ?? newNo);
    const destination = value.paymentStatus === "Paid"
      ? await resolvePaymentAccount(client, value.branch, value.method as ExpensePaymentMethod, value.paymentBankAccountId)
      : {};
    if (destination.error) throw Object.assign(new Error(destination.error), { statusCode: 400 });
    const inserted = await client.query(
      `INSERT INTO expenses
         (id,no,date,branch,category,description,amount,method,supplier,reference,
          payment_status,payment_account_id,payment_bank_account_id,payment_date,payment_reference,
          paid_at,paid_by_id,paid_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
          CASE WHEN $11='Paid' THEN NOW() ELSE NULL END,
          CASE WHEN $11='Paid' THEN $16 ELSE NULL END,
          CASE WHEN $11='Paid' THEN $17 ELSE NULL END)
       RETURNING *`,
      [
        newId, newNo, value.date, value.branch, value.category, value.description, value.amount,
        value.method, value.supplier, value.reference, value.paymentStatus,
        destination.accountId ?? null, destination.bankAccountId ?? null,
        value.paymentDate, value.paymentReference, staff.id, staff.name,
      ],
    );
    const row = inserted.rows[0];
    await submitForApprovalInTransaction(client, {
      type: "Expense",
      sourceType: "expense",
      sourceId: row.id,
      sourceNo: row.no,
      sourcePath: "/finance/expenses",
      submittedById: staff.id,
      submittedBy: staff.name,
      date: row.date,
      amount: Number(row.amount),
      description: `${row.description} — ${row.supplier}`,
    });
    await client.query("COMMIT");
    res.status(201).json(mapExpenseRow(row));
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client?.release();
  }
});

router.put("/expenses/:id", async (req, res): Promise<void> => {
  let client: any;
  try {
    const staff = req.staff;
    if (!staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = validateExpenseInput(req.body, true);
    if (parsed.error || !parsed.value) { res.status(400).json({ error: parsed.error }); return; }
    if (!canAccessBranch(staff, parsed.value.branch)) {
      res.status(403).json({ error: "You can only update expenses for your assigned branches." });
      return;
    }

    client = await pool.connect();
    await client.query("BEGIN");
    const approvalResult = await client.query(
      `SELECT * FROM approvals WHERE source_type='expense' AND source_id=$1 FOR UPDATE`,
      [id],
    );
    const expenseResult = await client.query(`SELECT * FROM expenses WHERE id=$1 FOR UPDATE`, [id]);
    const expense = expenseResult.rows[0];
    const approval = approvalResult.rows[0];
    if (!expense) throw Object.assign(new Error("Expense not found."), { statusCode: 404 });
    if (!canAccessBranch(staff, expense.branch)) {
      throw Object.assign(new Error("You can only update expenses for your assigned branches."), { statusCode: 403 });
    }
    if (!approval || !EDITABLE_APPROVAL_STATUSES.has(String(expense.approval_status)) ||
        approval.status !== expense.approval_status) {
      throw Object.assign(new Error("Only pending, returned, or rejected expenses can be edited. Approved expenses are locked."), { statusCode: 409 });
    }

    const postingResult = await client.query(
      `SELECT id FROM finance_posting_events WHERE source_type='expense' AND source_id=$1 LIMIT 1`,
      [id],
    );
    if (postingResult.rows.length > 0) {
      throw Object.assign(new Error("This expense has a finance posting record and cannot be edited."), { statusCode: 409 });
    }

    const value = parsed.value;
    const destination = value.paymentStatus === "Paid"
      ? await resolvePaymentAccount(client, value.branch, value.method as ExpensePaymentMethod, value.paymentBankAccountId)
      : {};
    if (destination.error) throw Object.assign(new Error(destination.error), { statusCode: 400 });
    const updatedResult = await client.query(
      `UPDATE expenses
       SET date=$1, branch=$2, category=$3, description=$4, amount=$5, method=$6,
           supplier=$7, reference=$8, payment_status=$9, payment_account_id=$10,
           payment_bank_account_id=$11, payment_date=$12, payment_reference=$13,
           paid_at=CASE WHEN $9='Paid' THEN COALESCE(paid_at,NOW()) ELSE NULL END,
           paid_by_id=CASE WHEN $9='Paid' THEN $14 ELSE NULL END,
           paid_by=CASE WHEN $9='Paid' THEN $15 ELSE NULL END,
           updated_at=NOW()
       WHERE id=$16 RETURNING *`,
      [
        value.date, value.branch, value.category, value.description, value.amount, value.method,
        value.supplier, value.reference, value.paymentStatus, destination.accountId ?? null,
        destination.bankAccountId ?? null, value.paymentDate, value.paymentReference,
        staff.id, staff.name, id,
      ],
    );
    await client.query(
      `UPDATE approvals
       SET date=$1, amount=$2, description=$3, updated_at=NOW()
       WHERE id=$4`,
      [value.date, value.amount, `${value.description} — ${value.supplier}`, approval.id],
    );
    await client.query("COMMIT");
    res.json(mapExpenseRow(updatedResult.rows[0]));
  } catch (e: any) {
    if (client) await client.query("ROLLBACK");
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client?.release();
  }
});

router.post("/expenses/:id/payment", async (req, res): Promise<void> => {
  let client: any;
  try {
    const staff = req.staff;
    if (!staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const method = String(req.body?.method ?? "").trim();
    const paymentDate = String(req.body?.paymentDate ?? "").trim();
    const paymentReference = String(req.body?.paymentReference ?? "").trim();
    const paymentBankAccountId = String(req.body?.paymentBankAccountId ?? "").trim();
    if (!EXPENSE_METHODS.has(method)) throw Object.assign(new Error("Choose a valid payment method."), { statusCode: 400 });
    if (!validDate(paymentDate)) throw Object.assign(new Error("Enter a valid payment date."), { statusCode: 400 });
    if (method === "Cheque" && !paymentReference) {
      throw Object.assign(new Error("Enter the cheque number in Payment Reference."), { statusCode: 400 });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    const result = await client.query(`SELECT * FROM expenses WHERE id=$1 FOR UPDATE`, [id]);
    const expense = result.rows[0];
    if (!expense) throw Object.assign(new Error("Expense not found."), { statusCode: 404 });
    if (!canAccessBranch(staff, expense.branch)) {
      throw Object.assign(new Error("You can only record payments for your assigned branches."), { statusCode: 403 });
    }
    if (expense.approval_status !== "Approved") {
      throw Object.assign(new Error("Only approved expenses can be paid."), { statusCode: 409 });
    }
    if (expense.payment_status !== "Unpaid") {
      throw Object.assign(new Error(
        expense.payment_status === "Paid"
          ? "This expense is already marked Paid. Record a reviewed correction instead of paying it twice."
          : "This older expense has no recorded payment status. Verify its existing journals and payment history before changing it.",
      ), { statusCode: 409 });
    }
    const existingPayment = await client.query(
      `SELECT status FROM finance_posting_events
       WHERE source_type='expense' AND source_id=$1 AND event_type='payment' FOR UPDATE`,
      [id],
    );
    if (existingPayment.rows[0]?.status === "Posted") {
      throw Object.assign(new Error("A payment journal already exists for this expense."), { statusCode: 409 });
    }
    const destination = await resolvePaymentAccount(
      client, String(expense.branch), method as ExpensePaymentMethod, paymentBankAccountId || null,
    );
    if (destination.error) throw Object.assign(new Error(destination.error), { statusCode: 400 });
    const updatedResult = await client.query(
      `UPDATE expenses
       SET method=$1,payment_status='Paid',payment_account_id=$2,payment_bank_account_id=$3,
           payment_date=$4,payment_reference=$5,paid_at=NOW(),paid_by_id=$6,paid_by=$7,updated_at=NOW()
       WHERE id=$8 RETURNING *`,
      [
        method, destination.accountId, destination.bankAccountId ?? null,
        paymentDate, paymentReference || null, staff.id, staff.name, id,
      ],
    );
    const paidExpense = updatedResult.rows[0];
    const event = await createExpensePaymentPosting(client, paidExpense, { id: staff.id, name: staff.name });
    await client.query("COMMIT");
    res.json({
      ...mapExpenseRow(paidExpense),
      paymentPostingStatus: event?.status ?? "NeedsReview",
      paymentPostingReason: event?.reason ?? null,
    });
  } catch (error: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(error.statusCode ?? 500).json({ error: error.message });
  } finally {
    client?.release();
  }
});

router.delete("/expenses/:id", async (req, res): Promise<void> => {
  let client: any;
  try {
    const staff = req.staff;
    if (!staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    client = await pool.connect();
    await client.query("BEGIN");
    const approvalResult = await client.query(
      `SELECT * FROM approvals WHERE source_type='expense' AND source_id=$1 FOR UPDATE`,
      [id],
    );
    const expenseResult = await client.query(`SELECT * FROM expenses WHERE id=$1 FOR UPDATE`, [id]);
    const expense = expenseResult.rows[0];
    const approval = approvalResult.rows[0];
    if (!expense) throw Object.assign(new Error("Expense not found."), { statusCode: 404 });
    if (!canAccessBranch(staff, expense.branch)) {
      throw Object.assign(new Error("You can only remove expenses for your assigned branches."), { statusCode: 403 });
    }
    if (!approval || !EDITABLE_APPROVAL_STATUSES.has(String(expense.approval_status)) ||
        approval.status !== expense.approval_status) {
      throw Object.assign(new Error("Only pending, returned, or rejected expenses can be removed. Approved expenses are locked."), { statusCode: 409 });
    }
    const postingResult = await client.query(
      `SELECT id FROM finance_posting_events WHERE source_type='expense' AND source_id=$1 LIMIT 1`,
      [id],
    );
    if (postingResult.rows.length > 0) {
      throw Object.assign(new Error("This expense has a finance posting record and cannot be removed."), { statusCode: 409 });
    }

    const cancellationNote = `Cancelled from Expenses by ${staff.name}`;
    await client.query(
      `UPDATE expenses SET approval_status='Cancelled', updated_at=NOW() WHERE id=$1`,
      [id],
    );
    await client.query(
      `UPDATE approvals
       SET status='Cancelled',
           comment=CONCAT_WS(E'\\n', NULLIF(comment, ''), $1),
           decided_by_id=$2, decided_by=$3, decided_at=NOW(), updated_at=NOW()
       WHERE id=$4`,
      [cancellationNote, staff.id, staff.name, approval.id],
    );
    await client.query("COMMIT");
    res.json({ ok: true, approvalStatus: "Cancelled" });
  } catch (e: any) {
    if (client) await client.query("ROLLBACK");
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client?.release();
  }
});

export default router;
