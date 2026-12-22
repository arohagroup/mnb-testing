import assert from "node:assert/strict";
import { addApprovalSupplierNames } from "../../src/lib/approval-suppliers";
import { after, before, test } from "node:test";
import { branchScopedAccountBalance } from "../../src/lib/branch-position-balance";
import { receiptAccountingSnapshot } from "../../src/lib/grni-accounting";
test("branch position uses only branch activity from a Head Office mapped account", () => {
  assert.equal(branchScopedAccountBalance({
    accountBalance: -51500,
    accountBranch: "Head Office",
    branch: "Hoora",
    accountType: "Assets",
    movements: [{ branch: "Head Office", movement: -51500 }],
  }), 0);
});

test("branch position includes an owned account opening balance", () => {
  assert.equal(branchScopedAccountBalance({
    accountBalance: 13,
    accountBranch: "Hoora",
    branch: "Hoora",
    accountType: "Assets",
    movements: [{ branch: "Hoora", movement: 8 }],
  }), 13);
});

test("branch position keeps credit-normal account signs", () => {
  assert.equal(branchScopedAccountBalance({
    accountBalance: -40,
    accountBranch: "Head Office",
    branch: "Hoora",
    accountType: "Liabilities",
    movements: [{ branch: "Hoora", movement: 40 }],
  }), -40);
});

test("branch position does not allocate an unassigned opening balance", () => {
  assert.equal(branchScopedAccountBalance({
    accountBalance: -53000,
    accountBranch: "Head Office",
    branch: "Hoora",
    accountType: "Assets",
    movements: [{ branch: "Head Office", movement: -51500 }],
  }), null);
});

test("approval names come from linked supplier records in a single batch, not descriptions", async () => {
  const calls: any[] = [];
  const client = { query: async (sql: string, params?: any[]) => {
    calls.push({ sql, params });
    return { rows: [{ id: "vendor-1", name: "Current supplier name" }] };
  } };
  const rows = await addApprovalSupplierNames(client, [
    { id: "a", source_type: "vendor", source_id: "vendor-1", description: "Old name" },
    { id: "b", source_type: "vendor", source_id: "vendor-1" },
    { id: "c", source_type: "vendor", source_id: "deleted" },
    { id: "d", source_type: "journal_entry", source_id: "vendor-1" },
    { id: "e", source_type: "vendor", source_id: null },
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [["vendor-1", "deleted"]]);
  assert.deepEqual(rows.map(row => row.supplier_name), ["Current supplier name", "Current supplier name", null, null, null]);
  assert.equal(rows[0].description, "Old name");
});

test("legacy and non-supplier approvals need no supplier lookup", async () => {
  const rows = await addApprovalSupplierNames({ query: async () => { throw new Error("Unexpected query"); } }, [
    { source_type: null }, { source_type: "journal_entry", source_id: "journal-1" },
  ]);
  assert.deepEqual(rows.map(row => row.supplier_name), [null, null]);
});

test("GRN valuation rejects zero-value receipts and received items without a unit cost", () => {
  const zeroQuantity = receiptAccountingSnapshot({
    branch: "Hoora",
    account_id: "inventory",
    lines: [{ item: "Spices", receivedQty: 0, unitCost: 5 }],
  });
  assert.equal(zeroQuantity.receivedValue, 0);
  assert.match(String(zeroQuantity.valuationError), /positive valued receipt/i);

  const missingCost = receiptAccountingSnapshot({
    branch: "Hoora",
    account_id: "inventory",
    lines: [{ item: "Spices", receivedQty: 2, unitCost: 0 }],
  });
  assert.equal(missingCost.receivedValue, 0);
  assert.match(String(missingCost.valuationError), /positive unit cost/i);

  const valued = receiptAccountingSnapshot({
    branch: "Hoora",
    account_id: "inventory",
    lines: [
      { item: "Spices", receivedQty: 2, unitCost: 5 },
      { item: "Rice", receivedQty: 0, unitCost: 0 },
    ],
  });
  assert.equal(valued.receivedValue, 10);
  assert.equal(valued.valuationError, undefined);
});

test("POS invoice view uses saved VAT and tender snapshots without creating a second posting", () => {
  const record = mapPosOrderToEInvoice(
    {
      id: "ORD-00042",
      order_no: "ORD-00042",
      date: "2026-10-22",
      location: "Central Kitchen",
      amount: "11.000",
      status: "Served",
    },
    {
      status: "Posted",
      source_payload: {
        branch: "Central Kitchen",
        amount: 11,
        subtotal: 10,
        discount: 0,
        vat: 1,
        itemVat: 1,
        serviceCharge: 0,
        serviceChargeVat: 0,
        vatInclusive: false,
        taxSnapshot: { vatRegistered: true, vatRate: 10 },
        items: [{ name: "Rice meal", quantity: 1, unitPrice: 10, lineTotal: 10 }],
        payments: [{ paymentMethodId: "cash", methodName: "Cash", methodType: "Cash", amount: 11 }],
      },
    },
  );

  assert.equal(record?.invoiceNo, "POS-ORD-00042");
  assert.equal(record?.customerName, "POS / Walk-in customer");
  assert.equal(record?.status, "Paid");
  assert.equal(record?.amountDue, 0);
  assert.equal(record?.vat, 1);
  assert.equal(record?.financePosting.status, "Posted");
  assert.equal(record?.items[0].description, "Rice meal");
  assert.equal(record?.payments[0].methodName, "Cash");
  assert.equal(record?.sourceType, "pos_order");
});

test("POS invoice view excludes sales without complete saved evidence", () => {
  const order = {
    id: "ORD-LEGACY",
    order_no: "ORD-LEGACY",
    date: "2026-10-22",
    location: "Central Kitchen",
    amount: 11,
    status: "Served",
  };
  assert.equal(mapPosOrderToEInvoice(order, {
    status: "NeedsReview",
    source_payload: { amount: 11 },
  }), null);
  assert.equal(mapPosOrderToEInvoice({ ...order, status: "Preparing" }, {
    status: "Posted",
    source_payload: { amount: 11, subtotal: 10, vat: 1, taxSnapshot: {}, items: [], payments: [] },
  }), null);
});
import express from "express";
import bankReconciliationRouter from "../../src/routes/bank-reconciliation";
import expensesRouter from "../../src/routes/expenses";
import financeRouter from "../../src/routes/finance";
import invoicingRouter from "../../src/routes/invoicing";
import { setFinanceTestQueryHandler, setInvoiceTestFixtures } from "./finance-test-db";
import { postJournalEntry, reverseJournalLines, validateJournalLines } from "../../src/lib/approval-links";
import { buildInvoiceReceiptLines, createFinancePostingEvent, isFinancePostingEventRetryable, retryFinancePostingEvent } from "../../src/lib/finance-posting";
import { correctFixedAssetPosting } from "../../src/lib/fixed-asset-correction";
import { isFixedAssetPostingAccount } from "../../src/lib/accounting-rules";
import { validateAccountMappings } from "../../src/routes/finance";
import { resolveFinanceMappings } from "../../src/lib/finance-account-mappings";
import { mapPosOrderToEInvoice } from "../../src/lib/pos-einvoice";
import { getPermissionForPath } from "../../src/middlewares/authorization";

type QueryLog = { sql: string; params: unknown[] };

const queryLog: QueryLog[] = [];
let fixtureMode = false;

const accounts = [
  { id: "acct-cash-sentinel", code: "1000", name: "Cash Sentinel", type: "Assets", balance: 421.75, status: "Active", branch: "Sentinel Outlet", is_group_account: false },
  { id: "acct-sales-sentinel", code: "4000", name: "Sales Sentinel", type: "Revenue", balance: 421.75, status: "Active", branch: "Sentinel Outlet", is_group_account: false },
  { id: "acct-zero-expense", code: "5000", name: "Zero Balance Expense", type: "Expenses", balance: 0, status: "Active", branch: "Sentinel Outlet", is_group_account: false },
  { id: "acct-zero-group", code: "6000", name: "Zero Balance Group", type: "Assets", balance: 0, status: "Active", is_group_account: true },
  { id: "acct-inactive-zero", code: "7000", name: "Inactive Zero Account", type: "Expenses", balance: 0, status: "Inactive", is_group_account: false },
];
const yearEndCloseAccounts = [
  { id: "acct-close-expense", code: "5100", name: "Close Test Expense", type: "Expenses", balance: 0, status: "Active", branch: "Sentinel Outlet", is_group_account: false },
  { id: "acct-retained-sentinel", code: "3000", name: "Retained Earnings", type: "Equity", balance: 0, status: "Active", branch: "Sentinel Outlet", is_group_account: false },
];
const createdJournalEntries: any[] = [];

const postedJournals = [
  {
    id: "je-sentinel",
    no: "JV-SENTINEL",
    date: "2026-09-12",
    branch: "Sentinel Outlet",
    voucher_type: "JV",
    reference_no: "REF-SENTINEL",
    description: "Sentinel finance test entry",
    created_by: "Finance Test",
    created_at: "2026-09-12T09:30:00.000Z",
    status: "Posted",
    lines: [
      { accountId: "acct-cash-sentinel", debit: 321.75, credit: 0, description: "Cash received" },
      { accountId: "acct-sales-sentinel", debit: 0, credit: 321.75, description: "Sales earned" },
    ],
  },
  {
    id: "je-draft-sentinel",
    no: "JV-DRAFT-SENTINEL",
    date: "2026-09-13",
    branch: "Sentinel Outlet",
    voucher_type: "JV",
    description: "This draft must not reach posted-ledger reports",
    status: "Draft",
    lines: [{ accountId: "acct-sales-sentinel", debit: 900, credit: 0 }],
  },
];

test("hyphen-delimited finance routes receive the finance permission", () => {
  assert.equal(getPermissionForPath("/journal-entries"), "finance");
  assert.equal(getPermissionForPath("/journal-entries/je-1/reverse"), "finance");
  assert.equal(getPermissionForPath("/journal-register"), "finance");
  assert.equal(getPermissionForPath("/cash-closings"), "finance");
  assert.equal(getPermissionForPath("/invoice-receipts"), "finance");
  assert.equal(getPermissionForPath("/year-end-close/draft"), "finance");
  assert.equal(getPermissionForPath("/unregistered-module"), undefined);
});

const invoices = [
  {
    id: "invoice-sentinel",
    no: "INV-SENTINEL",
    date: "2026-09-12",
    location: "Sentinel Outlet",
    order_type: "Dine-in",
    customer_id: "customer-sentinel",
    customer_name: "Sentinel Customer",
    subtotal: 300,
    vat: 30,
    total: 330,
    status: "Confirmed",
  },
  {
    id: "invoice-zero-vat",
    no: "INV-ZERO-VAT",
    date: "2026-09-14",
    location: "Second Outlet",
    order_type: "Delivery",
    subtotal: 100,
    vat: 0,
    total: 100,
    status: "Confirmed",
  },
  { id: "draft-invoice", no: "DRAFT-1", date: "2026-09-13", total: 800, subtotal: 800, vat: 0, status: "Draft" },
  { id: "cancelled-invoice", no: "VOID-1", date: "2026-09-14", total: 700, subtotal: 700, vat: 0, status: "Cancelled" },
];

const backOfficeInvoices = [
  { id: "bo-open", no: "BO-OPEN", date: "2026-09-10", due_date: "2026-09-20", customer_name: "Back Office Customer", branch: "Sentinel Outlet",
    subtotal: 50, vat: 5, total: 55, amount_due: 35, status: "Unpaid" },
  { id: "bo-paid", no: "BO-PAID", date: "2026-09-01", due_date: "2026-09-10", customer_name: "Paid Customer",
    subtotal: 100, vat: 10, total: 110, amount_due: 0, status: "Paid" },
  { id: "bo-draft", no: "BO-DRAFT", date: "2026-09-14", due_date: "2026-09-30", customer_name: "Draft Customer",
    subtotal: 200, vat: 20, total: 220, amount_due: 220, status: "Draft" },
];

const posOrders = [
  { id: "ORD-POS-SENTINEL", order_no: "ORD-POS-SENTINEL", date: "2026-09-14", location: "Sentinel Outlet", amount: 110, status: "Served" },
];

const postCutoffRevenueInvoices = [
  { id: "invoice-current", no: "INV-CURRENT", date: "2026-10-02", location: "Current Outlet",
    order_type: "Dine-in", total: 80, status: "Confirmed" },
];

const postCutoffBackOfficeInvoices = [
  { id: "bo-current", no: "BO-CURRENT", date: "2026-10-02", branch: "Current Outlet",
    total: 50, status: "Unpaid" },
];

const postCutoffPosOrders = [
  { id: "ORD-POS-CURRENT", order_no: "ORD-POS-CURRENT", date: "2026-10-02",
    location: "Current Outlet", amount: 100, status: "Served" },
];

const posFinanceEvents = [
  {
    id: "pos-event-sentinel", source_id: "ORD-POS-SENTINEL", status: "Posted",
    source_payload: {
      subtotal: 100, discount: 10, vat: 9, serviceCharge: 0,
      items: [{ itemId: "meal", name: "Meal", quantity: 1, unitPrice: 100, lineTotal: 100 }],
      date: "2026-09-14", branch: "Sentinel Outlet",
    },
  },
  {
    id: "pos-event-legacy", source_id: "ORD-OLD", status: "NeedsReview",
    source_payload: { amount: 50 },
  },
];
const posInvoiceRows = [{
  id: "ORD-00042",
  order_no: "ORD-00042",
  date: "2026-10-22",
  location: "Central Kitchen",
  amount: "11.000",
  status: "Served",
  finance_status: "Posted",
  finance_reason: null,
  source_payload: {
    branch: "Central Kitchen",
    amount: 11,
    subtotal: 10,
    discount: 0,
    vat: 1,
    itemVat: 1,
    serviceCharge: 0,
    serviceChargeVat: 0,
    vatInclusive: false,
    taxSnapshot: { vatRegistered: true, vatRate: 10 },
    items: [{ name: "Rice meal", quantity: 1, unitPrice: 10, lineTotal: 10 }],
    payments: [{ paymentMethodId: "cash", methodName: "Cash", methodType: "Cash", amount: 11 }],
  },
}];
let postingEventRows: any[] = posFinanceEvents;
let accountGoodsReceiptRows: any[] = [];
let expenseLifecycleFixture: { expense: any; approval: any; hasPosting: boolean } | null = null;
let financeMappingSetting: any = null;

const purchaseEntries = [
  { id: 1, no: "PUR-VAT-SENTINEL", date: "2026-09-14", vendor_name: "Supplier", item: "Produce",
    quantity: 2, unit_price: 5, vat: 10, total: 11, status: "Received" },
];

function rowsFor(sql: string, params: unknown[] = []): unknown[] {
  if (/SELECT value FROM company_settings WHERE key=\$1/i.test(sql) && params[0] === "finance_account_mappings") {
    return financeMappingSetting ? [{ value: financeMappingSetting }] : [];
  }
  if (expenseLifecycleFixture && /SELECT \* FROM approvals WHERE source_type='expense'/i.test(sql)) {
    return [expenseLifecycleFixture.approval];
  }
  if (expenseLifecycleFixture && /SELECT \* FROM expenses WHERE id=\$1 FOR UPDATE/i.test(sql)) {
    return [expenseLifecycleFixture.expense];
  }
  if (expenseLifecycleFixture && /SELECT id FROM finance_posting_events WHERE source_type='expense'/i.test(sql)) {
    return expenseLifecycleFixture.hasPosting ? [{ id: "expense-posting" }] : [];
  }
  if (expenseLifecycleFixture && /UPDATE expenses\s+SET approval_status='Cancelled'/i.test(sql)) {
    expenseLifecycleFixture.expense.approval_status = "Cancelled";
    return [expenseLifecycleFixture.expense];
  }
  if (expenseLifecycleFixture && /UPDATE expenses\s+SET date=\$1, branch=\$2/i.test(sql)) {
    const [date, branch, category, description, amount, supplier, reference] = params as any[];
    Object.assign(expenseLifecycleFixture.expense, { date, branch, category, description, amount, supplier, reference });
    return [expenseLifecycleFixture.expense];
  }
  if (expenseLifecycleFixture && /UPDATE approvals\s+SET status='Cancelled'/i.test(sql)) {
    const [note, decidedById, decidedBy] = params as any[];
    Object.assign(expenseLifecycleFixture.approval, { status: "Cancelled", comment: note, decided_by_id: decidedById, decided_by: decidedBy });
    return [expenseLifecycleFixture.approval];
  }
  if (expenseLifecycleFixture && /UPDATE approvals\s+SET date=\$1, amount=\$2/i.test(sql)) {
    const [date, amount, description] = params as any[];
    Object.assign(expenseLifecycleFixture.approval, { date, amount, description });
    return [expenseLifecycleFixture.approval];
  }
  if (/SELECT COUNT\(\*\) FROM cash_closings/i.test(sql)) return [{ count: "0" }];
  if (/INSERT INTO cash_closings/i.test(sql)) {
    const p = params;
    return [{
      id: p[0], no: p[1], date: p[2], cashier: p[3], branch: p[4], shift: p[5],
      opening_cash: p[6], cash_sales: p[7], card_sales: p[8], benefit_pay_sales: p[9],
      total_sales: p[10], expected_cash: p[11], closing_cash: p[12], difference: p[13], status: p[14],
      payment_totals_snapshot: p[16], declared_payment_totals: p[17],
    }];
  }
  if (/SELECT COALESCE\(MAX\(substring\(no from length\(\$1\)\+1\)::bigint\),0\)\+1 AS next/i.test(sql)) {
    return [{ next: "1" }];
  }
  if (/INSERT INTO journal_entries\b/i.test(sql)) {
    const [id, no, date, branch, voucher_type, reference_no, description, created_by, rawLines, rawHistory] = params as any[];
    const journal = {
      id, no, date, branch, voucher_type, reference_no, description, status: "Draft", created_by,
      lines: typeof rawLines === "string" ? JSON.parse(rawLines) : rawLines,
      approval_history: typeof rawHistory === "string" ? JSON.parse(rawHistory) : rawHistory,
    };
    createdJournalEntries.push(journal);
    return [journal];
  }
  if (/FROM branches\b/i.test(sql)) return [{ name: "Sentinel Outlet" }];
  if (/FROM payment_methods\b/i.test(sql)) {
    return [
      { id: "pm-cash", name: "Cash", type: "cash" },
      { id: "pm-card", name: "Card", type: "card" },
    ];
  }
  if (/FROM order_payments p\b/i.test(sql)) return [];
  if (/FROM orders o\s+LEFT JOIN order_payments/i.test(sql)) {
    return [{ order_count: "0", amount: "0", total_amount: "0" }];
  }
  if (/FROM goods_receiving gr\b/i.test(sql)) return accountGoodsReceiptRows;
  if (!fixtureMode) return [];

  if (/FROM accounts\b/i.test(sql)) {
    return /type IN \('Revenue','Cost of Goods Sold','Expenses','Other Income','Other Expenses'\)/i.test(sql)
      ? accounts.filter((a) => a.type === "Revenue")
      : /type IN \('Assets','Liabilities','Equity'\)/i.test(sql)
        ? accounts.filter((a) => a.type === "Assets")
        : accounts;
  }
  if (/FROM journal_entries\b/i.test(sql)) {
    const journalRows = [
      ...( /status='Posted'/i.test(sql) ? postedJournals.filter((j) => j.status === "Posted") : postedJournals),
      ...createdJournalEntries,
    ];
    if (/reference_no\s*=\s*\$1/i.test(sql)) {
      return journalRows.filter((journal) => journal.reference_no === params[0] && !["Rejected", "Cancelled"].includes(journal.status));
    }
    let filtered = journalRows;
    if (/branch\s*=\s*\$1/i.test(sql)) filtered = filtered.filter((journal) => journal.branch === params[0]);
    if (/branch\s*=\s*\$3/i.test(sql)) filtered = filtered.filter((journal) => journal.branch === params[2]);
    if (/date\s*>=\s*\$1/i.test(sql)) filtered = filtered.filter((journal) => journal.date >= params[0] && journal.date <= params[1]);
    if (/date\s*>=\s*\$2/i.test(sql)) filtered = filtered.filter((journal) => journal.date >= params[1] && journal.date <= params[2]);
    if (/date\s*<\s*\$2/i.test(sql)) filtered = filtered.filter((journal) => journal.date < params[1]);
    if (sql.includes("NOT LIKE 'YE-CLOSE:%'")) {
      filtered = filtered.filter((journal) => !String(journal.reference_no ?? "").startsWith("YE-CLOSE:"));
    }
    if (sql.includes("NOT LIKE 'REVERSAL:YE-CLOSE:%'")) {
      filtered = filtered.filter((journal) => !String(journal.reference_no ?? "").startsWith("REVERSAL:YE-CLOSE:"));
    }
    if (/date\s*>\s*\$1/i.test(sql)) filtered = filtered.filter((journal) => journal.date > params[0]);
    return filtered;
  }
  if (/FROM invoices\b/i.test(sql)) {
    const sourceInvoices = /date\s*>=\s*\$1/i.test(sql) ? postCutoffRevenueInvoices : invoices;
    if (/NOT IN \('Cancelled','Draft'\)/i.test(sql)) {
      return sourceInvoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft");
    }
    if (/NOT IN \('Cancelled','Paid'\)/i.test(sql)) {
      return sourceInvoices.filter((i) => i.status !== "Cancelled" && i.status !== "Paid");
    }
    return sourceInvoices;
  }
  if (/FROM back_office_invoices\b.*WHERE id=\$1/i.test(sql)) {
    return backOfficeInvoices.filter((invoice) => String(invoice.id) === String(params[0]));
  }
  if (/FROM back_office_invoices\b/i.test(sql)) {
    const sourceInvoices = /date\s*>=\s*\$1/i.test(sql) ? postCutoffBackOfficeInvoices : backOfficeInvoices;
    return /NOT IN \('Cancelled','Draft'\)/i.test(sql)
      ? sourceInvoices.filter((invoice) => invoice.status !== "Cancelled" && invoice.status !== "Draft")
      : sourceInvoices;
  }
  if (/SELECT section, data FROM tax_settings/i.test(sql)) return [
    { section: "vat", data: { vatRegistered: true, vatRate: 10, vatInclusive: false, applyVatToServiceCharge: false } },
    { section: "service", data: { serviceChargeEnabled: true, serviceChargeRate: 5, applyToTakeaway: false, applyToDelivery: false } },
    { section: "categories", data: { food: 10, beverages: 10 } },
  ];
  if (/SELECT data FROM tax_settings/i.test(sql)) return [{ data: { vatRegistered: true, vatRate: 10 } }];
  if (/SELECT source_payload FROM finance_posting_events/i.test(sql)) return [];
  if (/SELECT \* FROM finance_posting_events\s+WHERE source_type=\$1 AND source_id=\$2 AND event_type=\$3/i.test(sql)) return [];
  if (/INSERT INTO finance_posting_events/i.test(sql)) {
    return [{
      id: params[0], source_type: params[1], source_id: params[2], event_type: params[3],
      status: "NeedsReview", reason: params[4], source_payload: JSON.parse(String(params[5])),
    }];
  }
  if (/FROM goods_receiving gr\b/i.test(sql)) return accountGoodsReceiptRows;
  if (/FROM finance_posting_events\b.*source_type='invoice'/i.test(sql)) return [];
  if (/FROM orders o\s+JOIN LATERAL/i.test(sql)) return posInvoiceRows;
  if (/FROM finance_posting_events\b/i.test(sql) && !/FROM purchase_entries pe\b/i.test(sql)) return postingEventRows;
  if (/FROM orders\b/i.test(sql)) {
    return /date\s*>=\s*\$1/i.test(sql) ? postCutoffPosOrders : posOrders;
  }
  if (/FROM purchase_entries\b/i.test(sql)) {
    if (/COALESCE\(pe\.grni_flow, false\)=false/i.test(sql)) {
      return [
        ...purchaseEntries,
        { id: 2, no: "PUR-APPROVED-ESTIMATE", date: "2026-09-15", vendor_name: "Supplier",
          item: "Approved only", quantity: 1, unit_price: 100, vat: 10, total: 110,
          status: "Approved", grni_flow: true, finance_posted: false },
        { id: 3, no: "PUR-REVIEW-ESTIMATE", date: "2026-09-16", vendor_name: "Supplier",
          item: "Needs review", quantity: 1, unit_price: 80, vat: 10, total: 88,
          status: "Received", grni_flow: true, finance_posted: false },
        { id: 4, no: "PUR-VAT-POSTED", date: "2026-09-17", vendor_name: "Supplier",
          item: "Posted goods", quantity: 3, unit_price: 4, vat: 10, total: 13.2,
          status: "Received", grni_flow: true, finance_posted: true },
      ].filter((entry: any) => !entry.grni_flow ||
        (["Received", "Paid"].includes(entry.status) && entry.finance_posted === true));
    }
    return purchaseEntries;
  }
  if (/FROM (?:bank_accounts|bank_transactions|cashier_adjustments|cash_closings|petty_cash_vouchers|fixed_assets|purchase_orders|vendor_payments|purchase_entries|expenses)\b/i.test(sql)) {
    return [];
  }
  return [];
}

const fakeQuery = async (sql: string, params: unknown[] = []) => {
  queryLog.push({ sql, params });
  const rows = rowsFor(sql, params);
  return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
};

setFinanceTestQueryHandler(fakeQuery);

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => {
  if (req.path === "/year-end-close/draft" || req.path === "/pnl" ||
      req.path.startsWith("/bank-accounts") || req.path.startsWith("/bank-reconciliation") ||
      req.path.startsWith("/bank-reconciliations") ||
      (req.path.startsWith("/finance/posting-events/") && req.method === "POST") ||
      (req.path.startsWith("/expenses/") && ["PUT", "DELETE"].includes(req.method))) {
    req.staff = { id: "finance-test-admin", name: "Finance Test Admin", role: "Super Admin", branch: "All Branches", outlets: [] };
  }
  next();
});
app.use(bankReconciliationRouter);
app.use(financeRouter);
app.use(expensesRouter);
app.use(invoicingRouter);

let server: ReturnType<typeof app.listen>;
let origin = "";

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Finance test server did not bind");
      origin = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve()));
});

async function getJson(path: string) {
  const response = await fetch(`${origin}${path}`);
  return { response, body: await response.json() as any };
}

async function postJson(path: string, payload: unknown) {
  const response = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { response, body: await response.json() as any };
}

async function putJson(path: string, payload: unknown) {
  const response = await fetch(`${origin}${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { response, body: await response.json() as any };
}

async function deleteJson(path: string) {
  const response = await fetch(`${origin}${path}`, { method: "DELETE" });
  return { response, body: await response.json() as any };
}

function makeExpenseLifecycleFixture(status: string, hasPosting = false) {
  const expense = {
    id: "expense-lifecycle-test", no: "EXP-TEST-001", date: "2026-10-01", branch: "Hoora",
    category: "Rent", description: "Test rent", amount: "25.000", method: "Cash",
    supplier: "Test supplier", reference: null, approval_status: status,
  };
  return {
    expenseLifecycleFixture: {
      expense,
      approval: {
        id: "APR-EXP-TEST-001", source_type: "expense", source_id: expense.id,
        source_no: expense.no, status, date: expense.date, amount: expense.amount,
        description: `${expense.description} — ${expense.supplier}`,
      },
      hasPosting,
    },
  };
}

test("pending expense edits update the source and its approval summary together", async () => {
  expenseLifecycleFixture = makeExpenseLifecycleFixture("Pending").expenseLifecycleFixture;
  try {
    const { response, body } = await putJson("/expenses/expense-lifecycle-test", {
      date: "2026-10-02", branch: "Hoora", category: "Utilities", description: "Water bill",
      amount: 30.125, supplier: "Water Supplier", reference: "INV-15",
    });
    assert.equal(response.status, 200);
    assert.equal(body.description, "Water bill");
    assert.equal(body.amount, 30.125);
    assert.equal(expenseLifecycleFixture.expense.method, "Cash", "editing expense details must not alter its payment method");
    assert.equal(expenseLifecycleFixture.expense.approval_status, "Pending");
    assert.equal(expenseLifecycleFixture.approval.amount, 30.125);
    assert.equal(expenseLifecycleFixture.approval.description, "Water bill — Water Supplier");
  } finally {
    expenseLifecycleFixture = null;
  }
});

test("approved or finance-posted expenses cannot be edited or deleted", async () => {
  expenseLifecycleFixture = makeExpenseLifecycleFixture("Approved").expenseLifecycleFixture;
  try {
    const payload = {
      date: "2026-10-02", branch: "Hoora", category: "Rent", description: "Changed rent",
      amount: 30, supplier: "Test supplier",
    };
    const edited = await putJson("/expenses/expense-lifecycle-test", payload);
    const deleted = await deleteJson("/expenses/expense-lifecycle-test");
    assert.equal(edited.response.status, 409);
    assert.equal(deleted.response.status, 409);
    assert.equal(expenseLifecycleFixture.expense.approval_status, "Approved");
  } finally {
    expenseLifecycleFixture = null;
  }
});

test("deleting a pending expense cancels it and preserves its approval history", async () => {
  expenseLifecycleFixture = makeExpenseLifecycleFixture("Pending").expenseLifecycleFixture;
  try {
    const { response, body } = await deleteJson("/expenses/expense-lifecycle-test");
    assert.equal(response.status, 200);
    assert.equal(body.approvalStatus, "Cancelled");
    assert.equal(expenseLifecycleFixture.expense.approval_status, "Cancelled");
    assert.equal(expenseLifecycleFixture.approval.status, "Cancelled");
  } finally {
    expenseLifecycleFixture = null;
  }
});

test("all finance list and report endpoints respond from read-only database queries", async () => {
  const endpoints: Array<[string, "array" | "object"]> = [
    ["/accounts", "array"],
    ["/finance/account-mappings", "object"],
    ["/journal-entries", "array"],
    ["/journal-register", "array"],
    ["/general-ledger", "object"],
    ["/trial-balance", "array"],
    ["/pnl", "array"],
    ["/balance-sheet", "array"],
    ["/accounts-payable", "object"],
    ["/accounts-receivable", "object"],
    ["/bank-accounts", "array"],
    ["/bank-transactions", "array"],
    ["/cashier-adjustments", "array"],
    ["/revenue-management", "object"],
    ["/bank-reconciliation", "object"],
    ["/vat-reports", "object"],
    ["/cash-closings", "array"],
    ["/petty-cash", "array"],
    ["/fixed-assets", "array"],
    ["/expenses", "array"],
  ];

  fixtureMode = false;
  queryLog.length = 0;
  for (const [path, expectedKind] of endpoints) {
    const { response, body } = await getJson(path);
    assert.equal(response.status, 200, `${path} should return HTTP 200`);
    assert.equal(Array.isArray(body), expectedKind === "array", `${path} response shape`);
  }

  assert.ok(queryLog.length > 0, "GET requests should query the database layer");
  for (const query of queryLog) {
    assert.match(query.sql, /^\s*SELECT\b/i, `read endpoint issued a non-SELECT query: ${query.sql}`);
  }
});

test("account activity reconciles all posted movements for leaf and group accounts", async () => {
  const result = (rows: unknown[]) => ({
    rows,
    rowCount: rows.length,
    command: "SELECT",
    oid: 0,
    fields: [],
  });
  queryLog.length = 0;
  setFinanceTestQueryHandler(async (sql, params = []) => {
    queryLog.push({ sql, params });
    const accountId = String(params[0] ?? "");
    const requestedAccountIds = Array.isArray(params[0]) ? params[0].map(String) : [];
    if (/WITH RECURSIVE account_tree/i.test(sql)) {
      if (accountId === "activity-group") {
        return result([
          { id: "activity-group", code: "10000", name: "Current Assets", type: "Assets", classification: "Current Assets", branch: "All Branches", balance: "0.000", is_group_account: true },
          { id: "activity-computers", code: "10030", name: "Computers & Accessories", type: "Assets", classification: "Fixed Assets", branch: "All Branches", balance: "150.000", is_group_account: false },
          { id: "activity-furniture", code: "10040", name: "Furniture", type: "Assets", classification: "Fixed Assets", branch: "All Branches", balance: "90.000", is_group_account: false },
        ]);
      }
      if (accountId === "activity-payables") {
        return result([
          { id: "activity-payables", code: "13040", name: "Accounts Payable", type: "Liabilities", classification: "Current Liabilities", branch: "All Branches", balance: "90.000", is_group_account: false },
        ]);
      }
      return result([
        { id: "activity-computers", code: "10030", name: "Computers & Accessories", type: "Assets", classification: "Fixed Assets", branch: "All Branches", balance: "240.000", is_group_account: false },
      ]);
    }
    if (/WITH posted_lines AS MATERIALIZED/i.test(sql)) {
      if (requestedAccountIds.includes("activity-payables")) {
        return result([{
          total_count: 1,
          total_debit: "30.000",
          total_credit: "120.000",
          available_branches: ["Hoora"],
          available_sources: ["expense:payment"],
          lines: [{
            journal_id: "activity-ap-journal", date: "2026-11-01", voucher: "BPV-001", stored_voucher_type: "BPV",
            reference_no: "SUP-INV-001", journal_description: "Supplier payment", journal_branch: "Hoora",
            line_number: 1, account_id: "activity-payables", account_code: "13040", account_name: "Accounts Payable",
            description: "Payment against invoice", branch: "Hoora", division: "Operations", cost_center: "",
            debit: "30.000", credit: "120.000", source_type: "", source_event_type: "",
            source_id: null, posting_event_id: null,
            source_payload: {}, method_type: "", cumulative_movement: "-90.000",
          }],
        }]);
      }
      const groupLines = requestedAccountIds.includes("activity-group");
      return result([{
        total_count: groupLines ? 2 : 1,
        total_debit: "240.000",
        total_credit: "0.000",
        available_branches: ["Hoora", "Muharraq"],
        available_sources: ["goods_receiving:posted"],
        lines: groupLines
          ? [
              {
                journal_id: "activity-grn-1", date: "2026-10-30", voucher: "JV-GRN-001", stored_voucher_type: "JV",
                reference_no: "GRN-2026-005", journal_description: "Goods receiving", journal_branch: "Hoora",
                line_number: 1, account_id: "activity-computers", account_code: "10030", account_name: "Computers & Accessories",
                description: "Computers received", branch: "Hoora", division: "", cost_center: "",
                debit: "150.000", credit: "0.000", source_type: "goods_receiving", source_event_type: "posted",
                source_id: "grn-source-1", posting_event_id: "event-source-1",
                source_payload: {}, method_type: "", cumulative_movement: "150.000",
              },
              {
                journal_id: "activity-grn-2", date: "2026-11-01", voucher: "JV-GRN-002", stored_voucher_type: "JV",
                reference_no: "GRN-2026-006", journal_description: "Goods receiving", journal_branch: "Hoora",
                line_number: 1, account_id: "activity-furniture", account_code: "10040", account_name: "Furniture",
                description: "Office furniture received", branch: "Hoora", division: "", cost_center: "",
                debit: "90.000", credit: "0.000", source_type: "goods_receiving", source_event_type: "posted",
                source_id: "grn-source-2", posting_event_id: "event-source-2",
                source_payload: {}, method_type: "", cumulative_movement: "240.000",
              },
            ]
          : [{
              journal_id: "activity-grn-1", date: "2026-10-30", voucher: "JV-GRN-001", stored_voucher_type: "JV",
              reference_no: "GRN-2026-005", journal_description: "Goods receiving", journal_branch: "Hoora",
              line_number: 1, account_id: "activity-computers", account_code: "10030", account_name: "Computers & Accessories",
              description: "Computers received", branch: "Hoora", division: "", cost_center: "",
              debit: "240.000", credit: "0.000", source_type: "goods_receiving", source_event_type: "posted",
              source_id: "grn-source-1", posting_event_id: "event-source-1",
              source_payload: {}, method_type: "", cumulative_movement: "240.000",
            }],
      }]);
    }
    return result([]);
  });

  try {
    const leaf = await getJson("/accounts/activity?accountId=activity-computers");
    assert.equal(leaf.response.status, 200);
    assert.equal(leaf.body.openingBalance, 0);
    assert.equal(leaf.body.totalDebit, 240);
    assert.equal(leaf.body.closingBalance, 240);
    assert.equal(leaf.body.lines[0].balance, 240);
    assert.equal(leaf.body.lines[0].referenceNo, "GRN-2026-005");
    assert.equal(leaf.body.lines[0].sourceId, "grn-source-1");
    assert.equal(leaf.body.lines[0].postingEventId, "event-source-1");
    assert.deepEqual(leaf.body.availableBranches, ["Hoora", "Muharraq"]);
    assert.deepEqual(leaf.body.availableSources, ["goods_receiving:posted"]);

    const filtered = await getJson(
      "/accounts/activity?accountId=activity-computers&page=1&dateFrom=2026-10-01&dateTo=2026-11-30&branch=Hoora&sourceType=goods_receiving%3Aposted&search=computer",
    );
    assert.equal(filtered.response.status, 200);
    const filteredQuery = queryLog.findLast(({ sql }) => /WITH posted_lines AS MATERIALIZED/i.test(sql));
    assert.deepEqual(filteredQuery?.params.slice(3), [
      "2026-10-01", "2026-11-30", "Hoora", "goods_receiving:posted", "computer",
    ]);

    const group = await getJson("/accounts/activity?accountId=activity-group");
    assert.equal(group.response.status, 200);
    assert.equal(group.body.account.isGroupAccount, true);
    assert.equal(group.body.lines.length, 2);
    assert.deepEqual(group.body.lines.map((line: any) => line.balance), [150, 240]);
    assert.equal(group.body.closingBalance, 240);

    const creditNormal = await getJson("/accounts/activity?accountId=activity-payables");
    assert.equal(creditNormal.response.status, 200);
    assert.equal(creditNormal.body.openingBalance, 0);
    assert.equal(creditNormal.body.closingBalance, 90);
    assert.equal(creditNormal.body.lines[0].balance, 90);
    assert.deepEqual(creditNormal.body.availableSources, ["expense:payment"]);

    assert.ok(queryLog.every(({ sql }) => /^\s*WITH\b/i.test(sql)), "account activity must use read-only queries");
  } finally {
    setFinanceTestQueryHandler(fakeQuery);
  }
});

test("finance journals and ledger expose 50-row pages with pagination metadata", async () => {
  const sampleJournals = Array.from({ length: 57 }, (_, index) => ({
    id: `page-je-${index + 1}`,
    no: `JV-PAGE-${String(index + 1).padStart(3, "0")}`,
    date: "2026-10-01",
    voucher_type: "JV",
    description: "Pagination test row",
    status: "Posted",
  }));
  const result = (rows: unknown[]) => ({
    rows,
    rowCount: rows.length,
    command: "SELECT",
    oid: 0,
    fields: [],
  });

  queryLog.length = 0;
  setFinanceTestQueryHandler(async (sql, params = []) => {
    queryLog.push({ sql, params });
    if (/SELECT COALESCE\(NULLIF\(BTRIM\(voucher_type\), ''\), ''\) AS voucher_type/i.test(sql)) {
      return result([
        { voucher_type: "", count: 2 },
        { voucher_type: "JV", count: 57 },
        { voucher_type: "LEGACY", count: 1 },
      ]);
    }
    if (/SELECT COUNT\(\*\)::int AS total_count FROM journal_entries j/i.test(sql)) {
      return result([{ total_count: sampleJournals.length }]);
    }
    if (/SELECT status, COUNT\(\*\)::int AS count FROM journal_entries/i.test(sql)) {
      return result([{ status: "Posted", count: sampleJournals.length }]);
    }
    if (/SELECT DISTINCT voucher_type FROM journal_entries/i.test(sql)) {
      return result([{ voucher_type: "JV" }]);
    }
    if (/SELECT COUNT\(\*\)::int AS count/i.test(sql)) {
      return result([{ count: 2 }]);
    }
    if (/SELECT j\.\*[\s\S]+FROM journal_entries j/i.test(sql)) {
      const limit = Number(params.at(-2));
      const offset = Number(params.at(-1));
      return result(sampleJournals.slice(offset, offset + limit));
    }
    if (/SELECT\s+a\.\*/i.test(sql)) return result([]);
    if (/WITH line_rows AS MATERIALIZED/i.test(sql)) {
      return result([{
        total_count: 0,
        total_debit: 0,
        total_credit: 0,
        lines: [],
        selected_account_summary: null,
      }]);
    }
    return result([]);
  });

  try {
    const first = await getJson("/journal-entries?page=1");
    assert.equal(first.response.status, 200);
    assert.equal(first.body.entries.length, 50);
    assert.equal(first.body.totalCount, 57);
    assert.equal(first.body.totalPages, 2);
    assert.equal(first.body.statusCounts.Posted, 57);

    const second = await getJson("/journal-register?page=2");
    assert.equal(second.response.status, 200);
    assert.equal(second.body.entries.length, 7);
    assert.equal(second.body.page, 2);
    assert.deepEqual(second.body.voucherTypes, ["JV"]);

    const ledger = await getJson("/general-ledger?page=1");
    assert.equal(ledger.response.status, 200);
    assert.equal(ledger.body.lines.length, 0);
    assert.equal(ledger.body.pageSize, 50);
    assert.deepEqual(ledger.body.voucherTypes, ["JV", "PV", "RV", "BPV", "BRV", "CN", "DN", "LEGACY"]);
    assert.equal(ledger.body.unspecifiedVoucherTypeCount, 2);
    const allTypesQuery = queryLog.find(({ sql }) => sql.includes("WITH line_rows AS MATERIALIZED"));
    assert.deepEqual(allTypesQuery?.params, [null, null, null, null, null, null, 50, 0]);
    assert.ok(queryLog.some(({ params }) => params.at(-2) === 50 && params.at(-1) === 50));

    queryLog.length = 0;
    const scopedLedger = await getJson("/general-ledger?page=1&accountId=cash&branch=Hoora&voucherType=BPV&dateFrom=2026-08-28&dateTo=2026-10-31&search=sample");
    assert.equal(scopedLedger.response.status, 200);
    const scopedQuery = queryLog.find(({ sql }) => sql.includes("WITH line_rows AS MATERIALIZED"));
    assert.deepEqual(scopedQuery?.params, ["cash", "Hoora", "BPV", "2026-08-28", "2026-10-31", "sample", 50, 0]);
    assert.ok(scopedQuery?.sql.includes("scoped_openings") && scopedQuery.sql.includes("balance_scope"));
    assert.ok(scopedQuery?.sql.includes("__UNSPECIFIED__"));
    assert.match(scopedQuery?.sql ?? "", /WHERE j\.status = 'Posted'/);
    const openingSql = scopedQuery?.sql.slice(
      scopedQuery.sql.indexOf("scoped_openings AS"),
      scopedQuery.sql.indexOf("ledger_rows AS"),
    ) ?? "";
    assert.match(openingSql, /l\.date::date < \$4::date/);
    assert.doesNotMatch(openingSql, /voucher_type/);
    assert.match(scopedQuery?.sql ?? "", /openingBalance', opening_balance[\s\S]*period_debit[\s\S]*period_credit/);
    assert.match(scopedQuery?.sql ?? "", /CASE[\s\S]*WHEN \$2::text IS NULL OR o\.branch = \$2::text[\s\S]*ELSE 0/);
  } finally {
    setFinanceTestQueryHandler(fakeQuery);
  }
});

test("E-Invoices register combines E-Invoices, Back-Office Invoices, and complete POS bills without writing finance", async () => {
  fixtureMode = true;
  queryLog.length = 0;
  setInvoiceTestFixtures([
    {
      id: "einv-manual-1",
      no: "EINV-2026-001",
      date: "2026-10-21",
      dueDate: "2026-11-20",
      customerName: "Catering Customer",
      branch: "Head Office",
      status: "Issued",
      subtotal: 100,
      vat: 10,
      total: 110,
      amountDue: 110,
    },
    {
      id: "boi-1",
      no: "BOI-2026-001",
      date: "2026-10-20",
      dueDate: "2026-11-19",
      customerName: "Corporate Catering Customer",
      branch: "Head Office",
      status: "Draft",
      subtotal: 50,
      vat: 5,
      total: 55,
      amountDue: 0,
    },
  ]);

  const { response, body } = await getJson("/invoices?documentType=EInvoice");
  assert.equal(response.status, 200);
  assert.deepEqual(body.map((invoice: any) => invoice.invoiceNo ?? invoice.no), [
    "POS-ORD-00042",
    "EINV-2026-001",
    "BOI-2026-001",
  ]);
  assert.equal(body[0].sourceType, "pos_order");
  assert.equal(body[0].status, "Paid");
  assert.equal(body[0].amountDue, 0);
  assert.equal(body[0].vat, 1);
  assert.equal(body[0].payments[0].methodName, "Cash");
  assert.equal(body[1].sourceType, "manual");
  assert.equal(body[2].sourceType, "back_office");
  assert.equal(body[2].status, "Draft");
  assert.ok(queryLog.every(({ sql }) => /^\s*SELECT\b/i.test(sql)), "register must not write or repost POS sales");

  const backOffice = await getJson("/invoices?documentType=BackOffice");
  assert.equal(backOffice.response.status, 200);
  assert.deepEqual(backOffice.body.map((invoice: any) => invoice.invoiceNo ?? invoice.no), ["BOI-2026-001"]);
  fixtureMode = false;
});

test("accounting reports change when the database journal fixture changes", async () => {
  fixtureMode = true;
  queryLog.length = 0;

  const accountsResponse = await getJson("/accounts");
  assert.equal(accountsResponse.body[0].name, "Cash Sentinel");

  const ledger = await getJson("/general-ledger");
  assert.equal(ledger.body.lines.length, 2);
  assert.equal(ledger.body.lines[0].balance, 421.75);
  assert.equal(ledger.body.lines[1].balance, -421.75);
  assert.equal(ledger.body.accounts[0].opening_balance, 100);
  assert.equal(ledger.body.lines[0].reference_no, "REF-SENTINEL");
  assert.equal(ledger.body.lines[0].journal_lines.length, 2);
  assert.equal(ledger.body.lines[0].journal_lines[0].accountName, "Cash Sentinel");

  const trialBalance = await getJson("/trial-balance");
  assert.equal(trialBalance.body.length, 3);
  assert.equal(trialBalance.body[0].opening_debit, 100);
  assert.equal(trialBalance.body[0].period_debit, 321.75);
  assert.equal(trialBalance.body[0].closing_debit, 421.75);
  assert.equal(trialBalance.body[1].opening_credit, 100);
  assert.equal(trialBalance.body[1].period_credit, 321.75);
  assert.equal(trialBalance.body[1].closing_credit, 421.75);
  assert.equal(trialBalance.body[2].id, "acct-zero-expense");
  assert.equal(trialBalance.body[2].opening_debit, 0);
  assert.equal(trialBalance.body[2].period_debit, 0);
  assert.equal(trialBalance.body[2].closing_credit, 0);
  assert.ok(!trialBalance.body.some((row: any) => ["acct-zero-group", "acct-inactive-zero"].includes(row.id)));

  const pnl = await getJson("/pnl?from=2026-09-01&to=2026-09-30");
  assert.equal(pnl.body.length, 1);
  assert.equal(pnl.body[0].period_amount, 321.75);
  const balanceSheet = await getJson("/balance-sheet");
  const cashOnBalanceSheet = balanceSheet.body.find((row: any) => row.id === "acct-cash-sentinel");
  const unclosedPnl = balanceSheet.body.find((row: any) => row.id === "calculated-unclosed-pnl");
  assert.equal(cashOnBalanceSheet.statement_balance, 421.75);
  assert.equal(unclosedPnl.statement_balance, 421.75);
  assert.equal(cashOnBalanceSheet.statement_balance, unclosedPnl.statement_balance);
  const reportJournalQueries = queryLog.filter(({ sql }) => /FROM journal_entries/i.test(sql));
  assert.ok(reportJournalQueries.length > 0, "report queries should read journal entries");
  assert.ok(
    reportJournalQueries.every(({ sql }) => /WHERE status='Posted'/i.test(sql)),
    "draft journals must not be included in posted-ledger reports",
  );
});

test("Balance Sheet returns balances as of the requested date using only posted later movements", async () => {
  fixtureMode = true;
  const cash = accounts.find((account) => account.id === "acct-cash-sentinel")!;
  const sales = accounts.find((account) => account.id === "acct-sales-sentinel")!;
  const originalCashBalance = cash.balance;
  const originalSalesBalance = sales.balance;
  const futureJournal = {
    id: "je-sentinel-future",
    no: "JV-SENTINEL-FUTURE",
    date: "2026-10-05",
    branch: "Sentinel Outlet",
    status: "Posted",
    reference_no: "REF-SENTINEL-FUTURE",
    lines: [
      { accountId: cash.id, debit: 50, credit: 0 },
      { accountId: sales.id, debit: 0, credit: 50 },
    ],
  };
  cash.balance = 471.75;
  sales.balance = 471.75;
  postedJournals.push(futureJournal);

  try {
    const historical = await getJson("/balance-sheet?asOf=2026-09-30");
    assert.equal(historical.response.status, 200);
    assert.equal(
      historical.body.find((row: any) => row.id === cash.id).statement_balance,
      421.75,
    );
    assert.equal(
      historical.body.find((row: any) => row.id === "calculated-unclosed-pnl").statement_balance,
      421.75,
    );

    const onPostingDate = await getJson("/balance-sheet?asOf=2026-10-05");
    assert.equal(onPostingDate.body.find((row: any) => row.id === cash.id).statement_balance, 471.75);
    assert.equal(onPostingDate.body.find((row: any) => row.id === "calculated-unclosed-pnl").statement_balance, 471.75);

    const invalidDate = await getJson("/balance-sheet?asOf=2026-02-30");
    assert.equal(invalidDate.response.status, 400);
  } finally {
    postedJournals.pop();
    cash.balance = originalCashBalance;
    sales.balance = originalSalesBalance;
    fixtureMode = false;
  }
});

test("Profit & Loss includes only posted activity inside the selected dates", async () => {
  fixtureMode = true;
  const testJournals = [
    {
      id: "je-pnl-december",
      date: "2025-12-29",
      branch: "Sentinel Outlet",
      status: "Posted",
      lines: [{ accountId: "acct-sales-sentinel", debit: 0, credit: 250 }],
    },
    {
      id: "je-pnl-january",
      date: "2026-01-12",
      branch: "Sentinel Outlet",
      status: "Posted",
      lines: [{ accountId: "acct-sales-sentinel", debit: 0, credit: 75 }],
    },
    {
      id: "je-pnl-close",
      date: "2026-01-31",
      branch: "Sentinel Outlet",
      reference_no: "YE-CLOSE:2025-2026:Sentinel Outlet",
      status: "Posted",
      lines: [{ accountId: "acct-sales-sentinel", debit: 75, credit: 0 }],
    },
    {
      id: "je-pnl-close-reversal",
      date: "2026-01-31",
      branch: "Sentinel Outlet",
      reference_no: "REVERSAL:YE-CLOSE:2025-2026:Sentinel Outlet",
      status: "Posted",
      lines: [{ accountId: "acct-sales-sentinel", debit: 0, credit: 75 }],
    },
  ];
  postedJournals.push(...testJournals);
  try {
    const january = await getJson("/pnl?from=2026-01-01&to=2026-01-31");
    assert.equal(january.response.status, 200);
    assert.equal(january.body.find((row: any) => row.id === "acct-sales-sentinel").period_amount, 75);
    const branchJanuary = await getJson("/pnl?from=2026-01-01&to=2026-01-31&branch=Sentinel%20Outlet");
    assert.equal(branchJanuary.body.find((row: any) => row.id === "acct-sales-sentinel").period_amount, 75);
    const december = await getJson("/pnl?from=2025-12-01&to=2025-12-31");
    assert.equal(december.body.find((row: any) => row.id === "acct-sales-sentinel").period_amount, 250);
    const invalidRange = await getJson("/pnl?from=2026-02-30&to=2026-03-01");
    assert.equal(invalidRange.response.status, 400);
  } finally {
    postedJournals.splice(postedJournals.length - testJournals.length, testJournals.length);
  }
});

test("year-end close creates a branch-scoped Draft JV and prevents duplicate drafts", async () => {
  fixtureMode = true;
  createdJournalEntries.length = 0;
  accounts.push(...yearEndCloseAccounts);
  const sourceJournal = {
    id: "je-close-source",
    no: "JV-CLOSE-SOURCE",
    date: "2020-06-10",
    branch: "Sentinel Outlet",
    status: "Posted",
    reference_no: "SOURCE",
    lines: [
      { accountId: "acct-cash-sentinel", debit: 100, credit: 0 },
      { accountId: "acct-close-expense", debit: 30, credit: 0 },
      { accountId: "acct-sales-sentinel", debit: 0, credit: 130 },
    ],
  };
  postedJournals.push(sourceJournal);
  try {
    const result = await postJson("/year-end-close/draft", {
      financialYearStart: 2020,
      branch: "Sentinel Outlet",
      retainedEarningsAccountId: "acct-retained-sentinel",
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.status, "Draft");
    assert.equal(result.body.branch, "Sentinel Outlet");
    assert.equal(result.body.date, "2021-03-31");
    const lines = result.body.lines;
    assert.deepEqual(lines.find((line: any) => line.accountId === "acct-sales-sentinel"), {
      accountId: "acct-sales-sentinel",
      debit: 130,
      credit: 0,
      description: "Close Sales Sentinel for FY 2020–2021",
    });
    assert.deepEqual(lines.find((line: any) => line.accountId === "acct-close-expense"), {
      accountId: "acct-close-expense",
      debit: 0,
      credit: 30,
      description: "Close Close Test Expense for FY 2020–2021",
    });
    assert.deepEqual(lines.find((line: any) => line.accountId === "acct-retained-sentinel"), {
      accountId: "acct-retained-sentinel",
      debit: 0,
      credit: 100,
      description: "Transfer FY 2020–2021 profit or loss to equity",
    });

    const duplicate = await postJson("/year-end-close/draft", {
      financialYearStart: 2020,
      branch: "Sentinel Outlet",
      retainedEarningsAccountId: "acct-retained-sentinel",
    });
    assert.equal(duplicate.response.status, 409);
  } finally {
    postedJournals.pop();
    createdJournalEntries.length = 0;
    accounts.splice(accounts.length - yearEndCloseAccounts.length, yearEndCloseAccounts.length);
  }
});

test("trial balance PTD uses the selected month and YTD uses the fiscal year starting April 1", async () => {
  fixtureMode = true;
  const additionalJournals = [
    {
      id: "je-before-fiscal-year",
      date: "2026-03-31",
      status: "Posted",
      lines: [
        { accountId: "acct-cash-sentinel", debit: 20, credit: 0 },
        { accountId: "acct-sales-sentinel", debit: 0, credit: 20 },
      ],
    },
    {
      id: "je-fiscal-year-start",
      date: "2026-04-01",
      status: "Posted",
      lines: [
        { accountId: "acct-cash-sentinel", debit: 40, credit: 0 },
        { accountId: "acct-sales-sentinel", debit: 0, credit: 40 },
      ],
    },
    {
      id: "je-selected-month",
      date: "2026-10-31",
      status: "Posted",
      lines: [
        { accountId: "acct-cash-sentinel", debit: 30, credit: 0 },
        { accountId: "acct-sales-sentinel", debit: 0, credit: 30 },
      ],
    },
  ];
  postedJournals.push(...additionalJournals);
  try {
    const { response, body } = await getJson("/trial-balance?month=2026-10");
    assert.equal(response.status, 200);
    const cash = body.find((row: any) => row.id === "acct-cash-sentinel");
    const sales = body.find((row: any) => row.id === "acct-sales-sentinel");
    assert.equal(cash.ptd_net, 30);
    assert.equal(cash.ytd_net, 391.75); // April + September + October; March is excluded.
    assert.equal(sales.ptd_net, -30);
    assert.equal(sales.ytd_net, -391.75);
  } finally {
    postedJournals.splice(postedJournals.length - additionalJournals.length, additionalJournals.length);
  }
});

test("revenue and VAT reports keep legacy, back-office, POS, and purchase sources distinct", async () => {
  fixtureMode = true;
  queryLog.length = 0;

  const revenue = await getJson("/revenue-management");
  assert.equal(revenue.body.total, 230);
  assert.equal(revenue.body.legacy_invoice_revenue, 80);
  assert.equal(revenue.body.pos_revenue, 100);
  assert.equal(revenue.body.back_office_invoice_revenue, 50);
  assert.equal(revenue.body.pos_orders.length, 1);
  assert.equal(revenue.body.pos_posting_summary.unposted_count, 1);
  assert.equal(revenue.body.pos_posting_summary.unposted_gross, 100);
  assert.equal(revenue.body.pos_orders[0].finance_status, "Not linked");
  assert.deepEqual(revenue.body.by_branch, [
    { name: "Current Outlet", value: 230 },
  ]);
  assert.equal(revenue.body.invoices[0].no, "INV-CURRENT");
  assert.equal(revenue.body.back_office_invoices[0].no, "BO-CURRENT");
  const revenueSourceQueries = queryLog.filter(({ sql }) => /FROM (?:invoices|back_office_invoices|orders)\b/i.test(sql));
  assert.equal(revenueSourceQueries.length, 3);
  for (const query of revenueSourceQueries) {
    assert.match(query.sql, /date\s*>=\s*\$1/i);
    assert.equal(query.params[0], "2026-10-01");
  }
  assert.match(revenue.body.source_integrity_note, /overlap is not inferred/i);

  const vat = await getJson("/vat-reports");
  assert.equal(vat.body.output_lines.length, 5);
  assert.equal(vat.body.output_lines[0].reference, "INV-SENTINEL");
  assert.equal(vat.body.output_lines[1].vat_amount, 0);
  assert.equal(vat.body.output_lines[2].source, "Back-office invoice");
  assert.equal(vat.body.output_lines[4].vat_amount, 9);
  assert.equal(vat.body.total_output, 54);
  assert.deepEqual(vat.body.input_lines.map((line: any) => line.reference), ["PUR-VAT-SENTINEL", "PUR-VAT-POSTED"]);
  assert.equal(vat.body.input_lines[0].net_amount, 10);
  assert.equal(vat.body.input_lines[0].vat_amount, 1);
  assert.equal(vat.body.input_lines[1].net_amount, 12);
  assert.equal(vat.body.input_lines[1].vat_amount, 1.2);
  assert.equal(vat.body.total_input, 2.2);
  assert.equal(vat.body.net_payable, 51.8);
  assert.equal(vat.body.vat_rate, 0.1);
  assert.equal(vat.body.unclassified_pos_count, 1);
});

test("accounts receivable reports live back-office and legacy invoices as separate sources", async () => {
  fixtureMode = true;

  const receivables = await getJson("/accounts-receivable");
  assert.equal(receivables.body.sources.back_office.unpaid.length, 1);
  assert.equal(receivables.body.sources.back_office.unpaid[0].no, "BO-OPEN");
  assert.equal(receivables.body.sources.back_office.unpaid[0].amount_due, 35);
  assert.equal(receivables.body.sources.back_office.unpaid[0].paid_amount, 20);
  assert.equal(receivables.body.sources.back_office.all.length, 3);
  assert.equal(receivables.body.sources.legacy.unpaid.length, 2);
  assert.ok(receivables.body.sources.legacy.unpaid.every((invoice: any) => invoice.status !== "Draft"));
});

test("invoice receipt register resolves invoice details and retains finance review status", async () => {
  const previousFixtureMode = fixtureMode;
  const previousEvents = postingEventRows;
  fixtureMode = true;
  postingEventRows = [{
    id: "receipt-event-sentinel",
    source_id: "receipt-sentinel",
    journal_id: null,
    status: "NeedsReview",
    reason: "No Accounts Receivable mapping",
    source_payload: {
      sourceType: "back_office",
      branch: "Sentinel Outlet",
      invoiceId: "bo-open",
      amount: 20,
      paymentMethodId: "pm-cash",
      paymentMethodName: "Cash",
      reference: "BANK-REF-20",
      date: "2026-09-18",
    },
    created_at: "2026-09-18T12:00:00.000Z",
    updated_at: "2026-09-18T12:00:00.000Z",
  }];

  try {
    const response = await getJson("/invoice-receipts");
    assert.equal(response.response.status, 200);
    assert.equal(response.body.length, 1);
    assert.equal(response.body[0].id, "receipt-sentinel");
    assert.equal(response.body[0].invoiceNo, "BO-OPEN");
    assert.equal(response.body[0].customerName, "Back Office Customer");
    assert.equal(response.body[0].branch, "Sentinel Outlet");
    assert.equal(response.body[0].amount, 20);
    assert.equal(response.body[0].reference, "BANK-REF-20");
    assert.equal(response.body[0].status, "NeedsReview");
    assert.equal(response.body[0].journalId, null);
  } finally {
    fixtureMode = previousFixtureMode;
    postingEventRows = previousEvents;
  }
});

test("invoice receipt endpoint applies the saved source balance and creates an accounting review event", async () => {
  fixtureMode = true;
  queryLog.length = 0;
  const response = await fetch(`${origin}/invoice-receipts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sourceType: "back_office",
      invoiceId: "bo-open",
      date: "2026-09-18",
      amount: 35,
      paymentMethodId: "pm-cash",
      reference: "RCPT-35",
    }),
  });
  const body = await response.json() as any;
  assert.equal(response.status, 201);
  assert.equal(body.amount_due, 0);
  assert.equal(body.status, "NeedsReview");
  const update = queryLog.find(({ sql }) => /UPDATE back_office_invoices/i.test(sql));
  assert.deepEqual(update?.params.slice(0, 3), ["0.000", "Paid", "bo-open"]);
  const eventInsert = queryLog.find(({ sql }) => /INSERT INTO finance_posting_events/i.test(sql));
  assert.ok(eventInsert);
  const eventPayload = JSON.parse(String(eventInsert.params[5]));
  assert.equal(eventPayload.sourceType, "back_office");
  assert.equal(eventPayload.invoiceId, "bo-open");
  assert.equal(eventPayload.amount, 35);
  fixtureMode = false;
});

test("invoice receipt endpoint rejects an amount above the stored back-office balance", async () => {
  fixtureMode = true;
  queryLog.length = 0;
  const response = await fetch(`${origin}/invoice-receipts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sourceType: "back_office",
      invoiceId: "bo-open",
      date: "2026-09-18",
      amount: 36,
      paymentMethodId: "pm-cash",
    }),
  });
  const body = await response.json() as any;
  assert.equal(response.status, 409);
  assert.equal(body.amountDue, 35);
  assert.ok(!queryLog.some(({ sql }) => /INSERT INTO finance_posting_events/i.test(sql)));
  fixtureMode = false;
});

test("cash closing derives totals and status from the submitted finance values", async () => {
  fixtureMode = false;
  queryLog.length = 0;
  const response = await fetch(`${origin}/cash-closings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      date: "2026-09-12",
      cashier: "Finance Test",
      branch: "Sentinel Outlet",
      shift: "Evening",
      openingCash: 100,
      cashSales: 250,
      cardSales: 50,
      benefitPaySales: 25,
      closingCash: 351,
    }),
  });
  const body = await response.json() as any;
  assert.equal(response.status, 201);
  assert.equal(body.total_sales, 325);
  assert.equal(body.expected_cash, 350);
  assert.equal(body.difference, 1);
  assert.equal(body.status, "Over");
  assert.ok(queryLog.some(({ sql }) => /INSERT INTO cash_closings/i.test(sql)));
});

test("cash closing snapshots POS and declared totals per enabled payment method", async () => {
  fixtureMode = false;
  queryLog.length = 0;
  const response = await fetch(`${origin}/cash-closings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      date: "2026-09-12",
      cashier: "Finance Test",
      branch: "Sentinel Outlet",
      shift: "Evening",
      openingCash: 100,
      closingCash: 110.125,
      paymentSales: [
        { paymentMethodId: "pm-cash", amount: 10.125 },
        { paymentMethodId: "pm-card", amount: 4.5 },
      ],
    }),
  });
  const body = await response.json() as any;
  assert.equal(response.status, 201);
  assert.equal(body.cash_sales, 10.125);
  assert.equal(body.card_sales, 4.5);
  assert.equal(body.benefit_pay_sales, 0);
  assert.equal(body.total_sales, 14.625);
  assert.equal(body.expected_cash, 110.125);
  assert.equal(body.difference, 0);
  assert.equal(body.status, "Balanced");

  const insert = queryLog.find(({ sql }) => /INSERT INTO cash_closings/i.test(sql));
  assert.ok(insert);
  const declared = JSON.parse(String(insert.params[17]));
  assert.deepEqual(declared, [
    { payment_method_id: "pm-cash", method_type: "cash", method_name: "Cash", amount: 10.125 },
    { payment_method_id: "pm-card", method_type: "card", method_name: "Card", amount: 4.5 },
  ]);
  const snapshot = JSON.parse(String(insert.params[16]));
  assert.equal(snapshot.payment_totals.length, 2);
  assert.equal(snapshot.total_amount, 0);
});

test("journal validation rejects malformed and floating-point-invalid lines", () => {
  const validAccounts = [
    { id: "cash", code: "1000", type: "Assets", status: "Active" },
    { id: "sales", code: "4000", type: "Revenue", status: "Active" },
    { id: "gift-liability", code: "2100", type: "Liabilities", status: "Active" },
    { id: "salary-expense", code: "6100", type: "Expenses", status: "Active" },
  ];
  assert.equal(validateJournalLines([
    { accountId: "cash", debit: 1.001, credit: 0 },
    { accountId: "sales", debit: 0, credit: 1.001 },
  ], validAccounts).ok, true);
  assert.equal(validateJournalLines([
    { accountId: "cash", debit: 1.0001, credit: 0 },
    { accountId: "sales", debit: 0, credit: 1.0001 },
  ], validAccounts).ok, false);
  assert.equal(validateJournalLines([
    { accountId: "cash", debit: 2, credit: 1 },
    { accountId: "sales", debit: 0, credit: 2 },
  ], validAccounts).ok, false);
});

test("account mapping validation requires active postable leaf accounts and exact types", () => {
  const validAccounts = [
    { id: "cash", code: "1000", type: "Assets", classification: "Current Assets", status: "Active", branch: "Hoora" },
    { id: "fixed", code: "15000", type: "Assets", classification: "Fixed Assets", status: "Active", branch: "Hoora" },
    { id: "sales", code: "4000", type: "Revenue", status: "Active" },
    { id: "gift-liability", code: "2100", type: "Liabilities", status: "Active" },
    { id: "inactive", code: "1001", type: "Assets", status: "Inactive" },
    { id: "parent", code: "1100", type: "Assets", status: "Active" },
    { id: "child", code: "1101", type: "Assets", status: "Active", parent_id: "parent" },
  ];
  assert.equal(validateAccountMappings({ cashOnHand: "cash" }, validAccounts, [{ id: "bank-1" }]).ok, true);
  assert.equal(validateAccountMappings({ unknown: "cash" }, validAccounts, []).ok, false);
  assert.equal(validateAccountMappings({ cashOnHand: "sales" }, validAccounts, []).ok, false);
  assert.equal(validateAccountMappings({ payrollPayable: "gift-liability" }, validAccounts, []).ok, true);
  assert.equal(validateAccountMappings({ payrollPayable: "sales" }, validAccounts, []).ok, false);
  assert.equal(validateAccountMappings({ cashOnHand: "inactive" }, validAccounts, []).ok, false);
  assert.equal(validateAccountMappings({ cashOnHand: "parent" }, validAccounts, []).ok, false);
  assert.equal(validateAccountMappings({ fixedAssets: "cash" }, validAccounts, []).ok, false);
  assert.equal(validateAccountMappings({ fixedAssets: "fixed" }, validAccounts, []).ok, true);
  assert.equal(validateAccountMappings({
    branchMappings: { Hoora: { fixedAssets: "cash" } },
  }, validAccounts, []).ok, false);
  assert.equal(isFixedAssetPostingAccount(validAccounts[1], validAccounts, "Hoora"), true);
  assert.equal(isFixedAssetPostingAccount(validAccounts[0], validAccounts, "Hoora"), false);
  assert.equal(isFixedAssetPostingAccount(validAccounts[1], validAccounts, "Budaiya"), false);
  assert.equal(validateAccountMappings({ bankAccounts: { "bank-2": "cash" } }, validAccounts, [{ id: "bank-1" }]).ok, false);
  assert.equal(validateAccountMappings({
    paymentMethodAccounts: { "pm-1": "cash", "pm-6": "gift-liability" },
  }, validAccounts, []).ok, true);
});

test("account mappings read preserves saved references for review while writes remain validated", async () => {
  const savedMappings = {
    accountsReceivable: "removed-account-id",
    branchMappings: { Hoora: { cashOnHand: "acct-cash-sentinel" } },
  };
  financeMappingSetting = JSON.stringify(savedMappings);
  try {
    const { response, body } = await getJson("/finance/account-mappings");
    assert.equal(response.status, 200);
    assert.deepEqual(body, savedMappings);
    assert.equal(validateAccountMappings(savedMappings, accounts, []).ok, false);
  } finally {
    financeMappingSetting = null;
  }
});

test("fixed asset correction reverses and reposts once without deleting the source journal", async () => {
  const state: any = {
    asset: {
      id: "fa-0003-id", code: "FA-0003", branch: "Hoora", approval_status: "Approved",
      purchase_value: "25000.000", history: [],
    },
    accounts: [
      { id: "cash", code: "POS-CASH", name: "Cash on Hand", type: "Assets",
        classification: "Current Assets", status: "Active", branch: "Hoora", balance: 25000 },
      { id: "ap", code: "21000", name: "Accounts Payable", type: "Liabilities",
        classification: "Current Liabilities", status: "Active", branch: "Hoora", balance: 25000 },
      { id: "fixed", code: "15000", name: "Fixed Assets", type: "Assets",
        classification: "Fixed Assets", status: "Active", branch: "Hoora", balance: 0 },
    ],
    journals: [{
      id: "original-journal", no: "AUTO-ORIGINAL", date: "2026-11-04", branch: "Hoora",
      voucher_type: "JV", reference_no: "asset_purchase:fa-0003-id:approved",
      description: "Asset purchase FA-0003", status: "Posted", created_by: "Finance automation",
      lines: [
        { accountId: "cash", debit: 25000, credit: 0 },
        { accountId: "ap", debit: 0, credit: 25000 },
      ],
      approval_history: [{ action: "Posted" }],
    }],
    events: [{
      id: "original-event", source_type: "asset_purchase", source_id: "fa-0003-id",
      event_type: "approved", journal_id: "original-journal", status: "Posted",
    }],
  };
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/pg_advisory_xact_lock/i.test(sql)) return { rows: [] };
      if (/SELECT COALESCE\(MAX\(substring\(no/i.test(sql)) return { rows: [{ next: "1" }] };
      if (/FROM fixed_assets WHERE id=\$1 FOR UPDATE/i.test(sql)) return { rows: [state.asset] };
      if (/FROM finance_posting_events\s+WHERE source_type='asset_purchase_correction'/i.test(sql)) {
        return { rows: state.events.filter((event: any) =>
          event.source_type === "asset_purchase_correction" && params[1].includes(event.event_type)) };
      }
      if (/FROM finance_posting_events\s+WHERE source_type='asset_purchase'/i.test(sql)) {
        return { rows: state.events.filter((event: any) =>
          event.source_type === "asset_purchase" && event.source_id === params[0] && event.event_type === "approved") };
      }
      if (/FROM finance_posting_events\s+WHERE source_type=\$1/i.test(sql)) {
        return { rows: state.events.filter((event: any) =>
          event.source_type === params[0] && event.source_id === params[1] && event.event_type === params[2]) };
      }
      if (/FROM journal_entries WHERE id=\$1 FOR UPDATE/i.test(sql)) {
        return { rows: state.journals.filter((journal: any) => journal.id === params[0]) };
      }
      if (/FROM branches WHERE name=\$1/i.test(sql)) return { rows: [{ name: params[0] }] };
      if (/FROM accounts FOR UPDATE/i.test(sql) || /SELECT \* FROM accounts$/i.test(sql)) return { rows: state.accounts };
      if (/FROM company_settings WHERE key=\$1/i.test(sql)) {
        return { rows: [{
          value: JSON.stringify({
            branchMappings: { Hoora: { fixedAssets: "fixed", accountsPayable: "ap" } },
          }),
        }] };
      }
      if (/INSERT INTO journal_entries/i.test(sql)) {
        const journal = {
          id: params[0], no: params[1], date: params[2], branch: params[3],
          voucher_type: params[4], reference_no: params[5], description: params[6],
          status: "Approved", created_by: params[7], lines: JSON.parse(params[8]),
          approval_history: [],
        };
        state.journals.push(journal);
        return { rows: [] };
      }
      if (/UPDATE accounts SET balance/i.test(sql)) {
        const account = state.accounts.find((row: any) => row.id === params[1]);
        account.balance += Number(params[0]);
        return { rows: [account] };
      }
      if (/UPDATE journal_entries SET status='Posted'/i.test(sql)) {
        const journal = state.journals.find((row: any) => row.id === params[1]);
        journal.status = "Posted";
        journal.approval_history = JSON.parse(params[0]);
        return { rows: [journal] };
      }
      if (/INSERT INTO finance_posting_events/i.test(sql)) {
        const event = {
          id: params[0], source_type: params[1], source_id: params[2],
          event_type: params[3], journal_id: params[4], status: "Posted",
          reason: null, source_payload: JSON.parse(params[5]),
        };
        state.events.push(event);
        return { rows: [event] };
      }
      if (/UPDATE fixed_assets SET history=/i.test(sql)) {
        state.asset.history = JSON.parse(params[0]);
        return { rows: [state.asset] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const actor = { id: "test-admin", name: "Finance administrator" };
  const first = await correctFixedAssetPosting(client, state.asset.id, actor, "2026-11-06");
  assert.equal(first.status, "Posted");
  assert.equal(first.alreadyCorrected, false);
  assert.equal(state.journals.length, 3);
  assert.equal(state.journals[0].status, "Posted");
  assert.deepEqual(state.journals[1].lines, [
    { accountId: "cash", debit: 0, credit: 25000 },
    { accountId: "ap", debit: 25000, credit: 0 },
  ]);
  assert.deepEqual(state.journals[2].lines, [
    { accountId: "fixed", debit: 25000, credit: 0 },
    { accountId: "ap", debit: 0, credit: 25000 },
  ]);
  assert.equal(state.accounts.find((account: any) => account.id === "cash").balance, 0);
  assert.equal(state.accounts.find((account: any) => account.id === "fixed").balance, 25000);
  assert.equal(state.accounts.find((account: any) => account.id === "ap").balance, 25000);
  assert.equal(state.events.filter((event: any) => event.source_type === "asset_purchase_correction").length, 2);
  assert.equal(state.asset.history.length, 1);

  const retry = await correctFixedAssetPosting(client, state.asset.id, actor, "2026-11-06");
  assert.equal(retry.status, "Posted");
  assert.equal(retry.alreadyCorrected, true);
  assert.equal(retry.originalJournalId, "original-journal");
  assert.equal(state.journals.length, 3);
  assert.equal(state.events.filter((event: any) => event.source_type === "asset_purchase_correction").length, 2);
  assert.equal(state.asset.history.length, 1);
});

test("account mapping validation preserves legacy tender references without treating them as current account IDs", () => {
  const chart = [
    { id: "ho-cash", type: "Assets", status: "Active", branch: "Hoora" },
  ];
  const config = {
    cardClearing: "legacy-card-reference",
    branchMappings: {
      Hoora: {
        cashOnHand: "ho-cash",
        cardClearing: "legacy-branch-card-reference",
        benefitClearing: "legacy-benefit-reference",
        onlineClearing: "legacy-online-reference",
      },
    },
  };
  const result = validateAccountMappings(config, chart, []);
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.mappings, config);

  assert.equal(validateAccountMappings({ cardClearing: { account: "legacy" } }, chart, []).ok, false);
});

test("posting rejects invalid journals and updates natural-side balances exactly once on retry", async () => {
  const state: any = {
    journal: {
      id: "je-post-test", status: "Approved", reference_no: "USER-REF",
      lines: [{ accountId: "cash", debit: 10.5, credit: 0 }, { accountId: "sales", debit: 0, credit: 10.5 }],
      approval_history: [],
    },
    accounts: [
      { id: "cash", code: "1000", type: "Assets", status: "Active", balance: 0 },
      { id: "sales", code: "4000", type: "Revenue", status: "Active", balance: 0 },
    ],
    locks: 0,
  };
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/pg_advisory_xact_lock/i.test(sql)) { state.locks++; return { rows: [] }; }
      if (/SELECT \* FROM journal_entries/i.test(sql)) return { rows: [state.journal] };
      if (/SELECT \* FROM accounts/i.test(sql)) return { rows: state.accounts };
      if (/UPDATE accounts/i.test(sql)) {
        const account = state.accounts.find((row: any) => row.id === params[1]);
        account.balance += Number(params[0]); return { rows: [account] };
      }
      if (/UPDATE journal_entries SET status='Posted'/i.test(sql)) {
        state.journal.status = "Posted"; state.journal.approval_history = JSON.parse(params[0]); return { rows: [state.journal] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  state.journal.lines = [{ accountId: "cash", debit: 10, credit: 0 }, { accountId: "sales", debit: 0, credit: 9 }];
  await assert.rejects(() => postJournalEntry(client, state.journal.id, { id: "checker", name: "Checker" }), /must balance/);
  state.journal.lines = [{ accountId: "cash", debit: 10.5, credit: 0 }, { accountId: "sales", debit: 0, credit: 10.5 }];
  const posted = await postJournalEntry(client, state.journal.id, { id: "checker", name: "Checker" });
  assert.equal(posted.reference_no, "USER-REF");
  assert.equal(state.accounts[0].balance, 10.5);
  assert.equal(state.accounts[1].balance, 10.5);
  assert.equal(state.journal.approval_history.at(-1).action, "Posted");
  const retry = await postJournalEntry(client, state.journal.id, { id: "checker", name: "Checker" });
  assert.equal(retry.status, "Posted");
  assert.equal(state.accounts[0].balance, 10.5);
  assert.equal(state.locks, 3);
});

test("mapped invoice receipt posts one balanced cash-to-receivables journal without revenue", async () => {
  const state: any = {
    accounts: [
      { id: "receipt-cash", code: "1000", name: "Hoora Cash", type: "Assets", status: "Active", branch: "Hoora", balance: 100, is_group_account: false },
      { id: "receipt-ar", code: "12000", name: "Hoora Receivables", type: "Assets", status: "Active", branch: "Hoora", balance: 500, is_group_account: false },
    ],
    journal: null as any,
    event: null as any,
    journalInserts: 0,
  };
  const mapping = {
    paymentMethodAccounts: { "pm-cash": "receipt-cash" },
    accountsReceivable: "receipt-ar",
    branchMappings: { Hoora: {} },
  };
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/SELECT value FROM company_settings WHERE key=\$1/i.test(sql)) return { rows: [{ value: JSON.stringify(mapping) }] };
      if (/FROM branches\b/i.test(sql)) return { rows: [{ name: "Hoora" }] };
      if (/pg_advisory_xact_lock/i.test(sql)) return { rows: [] };
      if (/SELECT \* FROM finance_posting_events\s+WHERE source_type=\$1/i.test(sql)) {
        return { rows: state.event ? [state.event] : [] };
      }
      if (/SELECT \* FROM accounts FOR UPDATE/i.test(sql)) return { rows: state.accounts };
      if (/SELECT COALESCE\(MAX\(substring\(no/i.test(sql)) return { rows: [{ next: "1" }] };
      if (/INSERT INTO journal_entries/i.test(sql)) {
        state.journalInserts++;
        state.journal = {
          id: params[0],
          no: params[1],
          date: params[2],
          branch: params[3],
          voucher_type: params[4],
          reference_no: params[5],
          description: params[6],
          status: "Approved",
          created_by: params[7],
          lines: JSON.parse(String(params[8])),
          approval_history: [],
        };
        return { rows: [state.journal] };
      }
      if (/SELECT \* FROM journal_entries WHERE id=\$1 FOR UPDATE/i.test(sql)) {
        return { rows: state.journal?.id === params[0] ? [state.journal] : [] };
      }
      if (/UPDATE accounts SET balance=COALESCE\(balance,0\)\+\$1/i.test(sql)) {
        const account = state.accounts.find((row: any) => row.id === params[1]);
        account.balance += Number(params[0]);
        return { rows: [account] };
      }
      if (/UPDATE journal_entries SET status='Posted'/i.test(sql)) {
        state.journal.status = "Posted";
        state.journal.approval_history = JSON.parse(String(params[0]));
        return { rows: [state.journal] };
      }
      if (/INSERT INTO finance_posting_events/i.test(sql)) {
        state.event = {
          id: params[0],
          source_type: params[1],
          source_id: params[2],
          event_type: params[3],
          journal_id: params[4],
          status: "Posted",
          reason: null,
          source_payload: JSON.parse(String(params[5])),
        };
        return { rows: [state.event] };
      }
      throw new Error(`Unexpected SQL in isolated receipt posting test: ${sql}`);
    },
  };

  const sourcePayload = {
    sourceType: "back_office",
    branch: "Hoora",
    invoiceId: "BO-RECEIPT-TEST",
    amount: 35,
    paymentMethodId: "pm-cash",
  };
  const posting = await buildInvoiceReceiptLines(client, sourcePayload);
  assert.deepEqual(posting.lines, [
    { accountId: "receipt-cash", debit: 35, credit: 0 },
    { accountId: "receipt-ar", debit: 0, credit: 35 },
  ]);

  const request = {
    sourceType: "invoice_receipt",
    sourceId: "receipt-test",
    eventType: "received",
    sourcePayload,
    description: "Receipt for invoice BO-RECEIPT-TEST",
    date: "2026-11-05",
    branch: "Hoora",
    lines: posting.lines,
  };
  const saved = await createFinancePostingEvent(client, request, { id: "test-staff", name: "Finance Test" });
  assert.equal(saved.status, "Posted");
  assert.equal(saved.journal_id, state.journal.id);
  assert.equal(state.journal.status, "Posted");
  assert.match(state.journal.no, /^BRV2026-11-\d{3}$/);
  assert.deepEqual(state.journal.lines.map((line: any) => line.accountId), ["receipt-cash", "receipt-ar"]);
  assert.equal(state.journal.lines.reduce((sum: number, line: any) => sum + line.debit, 0), 35);
  assert.equal(state.journal.lines.reduce((sum: number, line: any) => sum + line.credit, 0), 35);
  assert.equal(state.accounts[0].balance, 135);
  assert.equal(state.accounts[1].balance, 465);
  assert.equal(state.accounts.every((account: any) => account.type === "Assets"), true);

  const duplicate = await createFinancePostingEvent(client, request, { id: "test-staff", name: "Finance Test" });
  assert.equal(duplicate.status, "Posted");
  assert.equal(state.journalInserts, 1);
  assert.equal(state.accounts[0].balance, 135);
  assert.equal(state.accounts[1].balance, 465);
});

test("branch account mappings override only the selected branch and reject cross-branch references", () => {
  const chart = [
    { id: "ho-cash", type: "Assets", status: "Active", branch: "Head Office" },
    { id: "ck-cash", type: "Assets", status: "Active", branch: "Central Kitchen" },
    { id: "ck-fuel", type: "Expenses", status: "Active", branch: "Central Kitchen" },
    { id: "ck-payroll-payable", type: "Liabilities", status: "Active", branch: "Central Kitchen" },
    { id: "shared-vat", type: "Assets", status: "Active", branch: "All Branches" },
  ];
  const config = {
    pettyCash: "ho-cash",
    vatInputControl: "shared-vat",
    expenseCategoryAccounts: { Repairs: "base-repairs" },
    branchMappings: {
      "Central Kitchen": {
        pettyCash: "ck-cash",
        payrollExpense: "ck-fuel",
        payrollPayable: "ck-payroll-payable",
        expenseCategoryAccounts: { Fuel: "ck-fuel" },
      },
    },
  };
  const original = JSON.stringify(config);
  const resolved = resolveFinanceMappings(JSON.stringify(config), "Central Kitchen");
  assert.equal(resolved.pettyCash, "ck-cash");
  assert.equal(resolved.payrollPayable, "ck-payroll-payable");
  assert.equal(resolved.vatInputControl, "shared-vat");
  assert.deepEqual(resolved.expenseCategoryAccounts, { Repairs: "base-repairs", Fuel: "ck-fuel" });
  assert.equal(resolveFinanceMappings(config, "Hoora").pettyCash, "ho-cash");
  assert.equal(JSON.stringify(config), original);
  assert.equal(validateAccountMappings({ branchMappings: config.branchMappings }, chart, []).ok, true);
  assert.equal(validateAccountMappings({ branchMappings: { "Central Kitchen": { pettyCash: "ho-cash" } } }, chart, []).ok, false);
  assert.equal(validateAccountMappings({ branchMappings: { "Central Kitchen": { payrollPayable: "ho-cash" } } }, chart, []).ok, false);
  assert.equal(validateAccountMappings({ branchMappings: { "Central Kitchen": { vatInputControl: "shared-vat" } } }, chart, []).ok, true);
  assert.equal(validateAccountMappings({ branchMappings: { "Central Kitchen": { expenseCategoryAccounts: { Fuel: "ck-cash" } } } }, chart, []).ok, false);
  assert.equal(validateAccountMappings({ branchMappings: { "Central Kitchen": { branchMappings: {} } } }, chart, []).ok, false);
  assert.equal(validateAccountMappings({ branchMappings: { "All Branches": {} } }, chart, []).ok, false);
});

test("posting review retries rebuild lines from current mappings and post once", async () => {
  const event: any = {
    id: "event-expense",
    source_type: "expense",
    source_id: "expense-1",
    event_type: "approved",
    status: "NeedsReview",
    reason: "No expense mapping",
    source_payload: {
      id: "expense-1",
      no: "EXP-1",
      category: "Utilities",
      amount: "25.500",
      date: "2026-09-30",
      branch: "Hoora",
      description: "Water bill",
    },
  };
  const accounts = [
    { id: "utilities", code: "6100", name: "Utilities", type: "Expenses", status: "Active", balance: 0 },
    { id: "payables", code: "2100", name: "Accounts Payable", type: "Liabilities", status: "Active", balance: 0 },
  ];
  const state: any = { event, accounts, journal: null };
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/pg_advisory_xact_lock/i.test(sql)) return { rows: [] };
      if (/FROM branches\b/i.test(sql)) return { rows: [{ name: String(params[0] ?? "Hoora") }] };
      if (/FROM finance_posting_events\s+WHERE id=/i.test(sql)) return { rows: [state.event] };
      if (/FROM finance_posting_events\s+WHERE source_type=/i.test(sql)) return { rows: [state.event] };
      if (/FROM company_settings/i.test(sql)) {
        return { rows: [{ value: JSON.stringify({
          expenseCategoryAccounts: { Utilities: "utilities" },
          accountsPayable: "payables",
        }) }] };
      }
      if (/SELECT \* FROM accounts FOR UPDATE/i.test(sql)) return { rows: state.accounts };
      if (/SELECT COALESCE\(MAX\(substring\(no/i.test(sql)) return { rows: [{ next: "1" }] };
      if (/INSERT INTO journal_entries/i.test(sql)) {
        state.journal = {
          id: params[0], no: params[1], date: params[2], branch: params[3],
          voucher_type: params[4], reference_no: params[5], description: params[6],
          status: "Approved", created_by: params[7], lines: JSON.parse(params[8]),
          approval_history: [],
        };
        return { rows: [] };
      }
      if (/SELECT \* FROM journal_entries WHERE id=/i.test(sql)) return { rows: [state.journal] };
      if (/UPDATE accounts SET balance/i.test(sql)) {
        const account = state.accounts.find((row: any) => row.id === params[1]);
        account.balance += Number(params[0]);
        return { rows: [account] };
      }
      if (/UPDATE journal_entries SET status='Posted'/i.test(sql)) {
        state.journal.status = "Posted";
        state.journal.approval_history = JSON.parse(params[0]);
        return { rows: [state.journal] };
      }
      if (/INSERT INTO finance_posting_events/i.test(sql)) {
        state.event = {
          ...state.event,
          id: params[0],
          journal_id: params[4],
          status: "Posted",
          reason: null,
          source_payload: JSON.parse(params[5]),
        };
        return { rows: [state.event] };
      }
      if (/SELECT \* FROM expenses WHERE id=\$1 FOR UPDATE/i.test(sql)) {
        return { rows: [{ payment_status: "Unpaid" }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  assert.equal(isFinancePostingEventRetryable(event), true);
  assert.equal(isFinancePostingEventRetryable({
    source_type: "pos_order", event_type: "served",
    source_payload: {
      amount: 10, subtotal: 10, vat: 0, serviceCharge: 0,
      items: [{ itemId: "m1", name: "Meal", quantity: 1, unitPrice: 10, lineTotal: 10 }],
      payments: [{ paymentMethodId: "cash-id", amount: 10 }],
    },
  }), true);
  assert.equal(isFinancePostingEventRetryable({
    source_type: "pos_order", event_type: "served",
    source_payload: { amount: 10 },
  }), false);
  assert.equal(isFinancePostingEventRetryable({
    source_type: "pos_order_cost", event_type: "consumed",
    source_payload: { manualReviewOnly: true, valuationVerified: false, totalCost: 0 },
  }), false, "An unverified ingredient cost must not offer a retry");
  assert.equal(isFinancePostingEventRetryable({
    source_type: "pos_order_cost", event_type: "consumed",
    source_payload: { valuationVerified: true, totalCost: 3.25 },
  }), true, "A captured, verified ingredient cost may be retried");
  const result = await retryFinancePostingEvent(client, event.id);
  assert.equal(result.status, "Posted");
  assert.match(state.journal.no, /^JV2026-09-\d{3}$/);
  assert.equal(state.accounts[0].balance, 25.5);
  assert.equal(state.accounts[1].balance, 25.5);
  await assert.rejects(() => retryFinancePostingEvent(client, event.id), /Only NeedsReview/);
  assert.equal(state.accounts[0].balance, 25.5);
});

test("branch mismatch names every blocked account and never creates a journal", async () => {
  const accounts = [
    { id: "grni", code: "13050", name: "GRNI", type: "Liabilities", branch: "All Branches", status: "Active" },
    { id: "vat", code: "12250", name: "Input VAT", type: "Assets", branch: "Head Office", status: "Active" },
    { id: "ap", code: "13040", name: "Account Payable", type: "Liabilities", branch: "Head Office", status: "Active" },
  ];
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] };
      if (/FROM branches\b/.test(sql)) return { rows: [{ name: String(params[0] ?? "Isa Town") }] };
      if (/SELECT \* FROM finance_posting_events/.test(sql)) return { rows: [] };
      if (/SELECT \* FROM accounts/.test(sql)) return { rows: accounts };
      if (/SELECT COALESCE\(MAX\(substring\(no/i.test(sql)) return { rows: [{ next: "1" }] };
      if (/INSERT INTO finance_posting_events/.test(sql)) {
        return { rows: [{ status: "NeedsReview", reason: params[4] }] };
      }
      throw new Error(`Unexpected SQL; no journal or balance mutation is allowed: ${sql}`);
    },
  };
  const result = await createFinancePostingEvent(client, {
    sourceType: "purchase_entry", sourceId: "test-invoice", eventType: "received",
    description: "Matched invoice", branch: "Isa Town",
    lines: [
      { accountId: "grni", debit: 55, credit: 0 },
      { accountId: "vat", debit: 5.5, credit: 0 },
      { accountId: "ap", debit: 0, credit: 60.5 },
    ],
  });
  assert.equal(result.status, "NeedsReview");
  assert.match(result.reason, /Cannot post for Isa Town/);
  assert.match(result.reason, /12250 — Input VAT \(assigned to Head Office\)/);
  assert.match(result.reason, /13040 — Account Payable \(assigned to Head Office\)/);
  assert.match(result.reason, /No journal was posted/);
  assert.doesNotMatch(result.reason, /13050/);
});

test("posting review endpoint shows exact source details and only offers safe retries", async () => {
  const previousFixtureMode = fixtureMode;
  const previousEvents = postingEventRows;
  const previousReceipts = accountGoodsReceiptRows;
  fixtureMode = true;
  postingEventRows = [{
    id: "grn-event-sentinel",
    source_type: "goods_receiving",
    source_id: "14",
    event_type: "posted",
    journal_id: null,
    status: "NeedsReview",
    reason: "An account mapping is not available to this branch",
    source_payload: {
      accountingFlow: "grni_v1",
      accountId: "private-account-id",
      receivedValue: 250,
      receiptLines: [{ itemName: "Rice", receivedQty: 10, unit: "kg", unitCost: 25 }],
    },
  }, {
    id: "grn-event-unvalued",
    source_type: "goods_receiving",
    source_id: "15",
    event_type: "posted",
    journal_id: null,
    status: "NeedsReview",
    reason: "A positive valued receipt is required for GRNI posting",
    source_payload: {
      accountingFlow: "grni_v1",
      receivedValue: 0,
      valuationError: "A positive valued receipt is required for GRNI posting",
    },
  }, {
    id: "grn-event-wrong-account",
    source_type: "goods_receiving",
    source_id: "16",
    event_type: "posted",
    journal_id: null,
    status: "NeedsReview",
    reason: "The receipt debit account must be an asset, inventory/cost or expense account",
    source_payload: {
      accountingFlow: "grni_v1",
      accountId: "wrong-type-account",
      receivedValue: 6230,
      receiptLines: [{ itemName: "Spices", receivedQty: 70, unit: "kg", unitCost: 89 }],
    },
  }, {
    id: "grn-event-legacy",
    source_type: "goods_receiving",
    source_id: "11",
    event_type: "posted",
    journal_id: null,
    status: "NeedsReview",
    reason: "Goods receiving lines do not provide a reliable valued purchase linkage",
    source_payload: { description: "Goods receiving GRN-2026-001" },
  }, {
    id: "pos-cost-event",
    source_type: "pos_order_cost",
    source_id: "ORD-00035",
    event_type: "consumed",
    journal_id: null,
    status: "NeedsReview",
    reason: "Exactly one recipe is required for Chicken Tikka; Exactly one recipe is required for Grilled Hammour",
    source_payload: {
      branch: "Hoora",
      date: "2026-10-23",
      manualReviewOnly: true,
      totalCost: 0,
      valuationVerified: false,
    },
  }];
  accountGoodsReceiptRows = [{
    source_id: "14",
    no: "GRN-2026-014",
    vendor: "Fixture Supplier",
    branch: "Hoora",
    date: "2026-10-28",
    status: "Posted",
    grni_flow: true,
    account_id: "private-account-id",
    lines: [{ itemName: "Rice", receivedQty: 10, unit: "kg", unitCost: 25 }],
    account_code: "12000-HOORA",
    account_name: "Inventory — Hoora",
    account_type: "Assets",
    account_status: "Active",
    account_branch: "Hoora",
    account_is_group: false,
    account_has_children: false,
  }, {
    source_id: "15",
    no: "GRN-2026-005",
    vendor: "Fixture Supplier",
    branch: "Hoora",
    date: "2026-11-01",
    status: "Posted",
    grni_flow: true,
    account_id: "inventory-account",
    lines: [{ itemName: "Spice Blend", receivedQty: 0, unit: "kg", unitCost: 500 }],
    account_code: "12000-HOORA",
    account_name: "Inventory — Hoora",
    account_type: "Assets",
    account_status: "Active",
    account_branch: "Hoora",
    account_is_group: false,
    account_has_children: false,
  }, {
    source_id: "16",
    no: "GRN-2026-006",
    vendor: "Fixture Supplier",
    branch: "Hoora",
    date: "2026-11-01",
    status: "Posted",
    grni_flow: true,
    account_id: "wrong-type-account",
    lines: [{ itemName: "Spices", receivedQty: 70, unit: "kg", unitCost: 89 }],
    account_code: "AF-006-009",
    account_name: "Test",
    account_type: "Other Income",
    account_status: "Active",
    account_branch: "Hoora",
    account_is_group: true,
    account_has_children: false,
  }, {
    source_id: "11",
    no: "GRN-2026-001",
    vendor: "Legacy Supplier",
    branch: null,
    date: "2026-10-03",
    status: "Posted",
    grni_flow: false,
    account_id: null,
    lines: [{ itemName: "Chicken 1000gm", receivedQty: 1000, unit: "Car", unitCost: 9 }],
  }];
  try {
    const { response, body } = await getJson("/finance/posting-events");
    assert.equal(response.status, 200);
    assert.equal(body.events.length, 5);
    assert.equal(body.events[0].retryable, true, `A valid valued receipt with an active postable account should be retryable: ${JSON.stringify(body.events[0].reviewDetails)}`);
    assert.equal(body.events[1].retryable, false, "An unvalued GRN must not offer an impossible retry");
    assert.equal(body.events[0].sourceNo, "GRN-2026-014");
    assert.equal(body.events[0].reviewDetails.counterparty, "Fixture Supplier");
    assert.equal(body.events[0].reviewDetails.branch, "Hoora");
    assert.equal(body.events[0].reviewDetails.amount, 250);
    assert.equal(body.events[0].reviewDetails.items[0].value, 250);
    assert.equal(body.events[0].reviewDetails.account.code, "12000-HOORA");
    assert.match(body.events[1].retryReason, /positive valued receipt/i);
    assert.equal(body.events[2].retryable, false, "A GRN with an invalid account must not offer retry");
    assert.equal(body.events[2].reviewDetails.amount, 6230);
    assert.equal(body.events[2].reviewDetails.account.name, "Test");
    assert.match(body.events[2].retryReason, /group account|Other Income/i);
    assert.equal(body.events[3].sourceNo, "GRN-2026-001");
    assert.equal(body.events[3].reviewDetails.amount, 9000);
    assert.equal(body.events[3].reviewDetails.amountState, "reference_only");
    assert.equal(body.events[3].retryable, false);
    assert.match(body.events[3].retryReason, /Legacy GRN/i);
    assert.equal(body.events[4].sourceNo, "ORD-00035");
    assert.equal(body.events[4].reviewDetails.amount, null);
    assert.deepEqual(body.events[4].reviewDetails.items.map((item: any) => item.name), ["Chicken Tikka", "Grilled Hammour"]);
    assert.equal(body.events[4].retryable, false);
    assert.equal(Object.hasOwn(body.events[0], "source_payload"), false);
    assert.equal(body.events.every((event: any) => !Object.hasOwn(event, "source_payload")), true);
    assert.equal(queryLog.some(({ sql }) => /FROM finance_posting_events/i.test(sql) && /source_payload/i.test(sql)), true);
  } finally {
    fixtureMode = previousFixtureMode;
    postingEventRows = previousEvents;
    accountGoodsReceiptRows = previousReceipts;
  }
});

test("finance-only GRN account correction is audited and leaves the posted receipt untouched", async () => {
  const originalLines = [{ item: "Spices", receivedQty: 70, unit: "kg", unitCost: 89 }];
  const receipt: any = {
    source_id: "16",
    no: "GRN-2026-006",
    vendor: "ABC Spice Supplier",
    branch: "Hoora",
    date: "2026-11-01",
    status: "Posted",
    grni_flow: true,
    account_id: "wrong-type-account",
    lines: originalLines,
  };
  const event: any = {
    id: "grn-review-correction",
    source_type: "goods_receiving",
    source_id: "16",
    event_type: "posted",
    journal_id: null,
    status: "NeedsReview",
    reason: "The receipt debit account must be an asset, inventory/cost or expense account",
    source_payload: {
      accountingFlow: "grni_v1",
      branch: "Hoora",
      accountId: "wrong-type-account",
      receivedValue: 6230,
      receiptLines: originalLines,
    },
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
  };
  const accounts = [
    { id: "wrong-type-account", code: "AF-006-009", name: "Test", type: "Other Income", status: "Active", branch: "Hoora", is_group_account: true, parent_id: null },
    { id: "inventory-hoora", code: "12000-HOORA", name: "Inventory — Hoora", type: "Assets", status: "Active", branch: "Hoora", is_group_account: false, parent_id: null },
    { id: "grni-clearing", code: "21000-GRNI", name: "Goods Received Not Invoiced", type: "Liabilities", status: "Active", branch: "All Branches", is_group_account: false, parent_id: null },
  ];
  const joinedReceipt = {
    ...receipt,
    account_code: "AF-006-009",
    account_name: "Test",
    account_type: "Other Income",
    account_status: "Active",
    account_branch: "Hoora",
    account_is_group: true,
    account_has_children: false,
  };
  const auditRows: unknown[][] = [];
  queryLog.length = 0;
  const result = (rows: unknown[]) => ({ rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] });
  setFinanceTestQueryHandler(async (sql, params = []) => {
    queryLog.push({ sql, params });
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql.trim())) return result([]);
    if (/pg_advisory_xact_lock/i.test(sql)) return result([]);
    if (/SELECT \* FROM finance_posting_events WHERE id=\$1/i.test(sql)) return result([event]);
    if (/FROM goods_receiving WHERE id::text=\$1/i.test(sql)) return result([receipt]);
    if (/SELECT \* FROM accounts FOR SHARE/i.test(sql)) return result(accounts);
    if (/SELECT value FROM company_settings/i.test(sql)) return result([{ value: { grniClearing: "grni-clearing" } }]);
    if (/SELECT \* FROM accounts/i.test(sql)) return result(accounts);
    if (/SELECT id FROM journal_entries/i.test(sql)) return result([]);
    if (/UPDATE finance_posting_events/i.test(sql)) {
      event.source_payload = JSON.parse(String(params[1]));
      event.reason = params[2];
      event.updated_at = "2026-11-01T01:00:00.000Z";
      return result([{ id: event.id, status: event.status, reason: event.reason, updated_at: event.updated_at }]);
    }
    if (/INSERT INTO admin_activity_logs/i.test(sql)) {
      auditRows.push(params);
      return result([{ id: params[0] }]);
    }
    if (/SELECT id,source_type,source_id,event_type,journal_id,status,reason,source_payload,created_at,updated_at\s+FROM finance_posting_events/i.test(sql)) {
      return result([event]);
    }
    if (/FROM goods_receiving gr/i.test(sql)) return result([joinedReceipt]);
    if (/FROM accounts a WHERE a\.id::text=ANY/i.test(sql)) {
      return result(accounts.filter(account => account.id === "inventory-hoora").map(account => ({ ...account, has_children: false })));
    }
    return result([]);
  });

  try {
    const { response, body } = await postJson("/finance/posting-events/grn-review-correction/correct-grn-account", {
      accountId: "inventory-hoora",
      reason: "Use Hoora inventory asset account for this receipt",
    });
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.status, "NeedsReview", "the correction must not post the journal automatically");
    assert.equal(event.source_payload.accountId, "inventory-hoora");
    assert.equal(event.source_payload.financeSourceAccountId, "wrong-type-account");
    assert.equal(event.source_payload.financeAccountCorrectionHistory.length, 1);
    assert.equal(event.source_payload.financeAccountCorrectionHistory[0].reason, "Use Hoora inventory asset account for this receipt");
    assert.equal(receipt.account_id, "wrong-type-account", "the posted GRN source account must remain unchanged");
    assert.equal(auditRows.length, 1, "the finance correction must be written to the admin audit log");
    assert.match(String(auditRows[0][5]), /GRN-2026-006.*Reason:/);
    assert.equal(queryLog.some(({ sql }) => /UPDATE\s+(goods_receiving|inventory_movements|inventory_transactions)/i.test(sql)), false);

    const review = await getJson("/finance/posting-events");
    assert.equal(review.response.status, 200);
    assert.equal(review.body.events[0].retryable, true, "a valid corrected account should allow a separate retry");
    assert.equal(review.body.events[0].reviewDetails.account.name, "Inventory — Hoora");
    assert.equal(review.body.events[0].reviewDetails.originalAccount.name, "Test");
    assert.equal(review.body.events[0].reviewDetails.accountProblem, null);
    assert.equal(Object.hasOwn(review.body.events[0], "source_payload"), false);
  } finally {
    setFinanceTestQueryHandler(fakeQuery);
  }
});

test("GRN retry reports the selected account blocker instead of the stale generic reason", async () => {
  const event: any = {
    id: "grn-review-account",
    source_type: "goods_receiving",
    source_id: "16",
    event_type: "posted",
    status: "NeedsReview",
    reason: "An account mapping is not available to this branch",
    source_payload: {
      sourceNo: "GRN-2026-006",
      accountingFlow: "grni_v1",
      accountId: "wrong-account",
      branch: "Hoora",
      receivedValue: 6230,
    },
  };
  const accounts = [
    { id: "wrong-account", code: "AF-006-009", name: "Test", type: "Other Income", status: "Active", branch: "Hoora", is_group_account: true },
    { id: "grni", code: "2100", name: "GRNI Clearing", type: "Liabilities", status: "Active", branch: "All Branches", is_group_account: false },
  ];
  const client = {
    async query(sql: string) {
      if (/pg_advisory_xact_lock/i.test(sql)) return { rows: [] };
      if (/FROM finance_posting_events\s+WHERE id=/i.test(sql)) return { rows: [event] };
      if (/FROM company_settings/i.test(sql)) {
        return { rows: [{ value: JSON.stringify({ grniClearing: "grni" }) }] };
      }
      if (/SELECT \* FROM accounts/i.test(sql)) return { rows: accounts };
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  await assert.rejects(
    () => retryFinancePostingEvent(client, event.id),
    /GRN-2026-006.*posting-level account/i,
  );
});

test("account GRN lookup includes receipts whose posted journal affected the account", async () => {
  const previousFixtureMode = fixtureMode;
  const previousRows = accountGoodsReceiptRows;
  fixtureMode = true;
  accountGoodsReceiptRows = [{
    id: "14",
    no: "GRN-2026-004",
    date: "2026-10-21",
    poRef: "100",
    vendor: "ABC Spice Supplier",
    branch: "Central Kitchen",
    accountId: "inventory-account",
    status: "Posted",
    lines: [{ item: "Spices", receivedQty: 5, unit: "kg", unitCost: 10 }],
    remarks: "",
  }];
  try {
    const { response, body } = await getJson("/accounts/grni-account/goods-receipts");
    assert.equal(response.status, 200);
    assert.equal(body.length, 1);
    assert.equal(body[0].no, "GRN-2026-004");
    assert.equal(body[0].accountId, "inventory-account");
    const query = queryLog.at(-1)?.sql ?? "";
    assert.match(query, /finance_posting_events/i);
    assert.match(query, /journal_entries/i);
    assert.match(query, /posting_line\.line->>'accountId'\s*=\s*\$1/i);
    assert.match(query, /f\.status\s*=\s*'Posted'/i);
  } finally {
    fixtureMode = previousFixtureMode;
    accountGoodsReceiptRows = previousRows;
  }
});

test("reversal lines swap sides while preserving line metadata", () => {
  const reversed = reverseJournalLines([
    { accountId: "cash", debit: 12.5, credit: 0, description: "Cash" },
    { accountId: "sales", debit: 0, credit: 12.5, description: "Sale" },
  ]);
  assert.deepEqual(reversed.map((line) => [line.accountId, line.debit, line.credit]), [
    ["cash", 0, 12.5],
    ["sales", 12.5, 0],
  ]);
  assert.equal(reversed[0].description, "Cash");
});