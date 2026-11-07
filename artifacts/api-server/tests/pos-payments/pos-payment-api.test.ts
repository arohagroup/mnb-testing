import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import express from "express";
import operationsRouter from "../../src/routes/operations";
import { parseInventoryNumber } from "../../src/routes/operations";
import reportsRouter from "../../src/routes/reports";
import { buildPosOrderLines } from "../../src/lib/finance-posting";
import { calculatePosTax } from "../../src/lib/tax-calculations";
import {
  posPaymentTestState,
  resetPosPaymentTestState,
} from "./pos-payment-test-db";

const methods = [
  { id: "cash-id", name: "Cash", type: "cash", enabled: true },
  { id: "card-id", name: "Card terminal", type: "card", enabled: true },
  { id: "benefit-id", name: "BenefitPay", type: "benefit", enabled: true },
  { id: "online-id", name: "Online Payment", type: "online", enabled: true },
  { id: "corporate-id", name: "Corporate Account", type: "corporate", enabled: true },
  { id: "voucher-id", name: "Gift voucher", type: "voucher", enabled: true },
  { id: "apple-id", name: "Apple Pay", type: "apple_pay", enabled: true },
  { id: "crypto-id", name: "Crypto", type: "crypto", enabled: true },
  { id: "disabled-id", name: "Disabled method", type: "online", enabled: false },
];

test("POS tax uses each item's VAT class, discounts, service charge, and delivery exemption", () => {
  const settings = {
    vat: {
      vatRegistered: true,
      vatRate: 10,
      vatInclusive: false,
      applyVatToDelivery: false,
      applyVatToServiceCharge: true,
    },
    service: {
      serviceChargeEnabled: true,
      serviceChargeRate: 5,
      applyToTakeaway: true,
      applyToDelivery: false,
    },
  };
  const sale = calculatePosTax(settings, {
    items: [
      { itemId: "meal", name: "Meal", vatTreatment: "standard", category: "Food", quantity: 2, unitPrice: 11, lineTotal: 22 },
      { itemId: "drink", name: "Drink", vatTreatment: "zero", category: "Beverage", quantity: 1, unitPrice: 10, lineTotal: 10 },
    ],
    discountPercent: 10,
    orderType: "dine-in",
  });
  assert.equal(sale.subtotal, 32);
  assert.equal(sale.discount, 3.2);
  assert.equal(sale.itemVat, 1.98);
  assert.equal(sale.serviceCharge, 1.44);
  assert.equal(sale.serviceChargeVat, 0.144);
  assert.equal(sale.total, 32.364);

  const delivery = calculatePosTax(settings, {
    items: [{ itemId: "meal", name: "Meal", vatTreatment: "standard", category: "Food", quantity: 1, unitPrice: 10, lineTotal: 10 }],
    discountPercent: 0,
    orderType: "delivery",
  });
  assert.equal(delivery.itemVat, 0);
  assert.equal(delivery.serviceCharge, 0);
  assert.equal(delivery.total, 10);
});

test("POS tax rejects menu items without an explicit VAT class", () => {
  const settings = {
    vat: { vatRegistered: true, vatRate: 10, vatInclusive: false, applyVatToDelivery: true, applyVatToServiceCharge: false },
    service: { serviceChargeEnabled: false, serviceChargeRate: 0, applyToTakeaway: false, applyToDelivery: false },
  };
  assert.throws(() => calculatePosTax(settings, {
    items: [{ itemId: "meal", name: "Meal", vatTreatment: null as any, quantity: 1, unitPrice: 1 }],
    discountPercent: 0,
    orderType: "dine-in",
  }), /Choose Standard Rated or Zero Rated/);
});

const app = express();
app.use(express.json());
app.use("/api", operationsRouter);
app.use("/api", reportsRouter);

let server: ReturnType<typeof app.listen>;
let baseUrl = "";

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve()),
  );
});

async function createOrder(body: Record<string, unknown>) {
  return fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function updateOrderStatus(orderId: string, status: string) {
  return fetch(`${baseUrl}/api/orders/${encodeURIComponent(orderId)}/status`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

async function inventoryRequest(id: string | undefined, body: Record<string, unknown>) {
  return fetch(`${baseUrl}/api/inventory-items${id ? `/${encodeURIComponent(id)}` : ""}`, {
    method: id ? "PATCH" : "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("inventory inputs reject invalid quantities and costs before any write", async () => {
  for (const value of ["NaN", "Infinity", "-Infinity", -1, true, {}, ""]) {
    const response = await inventoryRequest(undefined, {
      item: "Bad test value", category: "Test", currentStock: value, minStock: 0,
      unit: "kg", location: "Hoora", unitCost: 1,
    });
    assert.equal(response.status, 400, `create must reject ${JSON.stringify(value)}`);
  }
  for (const [field, value] of [["currentStock", "NaN"], ["minStock", -1], ["unitCost", "Infinity"]] as const) {
    const response = await inventoryRequest("INV-TEST", { [field]: value });
    assert.equal(response.status, 400, `update must reject ${field}=${JSON.stringify(value)}`);
  }
  assert.deepEqual(parseInventoryNumber(undefined, "Current stock", 0), { ok: true, value: 0 });
  assert.deepEqual(parseInventoryNumber("0.125", "Current stock"), { ok: true, value: 0.125 });
  assert.equal(posPaymentTestState.orders.length, 0);
  assert.equal(posPaymentTestState.rollbacks, 0);
});

test("single card tender is saved and returned as order payment detail", async () => {
  resetPosPaymentTestState(methods);
  const response = await createOrder({
    location: "Hoora",
    tableNo: "Takeaway",
    amount: 1.500,
    status: "Served",
    paymentMode: "single",
    payments: [{ paymentMethodId: "card-id", amount: 1.500 }],
  });

  assert.equal(response.status, 201);
  const order = await response.json();
  assert.equal(order.amount, 1.5);
  assert.equal(order.payments.length, 1);
  assert.equal(order.payments[0].method_name, "Card terminal");
  assert.equal(order.payments[0].amount, 1.5);
  assert.equal(order.payments[0].tendered_amount, 1.5);
  assert.equal(posPaymentTestState.orders.length, 1);
  assert.equal(posPaymentTestState.payments.length, 1);
  assert.equal(posPaymentTestState.payments[0].payment_method_id, "card-id");
  assert.equal(posPaymentTestState.financeEvents.length, 2);
  assert.equal(posPaymentTestState.financeEvents[1].source_type, "pos_order_cost");
  assert.equal(posPaymentTestState.financeEvents[1].status, "NeedsReview");
  assert.equal(posPaymentTestState.financeEvents[0].status, "NeedsReview");
  assert.match(posPaymentTestState.financeEvents[0].reason, /cart items|account mapping/i);
  assert.equal(posPaymentTestState.commits, 1);
});

test("mixed cash and voucher tenders persist each allocation, reference, and cash change", async () => {
  resetPosPaymentTestState(methods);
  const response = await createOrder({
    location: "Hoora",
    tableNo: "T-01",
    amount: 1.500,
    paymentMode: "mixed",
    payments: [
      { paymentMethodId: "cash-id", amount: 0.500, tenderedAmount: 1.000 },
      { paymentMethodId: "voucher-id", amount: 1.000, reference: "GIFT-2026-01" },
    ],
  });

  assert.equal(response.status, 201);
  const order = await response.json();
  assert.equal(order.payments.length, 2);
  assert.equal(posPaymentTestState.payments.length, 2);
  assert.equal(posPaymentTestState.payments[0].change_amount, "0.500");
  assert.equal(posPaymentTestState.payments[1].reference, "GIFT-2026-01");
  assert.equal(posPaymentTestState.commits, 1);
});

test("payment report groups saved tenders and flags legacy orders without tender details", async () => {
  resetPosPaymentTestState(methods);
  const orderResponse = await createOrder({
    location: "Hoora",
    tableNo: "Takeaway",
    amount: 1.500,
    paymentMode: "mixed",
    payments: [
      { paymentMethodId: "cash-id", amount: 0.500, tenderedAmount: 1.000 },
      { paymentMethodId: "voucher-id", amount: 1.000, reference: "V-10" },
    ],
  });
  assert.equal(orderResponse.status, 201);
  const businessDate = posPaymentTestState.orders[0].date;
  posPaymentTestState.orders.push({
    id: "ORD-LEGACY", order_no: "ORD-LEGACY", date: businessDate,
    location: "Hoora", amount: "0.750",
  });

  const response = await fetch(
    `${baseUrl}/api/reports/payment-totals?from=${businessDate}&to=${businessDate}&location=Hoora`,
  );
  assert.equal(response.status, 200);
  const report = await response.json();
  const cash = report.payment_totals.find((method: any) => method.payment_method_id === "cash-id");
  const voucher = report.payment_totals.find((method: any) => method.payment_method_id === "voucher-id");
  assert.equal(cash.amount, 0.5);
  assert.equal(cash.tendered_amount, 1);
  assert.equal(cash.change_amount, 0.5);
  assert.equal(voucher.amount, 1);
  assert.equal(report.unrecorded_order_count, 1);
  assert.equal(report.unrecorded_amount, 0.75);
  assert.equal(report.total_amount, 2.25);
});

test("configured non-cash methods, including BenefitPay, are recorded as manual tenders", async () => {
  for (const paymentMethodId of ["benefit-id", "online-id", "corporate-id", "apple-id", "crypto-id"]) {
    resetPosPaymentTestState(methods);
    const response = await createOrder({
      location: "Hoora",
      tableNo: "Takeaway",
      amount: 1.500,
      paymentMode: "single",
      payments: [{ paymentMethodId, amount: 1.500 }],
    });
    assert.equal(response.status, 201, `${paymentMethodId} should be accepted when enabled`);
    const order = await response.json();
    assert.equal(order.payments[0].payment_method_id, paymentMethodId);
    assert.equal(posPaymentTestState.payments[0].tendered_amount, "1.500");
  }
});

test("insufficient cash tender is rejected without inserting an order", async () => {
  resetPosPaymentTestState(methods);
  const response = await createOrder({
    location: "Hoora",
    tableNo: "Takeaway",
    amount: 1.500,
    paymentMode: "single",
    payments: [{ paymentMethodId: "cash-id", amount: 1.500, tenderedAmount: 1.000 }],
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /cash tendered/i);
  assert.equal(posPaymentTestState.orders.length, 0);
  assert.equal(posPaymentTestState.payments.length, 0);
  assert.equal(posPaymentTestState.rollbacks, 1);
});

test("split allocations must equal the order total", async () => {
  resetPosPaymentTestState(methods);
  const response = await createOrder({
    location: "Hoora",
    tableNo: "Takeaway",
    amount: 1.500,
    paymentMode: "mixed",
    payments: [
      { paymentMethodId: "cash-id", amount: 0.500, tenderedAmount: 0.500 },
      { paymentMethodId: "card-id", amount: 0.900 },
    ],
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /add up exactly/i);
  assert.equal(posPaymentTestState.orders.length, 0);
  assert.equal(posPaymentTestState.rollbacks, 1);
});

test("disabled methods and vouchers without references are rejected", async () => {
  resetPosPaymentTestState(methods);
  const disabledResponse = await createOrder({
    location: "Hoora",
    tableNo: "Takeaway",
    amount: 1.500,
    paymentMode: "single",
    payments: [{ paymentMethodId: "disabled-id", amount: 1.500 }],
  });
  assert.equal(disabledResponse.status, 400);
  assert.equal(posPaymentTestState.orders.length, 0);

  resetPosPaymentTestState(methods);
  const voucherResponse = await createOrder({
    location: "Hoora",
    tableNo: "Takeaway",
    amount: 1.500,
    paymentMode: "single",
    payments: [{ paymentMethodId: "voucher-id", amount: 1.500 }],
  });
  assert.equal(voucherResponse.status, 400);
  assert.match((await voucherResponse.json()).error, /voucher reference/i);
  assert.equal(posPaymentTestState.orders.length, 0);
});

test("POS accounting builder creates balanced mixed-tender sales and preserves review for missing mappings", async () => {
  const mappedClient = {
    async query(sql: string) {
      if (/company_settings/i.test(sql)) {
        return { rows: [{ value: JSON.stringify({
          salesRevenue: "sales",
          vatControl: "vat",
          paymentMethodAccounts: { "cash-id": "cash", "card-id": "card" },
        }) }] };
      }
      return { rows: [] };
    },
  };
  const payload = {
    amount: 11,
    items: [{ itemId: "m1", name: "Meal", quantity: 2, unitPrice: 5, lineTotal: 10 }],
    subtotal: 10,
    discount: 0,
    vat: 1,
    serviceCharge: 0,
    payments: [
      { paymentMethodId: "cash-id", amount: 5.5 },
      { paymentMethodId: "card-id", amount: 5.5 },
    ],
  };
  const result = await buildPosOrderLines(mappedClient, payload);
  assert.deepEqual(result.reason, undefined);
  assert.deepEqual(result.lines, [
    { accountId: "cash", debit: 5.5, credit: 0 },
    { accountId: "card", debit: 5.5, credit: 0 },
    { accountId: "sales", debit: 0, credit: 10 },
    { accountId: "vat", debit: 0, credit: 1 },
  ]);
  const review = await buildPosOrderLines(mappedClient, {
    ...payload,
    payments: [{ paymentMethodId: "unknown", amount: 11 }],
  });
  assert.equal(review.lines, undefined);
  assert.match(review.reason ?? "", /No finance account mapping/);
});

test("mapped POS revenue posts once while missing recipes create a separate cost review", async () => {
  resetPosPaymentTestState(methods);
  posPaymentTestState.financeMappings = {
    salesRevenue: "sales", paymentMethodAccounts: { "cash-id": "cash", "card-id": "card" },
  };
  posPaymentTestState.accounts = [
    { id: "cash", code: "1000", type: "Assets", status: "Active", balance: 0 },
    { id: "card", code: "1010", type: "Assets", status: "Active", balance: 0 },
    { id: "sales", code: "4000", type: "Revenue", status: "Active", balance: 0 },
  ];
  const body = {
    location: "Hoora", tableNo: "Takeaway", amount: 10,
    paymentMode: "mixed",
    payments: [
      { paymentMethodId: "cash-id", amount: 4, tenderedAmount: 4 },
      { paymentMethodId: "card-id", amount: 6 },
    ],
    items: [{ itemId: "m1", name: "Meal", quantity: 1, unitPrice: 10, lineTotal: 10 }],
    subtotal: 10, discount: 0, vat: 0, serviceCharge: 0,
  };
  const response = await createOrder(body);
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(posPaymentTestState.orders.length, 1);
  assert.equal(posPaymentTestState.financeEvents.length, 2);
  assert.equal(posPaymentTestState.financeEvents[1].source_type, "pos_order_cost");
  assert.equal(posPaymentTestState.financeEvents[1].status, "NeedsReview");
  assert.equal(posPaymentTestState.financeEvents[0].status, "Posted");
  assert.equal(posPaymentTestState.journals.length, 1);
  assert.deepEqual(posPaymentTestState.journals[0].lines, [
    { accountId: "cash", debit: 4, credit: 0 },
    { accountId: "card", debit: 6, credit: 0 },
    { accountId: "sales", debit: 0, credit: 10 },
  ]);
  assert.equal(posPaymentTestState.accounts.find(account => account.id === "cash")?.balance, 4);
  assert.equal(posPaymentTestState.accounts.find(account => account.id === "card")?.balance, 6);
  assert.equal(posPaymentTestState.accounts.find(account => account.id === "sales")?.balance, 10);
  assert.equal(posPaymentTestState.commits, 1);
});

test("POS orders created before service keep a snapshot and post once when marked Served", async () => {
  resetPosPaymentTestState(methods);
  posPaymentTestState.financeMappings = {
    salesRevenue: "sales", paymentMethodAccounts: { "cash-id": "cash" },
  };
  posPaymentTestState.accounts = [
    { id: "cash", code: "1000", type: "Assets", status: "Active", balance: 0 },
    { id: "sales", code: "4000", type: "Revenue", status: "Active", balance: 0 },
  ];
  const createResponse = await createOrder({
    location: "Hoora", tableNo: "Takeaway", amount: 10, status: "Ready",
    paymentMode: "single",
    payments: [{ paymentMethodId: "cash-id", amount: 10, tenderedAmount: 10 }],
    items: [{ itemId: "m1", name: "Meal", quantity: 1, unitPrice: 10, lineTotal: 10 }],
    subtotal: 10, discount: 0, vat: 0, serviceCharge: 0,
  });
  assert.equal(createResponse.status, 201, await createResponse.clone().text());
  const order = await createResponse.json() as any;
  assert.equal(posPaymentTestState.financeEvents[0].event_type, "awaiting_service");
  assert.equal(posPaymentTestState.financeEvents[0].status, "NeedsReview");
  assert.equal(posPaymentTestState.journals.length, 0);

  const servedResponse = await updateOrderStatus(order.id, "Served");
  assert.equal(servedResponse.status, 200);
  assert.equal((await servedResponse.json() as any).status, "Served");
  assert.equal(posPaymentTestState.financeEvents.length, 2);
  assert.equal(posPaymentTestState.financeEvents[0].event_type, "served");
  assert.equal(posPaymentTestState.financeEvents[0].status, "Posted");
  assert.equal(posPaymentTestState.financeEvents[0].source_payload.date, order.date);
  assert.equal(posPaymentTestState.financeEvents[0].source_payload.branch, "Hoora");
  assert.equal(posPaymentTestState.journals.length, 1);
  assert.equal(posPaymentTestState.commits, 2);

  const repeatedServeResponse = await updateOrderStatus(order.id, "Served");
  assert.equal(repeatedServeResponse.status, 200);
  assert.equal(posPaymentTestState.financeEvents.length, 2);
  assert.equal(posPaymentTestState.journals.length, 1);
});