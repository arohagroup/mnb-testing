import { Router } from "express";
import { invoiceBalance } from "../lib/supplier-payables";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { pool } from "@workspace/db";
import { CreateVendorInvoiceBody } from "@workspace/api-zod";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { postInventoryMovement } from "../lib/inventory-posting";
import { getConfiguredInvoiceVatRate, loadTaxSettings } from "../lib/tax-calculations";
import { assertProcurementBranch } from "../lib/procurement-access";
import { GRNI_FLOW, milli, buildMatchedInvoiceLines, receiptMatchDetails, validateInvoiceMatch } from "../lib/grni-accounting";
import { BRANCH_LOCATION_NAMES_SQL } from "../lib/branch-options";
import { assertUniqueSupplierInvoice } from "../lib/purchase-duplicate-controls";

const router = Router();
const camelize = (row: any) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const error = (message: string, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const parseReceiptLines = (value: unknown): any[] => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  return [];
};

router.get("/purchase-entries/grn-options", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const invoiceId = Number(req.query.invoiceId) || 0;
    if (invoiceId) {
      const invoice = (await client.query("SELECT * FROM purchase_entries WHERE id=$1", [invoiceId])).rows[0];
      if (!invoice) throw error("Invoice not found", 404);
      assertProcurementBranch(req.staff, invoice.branch);
    }
    const sources = await client.query(
      `SELECT g.id FROM goods_receiving g WHERE g.grni_flow=true AND g.status='Posted'
       AND NOT EXISTS (SELECT 1 FROM purchase_entries p WHERE p.goods_receipt_id=g.id AND p.id<>$1)
       ORDER BY g.date DESC,g.id DESC`, [invoiceId],
    );
    const options: any[] = [];
    for (const source of sources.rows) {
      try {
        const match = await receiptMatchDetails(client, Number(source.id), invoiceId);
        assertProcurementBranch(req.staff, match.receipt.branch);
        options.push({
          id: Number(source.id), no: match.receipt.no, vendor: match.receipt.vendor,
          branch: match.receipt.branch, date: match.receipt.date, accountId: match.debitAccountId,
          remainingValue: match.remainingValue, originalValue: match.originalValue, vatRate: match.vatRate,
          lines: parseReceiptLines(match.receipt.lines),
          item: `Goods received — ${match.receipt.no}`,
        });
      } catch (e: any) {
        if (![404, 409].includes(e.statusCode)) throw e;
      }
    }
    const receiptIds = options.map(option => String(option.id));
    const inventoryCategories = receiptIds.length
      ? await client.query(
        `SELECT it.source_id, it.line_no, i.category
         FROM inventory_transactions it
         JOIN inventory_items i ON i.id=it.inventory_item_id
         WHERE it.source_type='goods_receiving'
           AND it.source_id=ANY($1::text[])
           AND it.event_type='posted'
           AND it.status='Posted'`,
        [receiptIds],
      )
      : { rows: [] };
    const categoryByReceiptLine = new Map(
      inventoryCategories.rows.map((row: any) => [`${row.source_id}:${row.line_no}`, String(row.category ?? "").trim()]),
    );
    const enrichedOptions = options.map(option => {
      const receivedLines = option.lines
        .map((line: any, lineNo: number) => {
          const quantity = Number(line.receivedQty ?? line.received_qty ?? 0);
          const item = String(line.itemName ?? line.item_name ?? line.item ?? line.description ?? line.name ?? "").trim();
          const lineCategory = String(
            line.purchaseCategory ?? line.purchase_category ?? line.category ??
            categoryByReceiptLine.get(`${option.id}:${lineNo}`) ?? "",
          ).trim();
          return { line, quantity, item, category: lineCategory };
        })
        .filter((entry: any) => entry.item && Number.isFinite(entry.quantity) && entry.quantity > 0);
      const singleLine = receivedLines.length === 1 ? receivedLines[0] : null;
      const categories = receivedLines.map((entry: any) => entry.category).filter(Boolean);
      const category = singleLine?.category ||
        (categories.length === receivedLines.length && new Set(categories).size === 1 ? categories[0] : "");
      const quantity = singleLine?.quantity ?? 1;
      const unitPrice = singleLine
        ? Number((option.remainingValue / singleLine.quantity).toFixed(3))
        : Number(option.remainingValue);
      return {
        id: option.id,
        no: option.no,
        vendor: option.vendor,
        branch: option.branch,
        date: option.date,
        accountId: option.accountId,
        remainingValue: option.remainingValue,
        originalValue: option.originalValue,
        vatRate: option.vatRate,
        item: singleLine?.item ?? option.item,
        category: category || null,
        quantity,
        unit: singleLine ? String(singleLine.line.unit ?? singleLine.line.unitName ?? "") : "",
        unitPrice,
      };
    });
    await client.query("COMMIT");
    res.json(enrichedOptions);
  } catch (e: any) {
    await client.query("ROLLBACK");
    req.log.error({ err: e }, "Could not load matchable GRNs");
    res.status(e.statusCode ?? 500).json({ error: e.statusCode ? e.message : "Could not load matchable GRNs" });
  } finally { client.release(); }
});

async function saveInvoice(req: any, res: any, editing: boolean) {
  const parsed = CreateVendorInvoiceBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Enter a vendor, item, positive quantity and valid unit price/VAT", details: parsed.error.flatten() }); return; }
  const input = parsed.data;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let current: any;
    if (editing) {
      current = (await client.query("SELECT * FROM purchase_entries WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
      if (!current) throw error("Invoice not found", 404);
      assertProcurementBranch(req.staff, current.branch);
      if (!current.grni_flow || current.status !== "Draft") throw error("Only new-flow Draft invoices can be edited");
    }
    const qty = input.quantity;
    const price = input.unitPrice;
    const category = input.category || "Other";
    const vat = input.vat ?? getConfiguredInvoiceVatRate(await loadTaxSettings(client));
    if (!Number.isFinite(vat) || vat < 0 || vat > 1000) throw error("VAT settings are invalid", 400);
    const net = milli(qty * price) / 1000;
    const total = milli(net + net * vat / 100) / 1000;
    if (!Number.isFinite(net) || !Number.isFinite(total)) throw error("Invoice value is invalid", 400);
    const vendor = input.vendor.trim();
    const item = input.item.trim();
    if (!vendor || !item) throw error("Vendor and item cannot be blank", 400);
    await assertUniqueSupplierInvoice(client, vendor, input.invoiceNo || "", current?.id ?? 0);
    let accountId = input.accountId?.trim() || null;
    let branch = String(current?.branch ?? req.body?.branch ?? (req.staff?.branch === "All Branches" ? "" : req.staff?.branch) ?? "").trim();
    let matchedValue: number | null = null;
    let matchedReceiptDate: string | null = null;
    if (input.goodsReceiptId) {
      const match = await validateInvoiceMatch(client, input.goodsReceiptId, vendor, net, current?.id ?? 0,
        { item, quantity: qty, unitPrice: price });
      assertProcurementBranch(req.staff, match.receipt.branch);
      if (accountId && accountId !== match.debitAccountId) throw error("The matched invoice account must be the original GRN debit account", 400);
      accountId = match.debitAccountId;
      branch = match.receipt.branch;
      matchedValue = match.remainingValue;
      matchedReceiptDate = match.receipt.date ?? null;
    } else {
      const configuredBranches = (await client.query(BRANCH_LOCATION_NAMES_SQL)).rows.map((row: any) => row.name);
      if (!configuredBranches.includes(branch)) throw error("Choose a configured branch for this vendor invoice", 400);
      assertProcurementBranch(req.staff, branch);
      if (accountId && !(await client.query("SELECT id FROM accounts WHERE id=$1", [accountId])).rows.length) throw error("Choose an account from Chart of Accounts", 400);
    }
    const invoiceDate = input.date || current?.date || matchedReceiptDate || new Date().toISOString().slice(0, 10);
    const values = [vendor, invoiceDate, input.invoiceNo || "",
      item, category, qty, price, vat, total, accountId, input.goodsReceiptId ?? null, matchedValue, branch];
    let saved: any;
    if (editing) {
      saved = (await client.query(
        `UPDATE purchase_entries SET vendor=$1,date=$2,invoice_no=$3,item=$4,category=$5,quantity=$6,
         unit_price=$7,vat=$8,total=$9,account_id=$10,goods_receipt_id=$11,matched_receipt_value=$12,branch=$13
         WHERE id=$14 RETURNING *`, [...values, current.id],
      )).rows[0];
    } else {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('purchase_entry_number'))");
      const last = (await client.query("SELECT no FROM purchase_entries ORDER BY id DESC LIMIT 1")).rows[0];
      const number = Number(last?.no?.match(/PUR-(\d+)/)?.[1] ?? 0) + 1;
      saved = (await client.query(
        `INSERT INTO purchase_entries
         (vendor,date,invoice_no,item,category,quantity,unit_price,vat,total,account_id,goods_receipt_id,matched_receipt_value,branch,no,status,grni_flow)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'Draft',true) RETURNING *`,
        [...values, `PUR-${String(number).padStart(4, "0")}`],
      )).rows[0];
    }
    await client.query("COMMIT");
    res.status(editing ? 200 : 201).json(camelize(saved));
  } catch (e: any) {
    await client.query("ROLLBACK");
    req.log.error({ err: e }, "Could not save vendor invoice");
    res.status(e.code === "23505" ? 409 : e.statusCode ?? 500).json({
      error: e.code === "23505" ? "This GRN is already matched to an invoice" : e.statusCode ? e.message : "Could not save vendor invoice",
    });
  } finally { client.release(); }
}

router.post("/purchase-entries", (req, res) => saveInvoice(req, res, false));
router.put("/purchase-entries/:id", (req, res) => saveInvoice(req, res, true));

router.patch("/purchase-entries/:id/status", async (req, res) => {
  const order = ["Draft", "Approved", "Received", "Paid"];
  if (!order.includes(req.body.status)) { res.status(400).json({ error: "Invalid status" }); return; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM purchase_entries WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!row) throw error("Invoice not found", 404);
    assertProcurementBranch(req.staff, row.branch);
    if (row.status === req.body.status) {
      await client.query("COMMIT");
      res.json(camelize(row));
      return;
    }
    if (order.indexOf(req.body.status) !== order.indexOf(row.status) + 1) throw error("Move the invoice forward one status at a time; posted invoices cannot be reset");
    let financePosting: any;
    if (req.body.status === "Received") {
      await assertUniqueSupplierInvoice(client, row.vendor, row.invoice_no || "", row.id);
      if (row.grni_flow && row.goods_receipt_id) await validateInvoiceMatch(client, row.goods_receipt_id, row.vendor,
        milli(Number(row.quantity) * Number(row.unit_price)) / 1000, row.id,
        { item: row.item, quantity: Number(row.quantity), unitPrice: Number(row.unit_price) });
      const payload = {
        accountingFlow: row.goods_receipt_id ? GRNI_FLOW : "direct_v1",
        manualReviewOnly: !row.grni_flow, goodsReceiptId: row.goods_receipt_id,
        matchedReceiptValue: row.matched_receipt_value, category: row.category,
        total: row.total, vat: row.vat, quantity: row.quantity, unitPrice: row.unit_price,
      };
      let proposal: { lines?: any; reason?: string };
      if (!row.grni_flow) proposal = { reason: "Legacy invoice: no automatic finance backfill. Review separately." };
      else if (row.goods_receipt_id) proposal = await buildMatchedInvoiceLines(client, payload);
      else {
        const settings = (await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"])).rows[0]?.value;
        const map = resolveFinanceMappings(settings, row.branch);
        const net = milli(Number(row.quantity) * Number(row.unit_price)) / 1000;
        const vat = (milli(Number(row.total)) - milli(net)) / 1000;
        proposal = map.purchaseCategoryAccounts?.[row.category] && map.accountsPayable && (vat === 0 || map.vatInputControl)
          ? { lines: [
            { accountId: map.purchaseCategoryAccounts[row.category], debit: net, credit: 0 },
            ...(vat ? [{ accountId: map.vatInputControl, debit: vat, credit: 0 }] : []),
            { accountId: map.accountsPayable, debit: 0, credit: Number(row.total) },
          ] }
          : { reason: "Explicit purchase category, Input VAT and Accounts Payable mappings are required for direct invoices" };
      }
      financePosting = await createFinancePostingEvent(client, {
        sourceType: "purchase_entry", sourceId: String(row.id), eventType: "received", sourcePayload: payload,
        ...proposal, description: `Vendor invoice ${row.no}${row.goods_receipt_id ? ` matched to GRN ${row.goods_receipt_id}` : ""}`,
        date: row.date, branch: row.branch, createdBy: req.staff?.name,
      }, { id: req.staff?.id ?? "system", name: req.staff?.name ?? "Finance automation" });
      if (row.grni_flow && financePosting.status !== "Posted") {
        throw error(`Invoice accounting could not post: ${financePosting.reason || "check the account mappings"}. The invoice remains Approved; no liability or stock was saved.`);
      }
      // A matched receipt already supplied the stock. Never receive it twice.
      if (!row.goods_receipt_id) await postInventoryMovement(client, {
        sourceType: "purchase_entry", sourceId: String(row.id), eventType: "received_stock",
        branch: row.branch ?? undefined, createdBy: req.staff?.name,
        lines: [{ itemName: row.item, quantity: Number(row.quantity) }],
      });
    } else if (req.body.status === "Paid") {
      const payments = (await client.query("SELECT * FROM vendor_payments WHERE purchase_invoice_id=$1", [row.id])).rows;
      const credits = (await client.query("SELECT * FROM purchase_returns WHERE source_invoice_id=$1 AND status='Confirmed'", [row.id])).rows;
      if (invoiceBalance(row, payments, credits).outstanding > 0.0005) {
        throw error("Record the invoice payment in Purchase → Payment first. A Paid label cannot settle supplier debt.");
      }
    }
    const saved = (await client.query("UPDATE purchase_entries SET status=$1 WHERE id=$2 RETURNING *", [req.body.status, row.id])).rows[0];
    await client.query("COMMIT");
    res.json({ ...camelize(saved), financePosting });
  } catch (e: any) {
    await client.query("ROLLBACK");
    req.log.error({ err: e }, "Could not change invoice status");
    res.status(e.statusCode ?? 500).json({ error: e.statusCode ? e.message : "Could not change invoice status" });
  } finally { client.release(); }
});

export default router;
