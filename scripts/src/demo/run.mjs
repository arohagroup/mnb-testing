import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { connect, fingerprints, tables, identifier, save, output, maintenanceClient } from "./database.mjs";
import { context, startDate, endDate, money, actor } from "./context.mjs";
import { protectedTables, resetTables, buildMaster } from "./master.mjs";
import { opening, purchaseMonth } from "./stock.mjs";
import { dailySales, invoiceMonth } from "./sales.mjs";
import { overheadMonth, attendance } from "./overheads.mjs";
import { loadEngine } from "./build-engine.mjs";
import { validate } from "./validate.mjs";
const apply = process.argv.includes("--apply");
const { client } = await connect();
let engine;
try {
  const backup = JSON.parse(await readFile(`${output}/backup-verification.json`, "utf8"));
  assert(backup.verified && backup.target === "isolated local development", "A verified development backup is required.");
  assert.equal(createHash("sha256").update(await readFile(backup.file)).digest("hex"), backup.sha256, "Backup checksum mismatch.");
  const existingManifest = (await client.query("SELECT value FROM company_settings WHERE key='demo_dataset'")).rows[0];
  assert(!existingManifest, "This demo dataset already exists. Refusing a duplicate/reset run; take and verify a new explicitly approved backup first.");
  engine = await loadEngine();
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query(`LOCK TABLE ${(await tables(client)).map(t => `public.${identifier(t)}`).join(",")} IN SHARE ROW EXCLUSIVE MODE`);
  const before = await fingerprints(client);
  assert.deepEqual(before, backup.tables, "Database changed after backup verification. No reset is allowed.");
  // nextval normally survives rollback. A transactional sequence restart makes
  // the rehearsal leave original counters untouched, as well as table data.
  const sequences = (await client.query("SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='S' ORDER BY relname")).rows;
  const beforeSequences = {};
  for (const { relname } of sequences) {
    const state = (await client.query(`SELECT last_value::text,is_called FROM public.${identifier(relname)}`)).rows[0];
    beforeSequences[relname] = state;
    const next = BigInt(state.last_value) + (state.is_called ? 1n : 0n);
    await client.query(`ALTER SEQUENCE public.${identifier(relname)} RESTART WITH ${next}`);
  }
  for (const table of resetTables) await client.query(`DELETE FROM public.${identifier(table)}`);
  const ctx = await context(maintenanceClient(client, true), engine);
  ctx.pending = new Map();
  ctx.schedule = (date, fn) => ctx.pending.set(date, [...(ctx.pending.get(date) ?? []), fn]);
  ctx.productMix = new Map();
  await buildMaster(ctx);
  ctx.tax = await engine.loadTaxSettings(client);
  assert.equal(ctx.tax.vat.vatInclusive, false, "This fixture requires the existing VAT-exclusive demo configuration.");
  ctx.methods = (await client.query("SELECT id,name,type FROM payment_methods WHERE enabled AND type IN ('cash','card','benefit','online') ORDER BY id")).rows;
  assert.equal(ctx.methods.length, 4, "The four configured demo tender methods are required.");
  ctx.employees = (await client.query("SELECT * FROM employees ORDER BY id")).rows;
  await opening(ctx);
  const date = new Date(`${startDate}T12:00:00Z`);
  while (date.toISOString().slice(0, 10) <= endDate) {
    const day = date.toISOString().slice(0, 10);
    if (day.endsWith("-01")) {
      await purchaseMonth(ctx, day);
      await invoiceMonth(ctx, day);
      await overheadMonth(ctx, day);
      console.log(`Building DEMO history for ${day.slice(0, 7)}...`);
    }
    for (const work of ctx.pending.get(day) ?? []) await work(day);
    ctx.pending.delete(day);
    await dailySales(ctx, day);
    await attendance(ctx, day);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  for (const row of ctx.productMix.values()) await ctx.insert("product_mix_data", row);
  // The application does not maintain bank subledgers for every posting hook.
  // Materialize this demo's actual bank-account journal movements, never KPI estimates.
  for (const branch of ctx.branches) {
    const bank = ctx.bank[branch.id], account = ctx.maps[branch.id].bankLedger;
    const entries = (await client.query(`SELECT j.id,j.no,j.date,j.description,
      SUM((line->>'debit')::numeric)::numeric AS debit,SUM((line->>'credit')::numeric)::numeric AS credit
      FROM journal_entries j CROSS JOIN LATERAL jsonb_array_elements(j.lines) line
      WHERE j.status='Posted' AND line->>'accountId'=$1 GROUP BY j.id,j.no,j.date,j.description
      ORDER BY j.date,j.no`, [account])).rows;
    let balance = 0;
    for (const journal of entries) {
      balance = money(balance + Number(journal.debit) - Number(journal.credit));
      await ctx.insert("bank_transactions", { bank_account_id: bank.id, date: journal.date,
        description: journal.description, reference: journal.no, debit: journal.debit,
        credit: journal.credit, balance, reconciled: true, created_at: `${journal.date}T22:00:00Z` });
    }
    await client.query("UPDATE bank_accounts SET opening_balance=0,current_balance=$1 WHERE id=$2", [balance, bank.id]);
  }
  // Maintain historical timestamps for the existing report period filters.
  for (const table of ["purchase_orders", "purchase_entries", "goods_receiving", "production_entries",
    "stock_transfers", "stock_adjustments", "wastage", "back_office_invoices", "vendor_payments",
    "purchase_requests", "expenses", "petty_cash_vouchers", "cash_closings"]) {
    await client.query(`UPDATE ${identifier(table)} SET created_at=date::date + interval '12 hours'`);
  }
  await client.query(`UPDATE finance_posting_events SET created_at=(source_payload->>'date')::date+interval '12 hours',
    updated_at=(source_payload->>'date')::date+interval '12 hours' WHERE source_payload ? 'date'`);
  const after = await fingerprints(client);
  for (const table of protectedTables) assert.deepEqual(after[table], before[table], `${table} must remain unchanged.`);
  const validation = await validate(client, ctx);
  const counts = Object.fromEntries(Object.entries(after).map(([t, v]) => [t, v.count]));
  const postingEventCounts = (await client.query(
    "SELECT source_type,event_type,COUNT(*)::int AS count FROM finance_posting_events GROUP BY 1,2 ORDER BY 1,2")).rows;
  const sourceEventCounts = {};
  for (const row of postingEventCounts) sourceEventCounts[row.source_type] = (sourceEventCounts[row.source_type] ?? 0) + row.count;
  const summary = { mode: apply ? "validated-awaiting-commit" : "rollback rehearsal", ...validation, counts, postingEventCounts, sourceEventCounts,
    reset: resetTables.map(table => ({ table, removedRows: before[table].count })),
    preserved: protectedTables, backupVerified: true,
    schemaPreserved: true, dates: { opening: "2025-09-30", start: startDate, end: endDate },
    policy: "DEMO DATA ONLY. All figures derive from source-linked posted transactions.",
    accounting: { branchAccounts: "Separate accounts per location",
      transfers: "Both dispatch and receipt posted at identical original valuation; monthly bank settlements clear interbranch balances.",
      production: "Value-neutral BOM conversions within each location's inventory control.",
      returns: "Full original POS receipt credited, then separately refunded. No restocking cooked ingredients.",
      payroll: "Explicit administrator-authorized synthetic payroll, fixed master salaries, no deductions or inferred pay changes.",
      opening: "Balanced shareholder capital: bank 50,000 per restaurant, 150,000 each at warehouse/Head Office; cash 5,000 and petty cash 1,000 per location; documented raw stock.",
      vat: "Configured VAT/service-charge calculation; expense input tax captured in immutable posting snapshots.",
      storeRequests: "Reuses existing purchase_requests model and links warehouse transfers in notes; no separate store_requests table exists.",
      reporting: "P&L and Executive Overview use journal dates. Source-only demo order comparisons use the explicit dataset start; the live reporting cutoff remains unchanged.",
    },
  };
  if (apply) {
    await client.query("COMMIT");
    summary.mode = "committed";
    await save("final-validation.json", summary);
    console.log("DEMO dataset committed. All pre-commit accounting checks passed.");
  } else {
    await client.query("ROLLBACK");
    assert.deepEqual(await fingerprints(client), before, "Rehearsal failed to restore the original data.");
    for (const { relname } of sequences) assert.deepEqual(
      (await client.query(`SELECT last_value::text,is_called FROM public.${identifier(relname)}`)).rows[0],
      beforeSequences[relname], `Rehearsal changed sequence ${relname}`);
    await save("rehearsal-validation.json", summary);
    console.log("Full rehearsal passed and rolled back. Original data matches every pre-run fingerprint.");
  }
  console.log(JSON.stringify({ monthlyProfile: validation.referenceMonth, counts: {
    journals: counts.journal_entries, orders: counts.orders, movements: counts.inventory_transactions,
    supplierInvoices: counts.purchase_entries, invoices: counts.back_office_invoices,
  }, checks: validation.checks }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(error instanceof Error ? error.message : "Demo reset failed; transaction rolled back.");
  process.exitCode = 1;
} finally {
  await client.end();
  await engine?.pool.end();
}
