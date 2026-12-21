import { describe, expect, it } from "vitest";
import { chartOfAccountsPdfFilename, createChartOfAccountsPdf } from "./chart-of-accounts-pdf";

describe("Chart of Accounts PDF export", () => {
  it("creates a paginated PDF with account details and readable parent names", () => {
    const doc = createChartOfAccountsPdf([{
        accountCode: "110101",
        code: "12120",
        name: "Inventory",
        type: "Assets",
        classification: "Current Assets",
        parent: "Current Assets",
        branch: "All Branches",
        balance: 369.077,
        status: "Active",
        role: "Posting account",
        level: 2,
      } as any], "Filters: All account types · Active", new Date("2026-12-02T10:00:00Z"));
    const pdf = doc.output();
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("Chart of Accounts");
    expect(pdf).toContain("110101");
    expect(pdf).not.toContain("12120");
    expect(pdf).toContain("Inventory");
    expect(pdf).toContain("Current Assets");
    expect(pdf).toContain("369.077");
    expect(chartOfAccountsPdfFilename(new Date("2026-12-02T10:00:00Z"))).toBe("chart-of-accounts_2026-12-02.pdf");
  });

  it("supports an empty result safely", () => {
    const pdf = createChartOfAccountsPdf([], "Filters: All account types");
    expect(pdf.output().startsWith("%PDF-")).toBe(true);
  });
});
