import { describe, expect, it } from "vitest";
import { formatFinanceCreator } from "@/lib/finance-display";

describe("formatFinanceCreator", () => {
  it("uses a neutral label for the internal correction creator", () => {
    expect(formatFinanceCreator("Replit Agent (user-confirmed correction)")).toBe("System");
  });

  it("preserves other creator names and shows a dash when missing", () => {
    expect(formatFinanceCreator("Finance automation")).toBe("Finance automation");
    expect(formatFinanceCreator("  ")).toBe("—");
  });
});
