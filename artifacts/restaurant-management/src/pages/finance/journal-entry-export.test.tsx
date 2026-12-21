import { describe, expect, it } from "vitest";
import { buildJournalEntryExportSheets } from "@/lib/journal-entry-export";

describe("buildJournalEntryExportSheets", () => {
  it("includes all entries and their lines independently of list pagination", () => {
    const sheets = buildJournalEntryExportSheets([
      {
        id: "je-1",
        no: "JV-001",
        date: "2026-11-04",
        voucher_type: "JV",
        branch: "Hoora",
        status: "Posted",
        lines: [
          { accountId: "cash", accountCode: "1000", debit: 12, credit: 0, description: "Cash received" },
          { accountId: "sales", accountCode: "4000", debit: 0, credit: 12, description: "Sale" },
        ],
      },
      {
        id: "je-2",
        no: "JV-002",
        date: "2026-11-03",
        voucher_type: "JV",
        branch: "Riffa",
        status: "Draft",
        lines: JSON.stringify([{ accountId: "cash", debit: 3, credit: 3 }]),
      },
    ], [
      { id: "cash", code: "1000", new_code: "110101", name: "Cash" },
      { id: "sales", code: "4000", new_code: "410101", name: "Sales" },
    ]);

    expect(sheets.entries).toHaveLength(3);
    expect(sheets.entries[1]).toContain("JV-001");
    expect(sheets.entries[2]).toContain("JV-002");
    expect(sheets.lines).toHaveLength(4);
    expect(sheets.lines[1]).toContain("110101");
    expect(sheets.lines[2]).toContain("410101");
    expect(sheets.lines.flat()).not.toContain("1000");
    expect(sheets.lines.flat()).not.toContain("4000");
  });

  it("exports approval history and tolerates malformed optional JSON", () => {
    const sheets = buildJournalEntryExportSheets([{
      no: "JV-003",
      lines: "{malformed",
      approval_history: [{ action: "Approved", actor: "Manager", comment: "Reviewed" }],
    }], []);

    expect(sheets.entries).toHaveLength(2);
    expect(sheets.entries[1]?.[8]).toBe(0);
    expect(sheets.lines).toHaveLength(1);
    expect(sheets.approvals[1]).toContain("Reviewed");
  });
});
