import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBankReconciliationSummary,
  branchScopedBankBookClosing,
  isBankPostingAccount,
  isOppositeBankBookMatch,
  normalizeStatementLine,
} from "../../src/lib/bank-reconciliation";

test("shared bank ledger accounts are available across branches without accepting another outlet's accounts", () => {
  const shared = { id: "shared", branch: "All Branches", type: "Assets", status: "Active", is_group_account: false };
  for (const branch of ["Hoora", "Budaiya", "Juffair"]) {
    assert.equal(isBankPostingAccount(shared, [shared], branch), true);
  }
  assert.equal(isBankPostingAccount({ ...shared, branch: "Hoora" }, [], "Budaiya"), false);
  assert.equal(isBankPostingAccount({ ...shared, branch: "Hoora" }, [], "Hoora"), true);
  assert.equal(isBankPostingAccount({ ...shared, status: "Inactive" }, [], "Hoora"), false);
  assert.equal(isBankPostingAccount({ ...shared, type: "Liabilities" }, [], "Hoora"), false);
  assert.equal(isBankPostingAccount({ ...shared, is_group_account: true }, [], "Hoora"), false);
  assert.equal(isBankPostingAccount(shared, [shared, { id: "child", parent_id: shared.id }], "Hoora"), false);
  assert.equal(isBankPostingAccount(shared, [shared], "All Branches"), false);
});

test("shared bank account reconciliation uses only the selected branch movement", () => {
  assert.equal(branchScopedBankBookClosing({
    accountBalance: 300,
    accountBranch: "All Branches",
    branch: "Hoora",
    accountType: "Assets",
    movements: [
      { branch: "Hoora", movement: 100 },
      { branch: "Muharraq", movement: 200 },
    ],
    laterBranchMovement: 30,
  }), 70);
});

test("shared bank account with an unallocated opening balance is not treated as zero", () => {
  assert.equal(branchScopedBankBookClosing({
    accountBalance: 350,
    accountBranch: "All Branches",
    branch: "Hoora",
    accountType: "Assets",
    movements: [
      { branch: "Hoora", movement: 100 },
      { branch: "Muharraq", movement: 200 },
    ],
    laterBranchMovement: 30,
  }), null);
});

test("normalizes a BHD statement withdrawal and rejects ambiguous amounts", () => {
  const line = normalizeStatementLine({
    transactionNumber: "T-01",
    date: "2026-11-05",
    description: "Supplier payment",
    debit: 12.345,
    credit: 0,
  }, "2026-11-01", "2026-11-30");
  assert.equal(line.debit, "12.345");
  assert.equal(line.credit, "0.000");
  assert.throws(() => normalizeStatementLine({
    date: "2026-11-05",
    description: "Invalid two-sided amount",
    debit: 1,
    credit: 1,
  }, "2026-11-01", "2026-11-30"), /either Debit or Credit/);
});

test("rejects statement amounts with unsupported precision or dates outside the session", () => {
  assert.throws(() => normalizeStatementLine({
    date: "2026-11-05",
    description: "Too precise",
    debit: 1.0001,
    credit: 0,
  }, "2026-11-01", "2026-11-30"), /three decimal places/);
  assert.throws(() => normalizeStatementLine({
    date: "2026-12-01",
    description: "Outside period",
    debit: 1,
    credit: 0,
  }, "2026-11-01", "2026-11-30"), /within the reconciliation period/);
});

test("matches statement withdrawals to book credits and deposits to book debits", () => {
  assert.equal(isOppositeBankBookMatch({ debit: 25, credit: 0 }, { debit: 0, credit: 25 }), true);
  assert.equal(isOppositeBankBookMatch({ debit: 0, credit: 25 }, { debit: 25, credit: 0 }), true);
  assert.equal(isOppositeBankBookMatch({ debit: 25, credit: 0 }, { debit: 25, credit: 0 }), false);
  assert.equal(isOppositeBankBookMatch({ debit: 25, credit: 0 }, { debit: 0, credit: 24.999 }), false);
});

test("allows completion only when statement lines, balances, and outstanding items reconcile", () => {
  const summary = buildBankReconciliationSummary({
    statementOpening: 1000,
    statementClosing: 1160,
    statementLines: [
      { debit: 40, credit: 0, matched: true },
      { debit: 0, credit: 200, matched: true },
    ],
    bookOpening: 1000,
    bookDebit: 200,
    bookCredit: 65,
    bookClosing: 1135,
    outstandingBookLines: [{ debit: 0, credit: 25 }],
  });
  assert.equal(summary.calculatedStatementClosing, 1160);
  assert.equal(summary.adjustedBankBalance, 1135);
  assert.equal(summary.difference, 0);
  assert.equal(summary.canComplete, true);
  assert.equal(buildBankReconciliationSummary({
    statementOpening: 1000,
    statementClosing: 1160,
    statementLines: [{ debit: 40, credit: 0, matched: false }],
    bookOpening: 1000,
    bookDebit: 0,
    bookCredit: 0,
    bookClosing: 1000,
    outstandingBookLines: [],
  }).canComplete, false);
});

test("allows an inactive period with no transactions when balances agree", () => {
  assert.equal(buildBankReconciliationSummary({
    statementOpening: 1000,
    statementClosing: 1000,
    statementLines: [],
    bookOpening: 1000,
    bookDebit: 0,
    bookCredit: 0,
    bookClosing: 1000,
    outstandingBookLines: [],
  }).canComplete, true);
});

test("does not allow completion when the branch-specific book balance is unavailable", () => {
  const summary = buildBankReconciliationSummary({
    statementOpening: 1000,
    statementClosing: 1000,
    statementLines: [],
    bookOpening: 0,
    bookDebit: 0,
    bookCredit: 0,
    bookClosing: 0,
    bookBalanceAvailable: false,
    bookBalanceIssue: "Opening balance is not allocated.",
    outstandingBookLines: [],
  });
  assert.equal(summary.bookClosing, null);
  assert.equal(summary.difference, null);
  assert.equal(summary.bookBalanceIssue, "Opening balance is not allocated.");
  assert.equal(summary.canComplete, false);
});
