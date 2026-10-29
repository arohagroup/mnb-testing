import assert from "node:assert/strict";
import express from "express";
import router from "../../src/routes/analytics";
import { setFinanceTestQueryHandler } from "./finance-test-db";
import { summarizePnl } from "../../src/lib/executive-overview-metrics";

/** Isolated test server only: no changes to application authentication or live records. */
export async function run(client: { query: (sql: string, params?: any[]) => Promise<any> }) {
  const statements: string[] = [];
  setFinanceTestQueryHandler(async (sql, params) => {
    assert.match(sql.trim(), /^(SELECT|WITH)\b/i, "Dashboard must remain read-only");
    statements.push(sql);
    return client.query(sql, params);
  });
  const app = express();
  app.use((req: any, _res, next) => {
    req.log = { error: (value: any) => { throw value.err; } };
    const outlets = req.header("x-test-outlets")?.split(",");
    if (outlets) req.staff = { branch: outlets[0], outlets };
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}/api/analytics/executive-overview`;
  const defaults = { location: "all", from: "2026-10-01", to: "2026-10-26", compareFrom: "2026-09-01", compareTo: "2026-09-26", granularity: "day" };
  const call = async (patch = {}, outlets?: string) => {
    const response = await fetch(`${base}?${new URLSearchParams({ ...defaults, ...patch })}`, {
      headers: outlets ? { "x-test-outlets": outlets } : {},
    });
    const body = await response.json();
    return { status: response.status, body };
  };
  try {
    const { status, body } = await call();
    assert.equal(status, 200);
    assert.equal(body.trend.length, 26);
    assert.equal(body.comparison.trend.length, 26);
    const raw = await client.query(`
      SELECT j.date,j.branch,a.type,
        SUM(COALESCE(NULLIF(line->>'debit','')::numeric,0)-COALESCE(NULLIF(line->>'credit','')::numeric,0))::float AS movement
      FROM journal_entries j CROSS JOIN LATERAL jsonb_array_elements(j.lines) line
      JOIN accounts a ON a.id=COALESCE(line->>'accountId',line->>'account_id')
      WHERE j.status='Posted' AND j.date BETWEEN $1 AND $2
        AND COALESCE(j.reference_no,'') NOT LIKE 'YE-CLOSE:%'
        AND COALESCE(j.reference_no,'') NOT LIKE 'REVERSAL:YE-CLOSE:%'
      GROUP BY j.date,j.branch,a.type`, [defaults.from, defaults.to]);
    assert.deepEqual(body.summary, summarizePnl(raw.rows));
    const independentlyCalculated = await client.query(`
      WITH posted_lines AS (
        SELECT a.type,COALESCE(NULLIF(line->>'debit','')::numeric,0) AS debit,
               COALESCE(NULLIF(line->>'credit','')::numeric,0) AS credit
          FROM journal_entries j CROSS JOIN LATERAL jsonb_array_elements(j.lines) line
          JOIN accounts a ON a.id=COALESCE(line->>'accountId',line->>'account_id')
         WHERE j.status='Posted' AND j.date BETWEEN $1 AND $2
           AND COALESCE(j.reference_no,'') NOT LIKE 'YE-CLOSE:%'
           AND COALESCE(j.reference_no,'') NOT LIKE 'REVERSAL:YE-CLOSE:%'
      ), totals AS (
        SELECT COALESCE(SUM(credit-debit) FILTER(WHERE type='Revenue'),0) r,
               COALESCE(SUM(debit-credit) FILTER(WHERE type='Cost of Goods Sold'),0) c,
               COALESCE(SUM(debit-credit) FILTER(WHERE type='Expenses'),0) o,
               COALESCE(SUM(credit-debit) FILTER(WHERE type='Other Income'),0) i,
               COALESCE(SUM(debit-credit) FILTER(WHERE type='Other Expenses'),0) e
          FROM posted_lines
      )
      SELECT ROUND(r,3)::float revenue,ROUND(c,3)::float cogs,
             ROUND(r-c,3)::float "grossProfit",ROUND(o,3)::float "operatingExpenses",
             ROUND(i,3)::float "otherIncome",ROUND(e,3)::float "otherExpenses",
             ROUND(r-c-o+i-e,3)::float "netProfit" FROM totals`, [defaults.from, defaults.to]);
    assert.deepEqual(body.summary, independentlyCalculated.rows[0], "Profit reconciles with independent posted-GL SQL");
    for (const [summaryField, locationField] of [["revenue", "revenue"], ["grossProfit", "grossProfit"], ["netProfit", "profit"]]) {
      const sum = body.locationPerformance.reduce((n: number, row: any) => n + row[locationField], 0);
      assert.ok(Math.abs(body.summary[summaryField] - sum) < 0.001, `${summaryField} consolidates across outlets`);
    }
    for (const field of ["revenue", "cogs", "grossProfit", "operatingExpenses", "netProfit"]) {
      assert.ok(Math.abs(body.summary[field] - body.trend.reduce((n: number, row: any) => n + row[field], 0)) < 0.001, `${field} trend reconciles`);
    }
    const orders = await client.query("SELECT COUNT(*)::int AS n FROM orders WHERE status='Served' AND date BETWEEN GREATEST($1::text,'2026-10-01') AND $2", [defaults.from, defaults.to]);
    assert.equal(body.periodOrders, orders.rows[0].n);
    assert.equal(body.periodOrders, body.locationPerformance.reduce((n: number, r: any) => n + r.orders, 0));
    assert.ok(body.locationPerformance.some((r: any) => r.name === "Hoora"));
    assert.equal(body.operations.totalTables, body.operations.tables.length);
    assert.equal(body.operations.occupiedTables, body.operations.tables.filter((r: any) => r.status === "Occupied").length);
    assert.ok(body.financialPosition.asOf);
    for (const granularity of ["week", "month", "year"]) {
      const result = await call({ granularity, location: "Hoora" });
      assert.equal(result.status, 200);
      assert.ok(result.body.locationPerformance.every((r: any) => r.name === "Hoora"));
      assert.ok(result.body.operations.tables.every((r: any) => r.location === "Hoora"));
      assert.equal(result.body.summary.revenue, body.locationPerformance.find((r: any) => r.name === "Hoora").revenue);
    }
    const scoped = await call({}, "Hoora,Juffair");
    assert.equal(scoped.status, 200);
    assert.ok(scoped.body.locationPerformance.every((r: any) => ["Hoora", "Juffair"].includes(r.name)));
    assert.ok(scoped.body.operations.tables.every((r: any) => ["Hoora", "Juffair"].includes(r.location)));
    const expectedRevenue = body.locationPerformance.filter((r: any) => ["Hoora", "Juffair"].includes(r.name)).reduce((n: number, r: any) => n + r.revenue, 0);
    assert.ok(Math.abs(scoped.body.summary.revenue - expectedRevenue) < 0.001);
    assert.equal((await call({ location: "Zallaq" }, "Hoora,Juffair")).status, 403);
    assert.equal((await call({ from: "2026-02-30" })).status, 400);
    assert.equal((await call({ from: "2026-10-27" })).status, 400);
    assert.equal((await call({ granularity: "hour" })).status, 400);
    const unequal = await call({ compareFrom: "2026-09-01", compareTo: "2026-09-02" });
    assert.equal(unequal.status, 200);
    assert.equal(unequal.body.comparison.trend.length, 2);
    const empty = await call({ from: "2020-01-01", to: "2020-01-07", compareFrom: "2019-01-01", compareTo: "2019-01-07" });
    assert.equal(empty.status, 200);
    assert.equal(empty.body.summary.revenue, 0);
    assert.equal(empty.body.periodOrders, 0);
    assert.ok(statements.every(sql => !/\b(INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|CREATE TABLE|ALTER TABLE)\b/i.test(sql)));
    console.log("PASS: live read-only dashboard API — P&L reconciliation, all granularities, counts, empty/custom ranges, table state, single/multi-outlet scoping and validation.");
    console.log(JSON.stringify({ periodOrders: body.periodOrders, locations: body.locationPerformance.length, revenue: body.summary.revenue, netProfit: body.summary.netProfit }));
    return body;
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}
