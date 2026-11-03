import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { pool } from "@workspace/db";
import {
  GetProcurementWorkspaceQueryParams, GetProcurementWorkspaceResponse,
  CreatePurchaseCreditBody, CreatePurchaseCreditResponse,
  UpdatePurchaseCreditBody, UpdatePurchaseCreditParams, UpdatePurchaseCreditResponse,
  ChangePurchaseCreditStatusBody, ChangePurchaseCreditStatusParams, ChangePurchaseCreditStatusResponse,
} from "@workspace/api-zod";
import {
  canConfirmPurchaseCredit, creditSelect, globalPurchaseScope, loadPurchaseWorkspace,
  purchaseBranchAllowed, purchasePageAllowed, serializePurchaseCredit,
} from "../lib/purchase-workspace";
import { creditAmounts, money, normalizedName, reverseInvoiceJournal } from "../lib/purchase-credit-policy";
import { createFinancePostingEvent, type FinancePostingClient } from "../lib/finance-posting";

const router = Router();
type CreditClient = FinancePostingClient & { release: () => void };
const fail = (message: string, statusCode = 409): never => { throw Object.assign(new Error(message), { statusCode }); };
function respondError(req: Request, res: Response, error: any) {
  const status = error?.statusCode ?? (error?.code === "23505" ? 409 : 500);
  if (status === 500) req.log.error({ err: error }, "Purchase workflow failed");
  res.status(status).json({ error: status === 500 ? "Purchase data could not be processed. Please try again."
    : error?.code === "23505" ? "This goods-return note already has a confirmed supplier credit." : error.message });
}
function requireCreditAccess(req: Request) {
  if (!req.staff) fail("Sign in to continue.", 401);
  if (!purchasePageAllowed(req.staff!, "purchase-returns")) fail("Purchase Return access is required.", 403);
  return req.staff!;
}
const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date)
  && Number.isFinite(Date.parse(`${date}T00:00:00Z`))
  && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;

async function buildSnapshot(client: any, req: Request, input: any, confirming: boolean, excludeId?: string) {
  const staff = requireCreditAccess(req);
  if (!validDate(input.date) || !String(input.reason).trim()) fail("Enter a valid date and return reason.", 400);
  const invoice = (await client.query("SELECT * FROM purchase_entries WHERE id=$1 FOR UPDATE", [input.sourceInvoiceId])).rows[0];
  if (!invoice) fail("Source invoice was not found.", 404);
  const order = (await client.query("SELECT * FROM purchase_orders WHERE id=$1 FOR UPDATE", [input.purchaseOrderId])).rows[0];
  if (!order || !purchaseBranchAllowed(staff, order.branch)) fail("The linked LPO is not available in your outlet scope.", 403);
  if (invoice.branch && invoice.branch !== order.branch) fail("The invoice and LPO must belong to the same outlet.");
  if (!globalPurchaseScope(staff) && invoice.branch) {
    if (!purchaseBranchAllowed(staff, invoice.branch)) fail("The invoice is outside your outlet scope.", 403);
  } else if (!globalPurchaseScope(staff)) {
    const mapped = await client.query(`SELECT id FROM purchase_returns WHERE source_invoice_id=$1 AND branch=$2 LIMIT 1`,
      [invoice.id, order.branch]);
    if (!mapped.rows.length) fail("This legacy invoice has no outlet assignment. A staff member with all-outlet access must explicitly link it first.", 403);
  }
  if (!["Received", "Paid"].includes(invoice.status)) fail("Only Received or Paid invoices can have supplier credits.");
  if (order.status !== "Received") fail("Link a Received LPO before recording a supplier credit.");
  const vendor = order.vendor_id
    ? (await client.query("SELECT id,name FROM vendors WHERE id=$1", [order.vendor_id])).rows[0] : null;
  if (normalizedName(invoice.vendor) !== normalizedName(order.vendor_name)
    && (!vendor || normalizedName(invoice.vendor) !== normalizedName(vendor.name))) {
    fail("The invoice and LPO must belong to the same supplier.");
  }
  if (input.date < String(invoice.date) || input.date < String(order.date)) fail("The credit date cannot precede its invoice or LPO.");
  if (confirming && input.date > new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bahrain" })) {
    fail("Future-dated credits must remain in Draft until their credit date.");
  }
  if (input.receiptReturnId) {
    const goods = (await client.query(`SELECT r.*,g.po_ref FROM goods_receiving_returns r
      JOIN goods_receiving g ON g.id=r.source_grn_id WHERE r.id=$1 FOR UPDATE OF r`, [input.receiptReturnId])).rows[0];
    if (!goods || !purchaseBranchAllowed(staff, goods.branch) || goods.branch !== order.branch
      || ![invoice.vendor, order.vendor_name, vendor?.name].some(name => normalizedName(name) === normalizedName(goods.vendor))) {
      fail("The supporting GRN return must belong to this supplier and LPO outlet.");
    }
    if (goods.po_ref && ![String(order.id), String(order.no)].includes(String(goods.po_ref))) {
      fail("The supporting goods-return note refers to a different LPO.");
    }
    if (input.date < String(goods.date)) fail("Credit date cannot precede the supporting goods-return note.");
    if (!Array.isArray(goods.lines) || !goods.lines.some((l: any) => normalizedName(l.item) === normalizedName(invoice.item))) {
      fail("The supporting goods-return note must contain the invoiced item.");
    }
    const used = await client.query(`SELECT id FROM purchase_returns
      WHERE receipt_return_id=$1 AND status='Confirmed' AND ($2::text IS NULL OR id<>$2)`,
    [input.receiptReturnId, excludeId ?? null]);
    if (used.rows.length) fail("That goods-return note already has a confirmed financial credit.");
  }
  const confirmed = (await client.query(`SELECT * FROM purchase_returns
    WHERE source_invoice_id=$1 AND status='Confirmed' AND ($2::text IS NULL OR id<>$2)`,
  [invoice.id, excludeId ?? null])).rows;
  const amounts = creditAmounts(invoice, input.quantity, confirmed);
  if (confirming) {
    if (money(Number(invoice.quantity) * Number(invoice.unit_price)) > Number(order.total) + 0.0005) {
      fail("Invoice goods value before VAT exceeds the linked LPO goods value. Reconcile the source documents before confirming this credit; the draft is retained.");
    }
    const credited = (await client.query(`SELECT COALESCE(SUM(net_amount),0) AS total FROM purchase_returns
      WHERE purchase_order_id=$1 AND status='Confirmed' AND ($2::text IS NULL OR id<>$2)`,
    [order.id, excludeId ?? null])).rows[0];
    if (money(Number(credited.total) + amounts.net) > Number(order.total) + 0.0005) {
      fail("Confirmed goods credits would exceed this LPO's goods value before VAT.");
    }
  }
  return {
    invoice, order, amounts,
    vendorId: order.vendor_id ?? vendor?.id ?? null,
    values: [input.date, invoice.id, invoice.invoice_no || invoice.no, order.id, order.no, input.receiptReturnId ?? null,
      order.vendor_id ?? vendor?.id ?? null, invoice.vendor, order.branch, invoice.item, input.quantity, invoice.unit_price,
      invoice.vat, amounts.net.toFixed(3), amounts.vat.toFixed(3), amounts.total.toFixed(3),
      input.reason.trim(), (input.notes ?? "").trim()],
  };
}

router.get("/procurement/workspace", async (req, res): Promise<void> => {
  const parsed = GetProcurementWorkspaceQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Choose a valid purchase view." }); return; }
  if (!req.staff || !purchasePageAllowed(req.staff, parsed.data.view)) {
    res.status(403).json({ error: "You do not have access to this purchase page." }); return;
  }
  try {
    res.json(GetProcurementWorkspaceResponse.parse(await loadPurchaseWorkspace(req.staff, parsed.data.view)));
  } catch (error) { respondError(req, res, error); }
});

router.post("/procurement/purchase-returns", async (req, res): Promise<void> => {
  const body = CreatePurchaseCreditBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Check the invoice, LPO, date, positive quantity and return reason." }); return; }
  let client: CreditClient | undefined;
  try {
    const staff = requireCreditAccess(req);
    client = await pool.connect();
    await client.query("BEGIN");
    const snapshot = await buildSnapshot(client, req, body.data, false);
    const id = randomUUID();
    const sequence = (await client.query("SELECT nextval('purchase_return_numbers') AS no")).rows[0].no;
    const no = `PR-${body.data.date.slice(0, 4)}-${String(sequence).padStart(5, "0")}`;
    await client.query(`INSERT INTO purchase_returns
      (date,source_invoice_id,source_invoice_no,purchase_order_id,purchase_order_no,receipt_return_id,
       vendor_id,vendor_name,branch,item,quantity,unit_price,vat_rate,net_amount,vat_amount,total,reason,notes,id,no,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
    [...snapshot.values, id, no, staff.name]);
    const result = CreatePurchaseCreditResponse.parse(serializePurchaseCredit((await client.query(`${creditSelect} WHERE c.id=$1`, [id])).rows[0]));
    await client.query("COMMIT");
    res.status(201).json(result);
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => undefined);
    respondError(req, res, error);
  } finally { client?.release(); }
});

router.put("/procurement/purchase-returns/:id", async (req, res): Promise<void> => {
  const body = UpdatePurchaseCreditBody.safeParse(req.body);
  const params = UpdatePurchaseCreditParams.safeParse(req.params);
  if (!body.success || !params.success || body.data.version == null) {
    res.status(400).json({ error: "Valid draft details and the current version are required." }); return;
  }
  let client: CreditClient | undefined;
  try {
    const staff = requireCreditAccess(req);
    client = await pool.connect();
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM purchase_returns WHERE id=$1 FOR UPDATE", [params.data.id])).rows[0];
    if (!row || !purchaseBranchAllowed(staff, row.branch)) fail("Return not found in your outlet scope.", 404);
    if (row.status !== "Draft") fail("Only Draft purchase returns can be edited.");
    if (row.version !== body.data.version) fail("This draft changed in another session. Refresh and reopen it.");
    const snapshot = await buildSnapshot(client, req, body.data, false, row.id);
    await client.query(`UPDATE purchase_returns SET
      date=$1,source_invoice_id=$2,source_invoice_no=$3,purchase_order_id=$4,purchase_order_no=$5,receipt_return_id=$6,
      vendor_id=$7,vendor_name=$8,branch=$9,item=$10,quantity=$11,unit_price=$12,vat_rate=$13,net_amount=$14,
      vat_amount=$15,total=$16,reason=$17,notes=$18,version=version+1,updated_at=NOW() WHERE id=$19`,
    [...snapshot.values, row.id]);
    const result = UpdatePurchaseCreditResponse.parse(serializePurchaseCredit((await client.query(`${creditSelect} WHERE c.id=$1`, [row.id])).rows[0]));
    await client.query("COMMIT");
    res.json(result);
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => undefined);
    respondError(req, res, error);
  } finally { client?.release(); }
});

router.post("/procurement/purchase-returns/:id/status", async (req, res): Promise<void> => {
  const body = ChangePurchaseCreditStatusBody.safeParse(req.body);
  const params = ChangePurchaseCreditStatusParams.safeParse(req.params);
  if (!body.success || !params.success) { res.status(400).json({ error: "Choose a valid action and version." }); return; }
  let client: CreditClient | undefined;
  try {
    const staff = requireCreditAccess(req);
    if (body.data.status === "Confirmed" && !canConfirmPurchaseCredit(staff)) fail("Accounts & Finance access is required to confirm supplier credits.", 403);
    client = await pool.connect();
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM purchase_returns WHERE id=$1 FOR UPDATE", [params.data.id])).rows[0];
    if (!row || !purchaseBranchAllowed(staff, row.branch)) fail("Return not found in your outlet scope.", 404);
    if (row.status !== body.data.status) {
      if (row.status !== "Draft") fail("Confirmed and cancelled returns are immutable. Create a separate reviewed correction instead.");
      if (row.version !== body.data.version) fail("This draft changed in another session. Refresh and reopen it.");
      if (body.data.status === "Confirmed") {
        const snapshot = await buildSnapshot(client, req, {
          sourceInvoiceId: row.source_invoice_id, purchaseOrderId: row.purchase_order_id,
          receiptReturnId: row.receipt_return_id, date: row.date, quantity: Number(row.quantity), reason: row.reason, notes: row.notes,
        }, true, row.id);
        // The saved draft must show the exact values being confirmed.
        if (Math.abs(snapshot.amounts.total - Number(row.total)) > 0.0001
          || Math.abs(snapshot.amounts.net - Number(row.net_amount)) > 0.0001
          || Number(snapshot.invoice.unit_price) !== Number(row.unit_price)
          || Number(snapshot.invoice.vat) !== Number(row.vat_rate)
          || snapshot.invoice.item !== row.item
          || snapshot.invoice.vendor !== row.vendor_name
          || (snapshot.invoice.invoice_no || snapshot.invoice.no) !== row.source_invoice_no
          || snapshot.order.no !== row.purchase_order_no
          || snapshot.order.branch !== row.branch
          || (snapshot.vendorId ?? null) !== (row.vendor_id ?? null)) {
          fail("Source details or earlier credits changed. Edit and re-save this draft before confirmation.");
        }
        const original = (await client.query(`SELECT j.id,j.lines FROM finance_posting_events f
          JOIN journal_entries j ON j.id=f.journal_id
          WHERE f.source_type='purchase_entry' AND f.source_id=$1 AND f.event_type='received'
            AND f.status='Posted' AND j.status='Posted'`, [String(row.source_invoice_id)])).rows[0];
        const lines = original ? reverseInvoiceJournal(original.lines, Number(snapshot.invoice.total), Number(row.total)) : undefined;
        await createFinancePostingEvent(client, {
          sourceType: "purchase_return", sourceId: row.id, eventType: "confirmed",
          description: `Supplier credit ${row.no} / ${row.source_invoice_no}`, date: row.date, branch: row.branch, createdBy: staff.name,
          sourcePayload: { sourceInvoiceId: row.source_invoice_id, purchaseOrderId: row.purchase_order_id,
            originalJournalId: original?.id, amount: Number(row.total), quantity: Number(row.quantity),
            stockEffect: "none", originalJournalVerified: Boolean(lines) },
          lines,
          reason: lines ? undefined : "No complete, posted source-invoice journal was verified. Supplier payable credit is recorded; an accountant must review the GL reversal. No historical invoice is backfilled.",
        }, { id: staff.id, name: staff.name });
        // This is a financial supplier credit. Physical returns belong to GRN Returns.
        await client.query(`UPDATE purchase_returns SET status='Confirmed',confirmed_by=$1,confirmed_at=NOW(),
          version=version+1,updated_at=NOW() WHERE id=$2`, [staff.name, row.id]);
      } else {
        await client.query(`UPDATE purchase_returns SET status='Cancelled',version=version+1,updated_at=NOW() WHERE id=$1`, [row.id]);
      }
    }
    const result = ChangePurchaseCreditStatusResponse.parse(serializePurchaseCredit((await client.query(`${creditSelect} WHERE c.id=$1`, [row.id])).rows[0]));
    await client.query("COMMIT");
    res.json(result);
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => undefined);
    respondError(req, res, error);
  } finally { client?.release(); }
});

export default router;
