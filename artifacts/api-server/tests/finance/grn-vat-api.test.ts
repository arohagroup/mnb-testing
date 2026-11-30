import assert from "node:assert/strict";
import express from "express";
import { after, test } from "node:test";
import procurementRouter from "../../src/routes/procurement-entries";
import { setFinanceTestQueryHandler } from "./finance-test-db";

test("GRN VAT is saved as an estimate and rejected when VAT registration is off", async () => {
  let vatSettings: Record<string, unknown> = { vatRegistered: true, vatRate: 10 };
  const insertedRates: number[] = [];
  let nextId = 1;

  setFinanceTestQueryHandler(async (sql, params = []) => {
    if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim())) return { rows: [] } as any;
    if (sql.includes("FROM inventory_catalog")) return { rows: [] } as any;
    if (sql.includes("FROM inventory_items")) return { rows: [{ id: "INV-H", item: "Rice", location: "Hoora", catalog_id: null }] } as any;
    if (sql.includes("SELECT * FROM purchase_orders")) return { rows: [{
      id: params[0], no: params[0], branch: "Hoora", vendor_name: "Test Vendor", status: "Approved",
    }] } as any;
    if (sql.includes("FROM purchase_order_lines")) return { rows: [{ item: "Rice", qty: 5, unit: "kg", unit_price: 10 }] } as any;
    if (sql.includes("SELECT lines FROM goods_receiving")) return { rows: [] } as any;
    if (/SELECT \* FROM accounts/.test(sql)) {
      return { rows: [{ id: "receipt-account", type: "Assets", status: "Active", branch: "Hoora", is_group_account: false }] } as any;
    }
    if (/SELECT id FROM vendors WHERE name=\$1 AND status='Active'/.test(sql)) {
      return { rows: [{ id: "vendor-1" }] } as any;
    }
    if (/SELECT data FROM tax_settings WHERE section=\$1/.test(sql)) {
      return { rows: [{ data: vatSettings }] } as any;
    }
    if (/SELECT vat_rate FROM purchase_orders WHERE no=\$1/.test(sql)) {
      return { rows: [{ vat_rate: params[0] === "PO-OLD" ? null : "7.5" }] } as any;
    }
    if (/SELECT no FROM goods_receiving ORDER BY id DESC LIMIT 1/.test(sql)) {
      return { rows: [] } as any;
    }
    if (/INSERT INTO goods_receiving/.test(sql)) {
      const lines = JSON.parse(String(params[7]));
      insertedRates.push(Number(lines[0].vatRate));
      return { rows: [{
        id: nextId++, no: params[0], date: params[1], po_ref: params[2], vendor: params[3],
        branch: params[4], account_id: params[5], status: params[6], lines, remarks: params[8], grni_flow: true,
      }] } as any;
    }
    throw new Error(`Unexpected query in GRN VAT test: ${sql}`);
  });

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.staff = { id: "test", name: "VAT test", role: "Super Admin", branch: "Hoora" };
    req.log = { error() {} };
    next();
  });
  app.use("/api", procurementRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const call = async (vatRate?: number, poRef?: string) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/goods-receiving`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vendor: "Test Vendor", branch: "Hoora",
        accountId: "receipt-account",
        poRef,
        ...(vatRate === undefined ? {} : { vatRate }),
        lines: [{ item: "Rice", orderedQty: 5, receivedQty: 5, unit: "kg", unitCost: 10 }],
      }),
    });
    return { status: response.status, body: await response.json() };
  };

  try {
    const defaultRate = await call();
    assert.equal(defaultRate.status, 201, JSON.stringify(defaultRate.body));
    assert.equal(defaultRate.body.lines[0].vatRate, 10);
    assert.equal(defaultRate.body.status, "Draft");

    const overriddenRate = await call(5);
    assert.equal(overriddenRate.status, 201);
    assert.equal(overriddenRate.body.lines[0].vatRate, 5);
    const inheritedRate = await call(undefined, "PO-TEST");
    assert.equal(inheritedRate.body.lines[0].vatRate, 7.5);
    const explicitZero = await call(0, "PO-TEST");
    assert.equal(explicitZero.body.lines[0].vatRate, 0);
    const legacyRate = await call(undefined, "PO-OLD");
    assert.equal(legacyRate.body.lines[0].vatRate, 10);

    vatSettings = { vatRegistered: false, vatRate: 0 };
    const unregisteredRate = await call(5);
    assert.equal(unregisteredRate.status, 400);
    assert.deepEqual(insertedRates, [10, 5, 7.5, 0, 10], "Invalid VAT must not save another GRN");
  } finally {
    setFinanceTestQueryHandler(async () => ({ rows: [] } as any));
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
});

after(() => setFinanceTestQueryHandler(async () => ({ rows: [] } as any)));
