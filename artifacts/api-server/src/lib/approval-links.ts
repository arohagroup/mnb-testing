import { protectCash, checkJournalPurpose, rejectTraining } from "./cash-controls";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { resolveFinanceMappings } from "./finance-account-mappings";
import { isFixedAssetPostingAccount, isGroup } from "./accounting-rules";

export const APPROVAL_STATUSES = ["Pending", "Approved", "Rejected", "Returned"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export type ApprovalType =
  | "Purchase Request"
  | "Purchase Order"
  | "Expense"
  | "Leave Request"
  | "Stock Adjustment"
  | "Wastage"
  | "Vendor Creation"
  | "Asset Purchase"
  | "Journal Entry"
  | "Petty Cash Voucher"
  | "Cashier Adjustment"
  | "Employee Change"
  | "Opening Balance"
  | "Opening Balance Settlement";

type Queryable = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

export interface ApprovalSubmission {
  type: ApprovalType;
  sourceType: string;
  sourceId: string;
  sourceNo: string;
  sourcePath: string;
  submittedById: string;
  submittedBy: string;
  date?: string;
  amount?: number | null;
  description: string;
}

let schemaPromise: Promise<void> | null = null;

export function ensureApprovalLinkSchema(): Promise<void> {
  if (process.env.NODE_ENV === "production") return Promise.resolve();

  if (!schemaPromise) {
    schemaPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS approvals (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          submitted_by TEXT NOT NULL,
          date TEXT NOT NULL,
          amount NUMERIC,
          description TEXT DEFAULT '',
          status TEXT DEFAULT 'Pending',
          comment TEXT DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      await pool.query(`
        ALTER TABLE approvals
          ADD COLUMN IF NOT EXISTS source_type TEXT,
          ADD COLUMN IF NOT EXISTS source_id TEXT,
          ADD COLUMN IF NOT EXISTS source_no TEXT,
          ADD COLUMN IF NOT EXISTS source_path TEXT,
          ADD COLUMN IF NOT EXISTS submitted_by_id TEXT,
          ADD COLUMN IF NOT EXISTS decided_by_id TEXT,
          ADD COLUMN IF NOT EXISTS decided_by TEXT,
          ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ
      `);
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS approvals_source_unique
        ON approvals(source_type, source_id)
        WHERE source_type IS NOT NULL AND source_id IS NOT NULL
      `);
      await pool.query(`ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'Approved'`);
      await pool.query(`ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'Approved'`);
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

async function setSourceStatus(
  client: Queryable,
  sourceType: string,
  sourceId: string,
  status: ApprovalStatus,
  actor: string,
  comment: string,
  actorId?: string,
) {
  const sourceStatus = {
    stock_adjustment: { Approved: "Approved", Rejected: "Rejected", Returned: "Draft", Pending: "Pending" },
    purchase_request: { Approved: "Approved", Rejected: "Rejected", Returned: "Draft", Pending: "Pending" },
    purchase_order: { Approved: "Approved", Rejected: "Cancelled", Returned: "Draft", Pending: "Pending" },
    leave_request: { Approved: "Approved", Rejected: "Rejected", Returned: "Pending", Pending: "Pending" },
    vendor: { Approved: "Active", Rejected: "Inactive", Returned: "Pending", Pending: "Pending" },
    petty_cash_voucher: { Approved: "Approved", Rejected: "Rejected", Returned: "Returned", Pending: "Pending Approval" },
    cashier_adjustment: { Approved: "Approved", Rejected: "Rejected", Returned: "Returned", Pending: "Pending Approval" },
  } as const;

  if (sourceType === "opening_balance" || sourceType === "opening_balance_settlement") {
    const table = sourceType === "opening_balance" ? "opening_balance_batches" : "opening_balance_settlements";
    if (status === "Pending") {
      await client.query(`UPDATE ${table} SET status='Pending' WHERE id=$1`, [sourceId]);
      if (sourceType === "opening_balance") {
        await client.query(`UPDATE opening_balance_batches SET updated_at=NOW(),history=history||$1::jsonb WHERE id=$2`,
          [JSON.stringify([{ action: "Submitted", by: actor, at: new Date().toISOString() }]), sourceId]);
      }
    } else {
      const { applyOpeningDecision, applyOpeningSettlementDecision } = await import("./opening-balances");
      const decide = sourceType === "opening_balance" ? applyOpeningDecision : applyOpeningSettlementDecision;
      await decide(client, sourceId, status, { id: actorId ?? "", name: actor }, comment);
    }
  } else if (sourceType === "stock_adjustment") {
    await client.query(`UPDATE stock_adjustments SET status=$1 WHERE id::text=$2`, [sourceStatus.stock_adjustment[status], sourceId]);
  } else if (sourceType === "purchase_request") {
    await client.query(`UPDATE purchase_requests SET status=$1, updated_at=NOW() WHERE id=$2`, [sourceStatus.purchase_request[status], sourceId]);
  } else if (sourceType === "purchase_order") {
    await client.query(`UPDATE purchase_orders SET status=$1, updated_at=NOW() WHERE id=$2`, [sourceStatus.purchase_order[status], sourceId]);
  } else if (sourceType === "leave_request") {
    await client.query(
      `UPDATE hr_leaves SET status=$1, approved_by=$2, notes=$3, updated_at=NOW() WHERE id=$4`,
      [sourceStatus.leave_request[status], actor, comment, sourceId],
    );
  } else if (sourceType === "expense") {
    await client.query(`UPDATE expenses SET approval_status=$1, updated_at=NOW() WHERE id=$2`, [status, sourceId]);
  } else if (sourceType === "asset_purchase") {
    await client.query(
      `UPDATE fixed_assets
       SET approval_status=$1,
           history=COALESCE(history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'id', $2::text, 'date', TO_CHAR(CURRENT_DATE, 'DD Mon YYYY'),
             'description', $3::text, 'user', $4::text
           )),
           updated_at=NOW()
       WHERE id=$5`,
      [
        status,
        `h-${Date.now()}`,
        comment || `Asset purchase ${status.toLowerCase()}`,
        actor,
        sourceId,
      ],
    );
  } else if (sourceType === "petty_cash_voucher") {
    await client.query(
      `UPDATE petty_cash_vouchers SET status=$1, updated_at=NOW() WHERE id=$2`,
      [sourceStatus.petty_cash_voucher[status], sourceId],
    );
  } else if (sourceType === "cashier_adjustment") {
    await client.query(
      `UPDATE cashier_adjustments
       SET status=$1,
           approved_by=CASE WHEN $1='Approved' THEN $2 ELSE approved_by END,
           approval_history=COALESCE(approval_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'date', NOW(), 'action', $1::text, 'by', $2::text, 'comment', $3::text
           )),
           updated_at=NOW()
       WHERE id=$4`,
      [sourceStatus.cashier_adjustment[status], actor, comment || "", sourceId],
    );
  } else if (sourceType === "employee_change") {
    const { rows } = await client.query(
      `SELECT r.*, e.emp_id
       FROM employee_change_requests r
       JOIN employees e ON e.id=r.employee_id
       WHERE r.id=$1 FOR UPDATE OF r,e`,
      [sourceId],
    );
    const request = rows[0];
    if (!request) throw Object.assign(new Error("Employee change request not found."), { statusCode: 404 });

    if (status === "Pending") {
      await client.query(
        `UPDATE employee_change_requests
         SET status='Pending', comment='', updated_at=NOW(),
             history=COALESCE(history,'[]'::jsonb) || jsonb_build_array(jsonb_build_object(
               'status','Pending'::text,'actor',$1::text,'actorId',$2::text,'at',NOW()
             ))
         WHERE id=$3`,
        [actor, actorId ?? "", sourceId],
      );
      return;
    }

    if (request.status !== "Pending") {
      throw Object.assign(new Error("Only pending employee changes can be decided."), { statusCode: 409 });
    }

    if (status === "Approved") {
      const { validateEmployeeRecord } = await import("./employee-validation");
      const validated = validateEmployeeRecord(request.proposed_data);
      if (!validated.ok) {
        throw Object.assign(new Error(`Employee details failed final validation: ${validated.error}`), { statusCode: 400 });
      }
      const record = validated.value;
      if (request.action === "Edit" && record.empId && record.empId !== request.emp_id) {
        throw Object.assign(new Error("An employee number cannot be changed through an edit request."), { statusCode: 409 });
      }
      const code = record.empId ?? request.emp_id;
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`employee-cpr:${record.cprNumber.toLowerCase()}`]);
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`employee-id:${code.toLowerCase()}`]);
      const conflicts = await client.query(
        `SELECT id FROM employees
         WHERE id<>$1 AND (lower(cpr_number)=lower($2) OR lower(emp_id)=lower($3))
         LIMIT 1`,
        [request.employee_id, record.cprNumber, code],
      );
      const pendingConflicts = await client.query(
        `SELECT id FROM employee_change_requests
         WHERE id<>$1 AND status='Pending' AND employee_id<>$2
           AND (lower(proposed_data->>'cprNumber')=lower($3)
             OR lower(proposed_data->>'empId')=lower($4))
         LIMIT 1`,
        [sourceId, request.employee_id, record.cprNumber, code],
      );
      if (conflicts.rows.length || pendingConflicts.rows.length) {
        throw Object.assign(new Error("Another employee or pending request already uses this CPR or staff number."), { statusCode: 409 });
      }
      const updatedEmployee = await client.query(
        `UPDATE employees SET
           emp_id=$1, full_name=$2, cpr_number=$3, passport_number=$4, visa_number=$5,
           nationality=$6, department=$7, branch=$8, manager=$9, job_title=$10,
           date_of_joining=$11, status=$12, basic_salary=$13, employment_type=$14,
           phone=$15, email=$16, hr_details=$17::jsonb, updated_at=NOW()
         WHERE id=$18 RETURNING id`,
        [
          code, record.fullName, record.cprNumber, record.passportNumber, record.visaNumber,
          record.nationality, record.department, record.branch, record.manager, record.jobTitle,
          record.dateOfJoining, record.status, record.basicSalary, record.employmentType,
          record.phone, record.email, JSON.stringify(record.hrDetails), request.employee_id,
        ],
      );
      if (!updatedEmployee.rows[0]) throw Object.assign(new Error("Employee record not found."), { statusCode: 404 });
    }

    await client.query(
      `UPDATE employee_change_requests
       SET status=$1, decided_by_id=$2, decided_by=$3, comment=$4, updated_at=NOW(),
           history=COALESCE(history,'[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'status',$1::text,'actor',$3::text,'actorId',$2::text,'comment',$4::text,'at',NOW()
           ))
       WHERE id=$5`,
      [status, actorId ?? "", actor, comment || "", sourceId],
    );
  } else if (sourceType === "vendor") {
    await client.query(`UPDATE vendors SET status=$1, updated_at=NOW() WHERE id=$2`, [sourceStatus.vendor[status], sourceId]);
  } else if (sourceType === "journal_entry") {
    const journalStatus = status === "Pending" ? "Pending Approval" : status === "Returned" ? "Draft" : status;
    try {
    await client.query(
      `UPDATE journal_entries SET status=$1, approval_history=COALESCE(approval_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
         'date', NOW(), 'action', $2::text, 'by', $3::text, 'comment', $4::text
       )), updated_at=NOW() WHERE id=$5`,
      [journalStatus, status, actor, comment || "", sourceId],
    );
    } catch (error: any) {
      error.journalId = sourceId;
      error.queryLocation = "approval-links.setSourceStatus / journal_entries status and approval_history";
      error.parameterTypes = {
        $1: "journalStatus:text", $2: "historyAction:text",
        $3: "actorName:text", $4: "comment:text", $5: "sourceId:text",
      };
      throw error;
    }
  }
}

type JournalClient = Queryable & { query: Queryable["query"] };

/**
 * Posts a journal inside the caller's transaction.  There is deliberately no
 * schema-level posting link yet, so the Posted row check and advisory
 * transaction lock provide retry/idempotency protection until that migration
 * is safe across the two existing finance seed universes.
 */
export async function postJournalEntry(client: JournalClient, journalId: string, actor: { id: string; name: string }) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`journal_entry:${journalId}`]);
  const found = await client.query(`SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE`, [journalId]);
  const journal = found.rows[0];
  if (!journal) {
    const error = new Error("Journal entry not found") as Error & { statusCode?: number };
    error.statusCode = 404;
    throw error;
  }
  if (journal.status === "Posted") return journal;
  if (journal.status !== "Approved") {
    const error = new Error(`Only approved journal entries can be posted (current status: ${journal.status})`) as Error & { statusCode?: number };
    error.statusCode = 409;
    throw error;
  }

  const accounts = await client.query(`SELECT * FROM accounts FOR UPDATE`);
  const validation = validateJournalLines(journal.lines, accounts.rows, true);
  if (!validation.ok) {
    const error = new Error(validation.error) as Error & { statusCode?: number };
    error.statusCode = 400;
    throw error;
  }
  for (const line of validation.lines) {
    const account = accounts.rows.find((a: any) => a.id === line.accountId);
    if (account.branch && ![journal.branch, "All Branches"].includes(account.branch)) {
      throw Object.assign(new Error(`Account ${account.code} is not available to branch ${journal.branch}`), { statusCode: 400 });
    }
  }
  await protectCash(client, journal, validation.lines, accounts.rows);
  const originalReference = journal.reference_no || "";
  const history = Array.isArray(journal.approval_history)
    ? journal.approval_history
    : (journal.approval_history ? JSON.parse(journal.approval_history) : []);
  history.push({
    date: new Date().toISOString(),
    action: "Posted",
    by: actor.name,
    actorId: actor.id,
    reference: originalReference || null,
  });
  for (const line of validation.lines) {
    const account = accounts.rows.find((row: any) => row.id === line.accountId);
    const debit = line.debit;
    const credit = line.credit;
    const delta = ["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"].includes(account.type)
      ? debit - credit
      : credit - debit;
    await client.query(`UPDATE accounts SET balance=COALESCE(balance,0)+$1, updated_at=NOW() WHERE id=$2`, [delta, account.id]);
  }
  const updated = await client.query(
    `UPDATE journal_entries SET status='Posted', approval_history=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
    [JSON.stringify(history), journalId],
  );
  const reversalPrefix = "REVERSAL:cashier_adjustment:";
  if (typeof originalReference === "string" && originalReference.startsWith(reversalPrefix)) {
    const adjustmentId = originalReference.slice(reversalPrefix.length);
    await client.query(
      `UPDATE cashier_adjustments
       SET status='Reversed',
           approval_history=COALESCE(approval_history,'[]'::jsonb) || jsonb_build_array(
             jsonb_build_object('date',NOW(),'action','Reversal Posted','by',$1::text,'actorId',$2::text,'journalId',$3::text)
           ),
           updated_at=NOW()
       WHERE id=$4 AND reversal_journal_id=$3 AND status='Reversal Draft'`,
      [actor.name, actor.id, journalId, adjustmentId],
    );
  }
  return updated.rows[0];
}

export function validateJournalLines(raw: unknown, accounts: any[], requireBalanced = true) {
  const lines = typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  if (!Array.isArray(lines) || lines.length < 2) return { ok: false as const, error: "A journal entry requires at least two lines" };
  const migrated = accounts.some(a => (a.hierarchy_level ?? a.hierarchyLevel) != null);
  const accountIds = new Set(accounts.map((account) => account.id));
  const childIds = new Set(accounts.filter((account) => account.parent_id || account.parentId).map((account) => account.parent_id || account.parentId));
  const normalized: any[] = [];
  let debitTotal = 0;
  let creditTotal = 0;
  for (const [index, rawLine] of lines.entries()) {
    if (!rawLine || typeof rawLine !== "object") return { ok: false as const, error: `Line ${index + 1} is malformed` };
    const line = rawLine as any;
    const debit = Number(line.debit ?? 0);
    const credit = Number(line.credit ?? 0);
    if (!line.accountId || !accountIds.has(line.accountId)) return { ok: false as const, error: `Line ${index + 1} references a missing account` };
    const account = accounts.find((candidate) => candidate.id === line.accountId);
    if ((migrated || account.status) && account.status !== "Active") return { ok: false as const, error: `Account ${account.code || line.accountId} is inactive` };
    if (migrated && Number(account.hierarchy_level ?? account.hierarchyLevel) !== 4) {
      return { ok: false as const, error: `Line ${index + 1} requires a Level 4 posting account` };
    }
    if (isGroup(account, accounts)) return { ok: false as const, error: `Account ${account.code || line.accountId} is a group account and cannot receive postings` };
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) return { ok: false as const, error: `Line ${index + 1} contains an invalid amount` };
    if ((debit > 0) === (credit > 0)) return { ok: false as const, error: `Line ${index + 1} must contain exactly one debit or credit amount` };
    const debitMilli = debit * 1000;
    const creditMilli = credit * 1000;
    if (Math.abs(debitMilli - Math.round(debitMilli)) > 1e-8 || Math.abs(creditMilli - Math.round(creditMilli)) > 1e-8) return { ok: false as const, error: `Line ${index + 1} exceeds three decimal places` };
    debitTotal += debit;
    creditTotal += credit;
    normalized.push({ ...line, debit, credit });
  }
  if (debitTotal <= 0 || creditTotal <= 0) return { ok: false as const, error: "A journal entry must have non-zero debit and credit totals" };
  if (requireBalanced && Math.round(debitTotal * 1000) !== Math.round(creditTotal * 1000)) return { ok: false as const, error: "Journal entry debits and credits must balance" };
  return { ok: true as const, lines: normalized, debitTotal, creditTotal };
}

export function reverseJournalLines(lines: any[]) {
  return lines.map((line) => ({ ...line, debit: line.credit, credit: line.debit }));
}

export async function submitForApprovalInTransaction(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  input: ApprovalSubmission,
) {
  if (input.sourceType === "journal_entry") {
    const found = await client.query("SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE", [input.sourceId]);
    const journal = found.rows[0];
    if (!journal || !["Draft", "Returned"].includes(journal.status)) {
      throw Object.assign(new Error("Only draft journals can be submitted"), { statusCode: 409 });
    }
    const accounts = await client.query("SELECT * FROM accounts");
    const validation = validateJournalLines(journal.lines, accounts.rows);
    if (!validation.ok) throw Object.assign(new Error(validation.error), { statusCode: 400 });
    checkJournalPurpose(journal, validation.lines);
    input.amount = validation.debitTotal;
    input.description = journal.description;
  }

  const existing = await client.query(
    `SELECT * FROM approvals WHERE source_type=$1 AND source_id=$2 FOR UPDATE`,
    [input.sourceType, input.sourceId],
  );
  let row: any;
  if (existing.rows[0]) {
    if (existing.rows[0].status === "Pending") return existing.rows[0];
    const updated = await client.query(
      `UPDATE approvals SET
         type=$1, source_no=$2, source_path=$3, submitted_by_id=$4, submitted_by=$5,
         date=$6, amount=$7, description=$8, status='Pending', comment='',
         decided_by_id=NULL, decided_by=NULL, decided_at=NULL, updated_at=NOW()
       WHERE source_type=$9 AND source_id=$10
       RETURNING *`,
      [
        input.type, input.sourceNo, input.sourcePath, input.submittedById, input.submittedBy,
        input.date ?? new Date().toISOString().slice(0, 10), input.amount ?? null, input.description,
        input.sourceType, input.sourceId,
      ],
    );
    row = updated.rows[0];
  } else {
    const created = await client.query(
      `INSERT INTO approvals (
         id,type,submitted_by,date,amount,description,status,source_type,source_id,source_no,
         source_path,submitted_by_id
       ) VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        `APR-${randomUUID()}`,
        input.type,
        input.submittedBy,
        input.date ?? new Date().toISOString().slice(0, 10),
        input.amount ?? null,
        input.description,
        input.sourceType,
        input.sourceId,
        input.sourceNo,
        input.sourcePath,
        input.submittedById,
      ],
    );
    row = created.rows[0];
  }
  await setSourceStatus(client, input.sourceType, input.sourceId, "Pending", input.submittedBy, "", input.submittedById);
  return row;
}

export async function submitForApproval(input: ApprovalSubmission) {
  await ensureApprovalLinkSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = await submitForApprovalInTransaction(client, input);
    await client.query("COMMIT");
    return row;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function decideApproval(
  approvalId: string,
  status: ApprovalStatus,
  comment: string,
  actor: { id: string; name: string; canApproveOwnJournal?: boolean },
) {
  await ensureApprovalLinkSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(`SELECT * FROM approvals WHERE id=$1 FOR UPDATE`, [approvalId]);
    const approval = current.rows[0];
    if (!approval) {
      const error = new Error("Approval request not found") as Error & { statusCode?: number };
      error.statusCode = 404;
      throw error;
    }
    if (["opening_balance", "opening_balance_settlement"].includes(approval.source_type) && !actor.canApproveOwnJournal) {
      throw Object.assign(new Error("Opening-balance decisions require Accounts & Finance approval access."), { statusCode: 403 });
    }
    if (["opening_balance", "opening_balance_settlement"].includes(approval.source_type) && approval.submitted_by_id === actor.id) {
      throw Object.assign(new Error("An independent Finance approver must decide this opening-balance request."), { statusCode: 403 });
    }
    if (approval.source_type === "journal_entry" && !actor.canApproveOwnJournal &&
        approval.submitted_by_id && approval.submitted_by_id === actor.id) {
      const error = new Error(
        "A journal submitter needs Accounts & Finance approval permission to decide their own entry.",
      ) as Error & { statusCode?: number };
      error.statusCode = 403;
      throw error;
    }
    if (approval.source_type === "petty_cash_voucher" &&
        approval.submitted_by_id && approval.submitted_by_id === actor.id) {
      throw Object.assign(new Error("The voucher submitter cannot approve their own petty-cash voucher."), { statusCode: 403 });
    }
    if ((approval.source_type === "cashier_adjustment" || approval.source_type === "employee_change") &&
        approval.submitted_by_id && approval.submitted_by_id === actor.id) {
      throw Object.assign(new Error("The request submitter cannot approve their own request."), { statusCode: 403 });
    }
    if (approval.source_type === "journal_entry") {
      const source = await client.query("SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE", [approval.source_id]);
      const journal = source.rows[0];
      if (!journal || journal.status !== "Pending Approval") throw Object.assign(new Error("Journal must be Pending Approval"), { statusCode: 409 });
      const history = typeof journal.approval_history === "string" ? JSON.parse(journal.approval_history) : journal.approval_history;
      if (!actor.canApproveOwnJournal &&
          (history?.[0]?.actorId === actor.id || (!history?.[0]?.actorId && journal.created_by === actor.name))) {
        throw Object.assign(new Error("The journal creator cannot approve their own entry"), { statusCode: 403 });
      }
    }
    if (approval.status !== "Pending") {
      const error = new Error("Only pending requests can be actioned") as Error & { statusCode?: number };
      error.statusCode = 409;
      throw error;
    }
    if (approval.source_type && approval.source_id) {
      await setSourceStatus(client, approval.source_type, approval.source_id, status, actor.name, comment, actor.id);
      if (status === "Approved" && approval.source_type === "wastage") {
        const { postApprovedWastage } = await import("./wastage-posting");
        await postApprovedWastage(client, String(approval.source_id), actor);
      }
    if (status === "Approved" && (approval.source_type === "expense" || approval.source_type === "asset_purchase")) {
      await createApprovedSourcePosting(client, approval.source_type, approval.source_id, actor);
    }
    }
    const updated = await client.query(
      `UPDATE approvals SET status=$1, comment=$2, decided_by_id=$3, decided_by=$4,
       decided_at=NOW(), updated_at=NOW() WHERE id=$5 RETURNING *`,
      [status, comment, actor.id, actor.name, approvalId],
    );
    await client.query("COMMIT");
    return updated.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function createApprovedSourcePosting(
  client: JournalClient,
  sourceType: string,
  sourceId: string,
  actor: { id: string; name: string },
) {
  const { createFinancePostingEvent } = await import("./finance-posting");
  const mappingsResult = await client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  let mappings: any = {};
  let mappingError: string | undefined;
  try { mappings = mappingsResult.rows[0]?.value ? JSON.parse(mappingsResult.rows[0].value) : {}; } catch {
    mappingError = "Stored finance account mappings are not valid JSON";
  }
  if (sourceType === "expense") {
    const source = await client.query(`SELECT * FROM expenses WHERE id=$1 FOR UPDATE`, [sourceId]);
    const row = source.rows[0];
    if (!row) return;
    mappings = resolveFinanceMappings(mappings, row.branch);
    rejectTraining(row.description, row.reference);
    const accountId = mappings.expenseCategoryAccounts?.[row.category];
    const amount = Number(row.amount);
    const expenseEvent = await createFinancePostingEvent(client, {
      sourceType, sourceId, eventType: "approved",
      sourcePayload: { category: row.category, amount: row.amount },
      description: `Expense ${row.no || sourceId}`,
      date: row.date, branch: row.branch, createdBy: actor.name,
      reason: mappingError ?? (accountId && mappings.accountsPayable
        ? undefined
        : !accountId
          ? `No explicit expense mapping for category ${row.category}`
          : "Accounts-payable mapping is required"),
      lines: accountId && mappings.accountsPayable
        ? [{ accountId, debit: amount, credit: 0 }, { accountId: mappings.accountsPayable, debit: 0, credit: amount }]
        : undefined,
    }, actor);
    return expenseEvent;
  }
  const source = await client.query(`SELECT * FROM fixed_assets WHERE id=$1 FOR UPDATE`, [sourceId]);
  const row = source.rows[0];
  if (!row) return;
  mappings = resolveFinanceMappings(mappings, row.branch);
  const amount = Number(row.purchase_value ?? row.purchaseValue);
  const { rows: accounts } = await client.query("SELECT * FROM accounts FOR UPDATE");
  const fixedAssetAccount = accounts.find((account: any) => String(account.id) === String(mappings.fixedAssets));
  const payableAccount = accounts.find((account: any) => String(account.id) === String(mappings.accountsPayable));
  const fixedAssetValid = isFixedAssetPostingAccount(fixedAssetAccount, accounts, String(row.branch));
  const payableValid = payableAccount && payableAccount.status === "Active" &&
    payableAccount.type === "Liabilities" && !isGroup(payableAccount, accounts) &&
    [String(row.branch), "All Branches"].includes(String(payableAccount.branch));
  const accountProblem = !fixedAssetValid
    ? "Choose an active, branch-compatible posting account classified as Fixed Assets."
    : !payableValid
      ? "Choose an active, branch-compatible Accounts Payable liability account."
      : undefined;
  return createFinancePostingEvent(client, {
    sourceType, sourceId, eventType: "approved",
    sourcePayload: { purchase_value: row.purchase_value ?? row.purchaseValue },
    description: `Asset purchase ${row.code || sourceId}`,
    date: row.purchase_date ?? row.purchaseDate, branch: row.branch, createdBy: actor.name,
    reason: mappingError ?? accountProblem,
    lines: !accountProblem && mappings.fixedAssets && mappings.accountsPayable
      ? [{ accountId: mappings.fixedAssets, debit: amount, credit: 0 }, { accountId: mappings.accountsPayable, debit: 0, credit: amount }]
      : undefined,
  }, actor);
}
