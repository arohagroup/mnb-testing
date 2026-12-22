import { createHash, randomUUID } from "node:crypto";
import type { OpeningBalanceInput } from "@workspace/api-zod";
import { isGroup, nextVoucherNumber } from "./accounting-rules";
import { postJournalEntry, validateJournalLines } from "./approval-links";
import { resolveFinanceMappings } from "./finance-account-mappings";

export type OpeningClient = { query: (sql: string, values?: any[]) => Promise<{ rows: any[] }> };
export const openingError = (message: string, statusCode = 400): never => {
  throw Object.assign(new Error(message), { statusCode });
};
export function openingDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-") ||
      !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    return openingError("Enter a valid calendar date (November has only 30 days).");
  }
  return value;
}
export function openingFils(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 99999999999.999 ||
      !/^\d+(?:\.\d{1,3})?$/.test(String(value))) {
    return openingError("BHD amounts must be non-negative, finite, and have at most 3 decimal places.");
  }
  return Math.round(value * 1000);
}
const text = (value: unknown, label: string, max: number, required = false): string => {
  if (value != null && typeof value !== "string") return openingError(`${label} must be text.`);
  const result = String(value ?? "").trim();
  if ((required && !result) || result.length > max) return openingError(`${label} ${required ? "is required and " : ""}must be ${max} characters or fewer.`);
  return result;
};
export function eligibleOpeningAccount(account: any, accounts: any[], branch: string, type?: string): boolean {
  return Boolean(account && account.status === "Active" && !isGroup(account, accounts) &&
    [branch, "All Branches"].includes(account.branch) && (!type || account.type === type));
}
export async function openingControlIds(client: OpeningClient, branch: string): Promise<Set<string>> {
  const stored = (await client.query("SELECT value FROM company_settings WHERE key='finance_account_mappings'")).rows[0]?.value ?? {};
  const mapping = resolveFinanceMappings(typeof stored === "string" ? JSON.parse(stored) : stored, branch);
  const existing = (await client.query(`SELECT DISTINCT control_account_id FROM opening_balance_batches
    WHERE branch=$1 AND kind IN ('vendor','customer') AND status NOT IN ('Rejected','Returned')`, [branch])).rows;
  return new Set([mapping.accountsPayable, mapping.accountsReceivable, ...existing.map(r => r.control_account_id)].filter(Boolean).map(String));
}
export async function validateOpeningInput(client: OpeningClient, input: OpeningBalanceInput) {
  const branch = text(input.branch, "Branch", 100, true);
  if (!(await client.query("SELECT name FROM branches WHERE name=$1 AND status='Active'", [branch])).rows.length) {
    return openingError("Select an active branch. Division is a separate field.");
  }
  if (!["vendor", "customer", "gl"].includes(input.kind)) return openingError("Unknown opening-balance type.");
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 200) return openingError("Enter between 1 and 200 opening-balance rows.");
  const accounts = (await client.query("SELECT * FROM accounts ORDER BY code")).rows;
  const offset = accounts.find(a => a.id === input.offsetAccountId);
  if (!eligibleOpeningAccount(offset, accounts, branch, "Equity")) return openingError("Select an active Equity posting account as the opening-balance offset.");
  const control = accounts.find(a => a.id === input.controlAccountId);
  if (input.kind !== "gl" && !eligibleOpeningAccount(control, accounts, branch, input.kind === "vendor" ? "Liabilities" : "Assets")) {
    return openingError(`Select an active ${input.kind === "vendor" ? "Liabilities" : "Assets"} posting account for the ${input.kind} control.`);
  }
  if (input.kind !== "gl" && (await client.query(`SELECT 1 FROM opening_balance_lines l
      JOIN opening_balance_batches b ON b.id=l.batch_id
      WHERE b.kind='gl' AND b.branch=$1 AND b.status='Posted' AND l.ledger_account_id=$2 LIMIT 1`,
    [branch, control.id])).rows.length) return openingError("This control account already has a posted GL opening. Do not add its vendor/customer total again.", 409);
  const controls = await openingControlIds(client, branch);
  const parties = input.kind === "gl" ? accounts :
    (await client.query(input.kind === "vendor" ? "SELECT * FROM vendors WHERE status='Active'" : "SELECT * FROM customers WHERE status='Active'")).rows;
  const keys = new Set<string>();
  const lines = input.lines.map((line, index) => {
    const date = openingDate(line.date);
    const division = text(line.division, `Row ${index + 1} division`, 100, true);
    const entity = parties.find(p => p.id === line.entityId);
    if (!entity) return openingError(`Row ${index + 1}: select an active ${input.kind === "gl" ? "account" : input.kind}.`);
    if (input.kind === "gl" && !eligibleOpeningAccount(entity, accounts, branch)) return openingError(`Row ${index + 1}: account is not an active branch-compatible posting account.`);
    if (input.kind === "gl" && controls.has(String(entity.id))) return openingError(`Row ${index + 1}: enter AP/AR control balances through Vendor/Customer Opening Balance, not again in GL.`);
    const ledgerAccountId = input.kind === "gl" ? entity.id : control.id;
    if (ledgerAccountId === offset.id) return openingError(`Row ${index + 1}: the opening account and offset account must differ.`);
    const debit = openingFils(line.debit);
    const credit = openingFils(line.credit);
    if ((debit > 0) === (credit > 0)) return openingError(`Row ${index + 1}: enter either Forward Debit or Forward Credit, not both or neither.`);
    const transactionNo = text(line.transactionNo, `Row ${index + 1} Trans#`, 100, true);
    const reference = text(line.reference, "Reference", 200);
    const description = text(line.description, "Description", 1000);
    const dedupKey = createHash("sha256").update(JSON.stringify([
      input.kind, branch, date, division.toLowerCase(), entity.id, transactionNo.toLowerCase(), reference.toLowerCase(),
    ])).digest("hex");
    if (keys.has(dedupKey)) return openingError(`Row ${index + 1}: duplicate opening-balance identity in this batch.`);
    keys.add(dedupKey);
    return {
      date, division, entityId: entity.id, accountCode: entity.code || entity.id, accountName: entity.name,
      ledgerAccountId, transactionNo, reference, description, debit: debit / 1000, credit: credit / 1000, dedupKey,
    };
  });
  if ((await client.query("SELECT 1 FROM opening_balance_lines WHERE posted=true AND dedup_key=ANY($1::text[]) LIMIT 1", [[...keys]])).rows.length) {
    return openingError("An opening balance with the same entity, branch, division, date, Trans# and reference is already posted.", 409);
  }
  for (const side of ["debit", "credit"] as const) {
    let total = 0;
    for (const line of lines) {
      total += openingFils(line[side]);
      if (total > 99999999999999) return openingError("Batch totals exceed the supported BHD range. Split this opening batch.");
    }
  }
  return { kind: input.kind, branch, offsetAccountId: offset.id, controlAccountId: input.kind === "gl" ? null : control.id, lines };
}
export async function loadOpeningBatch(client: OpeningClient, id: string) {
  const batch = (await client.query("SELECT * FROM opening_balance_batches WHERE id=$1", [id])).rows[0];
  if (!batch) return openingError("Opening-balance batch not found.", 404);
  const lines = (await client.query(`SELECT l.*,l.date::text AS date,j.no AS journal_no
    FROM opening_balance_lines l LEFT JOIN journal_entries j ON j.id=l.journal_id
    WHERE l.batch_id=$1 ORDER BY l.date,l.transaction_no,l.id`, [id])).rows;
  const settlements = (await client.query(`SELECT s.*,s.date::text AS date,j.no AS journal_no FROM opening_balance_settlements s
    JOIN opening_balance_lines l ON l.id=s.line_id LEFT JOIN journal_entries j ON j.id=s.journal_id
    WHERE l.batch_id=$1 ORDER BY s.created_at`, [id])).rows;
  return {
    id: batch.id, kind: batch.kind, branch: batch.branch,
    controlAccountId: batch.control_account_id, offsetAccountId: batch.offset_account_id,
    status: batch.status, createdById: batch.created_by_id, createdBy: batch.created_by,
    comment: batch.comment, history: batch.history ?? [],
    lines: lines.map(l => {
      const settledAmount = settlements.filter(s => s.line_id === l.id && s.status === "Posted").reduce((n, s) => n + Number(s.amount), 0);
      return { id: l.id, date: String(l.date).slice(0, 10), division: l.division, entityId: l.entity_id,
        accountCode: l.account_code, accountName: l.account_name, ledgerAccountId: l.ledger_account_id,
        transactionNo: l.transaction_no, reference: l.reference, description: l.description,
        debit: Number(l.debit), credit: Number(l.credit), settledAmount: Math.round(settledAmount * 1000) / 1000,
        outstandingAmount: Math.max(0, Math.round((Math.abs(Number(l.debit) - Number(l.credit)) - settledAmount) * 1000) / 1000),
        journalId: l.journal_id, journalNo: l.journal_no ?? null };
    }),
    settlements: settlements.map(s => ({ id: s.id, lineId: s.line_id, date: String(s.date).slice(0, 10),
      amount: Number(s.amount), cashAccountId: s.cash_account_id, reference: s.reference, status: s.status,
      createdById: s.created_by_id, createdBy: s.created_by, journalId: s.journal_id,
      journalNo: s.journal_no ?? null, comment: s.comment })),
  };
}
async function journal(
  client: OpeningClient,
  no: string,
  date: string,
  branch: string,
  lines: any[],
  description: string,
  actor: { id: string; name: string },
  voucherType = "JV",
) {
  const accounts = (await client.query("SELECT * FROM accounts FOR UPDATE")).rows;
  const checked = validateJournalLines(lines, accounts);
  if (!checked.ok) return openingError(checked.error);
  const id = randomUUID();
  await client.query(`INSERT INTO journal_entries (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
    VALUES ($1,$2,$3,$4,$5,$2,$6,'Approved',$7,$8::jsonb,$9::jsonb)`,
  [id, no, date, branch, voucherType, description, actor.name, JSON.stringify(lines),
    JSON.stringify([{ action: "Opening balance approved", by: actor.name, actorId: actor.id, date: new Date().toISOString() }])]);
  await postJournalEntry(client, id, actor);
  return id;
}
export async function applyOpeningDecision(client: OpeningClient, id: string, status: string, actor: { id: string; name: string }, comment: string) {
  const raw = (await client.query("SELECT * FROM opening_balance_batches WHERE id=$1 FOR UPDATE", [id])).rows[0];
  if (!raw || raw.status !== "Pending") return openingError("Only a pending opening-balance batch can be decided.", 409);
  if (raw.created_by_id === actor.id) return openingError("The opening-balance creator cannot approve or decide their own batch.", 403);
  if (status === "Approved") {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`opening-balances:${raw.branch}`]);
    const loaded = await loadOpeningBatch(client, id);
    const valid = await validateOpeningInput(client, loaded);
    const groups = new Map<string, any[]>();
    for (const line of valid.lines) groups.set(line.date, [...(groups.get(line.date) ?? []), line]);
    const voucherType = valid.kind === "vendor" ? "PV" : valid.kind === "customer" ? "RV" : "JV";
    for (const [date, rows] of groups) {
      const net = rows.reduce((n, l) => n + openingFils(l.debit) - openingFils(l.credit), 0);
      const lines = rows.map(l => ({ accountId: l.ledgerAccountId, debit: l.debit, credit: l.credit, branch: valid.branch,
        division: l.division, description: [l.transactionNo, l.reference, l.description].filter(Boolean).join(" · ") }));
      if (net) lines.push({ accountId: valid.offsetAccountId, debit: net < 0 ? -net / 1000 : 0, credit: net > 0 ? net / 1000 : 0,
        branch: valid.branch, division: "", description: "Opening-balance equity offset (explicitly selected)" });
      const no = await nextVoucherNumber(client, voucherType, date);
      const journalId = await journal(client, no, date, valid.branch, lines,
        `${valid.kind === "gl" ? "GL" : valid.kind} opening balances`, actor, voucherType);
      await client.query("UPDATE opening_balance_lines SET posted=true,journal_id=$1 WHERE batch_id=$2 AND date=$3", [journalId, id, date]);
    }
  }
  const next = status === "Approved" ? "Posted" : status;
  await client.query(`UPDATE opening_balance_batches SET status=$1,comment=$2,updated_at=NOW(),
    history=history||$3::jsonb WHERE id=$4`,
  [next, comment, JSON.stringify([{ action: next, by: actor.name, at: new Date().toISOString(), comment }]), id]);
}
export async function applyOpeningSettlementDecision(client: OpeningClient, id: string, status: string, actor: { id: string; name: string }, comment: string) {
  const settlement = (await client.query(`SELECT s.*, s.date::text AS date, l.batch_id FROM opening_balance_settlements s
    JOIN opening_balance_lines l ON l.id=s.line_id WHERE s.id=$1 FOR UPDATE OF s`, [id])).rows[0];
  if (!settlement || settlement.status !== "Pending") return openingError("Only pending opening settlements can be decided.", 409);
  if (settlement.created_by_id === actor.id) return openingError("The settlement creator cannot decide their own settlement.", 403);
  const batch = (await client.query("SELECT * FROM opening_balance_batches WHERE id=$1 FOR UPDATE", [settlement.batch_id])).rows[0];
  if (batch.status !== "Posted") return openingError("The opening batch must be posted before settlement.", 409);
  const line = (await client.query("SELECT * FROM opening_balance_lines WHERE id=$1 FOR UPDATE", [settlement.line_id])).rows[0];
  let journalId = null;
  if (status === "Approved") {
    const loaded = await loadOpeningBatch(client, batch.id);
    const row = loaded.lines.find(l => l.id === line.id)!;
    if (Number(settlement.amount) > row.outstandingAmount + 0.0005) return openingError("Settlement exceeds the remaining opening balance.", 409);
    const accounts = (await client.query("SELECT * FROM accounts FOR UPDATE")).rows;
    const cash = accounts.find(a => a.id === settlement.cash_account_id);
    if (!eligibleOpeningAccount(cash, accounts, batch.branch, "Assets") || cash.id === line.ledger_account_id) {
      return openingError("Select a different active cash/bank Assets posting account for this branch.");
    }
    const amount = Number(settlement.amount);
    const debitOpening = Number(line.credit) > 0;
    const lines = [
      { accountId: line.ledger_account_id, debit: debitOpening ? amount : 0, credit: debitOpening ? 0 : amount, branch: batch.branch, description: settlement.reference, division: line.division },
      { accountId: cash.id, debit: debitOpening ? 0 : amount, credit: debitOpening ? amount : 0, branch: batch.branch, description: settlement.reference, division: line.division },
    ];
    const voucherType = batch.kind === "vendor" ? "PV" : "RV";
    const date = String(settlement.date).slice(0, 10);
    const no = await nextVoucherNumber(client, voucherType, date);
    journalId = await journal(client, no, date, batch.branch, lines,
      `${batch.kind} opening settlement ${line.transaction_no}`, actor, voucherType);
  }
  await client.query("UPDATE opening_balance_settlements SET status=$1,comment=$2,journal_id=$3 WHERE id=$4",
    [status === "Approved" ? "Posted" : status, comment, journalId, id]);
}
/** Separate opening documents: never fabricate supplier/customer invoices. */
export async function openingSubledger(client: OpeningClient, kind: "vendor" | "customer", visible: (branch: string) => boolean) {
  const rows = (await client.query(`SELECT l.*,l.date::text AS date,b.no AS batch_no,b.branch,b.kind,j.no AS journal_no
    FROM opening_balance_lines l
    JOIN opening_balance_batches b ON b.id=l.batch_id
    LEFT JOIN journal_entries j ON j.id=l.journal_id
    WHERE b.kind=$1 AND b.status='Posted' AND l.posted=true ORDER BY l.date,l.transaction_no`, [kind])).rows.filter(l => visible(l.branch));
  const settlements = (await client.query("SELECT line_id,SUM(amount) AS amount FROM opening_balance_settlements WHERE status='Posted' GROUP BY line_id")).rows;
  return rows.map(l => {
    const settled = Number(settlements.find(s => s.line_id === l.id)?.amount ?? 0);
    const sign = kind === "vendor" ? Number(l.credit) - Number(l.debit) : Number(l.debit) - Number(l.credit);
    const remaining = Math.max(0, Math.round((Math.abs(sign) - settled) * 1000) / 1000);
    return { id: l.id, batchId: l.batch_id, batchNo: l.batch_no, branch: l.branch, division: l.division,
      entityId: l.entity_id,
      code: l.account_code, name: l.account_name, date: String(l.date).slice(0, 10), transactionNo: l.transaction_no,
      reference: l.reference, description: l.description, debit: Number(l.debit), credit: Number(l.credit),
      settledAmount: settled, outstandingAmount: remaining, netBalance: sign >= 0 ? remaining : -remaining,
      ledgerAccountId: l.ledger_account_id, journalId: l.journal_id, journalNo: l.journal_no ?? null };
  });
}
