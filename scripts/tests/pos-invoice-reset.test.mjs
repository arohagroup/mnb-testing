import { test } from "node:test";
import assert from "node:assert/strict";
import { milli, decimal, journalMovement, references } from "../lib/pos-invoice-reset.mjs";

test("money arithmetic preserves exact three-decimal values and negative signs", () => {
  assert.equal(decimal(milli("1380.752") - milli("1380.751")), "0.001");
  assert.equal(decimal(milli("-55.500")), "-55.500");
  assert.throws(() => milli("1.0001"));
});

test("removing posted sales and cost journals reverses their original normal-side movements", () => {
  const accounts = [
    { id: "cash", type: "Assets" }, { id: "sales", type: "Revenue" },
    { id: "vat", type: "Liabilities" }, { id: "cost", type: "Cost of Goods Sold" },
    { id: "stock", type: "Assets" },
  ];
  const journals = [
    { no: "sale", status: "Posted", lines: [
      { accountId: "cash", debit: 60.5 }, { accountId: "sales", credit: 55 },
      { accountId: "vat", credit: 5.5 },
    ] },
    { no: "cost", status: "Posted", lines: [
      { accountId: "cost", debit: 11.125 }, { accountId: "stock", credit: 11.125 },
    ] },
  ];
  const movement = journalMovement(journals, accounts);
  assert.equal(decimal(movement.get("cash")), "60.500");
  assert.equal(decimal(movement.get("sales")), "55.000");
  assert.equal(decimal(movement.get("stock")), "-11.125");
  assert.equal(decimal(milli("100") - movement.get("stock")), "111.125");
  assert.throws(() => journalMovement([{ ...journals[0], status: "Approved" }], accounts));
  assert.throws(() => journalMovement([{ no: "bad", status: "Posted",
    lines: [{ accountId: "cash", debit: 1 }] }], accounts));
  assert.throws(() => journalMovement(journals, []));
});

test("reference checks find nested, serialized, and source-qualified IDs without partial matches", () => {
  const keys = new Set(["sale-one", "journal-two"]);
  const value = { source: "pos_order:sale-one:served", history: '[{"id":"journal-two"}]',
    unrelated: "sale-one-extra" };
  assert.deepEqual([...references(value, keys)].sort(), ["journal-two", "sale-one"]);
  assert.equal(references("sale-one-extra", keys).size, 0);
});
