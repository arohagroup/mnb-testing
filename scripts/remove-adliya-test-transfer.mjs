// Removes one approved test-only transfer outside the eight restaurant outlets.
// Default mode performs and verifies a full rollback/restore rehearsal.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile, rename, readFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decimal, milli, journalMovement } from "./lib/pos-invoice-reset.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const branches = ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"];
const testPrefix = "TEST-ST-";
const transferLocation = "Adliya Block 338";
const quote = value => `"${value.replaceAll('"', '""')}"`;
assert(process.argv.includes("--approved-adliya-test-transfer"), "Explicit test-transfer cleanup approval is required");
assert(process.argv.includes("--preview-database"), "Select the approved preview connection explicitly");
assert(process.env.NODE_ENV !== "production" && process.env.USE_PRODUCTION_DATABASE !== "true",
  "The approved command targets the current preview connection; do not silently switch targets");
const apply = process.argv.includes("--apply");
const { Client: PgClient } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const client = new PgClient({ connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL });
const allowedStockSetupSources = new Set(["stock_transfer", "stock_transfer_test_setup"]);
const tablesForBackup = [
  "inventory_items", "inventory_transactions", "stock_transfers",
  "finance_posting_events", "journal_entries", "accounts",
];
const ids = new Map();
const rawBackup = {};
let tablesWithId = new Set();
const idsFor = table => [...(ids.get(table) || [])];
const readRows = async (table, rowIds) => {
  const result = await client.query(`SELECT to_jsonb(t)::text AS raw FROM ${quote(table)} t
    ${rowIds ? "WHERE id::text=ANY($1::text[])" : ""} ORDER BY id::text`, rowIds ? [rowIds] : []);
  return { raw: result.rows.map(row => row.raw), rows: result.rows.map(row => JSON.parse(row.raw)) };
};
const fingerprint = async (table, exclude = [], ignoreFields = []) => {
  const params = [];
  const clauses = [];
  if (tablesWithId.has(table)) {
    params.push(exclude);
    clauses.push(`id::text<>ALL($${params.length}::text[])`);
  } else {
    assert.equal(exclude.length, 0, `Cannot exclude keyed rows from ${table} without an id column`);
  }
  const expression = ignoreFields.length
    ? `(to_jsonb(t) - $${params.length + 1}::text[])`
    : "to_jsonb(t)";
  if (ignoreFields.length) params.push(ignoreFields);
  return (await client.query(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg(md5(${expression}::text),'' ORDER BY md5(${expression}::text)),'')) AS hash
    FROM ${quote(table)} t ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}`,
  params)).rows[0];
};

await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='120s'");
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const publicTables = (await client.query(`SELECT tablename FROM pg_tables
    WHERE schemaname='public' ORDER BY tablename`)).rows.map(row => row.tablename);
  tablesWithId = new Set((await client.query(`SELECT DISTINCT table_name FROM information_schema.columns
    WHERE table_schema='public' AND column_name='id'`)).rows.map(row => row.table_name));
  await client.query(`LOCK TABLE ${publicTables.map(quote).join(",")} IN SHARE ROW EXCLUSIVE MODE`);

  const transferItemRows = (await client.query(`SELECT id,item,category,location,current_stock,
    min_stock,unit,unit_cost,status FROM inventory_items WHERE location=$1 ORDER BY id`,
  [transferLocation])).rows;
  assert.equal(transferItemRows.length, 1, "Unexpected Adliya inventory; no changes made");
  const adliyaItem = transferItemRows[0];
  assert(adliyaItem.id.startsWith(`${testPrefix}AD-`) && adliyaItem.item.startsWith("TEST - Stock Transfer Flow") &&
    adliyaItem.category === "Test Data", "Adliya item is not the expected test fixture");
  const otherLocations = (await client.query(`SELECT DISTINCT location FROM inventory_items
    WHERE NOT (lower(trim(location))=ANY($1::text[]) OR lower(trim(location))='central kitchen')
    ORDER BY location`, [branches.map(b => b.toLowerCase())]))
    .rows.map(row => row.location);
  assert.deepEqual(otherLocations.map(s => s.toLowerCase()), [transferLocation.toLowerCase()],
    "Additional outside-branch inventory requires review");

  const transferCandidates = (await client.query(`SELECT t.* FROM stock_transfers t
    WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(t.lines,'[]'::jsonb)) line
      WHERE line->>'destinationItemId'=$1 OR line->>'sourceItemId'=$1
    ) ORDER BY t.id`, [adliyaItem.id])).rows;
  assert.equal(transferCandidates.length, 1, "Expected exactly one linked stock-transfer record");
  const transfer = transferCandidates[0];
  assert.equal(transfer.from_location, "Central Kitchen");
  assert.equal(transfer.to_location, transferLocation);
  assert.equal(transfer.status, "Received");
  const lines = Array.isArray(transfer.lines) ? transfer.lines : JSON.parse(transfer.lines);
  assert.equal(lines.length, 1, "Unexpected test transfer line count");
  const line = lines[0];
  assert.equal(line.destinationItemId, adliyaItem.id);
  assert(typeof line.sourceItemId === "string" && line.sourceItemId.startsWith(`${testPrefix}CK-`));
  assert(line.item.startsWith("TEST - Stock Transfer Flow"));
  const itemIds = [...new Set([line.sourceItemId, line.destinationItemId])];
  assert.equal(itemIds.length, 2);
  const linkedItems = (await client.query(`SELECT * FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id`,
    [itemIds])).rows;
  assert.equal(linkedItems.length, 2);
  assert(linkedItems.every(item => item.category === "Test Data" && item.item.startsWith("TEST - Stock Transfer Flow")));
  assert.equal(linkedItems.find(item => item.id === line.sourceItemId)?.location, "Central Kitchen");
  assert.equal(linkedItems.find(item => item.id === line.destinationItemId)?.location, transferLocation);

  const movementRows = (await client.query(`SELECT * FROM inventory_transactions
    WHERE inventory_item_id=ANY($1::text[]) ORDER BY id`, [itemIds])).rows;
  assert(movementRows.length >= 2 && movementRows.every(row => allowedStockSetupSources.has(row.source_type) &&
    row.status === "Posted"), "Unexpected inventory movement tied to test items");
  const events = (await client.query(`SELECT * FROM finance_posting_events
    WHERE source_type='stock_transfer' AND source_id=$1 ORDER BY event_type`, [String(transfer.id)])).rows;
  assert.equal(events.length, 2, "Unexpected number of linked transfer events");
  assert(events.every(event => event.status === "Posted" && event.journal_id));
  assert.deepEqual(events.map(event => event.event_type).sort(), ["dispatched", "received"]);
  const journalIds = [...new Set(events.map(event => event.journal_id))];
  assert.equal(journalIds.length, 2, "Both posted transfer legs must have their own journals");
  const journals = (await client.query(`SELECT * FROM journal_entries WHERE id=ANY($1::text[]) ORDER BY id`,
    [journalIds])).rows;
  assert.equal(journals.length, 2);
  assert(journals.every(journal => journal.status === "Posted"));
  const externalEventReferences = (await client.query(`SELECT count(*)::int AS n FROM finance_posting_events
    WHERE journal_id=ANY($1::text[]) AND NOT (source_type='stock_transfer' AND source_id=$2)`,
  [journalIds, String(transfer.id)])).rows[0].n;
  assert.equal(externalEventReferences, 0, "A different source also references a target journal");

  ids.set("inventory_items", new Set(itemIds));
  ids.set("inventory_transactions", new Set(movementRows.map(row => String(row.id))));
  ids.set("stock_transfers", new Set([String(transfer.id)]));
  ids.set("finance_posting_events", new Set(events.map(row => String(row.id))));
  ids.set("journal_entries", new Set(journalIds));
  const accountData = await readRows("accounts");
  const deltas = journalMovement(journals, accountData.rows);
  const accountIds = [...deltas.keys()];
  assert.equal(accountIds.length, 4, "Unexpected transfer account footprint");
  ids.set("accounts", new Set(accountIds));

  const columns = (await client.query(`SELECT table_name,column_name FROM information_schema.columns
    WHERE table_schema='public' AND column_name='inventory_item_id'`)).rows;
  const itemReferences = [];
  for (const column of columns) {
    const rows = await client.query(`SELECT count(*)::int AS n FROM ${quote(column.table_name)}
      WHERE ${quote(column.column_name)}::text=ANY($1::text[])`, [itemIds]);
    const count = rows.rows[0].n;
    if (column.table_name === "inventory_transactions") assert.equal(count, movementRows.length);
    else assert.equal(count, 0, `Protected ${column.table_name} rows reference the test items`);
    itemReferences.push([column.table_name, count]);
  }
  const approvalCount = (await client.query(`SELECT count(*)::int AS n FROM approvals
    WHERE source_type='stock_transfer' AND source_id=$1`, [String(transfer.id)])).rows[0].n;
  assert.equal(approvalCount, 0, "An approval record still references the test transfer");

  for (const table of tablesForBackup) rawBackup[table] = (await readRows(table, idsFor(table))).raw;
  const before = {}, retained = {};
  for (const table of publicTables) {
    before[table] = await fingerprint(table);
    retained[table] = await fingerprint(table, idsFor(table));
  }
  const accountStructureBefore = await fingerprint("accounts", [], ["balance", "updated_at"]);
  const accountBalancesAfter = Object.fromEntries(accountIds.map(id => [
    id, decimal(milli(accountData.rows.find(row => row.id === id).balance) - deltas.get(id)),
  ]));
  const metadata = {
    kind: "Explicitly approved one-off Adliya test stock transfer cleanup",
    transferId: String(transfer.id), invoiceItems: itemIds, accountBalancesAfter,
    beforeFingerprints: before, retainedReferenceChecks: itemReferences,
  };
  const backupText = `{"metadata":${JSON.stringify(metadata)},"tables":{${Object.entries(rawBackup)
    .map(([table, rows]) => `${JSON.stringify(table)}:[${rows.join(",")}]`).join(",")}}}`;
  let backupPath;
  if (apply) {
    const dir = path.join(root, "generated-artifacts/stock-transfer-cleanup");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    backupPath = path.join(dir, `before-${Date.now()}.json.gz`);
    await writeFile(`${backupPath}.tmp`, gzipSync(backupText), { mode: 0o600 });
    await rename(`${backupPath}.tmp`, backupPath);
    assert.equal(gunzipSync(await readFile(backupPath)).toString(), backupText, "Recovery copy verification failed");
  }

  const deleteOrder = ["finance_posting_events", "inventory_transactions", "journal_entries",
    "stock_transfers", "inventory_items"];
  for (const table of deleteOrder) {
    const rowIds = idsFor(table);
    if (!rowIds.length) continue;
    const result = await client.query(`DELETE FROM ${quote(table)} WHERE id::text=ANY($1::text[])`, [rowIds]);
    assert.equal(result.rowCount, rowIds.length, `Unexpected deleted row count: ${table}`);
  }
  for (const [id, balance] of Object.entries(accountBalancesAfter)) {
    assert.equal((await client.query("UPDATE accounts SET balance=$1,updated_at=NOW() WHERE id=$2",
      [balance, id])).rowCount, 1);
  }
  for (const table of publicTables) {
    assert.deepEqual(await fingerprint(table, idsFor(table)), retained[table],
      `Unrelated ${table} records changed`);
  }
  assert.deepEqual(await fingerprint("accounts", [], ["balance", "updated_at"]), accountStructureBefore);
  for (const id of itemIds) assert.equal((await client.query(
    "SELECT count(*)::int AS n FROM inventory_items WHERE id=$1", [id])).rows[0].n, 0);

  let restorationVerified = false;
  if (!apply) {
    for (const table of ["inventory_items", "stock_transfers", "journal_entries",
      "finance_posting_events", "inventory_transactions"]) {
      if (!rawBackup[table].length) continue;
      await client.query(`INSERT INTO ${quote(table)}
        SELECT * FROM jsonb_populate_recordset(NULL::${quote(table)},$1::jsonb)`,
      [`[${rawBackup[table].join(",")}]`]);
    }
    await client.query(`UPDATE accounts a SET balance=b.balance,updated_at=b.updated_at
      FROM jsonb_populate_recordset(NULL::accounts,$1::jsonb) b WHERE a.id=b.id`,
    [`[${rawBackup.accounts.join(",")}]`]);
    for (const table of publicTables) assert.deepEqual(await fingerprint(table), before[table],
      `Restoration verification failed for ${table}`);
    restorationVerified = true;
  }
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    mode: apply ? "COMMITTED" : "ROLLED BACK AFTER VERIFIED RESTORE",
    deleted: Object.fromEntries(deleteOrder.map(table => [table, idsFor(table).length])),
    reversedPostedJournals: journalIds.length, adjustedAccounts: accountIds.length,
    unrelatedAndEightBranchDataPreserved: true, restorationVerified, backupPath,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
