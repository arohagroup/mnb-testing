import assert from "node:assert/strict";
import express from "express";
import { test } from "node:test";
import router from "../../src/routes/procurement";
import { state } from "./purchase-order-vat-db";
import { purchaseOrderNet, purchaseOrderVatSummary, resolvePurchaseOrderVatRate } from "../../src/lib/purchase-order-vat";

test("PO VAT persists through create/read/update without changing net value or posting finance", async () => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => { req.staff = { role: "Super Admin" }; next(); });
  app.use(router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${(server.address() as any).port}`;
  const call = async (path: string, method = "GET", body?: any) => {
    const response = await fetch(`${origin}${path}`, {
      method, headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const lines = [{ item: "Spices", qty: 5, unit: "kg", unitPrice: 10 }];
  const context = { vendorId: "v1", branch: "Isa Town" };
  try {
    const saved = await call("/purchase-orders", "POST", {
      ...context, vendorName: "Spoofed supplier", status: "Received", lines, total: 9999,
    });
    assert.equal(saved.status, 201);
    const id = saved.body.id;
    assert.equal(saved.body.vendorName, "ABC Spice Supplier");
    assert.equal(saved.body.branch, "Isa Town");
    assert.equal(saved.body.status, "Draft");
    assert.equal((await call(`/purchase-orders/${id}/status`, "PATCH", { status: "Received" })).status, 409);
    assert.equal(saved.body.total, "50");
    assert.equal(saved.body.vatRate, 10);
    assert.equal(saved.body.estimatedVat, 5);
    assert.equal(saved.body.estimatedGrossTotal, 55);
    assert.match(saved.body.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await call(`/purchase-orders/${id}`)).body.estimatedGrossTotal, 55);
    assert.equal((await call("/purchase-orders")).body[0].vatRate, 10);

    const changed = await call(`/purchase-orders/${id}`, "PUT", { lines: [{ ...lines[0], qty: 4 }] });
    assert.equal(changed.body.total, "40");
    assert.equal(changed.body.vatRate, 10, "Omitting the rate must retain the saved estimate");
    assert.equal(changed.body.estimatedGrossTotal, 44);
    const rateOnly = await call(`/purchase-orders/${id}`, "PUT", { vatRate: 5, total: 9000 });
    assert.equal(rateOnly.body.total, "40");
    assert.equal(rateOnly.body.estimatedVat, 2);

    state.failLines = true;
    const failed = await call(`/purchase-orders/${id}`, "PUT", { vatRate: 10, lines });
    assert.equal(failed.status, 500);
    state.failLines = false;
    const restored = (await call(`/purchase-orders/${id}`)).body;
    assert.equal(restored.total, "40");
    assert.equal(restored.vatRate, 5);
    assert.equal(restored.lines[0].qty, "4");

    assert.equal((await call("/purchase-orders", "POST", { ...context, lines, vatRate: -1 })).status, 400);
    assert.equal((await call("/purchase-orders", "POST", { ...context, lines, vatRate: true })).status, 400);
    assert.equal((await call("/purchase-orders", "POST", { ...context, lines: [{ ...lines[0], qty: -2 }] })).status, 400);
    assert.equal((await call("/purchase-orders", "POST", { ...context, branch: "ABC Spice Supplier", lines })).status, 400);
    assert.equal((await call("/purchase-orders", "POST", { ...context, branch: "Central Kitchen", lines })).status, 400);
    state.vat = { vatRegistered: false, vatRate: 0 };
    assert.equal((await call("/purchase-orders", "POST", { ...context, lines, vatRate: 10 })).status, 400);
    assert.equal((await call(`/purchase-orders/${id}`, "PUT", { vatRate: 0 })).body.estimatedVat, 0);
    state.orders.push({ id: "old", no: "OLD-PO", total: "100", vatRate: null });
    const legacy = (await call("/purchase-orders/old")).body;
    assert.equal(legacy.total, "100");
    assert.equal(legacy.estimatedVat, null);
    assert.equal(legacy.estimatedGrossTotal, null);
    assert.ok(!state.queries.some(sql => /journal|INSERT|UPDATE|finance_posting_events/i.test(sql)),
      "A PO VAT estimate must not produce accounting activity");
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("PO estimates support configured fractional rates and BHD rounding", async () => {
  const client = { query: async () => ({ rows: [{ data: { vatRegistered: true, vatRate: 7.5 } }] }) };
  assert.equal(await resolvePurchaseOrderVatRate(client), 7.5);
  assert.deepEqual(purchaseOrderVatSummary({ total: "12.345", vatRate: "7.5" }),
    { vatRate: 7.5, estimatedVat: 0.926, estimatedGrossTotal: 13.271 });
  assert.equal(purchaseOrderNet([{ qty: 1, unitPrice: 0.1236 }, { qty: 1, unitPrice: 0.1236 }]), 0.248,
    "The header must equal the sum of the stored three-decimal line totals");
});
