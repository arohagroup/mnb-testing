import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { assertJournalScope } from "../lib/accounting-rules";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";
import {
  buildBankReconciliationSummary,
  branchScopedBankBookClosing,
  isBankPostingAccount,
  isOppositeBankBookMatch,
  normalizeStatementLine,
  toMilliBhd,
} from "../lib/bank-reconciliation";

const router = Router();
const q = (db: any, sql: string, params: any[] = []) => db.query(sql, params);
const fail = (message: string, statusCode = 400): never => {
  throw Object.assign(new Error(message), { statusCode });
};
const errorStatus = (error: any) => error?.statusCode ?? (error?.code === "23505" ? 409 : 500);
const isDate = (value: unknown): value is string => {
  const date = String(value ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
};
const dateOnly = (value: unknown): string => {
  if (value instanceof Date) {
    if (Number.isNaN(value.valueOf())) fail("Stored calendar date is invalid.", 500);
    return value.toISOString().slice(0, 10);
  }
  return String(value ?? "").slice(0, 10);
};
const normalize = (value: unknown, label: string, max: number) => {
  const text = String(value ?? "").trim();
  if (!text || text.length > max) fail(`${label} is required and must be ${max} characters or fewer.`);
  return text;
};

function scopedBranches(req: any): string[] | null {
  const staff = req.staff;
  if (!staff) fail("Authenticated staff session required.", 401);
  if (staff.role === "Super Admin" || staff.branch === "All Branches") return null;
  return recordBranchesForOutlets(staff.outlets?.length ? staff.outlets : [staff.branch]).filter(Boolean);
}

function checkBranchAccess(req: any, branch: string) {
  if (!(RESTAURANT_OUTLETS as readonly string[]).includes(branch)) {
    fail("Choose one of the active restaurant outlets.", 400);
  }
  assertJournalScope(req.staff, { branch });
}

async function financeMappingRoot(db: any, ensure = false, lock = false): Promise<Record<string, any>> {
  if (ensure) {
    await q(db, `INSERT INTO company_settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING`, [
      "finance_account_mappings", "{}",
    ]);
  }
  const { rows } = await q(db, `SELECT value FROM company_settings WHERE key=$1 ${lock ? "FOR UPDATE" : ""}`, ["finance_account_mappings"]);
  const raw = rows[0]?.value;
  let parsed: unknown = {};
  try {
    parsed = typeof raw === "string" ? JSON.parse(raw) : raw ?? {};
  } catch {
    fail("Stored finance account mappings are not valid JSON.", 500);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    fail("Stored finance account mappings must be an object.", 500);
  }
  return parsed as Record<string, any>;
}

function accountMappingFor(root: Record<string, any>, branch: string): Record<string, string> {
  const resolved = resolveFinanceMappings(root, branch);
  const mappings = resolved.bankAccounts;
  return mappings && typeof mappings === "object" && !Array.isArray(mappings) ? mappings : {};
}

function maskAccountNumber(value: unknown): string {
  const number = String(value ?? "").trim();
  if (!number) return "";
  return `••••${number.slice(-4)}`;
}

function presentBankAccount(row: any, ledger?: any) {
  return {
    id: String(row.id),
    code: row.code,
    name: row.name,
    bankName: row.bank_name,
    accountNumberMasked: maskAccountNumber(row.account_number),
    branch: row.branch,
    currency: "BHD",
    status: row.status ?? "Active",
    ledgerAccountId: ledger?.id ?? null,
    ledgerAccountCode: ledger?.code ?? null,
    ledgerAccountName: ledger?.name ?? null,
  };
}

async function listAccounts(db: any, req: any) {
  const branches = scopedBranches(req);
  const values: any[] = [];
  let where = "";
  if (branches) {
    values.push(branches);
    where = `WHERE branch = ANY($1::text[])`;
  }
  const { rows } = await q(db, `SELECT * FROM bank_accounts ${where} ORDER BY branch,code`, values);
  const root = await financeMappingRoot(db);
  const mapped = rows.map((row: any) => ({
    row,
    ledgerId: accountMappingFor(root, String(row.branch ?? ""))[String(row.id)] ?? null,
  }));
  const ledgerIds = [...new Set(mapped.map((item: any) => item.ledgerId).filter(Boolean))];
  const ledgers = ledgerIds.length
    ? (await q(db, `SELECT id,code,name FROM accounts WHERE id = ANY($1::text[])`, [ledgerIds])).rows
    : [];
  const ledgerById = new Map(ledgers.map((account: any) => [String(account.id), account]));
  return mapped.map((item: any) => presentBankAccount(item.row, ledgerById.get(String(item.ledgerId))));
}

function presentSession(row: any) {
  return {
    id: String(row.id),
    no: row.no,
    bankAccountId: String(row.bank_account_id),
    bankAccountName: row.bank_account_name ?? "",
    bankName: row.bank_name ?? "",
    branch: row.branch,
    ledgerAccountId: String(row.ledger_account_id),
    ledgerAccountCode: row.ledger_account_code_snapshot,
    ledgerAccountName: row.ledger_account_name_snapshot,
    periodFrom: dateOnly(row.period_from),
    periodTo: dateOnly(row.period_to),
    statementOpeningBalance: Number(row.statement_opening_balance),
    statementClosingBalance: Number(row.statement_closing_balance),
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
    completedBy: row.completed_by,
    completedAt: row.completed_at,
  };
}

async function getSession(db: any, req: any, id: string, lock = false) {
  const result = await q(db,
    `SELECT s.*, ba.name AS bank_account_name, ba.bank_name
       FROM bank_reconciliation_sessions s
       JOIN bank_accounts ba ON ba.id=s.bank_account_id
      WHERE s.id=$1 ${lock ? "FOR UPDATE OF s" : ""}`,
    [id],
  );
  const row = result.rows[0];
  if (!row) fail("Reconciliation session not found.", 404);
  checkBranchAccess(req, row.branch);
  return row;
}

async function loadSessionDetail(db: any, req: any, sessionRow: any) {
  const session = presentSession(sessionRow);
  const statementResult = await q(db,
    `SELECT sl.*,
            m.id AS match_id, m.journal_entry_id AS matched_journal_entry_id,
            m.journal_line_index AS matched_journal_line_index, m.matched_at,
            j.no AS matched_voucher, j.voucher_type AS matched_voucher_type,
            j.date AS matched_book_date, j.branch AS matched_book_branch,
            j.reference_no AS matched_reference, j.description AS matched_journal_description,
            j.lines -> m.journal_line_index AS matched_book_line,
            ms.no AS matched_session_no
       FROM bank_reconciliation_statement_lines sl
       LEFT JOIN bank_reconciliation_matches m
         ON m.session_id=sl.session_id AND m.statement_line_id=sl.id
       LEFT JOIN journal_entries j ON j.id=m.journal_entry_id
       LEFT JOIN bank_reconciliation_sessions ms ON ms.id=m.session_id
      WHERE sl.session_id=$1
      ORDER BY sl.date,sl.line_no`,
    [session.id],
  );
  const statementLines = statementResult.rows.map((row: any) => {
    const line = typeof row.matched_book_line === "string" ? JSON.parse(row.matched_book_line) : row.matched_book_line;
    return {
      id: String(row.id),
      lineNo: row.line_no,
      transactionNumber: row.transaction_number,
      reference: row.reference,
      date: dateOnly(row.date),
      description: row.description,
      payee: row.payee,
      debit: Number(row.debit),
      credit: Number(row.credit),
      chequeNumber: row.cheque_number,
      chequeBank: row.cheque_bank,
      match: row.match_id ? {
        id: String(row.match_id),
        journalEntryId: String(row.matched_journal_entry_id),
        journalLineIndex: Number(row.matched_journal_line_index),
        voucher: row.matched_voucher,
        voucherType: row.matched_voucher_type,
        date: dateOnly(row.matched_book_date),
        branch: row.matched_book_branch,
        reference: row.matched_reference,
        description: line?.description ?? row.matched_journal_description,
        debit: Number(line?.debit ?? 0),
        credit: Number(line?.credit ?? 0),
        matchedAt: row.matched_at,
        matchedSessionNo: row.matched_session_no,
      } : null,
    };
  });

  const { rows: bookRows } = await q(db,
    `SELECT j.id AS journal_entry_id, j.no AS voucher, j.voucher_type,
            j.date, j.branch, j.reference_no, j.description AS journal_description,
            (entry.ordinality - 1)::integer AS journal_line_index,
            COALESCE(NULLIF(entry.line->>'debit','')::numeric,0) AS debit,
            COALESCE(NULLIF(entry.line->>'credit','')::numeric,0) AS credit,
            COALESCE(entry.line->>'description', j.description) AS line_description,
            COALESCE(entry.line->>'reference', j.reference_no) AS line_reference,
            entry.line->>'payee' AS payee,
            m.id AS match_id, m.session_id AS matched_session_id,
            ms.no AS matched_session_no,
            CASE WHEN m.session_id=$1 THEN sl.id ELSE NULL END AS matched_statement_line_id
       FROM journal_entries j
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(j.lines,'[]'::jsonb))
         WITH ORDINALITY AS entry(line, ordinality)
       LEFT JOIN bank_reconciliation_matches m
         ON m.journal_entry_id=j.id AND m.journal_line_index=(entry.ordinality - 1)::integer
       LEFT JOIN bank_reconciliation_sessions ms ON ms.id=m.session_id
       LEFT JOIN bank_reconciliation_statement_lines sl
         ON sl.id=m.statement_line_id AND m.session_id=$1
      WHERE j.status='Posted' AND j.branch=$2 AND j.date <= $3
        AND (COALESCE(entry.line->>'accountId',entry.line->>'account_id')=$4)
        AND (j.date >= $5 OR m.id IS NULL OR m.session_id=$1)
      ORDER BY j.date DESC,j.no DESC,entry.ordinality`,
    [session.id, session.branch, session.periodTo, session.ledgerAccountId, session.periodFrom],
  );
  const bookLines = bookRows.map((row: any) => ({
    journalEntryId: String(row.journal_entry_id),
    journalLineIndex: Number(row.journal_line_index),
    voucher: row.voucher,
    voucherType: row.voucher_type,
    date: dateOnly(row.date),
    branch: row.branch,
    reference: row.line_reference ?? "",
    description: row.line_description ?? row.journal_description,
    payee: row.payee ?? "",
    debit: Number(row.debit),
    credit: Number(row.credit),
    matched: Boolean(row.match_id),
    matchedInThisSession: String(row.matched_session_id ?? "") === session.id,
    matchedSessionNo: row.matched_session_no ?? null,
    matchedStatementLineId: row.matched_statement_line_id ?? null,
  }));

  const accountResult = await q(db, `SELECT balance,branch,type FROM accounts WHERE id=$1`, [session.ledgerAccountId]);
  if (!accountResult.rows[0]) fail("The mapped Chart of Accounts entry no longer exists.", 409);
  const ledgerAccount = accountResult.rows[0];
  const { rows: movementRows } = await q(db,
    `SELECT j.branch,
            COALESCE(SUM(
              COALESCE(NULLIF(entry.line->>'debit','')::numeric,0) -
              COALESCE(NULLIF(entry.line->>'credit','')::numeric,0)
            ),0) AS movement
       FROM journal_entries j
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(j.lines,'[]'::jsonb)) AS entry(line)
      WHERE j.status='Posted'
        AND COALESCE(NULLIF(entry.line->>'accountId',''),entry.line->>'account_id')=$1
      GROUP BY j.branch`,
    [session.ledgerAccountId],
  );
  const { rows: laterRows } = await q(db,
    `SELECT COALESCE(SUM(
       COALESCE(NULLIF(entry.line->>'debit','')::numeric,0) -
       COALESCE(NULLIF(entry.line->>'credit','')::numeric,0)
     ),0) AS net
       FROM journal_entries j
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(j.lines,'[]'::jsonb)) AS entry(line)
      WHERE j.status='Posted' AND j.branch=$1 AND j.date > $2
        AND COALESCE(entry.line->>'accountId',entry.line->>'account_id')=$3`,
    [session.branch, session.periodTo, session.ledgerAccountId],
  );
  const periodBookLines = bookLines.filter((line: any) => line.date >= session.periodFrom && line.date <= session.periodTo);
  const bookClosing = branchScopedBankBookClosing({
    accountBalance: ledgerAccount.balance == null ? null : Number(ledgerAccount.balance),
    accountBranch: ledgerAccount.branch,
    branch: session.branch,
    accountType: String(ledgerAccount.type ?? ""),
    movements: movementRows.map((row: any) => ({
      branch: String(row.branch ?? ""),
      movement: Number(row.movement ?? 0),
    })),
    laterBranchMovement: Number(laterRows[0]?.net ?? 0),
  });
  const bookNet = periodBookLines.reduce((sum: number, line: any) => sum + line.debit - line.credit, 0);
  const bookOpening = bookClosing === null ? null : bookClosing - bookNet;
  const outstandingBookLines = bookLines.filter((line: any) => !line.matched);
  const summary = buildBankReconciliationSummary({
    statementOpening: session.statementOpeningBalance,
    statementClosing: session.statementClosingBalance,
    statementLines: statementLines.map((line: any) => ({ ...line, matched: Boolean(line.match) })),
    bookOpening: bookOpening ?? 0,
    bookDebit: periodBookLines.reduce((sum: number, line: any) => sum + line.debit, 0),
    bookCredit: periodBookLines.reduce((sum: number, line: any) => sum + line.credit, 0),
    bookClosing: bookClosing ?? 0,
    bookBalanceAvailable: bookClosing !== null,
    bookBalanceIssue: bookClosing !== null ? null
      : ledgerAccount.balance == null ? "The mapped Chart of Accounts entry has no usable current balance."
      : String(ledgerAccount.branch ?? "") === "All Branches"
        ? "This shared account has an opening balance that is not allocated to this branch. The branch-only book balance cannot be verified; use a branch-specific account or resolve the opening balance through an approved finance entry."
        : "The mapped Chart of Accounts balance could not be reconciled to posted activity for this branch.",
    outstandingBookLines,
  });
  return { session, statementLines, bookLines, summary };
}

router.get("/bank-accounts", async (req, res) => {
  try {
    res.json(await listAccounts(pool, req));
  } catch (error: any) {
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to load bank accounts." });
  }
});

router.post("/bank-accounts", async (req, res) => {
  const client = await pool.connect();
  try {
    const code = normalize(req.body?.code, "Bank code", 32);
    const name = normalize(req.body?.name, "Account name", 120);
    const bankName = normalize(req.body?.bankName, "Bank name", 120);
    const rawAccountNumber = String(req.body?.accountNumber ?? "").trim();
    if (rawAccountNumber.length > 64) fail("Account number must be 64 characters or fewer.");
    const compactAccountNumber = rawAccountNumber.replace(/[\s-]/g, "");
    const accountNumberSuffix = compactAccountNumber.replace(/\D/g, "").slice(-4) || compactAccountNumber.slice(-4);
    const accountNumber = rawAccountNumber ? `••••${accountNumberSuffix}` : "";
    const branch = normalize(req.body?.branch, "Branch", 80);
    const ledgerAccountId = normalize(req.body?.ledgerAccountId, "Chart of Accounts entry", 100);
    checkBranchAccess(req, branch);

    await client.query("BEGIN");
    const root = await financeMappingRoot(client, true, true);
    const { rows: accounts } = await q(client, `SELECT * FROM accounts`);
    const ledger = accounts.find((account: any) => String(account.id) === ledgerAccountId);
    if (!isBankPostingAccount(ledger, accounts, branch)) {
      fail("Choose an active Assets posting account for this branch or All Branches.");
    }
    const mapping = accountMappingFor(root, branch);
    if (Object.entries(mapping).some(([id, accountId]) => id !== "__loaded" && String(accountId) === ledgerAccountId)) {
      fail("This Chart of Accounts entry is already mapped to another bank account in this branch.", 409);
    }
    const duplicate = await q(client, `SELECT 1 FROM bank_accounts WHERE lower(code)=lower($1) LIMIT 1`, [code]);
    if (duplicate.rows.length) fail("Bank code already exists. Enter a different code.", 409);

    const id = randomUUID();
    await q(client,
      `INSERT INTO bank_accounts
         (id,code,name,bank_name,account_number,currency,opening_balance,current_balance,branch,status)
       VALUES ($1,$2,$3,$4,$5,'BHD',0,0,$6,'Active')`,
      [id, code, name, bankName, accountNumber, branch],
    );
    const currentBranchMappings = root.branchMappings && typeof root.branchMappings === "object" && !Array.isArray(root.branchMappings)
      ? root.branchMappings : {};
    const currentBranch = currentBranchMappings[branch] && typeof currentBranchMappings[branch] === "object"
      ? currentBranchMappings[branch] : {};
    const nextRoot = {
      ...root,
      branchMappings: {
        ...currentBranchMappings,
        [branch]: {
          ...currentBranch,
          bankAccounts: { ...(currentBranch.bankAccounts ?? {}), [id]: ledgerAccountId },
        },
      },
    };
    await q(client,
      `UPDATE company_settings SET value=$1 WHERE key='finance_account_mappings'`,
      [JSON.stringify(nextRoot)],
    );
    await client.query("COMMIT");
    res.status(201).json(presentBankAccount({
      id, code, name, bank_name: bankName, account_number: accountNumber, branch, status: "Active",
    }, ledger));
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to create the bank account." });
  } finally {
    client.release();
  }
});

router.get("/bank-reconciliation", async (req, res) => {
  try {
    const accounts = await listAccounts(pool, req);
    const branches = scopedBranches(req);
    const values: any[] = [];
    const where = branches ? `WHERE s.branch=ANY($1::text[])` : "";
    if (branches) values.push(branches);
    const { rows } = await q(pool,
      `SELECT s.*, ba.name AS bank_account_name, ba.bank_name
         FROM bank_reconciliation_sessions s
         JOIN bank_accounts ba ON ba.id=s.bank_account_id
         ${where}
        ORDER BY s.period_to DESC,s.created_at DESC`,
      values,
    );
    res.json({ accounts, sessions: rows.map(presentSession) });
  } catch (error: any) {
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to load bank reconciliation." });
  }
});

router.post("/bank-reconciliations", async (req, res) => {
  const client = await pool.connect();
  try {
    const bankAccountId = normalize(req.body?.bankAccountId, "Bank account", 100);
    const periodFrom = String(req.body?.periodFrom ?? "");
    const periodTo = String(req.body?.periodTo ?? "");
    if (!isDate(periodFrom) || !isDate(periodTo) || periodFrom > periodTo) fail("Choose a valid reconciliation date range.");
    const opening = toMilliBhd(req.body?.statementOpeningBalance, "Statement opening balance");
    const closing = toMilliBhd(req.body?.statementClosingBalance, "Statement closing balance");
    const staff = req.staff;
    if (!staff) fail("Authenticated staff session required.", 401);

    await client.query("BEGIN");
    await q(client, "SELECT pg_advisory_xact_lock(hashtext($1))", [`bank-reconciliation:${bankAccountId}`]);
    const { rows: bankRows } = await q(client, `SELECT * FROM bank_accounts WHERE id=$1 FOR SHARE`, [bankAccountId]);
    const bank = bankRows[0];
    if (!bank || (bank.status ?? "Active") !== "Active") fail("Choose an active bank account.");
    checkBranchAccess(req, bank.branch);
    const root = await financeMappingRoot(client);
    const ledgerAccountId = accountMappingFor(root, bank.branch)[String(bank.id)];
    if (!ledgerAccountId) fail("Map this bank account to an active branch asset account in Chart of Accounts before starting reconciliation.", 409);
    const { rows: accounts } = await q(client, `SELECT * FROM accounts`);
    const ledger = accounts.find((account: any) => String(account.id) === String(ledgerAccountId));
    if (!isBankPostingAccount(ledger, accounts, bank.branch)) {
      fail("The bank account's mapping must be an active Assets posting account for this branch or All Branches.", 409);
    }
    const overlap = await q(client,
      `SELECT id FROM bank_reconciliation_sessions
        WHERE bank_account_id=$1 AND period_from <= $3::date AND period_to >= $2::date
        LIMIT 1 FOR UPDATE`,
      [bankAccountId, periodFrom, periodTo],
    );
    if (overlap.rows.length) fail("This bank account already has a reconciliation session covering part of that period.", 409);
    const previous = await q(client,
      `SELECT period_to,statement_closing_balance,status FROM bank_reconciliation_sessions
        WHERE bank_account_id=$1 AND period_to=$2::date - 1
        ORDER BY period_to DESC LIMIT 1`,
      [bankAccountId, periodFrom],
    );
    if (previous.rows[0] && previous.rows[0].status !== "Reconciled") {
      fail("Complete the immediately preceding reconciliation before starting this period.", 409);
    }
    if (previous.rows[0] && Math.abs(Number(previous.rows[0].statement_closing_balance) * 1000 - opening) > 1) {
      fail("The opening balance must equal the previous reconciled period's closing balance.", 409);
    }
    const next = await q(client,
      `SELECT period_from,statement_opening_balance,status FROM bank_reconciliation_sessions
        WHERE bank_account_id=$1 AND period_from=$2::date + 1
        ORDER BY period_from LIMIT 1`,
      [bankAccountId, periodTo],
    );
    if (next.rows[0] && next.rows[0].status !== "Reconciled") {
      fail("Complete the immediately following reconciliation before inserting a preceding period.", 409);
    }
    if (next.rows[0] && Math.abs(Number(next.rows[0].statement_opening_balance) * 1000 - closing) > 1) {
      fail("The closing balance must equal the following reconciled period's opening balance.", 409);
    }
    const year = periodTo.slice(0, 4);
    const prefix = `BR-${year}-`;
    await q(client, "SELECT pg_advisory_xact_lock(hashtext($1))", [`bank-reconciliation-number:${prefix}`]);
    const { rows: numberRows } = await q(client,
      `SELECT COALESCE(MAX(substring(no from length($1)+1)::integer),0)+1 AS next
         FROM bank_reconciliation_sessions WHERE no LIKE $1 || '%'`,
      [prefix],
    );
    const no = `${prefix}${String(numberRows[0]?.next ?? 1).padStart(3, "0")}`;
    const id = randomUUID();
    await q(client,
      `INSERT INTO bank_reconciliation_sessions
         (id,no,bank_account_id,ledger_account_id,ledger_account_code_snapshot,ledger_account_name_snapshot,
          branch,period_from,period_to,statement_opening_balance,statement_closing_balance,status,created_by_id,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'In Progress',$12,$13)`,
      [id, no, bankAccountId, ledgerAccountId, ledger.code, ledger.name, bank.branch, periodFrom, periodTo,
        opening / 1000, closing / 1000, staff!.id, staff!.name],
    );
    await client.query("COMMIT");
    const session = await getSession(pool, req, id);
    res.status(201).json(await loadSessionDetail(pool, req, session));
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to start bank reconciliation." });
  } finally {
    client.release();
  }
});

router.get("/bank-reconciliations/:id", async (req, res) => {
  try {
    const session = await getSession(pool, req, req.params.id);
    res.json(await loadSessionDetail(pool, req, session));
  } catch (error: any) {
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to load reconciliation details." });
  }
});

router.patch("/bank-reconciliations/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const session = await getSession(client, req, req.params.id, true);
    if (session.status !== "In Progress") fail("Reconciled sessions cannot be edited.", 409);
    const changes: string[] = [];
    const values: any[] = [];
    for (const [field, column, label] of [
      ["statementOpeningBalance", "statement_opening_balance", "Statement opening balance"],
      ["statementClosingBalance", "statement_closing_balance", "Statement closing balance"],
    ] as const) {
      if (req.body?.[field] !== undefined) {
        values.push(toMilliBhd(req.body[field], label) / 1000);
        changes.push(`${column}=$${values.length}`);
      }
    }
    if (!changes.length) fail("Provide a statement opening or closing balance to update.");
    values.push(req.params.id);
    await q(client, `UPDATE bank_reconciliation_sessions SET ${changes.join(",")} WHERE id=$${values.length}`, values);
    await client.query("COMMIT");
    const updated = await getSession(pool, req, req.params.id);
    res.json(await loadSessionDetail(pool, req, updated));
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to update session balances." });
  } finally {
    client.release();
  }
});

router.post("/bank-reconciliations/:id/statement-lines", async (req, res) => {
  const client = await pool.connect();
  try {
    const incoming = req.body?.lines;
    if (!Array.isArray(incoming) || incoming.length < 1 || incoming.length > 500) fail("Add between 1 and 500 statement lines.");
    await client.query("BEGIN");
    const session = await getSession(client, req, req.params.id, true);
    if (session.status !== "In Progress") fail("Statement lines cannot be changed after reconciliation is completed.", 409);
    const normalized = incoming.map((line: any) => normalizeStatementLine(line, dateOnly(session.period_from), dateOnly(session.period_to)));
    const { rows: maxRows } = await q(client,
      `SELECT COALESCE(MAX(line_no),0) AS max_line FROM bank_reconciliation_statement_lines WHERE session_id=$1`,
      [session.id],
    );
    let lineNo = Number(maxRows[0]?.max_line ?? 0);
    const inserted: any[] = [];
    for (const line of normalized) {
      lineNo += 1;
      const id = randomUUID();
      const { rows } = await q(client,
        `INSERT INTO bank_reconciliation_statement_lines
           (id,session_id,line_no,transaction_number,reference,date,description,payee,debit,credit,cheque_number,cheque_bank,created_by_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id,line_no,transaction_number,reference,date,description,payee,debit,credit,cheque_number,cheque_bank`,
        [id, session.id, lineNo, line.transactionNumber, line.reference, line.date, line.description, line.payee,
          line.debit, line.credit, line.chequeNumber, line.chequeBank, req.staff!.id],
      );
      inserted.push(rows[0]);
    }
    await client.query("COMMIT");
    res.status(201).json({ added: inserted.length, lines: inserted });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to add statement lines." });
  } finally {
    client.release();
  }
});

router.delete("/bank-reconciliations/:id/statement-lines/:lineId", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const session = await getSession(client, req, req.params.id, true);
    if (session.status !== "In Progress") fail("Statement lines cannot be changed after reconciliation is completed.", 409);
    const result = await q(client,
      `DELETE FROM bank_reconciliation_statement_lines sl
        WHERE sl.id=$1 AND sl.session_id=$2
          AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_matches m WHERE m.statement_line_id=sl.id)
        RETURNING sl.id`,
      [req.params.lineId, session.id],
    );
    if (!result.rows.length) fail("Line is missing or already matched; unmatch it before removing.", 409);
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to delete statement line." });
  } finally {
    client.release();
  }
});

router.post("/bank-reconciliations/:id/matches", async (req, res) => {
  const client = await pool.connect();
  try {
    const statementLineId = normalize(req.body?.statementLineId, "Statement line", 100);
    const journalEntryId = normalize(req.body?.journalEntryId, "Posted book entry", 100);
    const journalLineIndex = Number(req.body?.journalLineIndex);
    if (!Number.isInteger(journalLineIndex) || journalLineIndex < 0) fail("Choose a valid posted journal line.");
    await client.query("BEGIN");
    const session = await getSession(client, req, req.params.id, true);
    if (session.status !== "In Progress") fail("Matches cannot be changed after reconciliation is completed.", 409);
    const { rows: statementRows } = await q(client,
      `SELECT * FROM bank_reconciliation_statement_lines WHERE id=$1 AND session_id=$2 FOR UPDATE`,
      [statementLineId, session.id],
    );
    const statement = statementRows[0];
    if (!statement) fail("Statement line not found in this session.", 404);
    const existing = await q(client,
      `SELECT id FROM bank_reconciliation_matches WHERE session_id=$1 AND statement_line_id=$2`,
      [session.id, statementLineId],
    );
    if (existing.rows.length) fail("This statement line is already matched.", 409);
    const { rows: bookRows } = await q(client,
      `SELECT j.id,j.no,j.date,j.branch,j.status,
              COALESCE(NULLIF(entry.line->>'accountId',''),entry.line->>'account_id') AS account_id,
              COALESCE(NULLIF(entry.line->>'debit','')::numeric,0) AS debit,
              COALESCE(NULLIF(entry.line->>'credit','')::numeric,0) AS credit
         FROM journal_entries j
         CROSS JOIN LATERAL jsonb_array_elements(COALESCE(j.lines,'[]'::jsonb))
           WITH ORDINALITY AS entry(line,ordinality)
        WHERE j.id=$1 AND (entry.ordinality-1)::integer=$2
      `,
      [journalEntryId, journalLineIndex],
    );
    const book = bookRows[0];
    if (!book || book.status !== "Posted" || book.branch !== session.branch ||
        book.account_id !== session.ledger_account_id || dateOnly(book.date) > dateOnly(session.period_to)) {
      fail("Choose a posted line for this bank account's mapped asset account and branch.", 400);
    }
    if (!isOppositeBankBookMatch(statement, book)) {
      fail("Statement debit must match a book credit, or statement credit must match a book debit, for the exact BHD amount.");
    }
    const { rows: existingBookMatches } = await q(client,
      `SELECT m.id,s.no FROM bank_reconciliation_matches m
         JOIN bank_reconciliation_sessions s ON s.id=m.session_id
        WHERE m.journal_entry_id=$1 AND m.journal_line_index=$2`,
      [journalEntryId, journalLineIndex],
    );
    if (existingBookMatches.length) fail(`This book line is already reconciled in ${existingBookMatches[0].no}.`, 409);
    const id = randomUUID();
    await q(client,
      `INSERT INTO bank_reconciliation_matches
         (id,session_id,statement_line_id,journal_entry_id,journal_line_index,matched_by_id,matched_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, session.id, statementLineId, journalEntryId, journalLineIndex, req.staff!.id, req.staff!.name],
    );
    await client.query("COMMIT");
    res.status(201).json({ id, sessionId: session.id, statementLineId, journalEntryId, journalLineIndex });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to match bank statement line." });
  } finally {
    client.release();
  }
});

router.delete("/bank-reconciliations/:id/matches/:matchId", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const session = await getSession(client, req, req.params.id, true);
    if (session.status !== "In Progress") fail("Matches cannot be changed after reconciliation is completed.", 409);
    const result = await q(client,
      `DELETE FROM bank_reconciliation_matches WHERE id=$1 AND session_id=$2 RETURNING id`,
      [req.params.matchId, session.id],
    );
    if (!result.rows.length) fail("Match not found.", 404);
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to remove match." });
  } finally {
    client.release();
  }
});

router.post("/bank-reconciliations/:id/complete", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const session = await getSession(client, req, req.params.id, true);
    if (session.status !== "In Progress") fail("This reconciliation is already completed.", 409);
    const detail = await loadSessionDetail(client, req, session);
    if (!detail.summary.canComplete) {
      const bookDifference = detail.summary.difference === null
        ? "unavailable"
        : `BHD ${detail.summary.difference.toFixed(3)}`;
      const balanceIssue = detail.summary.bookBalanceIssue ? ` ${detail.summary.bookBalanceIssue}` : "";
      fail(
        `Cannot complete yet. Unmatched statement lines: ${detail.summary.unmatchedStatementLineCount}; ` +
        `statement balance difference: BHD ${detail.summary.statementClosingDifference.toFixed(3)}; ` +
        `adjusted book difference: ${bookDifference}.${balanceIssue}`,
        409,
      );
    }
    await q(client,
      `UPDATE bank_reconciliation_sessions
          SET status='Reconciled',completed_by_id=$1,completed_by=$2,completed_at=now()
        WHERE id=$3`,
      [req.staff!.id, req.staff!.name, session.id],
    );
    await client.query("COMMIT");
    const completed = await getSession(pool, req, session.id);
    res.json(await loadSessionDetail(pool, req, completed));
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(errorStatus(error)).json({ error: error.statusCode ? error.message : "Unable to complete reconciliation." });
  } finally {
    client.release();
  }
});

export default router;
