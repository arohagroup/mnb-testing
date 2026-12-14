import { describe, expect, it } from "vitest";
import {
  buildCsvFilename,
  formatCurrency,
  formatFinanceDate,
  formatNumber,
  formatPercent,
} from "@/lib/table-formatters";
import { buildGroupedRows } from "@/components/ui/data-table";

describe("table-formatters", () => {
  it("formats BHD currency with 3 decimals and USD with 2 decimals", () => {
    expect(formatCurrency(1234.567)).toBe("BHD 1,234.567");
    expect(formatCurrency(-45.5)).toBe("-BHD 45.500");
    expect(formatCurrency(1234.56, { currency: "$", decimals: 2 })).toBe("$1,234.56");
    expect(formatCurrency(null)).toBe("—");
  });

  it("formats percentages, numbers, dates (DD-MMM-YYYY), and dated CSV filenames", () => {
    expect(formatPercent(12.54)).toBe("12.5%");
    expect(formatNumber(98765)).toBe("98,765");
    expect(formatFinanceDate("2026-12-14")).toBe("14-Dec-2026");
    expect(formatFinanceDate("2024-06-01T10:30:00Z")).toBe("01-Jun-2024");
    expect(buildCsvFilename("Supplier Payables", new Date(2026, 11, 14))).toBe("supplier_payables_2026-12-14.csv");
  });
});

describe("buildGroupedRows", () => {
  const sample = [
    { id: "1", category: "Food", amount: 100, qty: 2 },
    { id: "2", category: "Food", amount: 50, qty: 4 },
    { id: "3", category: "Utilities", amount: 200, qty: 1 },
  ];

  it("builds collapsible group header rows with sum, avg, and count aggregations", () => {
    const expanded = buildGroupedRows(sample, "category", {}, true, {
      amount: "sum",
      qty: "avg",
      id: "count",
    });
    expect(expanded).toHaveLength(5);
    const foodGroup = expanded[0] as any;
    expect(foodGroup.__isGroupRow).toBe(true);
    expect(foodGroup.__groupLabel).toBe("Food");
    expect(foodGroup.__groupCount).toBe(2);
    expect(foodGroup.amount).toBe(150);
    expect(foodGroup.qty).toBe(3);
    expect(foodGroup.id).toBe(2);

    const collapsed = buildGroupedRows(sample, "category", { "group::Food": false }, true, {
      amount: "sum",
    });
    expect(collapsed).toHaveLength(3);
    expect((collapsed[0] as any).__groupLabel).toBe("Food");
    expect((collapsed[1] as any).__groupLabel).toBe("Utilities");
  });
});
