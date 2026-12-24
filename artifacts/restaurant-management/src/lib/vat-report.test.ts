import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildStatement, fiscalStartMonth, inRange, lastMonthRange, lastYearRange, periodLabel, priorRange,
  summarizeVat, toFils, variancePercent, type VatLine,
} from "./vat-report";
import { buildVatWorkbook, createVatPdf, type VatExport } from "./vat-report-export";

const line = (vatAmount: number, date = "2026-11-10", source = "POS"): VatLine => ({
  date, reference: "R1", party: "P", source, netAmount: vatAmount * 10, vatAmount,
});

describe("VAT periods", () => {
  it("resolves full previous months and their prior month", () => {
    expect(lastMonthRange("2026-12-24")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(lastMonthRange("2027-01-01")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(lastMonthRange("2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(priorRange("lastMonth", { from: "2026-11-01", to: "2026-11-30" })).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });

  it("resolves calendar and fiscal years", () => {
    expect(lastYearRange("2026-12-24")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(lastYearRange("2026-12-24", 4)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(lastYearRange("2026-02-10", 4)).toEqual({ from: "2024-04-01", to: "2025-03-31" });
    expect(priorRange("lastYear", lastYearRange("2026-12-24"))).toEqual({ from: "2024-01-01", to: "2024-12-31" });
    expect(fiscalStartMonth("April - March")).toBe(4);
    expect(fiscalStartMonth("January - December")).toBe(1);
    expect(fiscalStartMonth("FY")).toBeNull();
  });

  it("includes both boundary days and prints the range", () => {
    const range = { from: "2026-11-01", to: "2026-11-30" };
    expect(["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01", ""].map(day => inRange(day, range)))
      .toEqual([false, true, true, false, false]);
    expect(periodLabel(range)).toBe("01-Nov-2026 to 30-Nov-2026");
  });
});

describe("VAT amounts", () => {
  it("sums in fils without drift, including credits", () => {
    expect(summarizeVat([line(0.1), line(0.2)], [line(-0.3, "2026-11-10", "Purchase entry")]).netVat).toBe(600);
    expect(toFils(1.0005)).toBe(1001);
    expect(toFils(-1.0005)).toBe(-1001);
  });

  it("handles zero and negative prior values", () => {
    expect(variancePercent(100, 0)).toBeNull();
    expect(variancePercent(-50, -100)).toBe(50);
    expect(variancePercent(1, 3)).toBe(-66.67);
  });

  it("exports the period labels and comparison columns", () => {
    const report: VatExport = {
      companyName: "Test Co", vatNumber: "1", notes: [],
      period: { from: "2026-11-01", to: "2026-11-30" },
      priorPeriod: { from: "2026-10-01", to: "2026-10-31" },
      statement: buildStatement(summarizeVat([line(10)], []), summarizeVat([], [])),
      lines: [{ ...line(10), type: "Output" }], priorLines: [],
    };
    const rows = XLSX.utils.sheet_to_json<unknown[]>(buildVatWorkbook(report).Sheets["VAT Summary"], { header: 1 });
    expect(rows.flat()).toContain("Period: 01-Nov-2026 to 30-Nov-2026");
    expect(rows.flat()).toContain("Compared with: 01-Oct-2026 to 31-Oct-2026");
    expect(rows).toContainEqual(["VAT line", "Basis", "Current period", "Prior period", "Variance", "Variance %"]);
    expect(rows).toContainEqual(["POS sales", "VAT", 10, 0, 10, "N/A"]);
    expect(createVatPdf(report).output()).toContain("Period: 01-Nov-2026 to 30-Nov-2026");
  });
});
