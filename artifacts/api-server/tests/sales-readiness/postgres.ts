import assert from "node:assert/strict";
import express from "express";
import quotations from "../../src/routes/quotations";
import operations from "../../src/routes/operations";
import { setQueryHandler } from "./test-db";

export async function run(client: any) {
  let depth = 0;
  setQueryHandler(async (sql, params = []) => {
    if (sql === "BEGIN") { await client.query(`SAVEPOINT nested_${++depth}`); return { rows: [] }; }
    if (sql === "COMMIT") { await client.query(`RELEASE SAVEPOINT nested_${depth--}`); return { rows: [] }; }
    if (sql === "ROLLBACK") { await client.query(`ROLLBACK TO SAVEPOINT nested_${depth}`); await client.query(`RELEASE SAVEPOINT nested_${depth--}`); return { rows: [] }; }
    return client.query(sql, params);
  });
  await client.query(`
    CREATE TEMP TABLE quotations(id text PRIMARY KEY,no text UNIQUE NOT NULL,status text,customer text,subject text,date text,amount numeric(12,3),created_at timestamp DEFAULT now()) ON COMMIT DROP;
    CREATE TEMP TABLE orders(id text,order_no text,date text,location text,amount numeric(10,3),status text,day_of_week text) ON COMMIT DROP;
    CREATE TEMP TABLE restaurant_tables(id text,status text,location text) ON COMMIT DROP;
    CREATE TEMP TABLE inventory_items(id text,status text,location text) ON COMMIT DROP;
    CREATE TEMP TABLE company_settings(key text PRIMARY KEY,value text) ON COMMIT DROP;
    INSERT INTO company_settings VALUES('reporting_start_date','2026-08-27');
    INSERT INTO quotations(id,no,status,customer,subject,date,amount) VALUES('existing','QT-0009','Draft','Customer','Existing','03 Nov 2026',1);
  `);
  const date = new Date().toISOString().slice(0, 10);
  const day = new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  for (const [id, location, amount, status, orderDate] of [
    ["served", "Hoora", 5.125, "Served", date], ["pending", "Hoora", 100, "Preparing", date],
    ["cancelled", "Hoora", 200, "Cancelled", date], ["other", "Isa Town", 3.456, "Served", date],
    ["old", "Hoora", 999, "Served", "2020-01-01"],
  ]) await client.query("INSERT INTO orders VALUES($1,$1,$2,$3,$4,$5,$6)", [id, orderDate, location, amount, status, day]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.staff = { id: "audit", username: "audit", name: "Audit", branch: req.headers["x-scoped"] ? "Hoora" : "All Branches", role: req.headers["x-scoped"] ? "Cashier" : "Super Admin", outlets: ["Hoora"], permissions: {} } as any;
    req.log = { error() {} } as any; next();
  });
  app.use("/api", quotations, operations);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const call = async (path: string, method = "GET", body?: any, expected = 200, scoped = false) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api${path}`, {
      method, headers: { "Content-Type": "application/json", ...(scoped ? { "x-scoped": "yes" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify({ path, data }));
    return data;
  };
  try {
    const input = { customer: "  Customer  ", subject: " Catering ", amount: "11.125" };
    const saved = await call("/quotations", "POST", input, 201);
    assert.equal(saved.no, "QT-0010"); assert.equal(saved.customer, "Customer"); assert.equal(saved.amount, 11.125);
    for (const amount of [-1, "NaN", "", null, true, 1.0001, 1e9]) {
      await call("/quotations", "POST", { ...input, amount }, 400);
    }
    await call("/quotations", "POST", { ...input, customer: " " }, 400);
    await call("/quotations", "POST", { ...input, subject: "" }, 400);
    await call("/quotations", "POST", { ...input, status: "Paid" }, 400);
    await call("/quotations", "POST", { ...input, amount: 0 }, 201);
    await call(`/quotations/${saved.id}/status`, "PATCH", { status: "Paid" }, 400);
    const accepted = await call(`/quotations/${saved.id}/status`, "PATCH", { status: "Accepted" });
    assert.equal(accepted.status, "Accepted");
    await call("/quotations/missing/status", "PATCH", { status: "Draft" }, 404);
    assert.equal((await call("/quotations")).find((q: any) => q.id === saved.id).status, "Accepted");
    console.log("PASS: PostgreSQL quotation create/reload/status, numbering, zero amounts, invalid inputs and missing records.");
    const stats = await call("/operations/stats?location=Hoora");
    assert.equal(stats.revenue, 5.125); assert.equal(stats.totalOrders, 3);
    const allStats = await call("/operations/stats?location=all");
    assert.equal(allStats.revenue, 8.581); assert.equal(allStats.totalOrders, 4);
    const scoped = await call("/operations/stats?location=Isa%20Town", "GET", undefined, 200, true);
    assert.equal(scoped.revenue, 5.125);
    const trend = await call("/operations/revenue-trend?location=Hoora");
    assert.equal(trend.find((point: any) => point.name === day).revenue, 5.125);
    const comparison = await call("/operations/location-performance?location=Hoora");
    assert.deepEqual(comparison, [{ name: "Hoora", revenue: 5.125 }]);
    console.log("PASS: real Drizzle/PostgreSQL dashboard queries exclude unfinished/cancelled/old revenue, preserve fils and branch scope, and retain operational order counts.");
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}
