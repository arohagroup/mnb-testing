// Explicitly approved transaction cleanup; rollback and real restore verification by default.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile, rename, readFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decimal, milli, journalMovement, references } from "./lib/pos-invoice-reset.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const { build } = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url))("esbuild");
assert(process.argv.includes("--approved-pos-invoices"), "Explicit POS/source-history cleanup approval is required");
assert(process.argv.includes("--preview-database"), "Select the approved preview connection explicitly");
assert(process.env.NODE_ENV !== "production" && process.env.USE_PRODUCTION_DATABASE !== "true",
  "The approved command targets the current preview connection; do not silently switch targets");
const expectedCount = Number(process.argv.find(a => a.startsWith("--expected-count="))?.split("=")[1]);
assert(Number.isSafeInteger(expectedCount) && expectedCount > 0, "An approved positive invoice count is required");
const apply = process.argv.includes("--apply");
const bundle = await build({
  entryPoints: [path.join(root, "artifacts/api-server/src/lib/pos-einvoice.ts")],
  bundle: true, write: false, platform: "node", format: "esm", logLevel: "silent",
});
const { mapPosOrderToEInvoice } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const client = new Client({ connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL });
const quote = value => `"${value.replaceAll('"', '""')}"`;
const removeOrder = ["order_items", "order_payments", "qr_order_requests", "inventory_transactions",
  "finance_posting_events", "journal_entries", "orders"];
const insertOrder = ["orders", "order_items", "order_payments", "journal_entries",
  "finance_posting_events", "inventory_transactions", "qr_order_requests"];
const planned = new Map();
const rawBackup = {};
const idsFor = table => [...(planned.get(table) || [])];
const readRows = async (table, ids) => {
  const result = await client.query(`SELECT to_jsonb(t)::text AS raw FROM ${quote(table)} t
    ${ids ? "WHERE id::text=ANY($1::text[])" : ""} ORDER BY id::text`, ids ? [ids] : []);
  return { raw: result.rows.map(row => row.raw), rows: result.rows.map(row => JSON.parse(row.raw)) };
};
const fingerprint = async (table, exclude = [], ignoreFields = []) => {
  const expression = ignoreFields.length ? `(to_jsonb(t) - $2::text[])` : "to_jsonb(t)";
  const params = [exclude, ...(ignoreFields.length ? [ignoreFields] : [])];
  return (await client.query(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg(md5(${expression}::text),'' ORDER BY md5(${expression}::text)),'')) AS hash
    FROM ${quote(table)} t ${exclude.length ? "WHERE id::text<>ALL($1::text[])" : "WHERE cardinality($1::text[])=0"}`,
  params)).rows[0];
};
const getRegister = async () => {
  const rows = (await client.query(`SELECT o.*,f.id AS finance_event_id,f.status AS finance_status,f.reason,f.source_payload
    FROM orders o JOIN LATERAL (
      SELECT id,status,reason,source_payload FROM finance_posting_events
      WHERE source_type='pos_order' AND source_id=o.id::text AND event_type='served'
      ORDER BY updated_at DESC LIMIT 1
    ) f ON TRUE WHERE o.status='Served' ORDER BY o.id`)).rows;
  return rows.filter(row => mapPosOrderToEInvoice(row, {
    status: row.finance_status, reason: row.reason, source_payload: row.source_payload,
  }) !== null);
};

await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='120s'");
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const tables = (await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`))
    .rows.map(row => row.tablename);
  // One short maintenance transaction: prevent sales/stock/config writes racing the snapshot.
  await client.query(`LOCK TABLE ${tables.map(quote).join(",")} IN SHARE ROW EXCLUSIVE MODE`);
  const triggerRows = (await client.query(`SELECT c.relname,t.tgname FROM pg_trigger t
    JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname=ANY($1::text[])`,
  [[...removeOrder, "accounts", "inventory_items"]])).rows;
  assert.equal(triggerRows.length, 0, "Custom data triggers require review before deletion");
  const register = await getRegister();
  assert.equal(register.length, expectedCount, "Invoice count changed; no records were removed");
  assert(register.every(row => row.finance_status === "Posted"));
  assert.equal((await client.query("SELECT count(*)::int AS n FROM back_office_invoices")).rows[0].n, 0,
    "Standalone invoices require a separate dependency review");
  const orderIds = register.map(row => String(row.id));
  planned.set("orders", new Set(orderIds));
  for (const table of ["order_items", "order_payments", "qr_order_requests"]) {
    planned.set(table, new Set((await client.query(
      `SELECT id::text AS id FROM ${quote(table)} WHERE order_id::text=ANY($1::text[])`, [orderIds],
    )).rows.map(row => row.id)));
  }
  const events = (await client.query(`SELECT * FROM finance_posting_events
    WHERE source_type IN ('pos_order','pos_order_cost') AND source_id=ANY($1::text[])`, [orderIds])).rows;
  planned.set("finance_posting_events", new Set(events.map(row => String(row.id))));
  planned.set("journal_entries", new Set(events.map(row => row.journal_id).filter(Boolean)));
  planned.set("inventory_transactions", new Set((await client.query(`SELECT id FROM inventory_transactions
    WHERE source_type='pos_order' AND source_id=ANY($1::text[])`, [orderIds])).rows.map(row => String(row.id))));
  for (const table of removeOrder) {
    rawBackup[table] = (await readRows(table, idsFor(table))).raw;
  }
  const journals = rawBackup.journal_entries.map(row => JSON.parse(row));
  assert.equal(journals.length, idsFor("journal_entries").length, "Missing linked journal");
  const accountData = await readRows("accounts");
  const accountDeltas = journalMovement(journals, accountData.rows);
  const accountIds = [...accountDeltas.keys()];
  rawBackup.accounts = (await readRows("accounts", accountIds)).raw;
  const stockRows = rawBackup.inventory_transactions.map(row => JSON.parse(row));
  assert(stockRows.every(row => row.status === "Posted" && Number(row.quantity) < 0 &&
    row.unit_cost !== null && row.inventory_item_id), "Ambiguous stock movements require review");
  const itemIds = [...new Set(stockRows.map(row => row.inventory_item_id))];
  const itemData = await readRows("inventory_items", itemIds);
  assert.equal(itemData.rows.length, itemIds.length, "A consumed stock item is missing");
  assert(stockRows.every(row => {
    const item = itemData.rows.find(item => item.id === row.inventory_item_id);
    return row.unit.trim().toLowerCase() === item.unit.trim().toLowerCase() &&
      row.branch.trim().toLowerCase() === item.location.trim().toLowerCase();
  }), "Unit/branch conversions require separate review before stock restoration");
  rawBackup.inventory_items = itemData.raw;
  const costScale = (await client.query(`SELECT coalesce(numeric_scale,12)::int AS scale
    FROM information_schema.columns WHERE table_schema='public'
      AND table_name='inventory_items' AND column_name='unit_cost'`)).rows[0]?.scale;
  assert(Number.isInteger(costScale) && costScale >= 0 && costScale <= 12, "Unknown stock cost precision");
  // Restore captured quantities and captured costs, never reprice old use at today's cost.
  const stockPlan = (await client.query(`WITH deltas AS (
    SELECT inventory_item_id,sum(quantity) AS qty,sum(quantity*unit_cost) AS value
    FROM inventory_transactions WHERE id=ANY($1::text[]) GROUP BY inventory_item_id
  ) SELECT i.id,(i.current_stock::numeric-d.qty)::numeric(20,3)::text AS stock,
    round((i.current_stock::numeric*i.unit_cost-d.value)/(i.current_stock::numeric-d.qty),$2::int)::text AS unit_cost,
    (i.current_stock::numeric*i.unit_cost-d.value)::text AS restored_value_before_unit_cost_rounding,
    CASE WHEN i.current_stock::numeric-d.qty<=0 THEN 'Critical'
      WHEN i.current_stock::numeric-d.qty<=i.min_stock::numeric THEN 'Low' ELSE 'OK' END AS status
    FROM inventory_items i JOIN deltas d ON d.inventory_item_id=i.id
    ORDER BY i.id`, [idsFor("inventory_transactions"), costScale])).rows;
  assert(stockPlan.every(row => Number(row.stock) > 0 && Number(row.unit_cost) >= 0 &&
    Number.isFinite(Number(row.unit_cost))), "Invalid restored stock valuation");

  const keys = new Set();
  for (const [table, ids] of planned) for (const id of ids) if (!/^\d+$/.test(id)) keys.add(id);
  for (const row of register) {
    keys.add(row.order_no); keys.add(`POS-${row.order_no}`); keys.add(`pos:${row.id}`);
  }
  const columns = (await client.query(`SELECT table_name,column_name,data_type FROM information_schema.columns
    WHERE table_schema='public' ORDER BY table_name,ordinal_position`)).rows;
  const blockers = [];
  for (const table of tables) {
    if (table === "admin_activity_logs") continue; // Retain immutable audit evidence.
    const tableColumns = columns.filter(column => column.table_name === table);
    const refColumns = tableColumns.filter(column =>
      /(?:^|_)(?:order|journal|invoice|source|reference|ref)(?:_|$)/.test(column.column_name) ||
      ["json", "jsonb"].includes(column.data_type));
    if (!refColumns.length) continue;
    const hasId = tableColumns.some(column => column.column_name === "id");
    const rows = (await client.query(`SELECT ${hasId ? 'id::text AS record_id,' : ""}
      ${refColumns.map(column => quote(column.column_name)).join(",")} FROM ${quote(table)}
      ${idsFor(table).length ? "WHERE id::text<>ALL($1::text[])" : ""}`,
    idsFor(table).length ? [idsFor(table)] : [])).rows;
    for (const row of rows) {
      const matched = references(Object.fromEntries(Object.entries(row).filter(([key]) => key !== "record_id")), keys);
      if (matched.size) blockers.push({ table, id: row.record_id, references: [...matched].slice(0, 3) });
    }
  }
  assert.equal(blockers.length, 0, `Retained linked records need review: ${JSON.stringify(blockers.slice(0, 12))}`);
  const fullBefore = {}, retainedBefore = {}, structuralBefore = {};
  for (const table of tables) {
    fullBefore[table] = await fingerprint(table);
    const excluded = table === "accounts" ? accountIds : table === "inventory_items" ? itemIds : idsFor(table);
    retainedBefore[table] = await fingerprint(table, excluded);
  }
  structuralBefore.accounts = await fingerprint("accounts", [], ["balance", "updated_at"]);
  structuralBefore.inventory_items = await fingerprint("inventory_items", [], ["current_stock", "unit_cost", "status"]);
  const metadata = {
    format: 1, invoiceCount: register.length, beforeFingerprints: fullBefore,
    accountBalancesAfter: Object.fromEntries(accountIds.map(id => [id,
      decimal(milli(accountData.rows.find(row => row.id === id).balance) - accountDeltas.get(id))])),
    restoredStock: stockPlan, restorationInsertOrder: insertOrder,
    note: "Shared settings and unrelated data are preserved; restore accounts/inventory_items by UPDATE, not INSERT.",
  };
  // Construct from raw PostgreSQL JSON so original numeric and timestamp precision is preserved.
  const backupText = `{"metadata":${JSON.stringify(metadata)},"tables":{${Object.entries(rawBackup)
    .map(([table, rows]) => `${JSON.stringify(table)}:[${rows.join(",")}]`).join(",")}}}`;
  let backupPath;
  if (apply) {
    const dir = path.join(root, "generated-artifacts/pos-invoice-cleanup");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    backupPath = path.join(dir, `before-${Date.now()}.json.gz`);
    await writeFile(`${backupPath}.tmp`, gzipSync(backupText), { mode: 0o600 });
    await rename(`${backupPath}.tmp`, backupPath);
    assert.equal(gunzipSync(await readFile(backupPath)).toString(), backupText, "Recovery copy verification failed");
  }
  for (const table of removeOrder) {
    const ids = idsFor(table);
    if (!ids.length) continue;
    const result = await client.query(`DELETE FROM ${quote(table)} WHERE id::text=ANY($1::text[])`, [ids]);
    assert.equal(result.rowCount, ids.length, `Unexpected deleted row count: ${table}`);
  }
  for (const [id, balance] of Object.entries(metadata.accountBalancesAfter)) {
    assert.equal((await client.query("UPDATE accounts SET balance=$1,updated_at=NOW() WHERE id=$2",
      [balance, id])).rowCount, 1);
  }
  for (const row of stockPlan) {
    assert.equal((await client.query(`UPDATE inventory_items SET current_stock=$1,unit_cost=$2,status=$3 WHERE id=$4`,
      [row.stock, row.unit_cost, row.status, row.id])).rowCount, 1);
  }
  assert.equal((await getRegister()).length, 0, "The E-Invoice register is not empty");
  for (const table of tables) {
    const excluded = table === "accounts" ? accountIds : table === "inventory_items" ? itemIds : idsFor(table);
    assert.deepEqual(await fingerprint(table, excluded), retainedBefore[table], `Retained ${table} records changed`);
  }
  assert.deepEqual(await fingerprint("accounts", [], ["balance", "updated_at"]), structuralBefore.accounts);
  assert.deepEqual(await fingerprint("inventory_items", [], ["current_stock", "unit_cost", "status"]),
    structuralBefore.inventory_items);
  for (const row of (await readRows("accounts", accountIds)).rows) {
    assert.equal(milli(row.balance), milli(metadata.accountBalancesAfter[row.id]));
  }
  for (const row of (await readRows("inventory_items", itemIds)).rows) {
    const target = stockPlan.find(item => item.id === row.id);
    assert.equal(milli(row.current_stock), milli(target.stock));
    assert.equal(Number(row.unit_cost), Number(target.unit_cost));
    assert.equal(row.status, target.status);
  }
  let restoreVerified = false;
  if (!apply) {
    for (const table of insertOrder) {
      if (!rawBackup[table].length) continue;
      await client.query(`INSERT INTO ${quote(table)}
        SELECT * FROM jsonb_populate_recordset(NULL::${quote(table)},$1::jsonb)`,
      [`[${rawBackup[table].join(",")}]`]);
    }
    await client.query(`UPDATE accounts a SET balance=b.balance,updated_at=b.updated_at
      FROM jsonb_populate_recordset(NULL::accounts,$1::jsonb) b WHERE a.id=b.id`,
    [`[${rawBackup.accounts.join(",")}]`]);
    await client.query(`UPDATE inventory_items i SET current_stock=b.current_stock,unit_cost=b.unit_cost,status=b.status
      FROM jsonb_populate_recordset(NULL::inventory_items,$1::jsonb) b WHERE i.id=b.id`,
    [`[${rawBackup.inventory_items.join(",")}]`]);
    for (const table of tables) assert.deepEqual(await fingerprint(table), fullBefore[table],
      `Recovery verification failed for ${table}`);
    restoreVerified = true;
  }
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    mode: apply ? "COMMITTED" : "ROLLED BACK AFTER VERIFIED RESTORE",
    deleted: Object.fromEntries(removeOrder.map(table => [table, idsFor(table).length])),
    adjustedAccounts: accountIds.length, restoredInventoryItems: itemIds.length,
    retainedRecordsUnchanged: true, masterDataAndSharedSettingsPreserved: true,
    registerAfterDeletion: 0, restoreVerified, backupPath,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
