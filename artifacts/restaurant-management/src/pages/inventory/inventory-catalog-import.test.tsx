import { describe, expect, it } from "vitest";
import { inventoryImportDefinition } from "@/lib/excel-import-master-data";

describe("inventory catalog import", () => {
  it("builds catalog-only rows without branch, stock, minimum, or cost", () => {
    const definition = inventoryImportDefinition([{ item: "Rice" }], { categories: ["Dry Goods"], units: ["kg", "L"] });
    expect(definition.columns.map(column => column.key)).toEqual(["item", "category", "unit"]);
    const [ok, duplicate, bad] = definition.buildCandidates([
      { rowNumber: 2, values: { item: "Olive Oil", category: "dry goods", unit: "l" } },
      { rowNumber: 3, values: { item: "rice", category: "Dry Goods", unit: "kg" } },
      { rowNumber: 4, values: { item: "", category: "Nope", unit: "box" } },
    ] as any);
    expect(ok.data).toEqual({ item: "Olive Oil", category: "Dry Goods", unit: "L" });
    expect(duplicate.errors.join(" ")).toMatch(/already exists/);
    expect(bad.errors.length).toBe(3);
  });
});
