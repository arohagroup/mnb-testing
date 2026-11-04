import { describe, expect, it } from "vitest";
import { buildInventoryExportRows, type InventoryExportItem } from "@/lib/inventory-export";

describe("buildInventoryExportRows", () => {
  it("exports every supplied branch row with stock, minimum, cost, and value", () => {
    const items: InventoryExportItem[] = [
      {
        id: "INV-0001",
        item: "Arabic Coffee Beans",
        category: "Food Ingredients",
        location: "Hoora",
        current_stock: "15",
        min_stock: "4",
        unit: "kg",
        unit_cost: "9",
        status: "OK",
      },
      {
        id: "INV-0002",
        item: "Arabic Coffee Beans",
        category: "Food Ingredients",
        location: "Riffa",
        current_stock: "0",
        min_stock: "4",
        unit: "kg",
        unit_cost: "9",
        status: "Critical",
      },
    ];

    expect(buildInventoryExportRows(items)).toEqual([
      {
        "Inventory ID": "INV-0001",
        Item: "Arabic Coffee Beans",
        Category: "Food Ingredients",
        Location: "Hoora",
        "Current Stock": 15,
        "Minimum Stock": 4,
        Unit: "kg",
        "Unit Cost (BHD)": 9,
        "Stock Value (BHD)": 135,
        Status: "OK",
      },
      {
        "Inventory ID": "INV-0002",
        Item: "Arabic Coffee Beans",
        Category: "Food Ingredients",
        Location: "Riffa",
        "Current Stock": 0,
        "Minimum Stock": 4,
        Unit: "kg",
        "Unit Cost (BHD)": 9,
        "Stock Value (BHD)": 0,
        Status: "Critical",
      },
    ]);
  });

  it("leaves stock value blank when the numeric data is unavailable", () => {
    const [row] = buildInventoryExportRows([{
      id: "INV-0003",
      item: "Uncosted item",
      category: "Food Ingredients",
      location: "Hoora",
      current_stock: "15",
      min_stock: "",
      unit: "kg",
      unit_cost: "",
      status: "OK",
    }]);

    expect(row["Unit Cost (BHD)"]).toBe("");
    expect(row["Minimum Stock"]).toBe("");
    expect(row["Stock Value (BHD)"]).toBe("");
  });
});
