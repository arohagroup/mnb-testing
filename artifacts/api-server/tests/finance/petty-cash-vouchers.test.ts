import assert from "node:assert/strict";
import test from "node:test";
import {
  isPettyCashExpenseAccountType,
  normalizePettyCashLine,
  readPettyCashVatRate,
  toPettyCashMilli,
} from "../../src/lib/petty-cash-vouchers";

test("petty-cash line calculates standard VAT from saved settings", () => {
  const line = normalizePettyCashLine({
    date: "2026-10-24",
    expenseAccountId: "expense-1",
    description: "Electricity bill",
    vatCode: "STANDARD",
    amount: 10,
  }, 0, 10);

  assert.equal(line.vatCode, "VAT10");
  assert.equal(line.amountMilli, 10_000);
  assert.equal(line.vatMilli, 1_000);
  assert.equal(line.totalMilli, 11_000);
});

test("petty-cash line keeps no-VAT amounts unchanged", () => {
  const line = normalizePettyCashLine({
    date: "2026-10-24",
    expenseAccountId: "expense-1",
    description: "Cleaning service",
    vatCode: "NO_VAT",
    amount: "5.125",
  }, 0, 10);

  assert.equal(line.vatCode, "NO_VAT");
  assert.equal(line.vatMilli, 0);
  assert.equal(line.totalMilli, 5_125);
});

test("petty-cash amounts reject excess precision and invalid calendar dates", () => {
  assert.throws(() => toPettyCashMilli("1.0001", "Amount"), /three decimal places/);
  assert.throws(() => normalizePettyCashLine({
    date: "2026-02-30",
    expenseAccountId: "expense-1",
    description: "Invalid date",
    vatCode: "NO_VAT",
    amount: 1,
  }, 0, 10), /valid date/);
});

test("petty-cash accepts every posting-level expense account category, not balance-sheet accounts", () => {
  assert.equal(isPettyCashExpenseAccountType("Expenses"), true);
  assert.equal(isPettyCashExpenseAccountType("Cost of Goods Sold"), true);
  assert.equal(isPettyCashExpenseAccountType("Other Expenses"), true);
  assert.equal(isPettyCashExpenseAccountType("Assets"), false);
  assert.equal(isPettyCashExpenseAccountType("Liabilities"), false);
});

test("petty-cash VAT setting fails explicitly when registration is not configured", async () => {
  const client = { query: async () => ({ rows: [] }) };
  await assert.rejects(readPettyCashVatRate(client), /Configure VAT registration settings/);
});
