export type InventoryExportItem = {
  id: string;
  item: string;
  category: string;
  location: string;
  current_stock: string | number;
  min_stock: string | number;
  unit: string;
  unit_cost: string | number;
  status: string;
};

function numberOrBlank(value: string | number | null | undefined): number | "" {
  if (value === null || value === undefined || String(value).trim() === "") return "";
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : "";
}

export function buildInventoryExportRows(items: readonly InventoryExportItem[]) {
  return items.map(item => {
    const stock = numberOrBlank(item.current_stock);
    const unitCost = numberOrBlank(item.unit_cost);

    return {
      "Inventory ID": item.id,
      Item: item.item,
      Category: item.category,
      Location: item.location,
      "Current Stock": numberOrBlank(item.current_stock),
      "Minimum Stock": numberOrBlank(item.min_stock),
      Unit: item.unit,
      "Unit Cost (BHD)": unitCost,
      "Stock Value (BHD)": typeof stock === "number" && typeof unitCost === "number"
        ? stock * unitCost
        : "",
      Status: item.status,
    };
  });
}
