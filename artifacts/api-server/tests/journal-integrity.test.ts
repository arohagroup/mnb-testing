import { describe, expect, it } from "vitest";
import { toJournalAccountingException } from "../src/lib/journal-integrity";

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "journal-1",
  no: "JV-001",
  date: "2026-10-26",
  branch: "Hoora",
  description: "POS settlement",
  line_count: 2,
  invalid_line_count: 0,
  missing_account_count: 0,
  debit_total: "27.600",
  credit_total: "27.600",
  ...overrides,
});

describe("executive dashboard journal exceptions", () => {
  it("does not flag a balanced, valid journal", () => {
    expect(toJournalAccountingException(row())).toBeNull();
  });

  it("reports an unbalanced posted journal with its difference", () => {
    expect(toJournalAccountingException(row({ credit_total: "27.599" }))).toMatchObject({
      journalNo: "JV-001",
      difference: 0.001,
      reason: "Debits and credits differ by BHD 0.001",
    });
  });

  it("reports malformed lines, missing accounts, and entries with fewer than two lines", () => {
    const result = toJournalAccountingException(row({
      line_count: 1,
      invalid_line_count: 1,
      missing_account_count: 1,
    }));
    expect(result?.reason).toContain("fewer than two lines");
    expect(result?.reason).toContain("invalid debit/credit amounts");
    expect(result?.reason).toContain("reference a missing account");
  });
});
