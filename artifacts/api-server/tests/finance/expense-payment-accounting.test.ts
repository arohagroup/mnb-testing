import assert from "node:assert/strict";
import test from "node:test";
import {
  buildExpensePaymentLines,
  resolveExpensePaymentAccountId,
} from "../../src/lib/expense-payment-accounting";

test("cash expense payments use the branch Cash on hand mapping", () => {
  assert.equal(resolveExpensePaymentAccountId("Cash", {
    cashOnHand: "cash-hoora",
    bankAccounts: { "bank-1": "bank-ledger" },
  }), "cash-hoora");
});

test("bank transfer and cheque use only the selected bank mapping", () => {
  const mappings = { bankAccounts: { "bank-1": "ledger-1", "bank-2": "ledger-2" } };
  assert.equal(resolveExpensePaymentAccountId("Bank Transfer", mappings, "bank-2"), "ledger-2");
  assert.equal(resolveExpensePaymentAccountId("Cheque", mappings, "bank-1"), "ledger-1");
  assert.equal(resolveExpensePaymentAccountId("Cheque", mappings), undefined);
  assert.equal(resolveExpensePaymentAccountId("Bank Transfer", mappings, "unknown-bank"), undefined);
});

test("paid-expense payment journal clears the saved AP account and credits the saved destination", () => {
  assert.deepEqual(buildExpensePaymentLines(24.125, "ap-13040", "bank-12100"), [
    { accountId: "ap-13040", debit: 24.125, credit: 0 },
    { accountId: "bank-12100", debit: 0, credit: 24.125 },
  ]);
  assert.equal(buildExpensePaymentLines(0, "ap-13040", "bank-12100"), undefined);
  assert.equal(buildExpensePaymentLines(24, undefined, "bank-12100"), undefined);
  assert.equal(buildExpensePaymentLines(24, "ap-13040", undefined), undefined);
});
