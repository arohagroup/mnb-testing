export type StockTransferStage = "dispatched" | "received";

export interface StockTransferMappings {
  inventoryAsset?: string;
  interbranchReceivable?: string;
  interbranchPayable?: string;
  inventoryAdjustmentGain?: string;
  inventoryAdjustmentLoss?: string;
}

export function roundBhd(value: number): number {
  if (!Number.isFinite(value)) throw new Error("Transfer value must be finite");
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function buildStockTransferJournalLines(
  stage: StockTransferStage,
  amount: number,
  mappings: StockTransferMappings,
  inventoryIncrease?: number,
) {
  const value = roundBhd(amount);
  if (value <= 0) throw new Error("Stock transfer value must be greater than zero");
  const inventory = mappings.inventoryAsset;
  if (!inventory) throw new Error("The branch inventory account is not configured");

  if (stage === "dispatched") {
    const dueFrom = mappings.interbranchReceivable;
    if (!dueFrom) throw new Error("The sending branch due-from account is not configured");
    if (dueFrom === inventory) throw new Error("The due-from and inventory accounts must be different");
    return [
      { accountId: dueFrom, debit: value, credit: 0 },
      { accountId: inventory, debit: 0, credit: value },
    ];
  }

  const dueTo = mappings.interbranchPayable;
  if (!dueTo) throw new Error("The receiving branch due-to account is not configured");
  if (dueTo === inventory) throw new Error("The due-to and inventory accounts must be different");
  const inventoryValue = roundBhd(inventoryIncrease ?? value);
  if (inventoryValue < 0) throw new Error("Received inventory value cannot be negative");
  const lines = [];
  if (inventoryValue > 0) lines.push({ accountId: inventory, debit: inventoryValue, credit: 0 });
  if (inventoryValue > value) {
    const gain = mappings.inventoryAdjustmentGain;
    if (!gain) throw new Error("The receiving branch inventory adjustment gain account is not configured");
    if ([inventory, dueTo].includes(gain)) throw new Error("The rounding gain and transfer accounts must be different");
    lines.push({ accountId: gain, debit: 0, credit: roundBhd(inventoryValue - value) });
  } else if (inventoryValue < value) {
    const loss = mappings.inventoryAdjustmentLoss;
    if (!loss) throw new Error("The receiving branch inventory adjustment loss account is not configured");
    if ([inventory, dueTo].includes(loss)) throw new Error("The rounding loss and transfer accounts must be different");
    lines.push({ accountId: loss, debit: roundBhd(value - inventoryValue), credit: 0 });
  }
  lines.push({ accountId: dueTo, debit: 0, credit: value });
  return lines;
}

export function transferValue(quantity: number, unitCost: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost <= 0) {
    throw new Error("Transfer quantity and unit cost must be greater than zero");
  }
  const value = roundBhd(quantity * unitCost);
  if (value <= 0) throw new Error("Transfer value is below the supported BHD precision");
  return value;
}
