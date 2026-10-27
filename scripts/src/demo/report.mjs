import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { output } from "./database.mjs";
const read = name => readFile(`${output}/${name}`, "utf8").then(JSON.parse);
const data = await read("final-validation.json");
const handlers = await read("report-handler-validation.json");
const backup = await read("backup-verification.json");
assert.equal(data.mode, "committed");
assert.equal(backup.verified, true);
assert(Object.values(data.checks).every(v => v === "PASS"));
assert(Object.values(handlers.checks).every(v => v === "PASS"));
const escape = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const bhd = n => Number(n).toLocaleString("en-BH", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${escape(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(row =>
  `<tr>${row.map(cell => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const countLabels = {
  orders: "Itemized POS receipts", order_items: "POS receipt lines", order_payments: "POS tender allocations",
  purchase_orders: "Purchase orders", purchase_order_lines: "Purchase order lines",
  goods_receiving: "GRNs", goods_receiving_lines: "GRN lines", purchase_entries: "Supplier invoices",
  vendor_payments: "Allocated supplier payments", purchase_requests: "Store replenishment requests",
  stock_transfers: "Warehouse transfers", production_entries: "Production batches", delivery_orders: "Delivery orders",
  back_office_invoices: "Sales invoices", invoice_lines: "Sales invoice lines",
  invoice_dispatches: "Sales stock dispatches", invoice_dispatch_lines: "Dispatch lines",
  sales_returns: "Cooked POS credit returns", sales_return_refunds: "Separate customer payouts",
  expenses: "Operating expense documents", petty_cash_vouchers: "Petty cash vouchers",
  petty_cash_voucher_lines: "Petty cash voucher lines", payroll_entries: "Synthetic payroll entries",
  employees: "Synthetic employees / cashiers", hr_attendance: "Attendance rows",
  timesheets: "Timesheet rows", cash_closings: "Daily cashier closings", wastage: "Wastage documents",
  stock_adjustments: "Opening / physical-count adjustments", inventory_transactions: "Posted inventory movements",
  finance_posting_events: "Source-linked finance posting events", journal_entries: "Posted journals",
  approvals: "Explicit demo approval evidence", bank_transactions: "Bank ledger rows",
};
const report = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>RMS Development Demo Validation</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 24px;color:#172337}
h1,h2{line-height:1.2}h2{margin-top:32px}table{width:100%;border-collapse:collapse;margin:16px 0;font-size:13px}
th,td{padding:9px;border:1px solid #d9e0e8;text-align:left}th{background:#f0f4f8}
.notice{padding:18px;background:#fff1c9;border:1px solid #d7ab46;font-weight:700}.pass{color:#166534}
code{overflow-wrap:anywhere}li{margin:7px 0}@media print{body{max-width:none;margin:0}thead{display:table-header-group}tr{break-inside:avoid}}</style>
<h1>RMS Development Demo Reset &amp; Validation</h1>
<div class="notice">DEMO DATA — NOT REAL BUSINESS PERFORMANCE.<br>Isolated development database only. No production reset or publication.</div>
<p>Fixture period: <strong>${escape(data.dates.start)} through ${escape(data.dates.end)}</strong>.
Documented opening: ${escape(data.dates.opening)}. The user approved replacing the original journal review with this development demo reset.</p>
<h2>1. Safety and backup</h2>
<ul><li>Target verified as the local development database, not the external production database.</li>
<li>Full custom-format backup restored into a disposable verification database. All ${Object.keys(backup.tables).length} public tables matched the source by exact row count and content hash.</li>
<li>Backup verified before reset; private archive: <code>generated-artifacts/demo-reset/before-reset.dump</code>. It is not included in this shareable report because it contains preserved authentication material.</li>
<li>Schema preserved. Replacement committed atomically only after all accounting checks passed.</li>
<li>An initial rollback rehearsal hit PostgreSQL's shared-lock limit. All original table hashes were verified unchanged afterward. The maintenance-only lock adapter now reuses a real advisory lock while all public tables are write-locked; normal application posting/concurrency is unchanged.</li></ul>
<h2>2. What was reset and preserved</h2>
<p>Reset only the approved business-data allowlist: transactional purchasing, stock, production, POS/invoicing, customer/supplier allocations, finance postings/journals, bank movements, expenses, petty cash, synthetic HR and their dependent lines/approvals.</p>
<p>Preserved authentication users, password hashes, roles, permissions, activity history, tax and payment settings, restaurant/module settings, delivery platform configuration, category/unit/classification settings, existing account definitions and branch identities. Existing account/bank balances were rebuilt from the new documented journals. Finance mappings were extended for explicit demo branch accounts; the previously inactive eighth restaurant was activated. No production journals were edited or reversed.</p>
<p>Protected tables were checked against their pre-reset content hashes:</p>
<p><code>${data.preserved.map(escape).join(", ")}</code></p>
<details><summary>Exact reset allowlist and removed row counts</summary>${table(["Table", "Pre-reset rows removed"], data.reset.map(r => [r.table, r.removedRows]))}</details>
<h2>3. Generated master data and transactions</h2>
<p>Eight restaurants, one Central Kitchen warehouse and one Head Office; four demo suppliers, eight corporate customers, thirty synthetic employees including cashiers, three menu dishes, four raw materials, one semi-finished base, one packaged finished good and five recipes/BOMs. Existing payment methods remain in use.</p>
${table(["Document / row type", "Generated rows"], Object.entries(countLabels).filter(([key]) => data.counts[key] !== undefined).map(([key, label]) => [label, data.counts[key]]))}
<p>Customer receipt allocations: ${escape(data.sourceEventCounts?.invoice_receipt ?? "see source-event breakdown below")}. Each customer payment is a source-linked posting event; there is no separate customer-payment table.</p>
<details><summary>All source posting event counts</summary>${table(["Source / event", "Count"], (data.postingEventCounts ?? []).map(r => [r.source_type + " / " + r.event_type, r.count]))}</details>
<details><summary>All final table counts</summary>${table(["Table", "Rows"], Object.entries(data.counts).sort(([a], [b]) => a.localeCompare(b)))}</details>
<h2>4. Calculated monthly profile</h2>
<p>Reference month ${escape(data.referenceMonth.month)}. Targets are illustrative; figures below are calculated from actual posted journals, not hardcoded into reports.</p>
${table(["Metric", "Calculated BHD", "Illustrative target BHD"], [
  ["Revenue", bhd(data.referenceMonth.revenue), "85,000.000"],
  ["COGS", bhd(data.referenceMonth.cogs), "28,000.000"],
  ["Gross profit", bhd(data.referenceMonth.grossProfit), "57,000.000"],
  ["Operating expenses", bhd(data.referenceMonth.operatingExpenses), "42,000.000"],
  ["Net profit", bhd(data.referenceMonth.netProfit), "15,000.000"],
])}
${table(["Month", "Revenue BHD", "COGS BHD", "Operating expenses BHD", "Net profit BHD"], data.periods.map(p =>
  [p.month, bhd(p.revenue), bhd(p.cogs), bhd(p.operatingExpenses), bhd(p.netProfit)]))}
<p>October 2026 contains 27 days and must not be compared with a full month without using equal date ranges. The 2025 history starts on October 1; both calendar-year totals are partial, not full-year business results. The tested year-on-year comparison uses October 1–27 in both years.</p>
<h2>5. Accounting reconciliation</h2>
${table(["Control", "Result"], [
  ["Trial Balance total debits", `BHD ${bhd(data.trialBalance.debits)}`],
  ["Trial Balance total credits", `BHD ${bhd(data.trialBalance.credits)}`],
  ["Trial Balance difference", `BHD ${bhd(data.trialBalance.difference)}`],
  ["Accounts Receivable document / GL difference", `BHD ${bhd(data.receivables.documentBalance - data.receivables.ledgerBalance)}`],
  ["Accounts Payable document / GL difference", `BHD ${bhd(data.payables.difference)}`],
  ["Balance Sheet assets", `BHD ${bhd(data.balanceSheet.assets)}`],
  ["Balance Sheet liabilities", `BHD ${bhd(data.balanceSheet.liabilities)}`],
  ["Balance Sheet capital / equity excluding current result", `BHD ${bhd(data.balanceSheet.equity)}`],
  ["Unclosed profit included by existing Balance Sheet report", `BHD ${bhd(data.balanceSheet.unclosedProfit)}`],
  ["Balance Sheet difference", `BHD ${bhd(data.balanceSheet.difference)}`],
  ["Output VAT from source sales less returns", `BHD ${bhd(data.vat.outputTax)}`],
  ["Input VAT from purchases / expenses / petty cash", `BHD ${bhd(data.vat.inputTax)}`],
])}
${table(["Location", "Stock valuation BHD", "Inventory GL BHD", "Difference BHD"], data.inventoryReconciliation.map(r =>
  [r.branch, bhd(r.stockValue), bhd(r.ledgerValue), bhd(r.difference)]))}
<h2>6. Validation checks</h2>
${table(["Accounting / integrity check", "Status"], Object.entries(data.checks))}
${table(["Existing report handler / comparison check", "Status"], Object.entries(handlers.checks))}
<h2>7. Accounting and consolidation policies</h2>
<ul>${Object.entries(data.accounting).map(([key, value]) => `<li><strong>${escape(key)}:</strong> ${escape(value)}</li>`).join("")}
<li>All financial and inventory movements are linked to their source documents; event keys prevent duplicate posting. Journal and inventory engines were reused, with explicit original valuations.</li>
<li>Consolidation sums the ten locations. Matched interbranch receivable/payable balances are settled on both sides, so no unexplained intercompany residual requires an elimination journal.</li>
<li>Inventory uses documented fixed demo costs for all receipts. Quantity times unit cost reconciles with every location's inventory control account.</li>
<li>Legacy source-only report cutoffs remain unchanged in production. Explicit local demo history supports equal-range daily/weekly/monthly/year-on-year comparisons without changing KPI formulas.</li></ul>
<h2>8. Discrepancies and verification limits</h2>
<p class="pass"><strong>No unresolved accounting reconciliation differences were found in the checks listed above.</strong></p>
<ul><li>Existing project-wide TypeScript issues remain outside this dataset task: API handlers with missing return paths, and the unsupported <code>closeIcon</code> prop in <code>tables.tsx</code>. They were reported, not concealed.</li>
<li>The existing report GET handlers were tested against committed development data with a test principal. This is not a claim that a real signed-in browser session or every create/edit/delete workflow was exercised. Authentication was not bypassed in the application.</li>
<li>Synthetic payroll stays explicitly labelled and subject to the existing demo inclusion / approval safeguards. Fixed master salary is used; attendance does not silently change pay.</li>
<li>The initial live journal review is superseded, not resolved by real accounting corrections. Production source-document confirmations and branch attribution were not fabricated.</li>
<li>No automatic destructive post-merge or startup reset is installed. The maintenance tool remains manual and guarded.</li></ul>
</html>`;
await writeFile(`${output}/demo-validation-report.html`, report, { mode: 0o600 });
console.log(`${output}/demo-validation-report.html`);
