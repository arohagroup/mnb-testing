import type { FinancePostingClient } from "./finance-posting";
import { resolveFinanceMappings } from "./finance-account-mappings";
import { isGroup } from "./accounting-rules";

export const GRNI_FLOW = "grni_v1";
const fail = (message: string) => Object.assign(new Error(message), { statusCode: 409 });
const parse = (value: any) => typeof value === "string" ? JSON.parse(value) : value;
export const milli = (value: number) => Math.round(value * 1000);

export function receiptAccountingSnapshot(row: any) {
  const lines = parse(row.lines) ?? [];
  let amount = 0;
  let reason: string | undefined;
  if (!Array.isArray(lines) || !lines.length) reason = "Receipt lines are required for GRNI posting";
  else for (const line of lines) {
    const qty = Number(line.receivedQty ?? line.received_qty);
    const cost = Number(line.unitCost ?? line.unit_cost);
    if (!line.item || !Number.isFinite(qty) || qty < 0 || !Number.isFinite(cost) || cost < 0) {
      reason = "Every receipt line needs an item, valid received quantity and non-negative unit cost";
      break;
    }
    if (qty > 0 && cost <= 0) {
      reason = "Every received item needs a positive unit cost for GRNI posting";
      break;
    }
    amount += milli(qty * cost);
  }
  if (!reason && amount <= 0) reason = "A positive valued receipt is required for GRNI posting";
  return {
    accountingFlow: GRNI_FLOW, branch: row.branch, accountId: row.account_id ?? row.accountId ?? null,
    receivedValue: amount / 1000, receiptLines: lines, valuationError: reason,
  };
}

async function mappings(client: FinancePostingClient, branch?: string) {
  const result = await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"]);
  return resolveFinanceMappings(result.rows[0]?.value, branch);
}

export async function buildGrniReceiptLines(client: FinancePostingClient, payload: any) {
  if (payload?.accountingFlow !== GRNI_FLOW) return { reason: "Legacy receipts cannot be backfilled through GRNI" };
  if (payload.valuationError) return { reason: String(payload.valuationError) };
  const amount = Number(payload.receivedValue);
  if (!payload.accountId || !Number.isFinite(amount) || amount <= 0) return { reason: "Select a receipt account and provide a positive received value" };
  const map = await mappings(client, payload.branch);
  if (!map.grniClearing) return { reason: "Configure the GRNI clearing liability account in Chart of Accounts finance mappings" };
  if (map.grniClearing === payload.accountId) return { reason: "The receipt account and GRNI clearing account must be different" };
  const accounts = await client.query("SELECT * FROM accounts");
  const account = accounts.rows.find(a => a.id === payload.accountId);
  if (!account || account.status !== "Active") return { reason: "The receipt debit account is missing or inactive" };
  if (isGroup(account, accounts.rows)) return { reason: "The receipt debit account must be an active posting-level account, not a group" };
  if (!account || !["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"].includes(account.type)) {
    return { reason: "The receipt debit account must be an asset, inventory/cost or expense account" };
  }
  if (account.branch && payload.branch && ![payload.branch, "All Branches"].includes(account.branch)) {
    return { reason: `The receipt debit account belongs to ${account.branch}, not ${payload.branch}` };
  }
  const clearing = accounts.rows.find(a => a.id === map.grniClearing);
  if (!clearing || clearing.status !== "Active" || isGroup(clearing, accounts.rows)) {
    return { reason: "GRNI clearing must be an active posting-level liability account" };
  }
  if (clearing?.type !== "Liabilities") return { reason: "GRNI clearing must be a liability account" };
  return { lines: [
    { accountId: payload.accountId, debit: amount, credit: 0 },
    { accountId: map.grniClearing, debit: 0, credit: amount },
  ] };
}

/** Read the accounts actually posted, never a mapping that may since have changed. */
export async function loadReceiptPosting(client: FinancePostingClient, receiptId: number, lock = false) {
  const source = await client.query(`SELECT * FROM goods_receiving WHERE id=$1${lock ? " FOR UPDATE" : ""}`, [receiptId]);
  const receipt = source.rows[0];
  if (!receipt?.grni_flow || receipt.status !== "Posted") throw fail("Choose a new-flow Posted GRN; legacy receipts cannot be automatically matched");
  const events = await client.query(
    `SELECT f.*, j.lines AS journal_lines, j.status AS journal_status
     FROM finance_posting_events f LEFT JOIN journal_entries j ON j.id=f.journal_id
     WHERE f.source_type='goods_receiving' AND f.source_id=$1 AND f.event_type='posted'`,
    [String(receiptId)],
  );
  const event = events.rows[0];
  if (event?.status !== "Posted" || event.journal_status !== "Posted" || parse(event.source_payload)?.accountingFlow !== GRNI_FLOW) {
    throw fail("The GRN finance posting must be resolved in Finance Review before matching an invoice");
  }
  const reversals = await client.query(
    "SELECT id FROM journal_entries WHERE description LIKE $1 AND status NOT IN ('Rejected','Cancelled') LIMIT 1",
    [`Reversal of journal ${event.journal_id} (%`],
  );
  if (reversals.rows.length) throw fail("The GRN journal has an active reversal; resolve it with finance before matching or returning");
  const lines = parse(event.journal_lines);
  const debit = Array.isArray(lines) ? lines.find(l => Number(l.debit) > 0 && Number(l.credit) === 0) : null;
  const credit = Array.isArray(lines) ? lines.find(l => Number(l.credit) > 0 && Number(l.debit) === 0) : null;
  if (lines?.length !== 2 || !debit || !credit || milli(Number(debit.debit)) !== milli(Number(credit.credit))) {
    throw fail("The original GRN journal does not contain a verified two-sided GRNI entry");
  }
  return {
    receipt, debitAccountId: String(debit.accountId), grniAccountId: String(credit.accountId),
    originalValue: Number(debit.debit), journalId: event.journal_id,
  };
}

export async function receiptMatchDetails(client: FinancePostingClient, receiptId: number, excludeInvoiceId = 0) {
  const original = await loadReceiptPosting(client, receiptId, true);
  const matched = await client.query("SELECT id FROM purchase_entries WHERE goods_receipt_id=$1 AND id<>$2", [receiptId, excludeInvoiceId]);
  if (matched.rows.length) throw fail("This GRN is already matched to another invoice");
  const returns = await client.query(
    `SELECT r.total_value, f.status AS finance_status
     FROM goods_receiving_returns r LEFT JOIN finance_posting_events f
       ON f.source_type='goods_receiving_return' AND f.source_id=r.id::text AND f.event_type='recorded'
     WHERE r.source_grn_id=$1`, [receiptId],
  );
  if (returns.rows.some(r => Number(r.total_value) > 0 && r.finance_status !== "Posted")) {
    throw fail("Resolve this GRN's return finance postings before matching an invoice");
  }
  const returned = returns.rows.reduce((sum, r) => sum + milli(Number(r.total_value)), 0);
  const remainingValue = (milli(original.originalValue) - returned) / 1000;
  if (remainingValue <= 0) throw fail("This GRN has no remaining value to invoice");
  const receiptLines = parse(original.receipt.lines) ?? [];
  const vatRates = Array.isArray(receiptLines)
    ? receiptLines.map((line: any) => line.vatRate ?? line.vat_rate)
    : [];
  const normalizedRates = vatRates.map(Number);
  const vatRate = normalizedRates.length > 0 &&
    vatRates.every((rate: unknown) => rate !== undefined && rate !== null) &&
    normalizedRates.every((rate: number) => Number.isFinite(rate) && rate === normalizedRates[0])
    ? normalizedRates[0]
    : null;
  return { ...original, remainingValue, vatRate };
}

export async function validateInvoiceMatch(client: FinancePostingClient, receiptId: number, vendor: string, net: number, excludeInvoiceId = 0,
  detail?: { item: string; quantity: number; unitPrice: number }) {
  const match = await receiptMatchDetails(client, receiptId, excludeInvoiceId);
  if (String(match.receipt.vendor).trim().toLowerCase() !== vendor.trim().toLowerCase()) throw fail("The invoice vendor must match the selected GRN vendor");
  if (milli(net) !== milli(match.remainingValue)) throw fail(`This full-value match requires invoice goods value BHD ${match.remainingValue.toFixed(3)} before VAT`);
  const receivedLines = (parse(match.receipt.lines) ?? []).filter((l: any) => Number(l.receivedQty ?? l.received_qty) > 0);
  if (detail && receivedLines.length === 1) {
    const line = receivedLines[0];
    const cost = Number(line.unitCost ?? line.unit_cost);
    const expectedQuantity = match.remainingValue / cost;
    const normalize = (value: string) => String(value).trim().replace(/\s+/g, " ").toLowerCase();
    if (normalize(detail.item) !== normalize(line.item) || milli(detail.unitPrice) !== milli(cost)
        || milli(detail.quantity) !== milli(expectedQuantity)) {
      throw fail("Invoice item, quantity and unit price must match the remaining GRN goods. Resolve quantity or price differences before posting.");
    }
  }
  return match;
}

export async function buildMatchedInvoiceLines(client: FinancePostingClient, payload: any) {
  try {
    const original = await loadReceiptPosting(client, Number(payload.goodsReceiptId));
    const net = Number(payload.matchedReceiptValue);
    const total = Number(payload.total);
    const expectedNet = milli(Number(payload.quantity) * Number(payload.unitPrice)) / 1000;
    const vat = (milli(total) - milli(net)) / 1000;
    if (![net, total, expectedNet, vat].every(Number.isFinite) || net <= 0 || vat < 0 ||
        milli(net) !== milli(expectedNet) || milli(net) > milli(original.originalValue)) {
      return { reason: "The matched invoice goods value, GRN allocation and VAT do not reconcile" };
    }
    const map = await mappings(client, original.receipt.branch);
    if (!map.accountsPayable || (vat > 0 && !map.vatInputControl)) return { reason: "Configure Accounts Payable and Input VAT mappings before clearing GRNI" };
    if (map.accountsPayable === original.grniAccountId) return { reason: "Accounts Payable and GRNI clearing must be different accounts" };
    const accounts = await client.query("SELECT * FROM accounts");
    if (accounts.rows.find(a => a.id === map.accountsPayable)?.type !== "Liabilities" ||
        (vat > 0 && accounts.rows.find(a => a.id === map.vatInputControl)?.type !== "Assets")) {
      return { reason: "Accounts Payable must be a liability and Input VAT must be an asset account" };
    }
    return { lines: [
      { accountId: original.grniAccountId, debit: net, credit: 0 },
      ...(vat > 0 ? [{ accountId: map.vatInputControl, debit: vat, credit: 0 }] : []),
      { accountId: map.accountsPayable, debit: 0, credit: total },
    ] };
  } catch (error: any) {
    return { reason: error.message };
  }
}

export async function buildGrniReturnLines(client: FinancePostingClient, payload: any) {
  try {
    const original = await loadReceiptPosting(client, Number(payload.sourceGrnId));
    const amount = Number(payload.returnValue);
    if (!Number.isFinite(amount) || amount <= 0 || milli(amount) > milli(original.originalValue)) return { reason: "The return needs a valid original GRN value" };
    return { lines: [
      { accountId: original.grniAccountId, debit: amount, credit: 0 },
      { accountId: original.debitAccountId, debit: 0, credit: amount },
    ] };
  } catch (error: any) {
    return { reason: error.message };
  }
}
