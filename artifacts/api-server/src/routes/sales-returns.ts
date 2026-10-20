import { Router } from "express";
import { pool } from "@workspace/db";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { reverseInvoiceJournal, money } from "../lib/purchase-credit-policy";
import { postInventoryMovement } from "../lib/inventory-posting";

const router = Router();
const STATUSES = ["Pending", "Approved", "Refunded", "Rejected"];
// A return is only credited to the books once, whichever path staff take to get there.
const CREDITED_STATUSES = new Set(["Approved", "Refunded"]);

// GET /api/sales-returns
router.get("/sales-returns", async (_req, res) => {
  try {
    const { rows: returns } = await pool.query(
      `SELECT id, no, date, invoice_ref, customer, branch, reason, status, notes FROM sales_returns ORDER BY date DESC`
    );
    const { rows: lines } = await pool.query(
      `SELECT return_id, item, qty, unit_price::float AS unit_price FROM sales_return_lines`
    );
    const linesByReturn: Record<string, any[]> = {};
    for (const l of lines) {
      if (!linesByReturn[l.return_id]) linesByReturn[l.return_id] = [];
      linesByReturn[l.return_id].push({ item: l.item, qty: l.qty, unitPrice: l.unit_price });
    }
    res.json(returns.map(r => ({ ...r, invoiceRef: r.invoice_ref, lines: linesByReturn[r.id] ?? [] })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// POST /api/sales-returns
router.post("/sales-returns", async (req, res) => {
  try {
    const { invoiceRef, customer, branch, reason, date, notes, lines = [] } = req.body;
    const { rows: cnt } = await pool.query(`SELECT COUNT(*) FROM sales_returns`);
    const next = parseInt(cnt[0].count) + 1;
    const id = `sr${Date.now()}`;
    const no = `SR-2026-${String(next).padStart(3, "0")}`;
    const returnDate = date || new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    await pool.query(
      `INSERT INTO sales_returns(id,no,date,invoice_ref,customer,branch,reason,status,notes) VALUES($1,$2,$3,$4,$5,$6,$7,'Pending',$8)`,
      [id, no, returnDate, invoiceRef, customer, branch, reason, notes || ""]
    );
    for (const l of lines) {
      if (l.item?.trim()) {
        await pool.query(
          `INSERT INTO sales_return_lines(return_id,item,qty,unit_price) VALUES($1,$2,$3,$4)`,
          [id, l.item, l.qty || 1, l.unitPrice || 0]
        );
      }
    }
    const { rows } = await pool.query(
      `SELECT id,no,date,invoice_ref,customer,branch,reason,status,notes FROM sales_returns WHERE id=$1`, [id]
    );
    res.status(201).json({ ...rows[0], invoiceRef: rows[0].invoice_ref, lines });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/**
 * Resolves a free-typed invoice reference against the back-office invoice
 * store only. Legacy `invoices` have no amount_due column and (as far as
 * this codebase posts) no verifiable original journal, so a return against
 * one is recorded as a NeedsReview finance event rather than guessed.
 */
async function resolveBackOfficeInvoice(client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> }, ref: string) {
  const trimmed = String(ref ?? "").trim();
  if (!trimmed) return undefined;
  const { rows } = await client.query(
    `SELECT * FROM back_office_invoices WHERE no=$1 OR id=$1 FOR UPDATE`,
    [trimmed],
  );
  return rows[0];
}

// PATCH /api/sales-returns/:id/status
router.patch("/sales-returns/:id/status", async (req, res) => {
  const { status } = req.body;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: "Invalid status" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: currentRows } = await client.query(`SELECT * FROM sales_returns WHERE id=$1 FOR UPDATE`, [req.params.id]);
    if (!currentRows.length) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Not found" }); }
    const current = currentRows[0];
    if (CREDITED_STATUSES.has(current.status) && !CREDITED_STATUSES.has(status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "This return already posted a credit and cannot move back to Pending or Rejected. Record a separate correction instead." });
    }
    const { rows } = await client.query(
      `UPDATE sales_returns SET status=$1 WHERE id=$2 RETURNING id,no,status,date,invoice_ref,customer,branch,notes`,
      [status, req.params.id],
    );
    const salesReturn = rows[0];

    if (CREDITED_STATUSES.has(status) && !CREDITED_STATUSES.has(current.status)) {
      const { rows: returnLines } = await client.query(
        `SELECT item, qty, unit_price::float AS unit_price FROM sales_return_lines WHERE return_id=$1`,
        [salesReturn.id],
      );
      const creditTotal = money(returnLines.reduce((sum, l) => sum + Number(l.qty) * Number(l.unit_price), 0));
      const invoice = await resolveBackOfficeInvoice(client, salesReturn.invoice_ref);

      let lines: any[] | undefined;
      let reason: string | undefined;
      if (!invoice) {
        reason = `Invoice reference "${salesReturn.invoice_ref}" does not match a back-office invoice. Supplier-style credit note recorded; an accountant must review the GL and AR impact manually.`;
      } else if (creditTotal <= 0) {
        reason = "Return has no priced lines to credit.";
      } else {
        const original = (await client.query(
          `SELECT j.id, j.lines FROM finance_posting_events f
           JOIN journal_entries j ON j.id = f.journal_id
           WHERE f.source_type='invoice' AND f.source_id=$1 AND f.event_type='issued'
             AND f.status='Posted' AND j.status='Posted'`,
          [invoice.id],
        )).rows[0];
        lines = original ? reverseInvoiceJournal(original.lines, Number(invoice.total), Math.min(creditTotal, Number(invoice.total))) : undefined;
        if (!lines) {
          reason = "No complete, posted source-invoice journal was verified. AR credit is not recorded; an accountant must review the GL reversal.";
        }
      }

      await createFinancePostingEvent(client, {
        sourceType: "sales_return", sourceId: salesReturn.id, eventType: "approved",
        description: `Sales return ${salesReturn.no} / ${salesReturn.invoice_ref}`,
        date: salesReturn.date, branch: salesReturn.branch, createdBy: req.staff?.name,
        sourcePayload: {
          invoiceId: invoice?.id ?? null, invoiceRef: salesReturn.invoice_ref,
          amount: creditTotal, stockEffect: "increase",
        },
        lines, reason,
      }, req.staff ? { id: req.staff.id, name: req.staff.name } : undefined);

      if (invoice && lines) {
        const newDue = Math.max(0, Number(invoice.amount_due) - Math.min(creditTotal, Number(invoice.total)));
        await client.query(
          `UPDATE back_office_invoices SET amount_due=$1, status=$2, updated_at=NOW() WHERE id=$3`,
          [newDue.toFixed(3), newDue === 0 ? "Paid" : "Unpaid", invoice.id],
        );
      }

      await postInventoryMovement(client, {
        sourceType: "sales_return", sourceId: salesReturn.id, eventType: "approved",
        branch: salesReturn.branch, createdBy: req.staff?.name,
        lines: returnLines.map(l => ({ itemName: String(l.item), quantity: Number(l.qty) })),
      });
    }

    await client.query("COMMIT");
    res.json(salesReturn);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

export default router;
