import assert from "node:assert/strict";
import test from "node:test";
import { postInventoryMovement, type InventoryPostingClient } from "../../src/lib/inventory-posting";

class FakeInventoryClient implements InventoryPostingClient {
  calls: { sql: string; values: any[] }[] = [];
  items: any[] = [];
  conversions: any[] = [];
  conversionTableMissing = true;
  existing: any[] = [];
  updated: any[] = [];
  saved: any[] = [];

  async query(sql: string, values: any[] = []) {
    this.calls.push({ sql, values });
    const normalized = sql.trim().replace(/\s+/g, " ");
    if (normalized.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (normalized.startsWith("SELECT * FROM inventory_transactions")) return { rows: this.existing };
    if (normalized.startsWith("SELECT * FROM inventory_items")) return { rows: this.items };
    if (normalized.startsWith("SELECT id,item_key,inventory_unit_key,receiving_unit_key,branch_key,factor")) {
      if (this.conversionTableMissing) throw Object.assign(new Error("missing table"), { code: "42P01" });
      return { rows: this.conversions };
    }
    if (normalized.startsWith("UPDATE inventory_items")) {
      for (let index = 0; index < values.length; index += 3) {
        this.updated.push({ id: values[index], current_stock: values[index + 1], status: values[index + 2] });
      }
      return { rows: [] };
    }
    if (normalized.startsWith("INSERT INTO inventory_transactions")) {
      for (let index = 0; index < values.length; index += 14) {
        const row = {
          id: values[index],
          source_type: values[index + 1],
          source_id: values[index + 2],
          event_type: values[index + 3],
          line_no: values[index + 4],
          item_name: values[index + 5],
          branch: values[index + 6],
          quantity: values[index + 7],
          unit: values[index + 8],
          unit_cost: values[index + 9],
          inventory_item_id: values[index + 10],
          status: values[index + 11],
          reason: values[index + 12],
          created_by: values[index + 13],
        };
        this.saved.push(row);
      }
      return { rows: this.saved };
    }
    throw new Error(`Unexpected query: ${normalized}`);
  }
}

const item = (id: string, name: string, stock = "0") => ({
  id, item: name, location: "Hoora", current_stock: stock, min_stock: "1",
  unit: "kg", unit_cost: "1.200",
});
const request = (lines: { itemName: string; inventoryItemId?: string; quantity: number; unit?: string; unitCost?: number }[]) => ({
  sourceType: "stock_adjustment",
  sourceId: "adjustment-test",
  eventType: "posted",
  branch: "Hoora",
  lines,
});

test("posts a multi-line event with a fixed number of database calls and preserves cumulative stock", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("rice", "Rice")];

  const results = await postInventoryMovement(client, request([
    { itemName: "Rice", quantity: 2, unit: "kg", unitCost: 1.2 },
    { itemName: "Rice", quantity: 3, unit: "kg", unitCost: 1.2 },
  ]));

  assert.deepEqual(results.map(row => row.status), ["Posted", "Posted"]);
  assert.equal(client.calls.length, 5);
  assert.deepEqual(client.updated, [{ id: "rice", current_stock: "5.000", status: "OK" }]);
  assert.deepEqual(client.saved.map(row => row.line_no), [0, 1]);
});

test("sends ambiguous inventory-name matches to review without changing stock", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("tea-1", "Tea"), item("tea-2", "Tea")];

  const [result] = await postInventoryMovement(client, request([
    { itemName: "Tea", quantity: 1, unit: "kg", unitCost: 1.2 },
  ]));

  assert.equal(result.status, "NeedsReview");
  assert.match(result.reason, /Multiple inventory items named "Tea"/);
  assert.equal(client.updated.length, 0);
});

test("does not reapply an already-posted line", async () => {
  const client = new FakeInventoryClient();
  const alreadyPosted = { line_no: 0, status: "Posted", id: "existing-event" };
  client.existing = [alreadyPosted];

  const [result] = await postInventoryMovement(client, request([
    { itemName: "Rice", quantity: 2, unit: "kg", unitCost: 1.2 },
  ]));

  assert.equal(result, alreadyPosted);
  assert.equal(client.calls.length, 2);
  assert.equal(client.updated.length, 0);
  assert.equal(client.saved.length, 0);
});

test("retries a NeedsReview GRN line after the separate inventory item exists exactly once", async () => {
  const client = new FakeInventoryClient();
  const spices = item("spices-isa", "Spices", "0");
  spices.location = "Isa Town";
  spices.min_stock = "0";
  client.items = [spices];
  client.existing = [{ id: "grn-event", line_no: 0, status: "NeedsReview" }];
  const grnRequest = {
    ...request([{ itemName: "Spices", quantity: 5, unit: "kg", unitCost: 11 }]),
    sourceType: "goods_receiving",
    sourceId: "grn-2026-001",
    branch: "Isa Town",
  };

  const [retried] = await postInventoryMovement(client, grnRequest);
  assert.equal(retried.status, "Posted");
  assert.deepEqual(client.updated, [{ id: "spices-isa", current_stock: "5.000", status: "OK" }]);
  assert.equal(client.saved.length, 1);

  client.existing = client.saved;
  const [repeated] = await postInventoryMovement(client, grnRequest);
  assert.equal(repeated, client.saved[0]);
  assert.equal(client.updated.length, 1);
  assert.equal(client.saved.length, 1);
});

for (const branch of ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"]) {
  test(`${branch}: applies its branch-specific package sizes and preserves the receipt factor for returns`, async () => {
    const client = new FakeInventoryClient();
    const cookingOil = { ...item(`oil-${branch}`, "Cooking Oil", "0"), unit: "l", location: branch };
    client.items = [cookingOil];
    client.conversionTableMissing = false;
    client.conversions = [
      {
        id: `oil-car-${branch}`,
        branch_key: branch.toLowerCase(),
        branch_name: branch,
        item_key: "cooking oil",
        inventory_unit_key: "l",
        receiving_unit_key: "car",
        factor: "12.000000",
      },
      {
        id: `oil-drum-${branch}`,
        branch_key: branch.toLowerCase(),
        branch_name: branch,
        item_key: "cooking oil",
        inventory_unit_key: "l",
        receiving_unit_key: "drum",
        factor: "16.000000",
      },
    ];

    const receipts = await postInventoryMovement(client, {
      ...request([
        { itemName: "Cooking Oil", quantity: 2, unit: "Car", unitCost: 24, sourceLineIndex: 0 },
        { itemName: "Cooking Oil", quantity: 1, unit: "Drum", unitCost: 30, sourceLineIndex: 1 },
      ]),
      sourceType: "goods_receiving",
      sourceId: `grn-package-${branch}`,
      branch,
      requireAllLinesPosted: true,
    });

    assert.deepEqual(receipts.map(receipt => receipt.status), ["Posted", "Posted"]);
    assert.equal(receipts[0].sourceLineIndex, 0);
    assert.deepEqual(receipts[0].stockUnitConversion, {
      factor: 12,
      sourceUnit: "Car",
      inventoryUnit: "l",
      mappingId: `oil-car-${branch}`,
    });
    assert.deepEqual(client.updated, [{ id: `oil-${branch}`, current_stock: "40.000", status: "OK" }]);
    assert.equal(client.saved[0].quantity, 24);
    assert.equal(client.saved[0].unit, "l");
    assert.equal(client.saved[0].unit_cost, 2);
    assert.equal(client.saved[1].quantity, 16);
    assert.equal(client.saved[1].unit, "l");
    assert.equal(client.saved[1].unit_cost, 1.875);

    cookingOil.current_stock = "40";
    const [returned] = await postInventoryMovement(client, {
      ...request([{
        itemName: "Cooking Oil",
        quantity: -1,
        unit: "Car",
        unitCost: 24,
        unitConversionFactor: 12,
        unitConversionSourceUnit: "Car",
        unitConversionInventoryUnit: "l",
        unitConversionMappingId: `oil-car-${branch}`,
      }]),
      sourceType: "goods_receiving_return",
      sourceId: `grnr-package-${branch}`,
      branch,
    });
    assert.equal(returned.status, "Posted");
    assert.deepEqual(client.updated[1], { id: `oil-${branch}`, current_stock: "28.000", status: "OK" });
    assert.equal(client.saved[2].quantity, -12);
    assert.equal(client.saved[2].unit, "l");
    assert.equal(client.saved[2].unit_cost, 2);
  });
}

test("converts POS recipe liters to the branch's Car stock unit", async () => {
  const client = new FakeInventoryClient();
  client.items = [{ ...item("oil-hoora", "Cooking Oil", "2"), unit: "Car", unit_cost: "108.000" }];
  client.conversionTableMissing = false;
  client.conversions = [{
    id: "oil-car-per-liter-hoora",
    branch_key: "hoora",
    branch_name: "Hoora",
    item_key: "cooking oil",
    inventory_unit_key: "car",
    inventory_unit: "Car",
    receiving_unit_key: "l",
    receiving_unit: "l",
    factor: "0.062500",
  }];

  const [result] = await postInventoryMovement(client, {
    ...request([{ itemName: "Cooking Oil", quantity: -1, unit: "l" }]),
    sourceType: "pos_order",
    sourceId: "pos-car-unit",
  });

  assert.equal(result.status, "Posted");
  assert.deepEqual(client.updated, [{ id: "oil-hoora", current_stock: "1.937", status: "OK" }]);
  assert.equal(client.saved[0].quantity, -0.063);
  assert.equal(client.saved[0].unit, "Car");
  assert.equal(client.saved[0].unit_cost, 108);
});

test("rebases an old GRN return snapshot to the branch's current stock unit", async () => {
  const client = new FakeInventoryClient();
  client.items = [{ ...item("oil-hoora", "Cooking Oil", "2"), unit: "Car", unit_cost: "108.000" }];
  client.conversionTableMissing = false;
  client.conversions = [{
    id: "oil-car-per-liter-hoora",
    branch_key: "hoora",
    branch_name: "Hoora",
    item_key: "cooking oil",
    inventory_unit_key: "car",
    inventory_unit: "Car",
    receiving_unit_key: "l",
    receiving_unit: "l",
    factor: "0.062500",
  }];

  const [returned] = await postInventoryMovement(client, {
    ...request([{
      itemName: "Cooking Oil",
      quantity: -1,
      unit: "Car",
      unitCost: 24,
      unitConversionFactor: 12,
      unitConversionSourceUnit: "Car",
      unitConversionInventoryUnit: "l",
      unitConversionMappingId: "old-grn-factor",
    }]),
    sourceType: "goods_receiving_return",
    sourceId: "old-grn-return-after-unit-change",
  });

  assert.equal(returned.status, "Posted");
  assert.deepEqual(client.updated, [{ id: "oil-hoora", current_stock: "1.250", status: "OK" }]);
  assert.equal(client.saved[0].quantity, -0.75);
  assert.equal(client.saved[0].unit, "Car");
  assert.equal(client.saved[0].unit_cost, 32);
});

test("holds an unmapped GRN package unit without changing stock", async () => {
  const client = new FakeInventoryClient();
  client.items = [{ ...item("oil-hoora", "Cooking Oil", "0"), unit: "l" }];

  const [result] = await postInventoryMovement(client, {
    ...request([{ itemName: "Cooking Oil", quantity: 1, unit: "Car", unitCost: 24 }]),
    sourceType: "goods_receiving",
  });

  assert.equal(result.status, "NeedsReview");
  assert.match(result.reason, /Package conversion setup is not installed/);
  assert.deepEqual(client.updated, []);
});

test("does not use another branch's package factor", async () => {
  const client = new FakeInventoryClient();
  client.items = [{ ...item("oil-hoora", "Cooking Oil", "0"), unit: "l" }];
  client.conversionTableMissing = false;
  client.conversions = [{
    id: "oil-car-budaiya",
    branch_key: "budaiya",
    branch_name: "Budaiya",
    item_key: "cooking oil",
    inventory_unit_key: "l",
    receiving_unit_key: "car",
    factor: "12.000000",
  }];

  const [result] = await postInventoryMovement(client, {
    ...request([{ itemName: "Cooking Oil", quantity: 1, unit: "Car", unitCost: 24 }]),
    sourceType: "goods_receiving",
  });

  assert.equal(result.status, "NeedsReview");
  assert.match(result.reason, /this branch's package factor/);
  assert.deepEqual(client.updated, []);
});

test("a stable inventory item ID resolves a duplicate-name item without ambiguity", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("tea-1", "Tea", "4"), item("tea-2", "Tea", "7")];

  const [result] = await postInventoryMovement(client, {
    ...request([{ itemName: "Tea", inventoryItemId: "tea-2", quantity: -2, unit: "kg", unitCost: 1.2 }]),
    sourceType: "invoice_dispatch",
  });

  assert.equal(result.status, "Posted");
  assert.deepEqual(client.updated, [{ id: "tea-2", current_stock: "5.000", status: "OK" }]);
});

test("invoice dispatch cannot reduce stock below zero", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("rice", "Rice", "1")];

  const [result] = await postInventoryMovement(client, {
    ...request([{ itemName: "Rice", inventoryItemId: "rice", quantity: -2, unit: "kg", unitCost: 1.2 }]),
    sourceType: "invoice_dispatch",
  });

  assert.equal(result.status, "NeedsReview");
  assert.match(result.reason, /Insufficient stock/);
  assert.equal(client.updated.length, 0);
});

test("holds every POS ingredient line when any branch ingredient is unmapped", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("rice", "Basmati Rice", "10")];

  const [rice, bread] = await postInventoryMovement(client, {
    ...request([
      { itemName: "Basmati Rice", quantity: -0.2, unit: "kg" },
      { itemName: "Pita Bread", quantity: -1, unit: "pcs" },
    ]),
    sourceType: "pos_order",
    sourceId: "ORD-TEST",
    eventType: "served",
    requireAllLinesPosted: true,
  });

  assert.equal(rice.status, "NeedsReview");
  assert.match(rice.reason, /Full ingredient movement held/);
  assert.equal(bread.status, "NeedsReview");
  assert.match(bread.reason, /No inventory item named "Pita Bread"/);
  assert.equal(client.updated.length, 0);
});

test("posts all POS ingredient lines when every branch ingredient is resolvable", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("rice", "Basmati Rice", "10"), item("bread", "Pita Bread", "5")];

  const results = await postInventoryMovement(client, {
    ...request([
      { itemName: "Basmati Rice", quantity: -0.2, unit: "kg" },
      { itemName: "Pita Bread", quantity: -1, unit: "kg" },
    ]),
    sourceType: "pos_order",
    sourceId: "ORD-TEST",
    eventType: "served",
    requireAllLinesPosted: true,
  });

  assert.deepEqual(results.map(row => row.status), ["Posted", "Posted"]);
  assert.equal(client.updated.length, 2);
});

test("holds all POS ingredient lines when any mapped ingredient has insufficient stock", async () => {
  const client = new FakeInventoryClient();
  client.items = [item("rice", "Basmati Rice", "10"), item("bread", "Pita Bread", "0")];

  const [rice, bread] = await postInventoryMovement(client, {
    ...request([
      { itemName: "Basmati Rice", quantity: -0.2, unit: "kg" },
      { itemName: "Pita Bread", quantity: -1, unit: "kg" },
    ]),
    sourceType: "pos_order",
    sourceId: "ORD-TEST",
    eventType: "served",
    requireAllLinesPosted: true,
  });

  assert.equal(rice.status, "NeedsReview");
  assert.match(rice.reason, /Full ingredient movement held/);
  assert.equal(bread.status, "NeedsReview");
  assert.match(bread.reason, /Insufficient stock/);
  assert.equal(client.updated.length, 0);
});

for (const sourceType of ["wastage", "goods_receiving_return"]) {
  test(`${sourceType} cannot reduce stock below zero`, async () => {
    const client = new FakeInventoryClient();
    client.items = [item("rice", "Rice", "1")];
    const results = await postInventoryMovement(client, {
      ...request([{ itemName: "Rice", quantity: -2, unit: "kg", unitCost: 1.2 }]),
      sourceType,
    });
    assert.equal(results[0].status, "NeedsReview");
    assert.match(results[0].reason, /Insufficient stock/);
    assert.deepEqual(client.updated, []);
  });
}

for (const branch of ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"]) {
  test(`${branch}: mapped POS ingredients deduct together at the selected outlet`, async () => {
    const client = new FakeInventoryClient();
    client.items = [
      { ...item("rice", "Rice", "15"), location: branch },
      { ...item("chicken", "Chicken", "15"), location: branch },
    ];
    const results = await postInventoryMovement(client, {
      ...request([{ itemName: "Rice", quantity: -0.06, unit: "kg" }, { itemName: "Chicken", quantity: -0.05, unit: "kg" }]),
      sourceType: "pos_order", branch, requireAllLinesPosted: true,
    });
    assert.deepEqual(results.map(row => row.status), ["Posted", "Posted"]);
    assert.deepEqual(client.updated.map(row => row.current_stock), ["14.940", "14.950"]);
    assert.ok(client.calls.some(call => call.values.includes(branch)));
  });
}
