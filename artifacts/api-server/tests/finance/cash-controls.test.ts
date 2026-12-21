import assert from "node:assert/strict";
import { test } from "node:test";
import { cashFloor, protectCash, rejectTraining } from "../../src/lib/cash-controls";

test("cash availability includes only posted branch funds and preserves later commitments", () => {
  const days = [
    { day: "2026-11-01", movement: 5000 },
    { day: "2026-11-02", movement: 1000, createdAt: 100 },
    { day: "2026-11-02", movement: -2000, createdAt: 300 },
    { day: "2026-11-03", movement: -3000, createdAt: 400 },
  ];
  assert.equal(cashFloor(days, "2026-11-02", 200), 3000);
  assert.equal(cashFloor(days, "2026-11-02", 350), 1000);
  assert.equal(cashFloor([{ day: "2026-11-01", movement: -1000 }], "2026-11-02"), -1000);
});

test("only explicit test/demo markers are kept out of the posting workflow", () => {
  assert.doesNotThrow(() => rejectTraining("Water test"));
  assert.doesNotThrow(() => rejectTraining("test"));
  assert.throws(() => rejectTraining("[TEST] sample journal"), /cannot enter live accounting/);
  assert.throws(() => rejectTraining("QA Test Expense"), /cannot enter live accounting/);
});

test("cash payments cannot spend other branches' funds or breach later commitments", async () => {
  const accounts = [
    { id: "cash", name: "Till", type: "Assets", status: "Active", hierarchy_level: 4, is_group_account: false },
    { id: "petty", name: "Petty", type: "Assets", status: "Active", hierarchy_level: 4, is_group_account: false },
    { id: "ap", name: "AP", type: "Liabilities", status: "Active", hierarchy_level: 4, is_group_account: false },
  ];
  const journal = {
    id: "new", no: "PV-1", branch: "Hoora", date: "2026-11-03",
    created_at: new Date("2026-11-03T12:00:00Z"), status: "Approved",
    reference_no: "expense:EXP-1:payment", description: "Expense payment",
  };
  const movements = [
    { account_id: "cash", day: "2026-11-01", created_at: 1, movement: 10000 },
    { account_id: "cash", day: "2026-11-02", created_at: 2, movement: -3000 },
    { account_id: "cash", day: "2026-11-04", created_at: 3, movement: -2000 },
  ];
  const client = { query: async (sql: string) => {
    if (sql.includes("company_settings")) return { rows: [{ value: { cashOnHand: "cash", pettyCash: "petty" } }] };
    if (sql.includes("journal_entries")) return { rows: movements };
    throw new Error("Unexpected cash-control query");
  } };
  const payment = (amount: number, branch = "Hoora") => [{ accountId: "ap", debit: amount, credit: 0 },
    { accountId: "cash", branch, debit: 0, credit: amount }];
  await assert.rejects(() => protectCash(client, journal, payment(8), accounts), /exceeds available funds BHD 5.000/);
  await assert.rejects(() => protectCash(client, journal, payment(5, "Juffair"), accounts), /against the journal outlet/);
  await protectCash(client, journal, payment(5), accounts);
});
