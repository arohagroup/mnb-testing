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

const router = Router();
const isFinalInvoiceStatus = (status: unknown) => ["Unpaid", "Issued", "Paid", "Credited"].includes(String(status));
const roundMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;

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
    const invoiceRecords = visibleInvoices.map(inv => ({
      ...inv,
      sourceType: inv.no.startsWith("BOI-") ? "back_office" : "manual",
      lines: lines.filter(l => l.invoiceId === inv.id),
      financePosting: postingByInvoice.get(String(inv.id)) ?? null,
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
    return res.json({ ...inv, lines, financePosting: postingRows[0] ?? null });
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
        `INSERT INTO invoice_lines (invoice_id,description,qty,unit,unit_price,total)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          newId, String(line.description).trim(), quantity, String(line.unit ?? "unit").trim() || "unit",
          unitPrice.toFixed(3), roundMilli(quantity * unitPrice).toFixed(3),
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

export default router;
