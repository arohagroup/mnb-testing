import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLocationPerformance, buildOverviewTrend, summarizePnl, validOverviewRange, type PnlRow } from "../src/lib/executive-overview-metrics";
import { alignTrend, change, previousYearRange, validRange } from "../../restaurant-management/src/lib/dashboard-metrics";
import { periodRange, priorEquivalentRange, rangeDays } from "../../restaurant-management/src/lib/dashboard-date-ranges";

const rows: PnlRow[] = [
  { date: "2026-10-24", branch: "Hoora", type: "Revenue", movement: -24 },
  { date: "2026-10-24", branch: "Hoora", type: "Revenue", movement: -1.2 },
  { date: "2026-10-24", branch: "Hoora", type: "Cost of Goods Sold", movement: 4.779 },
  { date: "2026-10-24", branch: "Hoora", type: "Expenses", movement: 5 },
  { date: "2026-10-24", branch: "Hoora", type: "Other Income", movement: -2 },
  { date: "2026-10-24", branch: "Hoora", type: "Other Expenses", movement: 1 },
];
test("posted P&L definitions keep tax/cash out of revenue and include other income/expenses in net profit", () => {
  assert.deepEqual(summarizePnl([...rows,
    { date: "2026-10-24", branch: "Hoora", type: "Liabilities", movement: -2.4 },
    { date: "2026-10-24", branch: "Hoora", type: "Assets", movement: 27.6 },
  ]), { revenue: 25.2, cogs: 4.779, grossProfit: 20.421, operatingExpenses: 5, otherIncome: 2, otherExpenses: 1, netProfit: 16.421 });
});
test("empty ranges are honest zero posted activity; negative revenue is not clamped", () => {
  assert.equal(summarizePnl([]).netProfit, 0);
  assert.equal(summarizePnl([{ ...rows[0], movement: 10 }]).revenue, -10);
});
test("daily trend zero-fills gaps and totals reconcile", () => {
  const trend = buildOverviewTrend(rows, "2026-10-20", "2026-10-26", "day");
  assert.equal(trend.length, 7);
  assert.equal(trend[4].revenue, 25.2);
  assert.equal(trend[0].revenue, 0);
  assert.equal(trend.reduce((n, r) => n + r.netProfit, 0), summarizePnl(rows).netProfit);
});
test("weekly, monthly and yearly aggregation preserve boundaries and year identity", () => {
  assert.equal(buildOverviewTrend(rows, "2026-10-20", "2026-10-26", "week")[0].key, "2026-10-19");
  assert.equal(buildOverviewTrend(rows, "2025-12-01", "2026-02-28", "month").length, 3);
  assert.deepEqual(buildOverviewTrend(rows, "2025-01-01", "2026-12-31", "year").map(r => r.key), ["2025", "2026"]);
  assert.equal(buildOverviewTrend([], "2024-02-28", "2024-03-01", "day").length, 3);
});
test("location results retain empty configured branches and prior-only activity", () => {
  const prior = [{ ...rows[0], branch: "Juffair", movement: -10 }];
  const result = buildLocationPerformance(["Hoora", "Juffair", "Zallaq"], rows, prior,
    [{ location: "Hoora", orders: 1, previous_orders: 0, today_orders: 0, yesterday_orders: 1 }]);
  assert.equal(result.length, 3);
  assert.equal(result.find(r => r.name === "Hoora")?.orders, 1);
  assert.equal(result.find(r => r.name === "Juffair")?.previousRevenue, 10);
  assert.equal(result.find(r => r.name === "Zallaq")?.profit, 0);
});
test("invalid, reversed and excessively long date ranges are rejected", () => {
  assert.equal(validOverviewRange("2026-02-30", "2026-03-01"), false);
  assert.equal(validOverviewRange("2026-10-26", "2026-10-20"), false);
  assert.equal(validOverviewRange("2000-01-01", "2026-10-26"), false);
  assert.equal(validOverviewRange("2026-10-20", "2026-10-26"), true);
  assert.equal(validRange({ from: "2026-02-30", to: "2026-03-01" }), false);
});
test("comparison calculations handle zero/negative baselines and leap years", () => {
  assert.equal(change(20, 10).pct, 100);
  assert.equal(change(-5, -10).pct, 50);
  assert.equal(change(10, 0).pct, null);
  assert.equal(change(0, 0).pct, 0);
  assert.deepEqual(previousYearRange({ from: "2024-02-29", to: "2024-03-01" }), { from: "2023-02-28", to: "2023-03-01" });
});
test("presets use equivalent elapsed periods and correct day counts", () => {
  const range = periodRange("mtd", "2026-10-26");
  assert.deepEqual(priorEquivalentRange("mtd", range), { from: "2026-09-01", to: "2026-09-26" });
  assert.equal(rangeDays(range), 26);
  assert.deepEqual(periodRange("7d", "2026-10-26"), { from: "2026-10-20", to: "2026-10-26" });
});
test("unequal comparison trends do not stretch or invent missing periods", () => {
  const current = buildOverviewTrend(rows, "2026-10-24", "2026-10-26", "day");
  const previous = buildOverviewTrend([], "2026-10-01", "2026-10-01", "day");
  const aligned = alignTrend(current, previous, ["revenue"]);
  assert.equal(aligned.length, 3);
  // Missing prior buckets remain absent instead of creating zero comparison observations.
  assert.equal(aligned[2].prev_revenue, undefined);
});
