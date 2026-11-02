import { Router } from "express";
import { db, pool } from "@workspace/db";
import { expenses } from "@workspace/db";
import { and, inArray, ne, sql } from "drizzle-orm";
import { expenseBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";
import { submitForApproval } from "../lib/approval-links";

const router = Router();
const EDITABLE_APPROVAL_STATUSES = new Set(["Pending", "Returned", "Rejected"]);
const EXPENSE_CATEGORIES = new Set(["Rent", "Utilities", "Maintenance", "Marketing", "Insurance", "Professional Fees", "Miscellaneous"]);
const EXPENSE_METHODS = new Set(["Bank Transfer", "Cheque", "Cash"]);

function canAccessBranch(staff: any, branch: string) {
  if (!staff) return false;
  if (staff.branch === "All Branches" || (staff.outlets?.length ?? 0) >= RESTAURANT_OUTLETS.length) return true;
  return staff.branch === branch || expenseBranchesForOutlets(staff.outlets ?? []).includes(branch);
}

function validateExpenseUpdate(body: any) {
  const date = String(body?.date ?? "").trim();
  const branch = String(body?.branch ?? "").trim();
  const category = String(body?.category ?? "").trim();
  const description = String(body?.description ?? "").trim();
  const supplier = String(body?.supplier ?? "").trim();
  const method = String(body?.method ?? "").trim();
  const amount = Number(body?.amount);
  const parsedDate = new Date(`${date}T00:00:00.000Z`);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    return { error: "Enter a valid expense date." };
  }
  if (!branch || !EXPENSE_CATEGORIES.has(category) || !description || !supplier) {
    return { error: "Branch, category, description, and supplier are required." };
  }
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 1e-7) {
    return { error: "Enter a positive amount with no more than three decimal places." };
  }
  if (!EXPENSE_METHODS.has(method)) return { error: "Choose a valid payment method." };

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
    approvalStatus: row.approval_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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
  try {
    const staff = req.staff;
    if (!staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const { id, ...body } = req.body;
    if (!canAccessBranch(staff, String(body.branch ?? "").trim())) {
      res.status(403).json({ error: "You can only submit expenses for your assigned branches." });
      return;
    }
    const count = await db.select().from(expenses);
    const newNo = body.no || `EXP-${new Date().getFullYear()}-${String(count.length + 1).padStart(3, "0")}`;
    const newId = id || newNo;
    const [row] = await db.insert(expenses).values({ id: newId, no: newNo, ...body }).returning();
    await submitForApproval({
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
    res.status(201).json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/expenses/:id", async (req, res): Promise<void> => {
  let client: any;
  try {
    const staff = req.staff;
    if (!staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = validateExpenseUpdate(req.body);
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
    const updatedResult = await client.query(
      `UPDATE expenses
       SET date=$1, branch=$2, category=$3, description=$4, amount=$5, method=$6,
           supplier=$7, reference=$8, updated_at=NOW()
       WHERE id=$9 RETURNING *`,
      [value.date, value.branch, value.category, value.description, value.amount, value.method, value.supplier, value.reference, id],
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
