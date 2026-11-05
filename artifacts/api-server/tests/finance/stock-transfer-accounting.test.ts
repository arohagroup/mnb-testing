import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStockTransferJournalLines,
  roundBhd,
  transferValue,
} from "../../src/lib/stock-transfer-accounting";
import { resolveStockUnitFactor } from "../../src/lib/stock-unit-conversion";

const accounts = {
  inventoryAsset: "branch-inventory",
  interbranchReceivable: "branch-due-from",
  interbranchPayable: "branch-due-to",
  inventoryAdjustmentGain: "branch-stock-gain",
  inventoryAdjustmentLoss: "branch-stock-loss",
};

test("dispatch credits sending inventory and debits that branch's due-from", () => {
  assert.deepEqual(buildStockTransferJournalLines("dispatched", 12.345, accounts), [
    { accountId: "branch-due-from", debit: 12.345, credit: 0 },
    { accountId: "branch-inventory", debit: 0, credit: 12.345 },
  ]);
});

test("receipt debits receiving inventory and credits that branch's due-to", () => {
  assert.deepEqual(buildStockTransferJournalLines("received", 12.345, accounts), [
    { accountId: "branch-inventory", debit: 12.345, credit: 0 },
    { accountId: "branch-due-to", debit: 0, credit: 12.345 },
  ]);
});

test("receipt sends BHD rounding differences to the receiving branch's stock adjustment account", () => {
  assert.deepEqual(buildStockTransferJournalLines("received", 10, accounts, 10.001), [
    { accountId: "branch-inventory", debit: 10.001, credit: 0 },
    { accountId: "branch-stock-gain", debit: 0, credit: 0.001 },
    { accountId: "branch-due-to", debit: 0, credit: 10 },
  ]);
  assert.deepEqual(buildStockTransferJournalLines("received", 10, accounts, 9.999), [
    { accountId: "branch-inventory", debit: 9.999, credit: 0 },
    { accountId: "branch-stock-loss", debit: 0.001, credit: 0 },
    { accountId: "branch-due-to", debit: 0, credit: 10 },
  ]);
});

test("transfer values use BHD's three decimal places", () => {
  assert.equal(transferValue(2.5, 0.333), 0.833);
  assert.equal(roundBhd(0.0005), 0.001);
});

test("transfers convert package stock using each branch's own liters-per-package factor", async () => {
  const client = {
    async query(_sql: string, values: any[] = []) {
      const branch = values[1];
      const factor = branch === "hoora" ? "0.125000" : "0.062500";
      return {
        rows: [{
          inventory_unit: "Car",
          receiving_unit: "l",
          factor,
        }],
      };
    },
  };
  const factor = await resolveStockUnitFactor(client, "Cooking Oil", "Car", "Car", "Hoora", "Riffa");
  assert.ok(factor);
  assert.equal(factor.factor, 0.5);
});

test("missing mappings, duplicate accounts, and non-positive values are rejected", () => {
  assert.throws(() => buildStockTransferJournalLines("dispatched", 5, { inventoryAsset: "i" }), /due-from/);
  assert.throws(() => buildStockTransferJournalLines("received", 5, { inventoryAsset: "i" }), /due-to/);
  assert.throws(() => buildStockTransferJournalLines("dispatched", 5, {
    inventoryAsset: "same", interbranchReceivable: "same",
  }), /different/);
  assert.throws(() => buildStockTransferJournalLines("received", 5, {
    inventoryAsset: "i", interbranchPayable: "p",
  }, 5.001), /gain account/);
  assert.throws(() => transferValue(1, 0), /greater than zero/);
});
