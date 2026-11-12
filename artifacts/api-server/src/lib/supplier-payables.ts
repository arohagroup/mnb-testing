import { resolveFinanceMappings } from "./finance-account-mappings";
import { money, normalizedName } from "./purchase-credit-policy";
import type { FinancePostingClient } from "./finance-posting";
import { RESTAURANT_OUTLETS } from "./outlets";
import { openingSubledger } from "./opening-balances";

const linesOf = (j: any): any[] => Array.isArray(j?.lines) ? j.lines : JSON.parse(j?.lines || "[]");
const fail = (message: string, statusCode = 409): never => { throw Object.assign(new Error(message), { statusCode }); };

/** Invoice balances are document balances, not fabricated ledger opening balances. */
export function invoiceBalance(invoice: any, payments: any[], credits: any[]) {
  const paid = money(payments.filter(p => String(p.purchase_invoice_id) === String(invoice.id)
    && p.status === "Completed" && (p.currency ?? "BHD") === "BHD").reduce((n, p) => n + Number(p.amount), 0));
  const credit = money(credits.filter(c => String(c.source_invoice_id) === String(invoice.id)
    && c.status === "Confirmed").reduce((n, c) => n + Number(c.total), 0));
  const balance = money(Number(invoice.total) - paid - credit);
  return { paid, credit, balance, outstanding: Math.max(0, balance), supplierCredit: Math.max(0, -balance) };
}

export async function verifiedInvoiceJournal(client: FinancePostingClient, invoice: any) {
  const original = (await client.query(`SELECT j.* FROM finance_posting_events f
    JOIN journal_entries j ON j.id=f.journal_id
    WHERE f.source_type='purchase_entry' AND f.source_id=$1 AND f.event_type='received'
      AND f.status='Posted' AND j.status='Posted'`, [String(invoice.id)])).rows[0];
  if (!original) return undefined;
  const reversed = (await client.query(`SELECT id FROM journal_entries
    WHERE status NOT IN ('Rejected','Cancelled') AND description LIKE $1 LIMIT 1`,
    [`Reversal of journal ${original.id} (%`])).rows.length;
  if (reversed) return undefined;
  const lines = linesOf(original);
  const credit = lines.filter(l => Number(l.credit) > 0);
  if (credit.length !== 1 || Math.abs(Number(credit[0].credit) - Number(invoice.total)) > 0.0005) return undefined;
  const account = (await client.query("SELECT * FROM accounts WHERE id=$1", [credit[0].accountId])).rows[0];
  if (account?.type !== "Liabilities") return undefined;
  return { journal: original, accountId: String(account.id) };
}

export async function allocateInvoicePayment(client: FinancePostingClient, payment: any, excludeId?: string) {
  if (!payment.invoiceId) fail("Select a finalized supplier invoice before completing this payment.", 400);
  if (payment.currency !== "BHD") fail("Invoice payments must use BHD.", 400);
  const invoice = (await client.query("SELECT * FROM purchase_entries WHERE id=$1 FOR UPDATE", [payment.invoiceId])).rows[0];
  if (!invoice) fail("Supplier invoice not found.", 404);
  if (!["Received", "Paid"].includes(invoice.status)) fail("Finalize the supplier invoice to Received before paying it.");
  if (normalizedName(invoice.vendor) !== normalizedName(payment.vendorName)) fail("This invoice belongs to a different supplier.");
  const source = await verifiedInvoiceJournal(client, invoice);
  if (!source) return fail("Resolve the supplier invoice's finance posting before recording payment.");
  const payments = (await client.query("SELECT * FROM vendor_payments WHERE purchase_invoice_id=$1 AND ($2::text IS NULL OR id<>$2)",
    [invoice.id, excludeId ?? null])).rows;
  const credits = (await client.query("SELECT * FROM purchase_returns WHERE source_invoice_id=$1 AND status='Confirmed'", [invoice.id])).rows;
  const balance = invoiceBalance(invoice, payments, credits);
  if (!Number.isFinite(payment.amount) || payment.amount <= 0 || payment.amount > balance.outstanding + 0.0005) {
    fail(`Payment exceeds this invoice's unpaid balance of BHD ${balance.outstanding.toFixed(3)}.`);
  }
  return { ...invoice, payableAccountId: source.accountId };
}

export async function supplierPayableReport(client: FinancePostingClient, allowed: (branch: string) => boolean, global: boolean) {
  const openingBalances = await openingSubledger(client, "vendor", branch => global || allowed(branch));
  const invoices = (await client.query(`SELECT p.*, g.no AS goods_receipt_no,
      COALESCE(po.no, NULLIF(g.po_ref, '')) AS purchase_order_no
    FROM purchase_entries p
    LEFT JOIN goods_receiving g ON g.id=p.goods_receipt_id
    LEFT JOIN purchase_orders po ON po.no=g.po_ref OR po.id::text=g.po_ref
    WHERE p.status IN ('Received','Paid')
    ORDER BY p.date DESC,p.id DESC`)).rows
    .filter(i => global || (i.branch && allowed(i.branch)));
  const payments = (await client.query(`SELECT p.*, COALESCE(i.branch, po.branch) AS branch,
      COALESCE(ba.name, ba.bank_name, p.bank) AS bank_name
    FROM vendor_payments p
    LEFT JOIN purchase_entries i ON i.id=p.purchase_invoice_id
    LEFT JOIN purchase_orders po ON po.id::text=p.po_ref OR po.no=p.po_ref
    LEFT JOIN bank_accounts ba ON ba.id::text=p.bank
    ORDER BY p.date DESC`)).rows;
  const credits = (await client.query("SELECT * FROM purchase_returns WHERE status='Confirmed' ORDER BY date DESC")).rows;
  const ids = new Set(invoices.map(i => String(i.id)));
  const visiblePayments = payments.filter(p => global || ids.has(String(p.purchase_invoice_id)));
  const rows = [];
  const accountIds = new Set<string>();
  for (const opening of openingBalances) accountIds.add(opening.ledgerAccountId);
  for (const invoice of invoices) {
    const source = await verifiedInvoiceJournal(client, invoice);
    if (source) accountIds.add(source.accountId);
    const b = invoiceBalance(invoice, visiblePayments, credits);
    rows.push({ ...invoice, paidAmount: b.paid, creditAmount: b.credit, outstandingAmount: b.outstanding,
      supplierCredit: b.supplierCredit, netBalance: b.balance, postingStatus: source ? "Posted" : "NeedsReview" });
  }
  const settings = (await client.query("SELECT value FROM company_settings WHERE key='finance_account_mappings'")).rows[0]?.value;
  const stored = typeof settings === "string" ? JSON.parse(settings) : (settings ?? {});
  const mappedBranches = [...new Set([
    ...Object.keys(stored.branchMappings ?? {}),
    ...invoices.map(i => String(i.branch ?? "")).filter(Boolean),
  ])].filter(branch => (RESTAURANT_OUTLETS as readonly string[]).includes(branch));
  for (const branch of mappedBranches) {
    if (!global && !allowed(branch)) continue;
    const mapping = resolveFinanceMappings(stored, branch);
    if (mapping.accountsPayable) accountIds.add(String(mapping.accountsPayable));
  }
  const accounts = (await client.query("SELECT * FROM accounts WHERE type='Liabilities'")).rows
    .filter(a => accountIds.has(String(a.id)));
  let scopeLimited = false;
  let ledgerBalance: number | null = accounts.length ? money(accounts.reduce((n, a) => n + Number(a.balance), 0)) : null;
  if (!global && accounts.length) {
    const posted = (await client.query("SELECT branch,lines FROM journal_entries WHERE status='Posted'")).rows;
    let scopedBalance = 0;
    for (const account of accounts) {
      let allMovement = 0;
      let scopedMovement = 0;
      for (const journal of posted) for (const line of linesOf(journal)) {
        if (String(line.accountId) !== String(account.id)) continue;
        const movement = Number(line.credit || 0) - Number(line.debit || 0);
        allMovement += movement;
        if (allowed(String(line.branch || journal.branch))) scopedMovement += movement;
      }
      const inheritedOpening = money(Number(account.balance) - allMovement);
      if (account.branch === "All Branches" && Math.abs(inheritedOpening) > 0.0005) scopeLimited = true;
      scopedBalance += scopedMovement + (allowed(account.branch) ? inheritedOpening : 0);
    }
    ledgerBalance = scopeLimited ? null : money(scopedBalance);
  }
  const netBalance = money(rows.reduce((n, i) => n + i.netBalance, 0) + openingBalances.reduce((n, i) => n + i.netBalance, 0));
  const unallocatedPayments = visiblePayments.filter(p => p.status === "Completed"
    && (!p.purchase_invoice_id || !ids.has(String(p.purchase_invoice_id))));
  const review = (await client.query(`SELECT f.id,f.source_type,f.source_id,f.reason,j.branch
    FROM finance_posting_events f LEFT JOIN journal_entries j ON j.id=f.journal_id
    WHERE f.status='NeedsReview' AND f.source_type IN ('purchase_entry','purchase_return','vendor_payment')
    ORDER BY f.updated_at DESC`)).rows.filter(f => global
      || (f.source_type === "purchase_entry" && ids.has(String(f.source_id)))
      || (f.source_type === "purchase_return" && credits.some(c => String(c.id) === String(f.source_id) && allowed(c.branch)))
      || (f.source_type === "vendor_payment" && visiblePayments.some(p => String(p.id) === String(f.source_id))));
  const difference = ledgerBalance === null ? null : money(ledgerBalance - netBalance);
  return { invoices: rows, payments: visiblePayments, unallocatedPayments, needsReview: review, openingBalances,
    reconciliation: { documentBalance: netBalance, ledgerBalance, difference, scopeLimited,
      reconciled: difference !== null && Math.abs(difference) < 0.0005 && !unallocatedPayments.length
        && !review.length && rows.every(i => i.postingStatus === "Posted") } };
}
