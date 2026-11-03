// User-approved maintenance only. Never imported by startup. Defaults to rollback.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const outlets = ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"];
const scopes = [...outlets, "All Branches"];
const apply = process.argv.includes("--apply");
assert(process.argv.includes("--preview-database"), "Explicit --preview-database target is required.");
assert(process.env.USE_PRODUCTION_DATABASE !== "true" && process.env.NODE_ENV !== "production",
  "This command is scoped to the database selected by the development preview.");
const client = new Client({ connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL });
const quote = name => {
  assert(/^[a-z_][a-z0-9_]*$/.test(name), "Unexpected database identifier");
  return `"${name}"`;
};
const extra = branch => Boolean(branch) && !scopes.includes(branch);
const object = value => typeof value === "string" ? JSON.parse(value) : (value || {});
const sourceTables = {
  asset_purchase: "fixed_assets", asset_disposal: "fixed_assets", asset_depreciation: "fixed_assets",
  petty_cash: "petty_cash_vouchers", goods_receiving: "goods_receiving",
  goods_receiving_return: "goods_receiving_returns", purchase_entry: "purchase_entries",
  purchase_return: "purchase_returns", vendor_payment: "vendor_payments",
  stock_transfer: "stock_transfers", stock_adjustment: "stock_adjustments",
  pos_order: "orders", pos_order_cost: "orders", invoice: "back_office_invoices",
  invoice_receipt: "back_office_invoices", sales_return: "sales_returns",
  expense: "expenses", payroll: "payroll_entries", cash_closing: "cash_closings",
  cashier_adjustment: "cashier_adjustments",
};
const plans = new Map();
const rows = new Map();
const plan = table => {
  if (!plans.has(table)) plans.set(table, new Set());
  return plans.get(table);
};
const listed = table => rows.get(table) || [];
const dropping = (table, id) => plan(table).has(String(id));
const retain = (table, id) => plan(table).delete(String(id));
const referencePattern = ids => ids.map(id => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

function effectiveMappings(value, branch) {
  const { branchMappings, ...base } = value;
  const override = branchMappings?.[branch] || {};
  const resolved = { ...base, ...override };
  for (const key of ["bankAccounts", "paymentMethodAccounts", "expenseCategoryAccounts", "purchaseCategoryAccounts"]) {
    if (base[key] || override[key]) resolved[key] = { ...base[key], ...override[key] };
  }
  return resolved;
}

await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='60s'");
  await client.query(`LOCK TABLE accounts, journal_entries, finance_posting_events, company_settings,
    branches, fixed_assets, petty_cash_vouchers, petty_cash_voucher_lines, approvals
    IN SHARE ROW EXCLUSIVE MODE`);
  const columns = (await client.query(`SELECT table_name,column_name FROM information_schema.columns
    WHERE table_schema='public' ORDER BY table_name,ordinal_position`)).rows;
  const tables = [...new Set(columns.map(c => c.table_name))];
  for (const table of ["accounts", "journal_entries", "finance_posting_events", "branches",
    "fixed_assets", "petty_cash_vouchers", "petty_cash_voucher_lines", "approvals"]) {
    rows.set(table, (await client.query(`SELECT * FROM ${quote(table)}`)).rows);
  }
  assert(outlets.every(name => listed("branches").some(b => b.name === name && b.status === "Active")),
    "One of the eight canonical branch records is missing or inactive");
  const setting = (await client.query("SELECT value FROM company_settings WHERE key=$1",
    ["finance_account_mappings"])).rows[0];
  assert(setting, "Existing finance mappings are required");
  const originalMappings = object(setting.value);
  const mappings = structuredClone(originalMappings);
  mappings.branchMappings = Object.fromEntries(Object.entries(mappings.branchMappings || {})
    .filter(([branch]) => outlets.includes(branch)));
  for (const branch of outlets) {
    assert.deepEqual(effectiveMappings(mappings, branch), effectiveMappings(originalMappings, branch));
  }
  const removedMappingBranches = Object.keys(originalMappings.branchMappings || {})
    .filter(branch => !outlets.includes(branch));
  for (const account of listed("accounts")) if (extra(account.branch)) plan("accounts").add(String(account.id));
  for (const journal of listed("journal_entries")) if (extra(journal.branch)) plan("journal_entries").add(String(journal.id));
  // Scope is finance cleanup. Do not delete POS, inventory, HR, users or other operational records.
  for (const table of ["fixed_assets", "petty_cash_vouchers"]) {
    for (const row of listed(table)) if (extra(row.branch)) plan(table).add(String(row.id));
  }
  // A voucher with an explicitly protected outlet line must remain intact.
  for (const line of listed("petty_cash_voucher_lines")) {
    if (outlets.includes(line.outlet)) retain("petty_cash_vouchers", line.voucher_id);
  }
  for (const event of listed("finance_posting_events")) {
    const payload = object(event.source_payload);
    if (!extra(payload.branch)) continue;
    const table = sourceTables[event.source_type];
    if (!table) continue; // Unknown source ownership is not permission to remove it.
    const exists = (await client.query(`SELECT 1 FROM ${quote(table)} WHERE id::text=$1 LIMIT 1`,
      [String(event.source_id)])).rows.length > 0;
    if (!exists || dropping(table, event.source_id)) plan("finance_posting_events").add(String(event.id));
  }
  const syncDependents = () => {
    for (const event of listed("finance_posting_events")) {
      const table = sourceTables[event.source_type];
      if (!table) continue;
      if (!dropping("finance_posting_events", event.id)) retain(table, event.source_id);
      if (rows.has(table) && listed(table).some(row => String(row.id) === String(event.source_id)) &&
          !dropping(table, event.source_id)) retain("finance_posting_events", event.id);
    }
    for (const line of listed("petty_cash_voucher_lines")) {
      if (dropping("petty_cash_vouchers", line.voucher_id)) plan("petty_cash_voucher_lines").add(String(line.id));
      else retain("petty_cash_voucher_lines", line.id);
    }
    for (const approval of listed("approvals")) {
      const table = sourceTables[approval.source_type] ||
        (approval.source_type === "journal_entry" ? "journal_entries" : null);
      if (table && dropping(table, approval.source_id)) plan("approvals").add(String(approval.id));
      else retain("approvals", approval.id);
    }
  };
  // Keep mapped accounts even if their own legacy branch label is outside the eight.
  const mappingText = JSON.stringify(mappings);
  for (const account of listed("accounts")) {
    if (mappingText.includes(JSON.stringify(account.id))) retain("accounts", account.id);
  }
  // Dependency closure: no retained row may lose an account or journal reference.
  let changed = true;
  let passes = 0;
  while (changed) {
    assert(++passes <= 15, "Dependency closure did not converge");
    syncDependents();
    const before = [...plans.values()].reduce((n, ids) => n + ids.size, 0);
    for (const event of listed("finance_posting_events")) {
      if (event.journal_id && !dropping("journal_entries", event.journal_id)) {
        retain("finance_posting_events", event.id);
        const table = sourceTables[event.source_type];
        if (table) retain(table, event.source_id);
      }
    }
    syncDependents();
    const targets = [...plan("accounts"), ...plan("journal_entries")];
    if (!targets.length) break;
    const pattern = referencePattern(targets);
    for (const table of tables) {
      if (table === "admin_activity_logs") continue; // Immutable audit text is not a live reference.
      const hasId = columns.some(c => c.table_name === table && c.column_name === "id");
      const excluded = [...plan(table)];
      const predicate = hasId && excluded.length ? "WHERE t.id::text<>ALL($2::text[])" : "";
      const params = hasId && excluded.length ? [pattern, excluded] : [pattern];
      // Finance mappings have a deliberately narrower after-state.
      if (table === "company_settings") {
        const result = await client.query(`SELECT DISTINCT hit[1] AS id
          FROM (SELECT CASE WHEN key='finance_account_mappings' THEN $2 ELSE to_jsonb(t)::text END AS text
            FROM company_settings t) s CROSS JOIN LATERAL regexp_matches(s.text,$1,'g') hit`,
          [pattern, JSON.stringify(mappings)]);
        for (const { id } of result.rows) { retain("accounts", id); retain("journal_entries", id); }
      } else {
        const result = await client.query(`SELECT DISTINCT hit[1] AS id
          FROM (SELECT to_jsonb(t)::text AS text FROM ${quote(table)} t ${predicate}) s
          CROSS JOIN LATERAL regexp_matches(s.text,$1,'g') hit`, params);
        for (const { id } of result.rows) { retain("accounts", id); retain("journal_entries", id); }
      }
    }
    // Removing a journal touching a retained account would require changing its balance.
    // That is forbidden: preserve both the journal and its linked source history instead.
    for (const journal of listed("journal_entries")) {
      if (!dropping("journal_entries", journal.id)) continue;
      const lines = object(journal.lines);
      if (!Array.isArray(lines) || lines.some(line => !dropping("accounts", line.accountId))) {
        retain("journal_entries", journal.id);
      }
    }
    const after = [...plans.values()].reduce((n, ids) => n + ids.size, 0);
    changed = after < before;
  }
  syncDependents();
  // Registry entries are current setup, not historical labels on protected records.
  for (const branch of listed("branches")) if (!outlets.includes(branch.name)) plan("branches").add(String(branch.id));
  const fingerprint = async () => {
    const hashes = {};
    for (const table of tables) {
      if (table === "company_settings") continue;
      const ids = [...plan(table)];
      const hasId = columns.some(c => c.table_name === table && c.column_name === "id");
      const where = ids.length && hasId ? "WHERE t.id::text<>ALL($1::text[])" : "";
      hashes[table] = (await client.query(`SELECT count(*)::int AS count,
        md5(COALESCE(string_agg(hash,'' ORDER BY hash),'')) AS hash
        FROM (SELECT md5(to_jsonb(t)::text) AS hash FROM ${quote(table)} t ${where}) s`,
        ids.length && hasId ? [ids] : [])).rows[0];
    }
    return hashes;
  };
  const retainedBefore = await fingerprint();
  const backup = {
    createdAt: new Date().toISOString(), target: "preview database",
    originalFinanceMappings: originalMappings,
    deletedRows: Object.fromEntries([...plans].filter(([, ids]) => ids.size)
      .map(([table, ids]) => [table, listed(table).filter(row => ids.has(String(row.id)))])),
  };
  const summary = {
    mode: apply ? "APPLY" : "ROLLBACK ONLY",
    deleteCounts: Object.fromEntries([...plans].filter(([, ids]) => ids.size).map(([table, ids]) => [table, ids.size])),
    removedMappingBranches,
    retainedExtraAccounts: listed("accounts").filter(a => extra(a.branch) && !dropping("accounts", a.id))
      .map(a => ({ code: a.code, name: a.name, branch: a.branch })),
    retainedExtraJournalCount: listed("journal_entries").filter(j => extra(j.branch) && !dropping("journal_entries", j.id)).length,
    protectedOutlets: outlets,
  };
  if (apply) {
    const directory = new URL("../generated-artifacts/branch-cleanup/", import.meta.url);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = new URL(`backup-${Date.now()}.json`, directory);
    await writeFile(path, JSON.stringify(backup), { mode: 0o600, flag: "wx" });
    summary.recoveryBackup = fileURLToPath(path);
  }
  for (const table of ["approvals", "petty_cash_voucher_lines", "finance_posting_events",
    "petty_cash_vouchers", "fixed_assets", "journal_entries", "accounts", "branches"]) {
    const ids = [...plan(table)];
    if (!ids.length) continue;
    const result = await client.query(`DELETE FROM ${quote(table)} WHERE id::text=ANY($1::text[])`, [ids]);
    assert.equal(result.rowCount, ids.length, `Unexpected deletion count for ${table}`);
  }
  await client.query("UPDATE company_settings SET value=$1 WHERE key=$2",
    [JSON.stringify(mappings), "finance_account_mappings"]);
  assert.deepEqual(await fingerprint(), retainedBefore, "A retained record was changed or cascaded away");
  const removedReferenceIds = [...plan("accounts"), ...plan("journal_entries")];
  if (removedReferenceIds.length) {
    const pattern = referencePattern(removedReferenceIds);
    for (const table of tables) {
      if (table === "admin_activity_logs") continue;
      const result = await client.query(`SELECT EXISTS(SELECT 1 FROM ${quote(table)} t
        WHERE to_jsonb(t)::text ~ $1) AS dangling`, [pattern]);
      assert.equal(result.rows[0].dangling, false, `A retained ${table} row references removed finance history`);
    }
  }
  const actualMappings = object((await client.query("SELECT value FROM company_settings WHERE key=$1",
    ["finance_account_mappings"])).rows[0].value);
  for (const branch of outlets) assert.deepEqual(effectiveMappings(actualMappings, branch), effectiveMappings(originalMappings, branch));
  const sharedBefore = listed("accounts").filter(a => a.branch === "All Branches");
  const sharedAfter = (await client.query("SELECT * FROM accounts WHERE branch=$1", ["All Branches"])).rows;
  assert.deepEqual(sharedAfter, sharedBefore, "Shared accounts changed");
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({ ...summary, retainedRecordFingerprintsMatch: true,
    protectedMappingsUnchanged: true, sharedAccountsUnchanged: true }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error("Cleanup aborted without committing:", error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
