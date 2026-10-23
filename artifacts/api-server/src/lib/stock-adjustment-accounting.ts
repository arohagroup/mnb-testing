export type StockAdjustmentType = "Opening Stock" | "Increase" | "Decrease";

export interface StockAdjustmentValuationLine {
  systemQty: number;
  actualQty: number;
  unitCost: number;
}

export function buildStockAdjustmentJournalLines(
  type: StockAdjustmentType,
  sourceLines: StockAdjustmentValuationLine[],
  mappings: Record<string, string | undefined>,
) {
  if (!sourceLines.length) throw new Error("At least one stock-adjustment line is required");

  const values = sourceLines.map(line => {
    const { systemQty, actualQty, unitCost } = line;
    if (![systemQty, actualQty, unitCost].every(Number.isFinite) || systemQty < 0 || actualQty < 0 || unitCost <= 0) {
      throw new Error("Stock quantities and a positive unit cost are required for finance posting");
    }
    const difference = actualQty - systemQty;
    if (type === "Opening Stock" && (systemQty !== 0 || difference <= 0)) {
      throw new Error("Opening stock must add a positive quantity to an item with zero stock");
    }
    if (type === "Increase" && difference <= 0) {
      throw new Error("An increase adjustment must be greater than the recorded stock");
    }
    if (type === "Decrease" && difference >= 0) {
      throw new Error("A decrease adjustment must be less than the recorded stock");
    }
    return Math.abs(difference) * unitCost;
  });
  const amount = Math.round(values.reduce((sum, value) => sum + value, 0) * 1000) / 1000;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("The stock adjustment must have a positive, valued difference");
  }

  const debitField = type === "Decrease" ? "inventoryAdjustmentLoss" : "inventoryAsset";
  const creditField = type === "Opening Stock" ? "openingBalanceEquity"
    : type === "Increase" ? "inventoryAdjustmentGain" : "inventoryAsset";
  const debitAccountId = mappings[debitField];
  const creditAccountId = mappings[creditField];
  if (!debitAccountId || !creditAccountId) {
    throw new Error(`Configure the branch's ${debitField} and ${creditField} accounts before posting`);
  }
  if (debitAccountId === creditAccountId) {
    throw new Error("The inventory and offset accounts must be different accounts");
  }

  return {
    amount,
    lines: [
      { accountId: debitAccountId, debit: amount, credit: 0 },
      { accountId: creditAccountId, debit: 0, credit: amount },
    ],
  };
}
