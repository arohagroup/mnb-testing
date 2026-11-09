import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import express from "express";
import { pool } from "@workspace/db";
import operations from "../src/routes/operations";
import procurement from "../src/routes/procurement";
import entries from "../src/routes/procurement-entries";
import { requireModulePermission, enforceBranchScope } from "../src/middlewares/authorization";
import { postInventoryMovement } from "../src/lib/inventory-posting";
import { prepareStockTransferDraftLines } from "../src/lib/stock-transfer-posting";
import { supplierPayableReport } from "../src/lib/supplier-payables";

test("catalog migration, purchasing, two outlet receipts and invoice matching are isolated and preserve history", { timeout: 240000 }, async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  let depth = 0;
  const query = async (text: any, params?: any[]) => {
    const command = (typeof text === "string" ? text : text.text).trim().toUpperCase();
    if (command === "BEGIN") return client.query(`SAVEPOINT catalog_test_${++depth}`);
    if (command === "COMMIT") return client.query(`RELEASE SAVEPOINT catalog_test_${depth--}`);
    if (command === "ROLLBACK") {
      const name = `catalog_test_${depth--}`;
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      return client.query(`RELEASE SAVEPOINT ${name}`);
    }
    return client.query(text, params);
  };
  let server: ReturnType<express.Express["listen"]> | undefined;
  let errorDetail = "";
  let staff: any = { id: "CATALOG-TEST", name: "Catalog tester", role: "Super Admin", branch: "All Branches",
    outlets: ["Hoora", "Riffa", "Budaiya"], permissions: { inventory: true, procurement: true, finance: true }, moduleAccess: null };
  try {
    await client.query("BEGIN");
    const publicBefore = (await client.query(`SELECT (SELECT count(*) FROM public.inventory_items) AS stocks,
      (SELECT count(*) FROM public.journal_entries) AS journals`)).rows[0];
    for (const table of ["inventory_items", "purchase_orders", "purchase_order_lines", "goods_receiving", "goods_receiving_returns",
      "purchase_entries", "inventory_transactions", "inventory_item_unit_conversions", "accounts", "journal_entries",
      "finance_posting_events", "approvals", "vendor_payments", "purchase_returns",
      "opening_balance_batches", "opening_balance_lines", "opening_balance_settlements"]) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`);
    }
    // LIKE copies serial defaults pointing at public sequences. Replace every
    // copied serial default; nextval is NOT undone by transaction rollback.
    for (const table of ["purchase_order_lines", "goods_receiving", "goods_receiving_returns", "purchase_entries"]) {
      await client.query(`CREATE TEMP SEQUENCE ${table}_test_seq`);
      await client.query(`ALTER TABLE ${table} ALTER COLUMN id SET DEFAULT nextval('${table}_test_seq')`);
    }
    await client.query("CREATE TEMP TABLE branches(name text PRIMARY KEY,status text)");
    await client.query("CREATE TEMP TABLE vendors(id text PRIMARY KEY,name text,status text)");
    await client.query("CREATE TEMP TABLE company_settings(key text PRIMARY KEY,value jsonb)");
    await client.query("CREATE TEMP TABLE tax_settings(section text PRIMARY KEY,data jsonb)");
    await client.query("INSERT INTO branches VALUES ('Hoora','Active'),('Riffa','Active'),('Budaiya','Active')");
    await client.query("INSERT INTO vendors VALUES ('V-TEST','Test supplier','Active')");
    await client.query(`INSERT INTO tax_settings VALUES ('vat','{"vatRegistered":true,"vatRate":10}')`);
    for (const [id, item, branch, unit] of [
      ["LEG-H", "Legacy rice", "Hoora", "kg"], ["LEG-R", "Legacy rice", "Riffa", "kg"],
      ["AMB-1", "Ambiguous salt", "Hoora", "kg"], ["AMB-2", "Ambiguous salt", "Hoora", "kg"],
      ["UNIT-H", "Legacy oil", "Hoora", "L"], ["UNIT-R", "Legacy oil", "Riffa", "Car"],
    ]) await client.query(`INSERT INTO inventory_items(id,item,category,unit,location,current_stock,min_stock,unit_cost,status)
      VALUES($1,$2,'Dry Goods',$3,$4,'7','2',3,'OK')`, [id, item, unit, branch]);
    const legacyBefore = (await client.query("SELECT id,item,category,unit,location,current_stock,min_stock,unit_cost,status FROM inventory_items ORDER BY id")).rows;
    const migration = readFileSync(process.env.INVENTORY_CATALOG_MIGRATION!, "utf8")
      .replace("CREATE TABLE IF NOT EXISTS inventory_catalog", "CREATE TEMP TABLE IF NOT EXISTS inventory_catalog");
    await client.query(migration);
    await client.query(migration);
    assert.deepEqual((await client.query("SELECT id,item,category,unit,location,current_stock,min_stock,unit_cost,status FROM inventory_items ORDER BY id")).rows, legacyBefore);
    assert.equal((await client.query("SELECT * FROM inventory_catalog")).rows.length, 1);
    assert.equal((await client.query("SELECT * FROM inventory_items WHERE catalog_id IS NULL")).rows.length, 4);
    for (const [id, type] of [["inventory", "Assets"], ["grni", "Liabilities"], ["ap", "Liabilities"], ["vat", "Assets"]]) {
      await client.query(`INSERT INTO accounts(id,code,name,type,status,branch,balance,created_date)
        VALUES($1,$1,$1,$2,'Active','All Branches',0,'2026-11-01')`, [id, type]);
    }
    const mapping = { grniClearing: "grni", accountsPayable: "ap", vatInputControl: "vat",
      inventoryAsset: "inventory", ingredientInventoryAsset: "inventory", purchaseCategoryAccounts: { "Dry Goods": "inventory" } };
    await client.query("INSERT INTO company_settings VALUES('finance_account_mappings',$1)", [JSON.stringify({ ...mapping,
      branchMappings: { Hoora: mapping, Riffa: mapping, Budaiya: mapping } })]);
    pool.query = query as any;
    pool.connect = (async () => ({ query, release() {} })) as any;
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.staff = staff;
      req.log = { error: (value: any) => { errorDetail = value.err?.message || ""; }, info() {}, warn() {} };
      next();
    });
    app.use(requireModulePermission, enforceBranchScope, operations, procurement, entries);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const address = server.address() as { port: number };
    const request = async (path: string, method = "GET", data?: any, expected = 200): Promise<any> => {
      errorDetail = "";
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        method, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
      });
      const result = response.status === 204 ? {} : await response.json();
      assert.equal(response.status, expected, JSON.stringify({ path, result, errorDetail }));
      return result;
    };
    const catalog = await request("/inventory/catalog", "POST", { item: "TEST Rice", category: "Dry Goods", unit: "kg" }, 201);
    assert.equal(catalog.stockCount, 0);
    assert.equal((await query("SELECT * FROM inventory_items WHERE catalog_id=$1", [catalog.id])).rows.length, 0);
    await request("/inventory/catalog", "POST", { item: "TEST Rice", category: "Dry Goods", unit: "kg" }, 409);
    await request("/inventory/catalog", "POST", { item: "Bad stock", category: "Dry Goods", unit: "kg", location: "Hoora", currentStock: 7 }, 400);
    await request("/inventory/catalog", "POST", { item: "Ambiguous salt", category: "Dry Goods", unit: "kg" }, 409);
    const unused = await request("/inventory/catalog", "POST", { item: "Unused", category: "Dry Goods", unit: "kg" }, 201);
    await request(`/inventory/catalog/${unused.id}`, "PATCH", { item: "Unused renamed", category: "Dry Goods", unit: "L" });
    await request(`/inventory/catalog/${unused.id}`, "DELETE", undefined, 204);
    const order = async (branch: string, qty: number, unitPrice: number) => {
      const po = await request("/purchase-orders", "POST", { branch, vendorId: "V-TEST", vatRate: 10,
        lines: [{ catalogItemId: catalog.id, item: catalog.item, unit: "kg", qty, unitPrice }] }, 201);
      assert.equal(po.lines[0].catalogId, catalog.id);
      // Approval is an existing workflow, not changed by the catalog.
      await query("UPDATE purchase_orders SET status='Approved' WHERE id=$1", [po.id]);
      return po;
    };
    const hoora = await order("Hoora", 10, 2);
    const riffa = await order("Riffa", 4, 5);
    assert((await query("SELECT current_stock FROM inventory_items WHERE catalog_id=$1", [catalog.id])).rows.every(row => Number(row.current_stock) === 0));
    assert.equal((await query("SELECT * FROM journal_entries")).rows.length, 0);
    await request(`/inventory/catalog/${catalog.id}`, "DELETE", undefined, 409);
    await request(`/inventory/catalog/${catalog.id}`, "PATCH", { item: "Renamed", category: "Dry Goods", unit: "kg" }, 409);
    const receiptInput = (po: any, qty: number, cost: number) => ({
      vendor: "Test supplier", branch: po.branch, poRef: po.no, accountId: "inventory", vatRate: 10,
      lines: [{ catalogItemId: catalog.id, item: catalog.item, orderedQty: qty, receivedQty: qty, unit: "kg", unitCost: cost }],
      postImmediately: true,
    });
    await request("/goods-receiving", "POST", { ...receiptInput(hoora, 10, 2), branch: "Riffa" }, 400);
    const grnH = await request("/goods-receiving", "POST", receiptInput(hoora, 10, 2), 201);
    const grnR = await request("/goods-receiving", "POST", receiptInput(riffa, 4, 5), 201);
    assert.equal(grnH.status, "Posted"); assert.equal(grnR.status, "Posted");
    await request("/goods-receiving", "POST", receiptInput(hoora, 1, 2), 409);
    const stocks = (await query("SELECT * FROM inventory_items WHERE catalog_id=$1 ORDER BY location", [catalog.id])).rows;
    assert.deepEqual(stocks.map(row => [row.location, Number(row.current_stock), Number(row.unit_cost)]), [["Hoora", 10, 2], ["Riffa", 4, 5]]);
    assert.equal((await query("SELECT balance FROM accounts WHERE id='grni'")).rows[0].balance, "40.000");
    const invoice = async (grn: any, quantity: number, price: number) => {
      const saved = await request("/purchase-entries", "POST", {
        vendor: "Test supplier", item: catalog.item, category: "Dry Goods", quantity, unitPrice: price, vat: 10,
        goodsReceiptId: Number(grn.id), invoiceNo: `TEST-INV-${grn.id}`,
      }, 201);
      await request(`/purchase-entries/${saved.id}/status`, "PATCH", { status: "Approved" });
      const posted = await request(`/purchase-entries/${saved.id}/status`, "PATCH", { status: "Received" });
      assert.equal(posted.financePosting.status, "Posted");
    };
    await invoice(grnH, 10, 2); await invoice(grnR, 4, 5);
    assert.deepEqual((await query("SELECT * FROM inventory_items WHERE catalog_id=$1 ORDER BY location", [catalog.id])).rows, stocks);
    assert.equal(Number((await query("SELECT balance FROM accounts WHERE id='grni'")).rows[0].balance), 0);
    const ap = await supplierPayableReport({ query }, () => true, true);
    assert.equal(ap.reconciliation.documentBalance, 44);
    assert.equal(ap.reconciliation.ledgerBalance, 44);
    assert.equal(ap.reconciliation.reconciled, true);
    assert.equal((await query("SELECT * FROM inventory_transactions WHERE source_type='purchase_entry'")).rows.length, 0);
    await request("/goods-receiving", "POST", { vendor: "Test supplier", branch: "Hoora", accountId: "inventory", vatRate: 10,
      postImmediately: true, lines: [{ catalogItemId: catalog.id, item: catalog.item, orderedQty: 0, receivedQty: 2, unit: "kg", unitCost: 4 }] }, 201);
    const weighted = (await query("SELECT current_stock,unit_cost FROM inventory_items WHERE catalog_id=$1 AND location='Hoora'", [catalog.id])).rows[0];
    assert.equal(Number(weighted.current_stock), 12);
    assert.equal(Number(weighted.unit_cost), 2.333); // Existing BHD stock-cost precision.
    const hStock = stocks.find(row => row.location === "Hoora");
    const prepared = await prepareStockTransferDraftLines({ query }, "Hoora", "Budaiya", [{ itemId: hStock.id, qty: 2 }]);
    const target = (await query("SELECT * FROM inventory_items WHERE id=$1", [prepared[0].destinationItemId])).rows[0];
    assert.equal(target.catalog_id, catalog.id); assert.equal(Number(target.current_stock), 0);
    // Real branch-scoped stock consumers still resolve one record per outlet.
    const movement = await postInventoryMovement({ query }, { sourceType: "pos_order", sourceId: "TEST-POS", eventType: "used",
      branch: "Hoora", requireAllLinesPosted: true, lines: [{ itemName: catalog.item, quantity: -2, unit: "kg" }] });
    assert.equal(movement[0].inventory_item_id, hStock.id);
    assert.equal(Number((await query("SELECT current_stock FROM inventory_items WHERE id=$1", [hStock.id])).rows[0].current_stock), 10);
    assert.equal(Number((await query("SELECT current_stock FROM inventory_items WHERE catalog_id=$1 AND location='Riffa'", [catalog.id])).rows[0].current_stock), 4);
    const blocked = await postInventoryMovement({ query }, { sourceType: "pos_order", sourceId: "TEST-INSUFFICIENT", eventType: "used",
      branch: "Hoora", lines: [{ itemName: catalog.item, quantity: -100, unit: "kg" }] });
    assert.equal(blocked[0].status, "NeedsReview");
    // Direct receipts allocate zero stock in Draft; each outlet may then
    // configure a different package size, minimum and valuation independently.
    const oil = await request("/inventory/catalog", "POST", { item: "TEST package oil", category: "Dry Goods", unit: "L" }, 201);
    for (const [branch, qty, cost, factor, minimum] of [
      ["Hoora", 30, 2, 15, 1], ["Riffa", 40, 3, 20, 5],
    ] as const) {
      const draft = await request("/goods-receiving", "POST", {
        vendor: "Test supplier", branch, accountId: "inventory", vatRate: 10,
        lines: [{ catalogItemId: oil.id, item: oil.item, orderedQty: 0, receivedQty: qty, unit: "L", unitCost: cost }],
      }, 201);
      assert.equal(draft.status, "Draft");
      const stock = (await query("SELECT * FROM inventory_items WHERE catalog_id=$1 AND location=$2", [oil.id, branch])).rows[0];
      assert.equal(Number(stock.current_stock), 0);
      await request(`/inventory-items/${stock.id}`, "PATCH", { unit: "Car", carFactorLiters: factor });
      await request(`/inventory-items/${stock.id}`, "PATCH", { minStock: minimum });
      await request(`/goods-receiving/${draft.id}/status`, "PATCH", { status: "Verified" });
      const posted = await request(`/goods-receiving/${draft.id}/status`, "PATCH", { status: "Posted" });
      assert.equal(posted.inventoryStatus, "Posted");
      const after = (await query("SELECT * FROM inventory_items WHERE id=$1", [stock.id])).rows[0];
      assert.equal(Number(after.current_stock), 2);
      assert.equal(Number(after.min_stock), minimum);
      assert.equal(Number(after.unit_cost), factor * cost);
      const used = await postInventoryMovement({ query }, { sourceType: "pos_order", sourceId: `TEST-OIL-${branch}`, eventType: "consumed",
        branch, lines: [{ itemName: oil.item, quantity: -factor, unit: "L" }] });
      assert.equal(used[0].status, "Posted");
      assert.equal(Number((await query("SELECT current_stock FROM inventory_items WHERE id=$1", [stock.id])).rows[0].current_stock), 1);
    }
    const oilSource = (await query("SELECT id FROM inventory_items WHERE catalog_id=$1 AND location='Hoora'", [oil.id])).rows[0];
    const oilTransfer = await prepareStockTransferDraftLines({ query }, "Hoora", "Riffa", [{ itemId: oilSource.id, qty: 1 }]);
    assert(Math.abs(oilTransfer[0].destinationUnitFactor - 0.75) < 0.00001);
    assert.deepEqual((await query("SELECT id,item,category,unit,location,current_stock,min_stock,unit_cost,status FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id",
      [legacyBefore.map(row => row.id)])).rows, legacyBefore);
    staff = { ...staff, role: "Accountant", branch: "Hoora", outlets: ["Hoora"], permissions: { inventory: true, procurement: true } };
    const scoped = await request("/inventory/catalog");
    assert(scoped.items.some((row: any) => row.id === catalog.id));
    assert(scoped.needsReview.every((row: any) => row.location === "Hoora"));
    // Single-outlet middleware must not inject a branch into shared creation.
    await request("/inventory/catalog", "POST", { item: "TEST Scoped catalog", category: "Dry Goods", unit: "kg" }, 201);
    await request("/purchase-orders", "POST", { branch: "Riffa", vendorId: "V-TEST", lines: [{ item: catalog.item, qty: 1, unit: "kg", unitPrice: 2 }] }, 403);
    assert.deepEqual((await client.query(`SELECT (SELECT count(*) FROM public.inventory_items) AS stocks,
      (SELECT count(*) FROM public.journal_entries) AS journals`)).rows[0], publicBefore);
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    pool.query = originalQuery; pool.connect = originalConnect;
    await client.query("ROLLBACK").catch(() => {});
    client.release(); await pool.end();
  }
});
