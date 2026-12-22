import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import {
  CreateOpeningBalanceBatchBody, UpdateOpeningBalanceBatchBody,
  DecideOpeningBalanceBatchBody, CreateOpeningBalanceSettlementBody, DecideOpeningBalanceSettlementBody,
  GetOpeningBalanceWorkspaceResponse, CreateOpeningBalanceBatchResponse,
} from "@workspace/api-zod";
import { canApproveJournal, isGroup } from "../lib/accounting-rules";
import { recordBranchesForOutlets } from "../lib/outlets";
import { decideApproval, submitForApprovalInTransaction } from "../lib/approval-links";
import { eligibleOpeningAccount, loadOpeningBatch, openingControlIds, openingDate, openingError, openingFils, validateOpeningInput, type OpeningClient } from "../lib/opening-balances";

const router = Router();
function allowed(req: Request, branch: string) {
  const staff = req.staff;
  return Boolean(staff && (staff.role === "Super Admin" || staff.branch === "All Branches" ||
    recordBranchesForOutlets(staff.outlets?.length ? staff.outlets : [staff.branch]).includes(branch)));
}
function scope(req: Request, branch: string) {
  if (!allowed(req, branch)) openingError("You can only access opening balances for your assigned branches.", 403);
}
async function batchFor(req: Request, client: OpeningClient, id: string, lock = false) {
  const row = (await client.query(`SELECT * FROM opening_balance_batches WHERE id=$1${lock ? " FOR UPDATE" : ""}`, [id])).rows[0];
  if (!row) return openingError("Opening-balance batch not found.", 404);
  scope(req, row.branch);
  return row;
}
function handleError(req: Request, res: Response, error: any) {
  const status = error?.statusCode ?? (error?.code === "23505" ? 409 : error?.code === "42P01" ? 503 : 500);
  if (status >= 500) req.log.error({ err: error }, "Opening balance request failed");
  res.status(status).json({ error: status === 503 ? "Opening-balance database tables are not installed yet." :
    error?.code === "23505" ? "This opening balance or transaction number is already posted." :
    status === 500 ? "Opening balances could not be processed. Please try again." : error.message });
}
async function tx(req: Request, res: Response, action: (client: OpeningClient) => Promise<any>, status = 200): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    if (status === 204) res.sendStatus(204);
    else res.status(status).json(result);
  } catch (error) {
    await client.query("ROLLBACK");
    handleError(req, res, error);
  } finally { client.release(); }
}
function parse<T>(schema: { safeParse: (value: unknown) => any }, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return openingError(parsed.error.issues.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  return parsed.data as T;
}
router.get("/finance/opening-balances", async (req, res): Promise<void> => {
  try {
    const client: OpeningClient = pool;
    const batchRows = (await client.query("SELECT id,branch FROM opening_balance_batches ORDER BY created_at DESC")).rows.filter(b => allowed(req, b.branch));
    const batches = [];
    for (const batch of batchRows) batches.push(await loadOpeningBatch(client, batch.id));
    const allAccounts = (await client.query("SELECT * FROM accounts ORDER BY code,name")).rows;
    const branches = (await client.query("SELECT name FROM branches WHERE status='Active' ORDER BY name")).rows.map(b => b.name).filter(b => allowed(req, b));
    const controlIds = new Set<string>();
    for (const branch of branches) for (const id of await openingControlIds(client, branch)) controlIds.add(id);
    const accounts = allAccounts.filter(a => a.status === "Active" && !isGroup(a, allAccounts) &&
      (a.branch === "All Branches" || branches.includes(a.branch))).map(a => ({
      id: a.id, code: a.code, name: a.name, type: a.type, branch: a.branch, isControl: controlIds.has(a.id),
    }));
    const vendors = (await client.query("SELECT id,name FROM vendors WHERE status='Active' ORDER BY name")).rows.map(v => ({ ...v, code: v.id }));
    const customers = (await client.query("SELECT id,name FROM customers WHERE status='Active' ORDER BY name")).rows.map(c => ({ ...c, code: c.id }));
    res.json(GetOpeningBalanceWorkspaceResponse.parse({ batches, accounts, vendors, customers, branches,
      staffId: req.staff!.id, canApprove: canApproveJournal(req.staff) }));
  } catch (error) { handleError(req, res, error); }
});
async function save(req: Request, res: Response, id?: string): Promise<void> {
  await tx(req, res, async client => {
    const input = parse<Parameters<typeof validateOpeningInput>[1]>(id ? UpdateOpeningBalanceBatchBody : CreateOpeningBalanceBatchBody, req.body);
    scope(req, input.branch);
    if (id) {
      const existing = await batchFor(req, client, id, true);
      if (!["Draft", "Returned"].includes(existing.status)) return openingError("Only Draft or Returned batches can be edited.", 409);
      if (existing.created_by_id !== req.staff!.id) return openingError("Only the batch creator can edit this draft.", 403);
    }
    const valid = await validateOpeningInput(client, input);
    const batchId = id ?? randomUUID();
    if (!id) await client.query(`INSERT INTO opening_balance_batches
      (id,no,kind,branch,control_account_id,offset_account_id,created_by_id,created_by,history)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [batchId, `OB-${new Date().getUTCFullYear()}-${batchId}`, valid.kind, valid.branch, valid.controlAccountId, valid.offsetAccountId,
      req.staff!.id, req.staff!.name, JSON.stringify([{ action: "Draft created", by: req.staff!.name, at: new Date().toISOString() }])]);
    else {
      await client.query(`UPDATE opening_balance_batches SET kind=$1,branch=$2,control_account_id=$3,offset_account_id=$4,
        updated_at=NOW(),history=history||$6::jsonb WHERE id=$5`,
      [valid.kind, valid.branch, valid.controlAccountId, valid.offsetAccountId, batchId,
        JSON.stringify([{ action: "Draft edited", by: req.staff!.name, at: new Date().toISOString() }])]);
      await client.query("DELETE FROM opening_balance_lines WHERE batch_id=$1", [batchId]);
    }
    for (const line of valid.lines) await client.query(`INSERT INTO opening_balance_lines
      (id,batch_id,date,division,entity_id,account_code,account_name,ledger_account_id,transaction_no,reference,description,debit,credit,dedup_key)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [randomUUID(), batchId, line.date, line.division, line.entityId, line.accountCode, line.accountName, line.ledgerAccountId,
      line.transactionNo, line.reference, line.description, line.debit.toFixed(3), line.credit.toFixed(3), line.dedupKey]);
    return CreateOpeningBalanceBatchResponse.parse(await loadOpeningBatch(client, batchId));
  }, id ? 200 : 201);
}
router.post("/finance/opening-balances", (req, res) => save(req, res));
router.patch("/finance/opening-balances/:id", (req, res) => save(req, res, String(req.params.id)));
router.delete("/finance/opening-balances/:id", async (req, res): Promise<void> => {
  await tx(req, res, async client => {
    const id = String(req.params.id);
    const batch = await batchFor(req, client, id, true);
    if (!["Draft", "Returned", "Rejected"].includes(batch.status)) return openingError("Pending and posted batches cannot be deleted.", 409);
    if (batch.created_by_id !== req.staff!.id) return openingError("Only the batch creator can delete this unposted batch.", 403);
    await client.query("DELETE FROM approvals WHERE source_type='opening_balance' AND source_id=$1", [id]);
    await client.query("DELETE FROM opening_balance_batches WHERE id=$1", [id]);
  }, 204);
});
router.post("/finance/opening-balances/:id/submit", async (req, res): Promise<void> => {
  await tx(req, res, async client => {
    const id = String(req.params.id);
    const batch = await batchFor(req, client, id, true);
    if (!["Draft", "Returned"].includes(batch.status)) return openingError("Only Draft or Returned batches can be submitted.", 409);
    if (batch.created_by_id !== req.staff!.id) return openingError("Only the batch creator can submit this batch.", 403);
    const current = await loadOpeningBatch(client, id);
    await validateOpeningInput(client, current);
    await submitForApprovalInTransaction(client, { type: "Opening Balance", sourceType: "opening_balance", sourceId: id,
      sourceNo: `${current.kind === "vendor" ? "Supplier" : current.kind === "customer" ? "Customer" : "GL"} opening · ${current.branch}`,
      sourcePath: `/finance/opening-balances?batch=${id}`,
      submittedById: req.staff!.id, submittedBy: req.staff!.name,
      amount: current.lines.reduce((n, l) => n + l.debit + l.credit, 0),
      description: `${batch.kind} opening balances · ${batch.branch}` });
    return loadOpeningBatch(client, id);
  });
});
router.post("/finance/opening-balances/:id/decision", async (req, res): Promise<void> => {
  try {
    if (!canApproveJournal(req.staff)) return openingError("Accounts & Finance approval access is required.", 403);
    const decision = parse<{ status: "Approved" | "Rejected" | "Returned"; comment?: string }>(DecideOpeningBalanceBatchBody, req.body);
    const id = String(req.params.id);
    await batchFor(req, pool, id);
    const approval = (await pool.query("SELECT id FROM approvals WHERE source_type='opening_balance' AND source_id=$1", [id])).rows[0];
    if (!approval) return openingError("Submit this batch for approval first.", 409);
    await decideApproval(approval.id, decision.status, decision.comment ?? "", { id: req.staff!.id, name: req.staff!.name, canApproveOwnJournal: true });
    res.json(await loadOpeningBatch(pool, id));
  } catch (error) { handleError(req, res, error); }
});
router.post("/finance/opening-balances/:id/settlements", async (req, res): Promise<void> => {
  await tx(req, res, async client => {
    const id = String(req.params.id);
    const batch = await batchFor(req, client, id, true);
    if (batch.status !== "Posted" || batch.kind === "gl") return openingError("Only posted vendor/customer balances can be settled.", 409);
    const input = parse<{ lineId: string; date: string; amount: number; cashAccountId: string; reference: string }>(CreateOpeningBalanceSettlementBody, req.body);
    const date = openingDate(input.date);
    const amount = openingFils(input.amount);
    const reference = input.reference.trim();
    if (!amount || !reference) return openingError("A positive BHD amount and reference are required.");
    const loaded = await loadOpeningBatch(client, id);
    const line = loaded.lines.find(l => l.id === input.lineId);
    if (!line) return openingError("Opening row not found in this batch.", 404);
    const reserved = loaded.settlements.filter(s => s.lineId === line.id && s.status === "Pending").reduce((n, s) => n + s.amount, 0);
    if (amount > openingFils(line.outstandingAmount) - openingFils(Math.round(reserved * 1000) / 1000)) return openingError("Amount exceeds the remaining balance after pending settlements.", 409);
    if (date < line.date) return openingError("Settlement date cannot precede the opening-balance date.");
    const accounts = (await client.query("SELECT * FROM accounts")).rows;
    const cash = accounts.find(a => a.id === input.cashAccountId);
    if (!eligibleOpeningAccount(cash, accounts, batch.branch, "Assets") || cash.id === line.ledgerAccountId) return openingError("Select a different active cash/bank Assets posting account.");
    const settlementId = randomUUID();
    await client.query(`INSERT INTO opening_balance_settlements (id,line_id,date,amount,cash_account_id,reference,created_by_id,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [settlementId, line.id, date, (amount / 1000).toFixed(3), cash.id, reference, req.staff!.id, req.staff!.name]);
    await submitForApprovalInTransaction(client, { type: "Opening Balance Settlement", sourceType: "opening_balance_settlement",
      sourceId: settlementId, sourceNo: input.reference, sourcePath: `/finance/opening-balances?batch=${id}`,
      submittedById: req.staff!.id, submittedBy: req.staff!.name, amount: amount / 1000,
      description: `Settle ${batch.kind} opening ${line.transactionNo} · ${batch.branch}` });
    return loadOpeningBatch(client, id);
  }, 201);
});
router.post("/finance/opening-balances/settlements/:settlementId/decision", async (req, res): Promise<void> => {
  try {
    if (!canApproveJournal(req.staff)) return openingError("Accounts & Finance approval access is required.", 403);
    const input = parse<{ status: "Approved" | "Rejected" | "Returned"; comment?: string }>(DecideOpeningBalanceSettlementBody, req.body);
    const id = String(req.params.settlementId);
    const settlement = (await pool.query(`SELECT l.batch_id FROM opening_balance_settlements s JOIN opening_balance_lines l ON l.id=s.line_id WHERE s.id=$1`, [id])).rows[0];
    if (!settlement) return openingError("Settlement not found.", 404);
    await batchFor(req, pool, settlement.batch_id);
    const approval = (await pool.query("SELECT id FROM approvals WHERE source_type='opening_balance_settlement' AND source_id=$1", [id])).rows[0];
    if (!approval) return openingError("Settlement approval not found.", 404);
    await decideApproval(approval.id, input.status, input.comment ?? "", { id: req.staff!.id, name: req.staff!.name, canApproveOwnJournal: true });
    res.json(await loadOpeningBatch(pool, settlement.batch_id));
  } catch (error) { handleError(req, res, error); }
});
export default router;
