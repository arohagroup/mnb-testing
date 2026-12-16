import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { reverseInvoiceJournal, money } from "../lib/purchase-credit-policy";
import { assertJournalScope } from "../lib/accounting-rules";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";

const router = Router();
const STATUSES = ["Pending", "Approved", "Refunded", "Rejected"];
// A return is only credited to the books once, whichever path staff take to get there.
const CREDITED_STATUSES = new Set(["Approved", "Refunded"]);

// GET /api/sales-returns
router.get("/sales-returns", async (_req, res) => {
  try {
    const { rows: returns } = await pool.query(
      `SELECT r.*, f.status AS credit_posting_status, f.reason AS credit_posting_reason,
        COALESCE((SELECT sum(amount) FROM sales_return_refunds p WHERE p.return_id=r.id),0) AS refunded_amount
       FROM sales_returns r LEFT JOIN finance_posting_events f
       ON f.source_type='sales_return' AND f.source_id=r.id AND f.event_type='approved'
       ORDER BY r.date DESC`
    );
    const { rows: lines } = await pool.query(
      `SELECT return_id, item, qty, unit_price::float AS unit_price FROM sales_return_lines`
    );
    const linesByReturn: Record<string, any[]> = {};
    for (const l of lines) {
      if (!linesByReturn[l.return_id]) linesByReturn[l.return_id] = [];
      linesByReturn[l.return_id].push({ item: l.item, qty: l.qty, unitPrice: l.unit_price });
    }
    res.json(returns.filter(r => { try { assertJournalScope(_req.staff,r); return true; } catch { return false; } })
      .map(r => ({ ...r, invoiceRef: r.invoice_ref, lines: linesByReturn[r.id] ?? [] })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// POST /api/sales-returns
router.post("/sales-returns", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('sales-return-number'))");
    const { invoiceRef, customer, branch, reason, date, notes, lines = [] } = req.body;
    const { rows: cnt } = await client.query(`SELECT COUNT(*) FROM sales_returns`);
    const next = parseInt(cnt[0].count) + 1;
    const id = `sr-${randomUUID()}`;
    const no = `SR-2026-${String(next).padStart(3, "0")}`;
    assertJournalScope(req.staff, { branch });
    const returnDate = date || new Date().toISOString().slice(0,10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(returnDate) || !Array.isArray(lines) || !lines.length ||
      lines.some((line: any) => !line.item?.trim() || !Number.isInteger(Number(line.qty)) || Number(line.qty)<=0 ||
        !Number.isFinite(Number(line.unitPrice)) || Number(line.unitPrice)<0)) {
      throw Object.assign(new Error("Provide a valid date and positive item quantities with valid prices."), { statusCode: 400 });
    }
    const trimmedRef = String(invoiceRef ?? "").trim();
    if (trimmedRef) {
      const requestedTotal = money(lines.reduce((sum: number, l: any) => sum + Number(l.qty) * Number(l.unitPrice), 0));
      const { rows: priorRows } = await client.query(
        `SELECT COALESCE(SUM(l.qty * l.unit_price), 0)::float AS prior_total
         FROM sales_returns r
         JOIN sales_return_lines l ON l.return_id = r.id
         WHERE r.invoice_ref = $1 AND r.status <> 'Rejected'`,
        [trimmedRef],
      );
      const priorTotal = money(Number(priorRows[0]?.prior_total ?? 0));

      const { rows: posOrderRows } = await client.query(
        `SELECT id, order_no, amount::float AS amount FROM orders WHERE id = $1 OR order_no = $1 LIMIT 1`,
        [trimmedRef],
      );
      if (posOrderRows.length > 0) {
        const orderAmount = money(Number(posOrderRows[0].amount ?? 0));
        if (money(priorTotal + requestedTotal) > orderAmount + 0.001) {
          throw Object.assign(
            new Error(`Return total (${money(priorTotal + requestedTotal).toFixed(3)}) exceeds the original POS order amount (${orderAmount.toFixed(3)}).`),
            { statusCode: 400 },
          );
        }
      } else {
        const { rows: boRows } = await client.query(
          `SELECT id, no, total::float AS total FROM back_office_invoices WHERE id = $1 OR no = $1 LIMIT 1`,
          [trimmedRef],
        );
        if (boRows.length > 0) {
          const invoiceTotal = money(Number(boRows[0].total ?? 0));
          if (money(priorTotal + requestedTotal) > invoiceTotal + 0.001) {
            throw Object.assign(
              new Error(`Return total (${money(priorTotal + requestedTotal).toFixed(3)}) exceeds the original invoice amount (${invoiceTotal.toFixed(3)}).`),
              { statusCode: 400 },
            );
          }
        }
      }
    }
    await client.query(
      `INSERT INTO sales_returns(id,no,date,invoice_ref,customer,branch,reason,status,notes) VALUES($1,$2,$3,$4,$5,$6,$7,'Pending',$8)`,
      [id, no, returnDate, invoiceRef, customer, branch, reason, notes || ""]
    );
    for (const l of lines) {
      if (l.item?.trim()) {
        await client.query(
          `INSERT INTO sales_return_lines(return_id,item,qty,unit_price) VALUES($1,$2,$3,$4)`,
          [id, l.item, l.qty || 1, l.unitPrice || 0]
        );
      }
    }
    const { rows } = await client.query(
      `SELECT id,no,date,invoice_ref,customer,branch,reason,status,notes FROM sales_returns WHERE id=$1`, [id]
    );
    await client.query("COMMIT");
    res.status(201).json({ ...rows[0], invoiceRef: rows[0].invoice_ref, lines });
  } catch (e: any) { await client.query("ROLLBACK"); res.status(e.statusCode??500).json({ error: e.message }); }
  finally { client.release(); }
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
  if (status === "Refunded") return res.status(409).json({ error: "Use Record Refund to record an actual payout. A status change cannot move cash." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: currentRows } = await client.query(`SELECT * FROM sales_returns WHERE id=$1 FOR UPDATE`, [req.params.id]);
    if (!currentRows.length) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Not found" }); }
    const current = currentRows[0];
    assertJournalScope(req.staff,current);
    if (current.status === "Refunded") throw Object.assign(new Error("A refunded return cannot be changed; record a separate correction."), { statusCode: 409 });
    if (CREDITED_STATUSES.has(current.status) && !CREDITED_STATUSES.has(status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "This return already posted a credit and cannot move back to Pending or Rejected. Record a separate correction instead." });
    }
    const { rows } = await client.query(
      `UPDATE sales_returns SET status=$1 WHERE id=$2 RETURNING *`,
      [status, req.params.id],
    );
    const salesReturn = rows[0];

    if (status === "Approved" && (!CREDITED_STATUSES.has(current.status) || current.credited_amount === null)) {
      const { rows: returnLines } = await client.query(
        `SELECT item, qty, unit_price::float AS unit_price FROM sales_return_lines WHERE return_id=$1`,
        [salesReturn.id],
      );
      const creditTotal = money(returnLines.reduce((sum, l) => sum + Number(l.qty) * Number(l.unit_price), 0));
      let invoice = await resolveBackOfficeInvoice(client, salesReturn.invoice_ref);
      const saleType = invoice ? "invoice" : "pos_order";
      if (!invoice) invoice = (await client.query(
        `SELECT id,amount AS total,0 AS amount_due,location AS branch,status FROM orders
         WHERE (id=$1 OR order_no=$1) AND status='Served' FOR UPDATE`,
        [String(salesReturn.invoice_ref ?? "").trim()],
      )).rows[0];

      let lines: any[] | undefined;
      let reason: string | undefined;
      let originalDebit: any;
      if (!invoice) {
        reason = `Reference "${salesReturn.invoice_ref}" does not match an issued customer invoice or finalized POS sale. An accountant must review it; no credit or payout was posted.`;
      } else if (creditTotal <= 0) {
        reason = "Return has no priced lines to credit.";
      } else if (invoice.branch !== salesReturn.branch) {
        reason = "Return and source invoice must belong to the same branch.";
      } else if (money(creditTotal) !== money(Number(invoice.total))) {
        reason = "Partial or differently valued returns require accountant review of the original item/tax split. Automatic credit supports the full original invoice total only.";
      } else {
        const prior = (await client.query(
          `SELECT id FROM finance_posting_events WHERE source_type='sales_return' AND status='Posted'
           AND source_id<>$1 AND source_payload->>'invoiceId'=$2`, [salesReturn.id, invoice.id],
        )).rows;
        if (prior.length) throw Object.assign(new Error("This invoice already has a posted credit. A second full credit is not allowed."), { statusCode: 409 });
        const original = (await client.query(
          `SELECT j.id, j.lines FROM finance_posting_events f
           JOIN journal_entries j ON j.id = f.journal_id
           WHERE f.source_type=$2 AND f.source_id=$1 AND f.event_type=$3
             AND f.status='Posted' AND j.status='Posted'`,
          [invoice.id, saleType, saleType === "invoice" ? "issued" : "served"],
        )).rows[0];
        const originalLines = typeof original?.lines === "string" ? JSON.parse(original.lines) : original?.lines ?? [];
        const debits = originalLines.filter((line: any) => Number(line.debit)>0);
        originalDebit = debits.length === 1 && money(Number(debits[0].debit)) === money(Number(invoice.total)) ? debits[0] : undefined;
        if (saleType === "pos_order") {
          const mapping = resolveFinanceMappings((await client.query(
            "SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"],
          )).rows[0]?.value,salesReturn.branch);
          originalDebit = mapping.accountsReceivable && money(debits.reduce((sum:number,line:any)=>sum+Number(line.debit),0)) === money(Number(invoice.total))
            ? { accountId:mapping.accountsReceivable } : undefined;
        }
        const reversals = original ? (await client.query(
          "SELECT id FROM journal_entries WHERE description LIKE $1", [`Reversal of journal ${original.id}%`],
        )).rows : [];
        lines = original && originalDebit && !reversals.length ? reverseInvoiceJournal(original.lines, Number(invoice.total), creditTotal) : undefined;
        if (lines && saleType === "pos_order") {
          // A paid POS credit creates customer credit first. Cash/card moves only when an actual refund is recorded.
          lines = [...lines.filter(line=>Number(line.debit)>0), { accountId:originalDebit.accountId,debit:0,credit:creditTotal }];
        }
        if (!lines) {
          reason = "No complete, posted source-invoice journal was verified. AR credit is not recorded; an accountant must review the GL reversal.";
        }
      }

      const posting = await createFinancePostingEvent(client, {
        sourceType: "sales_return", sourceId: salesReturn.id, eventType: "approved",
        description: `Sales return ${salesReturn.no} / ${salesReturn.invoice_ref}`,
        date: salesReturn.date, branch: salesReturn.branch, createdBy: req.staff?.name,
        sourcePayload: {
          invoiceId: invoice?.id ?? null, invoiceRef: salesReturn.invoice_ref, sourceDocumentType:saleType,
          amount: creditTotal, stockEffect: "none", manualReviewOnly: true,
        },
        lines, reason,
      }, req.staff ? { id: req.staff.id, name: req.staff.name } : undefined);

      if (invoice && lines && posting.status === "Posted") {
        const refundable = saleType === "pos_order" ? creditTotal : money(Math.max(0, creditTotal - Math.max(0, Number(invoice.amount_due))));
        const newDue = Math.max(0, Number(invoice.amount_due) - Math.min(creditTotal, Number(invoice.total)));
        if (saleType === "invoice") await client.query(
          `UPDATE back_office_invoices SET amount_due=$1, status=$2, updated_at=NOW() WHERE id=$3`,
          [newDue.toFixed(3), "Credited", invoice.id],
        );
        await client.query(
          `UPDATE sales_returns SET credited_amount=$1,refundable_amount=$2,credit_account_id=$3 WHERE id=$4`,
          [creditTotal,refundable,originalDebit.accountId,salesReturn.id],
        );
      }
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
