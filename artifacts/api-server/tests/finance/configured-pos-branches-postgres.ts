import assert from "node:assert/strict";
import express from "express";
import { randomUUID } from "node:crypto";
import { setFinanceTestQueryHandler } from "./finance-test-db";
import operationsRouter from "../../src/routes/operations";
import financeRouter from "../../src/routes/finance";
import { resolveFinanceMappings } from "../../src/lib/finance-account-mappings";
import { mapPosOrderToEInvoice } from "../../src/lib/pos-einvoice";
import { retryFinancePostingEvent } from "../../src/lib/finance-posting";

// Runs inside the outer test runner's rollback-only temporary-table transaction.
// Copy settings/accounts only; never copy or target production transactions.
export async function run(client: any) {
  setFinanceTestQueryHandler((sql, params) => client.query(sql, params));
  await client.query("SAVEPOINT configured_branch_audit");
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  try {
    for (const table of ["accounts", "payment_methods"]) {
      await client.query(`INSERT INTO ${table} SELECT * FROM public.${table}`);
    }
    await client.query(`INSERT INTO company_settings SELECT * FROM public.company_settings WHERE key='finance_account_mappings'`);
    const config = JSON.parse((await client.query("SELECT value FROM company_settings WHERE key='finance_account_mappings'")).rows[0].value);
    const branches = (await client.query(`SELECT DISTINCT location AS name FROM public.restaurant_tables
      UNION SELECT 'Central Kitchen' UNION SELECT 'Head Office' ORDER BY name`)).rows.map((b: any) => b.name);
    const methods = (await client.query("SELECT * FROM payment_methods WHERE enabled=true")).rows;
    const cash = methods.find((m: any) => m.type === "cash");
    const card = methods.find((m: any) => m.type === "card");
    assert(cash && card, "Cash and card methods are required for this audit.");
    await client.query(`INSERT INTO tax_settings(section,data) VALUES
      ('vat','{"vatRegistered":true,"vatRate":10,"vatInclusive":false}'),
      ('service','{"serviceChargeEnabled":false,"serviceChargeRate":0}'),('categories','{}')`);
    await client.query(`INSERT INTO menu_items(id,name,category_id,category_name,price,vat_treatment,available)
      VALUES('configured-meal','Configured Test Meal',1,'Food',10,'standard',true)`);
    await client.query(`INSERT INTO recipes(id,name,menu_item,yield_portions,ingredients)
      VALUES(1,'Configured Test Recipe','Configured Test Meal',1,'[{"name":"Test Rice","quantity":100,"unit":"g"}]')`);
    const opening = new Map<string, number>();
    for (const branch of branches) {
      const mappings = resolveFinanceMappings(config, branch);
      // Isolated opening stock: 10 kg at BHD 2. This never writes a real opening balance.
      await client.query("UPDATE accounts SET balance=balance+20 WHERE id=$1", [mappings.inventoryAsset]);
      const id = randomUUID();
      await client.query(`INSERT INTO accounts(id,code,name,type,classification,branch,status,balance)
        VALUES($1,$2,'Isolated opening equity','Equity','Equity / Capital',$3,'Active',20)`, [id, `TEST-${id}`, branch]);
      await client.query(`INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,unit_cost,location,status)
        VALUES($1,'Test Rice','Food','10','1','kg',2,$2,'OK')`, [randomUUID(), branch]);
    }
    for (const row of (await client.query("SELECT id,balance FROM accounts")).rows) opening.set(row.id, Number(row.balance));
    const app = express(); app.use(express.json());
    app.use((req: any, _res, next) => {
      req.staff = { id: "isolated-config-audit", name: "Isolated Config Audit", role: "Super Admin",
        branch: "Head Office", outlets: branches, permissions: { pos: true, finance: true }, moduleAccess: null };
      req.log = { error() {} }; next();
    });
    app.use("/api", operationsRouter, financeRouter);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const call = async (route: string, method = "GET", body?: any) => {
      const address = server!.address() as { port: number };
      const response = await fetch(`http://127.0.0.1:${address.port}/api${route}`, {
        method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
      });
      const value = await response.json();
      assert(response.ok, JSON.stringify(value));
      return value;
    };
    let saleDate = "";
    for (const branch of branches) {
      for (const payments of [
        [{ paymentMethodId: cash.id, amount: 11, tenderedAmount: 11 }],
        [{ paymentMethodId: card.id, amount: 11 }],
        [{ paymentMethodId: cash.id, amount: 4, tenderedAmount: 4 }, { paymentMethodId: card.id, amount: 7 }],
      ]) {
        const order = await call("/orders", "POST", {
          location: branch, tableNo: "Takeaway", amount: 11, status: "Served",
          paymentMode: payments.length === 1 ? "single" : "mixed", payments,
          items: [{ itemId: "configured-meal", name: "Configured Test Meal", category: "Food",
            quantity: 1, unitPrice: 10, lineTotal: 10 }],
        });
        saleDate = order.date;
        assert.equal(order.financePosting.status, "Posted", `${branch}: revenue must post`);
        assert.equal(order.costPosting.status, "Posted", `${branch}: verified ingredient cost must post`);
        const event = (await client.query(`SELECT * FROM finance_posting_events
          WHERE source_type='pos_order' AND source_id=$1 AND event_type='served'`, [order.id])).rows[0];
        const view = mapPosOrderToEInvoice(order, event);
        assert(view);
        assert.equal(view.total, 11);
        await assert.rejects(() => retryFinancePostingEvent(client, event.id,
          { id: "isolated-config-audit", name: "Isolated Config Audit" }),
        (error: any) => error.statusCode === 409, "An already posted event must not post twice");
        await call(`/orders/${order.id}/status`, "PATCH", { status: "Served" });
      }
      const mappings = resolveFinanceMappings(config, branch);
      const delta = async (id: string) => round(Number((await client.query("SELECT balance FROM accounts WHERE id=$1", [id])).rows[0].balance) - opening.get(id)!);
      assert.equal(await delta(mappings.paymentMethodAccounts[cash.id]), 15);
      assert.equal(await delta(mappings.paymentMethodAccounts[card.id]), 18);
      assert.equal(await delta(mappings.salesRevenue), 30);
      assert.equal(await delta(mappings.vatControl), 3);
      assert.equal(await delta(mappings.costOfSales), 0.6);
      assert.equal(await delta(mappings.inventoryAsset), -0.6);
      const stock = (await client.query("SELECT current_stock FROM inventory_items WHERE location=$1", [branch])).rows[0];
      assert.equal(Number(stock.current_stock), 9.7);
      const pnl = await call(`/pnl?from=${saleDate}&to=${saleDate}&branch=${encodeURIComponent(branch)}`);
      assert.equal(pnl.find((r: any) => r.id === mappings.salesRevenue).period_amount, 30);
      assert.equal(round(pnl.find((r: any) => r.id === mappings.costOfSales).period_amount), 0.6);
    }
    const count = branches.length * 3;
    assert.equal(Number((await client.query("SELECT count(*) FROM journal_entries")).rows[0].count), count * 2);
    const tb = await call(`/trial-balance?month=${saleDate.slice(0, 7)}`);
    assert.equal(round(tb.reduce((s: number, r: any) => s + Number(r.closing_debit), 0)),
      round(tb.reduce((s: number, r: any) => s + Number(r.closing_credit), 0)));
    const sheet = await call("/balance-sheet");
    assert.equal(round(sheet.filter((r: any) => r.type === "Assets").reduce((s: number, r: any) => s + Number(r.statement_balance), 0)),
      round(sheet.filter((r: any) => r.type !== "Assets").reduce((s: number, r: any) => s + Number(r.statement_balance), 0)));
    const revenue = await call("/revenue-management");
    assert.equal(revenue.pos_posting_summary.posted_count, count);
    assert.equal(revenue.pos_posting_summary.unposted_count, 0);
    console.log(`PASS: Actual development account mappings: ${branches.length} branches, ${count} cash/card/split sales; E-Invoices, revenue, VAT, stock, COGS, P&L, Trial Balance and Balance Sheet reconcile; retries do not duplicate.`);
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    await client.query("ROLLBACK TO SAVEPOINT configured_branch_audit");
    await client.query("RELEASE SAVEPOINT configured_branch_audit");
  }
}
