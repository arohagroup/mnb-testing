// Exercises the existing GET handlers against committed development data.
// This is a test principal, not an authentication bypass in the running app.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { connect, output, save } from "./database.mjs";
import { loadEngine } from "./build-engine.mjs";
import { money } from "./context.mjs";
const { client } = await connect();
const engine = await loadEngine();
const staff = { id: "DEMO-REPORT-TEST", name: "DEMO report verification", username: "demo-verification",
  email: "demo@example.invalid", role: "Super Admin", department: "Finance", branch: "All Branches", outlets: [],
  permissions: Object.fromEntries(["pos", "menu", "inventory", "finance", "hr", "crm", "delivery", "reports", "analytics", "procurement", "admin", "settings"].map(k => [k, true])),
  moduleAccess: null };
const checks = {};
async function get(router, path, query = {}) {
  const layer = router.stack.find(l => l.route?.path === path && l.route.methods.get);
  assert(layer, `Report route missing: ${path}`);
  let status = 200, value, delivered = false;
  const response = { status(n) { status = n; return this; }, json(body) { value = body; delivered = true; return this; },
    setHeader() {}, set() {}, send(body) { value = body; delivered = true; return this; } };
  const request = { query, params: {}, staff, body: {}, headers: {},
    log: { error() {}, warn() {}, info() {} } };
  await layer.route.stack[0].handle(request, response);
  assert(delivered && status === 200, `${path} failed: ${JSON.stringify(value)}`);
  checks[path] = "PASS";
  return value;
}
try {
  const result = JSON.parse(await readFile(`${output}/final-validation.json`, "utf8"));
  assert.equal(result.mode, "committed");
  const dataset = await get(engine.configRouter, "/config/demo-dataset");
  assert.equal(dataset.isDemo, true);
  assert.equal(dataset.label, "DEMO DATA — NOT REAL BUSINESS PERFORMANCE");
  assert.deepEqual(Object.keys(dataset).sort(), ["from", "isDemo", "label", "to"]);
  assert.equal((await client.query("SELECT COUNT(*)::int AS count FROM journal_entries")).rows[0].count, result.counts.journal_entries);
  result.postingEventCounts = (await client.query(
    "SELECT source_type,event_type,COUNT(*)::int AS count FROM finance_posting_events GROUP BY 1,2 ORDER BY 1,2")).rows;
  result.sourceEventCounts = {};
  for (const row of result.postingEventCounts) result.sourceEventCounts[row.source_type] = (result.sourceEventCounts[row.source_type] ?? 0) + row.count;
  const trial = await get(engine.financeRouter, "/trial-balance", { month: "2026-09" });
  assert.equal(money(trial.reduce((n, a) => n + Number(a.period_debit), 0)), result.trialBalance.debits);
  assert.equal(Math.abs(money(trial.reduce((n, a) => n + Number(a.closing_debit) - Number(a.closing_credit), 0))), 0);
  const gl = await get(engine.financeRouter, "/general-ledger");
  assert.equal(money(gl.lines.reduce((n, l) => n + Number(l.debit), 0)), result.trialBalance.debits);
  assert.equal(money(gl.lines.reduce((n, l) => n + Number(l.credit), 0)), result.trialBalance.credits);
  const pnl = await get(engine.financeRouter, "/pnl", { from: "2026-09-01", to: "2026-09-30" });
  const periodTotal = type => money(pnl.filter(a => a.type === type).reduce((n, a) => n + Number(a.period_amount), 0));
  assert.equal(periodTotal("Revenue"), result.referenceMonth.revenue);
  assert.equal(periodTotal("Cost of Goods Sold"), result.referenceMonth.cogs);
  assert.equal(periodTotal("Expenses"), result.referenceMonth.operatingExpenses);
  const bs = await get(engine.financeRouter, "/balance-sheet", { asOf: "2026-10-27" });
  const bsTotal = type => money(bs.filter(a => a.type === type).reduce((n, a) => n + Number(a.statement_balance), 0));
  assert.equal(bsTotal("Assets"), money(bsTotal("Liabilities") + bsTotal("Equity")));
  const register = await get(engine.financeRouter, "/journal-register");
  assert.equal(register.length, result.counts.journal_entries);
  const ar = await get(engine.financeRouter, "/accounts-receivable");
  const arTotal = money(ar.sources.back_office.unpaid.reduce((n, i) => n + Number(i.amount_due), 0));
  assert.equal(arTotal, result.receivables.ledgerBalance);
  const ap = await get(engine.financeRouter, "/accounts-payable");
  assert(ap.reconciliation.reconciled);
  const banks = await get(engine.financeRouter, "/bank-accounts");
  const bankTx = await get(engine.financeRouter, "/bank-transactions");
  assert.equal(banks.length, result.counts.bank_accounts);
  assert.equal(bankTx.length, result.counts.bank_transactions);
  const inventory = await get(engine.operationsRouter, "/inventory-items", { location: "all", full: "1" });
  assert.equal(inventory.length, result.counts.inventory_items);
  const inventoryValue = money(inventory.reduce((n, i) => n + Number(i.current_stock) * Number(i.unit_cost), 0));
  assert.equal(inventoryValue, money(result.inventoryReconciliation.reduce((n, r) => n + r.ledgerValue, 0)));
  // Same ranges for report, summary, location totals and comparison order counts.
  const range = { location: "all", from: "2026-10-01", to: "2026-10-27",
    compareFrom: "2025-10-01", compareTo: "2025-10-27" };
  const expectedCurrent = result.periods.find(p => p.month === "2026-10");
  const expectedPrior = (await client.query(
    "SELECT count(*)::int AS count FROM orders WHERE status='Served' AND date BETWEEN $1 AND $2",
    [range.compareFrom, range.compareTo])).rows[0].count;
  for (const granularity of ["day", "week", "month", "year"]) {
    const overview = await get(engine.analyticsRouter, "/analytics/executive-overview", { ...range, granularity });
    assert.equal(overview.summary.revenue, expectedCurrent.revenue);
    assert.equal(overview.summary.netProfit, expectedCurrent.netProfit);
    assert.equal(overview.comparison.orders, expectedPrior);
    assert.equal(money(overview.locationPerformance.reduce((n, l) => n + l.revenue, 0)), overview.summary.revenue);
    assert.equal(money(overview.trend.reduce((n, t) => n + t.revenue, 0)), overview.summary.revenue);
    assert.equal(overview.financialPosition.inventoryValue, inventoryValue);
    assert.equal(overview.financialPosition.mappingWarnings.length, 0, overview.financialPosition.mappingWarnings.join("; "));
    checks[`Executive Overview: ${granularity} comparisons`] = "PASS";
  }
  await save("report-handler-validation.json", { checks, signedInBrowserUI: "Not verified; existing authenticated GET handlers exercised with a test principal.",
    inventoryValue, arTotal, generalLedgerLines: gl.lines.length, journalRegisterRows: register.length,
    comparativePriorOrders: expectedPrior });
  await save("final-validation.json", result);
  console.log(JSON.stringify({ checks, inventoryValue, arTotal, generalLedgerLines: gl.lines.length }, null, 2));
} finally {
  await client.end();
  await engine.pool.end();
}
