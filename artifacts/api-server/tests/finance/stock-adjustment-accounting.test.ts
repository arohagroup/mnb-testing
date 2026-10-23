import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStockAdjustmentJournalLines } from "../../src/lib/stock-adjustment-accounting";

const mappings = {
  inventoryAsset: "inventory",
  openingBalanceEquity: "opening-equity",
  inventoryAdjustmentGain: "adjustment-gain",
  inventoryAdjustmentLoss: "adjustment-loss",
};

test("opening stock debits branch inventory and credits opening equity", () => {
  const result = buildStockAdjustmentJournalLines(
    "Opening Stock",
    [{ systemQty: 0, actualQty: 5, unitCost: 10 }],
    mappings,
  );
  assert.equal(result.amount, 50);
  assert.deepEqual(result.lines, [
    { accountId: "inventory", debit: 50, credit: 0 },
    { accountId: "opening-equity", debit: 0, credit: 50 },
  ]);
});

test("a count increase debits inventory and credits adjustment gain", () => {
  const result = buildStockAdjustmentJournalLines(
    "Increase",
    [{ systemQty: 5, actualQty: 10, unitCost: 2.5 }],
    mappings,
  );
  assert.equal(result.amount, 12.5);
  assert.deepEqual(result.lines, [
    { accountId: "inventory", debit: 12.5, credit: 0 },
    { accountId: "adjustment-gain", debit: 0, credit: 12.5 },
  ]);
});

test("a count decrease debits adjustment loss and credits inventory", () => {
  const result = buildStockAdjustmentJournalLines(
    "Decrease",
    [{ systemQty: 10, actualQty: 5, unitCost: 2.5 }],
    mappings,
  );
  assert.equal(result.amount, 12.5);
  assert.deepEqual(result.lines, [
    { accountId: "adjustment-loss", debit: 12.5, credit: 0 },
    { accountId: "inventory", debit: 0, credit: 12.5 },
  ]);
});

test("stock adjustments without current quantity or matching account mappings cannot post", () => {
  assert.throws(
    () => buildStockAdjustmentJournalLines("Opening Stock", [{ systemQty: 1, actualQty: 5, unitCost: 10 }], mappings),
    /Opening stock/,
  );
  assert.throws(
    () => buildStockAdjustmentJournalLines("Decrease", [{ systemQty: 10, actualQty: 5, unitCost: 0 }], mappings),
    /positive unit cost/,
  );
  assert.throws(
    () => buildStockAdjustmentJournalLines("Increase", [{ systemQty: 5, actualQty: 6, unitCost: 10 }], { inventoryAsset: "inventory" }),
    /Configure the branch/,
  );
});
