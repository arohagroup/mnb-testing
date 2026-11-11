import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";
import express from "express";
import { attachConnection } from "./test-db";
import router from "../../src/routes/purchase-workspace";
import { creditAmounts, orderBalances, reverseInvoiceJournal } from "../../src/lib/purchase-credit-policy";
import { buildLedger } from "../../../restaurant-management/src/lib/procurement-utils";
import { validateOrderContext, validateOrderLines, validateOrderTransition } from "../../src/lib/purchase-order-policy";

const root = process.env.PURCHASE_REPO_ROOT!;

test("LPO context and lifecycle use real branches, active suppliers and complete lines", async () => {
  const client = { query: async (text: string) => ({ rows: text.includes("FROM vendors")
    ? [{ id: "v1", name: "Test Supplier", status: "Active" }] : [{ name: "Hoora" }] }) };
  const staff = { role: "Super Admin" };
  assert.deepEqual(await validateOrderContext(client, staff, { branch: "Hoora", vendorId: "v1" }),
    { branch: "Hoora", vendorId: "v1", vendorName: "Test Supplier" });
  await assert.rejects(validateOrderContext(client, staff, { branch: "Test Supplier", vendorId: "v1" }), /configured receiving branch/);
  await assert.rejects(validateOrderContext(client, staff, { branch: "All Branches", vendorId: "v1" }), /receiving branch/);
  await assert.rejects(validateOrderContext(client, { role: "Buyer", outlets: ["Juffair"] }, { branch: "Hoora", vendorId: "v1" }), /your branch/);
  assert.throws(() => validateOrderLines([]), /order lines/);
  assert.throws(() => validateOrderLines([{ item: "", qty: 1, unit: "kg", unitPrice: 1 }]), /order lines/);
  assert.equal(validateOrderLines([{ item: "Rice", qty: 2, unit: "kg", unitPrice: 4 }]), 8);
  validateOrderTransition("Draft", "Pending");
  validateOrderTransition("Approved", "Sent");
  validateOrderTransition("Sent", "Received");
  assert.throws(() => validateOrderTransition("Draft", "Received"), /order sequence/);
  assert.throws(() => validateOrderTransition("Received", "Draft"), /order sequence/);
  assert.throws(() => validateOrderTransition("Pending", "Approved"), /Approval Workflow/);
});

test("purchase policy rounding, identity matching and ledger opening", () => {
  const invoice = { quantity: 3, unit_price: 0.333, vat: 10, total: 1.099 };
  const first = creditAmounts(invoice, 1, []);
  const last = creditAmounts(invoice, 2, [{ quantity: 1, net_amount: first.net, vat_amount: first.vat }]);
  assert.equal(Math.round((first.total + last.total) * 1000), 1099);
  assert.throws(() => creditAmounts(invoice, 4, []), /remaining/);
  const order = { id: "p1", no: "PO1", total: 100, vendor_id: "v1", vendor_name: "Supplier" };
  const payments = [
    { status: "Completed", currency: "BHD", po_ref: "p1", vendor_id: "v1", amount: 80 },
    { status: "Pending", currency: "BHD", po_ref: "p1", vendor_id: "v1", amount: 100 },
    { status: "Completed", currency: "USD", po_ref: "p1", vendor_id: "v1", amount: 100 },
    { status: "Completed", currency: "BHD", po_ref: "p1", vendor_id: "v2", amount: 100 },
  ];
  assert.deepEqual(orderBalances(order, payments, [{ purchase_order_id: "p1", status: "Confirmed", total: 40 }]),
    { paid: 80, credit: 40, balance: -20, outstanding: 0, supplierCredit: 20 });
  const reversal = reverseInvoiceJournal([
    { accountId: "expense", debit: 90.909, credit: 0 }, { accountId: "tax", debit: 9.091, credit: 0 },
    { accountId: "ap", debit: 0, credit: 100 },
  ], 100, 33.333)!;
  assert.equal(Math.round(reversal.reduce((s, l) => s + l.debit, 0) * 1000), 33333);
  assert.equal(Math.round(reversal.reduce((s, l) => s + l.credit, 0) * 1000), 33333);
  assert.equal(reverseInvoiceJournal([{ accountId: "a", debit: 30, credit: 0 }], 100, 20), undefined);
  const event = (id: string, date: string, impact: number, branch = "Hoora") => ({
    id, date, vendorId: "v1", vendorName: "Supplier", branch, kind: "PurchaseOrder" as const,
    reference: id, status: "Received", amount: Math.abs(impact), balanceImpact: impact,
    sourcePath: "/procurement/orders", description: "", currency: "BHD",
  });
  const ledger = buildLedger([event("opening", "2026-01-01", 100), event("payment", "2026-02-01", -30),
    event("credit", "2026-02-02", -20), event("future", "2026-03-01", 200),
    event("other branch", "2026-01-01", 999, "Juffair")],
  { from: "2026-02-01", to: "2026-02-28", supplier: "id:v1", branch: "Hoora" });
  assert.equal(ledger.opening, 100);
  assert.equal(ledger.closing, 50);
  assert.deepEqual(ledger.rows.map(l => l.running), [70, 50]);
});

test("real PostgreSQL purchase API with session-local temporary records only", async t => {
  const requireDb = createRequire(path.join(root, "lib/db/package.json"));
  const { Pool } = requireDb("pg");
  const url = new URL(process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL!);
  if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");
  const connectionPool = new Pool({ connectionString: url.toString(), max: 1, connectionTimeoutMillis: 10000 });
  const client = await connectionPool.connect();
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    // All writes below are isolated to this one connection's pg_temp schema.
    // Explicit source IDs avoid advancing any public SERIAL sequence.
    const countPublic = async () => (await client.query(`SELECT
      (SELECT COUNT(*) FROM public.purchase_entries)::text AS invoices,
      (SELECT COUNT(*) FROM public.purchase_orders)::text AS orders,
      (SELECT COUNT(*) FROM public.vendor_payments)::text AS payments,
      (SELECT COUNT(*) FROM public.journal_entries)::text AS journals`)).rows[0];
    const publicBefore = await countPublic();
    // This outer transaction pins one physical backend even through Neon/PgBouncer.
    await client.query("BEGIN");
    for (const table of ["vendors", "purchase_orders", "purchase_order_lines", "purchase_entries",
      "goods_receiving", "goods_receiving_returns", "vendor_payments", "finance_posting_events", "journal_entries", "accounts"]) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
    }
    await client.query("SET LOCAL search_path TO pg_temp,public");
    let migration = await readFile(path.join(root, "lib/db/migrations/20261016_purchase_returns.sql"), "utf8");
    migration = migration.replace("CREATE SEQUENCE IF NOT EXISTS", "CREATE TEMP SEQUENCE")
      .replace("CREATE TABLE IF NOT EXISTS purchase_returns", "CREATE TEMP TABLE purchase_returns")
      .replaceAll("FUNCTION public.guard_purchase_credit_", "FUNCTION pg_temp.guard_purchase_credit_")
      .replaceAll("SET search_path=public,pg_temp", "SET search_path=pg_temp,public");
    await client.query(migration);
    await client.query(`INSERT INTO vendors (id,name,contact_person,phone,email,category) VALUES
      ('v1','Test Supplier','Contact','1','test@example.invalid','Produce')`);
    await client.query(`INSERT INTO purchase_orders (id,no,date,vendor_id,vendor_name,branch,status,total) VALUES
      ('p1','TEST-PO1','2026-01-01','v1','Test Supplier','Hoora','Received',100),
      ('p2','TEST-PO2','2026-01-01','v1','Test Supplier','Juffair','Received',100),
      ('p3','TEST-PO3','2026-01-01','v1','Test Supplier','Hoora','Received',100)`);
    await client.query(`INSERT INTO purchase_order_lines (id,po_id,item,qty,unit,unit_price,total)
      VALUES (1,'p1','Rice',10,'kg',10,100)`);
    await client.query(`INSERT INTO purchase_entries (id,no,vendor,date,invoice_no,item,quantity,unit_price,vat,total,status) VALUES
      (1,'TEST-I1','Test Supplier','2026-01-01','TEST-INV1','Rice',10,10,0,100,'Received'),
      (2,'TEST-I2','Test Supplier','2026-01-01','TEST-INV2','Rice',10,10,10,110,'Received'),
      (3,'TEST-I3','Different Supplier','2026-01-01','TEST-INV3','Rice',10,10,0,100,'Received'),
      (4,'TEST-I4','Test Supplier','2026-01-01','TEST-INV4','Rice',5,20,0,100,'Paid')`);
    await client.query(`INSERT INTO vendor_payments (id,no,date,vendor_id,vendor_name,po_ref,amount,method,reference,status,currency)
      VALUES ('payment1','TEST-PAY','2026-01-05','v1','Test Supplier','p1',30,'Cash','TEST','Completed','BHD')`);
    await client.query("UPDATE purchase_entries SET branch='Hoora' WHERE id=4");
    await client.query(`INSERT INTO vendor_payments
      (id,no,date,vendor_id,vendor_name,purchase_invoice_id,amount,method,reference,status,currency)
      VALUES ('payment2','TEST-INVOICE-PAY','2026-01-05','v1','Test Supplier',4,20,'Cash','TEST','Completed','BHD')`);
    const goodsLines = JSON.stringify([{ item: "Rice", sourceLineIndex: 0, orderedQty: 10, receivedQty: 10,
      returnedQty: 4, unit: "kg", unitCost: 10, returnValue: 40 }]);
    await client.query(`INSERT INTO goods_receiving (id,no,date,po_ref,vendor,branch,status,lines)
      VALUES (1,'TEST-GRN','2026-01-02','p1','Test Supplier','Hoora','Posted',$1::jsonb)`, [goodsLines]);
    await client.query(`INSERT INTO goods_receiving_returns
      (id,no,source_grn_id,source_grn_no,date,vendor,branch,reason,lines,total_value,created_by)
      VALUES (1,'TEST-GRNR',1,'TEST-GRN','2026-01-03','Test Supplier','Hoora','Damaged',$1::jsonb,40,'Test')`, [goodsLines]);
    attachConnection(client);
    const baseStaff = { id: "test", name: "Test staff", username: "test", email: "test@example.invalid",
      role: "Super Admin", department: "Finance", branch: "All Branches", outlets: [], moduleAccess: null,
      permissions: { procurement: true, finance: true } };
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.log = { error: (err: any) => { if (process.env.PURCHASE_TEST_DEBUG) process.stderr.write(String(err?.err?.message) + "\n"); } };
      req.staff = { ...baseStaff };
      if (req.header("x-test-role") === "procurement") req.staff = { ...baseStaff, role: "Buyer", permissions: { procurement: true, finance: false } };
      if (req.header("x-test-role") === "limited") req.staff = { ...baseStaff, role: "Buyer", branch: "Hoora", outlets: ["Hoora"] };
      if (req.header("x-test-role") === "supplier-only") req.staff = {
        ...baseStaff, role: "Buyer", moduleAccess: ["/procurement/reports/suppliers"] };
      if (req.header("x-test-role") === "all-vendors-only") req.staff = {
        ...baseStaff, role: "Buyer", moduleAccess: ["/procurement/all-vendors"] };
      next();
    });
    app.use(router);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const address = server.address() as { port: number };
    const request = async (route: string, method = "GET", data?: any, role?: string) => {
      const response = await fetch(`http://127.0.0.1:${address.port}${route}`, {
        method, headers: { "Content-Type": "application/json", ...(role ? { "x-test-role": role } : {}) },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      return { status: response.status, data: await response.json() as any };
    };
    const body = { sourceInvoiceId: 1, purchaseOrderId: "p1", date: "2026-01-10", quantity: 4, reason: "Damaged", receiptReturnId: 1 };
    let first: any;
    let second: any;
    await t.test("branch-assigned invoices and invoice payments appear before any supplier credit", async () => {
      const scoped = await request("/procurement/workspace?view=supplier-activity", "GET", undefined, "limited");
      assert.equal(scoped.status, 200);
      assert.ok(scoped.data.invoices.some((invoice: any) => invoice.id === 4));
      assert.ok(scoped.data.payments.some((payment: any) => payment.id === "payment2"));
      assert.equal(scoped.data.activity.find((row: any) => row.reference === "TEST-I4").balanceImpact, 100);
      assert.equal(scoped.data.activity.find((row: any) => row.reference === "TEST-INVOICE-PAY").balanceImpact, -20);
      assert.ok(scoped.data.activity.filter((row: any) => row.kind === "PurchaseOrder").every((row: any) => row.balanceImpact === 0));
    });
    await t.test("draft create/edit, input validation, supplier and version checks", async () => {
      assert.equal((await request("/procurement/purchase-returns", "POST", { ...body, date: "2026-02-30" })).status, 400);
      assert.equal((await request("/procurement/purchase-returns", "POST", { ...body, sourceInvoiceId: 3 })).status, 409);
      assert.equal((await request("/procurement/purchase-returns", "POST", { ...body, quantity: 11 })).status, 409);
      const created = await request("/procurement/purchase-returns", "POST", body);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      first = created.data;
      assert.equal(first.status, "Draft");
      assert.equal(first.total, 40);
      second = (await request("/procurement/purchase-returns", "POST", { ...body, quantity: 2 })).data;
      const stale = await request(`/procurement/purchase-returns/${second.id}`, "PUT", { ...body, version: 99 });
      assert.equal(stale.status, 409);
    });
    await t.test("confirmation permission, atomic review event, idempotence and duplicate GRN link", async () => {
      const path = `/procurement/purchase-returns/${first.id}/status`;
      const decision = { status: "Confirmed", version: first.version };
      assert.equal((await request(path, "POST", decision, "procurement")).status, 403);
      const confirmed = await request(path, "POST", decision);
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      assert.equal(confirmed.data.financeStatus, "NeedsReview");
      assert.equal((await request(path, "POST", decision)).status, 200);
      assert.equal(Number((await client.query(`SELECT COUNT(*) AS count FROM finance_posting_events WHERE source_type='purchase_return'`)).rows[0].count), 1);
      assert.equal((await request(`/procurement/purchase-returns/${second.id}/status`, "POST", { status: "Confirmed", version: second.version })).status, 409);
      assert.equal((await request(`/procurement/purchase-returns/${first.id}`, "PUT", { ...body, version: 2 })).status, 409);
    });
    await t.test("remaining quantity, final rounding and supplier credit after prior payment", async () => {
      const update = { ...body, quantity: 6, receiptReturnId: undefined, version: second.version };
      const edited = await request(`/procurement/purchase-returns/${second.id}`, "PUT", update);
      assert.equal(edited.status, 200, JSON.stringify(edited.data));
      const confirmed = await request(`/procurement/purchase-returns/${second.id}/status`, "POST", { status: "Confirmed", version: edited.data.version });
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      assert.equal((await request("/procurement/purchase-returns", "POST", { ...update, quantity: 1 })).status, 409);
      const credits = (await client.query("SELECT * FROM purchase_returns")).rows;
      const balances = orderBalances((await client.query("SELECT * FROM purchase_orders WHERE id='p1'")).rows[0],
        (await client.query("SELECT * FROM vendor_payments")).rows, credits);
      assert.equal(balances.outstanding, 0);
      assert.equal(balances.supplierCredit, 30);
    });
    await t.test("supplier credits compare net goods values rather than rejecting valid VAT", async () => {
      const created = await request("/procurement/purchase-returns", "POST", {
        ...body, sourceInvoiceId: 2, receiptReturnId: undefined, quantity: 1, purchaseOrderId: "p2" });
      assert.equal(created.status, 201);
      assert.equal(created.data.vatRate, 10);
      assert.equal(created.data.vatAmount, 1);
      const path = `/procurement/purchase-returns/${created.data.id}/status`;
      const confirmed = await request(path, "POST", { status: "Confirmed", version: 1 });
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      assert.equal(confirmed.data.total, 11);
      await client.query(`INSERT INTO purchase_orders (id,no,date,vendor_id,vendor_name,branch,status,total)
        VALUES ('p4','TEST-PO4','2026-01-01','v1','Test Supplier','Juffair','Received',90)`);
      const mismatch = await request("/procurement/purchase-returns", "POST", {
        ...body, sourceInvoiceId: 2, receiptReturnId: undefined, quantity: 1, purchaseOrderId: "p4" });
      const mismatchPath = `/procurement/purchase-returns/${mismatch.data.id}/status`;
      const failed = await request(mismatchPath, "POST", { status: "Confirmed", version: 1 });
      assert.equal(failed.status, 409);
      assert.match(failed.data.error, /exceeds.*LPO/i);
      assert.equal((await request(mismatchPath, "POST", { status: "Cancelled", version: 1 })).data.status, "Cancelled");
    });
    await t.test("verified source journal is reversed once with real account balances", async () => {
      await client.query(`INSERT INTO accounts (id,code,name,type,branch,status,created_date,balance) VALUES
        ('test-exp','TEST-EXP','Test expense','Expenses','All Branches','Active','2026-01-01',100),
        ('test-ap','TEST-AP','Test payable','Liabilities','All Branches','Active','2026-01-01',100)`);
      await client.query(`INSERT INTO journal_entries (id,no,date,branch,description,status,created_by,lines)
        VALUES ('source','TEST-SOURCE','2026-01-01','Hoora','Source invoice','Posted','Test',$1::jsonb)`,
      [JSON.stringify([{ accountId: "test-exp", debit: 100, credit: 0 }, { accountId: "test-ap", debit: 0, credit: 100 }])]);
      await client.query(`INSERT INTO finance_posting_events (id,source_type,source_id,event_type,journal_id,status)
        VALUES ('source-event','purchase_entry','4','received','source','Posted')`);
      const created = await request("/procurement/purchase-returns", "POST", {
        ...body, sourceInvoiceId: 4, purchaseOrderId: "p3", receiptReturnId: undefined, quantity: 2 });
      assert.equal(created.status, 201);
      const confirmed = await request(`/procurement/purchase-returns/${created.data.id}/status`, "POST", { status: "Confirmed", version: 1 });
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      assert.equal(confirmed.data.financeStatus, "Posted");
      const accounts = (await client.query("SELECT balance FROM accounts ORDER BY id")).rows;
      assert.deepEqual(accounts.map((a: any) => Number(a.balance)), [60, 60]);
    });
    await t.test("workspace reports do not double count; exact page and branch scoping", async () => {
      const payable = await request("/procurement/workspace?view=payable");
      assert.equal(payable.status, 200, JSON.stringify(payable.data));
      assert.ok(payable.data.activity.every((a: any) => ["Invoice", "Payment", "PurchaseReturn"].includes(a.kind)));
      const p1 = payable.data.activity.filter((a: any) => a.branch === "Hoora" && (a.reference === "TEST-PO1" || a.reference === "TEST-PAY" || [first.no, second.no].includes(a.reference)));
      assert.equal(p1.reduce((sum: number, a: any) => sum + a.balanceImpact, 0), -100);
      assert.ok(payable.data.activity.some((a: any) => a.kind === "Invoice" && a.balanceImpact > 0));
      assert.equal(payable.data.activity.find((a: any) => a.reference === "TEST-PAY").balanceImpact, 0,
        "PO-only payments must remain unallocated rather than guessed against an invoice");
      assert.equal((await request("/procurement/workspace?view=payable", "GET", undefined, "supplier-only")).status, 403);
      const allVendors = await request("/procurement/workspace?view=supplier-activity", "GET", undefined, "all-vendors-only");
      assert.equal(allVendors.status, 200, JSON.stringify(allVendors.data));
      const scoped = await request("/procurement/workspace?view=supplier-activity", "GET", undefined, "limited");
      assert.equal(scoped.status, 200);
      assert.ok(scoped.data.orders.every((o: any) => o.branch === "Hoora"));
      assert.ok(scoped.data.activity.every((a: any) => a.branch === "Hoora" || a.kind === "Invoice"));
      assert.ok(!scoped.data.invoices.some((i: any) => i.id === 2));
      assert.equal((await request("/procurement/workspace?view=suppliers", "GET", undefined, "supplier-only")).status, 200);
    });
    await t.test("database guards stop source edits after confirmed credits", async () => {
      for (const sql of ["UPDATE purchase_orders SET total=99 WHERE id='p1'",
        "UPDATE purchase_entries SET quantity=9 WHERE id=1",
        "UPDATE purchase_order_lines SET qty=9 WHERE id=1"]) {
        await client.query("SAVEPOINT guard_test");
        await assert.rejects(client.query(sql), /immutable/);
        await client.query("ROLLBACK TO SAVEPOINT guard_test");
        await client.query("RELEASE SAVEPOINT guard_test");
      }
    });
    await client.query("ROLLBACK");
    assert.deepEqual(await countPublic(), publicBefore, "No live business rows may change during these tests");
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await connectionPool.end();
  }
});
