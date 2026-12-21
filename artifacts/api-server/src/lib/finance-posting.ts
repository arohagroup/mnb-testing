import { randomUUID } from "node:crypto";
import { resolveFinanceMappings } from "./finance-account-mappings";
import { postJournalEntry, validateJournalLines } from "./approval-links";
import { isFixedAssetPostingAccount, isGroup, nextVoucherNumber } from "./accounting-rules";
import { GRNI_FLOW, buildGrniReceiptLines, buildGrniReturnLines, buildMatchedInvoiceLines } from "./grni-accounting";
import { financeVoucherTypeForSource } from "./finance-voucher-type";
import { rejectTraining } from "./cash-controls";

export type FinancePostingClient = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

export type FinancePostingPool = FinancePostingClient & {
  connect: () => Promise<FinancePostingClient & { release: () => void }>;
};

export type FinancePostingEventStatus = "Posted" | "NeedsReview";

export interface FinancePostingRequest {
  sourceType: string;
  sourceId: string;
  eventType: string;
  sourcePayload?: unknown;
  description: string;
  date?: string;
  branch?: string;
  createdBy?: string;
  lines?: unknown;
  reason?: string;
}

const json = (value: unknown) => JSON.stringify(value ?? {});

const readField = (row: any, ...keys: string[]) => {
  for (const key of keys) {
    if (row?.[key] !== undefined && row?.[key] !== null) return row[key];
  }
  return undefined;
};

function parseMappings(value: unknown) {
  if (!value) return {};
  if (typeof value === "object") return value as Record<string, any>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new Error("Stored finance account mappings are not valid JSON");
  }
}

async function readMappings(client: FinancePostingClient, branch?: string) {
  const result = await client.query(
    `SELECT value FROM company_settings WHERE key=$1`,
    ["finance_account_mappings"],
  );
  return resolveFinanceMappings(parseMappings(result.rows[0]?.value), branch);
}

/** Builds the POS sale journal from the immutable cart/tax/tender snapshot. */
export async function buildPosOrderLines(client: FinancePostingClient, payload: any) {
  let mappings: any;
  try {
    mappings = await readMappings(client, payload?.branch);
  } catch (error: any) {
    return { lines: undefined, reason: error?.message ?? "Finance account mappings could not be read" };
  }
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const payments = Array.isArray(payload?.payments) ? payload.payments : [];
  const subtotal = Number(payload?.subtotal);
  const discount = Number(payload?.discount ?? 0);
  const vat = Number(payload?.vat);
  const serviceCharge = Number(payload?.serviceCharge ?? 0);
  const itemVat = Number(payload?.itemVat ?? vat);
  const serviceChargeVat = Number(payload?.serviceChargeVat ?? 0);
  const vatInclusive = payload?.vatInclusive === true;
  const total = Number(payload?.amount);
  const milli = (value: number) => Math.round(value * 1000);
  if (!items.length || !payments.length || ![subtotal, discount, vat, serviceCharge, total].every(Number.isFinite)) {
    return { lines: undefined, reason: "POS cart items, tax totals, and tender allocations are required for automatic posting" };
  }
  if (items.some((item: any) => !item?.itemId || !item?.name ||
    !Number.isFinite(Number(item.quantity)) || !Number.isFinite(Number(item.unitPrice)) ||
    !Number.isFinite(Number(item.lineTotal)) ||
    milli(Number(item.lineTotal)) !== milli(Number(item.quantity) * Number(item.unitPrice)))) {
    return { lines: undefined, reason: "POS cart contains an incomplete item snapshot" };
  }
  if (payments.some((payment: any) => !payment?.paymentMethodId || !Number.isFinite(Number(payment.amount)))) {
    return { lines: undefined, reason: "POS tender snapshot contains an incomplete payment allocation" };
  }
  const expectedNet = subtotal - discount - (vatInclusive ? itemVat : 0);
  const expectedTotal = subtotal - discount + (vatInclusive ? 0 : itemVat) + serviceCharge + serviceChargeVat;
  if (milli(items.reduce((sum: number, item: any) => sum + Number(item.lineTotal), 0)) !== milli(subtotal) ||
      ![itemVat, serviceChargeVat].every(Number.isFinite) ||
      milli(vat) !== milli(itemVat + serviceChargeVat) ||
      milli(total) !== milli(expectedTotal) ||
      milli(payments.reduce((sum: number, payment: any) => sum + Number(payment.amount), 0)) !== milli(total)) {
    return { lines: undefined, reason: "POS cart, tax, total, and tender amounts do not reconcile" };
  }
  const tenderLines: any[] = [];
  for (const payment of payments) {
    const accountId = mappings.paymentMethodAccounts?.[payment.paymentMethodId];
    if (!accountId) {
      return { lines: undefined, reason: `No finance account mapping for payment method ${payment.paymentMethodId}` };
    }
    tenderLines.push({ accountId, debit: Number(payment.amount), credit: 0 });
  }
  if (!mappings.salesRevenue) return { lines: undefined, reason: "Sales revenue account mapping is required for POS posting" };
  if (vat > 0 && !mappings.vatControl) {
    return { lines: undefined, reason: "VAT payable account mapping is required for taxable POS sales" };
  }
  if (serviceCharge > 0 && !mappings.serviceChargeRevenue) {
    return { lines: undefined, reason: "Service-charge revenue account mapping is required for POS service charges" };
  }
  return {
    lines: [
      ...tenderLines,
      { accountId: mappings.salesRevenue, debit: 0, credit: expectedNet },
      ...(serviceCharge > 0 ? [{ accountId: mappings.serviceChargeRevenue, debit: 0, credit: serviceCharge }] : []),
      ...(vat > 0 ? [{ accountId: mappings.vatControl, debit: 0, credit: vat }] : []),
    ],
  };
}

export async function buildInvoiceReceiptLines(client: FinancePostingClient, payload: any) {
  let mappings: any;
  try {
    mappings = await readMappings(client, payload?.branch);
  } catch (error: any) {
    return { lines: undefined, reason: error?.message ?? "Finance account mappings could not be read" };
  }
  const amount = Number(payload?.amount);
  const paymentMethodId = readField(payload, "paymentMethodId", "payment_method_id");
  const paymentAccount = mappings.paymentMethodAccounts?.[String(paymentMethodId ?? "")];
  if (!Number.isFinite(amount) || amount <= 0) {
    return { lines: undefined, reason: "Invoice receipt amount must be greater than zero" };
  }
  if (!paymentAccount) {
    return { lines: undefined, reason: `No finance account mapping for payment method ${paymentMethodId ?? "(missing)"}` };
  }
  if (!mappings.accountsReceivable) {
    return { lines: undefined, reason: "Accounts receivable account mapping is required for invoice receipts" };
  }
  return {
    lines: [
      { accountId: paymentAccount, debit: amount, credit: 0 },
      { accountId: mappings.accountsReceivable, debit: 0, credit: amount },
    ],
  };
}

async function buildRetryLines(
  client: FinancePostingClient,
  event: any,
  payload: any,
): Promise<{ supported: boolean; lines?: unknown; reason?: string }> {
  const sourceType = String(event.source_type);
  const eventType = String(event.event_type);
  const amountOf = (...keys: string[]) => Number(readField(payload, ...keys));
  if (sourceType === "goods_receiving" && eventType === "posted" && payload.accountingFlow === GRNI_FLOW) {
    return { supported: true, ...(await buildGrniReceiptLines(client, payload)) };
  }
  if (sourceType === "goods_receiving_return" && eventType === "recorded" && payload.accountingFlow === GRNI_FLOW) {
    return { supported: true, ...(await buildGrniReturnLines(client, payload)) };
  }
  if (sourceType === "purchase_entry" && eventType === "received" && payload.accountingFlow === GRNI_FLOW) {
    return { supported: true, ...(await buildMatchedInvoiceLines(client, payload)) };
  }
  if (sourceType === "purchase_return" && eventType === "confirmed") {
    return { supported: true, lines: payload.originalJournalVerified && payload.originalJournalId && Array.isArray(payload.lines) ? payload.lines : undefined };
  }
  if (sourceType === "expense" && eventType === "payment") {
    const approvalEvent = await client.query(
      `SELECT status,source_payload FROM finance_posting_events
       WHERE source_type='expense' AND source_id=$1 AND event_type='approved'`,
      [event.source_id],
    );
    if (approvalEvent.rows[0]?.status !== "Posted") {
      return { supported: true, reason: "The expense liability journal must post before its payment can clear Accounts Payable." };
    }
    const approvedPayload = typeof approvalEvent.rows[0]?.source_payload === "string"
      ? JSON.parse(approvalEvent.rows[0].source_payload)
      : approvalEvent.rows[0]?.source_payload ?? {};
    const approvedCredit = (Array.isArray(approvedPayload.lines) ? approvedPayload.lines : [])
      .find((line: any) => Number(line.credit) > 0);
    const payableAccountId = readField(payload, "payableAccountId", "payable_account_id") ?? approvedCredit?.accountId;
    const paymentAccountId = readField(payload, "paymentAccountId", "payment_account_id");
    const amount = amountOf("amount");
    const lines = Number.isFinite(amount) && amount > 0 && payableAccountId && paymentAccountId
      ? [{ accountId: payableAccountId, debit: amount, credit: 0 },
        { accountId: paymentAccountId, debit: 0, credit: amount }]
      : undefined;
    return { supported: true, lines, reason: lines ? undefined : "The saved expense payment destination is incomplete." };
  }
  const mappings = await readMappings(client, payload?.branch);
  if (sourceType === "pos_order_cost" && eventType === "consumed") {
    const amount = Number(payload.totalCost);
    return { supported: true, lines: payload.valuationVerified === true && amount > 0 &&
      Number.isFinite(amount) && mappings.inventoryAsset && mappings.costOfSales
      ? [{ accountId: mappings.costOfSales, debit: amount, credit: 0 },
        { accountId: mappings.inventoryAsset, debit: 0, credit: amount }] : undefined };
  }
  if (sourceType === "expense" && eventType === "approved") {
    const accountId = mappings.expenseCategoryAccounts?.[readField(payload, "category")];
    const amount = amountOf("amount");
    return {
      supported: true,
      lines: accountId && mappings.accountsPayable && Number.isFinite(amount)
        ? [{ accountId, debit: amount, credit: 0 }, { accountId: mappings.accountsPayable, debit: 0, credit: amount }]
        : undefined,
    };
  }

  if (sourceType === "asset_purchase" && eventType === "approved") {
    const accountId = mappings.fixedAssets;
    const payableId = mappings.accountsPayable;
    const amount = amountOf("purchase_value", "purchaseValue");
    const { rows: accounts } = await client.query("SELECT * FROM accounts");
    const fixedAssetAccount = accounts.find((account: any) => String(account.id) === String(accountId));
    const payableAccount = accounts.find((account: any) => String(account.id) === String(payableId));
    const validFixedAsset = isFixedAssetPostingAccount(fixedAssetAccount, accounts, String(payload.branch ?? ""));
    const validPayable = payableAccount && payableAccount.status === "Active" &&
      payableAccount.type === "Liabilities" && !isGroup(payableAccount, accounts) &&
      [String(payload.branch ?? ""), "All Branches"].includes(String(payableAccount.branch));
    return {
      supported: true,
      lines: validFixedAsset && validPayable && Number.isFinite(amount) && amount > 0
        ? [{ accountId, debit: amount, credit: 0 }, { accountId: payableId, debit: 0, credit: amount }]
        : undefined,
      reason: !validFixedAsset
        ? "Fixed-asset posting requires an active branch-compatible account classified as Fixed Assets."
        : !validPayable
          ? "A valid branch-compatible Accounts Payable account is required for the asset purchase."
          : undefined,
    };
  }

  if (sourceType === "cash_closing" && eventType === "variance") {
    const difference = amountOf("difference");
    const amount = Math.abs(difference);
    const lines = difference > 0 && mappings.cashOnHand && mappings.cashOverage
      ? [{ accountId: mappings.cashOnHand, debit: amount, credit: 0 }, { accountId: mappings.cashOverage, debit: 0, credit: amount }]
      : difference < 0 && mappings.cashShortage && mappings.cashOnHand
        ? [{ accountId: mappings.cashShortage, debit: amount, credit: 0 }, { accountId: mappings.cashOnHand, debit: 0, credit: amount }]
        : undefined;
    return { supported: true, lines: Number.isFinite(difference) ? lines : undefined };
  }

  if (sourceType === "cashier_adjustment" && eventType === "recorded") {
    const expected = amountOf("expected_cash", "expectedCash");
    const actual = amountOf("actual_cash", "actualCash");
    const difference = actual - expected;
    const amount = Math.abs(difference);
    const lines = difference > 0 && mappings.cashOnHand && mappings.cashOverage
      ? [{ accountId: mappings.cashOnHand, debit: amount, credit: 0 }, { accountId: mappings.cashOverage, debit: 0, credit: amount }]
      : difference < 0 && mappings.cashShortage && mappings.cashOnHand
        ? [{ accountId: mappings.cashShortage, debit: amount, credit: 0 }, { accountId: mappings.cashOnHand, debit: 0, credit: amount }]
        : undefined;
    return { supported: true, lines: Number.isFinite(difference) && amount > 0 ? lines : undefined };
  }

  if (sourceType === "invoice" && eventType === "issued") {
    const total = amountOf("total");
    const subtotal = amountOf("subtotal");
    const vat = amountOf("vat");
    const lines = mappings.accountsReceivable && mappings.salesRevenue &&
      (vat === 0 || mappings.vatControl) &&
      Number.isFinite(total) && Number.isFinite(subtotal) && Number.isFinite(vat) && vat >= 0
      ? [
          { accountId: mappings.accountsReceivable, debit: total, credit: 0 },
          { accountId: mappings.salesRevenue, debit: 0, credit: subtotal },
          ...(vat ? [{ accountId: mappings.vatControl, debit: 0, credit: vat }] : []),
        ]
      : undefined;
    return { supported: true, lines };
  }

  if (sourceType === "invoice_receipt" && eventType === "received") {
    const result = await buildInvoiceReceiptLines(client, payload);
    return { supported: true, lines: result.lines };
  }

  if (sourceType === "purchase_entry" && eventType === "received") {
    const category = readField(payload, "category");
    const accountId = mappings.purchaseCategoryAccounts?.[category];
    const total = amountOf("total");
    const rate = amountOf("vat");
    const quantity = amountOf("quantity");
    const unitPrice = amountOf("unit_price", "unitPrice");
    const net = Math.round(quantity * unitPrice * 1000) / 1000;
    const vat = (Math.round(total * 1000) - Math.round(net * 1000)) / 1000;
    const lines = accountId && mappings.accountsPayable && (vat === 0 || mappings.vatInputControl) &&
      [total, rate, quantity, unitPrice, vat, net].every(Number.isFinite)
      ? [
          { accountId, debit: net, credit: 0 },
          ...(vat ? [{ accountId: mappings.vatInputControl, debit: vat, credit: 0 }] : []),
          { accountId: mappings.accountsPayable, debit: 0, credit: total },
        ]
      : undefined;
    return { supported: true, lines };
  }

  if (sourceType === "vendor_payment" && eventType === "completed") {
    const apAccount = readField(payload, "payableAccountId") || mappings.accountsPayable;
    let paymentAccount = readField(payload, "method") === "Cash" ? mappings.cashOnHand : undefined;
    if (!paymentAccount) {
      const bankValue = readField(payload, "bank");
      const banks = await client.query(`SELECT * FROM bank_accounts`);
      const candidates = banks.rows.filter((candidate: any) =>
        String(candidate.id) === String(bankValue) || String(candidate.code) === String(bankValue) ||
        String(candidate.name) === String(bankValue) ||
        String(candidate.bank_name) === String(bankValue),
      );
      const bank = candidates.length === 1 ? candidates[0] : undefined;
      if (bank) paymentAccount = mappings.bankAccounts?.[String(bank.id)];
    }
    const amount = amountOf("amount");
    return {
      supported: true,
      lines: paymentAccount && apAccount && Number.isFinite(amount)
        ? [{ accountId: apAccount, debit: amount, credit: 0 }, { accountId: paymentAccount, debit: 0, credit: amount }]
        : undefined,
    };
  }

  if (sourceType === "petty_cash" && eventType === "paid") {
    const detailLines = readField(payload, "pettyCashLines", "petty_cash_lines");
    if (Array.isArray(detailLines)) {
      const pettyCashAccountId = readField(payload, "pettyCashAccountId", "petty_cash_account_id") || mappings.pettyCash;
      const amount = amountOf("amount");
      const vatAmount = amountOf("vatAmount", "vat_amount");
      const lineNetMilli = detailLines.reduce((sum: number, line: any) =>
        sum + Math.round(Number(line?.amount) * 1000), 0);
      const lineVatMilli = detailLines.reduce((sum: number, line: any) =>
        sum + Math.round(Number(line?.vatAmount ?? line?.vat_amount ?? 0) * 1000), 0);
      const validLines = detailLines.length > 0 && detailLines.every((line: any) =>
        typeof (line?.expenseAccountId ?? line?.expense_account_id) === "string" &&
        Number.isFinite(Number(line?.amount)) && Number(line.amount) > 0 &&
        Number.isFinite(Number(line?.vatAmount ?? line?.vat_amount ?? 0)) &&
        Number(line?.vatAmount ?? line?.vat_amount ?? 0) >= 0,
      );
      const reconciles = Number.isFinite(amount) && Number.isFinite(vatAmount) &&
        Math.round(amount * 1000) === lineNetMilli + lineVatMilli &&
        Math.round(vatAmount * 1000) === lineVatMilli;
      if (!validLines || !reconciles || !pettyCashAccountId ||
          (lineVatMilli > 0 && !mappings.vatInputControl)) {
        return { supported: true, lines: undefined };
      }
      return {
        supported: true,
        lines: [
          ...detailLines.map((line: any) => ({
            accountId: line.expenseAccountId ?? line.expense_account_id,
            debit: Number(line.amount),
            credit: 0,
          })),
          ...(lineVatMilli > 0 ? [{
            accountId: mappings.vatInputControl,
            debit: lineVatMilli / 1000,
            credit: 0,
          }] : []),
          { accountId: pettyCashAccountId, debit: 0, credit: amount },
        ],
      };
    }

    const category = readField(payload, "category");
    const accountId = mappings.expenseCategoryAccounts?.[category];
    const amount = amountOf("amount");
    return {
      supported: true,
      lines: accountId && mappings.pettyCash && Number.isFinite(amount)
        ? [{ accountId, debit: amount, credit: 0 }, { accountId: mappings.pettyCash, debit: 0, credit: amount }]
        : undefined,
    };
  }

  if (sourceType === "payroll" && eventType === "approved") {
    const deductions = Number(readField(payload, "deductions") ?? 0);
    const socialInsurance = Number(readField(payload, "social_insurance", "socialInsurance") ?? 0);
    const amount =
      Number(readField(payload, "basic_salary", "basicSalary") ?? 0) +
      Number(readField(payload, "allowances") ?? 0) +
      Number(readField(payload, "overtime") ?? 0);
    const lines = deductions === 0 && socialInsurance === 0 &&
      mappings.payrollExpense && mappings.payrollPayable && Number.isFinite(amount)
      ? [{ accountId: mappings.payrollExpense, debit: amount, credit: 0 }, { accountId: mappings.payrollPayable, debit: 0, credit: amount }]
      : undefined;
    return { supported: true, lines };
  }

  if (sourceType === "pos_order" && eventType === "served") {
    const rebuilt = await buildPosOrderLines(client, payload);
    return { supported: true, lines: rebuilt.lines };
  }

  return { supported: false };
}

const RETRYABLE_EVENT_KEYS = new Set([
  "pos_order_cost:consumed",
  "expense:approved",
  "expense:payment",
  "asset_purchase:approved",
  "cash_closing:variance",
  "cashier_adjustment:recorded",
  "invoice:issued",
  "invoice_receipt:received",
  "purchase_entry:received",
  "purchase_return:confirmed",
  "vendor_payment:completed",
  "petty_cash:paid",
  "payroll:approved",
  "pos_order:served",
  "goods_receiving:posted",
  "goods_receiving_return:recorded",
]);

export function isFinancePostingEventRetryable(event: { source_type?: string; event_type?: string; source_payload?: unknown }) {
  if (!RETRYABLE_EVENT_KEYS.has(`${event.source_type}:${event.event_type}`)) return false;
  const snapshot = typeof event.source_payload === "string"
    ? (() => { try { return JSON.parse(event.source_payload); } catch { return null; } })() : event.source_payload;
  if (snapshot?.manualReviewOnly) return false;
  if (event.source_type === "goods_receiving" || event.source_type === "goods_receiving_return") {
    const payload = typeof event.source_payload === "string"
      ? (() => { try { return JSON.parse(event.source_payload); } catch { return null; } })() : event.source_payload;
    if (payload?.accountingFlow !== GRNI_FLOW) return false;
    if (event.source_type === "goods_receiving") {
      return !payload?.valuationError &&
        Boolean(payload?.accountId) &&
        Number.isFinite(Number(payload?.receivedValue)) &&
        Number(payload.receivedValue) > 0;
    }
    return Number.isFinite(Number(payload?.returnValue)) && Number(payload.returnValue) > 0;
  }
  if (event.source_type === "pos_order_cost" && event.event_type === "consumed") {
    const payload = typeof event.source_payload === "string"
      ? (() => { try { return JSON.parse(event.source_payload); } catch { return null; } })() : event.source_payload;
    return payload?.valuationVerified === true &&
      Number.isFinite(Number(payload?.totalCost)) &&
      Number(payload.totalCost) > 0;
  }
  if (event.source_type === "purchase_return") {
    const payload = typeof event.source_payload === "string"
      ? (() => { try { return JSON.parse(event.source_payload); } catch { return null; } })() : event.source_payload;
    return Boolean(payload?.originalJournalVerified && payload?.originalJournalId && Array.isArray(payload?.lines));
  }
  if (event.source_type !== "pos_order") return true;
  const payload = typeof event.source_payload === "string"
    ? (() => { try { return JSON.parse(event.source_payload); } catch { return null; } })()
    : event.source_payload;
  return Boolean(payload && typeof payload === "object" &&
    Array.isArray((payload as any).items) && (payload as any).items.length > 0 &&
    Array.isArray((payload as any).payments) && (payload as any).payments.length > 0 &&
    Number.isFinite(Number((payload as any).amount)) &&
    Number.isFinite(Number((payload as any).subtotal)) &&
    Number.isFinite(Number((payload as any).vat)) &&
    Number.isFinite(Number((payload as any).serviceCharge ?? 0)));
}

/**
 * Use this for hooks that do not already own a source transaction. It keeps
 * journal creation, account balances, and the posting-event row atomic.
 */
export async function createFinancePostingEventTransactionally(
  pool: FinancePostingPool,
  request: FinancePostingRequest,
  actor = { id: "system", name: "Finance automation" },
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const event = await createFinancePostingEvent(client, request, actor);
    await client.query("COMMIT");
    return event;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Creates the one accounting event for a source mutation. The caller must
 * already own a transaction; this function never begins or commits one.
 * Missing mappings/data are durable review items, not guessed postings.
 */
export async function createFinancePostingEvent(
  client: FinancePostingClient,
  request: FinancePostingRequest,
  actor = { id: "system", name: "Finance automation" },
) {
  const source = request.sourcePayload && typeof request.sourcePayload === "object"
    ? request.sourcePayload as Record<string, any>
    : {};
  rejectTraining(
    request.description,
    source.no, source.invoiceNo, source.orderNo, source.reference, source.vendorName,
    source.employeeName, source.employee_name,
    ...(Array.isArray(source.items) ? source.items.map((item: any) => item?.name ?? item?.itemName) : []),
    ...(Array.isArray(source.payments) ? source.payments.map((payment: any) => payment?.reference) : []),
  );
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    [`finance_posting:${request.sourceType}:${request.sourceId}:${request.eventType}`],
  );
  const existing = await client.query(
    `SELECT * FROM finance_posting_events
     WHERE source_type=$1 AND source_id=$2 AND event_type=$3
     FOR UPDATE`,
    [request.sourceType, request.sourceId, request.eventType],
  );
  if (existing.rows[0]?.status === "Posted") return existing.rows[0];
  if (existing.rows[0]?.status === "NeedsReview" && !request.lines) return existing.rows[0];

  const eventId = existing.rows[0]?.id ?? randomUUID();
  const lines = request.lines;
  const payload = json({
    ...(request.sourcePayload && typeof request.sourcePayload === "object" ? request.sourcePayload : {}),
    journalVoucherType: financeVoucherTypeForSource(
      request.sourceType,
      request.eventType,
      request.sourcePayload,
    ),
    description: request.description,
    date: request.date,
    branch: request.branch,
    ...(lines ? { lines } : {}),
  });
  if (!lines) {
    return saveReview(client, eventId, request, payload, request.reason ?? "Required accounting data or mapping is missing");
  }

  const postingBranch = String(request.branch ?? "").trim();
  if (!postingBranch) {
    return saveReview(client, eventId, request, payload, "A configured branch is required before this finance entry can post");
  }
  const branchExists = await client.query(
    `SELECT 1 FROM branches WHERE name=$1 AND status='Active'`,
    [postingBranch],
  );
  if (!branchExists.rows.length) {
    return saveReview(client, eventId, request, payload, "Choose an active configured branch before this finance entry can post");
  }

  const accounts = await client.query(`SELECT * FROM accounts FOR UPDATE`);
  const validation = validateJournalLines(lines, accounts.rows, true);
  if (!validation.ok) return saveReview(client, eventId, request, payload, validation.error);
  const wrongBranchAccounts = validation.lines.map(line => {
    const account = accounts.rows.find((a: any) => a.id === line.accountId);
    return account?.branch && ![postingBranch, "All Branches"].includes(account.branch) ? account : null;
  }).filter(Boolean);
  if (wrongBranchAccounts.length) {
    const blocked = [...new Map(wrongBranchAccounts.map(account => [account.id, account])).values()]
      .map(account => `${account.code ? `${account.code} — ` : ""}${account.name ?? account.id} (assigned to ${account.branch})`)
      .join("; ");
    return saveReview(client, eventId, request, payload,
      `Cannot post for ${postingBranch}: ${blocked}. Configure matching ${postingBranch} accounts or explicitly shared accounts in finance mappings. No journal was posted.`);
  }

  const voucherType = financeVoucherTypeForSource(request.sourceType, request.eventType, request.sourcePayload);
  const postingDate = request.date ?? new Date().toISOString().slice(0, 10);
  const journalId = randomUUID();
  const no = await nextVoucherNumber(client, voucherType, postingDate);
  await client.query(
    `INSERT INTO journal_entries
       (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'Approved',$8,$9,'[]'::jsonb)`,
    [
      journalId,
      no,
      postingDate,
      postingBranch,
      voucherType,
      `${request.sourceType}:${request.sourceId}:${request.eventType}`,
      request.description,
      request.createdBy ?? actor.name,
      JSON.stringify(validation.lines),
    ],
  );
  const posted = await postJournalEntry(client, journalId, actor);
  const updated = await client.query(
    `INSERT INTO finance_posting_events
       (id,source_type,source_id,event_type,journal_id,status,reason,source_payload)
     VALUES ($1,$2,$3,$4,$5,'Posted',NULL,$6)
     ON CONFLICT (source_type,source_id,event_type)
     DO UPDATE SET journal_id=EXCLUDED.journal_id,status='Posted',reason=NULL,
                   source_payload=EXCLUDED.source_payload,updated_at=NOW()
     RETURNING *`,
    [eventId, request.sourceType, request.sourceId, request.eventType, posted.id ?? journalId, payload],
  );
  return updated.rows[0];
}

/** Retry is deliberately conservative: only events whose captured snapshot
 * contains a complete, previously validated line proposal can be retried. */
export async function retryFinancePostingEvent(
  client: FinancePostingClient,
  eventId: string,
  actor = { id: "system", name: "Finance automation retry" },
) {
  const found = await client.query(`SELECT * FROM finance_posting_events WHERE id=$1`, [eventId]);
  const initial = found.rows[0];
  if (!initial) throw Object.assign(new Error("Posting event not found"), { statusCode: 404 });

  // Use the same lock order as source hooks (advisory lock, then event row) to
  // avoid a retry racing a source update into a database deadlock.
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    [`finance_posting:${initial.source_type}:${initial.source_id}:${initial.event_type}`],
  );
  const locked = await client.query(`SELECT * FROM finance_posting_events WHERE id=$1 FOR UPDATE`, [eventId]);
  const event = locked.rows[0];
  if (!event) throw Object.assign(new Error("Posting event not found"), { statusCode: 404 });
  if (event.status !== "NeedsReview") {
    throw Object.assign(new Error("Only NeedsReview posting events can be retried"), { statusCode: 409 });
  }
  const payload = typeof event.source_payload === "string" ? JSON.parse(event.source_payload) : (event.source_payload ?? {});
  if (!isFinancePostingEventRetryable(event)) {
    if (event.source_type === "goods_receiving" && payload?.valuationError) {
      throw Object.assign(new Error(
        `GRN ${payload.sourceNo ?? event.source_id} cannot be retried: ${payload.valuationError}. Its saved receipt quantity or unit cost needs a reviewed source correction first.`,
      ), { statusCode: 409 });
    }
    const reason = event.reason ?? "The source has no complete, verified posting value.";
    throw Object.assign(new Error(
      `${event.source_type === "pos_order_cost" ? "Ingredient cost for POS order" : "Posting event"} ${event.source_id} cannot be retried: ${reason}`,
    ), { statusCode: 409 });
  }
  const rebuilt = await buildRetryLines(client, event, payload);
  const lines = rebuilt.supported ? rebuilt.lines : payload.lines;
  if (!lines) {
    const reason = rebuilt.reason ?? event.reason ?? "Required accounting data or mapping is missing.";
    throw Object.assign(new Error(`Retry for ${event.source_type} ${payload.sourceNo ?? event.source_id} was not posted: ${reason}`), { statusCode: 409 });
  }
  const result = await createFinancePostingEvent(client, {
    sourceType: event.source_type,
    sourceId: event.source_id,
    eventType: event.event_type,
    sourcePayload: payload,
    description: payload.description ?? `Retry ${event.source_type} ${event.source_id}`,
    date: payload.date,
    branch: payload.branch,
    createdBy: actor.name,
    lines,
  }, actor);
  if (result.status !== "Posted") {
    throw Object.assign(new Error(
      `Retry for ${event.source_type} ${payload.sourceNo ?? event.source_id} was not posted: ${result.reason ?? "The accounting proposal still needs review."}`,
    ), { statusCode: 409 });
  }
  return result;
}

async function saveReview(
  client: FinancePostingClient,
  eventId: string,
  request: FinancePostingRequest,
  payload: string,
  reason: string,
) {
  const result = await client.query(
    `INSERT INTO finance_posting_events
       (id,source_type,source_id,event_type,status,reason,source_payload)
     VALUES ($1,$2,$3,$4,'NeedsReview',$5,$6)
     ON CONFLICT (source_type,source_id,event_type)
     DO UPDATE SET status='NeedsReview',reason=EXCLUDED.reason,
                   source_payload=EXCLUDED.source_payload,updated_at=NOW()
     RETURNING *`,
    [eventId, request.sourceType, request.sourceId, request.eventType, reason, payload],
  );
  return result.rows[0];
}