import { Router } from "express";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { db, pool } from "@workspace/db";
import { backOfficeInvoices, invoiceLines } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createFinancePostingEventTransactionally } from "../lib/finance-posting";
import { getConfiguredInvoiceVatRate, loadTaxSettings } from "../lib/tax-calculations";

const router = Router();
const isFinalInvoiceStatus = (status: unknown) => ["Unpaid", "Issued", "Paid", "Credited"].includes(String(status));
const roundMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;

function calculateInvoiceAmounts(lines: any[], taxSettings: Awaited<ReturnType<typeof loadTaxSettings>>) {
  if (!Array.isArray(lines) || lines.some((line: any) =>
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

async function postInvoiceIssue(row: any, eventType: "issued" | "settlement") {
  const { rows } = await pool.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  let mappings: any = {};
  try { mappings = resolveFinanceMappings(rows[0]?.value, row.branch); } catch { mappings = {}; }
  const total = Number(row.total);
  const net = Number(row.subtotal);
  const vat = Number(row.vat);
  const lines = eventType === "issued" && mappings.accountsReceivable && mappings.salesRevenue &&
    (vat === 0 || mappings.vatControl) && Number.isFinite(total) && Number.isFinite(net) && Number.isFinite(vat) && vat >= 0
    ? [{ accountId: mappings.accountsReceivable, debit: total, credit: 0 }, { accountId: mappings.salesRevenue, debit: 0, credit: net }, ...(vat ? [{ accountId: mappings.vatControl, debit: 0, credit: vat }] : [])]
    : undefined;
  return createFinancePostingEventTransactionally(pool, {
    sourceType: "invoice", sourceId: String(row.id), eventType,
    sourcePayload: { total: row.total, subtotal: row.subtotal, vat: row.vat }, lines,
    reason: eventType === "settlement" ? "Paid invoice has no receipt/payment account event" : "AR, revenue, and VAT mappings plus stored amounts are required",
    description: `Invoice ${row.no || row.id}`, date: row.date, branch: row.branch,
  });
}

router.get("/invoices", async (req, res) => {
  try {
    const invs  = await db.select().from(backOfficeInvoices).orderBy(backOfficeInvoices.date);
    const lines = await db.select().from(invoiceLines);
    const result = invs.map(inv => ({
      ...inv,
      lines: lines.filter(l => l.invoiceId === inv.id),
    }));
    res.json(result);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/invoices/:id", async (req, res) => {
  try {
    const [inv] = await db.select().from(backOfficeInvoices).where(eq(backOfficeInvoices.id, req.params.id));
    if (!inv) return res.status(404).json({ error: "Not found" });
    const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id));
    res.json({ ...inv, lines });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/invoices", async (req, res) => {
  try {
    const { id, lines = [], ...body } = req.body;
    const status = body.status ?? "Draft";
    if (!["Draft", "Issued", "Unpaid"].includes(String(status))) {
      res.status(400).json({ error: "Create invoices as Draft, Issued, or Unpaid. Record a receipt to mark an invoice Paid." });
      return;
    }
    const taxSettings = await loadTaxSettings(pool);
    const totals = calculateInvoiceAmounts(lines, taxSettings);
    const count = await db.select().from(backOfficeInvoices);
    const no = body.no || `BOI-${new Date().getFullYear()}-${String(count.length + 1).padStart(3, "0")}`;
    const newId = id || no;
    const amountDue = ["Issued", "Unpaid"].includes(String(status)) ? totals.total : 0;
    const [inv] = await db.insert(backOfficeInvoices)
      .values({
        id: newId, no, ...body, status,
        subtotal: totals.subtotal.toFixed(3), vat: totals.vat.toFixed(3),
        total: totals.total.toFixed(3), amountDue: amountDue.toFixed(3),
      })
      .returning();
    if (lines.length > 0) {
      await db.insert(invoiceLines).values(
        lines.map((l: any) => ({
          invoiceId: newId, description: l.description, qty: String(l.qty),
          unit: l.unit || "svc", unitPrice: String(l.unitPrice), total: String(l.qty * l.unitPrice),
        }))
      );
    }
    const savedLines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, newId));
    if (["Unpaid", "Issued"].includes(status)) {
      await postInvoiceIssue(inv, "issued");
    }
    res.status(201).json({ ...inv, lines: savedLines });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/invoices/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(backOfficeInvoices).where(eq(backOfficeInvoices.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (current.status === "Credited") {
      res.status(409).json({ error: "This invoice was credited. It cannot be reissued or cancelled again." });
      return;
    }
    if (isFinalInvoiceStatus(current.status)) {
      res.status(409).json({ error: "Finalized invoices cannot be edited; use a credit note or reversal workflow" });
      return;
    }
    const { id, lines, createdAt, updatedAt, ...body } = req.body;
    if (body.status === "Paid") {
      res.status(409).json({ error: "Record a receipt before marking an invoice Paid." });
      return;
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
      await postInvoiceIssue(inv, "issued");
    }
    const savedLines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, req.params.id));
    res.json({ ...inv, lines: savedLines });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.patch("/invoices/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const [current] = await db.select().from(backOfficeInvoices).where(eq(backOfficeInvoices.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (!["Draft", "Issued", "Unpaid", "Cancelled"].includes(status)) {
      res.status(400).json({ error: "Invalid invoice status" });
      return;
    }
    if (current.status === status) {
      res.json(current);
      return;
    }
    if (isFinalInvoiceStatus(current.status) &&
      !(["Issued", "Unpaid"].includes(String(current.status)) && status === "Paid")) {
      res.status(409).json({ error: "Finalized invoices cannot be downgraded or cancelled; use a credit note or reversal workflow" });
      return;
    }
    const amountDue = status === "Draft" ? "0" : current.total;
    const [inv] = await db.update(backOfficeInvoices)
      .set({ status, amountDue, updatedAt: new Date() })
      .where(eq(backOfficeInvoices.id, req.params.id)).returning();
    if (!isFinalInvoiceStatus(current.status) && isFinalInvoiceStatus(status)) await postInvoiceIssue(inv, "issued");
    res.json(inv);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
