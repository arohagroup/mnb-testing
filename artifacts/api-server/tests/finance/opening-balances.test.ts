import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { pool } from "@workspace/db";
import openingRouter from "../../src/routes/opening-balances";
import { enforceBranchScope, requireModulePermission, type StaffPrincipal } from "../../src/middlewares/authorization";
import { openingDate, openingFils, openingSubledger } from "../../src/lib/opening-balances";
import { supplierPayableReport } from "../../src/lib/supplier-payables";

test("calendar and BHD validation never silently roll dates or round extra decimals", () => {
  assert.equal(openingDate("2026-11-30"), "2026-11-30");
  assert.equal(openingDate("2028-02-29"), "2028-02-29");
    for (const date of ["2026-11-31", "2026-02-29", "31/11/2026", "", "2026-13-01", "0000-01-01"]) assert.throws(() => openingDate(date));
  assert.equal(openingFils(12.345), 12345);
  for (const amount of [-1, NaN, Infinity, 1.0001, 0.000001, "10", 100000000000]) assert.throws(() => openingFils(amount));
});

test("opening CRUD, approvals, settlements and report integration stay inside one rollback-only temporary-table transaction", async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  let actor: StaffPrincipal = { id: "opening-test-maker", name: "Opening test maker", username: "opening-test", email: "",
    role: "Super Admin", department: "Finance", branch: "All Branches", outlets: ["Hoora", "Riffa"],
    permissions: { finance: true } as any, moduleAccess: null };
  const maker = { ...actor };
  let depth = 0;
  let lastError: any;
  const query = async (sql: string, values?: any[]) => {
    const command = sql.trim().toUpperCase();
    if (command === "BEGIN") return client.query(`SAVEPOINT opening_test_${++depth}`);
    if (command === "COMMIT") return client.query(`RELEASE SAVEPOINT opening_test_${depth--}`);
    if (command === "ROLLBACK") {
      const name = `opening_test_${depth--}`;
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      return client.query(`RELEASE SAVEPOINT ${name}`);
    }
    return client.query(sql, values);
  };
  try {
    await client.query("BEGIN");
    const before = (await client.query(`SELECT (SELECT count(*)::int FROM public.accounts) AS accounts,
      (SELECT count(*)::int FROM public.journal_entries) AS journals`)).rows[0];
    for (const table of ["accounts", "journal_entries", "opening_balance_batches", "opening_balance_lines",
      "opening_balance_settlements", "approvals", "expenses", "fixed_assets", "purchase_entries",
      "vendor_payments", "purchase_returns", "finance_posting_events"]) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`);
    }
    await client.query("CREATE TEMP TABLE company_settings (key text PRIMARY KEY,value jsonb) ON COMMIT DROP");
    await client.query("CREATE TEMP TABLE branches (name text PRIMARY KEY,status text) ON COMMIT DROP");
    await client.query("CREATE TEMP TABLE vendors (id text PRIMARY KEY,name text,status text) ON COMMIT DROP");
    await client.query("CREATE TEMP TABLE customers (id text PRIMARY KEY,name text,status text) ON COMMIT DROP");
    await client.query("INSERT INTO branches VALUES ('Hoora','Active'),('Riffa','Active')");
    await client.query("INSERT INTO vendors VALUES ('OBTEST-V','Test vendor','Active')");
    await client.query("INSERT INTO customers VALUES ('OBTEST-C','Test customer','Active')");
    const accountRows = [
      ["equity", "90000", "Opening equity", "Equity", "All Branches", "Active"],
      ["ap", "90010", "Supplier control", "Liabilities", "All Branches", "Active"],
      ["ar", "90020", "Customer control", "Assets", "All Branches", "Active"],
      ["cash", "90030", "Cash", "Assets", "All Branches", "Active"],
      ["fixed", "90040", "Equipment", "Assets", "All Branches", "Active"],
      ["other", "90050", "Other branch", "Assets", "Riffa", "Active"],
      ["inactive", "90060", "Inactive account", "Assets", "All Branches", "Inactive"],
    ];
    for (const [id, code, name, type, branch, status] of accountRows) {
      await client.query(`INSERT INTO accounts (id,code,name,type,branch,status,created_date,balance)
        VALUES ($1,$2,$3,$4,$5,$6,'2026-11-01',0)`, [id, code, name, type, branch, status]);
    }
    pool.query = query as any;
    pool.connect = (async () => ({ query, release() {} })) as any;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.staff = actor; req.log = { error({ err }: any) { lastError = err; } } as any; next(); });
    app.use(requireModulePermission);
    app.use(enforceBranchScope);
    app.use(openingRouter);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const address = server.address() as any;
    const base = `http://127.0.0.1:${address.port}/finance/opening-balances`;
    const request = async (path = "", method = "GET", body?: any, expected = 200) => {
      const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const result = response.status === 204 ? undefined : await response.json() as any;
      assert.equal(response.status, expected, `${JSON.stringify(result)}${response.status >= 500 && lastError ? ` (${lastError.message})` : ""}`);
      return result;
    };
    const line = (entityId: string, debit: number, credit: number, transactionNo: string) => ({
      entityId, date: "2026-11-01", division: "AD", debit, credit, transactionNo, reference: "Opening import", description: "",
    });
    const input = (kind: string, lines: any[], controlAccountId?: string) => ({
      kind, branch: "Hoora", offsetAccountId: "equity", controlAccountId: controlAccountId ?? null, lines,
    });
    const balances = async () => Object.fromEntries((await query("SELECT id,balance::text FROM accounts")).rows.map(r => [r.id, Number(r.balance)]));
    const approve = () => { actor = { ...maker, id: "opening-test-approver", name: "Opening test approver" }; };
    let workspace = await request();
    assert.equal(workspace.accounts.length, 6);
    assert.equal(workspace.batches.length, 0);
    const disposable = await request("", "POST", input("gl", [line("fixed", 1, 0, "DELETE-DRAFT")]), 201);
    await request(`/${disposable.id}`, "DELETE", undefined, 204);
    const rejected = await request("", "POST", input("gl", [line("fixed", 1, 0, "REJECT-DRAFT")]), 201);
    await request(`/${rejected.id}/submit`, "POST");
    approve();
    assert.equal((await request(`/${rejected.id}/decision`, "POST", { status: "Rejected", comment: "Not an opening balance" })).status, "Rejected");
    actor = maker;
    await request(`/${rejected.id}`, "DELETE", undefined, 204);
    await request("", "POST", input("vendor", [{ ...line("OBTEST-V", 0, 120, "V-OPEN"), date: "2026-11-31" }], "ap"), 400);
    await request("", "POST", input("vendor", [line("OBTEST-V", 10, 10, "V-OPEN")], "ap"), 400);
    await request("", "POST", input("gl", [line("other", 5, 0, "WRONG-BRANCH")]), 400);
    let vendor = await request("", "POST", input("vendor", [line("OBTEST-V", 0, 120, "V-OPEN")], "ap"), 201);
    assert.equal(vendor.status, "Draft");
    assert.equal(vendor.lines[0].division, "AD");
    assert.equal(vendor.branch, "Hoora");
    assert.deepEqual(await balances(), Object.fromEntries(accountRows.map(r => [r[0], 0])));
    approve();
    await request(`/${vendor.id}`, "PATCH", input("vendor", [line("OBTEST-V", 0, 120, "V-OPEN")], "ap"), 403);
    await request(`/${vendor.id}/submit`, "POST", undefined, 403);
    actor = maker;
    await request("", "POST", input("gl", [line("ap", 0, 120, "DOUBLE-AP")]), 400);
    vendor = await request(`/${vendor.id}/submit`, "POST");
    assert.equal(vendor.status, "Pending");
    await request(`/${vendor.id}`, "DELETE", undefined, 409);
    await request(`/${vendor.id}/decision`, "POST", { status: "Approved" }, 403);
    approve();
    vendor = await request(`/${vendor.id}/decision`, "POST", { status: "Approved" });
    assert.equal(vendor.status, "Posted");
    assert.match(vendor.lines[0].journalNo, /^PV2026-11-\d{3,}$/);
    assert.equal((await balances()).ap, 120);
    assert.equal((await balances()).equity, -120);
    await request(`/${vendor.id}/decision`, "POST", { status: "Approved" }, 409);
    await request(`/${vendor.id}`, "DELETE", undefined, 409);
    await request(`/${vendor.id}`, "PATCH", input("vendor", [line("OBTEST-V", 0, 130, "V-OPEN")], "ap"), 409);
    await request("", "POST", input("vendor", [line("OBTEST-V", 0, 120, "V-OPEN")], "ap"), 409);
    actor = maker;
    let customer = await request("", "POST", input("customer", [line("OBTEST-C", 40, 0, "C-OPEN")], "ar"), 201);
    await request(`/${customer.id}/submit`, "POST");
    approve();
    customer = await request(`/${customer.id}/decision`, "POST", { status: "Returned", comment: "Check reference" });
    assert.equal(customer.status, "Returned");
    assert.equal((await balances()).ar, 0);
    actor = maker;
    customer = await request(`/${customer.id}`, "PATCH", input("customer", [line("OBTEST-C", 40, 0, "C-OPEN")], "ar"));
    await request(`/${customer.id}/submit`, "POST");
    approve();
    customer = await request(`/${customer.id}/decision`, "POST", { status: "Approved" });
    assert.match(customer.lines[0].journalNo, /^RV2026-11-\d{3,}$/);
    actor = maker;
    let gl = await request("", "POST", input("gl", [line("cash", 500, 0, "GL-OPEN")]), 201);
    await request(`/${gl.id}/submit`, "POST");
    approve();
    gl = await request(`/${gl.id}/decision`, "POST", { status: "Approved" });
    assert.equal(gl.status, "Posted");
    assert.match(gl.lines[0].journalNo, /^JV2026-11-\d{3,}$/);
    assert.equal((await balances()).cash, 500);
    const settlement = { lineId: vendor.lines[0].id, date: "2026-11-02", amount: 30, cashAccountId: "cash", reference: "Pay opening vendor" };
    actor = maker;
    await request(`/${vendor.id}/settlements`, "POST", { ...settlement, date: "2026-10-31" }, 400);
    vendor = await request(`/${vendor.id}/settlements`, "POST", settlement, 201);
    assert.equal(vendor.lines[0].outstandingAmount, 120);
    const settlementId = vendor.settlements[0].id;
    await request(`/settlements/${settlementId}/decision`, "POST", { status: "Approved" }, 403);
    approve();
    vendor = await request(`/settlements/${settlementId}/decision`, "POST", { status: "Approved" });
    assert.match(vendor.settlements[0].journalNo, /^PV2026-11-\d{3,}$/);
    assert.equal(vendor.lines[0].outstandingAmount, 90);
    assert.equal((await balances()).ap, 90);
    assert.equal((await balances()).cash, 470);
    await request(`/settlements/${settlementId}/decision`, "POST", { status: "Approved" }, 409);
    actor = maker;
    await request(`/${vendor.id}/settlements`, "POST", { ...settlement, amount: 91 }, 409);
    customer = await request(`/${customer.id}/settlements`, "POST", {
      lineId: customer.lines[0].id, date: "2026-11-03", amount: 10, cashAccountId: "cash", reference: "Customer opening receipt",
    }, 201);
    approve();
    customer = await request(`/settlements/${customer.settlements[0].id}/decision`, "POST", { status: "Approved" });
    assert.match(customer.settlements[0].journalNo, /^RV2026-11-\d{3,}$/);
    assert.equal((await balances()).ar, 30);
    assert.equal((await balances()).cash, 480);
    actor = maker;
    let advance = await request("", "POST", input("vendor", [line("OBTEST-V", 20, 0, "V-ADVANCE")], "ap"), 201);
    await request(`/${advance.id}/submit`, "POST");
    approve();
    advance = await request(`/${advance.id}/decision`, "POST", { status: "Approved" });
    actor = maker;
    advance = await request(`/${advance.id}/settlements`, "POST", {
      lineId: advance.lines[0].id, date: "2026-11-04", amount: 5, cashAccountId: "cash", reference: "Supplier advance refund",
    }, 201);
    approve();
    await request(`/settlements/${advance.settlements[0].id}/decision`, "POST", { status: "Approved" });
    assert.equal((await balances()).cash, 485);
    assert.equal((await balances()).ap, 75);
    actor = maker;
    const otherBranch = await request("", "POST", {
      ...input("vendor", [line("OBTEST-V", 0, 60, "V-RIFFA")], "ap"), branch: "Riffa",
    }, 201);
    await request(`/${otherBranch.id}/submit`, "POST");
    approve();
    await request(`/${otherBranch.id}/decision`, "POST", { status: "Approved" });
    const subledger = await openingSubledger({ query }, "customer", () => true);
    assert.equal(subledger[0].netBalance, 30);
    assert.equal(subledger[0].division, "AD");
    assert.match(subledger[0].journalNo, /^RV2026-11-\d{3,}$/);
    const payable = await supplierPayableReport({ query }, () => true, true);
    assert.equal(payable.invoices.length, 0);
    assert.equal(payable.reconciliation.documentBalance, 135);
    assert.equal(payable.reconciliation.ledgerBalance, 135);
    assert.equal(payable.reconciliation.reconciled, true);
    const hooraPayable = await supplierPayableReport({ query }, branch => branch === "Hoora", false);
    assert.equal(hooraPayable.reconciliation.documentBalance, 75);
    assert.equal(hooraPayable.reconciliation.ledgerBalance, 75);
    assert.equal(hooraPayable.reconciliation.reconciled, true);
    assert.equal(hooraPayable.openingBalances.find(l => l.transactionNo === "V-ADVANCE")?.netBalance, -15);
    const journalRows = (await query("SELECT * FROM journal_entries")).rows;
    assert.equal(journalRows.length, 8);
    assert(journalRows.every(j => j.status === "Posted"));
    for (const journal of journalRows) {
      assert(["Hoora", "Riffa"].includes(journal.branch));
      const entries = journal.lines as any[];
      assert.equal(entries.reduce((n, l) => n + Math.round(l.debit * 1000) - Math.round(l.credit * 1000), 0), 0);
      assert(entries.some(l => l.division === "AD"));
    }
    actor = { ...maker, role: "Finance", branch: "Hoora", outlets: ["Hoora"] };
    workspace = await request();
    assert.equal(workspace.accounts.filter((a: any) => a.branch === "All Branches").length, 5);
    assert(!workspace.accounts.some((a: any) => a.id === "other"));
    await request("", "POST", { ...input("gl", [line("cash", 1, 0, "R-OPEN")]), branch: "Riffa" }, 403);
    actor = { ...actor, permissions: { finance: false } as any };
    await request("", "GET", undefined, 403);
    const after = (await client.query(`SELECT (SELECT count(*)::int FROM public.accounts) AS accounts,
      (SELECT count(*)::int FROM public.journal_entries) AS journals`)).rows[0];
    assert.deepEqual(after, before);
    assert.equal((await client.query("SELECT count(*)::int AS n FROM public.accounts WHERE id LIKE 'OBTEST-%'")).rows[0].n, 0);
  } finally {
    pool.query = originalQuery;
    pool.connect = originalConnect;
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
