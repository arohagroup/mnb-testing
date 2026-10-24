import { Router } from "express";
import { randomUUID } from "node:crypto";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { db, pool } from "@workspace/db";
import { backOfficeInvoices, invoiceLines } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { getConfiguredInvoiceVatRate, loadTaxSettings } from "../lib/tax-calculations";
import { BRANCH_LOCATION_NAMES_SQL } from "../lib/branch-options";
import { mapPosOrderToEInvoice } from "../lib/pos-einvoice";
import { postInventoryMovement } from "../lib/inventory-posting";

const router = Router();
const isFinalInvoiceStatus = (status: unknown) => ["Unpaid", "Issued", "Paid", "Credited"].includes(String(status));
const roundMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;

class InvoiceDispatchError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

function calculateInvoiceAmounts(lines: any[], taxSettings: Awaited<ReturnType<typeof loadTaxSettings>>) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.some((line: any) =>
    !Number.isFinite(Number(line?.qty)) || Number(line.qty) <= 0 ||
    !Number.isFinite(Number(line?.unitPrice)) || Number(line.unitPrice) < 0 ||
    !String(line?.description ?? "").trim())) {
    throw new Error("Invoice lines must include a description, positive quantity, and valid unit price.");
  }
  const rate = getConfiguredInvoiceVatRate(taxSettings);
  let netSubtotal = 0;
  let vat = 0;
  let enteredTotal = 0;
  for (const line of lines) {
    const grossOrNet = roundMilli(Number(line.qty) * Number(line.unitPrice));
    enteredTotal += grossOrNet;
    if (taxSettings.vat.vatInclusive) {
      const lineVat = rate > 0 ? roundMilli(grossOrNet * rate / (100 + rate)) : 0;
      vat += lineVat;
      netSubtotal += grossOrNet - lineVat;
    } else {
      netSubtotal += grossOrNet;
      vat += roundMilli(grossOrNet * rate / 100);
    }
  }
  netSubtotal = roundMilli(netSubtotal);
  vat = roundMilli(vat);
  enteredTotal = roundMilli(enteredTotal);
  return {
    subtotal: netSubtotal,
    vat,
    total: taxSettings.vat.vatInclusive ? enteredTotal : roundMilli(netSubtotal + vat),
  };
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const normalizeLabel = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

async function validateLinkedInvoiceLines(
  client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> },
  lines: any[],
  branch: string,
) {
  const itemIds = [...new Set(lines
    .map(line => String(line?.inventoryItemId ?? line?.inventory_item_id ?? "").trim())
    .filter(Boolean))];
  if (!itemIds.length) return;
  const { rows } = await client.query(
    `SELECT id,item,unit,location FROM inventory_items WHERE id::text=ANY($1::text[]) FOR SHARE`,
    [itemIds],
  );
  const items = new Map(rows.map(item => [String(item.id), item]));
  for (const line of lines) {
    const itemId = String(line?.inventoryItemId ?? line?.inventory_item_id ?? "").trim();
    if (!itemId) continue;
    const item = items.get(itemId);
    if (!item) throw new Error(`The selected stock item "${itemId}" no longer exists.`);
    if (normalizeLabel(item.location) !== normalizeLabel(branch)) {
      throw new Error(`Stock item "${item.item}" belongs to ${item.location}, not ${branch}.`);
    }
    if (normalizeLabel(item.unit) !== normalizeLabel(line.unit)) {
      throw new Error(`Use the inventory unit "${item.unit}" for linked item "${item.item}".`);
    }
  }
}

async function loadInvoiceDispatches(
  client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> },
  invoiceIds: string[],
) {
  const result = new Map<string, any[]>();
  if (!invoiceIds.length) return result;
  const { rows: headers } = await client.query(
    `SELECT d.id,d.invoice_id,d.branch,d.date,d.total_cost,d.status,d.created_by,d.created_at,
            f.status AS finance_status,f.reason AS finance_reason
     FROM invoice_dispatches d
     LEFT JOIN LATERAL (
       SELECT status,reason FROM finance_posting_events
       WHERE source_type='invoice_dispatch' AND source_id=d.id AND event_type='dispatched'
       ORDER BY updated_at DESC LIMIT 1
     ) f ON TRUE
     WHERE d.invoice_id=ANY($1::text[])
     ORDER BY d.date DESC,d.created_at DESC`,
    [invoiceIds],
  );
  if (!headers.length) return result;
  const dispatchIds = headers.map((row: any) => String(row.id));
  const { rows: lines } = await client.query(
    `SELECT l.dispatch_id,l.invoice_line_id,l.inventory_item_id,l.quantity,l.unit,l.unit_cost,l.total_cost,
            i.item AS item_name
     FROM invoice_dispatch_lines l
     JOIN inventory_items i ON i.id=l.inventory_item_id
     WHERE l.dispatch_id=ANY($1::text[])
     ORDER BY l.id`,
    [dispatchIds],
  );
  const byDispatch = new Map<string, any[]>();
  for (const line of lines) {
    const group = byDispatch.get(String(line.dispatch_id)) ?? [];
    group.push({
      invoiceLineId: Number(line.invoice_line_id),
      inventoryItemId: String(line.inventory_item_id),
      itemName: String(line.item_name),
      quantity: Number(line.quantity),
      unit: String(line.unit),
      unitCost: Number(line.unit_cost),
      totalCost: Number(line.total_cost),
    });
    byDispatch.set(String(line.dispatch_id), group);
  }
  for (const row of headers) {
    const dispatch = {
      id: String(row.id),
      invoiceId: String(row.invoice_id),
      branch: String(row.branch),
      date: String(row.date).slice(0, 10),
      totalCost: Number(row.total_cost),
      status: String(row.status),
      createdBy: String(row.created_by ?? ""),
      createdAt: row.created_at,
      financePosting: row.finance_status
        ? { status: String(row.finance_status), reason: row.finance_reason ?? null }
        : null,
      lines: byDispatch.get(String(row.id)) ?? [],
    };
    const invoiceDispatches = result.get(String(row.invoice_id)) ?? [];
    invoiceDispatches.push(dispatch);
    result.set(String(row.invoice_id), invoiceDispatches);
  }
  return result;
}

async function postInvoiceIssue(client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> }, row: any) {
  const { rows } = await client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  let mappings: any = {};
  try { mappings = resolveFinanceMappings(rows[0]?.value, row.branch); } catch { mappings = {}; }
  const total = Number(row.total);
  const net = Number(row.subtotal);
  const vat = Number(row.vat);
  const lines = mappings.accountsReceivable && mappings.salesRevenue &&
    (vat === 0 || mappings.vatControl) && Number.isFinite(total) && Number.isFinite(net) && Number.isFinite(vat) && vat >= 0
    ? [{ accountId: mappings.accountsReceivable, debit: total, credit: 0 }, { accountId: mappings.salesRevenue, debit: 0, credit: net }, ...(vat ? [{ accountId: mappings.vatControl, debit: 0, credit: vat }] : [])]
    : undefined;
  return createFinancePostingEvent(client, {
    sourceType: "invoice", sourceId: String(row.id), eventType: "issued",
    sourcePayload: { total: row.total, subtotal: row.subtotal, vat: row.vat }, lines,
    reason: "Accounts receivable, sales revenue, and VAT mappings plus stored amounts are required",
    description: `Invoice ${row.no || row.id}`, date: row.date, branch: row.branch,
  });
}

async function postInvoiceIssueTransactionally(row: any) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const event = await postInvoiceIssue(client, row);
    await client.query("COMMIT");
    return event;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

router.get("/invoices", async (req, res): Promise<void> => {
  try {
    const invs  = await db.select().from(backOfficeInvoices).orderBy(backOfficeInvoices.date);
    const lines = await db.select().from(invoiceLines);
    const documentType = String(req.query.documentType ?? "");
    if (documentType && !["EInvoice", "BackOffice"].includes(documentType)) {
      res.status(400).json({ error: "Invalid invoice document type." });
      return;
    }
    const visibleInvoices = documentType === "EInvoice"
      ? invs.filter(inv => inv.no.startsWith("EINV-") || inv.no.startsWith("BOI-"))
      : documentType === "BackOffice"
        ? invs.filter(inv => !inv.no.startsWith("EINV-"))
        : invs;
    const { rows: postingRows } = await pool.query(
      `SELECT DISTINCT ON (source_id) source_id,status,reason
       FROM finance_posting_events
       WHERE source_type='invoice' AND event_type='issued'
       ORDER BY source_id,updated_at DESC`,
    );
    const postingByInvoice = new Map(postingRows.map((row: any) => [
      String(row.source_id),
      { status: row.status, reason: row.reason },
    ]));
    const dispatchesByInvoice = await loadInvoiceDispatches(
      pool,
      visibleInvoices.map(inv => String(inv.id)),
    );
    const invoiceRecords = visibleInvoices.map(inv => ({
      ...inv,
      sourceType: inv.no.startsWith("BOI-") ? "back_office" : "manual",
      lines: lines.filter(l => l.invoiceId === inv.id),
      financePosting: postingByInvoice.get(String(inv.id)) ?? null,
      dispatches: dispatchesByInvoice.get(String(inv.id)) ?? [],
    }));
    if (documentType !== "EInvoice") {
      res.json(invoiceRecords);
      return;
    }

    const { rows: posRows } = await pool.query(
      `SELECT o.id,o.order_no,o.date,o.location,o.amount,o.status,
              f.status AS finance_status,f.reason AS finance_reason,f.source_payload
       FROM orders o
       JOIN LATERAL (
         SELECT status,reason,source_payload
         FROM finance_posting_events
         WHERE source_type='pos_order' AND source_id=o.id::text AND event_type='served'
         ORDER BY updated_at DESC
         LIMIT 1
       ) f ON TRUE
       WHERE o.status='Served'
       ORDER BY o.date DESC,o.id DESC`,
    );
    const posInvoices = posRows
      .map((row: any) => mapPosOrderToEInvoice(row, {
        status: row.finance_status,
        reason: row.finance_reason,
        source_payload: row.source_payload,
      }))
      .filter((invoice: any) => invoice !== null);

    res.json([...invoiceRecords, ...posInvoices].sort((left: any, right: any) =>
      String(right.issueDate ?? right.date).localeCompare(String(left.issueDate ?? left.date))));
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/invoices/:id", async (req, res) => {
  try {
    const [inv] = await db.select().from(backOfficeInvoices).where(eq(backOfficeInvoices.id, req.params.id));
    if (!inv) return res.status(404).json({ error: "Not found" });
    const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id));
    const { rows: postingRows } = await pool.query(
      `SELECT status,reason FROM finance_posting_events
       WHERE source_type='invoice' AND source_id=$1 AND event_type='issued'
       ORDER BY updated_at DESC LIMIT 1`,
      [String(inv.id)],
    );
    const dispatchesByInvoice = await loadInvoiceDispatches(pool, [String(inv.id)]);
    return res.json({
      ...inv,
      lines,
      financePosting: postingRows[0] ?? null,
      dispatches: dispatchesByInvoice.get(String(inv.id)) ?? [],
    });
  } catch (e: any) {
    return res.status(500).json({ error: e.message });
  }
});

router.post("/invoices", async (req, res) => {
  const input = req.body ?? {};
  const status = String(input.status ?? "Draft");
  const date = input.date || new Date().toISOString().slice(0, 10);
  const dueDate = input.dueDate || date;
  const customerName = String(input.customerName ?? "").trim();
  const branch = String(input.branch ?? "").trim();
  const lines = input.lines;
  if (!["Draft", "Issued", "Unpaid"].includes(status)) {
    res.status(400).json({ error: "Create an invoice as Draft or Issued. Record a receipt to mark it Paid." });
    return;
  }
  if (!customerName || !branch || !isValidIsoDate(date) || !isValidIsoDate(dueDate)) {
    res.status(400).json({ error: "Customer, branch, issue date, and due date are required." });
    return;
  }
  if (dueDate < date) {
    res.status(400).json({ error: "The due date cannot be earlier than the issue date." });
    return;
  }
  if (!Array.isArray(lines) || lines.length === 0) {
    res.status(400).json({ error: "Add at least one invoice line." });
    return;
  }

  let taxSettings: Awaited<ReturnType<typeof loadTaxSettings>>;
  let totals: ReturnType<typeof calculateInvoiceAmounts>;
  try {
    taxSettings = await loadTaxSettings(pool);
  } catch (e: any) {
    res.status(500).json({ error: "Saved VAT settings could not be loaded; the invoice was not created." });
    return;
  }
  try {
    totals = calculateInvoiceAmounts(lines, taxSettings);
  } catch (e: any) {
    res.status(400).json({ error: e.message || "Invoice lines are invalid." });
    return;
  }

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const { rows: branchRows } = await client.query(BRANCH_LOCATION_NAMES_SQL);
    const allowedBranches = new Set([
      "Head Office",
      ...branchRows
        .map((row: any) => String(row.name))
        .filter((name: string) => name && name !== "All Branches" && name !== "All Locations"),
    ]);
    if (!allowedBranches.has(branch)) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(400).json({ error: "Choose Head Office or a current restaurant location." });
      return;
    }
    try {
      await validateLinkedInvoiceLines(client, lines, branch);
    } catch (e: any) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(400).json({ error: e.message || "A linked stock item is invalid for this branch." });
      return;
    }

    const prefix = input.documentType === "EInvoice" ? "EINV" : "BOI";
    const no = String(input.no ?? "").trim() ||
      (prefix === "EINV"
        ? `EINV-${date.slice(0, 4)}-${randomUUID().slice(0, 8).toUpperCase()}`
        : `BOI-${date.slice(0, 4)}-${String((await client.query("SELECT COUNT(*)::int AS count FROM back_office_invoices")).rows[0].count + 1).padStart(3, "0")}`);
    const newId = String(input.id ?? no);
    const amountDue = ["Issued", "Unpaid"].includes(status) ? totals.total : 0;
    const { rows: invoiceRows } = await client.query(
      `INSERT INTO back_office_invoices
         (id,no,date,due_date,customer_id,customer_name,branch,status,notes,subtotal,vat,total,amount_due)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        newId, no, date, dueDate, input.customerId ? String(input.customerId) : null,
        customerName, branch, status, String(input.notes ?? ""),
        totals.subtotal.toFixed(3), totals.vat.toFixed(3), totals.total.toFixed(3), amountDue.toFixed(3),
      ],
    );
    const invoice = invoiceRows[0];
    for (const line of lines) {
      const quantity = Number(line.qty);
      const unitPrice = Number(line.unitPrice);
      await client.query(
        `INSERT INTO invoice_lines (invoice_id,description,qty,unit,unit_price,total,inventory_item_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          newId, String(line.description).trim(), quantity, String(line.unit ?? "unit").trim() || "unit",
          unitPrice.toFixed(3), roundMilli(quantity * unitPrice).toFixed(3),
          String(line.inventoryItemId ?? line.inventory_item_id ?? "").trim() || null,
        ],
      );
    }

    const financePosting = ["Issued", "Unpaid"].includes(status)
      ? await postInvoiceIssue(client, invoice)
      : undefined;
    const { rows: savedLines } = await client.query(
      `SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY id`,
      [newId],
    );
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json({
      ...invoice,
      lines: savedLines,
      ...(financePosting ? { financePosting: { status: financePosting.status, reason: financePosting.reason } } : {}),
    });
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.put("/invoices/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(backOfficeInvoices).where(eq(backOfficeInvoices.id, req.params.id));
    if (!current) {
      return res.status(404).json({ error: "Not found" });
    }
    if (current.status === "Credited") {
      return res.status(409).json({ error: "This invoice was credited. It cannot be reissued or cancelled again." });
    }
    if (isFinalInvoiceStatus(current.status)) {
      return res.status(409).json({ error: "Finalized invoices cannot be edited; use a credit note or reversal workflow" });
    }
    const { id, lines, createdAt, updatedAt, ...body } = req.body;
    if (body.status === "Paid") {
      return res.status(409).json({ error: "Record a receipt before marking an invoice Paid." });
    }
    let totals: ReturnType<typeof calculateInvoiceAmounts> | undefined;
    if (lines !== undefined) {
      totals = calculateInvoiceAmounts(lines, await loadTaxSettings(pool));
      try {
        await validateLinkedInvoiceLines(
          pool,
          lines,
          String(body.branch ?? current.branch ?? "").trim(),
        );
      } catch (e: any) {
        return res.status(400).json({ error: e.message || "A linked stock item is invalid for this branch." });
      }
      body.subtotal = totals.subtotal.toFixed(3);
      body.vat = totals.vat.toFixed(3);
      body.total = totals.total.toFixed(3);
      body.amountDue = body.status === "Draft" ? "0.000" : totals.total.toFixed(3);
    }
    const [inv] = await db.update(backOfficeInvoices)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(backOfficeInvoices.id, req.params.id)).returning();
    if (!inv) return res.status(404).json({ error: "Not found" });
    if (lines) {
      await db.delete(invoiceLines).where(eq(invoiceLines.invoiceId, req.params.id));
      if (lines.length > 0) {
        await db.insert(invoiceLines).values(
          lines.map((l: any) => ({
            invoiceId: req.params.id, description: l.description, qty: String(l.qty),
            unit: l.unit || "svc", unitPrice: String(l.unitPrice), total: String(l.qty * l.unitPrice),
            inventoryItemId: String(l.inventoryItemId ?? l.inventory_item_id ?? "").trim() || null,
          }))
        );
      }
    }
    if (!isFinalInvoiceStatus(current.status) && isFinalInvoiceStatus(inv.status)) {
      await postInvoiceIssueTransactionally(inv);
    }
    const savedLines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, req.params.id));
    return res.json({ ...inv, lines: savedLines });
  } catch (e: any) {
    return res.status(500).json({ error: e.message });
  }
});

router.patch("/invoices/:id/status", async (req, res) => {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    const status = String(req.body?.status ?? "");
    await client.query("BEGIN");
    transactionOpen = true;
    const { rows: currentRows } = await client.query(
      `SELECT * FROM back_office_invoices WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    const current = currentRows[0];
    if (!current) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (!["Draft", "Issued", "Unpaid", "Cancelled"].includes(status)) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(400).json({ error: "Invalid invoice status" });
      return;
    }
    if (current.status === "Cancelled") {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "Cancelled invoices cannot be issued again." });
      return;
    }
    if (current.status === status) {
      const { rows: events } = await client.query(
        `SELECT status,reason FROM finance_posting_events
         WHERE source_type='invoice' AND source_id=$1 AND event_type='issued'`,
        [String(current.id)],
      );
      await client.query("COMMIT");
      transactionOpen = false;
      res.json({
        ...current,
        ...(events[0] ? { financePosting: { status: events[0].status, reason: events[0].reason } } : {}),
      });
      return;
    }
    if (isFinalInvoiceStatus(current.status)) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "Finalized invoices cannot be downgraded or cancelled; use a credit note or reversal workflow" });
      return;
    }
    if (["Issued", "Unpaid"].includes(status)) {
      const { rows: lineRows } = await client.query(
        `SELECT id FROM invoice_lines WHERE invoice_id=$1 LIMIT 1`,
        [req.params.id],
      );
      if (lineRows.length === 0) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        res.status(409).json({ error: "Add at least one invoice line before issuing this invoice." });
        return;
      }
    }
    const amountDue = status === "Cancelled" ? "0.000" : String(current.total);
    const { rows: updatedRows } = await client.query(
      `UPDATE back_office_invoices
       SET status=$1,amount_due=$2,updated_at=NOW()
       WHERE id=$3 RETURNING *`,
      [status, amountDue, req.params.id],
    );
    const invoice = updatedRows[0];
    const financePosting = ["Issued", "Unpaid"].includes(status)
      ? await postInvoiceIssue(client, invoice)
      : undefined;
    const { rows: savedLines } = await client.query(
      `SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY id`,
      [req.params.id],
    );
    await client.query("COMMIT");
    transactionOpen = false;
    res.json({
      ...invoice,
      lines: savedLines,
      ...(financePosting ? { financePosting: { status: financePosting.status, reason: financePosting.reason } } : {}),
    });
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.post("/invoices/:id/dispatches", async (req, res): Promise<void> => {
  const invoiceId = String(req.params.id);
  const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
  const date = String(req.body?.date ?? new Date().toISOString().slice(0, 10));
  const requestedLines = req.body?.lines;
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    res.status(400).json({ error: "A stable dispatch ID is required. Please retry from the dispatch window." });
    return;
  }
  if (!isValidIsoDate(date) || !Array.isArray(requestedLines) || requestedLines.length === 0) {
    res.status(400).json({ error: "Choose a valid dispatch date and at least one stock line." });
    return;
  }
  const parsedLines = requestedLines.map((line: any) => ({
    invoiceLineId: Number(line?.invoiceLineId),
    quantity: Number(line?.quantity),
  }));
  if (parsedLines.some((line: any) =>
    !Number.isInteger(line.invoiceLineId) || line.invoiceLineId <= 0 ||
    !Number.isFinite(line.quantity) || line.quantity <= 0 ||
    Math.abs(line.quantity * 1000 - Math.round(line.quantity * 1000)) > 0.000001) ||
    new Set(parsedLines.map((line: any) => line.invoiceLineId)).size !== parsedLines.length) {
    res.status(400).json({ error: "Dispatch quantities must be positive, use up to three decimal places, and list each invoice line once." });
    return;
  }

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`invoice_dispatch_key:${idempotencyKey}`]);
    const { rows: invoiceRows } = await client.query(
      `SELECT * FROM back_office_invoices WHERE id=$1 FOR UPDATE`,
      [invoiceId],
    );
    const invoice = invoiceRows[0];
    if (!invoice) throw new InvoiceDispatchError(404, "Invoice not found.");
    const staffCanAccessBranch = req.staff?.role === "Super Admin"
      || req.staff?.branch === "All Branches"
      || Boolean(req.staff?.outlets?.includes(String(invoice.branch)));
    if (!staffCanAccessBranch) {
      throw new InvoiceDispatchError(403, "You can only dispatch stock for a branch assigned to your account.");
    }
    if (!["Issued", "Unpaid", "Paid"].includes(String(invoice.status))) {
      throw new InvoiceDispatchError(409, "Issue the invoice before dispatching its stock.");
    }

    const { rows: priorDispatches } = await client.query(
      `SELECT id,invoice_id FROM invoice_dispatches WHERE idempotency_key=$1 FOR UPDATE`,
      [idempotencyKey],
    );
    if (priorDispatches[0]) {
      if (String(priorDispatches[0].invoice_id) !== invoiceId) {
        throw new InvoiceDispatchError(409, "This dispatch ID was already used for a different invoice.");
      }
      const byInvoice = await loadInvoiceDispatches(client, [invoiceId]);
      const prior = (byInvoice.get(invoiceId) ?? []).find((dispatch: any) => dispatch.id === String(priorDispatches[0].id));
      await client.query("COMMIT");
      transactionOpen = false;
      res.status(200).json(prior);
      return;
    }

    const requestedIds = parsedLines.map((line: any) => line.invoiceLineId);
    const { rows: invoiceLineRows } = await client.query(
      `SELECT id,invoice_id,description,qty,unit,inventory_item_id
       FROM invoice_lines
       WHERE invoice_id=$1 AND id=ANY($2::int[])
       ORDER BY id FOR UPDATE`,
      [invoiceId, requestedIds],
    );
    if (invoiceLineRows.length !== requestedIds.length) {
      throw new InvoiceDispatchError(400, "One or more invoice lines could not be found.");
    }
    const linesById = new Map(invoiceLineRows.map((line: any) => [Number(line.id), line]));
    const { rows: dispatchedRows } = await client.query(
      `SELECT l.invoice_line_id,COALESCE(SUM(l.quantity),0)::text AS dispatched_quantity
       FROM invoice_dispatch_lines l
       JOIN invoice_dispatches d ON d.id=l.dispatch_id
       WHERE d.invoice_id=$1
       GROUP BY l.invoice_line_id`,
      [invoiceId],
    );
    const dispatchedByLine = new Map(dispatchedRows.map((row: any) => [
      Number(row.invoice_line_id),
      Number(row.dispatched_quantity),
    ]));
    const dispatchLines: any[] = parsedLines.map((requestLine: any) => {
      const invoiceLine = linesById.get(requestLine.invoiceLineId);
      if (!invoiceLine) throw new InvoiceDispatchError(400, "An invoice line could not be found.");
      const itemId = String(invoiceLine.inventory_item_id ?? "").trim();
      if (!itemId) {
        throw new InvoiceDispatchError(409, `Link invoice line "${invoiceLine.description}" to a stock item before dispatch.`);
      }
      const billed = Number(invoiceLine.qty);
      const alreadyDispatched = dispatchedByLine.get(requestLine.invoiceLineId) ?? 0;
      const remaining = roundMilli(billed - alreadyDispatched);
      if (!Number.isFinite(billed) || requestLine.quantity > remaining + 0.000001) {
        throw new InvoiceDispatchError(409, `Dispatch quantity exceeds the remaining billed quantity for "${invoiceLine.description}".`);
      }
      return {
        invoiceLineId: requestLine.invoiceLineId,
        inventoryItemId: itemId,
        itemName: String(invoiceLine.description),
        quantity: requestLine.quantity,
        unit: String(invoiceLine.unit ?? ""),
      };
    });
    const itemIds = [...new Set(dispatchLines.map((line: any) => line.inventoryItemId))];
    const { rows: stockRows } = await client.query(
      `SELECT id,item,location,current_stock,unit,unit_cost
       FROM inventory_items
       WHERE id::text=ANY($1::text[])
       ORDER BY id FOR UPDATE`,
      [itemIds],
    );
    const stockById = new Map(stockRows.map((item: any) => [String(item.id), item]));
    const totalRequestedByItem = new Map<string, number>();
    for (const line of dispatchLines) {
      const item = stockById.get(line.inventoryItemId);
      if (!item || normalizeLabel(item.location) !== normalizeLabel(invoice.branch)) {
        throw new InvoiceDispatchError(409, `Linked stock item "${line.itemName}" is not available at ${invoice.branch}.`);
      }
      if (normalizeLabel(item.unit) !== normalizeLabel(line.unit)) {
        throw new InvoiceDispatchError(409, `Invoice unit for "${line.itemName}" no longer matches its inventory unit (${item.unit}).`);
      }
      line.itemName = String(item.item);
      const unitCost = Number(item.unit_cost);
      const onHand = Number(item.current_stock);
      if (!Number.isFinite(unitCost) || unitCost <= 0 || !Number.isFinite(onHand) || onHand < 0) {
        throw new InvoiceDispatchError(409, `Stock quantity or unit cost for "${line.itemName}" needs review before dispatch.`);
      }
      totalRequestedByItem.set(
        line.inventoryItemId,
        roundMilli((totalRequestedByItem.get(line.inventoryItemId) ?? 0) + line.quantity),
      );
      line.unitCost = unitCost;
      line.totalCost = roundMilli(line.quantity * unitCost);
    }
    for (const [itemId, requested] of totalRequestedByItem) {
      const item = stockById.get(itemId);
      if (Number(item.current_stock) + 0.000001 < requested) {
        throw new InvoiceDispatchError(409, `Not enough "${item.item}" stock at ${invoice.branch}; stock has not been changed.`);
      }
    }

    const zeroPrecisionLine = dispatchLines.find((line: any) => line.totalCost <= 0);
    if (zeroPrecisionLine) {
      throw new InvoiceDispatchError(409, `The dispatch valuation for "${zeroPrecisionLine.itemName}" is below BHD 0.001; adjust the quantity before posting.`);
    }
    const totalCost = roundMilli(dispatchLines.reduce((sum: number, line: any) => sum + line.totalCost, 0));
    if (!Number.isFinite(totalCost) || totalCost <= 0) {
      throw new InvoiceDispatchError(409, "A positive, verified stock valuation is required before dispatch.");
    }
    const { rows: mappingRows } = await client.query(
      `SELECT value FROM company_settings WHERE key='finance_account_mappings' LIMIT 1`,
    );
    const mappings = resolveFinanceMappings(mappingRows[0]?.value, String(invoice.branch));
    if (!mappings.inventoryAsset || !mappings.costOfSales) {
      throw new InvoiceDispatchError(409, `Configure this branch's Inventory and Cost of Sales accounts before dispatching stock.`);
    }

    const dispatchId = randomUUID();
    await client.query(
      `INSERT INTO invoice_dispatches
         (id,idempotency_key,invoice_id,branch,date,total_cost,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'Posted',$7)`,
      [
        dispatchId, idempotencyKey, invoiceId, String(invoice.branch), date,
        totalCost.toFixed(3), req.staff?.name ?? "system",
      ],
    );
    const movements = await postInventoryMovement(client, {
      sourceType: "invoice_dispatch",
      sourceId: dispatchId,
      eventType: "dispatched",
      branch: String(invoice.branch),
      createdBy: req.staff?.name ?? "system",
      lines: dispatchLines.map((line: any) => ({
        itemName: line.itemName,
        inventoryItemId: line.inventoryItemId,
        quantity: -line.quantity,
        unit: line.unit,
        unitCost: line.unitCost,
      })),
    });
    const failedMovement = movements.find((movement: any) => movement.status !== "Posted");
    if (failedMovement) {
      throw new InvoiceDispatchError(409, failedMovement.reason || "Inventory could not be updated; no stock was changed.");
    }
    for (const line of dispatchLines) {
      await client.query(
        `INSERT INTO invoice_dispatch_lines
           (id,dispatch_id,invoice_line_id,inventory_item_id,quantity,unit,unit_cost,total_cost)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          randomUUID(), dispatchId, line.invoiceLineId, line.inventoryItemId,
          line.quantity.toFixed(3), line.unit, line.unitCost.toFixed(3), line.totalCost.toFixed(3),
        ],
      );
    }
    const financePosting = await createFinancePostingEvent(client, {
      sourceType: "invoice_dispatch",
      sourceId: dispatchId,
      eventType: "dispatched",
      date,
      branch: String(invoice.branch),
      createdBy: req.staff?.name ?? "system",
      description: `Stock dispatched for invoice ${invoice.no}`,
      sourcePayload: {
        invoiceId,
        invoiceNo: String(invoice.no),
        dispatchId,
        totalCost,
        valuationVerified: true,
        items: dispatchLines.map((line: any) => ({
          invoiceLineId: line.invoiceLineId,
          inventoryItemId: line.inventoryItemId,
          itemName: line.itemName,
          quantity: line.quantity,
          unit: line.unit,
          unitCost: line.unitCost,
          totalCost: line.totalCost,
        })),
      },
      lines: [
        { accountId: mappings.costOfSales, debit: totalCost, credit: 0 },
        { accountId: mappings.inventoryAsset, debit: 0, credit: totalCost },
      ],
    }, { id: req.staff?.id ?? "system", name: req.staff?.name ?? "Finance automation" });
    if (financePosting.status !== "Posted") {
      throw new InvoiceDispatchError(409, financePosting.reason || "Accounting mappings need review; no stock was changed.");
    }

    const byInvoice = await loadInvoiceDispatches(client, [invoiceId]);
    const dispatch = (byInvoice.get(invoiceId) ?? []).find((row: any) => row.id === dispatchId);
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json(dispatch);
  } catch (error: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    if (error instanceof InvoiceDispatchError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    req.log.error({ err: error, invoiceId }, "Could not dispatch invoice stock");
    res.status(500).json({ error: "Stock dispatch failed. No stock or ledger changes were committed." });
  } finally {
    client.release();
  }
});

export default router;
