import { isGroup } from "./accounting-rules";

export function isBankPostingAccount(account: any, accounts: any[], branch: string) {
  return Boolean(
    account && branch && branch !== "All Branches" &&
    account.status === "Active" && account.type === "Assets" &&
    [branch, "All Branches"].includes(account.branch) && !isGroup(account, accounts),
  );
}

export type NormalizedStatementLine = {
  transactionNumber: string;
  reference: string;
  date: string;
  description: string;
  payee: string;
  debit: string;
  credit: string;
  chequeNumber: string;
  chequeBank: string;
};

export type BankReconciliationSummary = {
  statementDebit: number;
  statementCredit: number;
  calculatedStatementClosing: number;
  statementClosingDifference: number;
  bookOpening: number;
  bookDebit: number;
  bookCredit: number;
  bookClosing: number;
  outstandingBookNet: number;
  adjustedBankBalance: number;
  difference: number;
  statementLineCount: number;
  matchedStatementLineCount: number;
  unmatchedStatementLineCount: number;
  outstandingBookLineCount: number;
  canComplete: boolean;
};

const fail = (message: string): never => {
  throw Object.assign(new Error(message), { statusCode: 400 });
};

export function toMilliBhd(value: unknown, label: string): number {
  if (value === "" || value === null || value === undefined) return 0;
  const amount = Number(value);
  if (!Number.isFinite(amount) || Math.abs(amount) > 999_999_999.999) {
    return fail(`${label} must be a valid BHD amount.`);
  }
  const milli = Math.round((amount + Number.EPSILON) * 1000);
  if (Math.abs(amount * 1000 - milli) > 0.00001) {
    return fail(`${label} can have at most three decimal places.`);
  }
  return milli;
}

export function fromMilliBhd(value: number): number {
  return value / 1000;
}

function optionalText(value: unknown, label: string, maxLength: number): string {
  const text = String(value ?? "").trim();
  if (text.length > maxLength) return fail(`${label} must be ${maxLength} characters or fewer.`);
  return text;
}

function validIsoDate(value: unknown): string {
  const date = String(value ?? "").trim();
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    return fail("Each statement line needs a valid date in YYYY-MM-DD format.");
  }
  return date;
}

export function normalizeStatementLine(input: any, periodFrom: string, periodTo: string): NormalizedStatementLine {
  const date = validIsoDate(input?.date);
  if (date < periodFrom || date > periodTo) return fail("Statement line dates must fall within the reconciliation period.");
  const debitMilli = toMilliBhd(input?.debit, "Debit");
  const creditMilli = toMilliBhd(input?.credit, "Credit");
  if (debitMilli < 0 || creditMilli < 0) return fail("Statement debit and credit amounts cannot be negative.");
  if ((debitMilli > 0) === (creditMilli > 0)) {
    return fail("Enter an amount in either Debit or Credit, but not both.");
  }
  const description = optionalText(input?.description, "Description", 240);
  if (!description) return fail("Statement line description is required.");
  return {
    transactionNumber: optionalText(input?.transactionNumber, "Transaction number", 80),
    reference: optionalText(input?.reference, "Reference", 120),
    date,
    description,
    payee: optionalText(input?.payee, "Payee", 160),
    debit: fromMilliBhd(debitMilli).toFixed(3),
    credit: fromMilliBhd(creditMilli).toFixed(3),
    chequeNumber: optionalText(input?.chequeNumber, "Cheque number", 80),
    chequeBank: optionalText(input?.chequeBank, "Cheque bank", 120),
  };
}

export function isOppositeBankBookMatch(statement: { debit: unknown; credit: unknown }, book: { debit: unknown; credit: unknown }): boolean {
  const statementDebit = toMilliBhd(statement.debit, "Statement debit");
  const statementCredit = toMilliBhd(statement.credit, "Statement credit");
  const bookDebit = toMilliBhd(book.debit, "Book debit");
  const bookCredit = toMilliBhd(book.credit, "Book credit");
  return statementDebit > 0
    ? bookCredit === statementDebit && bookDebit === 0
    : statementCredit > 0 && bookDebit === statementCredit && bookCredit === 0;
}

export function buildBankReconciliationSummary(input: {
  statementOpening: unknown;
  statementClosing: unknown;
  statementLines: Array<{ debit: unknown; credit: unknown; matched: boolean }>;
  bookOpening: unknown;
  bookDebit: unknown;
  bookCredit: unknown;
  bookClosing: unknown;
  outstandingBookLines: Array<{ debit: unknown; credit: unknown }>;
}): BankReconciliationSummary {
  const openingMilli = toMilliBhd(input.statementOpening, "Statement opening balance");
  const closingMilli = toMilliBhd(input.statementClosing, "Statement closing balance");
  const statementDebitMilli = input.statementLines.reduce((sum, line) => sum + toMilliBhd(line.debit, "Statement debit"), 0);
  const statementCreditMilli = input.statementLines.reduce((sum, line) => sum + toMilliBhd(line.credit, "Statement credit"), 0);
  const bookOpeningMilli = toMilliBhd(input.bookOpening, "Book opening balance");
  const bookDebitMilli = toMilliBhd(input.bookDebit, "Book debit");
  const bookCreditMilli = toMilliBhd(input.bookCredit, "Book credit");
  const bookClosingMilli = toMilliBhd(input.bookClosing, "Book closing balance");
  const outstandingBookNetMilli = input.outstandingBookLines.reduce(
    (sum, line) => sum + toMilliBhd(line.debit, "Outstanding book debit") - toMilliBhd(line.credit, "Outstanding book credit"),
    0,
  );
  const calculatedStatementClosingMilli = openingMilli + statementCreditMilli - statementDebitMilli;
  const statementClosingDifferenceMilli = calculatedStatementClosingMilli - closingMilli;
  const adjustedBankBalanceMilli = closingMilli + outstandingBookNetMilli;
  const differenceMilli = bookClosingMilli - adjustedBankBalanceMilli;
  const matchedStatementLineCount = input.statementLines.filter(line => line.matched).length;
  const unmatchedStatementLineCount = input.statementLines.length - matchedStatementLineCount;
  const toleranceMilli = 1;
  const canComplete = unmatchedStatementLineCount === 0 &&
    Math.abs(statementClosingDifferenceMilli) <= toleranceMilli &&
    Math.abs(differenceMilli) <= toleranceMilli;
  return {
    statementDebit: fromMilliBhd(statementDebitMilli),
    statementCredit: fromMilliBhd(statementCreditMilli),
    calculatedStatementClosing: fromMilliBhd(calculatedStatementClosingMilli),
    statementClosingDifference: fromMilliBhd(statementClosingDifferenceMilli),
    bookOpening: fromMilliBhd(bookOpeningMilli),
    bookDebit: fromMilliBhd(bookDebitMilli),
    bookCredit: fromMilliBhd(bookCreditMilli),
    bookClosing: fromMilliBhd(bookClosingMilli),
    outstandingBookNet: fromMilliBhd(outstandingBookNetMilli),
    adjustedBankBalance: fromMilliBhd(adjustedBankBalanceMilli),
    difference: fromMilliBhd(differenceMilli),
    statementLineCount: input.statementLines.length,
    matchedStatementLineCount,
    unmatchedStatementLineCount,
    outstandingBookLineCount: input.outstandingBookLines.length,
    canComplete,
  };
}
