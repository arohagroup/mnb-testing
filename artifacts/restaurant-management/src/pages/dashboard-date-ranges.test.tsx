import { describe, expect, it } from "vitest";
import { comparisonLabel, periodRange, priorEquivalentRange } from "@/lib/dashboard-date-ranges";

describe("executive dashboard date presets", () => {
  it("uses the calendar year and compares through the same calendar date last year", () => {
    const current = periodRange("ytd", "2026-10-26");

    expect(current).toEqual({ from: "2026-01-01", to: "2026-10-26" });
    expect(priorEquivalentRange("ytd", current)).toEqual({ from: "2025-01-01", to: "2025-10-26" });
    expect(comparisonLabel("ytd", false)).toBe("Same calendar dates last year");
  });

  it("clamps a leap-day comparison to the last valid day in February", () => {
    const current = periodRange("ytd", "2024-02-29");
    expect(priorEquivalentRange("ytd", current)).toEqual({ from: "2023-01-01", to: "2023-02-28" });
  });

  it("uses the most recent 30 calendar days and compares with the previous 30", () => {
    const current = periodRange("30d", "2026-10-26");

    expect(current).toEqual({ from: "2026-09-27", to: "2026-10-26" });
    expect(priorEquivalentRange("30d", current)).toEqual({ from: "2026-08-28", to: "2026-09-26" });
    expect(comparisonLabel("30d", false)).toBe("Previous 30 days");
  });

  it("compares a selected seven-day range with the previous seven days", () => {
    const current = periodRange("7d", "2026-11-04");

    expect(current).toEqual({ from: "2026-10-29", to: "2026-11-04" });
    expect(priorEquivalentRange("7d", current)).toEqual({ from: "2026-10-22", to: "2026-10-28" });
  });

  it("compares today with the same weekday last week", () => {
    const current = periodRange("today", "2026-11-04");

    expect(priorEquivalentRange("today", current)).toEqual({ from: "2026-10-28", to: "2026-10-28" });
    expect(comparisonLabel("today", false)).toBe("Same day last week");
  });
});
