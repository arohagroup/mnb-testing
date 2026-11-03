import { describe, expect, it } from "vitest";
import { getSalesReportStartDate, SALES_REPORT_START_DATE } from "../src/lib/sales-report-cutoff";

describe("Sales Reports cutoff", () => {
  it("excludes requested ranges that begin before the retained POS sale", () => {
    expect(getSalesReportStartDate("2026-08-01")).toBe(SALES_REPORT_START_DATE);
  });

  it("keeps the first retained POS sale date", () => {
    expect(getSalesReportStartDate("2026-11-03")).toBe("2026-11-03");
  });

  it("keeps later report dates unchanged", () => {
    expect(getSalesReportStartDate("2026-11-04")).toBe("2026-11-04");
  });
});
