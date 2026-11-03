// One-time cleanup for the eight explicitly approved H26 opening-stock adjustments.
// Default mode reverses and restores inside a rollback-only transaction.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decimal, journalMovement, milli } from "./lib/pos-invoice-reset.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const expectedAdjustments = new Map([
  ["STK-OPEN-HOORA-20260827", "Hoora"],
  ["STK-OPEN-MUHARRAQ-20260827", "Muharraq"],
  ["STK-OPEN-JUFFAIR-20260827", "Juffair"],
  ["STK-OPEN-ISA-TOWN-20260827", "Isa Town"],
  ["STK-OPEN-ZALLAQ-20260827", "Zallaq"],
  ["STK-OPEN-RIFFA-20260827", "Riffa"],
  ["STK-OPEN-NUWAIDRAT-20260827", "Nuwaidrat"],
  ["STK-OPEN-BUDAIYA-20260827", "Budaiya"],
]);
const quote = value => `"${value.replaceAll('"', '""')}"`;

assert(process.argv.includes("--approved-eight-opening-adjustments"),
  "Explicit approval to remove the eight posted opening adjustments is required");
assert(process.argv.includes("--preview-database"),
  "Select the approved preview database explicitly");
assert(process.env.NODE_ENV !== "production" && process.env.USE_PRODUCTION_DATABASE !== "true",
  "This one-time command must not silently switch to a production target");
assert(process.env.NEON_DATABASE_URL || process.env.DATABASE_URL,
  "The preview database connection is not configured");

const apply = process.argv.includes("--apply");
const client = new Client({
  connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL,
});
const deletedTables = [
  "finance_posting_events",
  "inventory_transactions",
  "approvals",
  "journal_entries",
  "stock_adjustments",
];
const rawBackup = {};
const targetIds = new Map();
let tablesWithId = new Set();

const idsFor = table => [...(targetIds.get(table) ?? [])];
const readRows = async (table, rowIds) => {
  const result = await client.query(
    `SELECT to_jsonb(t)::text AS raw FROM ${quote(table)} t
     ${rowIds ? "WHERE id::text=ANY($1::text[])" : ""} ORDER BY id::text`,
    rowIds ? [rowIds] : [],
  );
  return {
    raw: result.rows.map(row => row.raw),
    rows: result.rows.map(row => JSON.parse(row.raw)),
  };
};
const fingerprint = async (table, exclude = [], ignoreFields = []) => {
  const params = [];
  const clauses = [];
  if (tablesWithId.has(table)) {
    params.push(exclude);
    clauses.push(`id::text<>ALL($${params.length}::text[])`);
  } else {
    assert.equal(exclude.length, 0, `Cannot exclude rows from ${table} without an id column`);
  }
  const expression = ignoreFields.length
    ? `(to_jsonb(t) - $${params.length + 1}::text[])`
    : "to_jsonb(t)";
  if (ignoreFields.length) params.push(ignoreFields);
  return (await client.query(
    `SELECT count(*)::int AS count,
      md5(coalesce(string_agg(md5(${expression}::text),'' ORDER BY md5(${expression}::text)),'')) AS hash
     FROM ${quote(table)} t ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}`,
    params,
  )).rows[0];
};
const parseLines = row => Array.isArray(row.lines) ? row.lines : JSON.parse(row.lines || "[]");
const stockStatus = (stock, minimum) => stock <= 0 ? "Critical" : stock <= minimum ? "Low" : "OK";

await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='120s'");
  await client.query("SET LOCAL TIME ZONE 'UTC'");

  const publicTables = (await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
  )).rows.map(row => row.tablename);
  tablesWithId = new Set((await client.query(
    `SELECT DISTINCT table_name FROM information_schema.columns
     WHERE table_schema='public' AND column_name='id'`,
  )).rows.map(row => row.table_name));
  await client.query(
    `LOCK TABLE ${publicTables.map(quote).join(",")} IN SHARE ROW EXCLUSIVE MODE`,
  );

  const adjustmentRows = (await client.query(
    `SELECT * FROM stock_adjustments WHERE no=ANY($1::text[]) ORDER BY id`,
    [[...expectedAdjustments.keys()]],
  )).rows;
  assert.equal(adjustmentRows.length, expectedAdjustments.size,
    "The exact eight expected opening adjustments were not found; no changes made");
  for (const adjustment of adjustmentRows) {
    assert.equal(expectedAdjustments.get(adjustment.no), adjustment.branch,
      `Unexpected branch for ${adjustment.no}`);
    assert.equal(adjustment.type, "Opening Stock", `Unexpected adjustment type for ${adjustment.no}`);
    assert.equal(adjustment.status, "Posted", `Unexpected adjustment status for ${adjustment.no}`);
    const lines = parseLines(adjustment);
    assert.equal(lines.length, 5, `Unexpected line count for ${adjustment.no}`);
    assert(lines.every(line => line.itemId && line.item && line.unit && line.unitCost !== undefined),
      `Unexpected source line details for ${adjustment.no}`);
  }
  const adjustmentIds = adjustmentRows.map(row => String(row.id));
  targetIds.set("stock_adjustments", new Set(adjustmentIds));

  const movements = (await client.query(
    `SELECT * FROM inventory_transactions
     WHERE source_type='stock_adjustment' AND source_id=ANY($1::text[]) ORDER BY source_id,line_no`,
    [adjustmentIds],
  )).rows;
  assert.equal(movements.length, 40, "Expected exactly 40 linked posted stock movements");
  const adjustmentById = new Map(adjustmentRows.map(row => [String(row.id), row]));
  const itemDeltas = new Map();
  const movementKeys = new Set();
  for (const movement of movements) {
    const adjustment = adjustmentById.get(String(movement.source_id));
    assert(adjustment, "A movement references an unexpected adjustment");
    assert.equal(movement.status, "Posted", "A linked stock movement is not posted");
    assert.equal(movement.event_type, "posted", "A linked movement has an unexpected event type");
    assert.equal(movement.branch, adjustment.branch, "A movement branch does not match its adjustment");
    const line = parseLines(adjustment)[Number(movement.line_no)];
    assert(line, `Missing source line ${movement.line_no} for ${adjustment.no}`);
    assert.equal(movement.inventory_item_id, line.itemId, "A movement item does not match its source line");
    assert.equal(movement.item_name, line.item, "A movement name does not match its source line");
    assert.equal(movement.unit, line.unit, "A movement unit does not match its source line");
    assert.equal(
      milli(movement.quantity),
      milli(line.actualQty) - milli(line.systemQty),
      "A movement quantity differs from its approved opening-stock line",
    );
    assert.equal(milli(movement.unit_cost), milli(line.unitCost), "A movement cost differs from its source line");
    const movementKey = `${movement.source_id}:${movement.line_no}`;
    assert(!movementKeys.has(movementKey), `Duplicate movement line ${movementKey}`);
    movementKeys.add(movementKey);
    const itemId = String(movement.inventory_item_id);
    itemDeltas.set(itemId, (itemDeltas.get(itemId) ?? 0n) + milli(movement.quantity));
  }
  assert.equal(movementKeys.size, 40);
  const itemIds = [...itemDeltas.keys()];
  assert.equal(itemIds.length, 40, "Expected 40 distinct branch inventory items");
  targetIds.set("inventory_transactions", new Set(movements.map(row => String(row.id))));
  targetIds.set("inventory_items", new Set(itemIds));

  const items = (await client.query(
    `SELECT * FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [itemIds],
  )).rows;
  assert.equal(items.length, 40, "A linked opening-stock item is missing");
  const itemBalancesAfter = {};
  for (const item of items) {
    const linked = movements.filter(row => row.inventory_item_id === item.id);
    assert(linked.length > 0 && linked.every(row => row.branch === item.location),
      `Movement location does not match item ${item.id}`);
    assert(linked.every(row => row.unit === item.unit),
      `A linked movement uses a different stock unit for ${item.id}`);
    const current = milli(item.current_stock);
    const next = current - itemDeltas.get(String(item.id));
    const minimum = Number(item.min_stock);
    assert(Number.isFinite(minimum), `Invalid minimum-stock value for ${item.id}`);
    itemBalancesAfter[item.id] = {
      current_stock: decimal(next),
      status: stockStatus(Number(next) / 1000, minimum),
    };
  }

  const events = (await client.query(
    `SELECT * FROM finance_posting_events
     WHERE source_type='stock_adjustment' AND source_id=ANY($1::text[]) ORDER BY source_id`,
    [adjustmentIds],
  )).rows;
  assert.equal(events.length, 8, "Expected exactly eight linked finance posting events");
  assert(events.every(event => event.event_type === "posted" && event.status === "Posted" && event.journal_id),
    "A linked finance event is not a complete posted event");
  assert.equal(new Set(events.map(event => String(event.source_id))).size, 8,
    "A source adjustment has duplicate finance events");
  const journalIds = [...new Set(events.map(event => String(event.journal_id)))];
  assert.equal(journalIds.length, 8, "Expected one unique posted journal per adjustment");
  const journals = (await client.query(
    `SELECT * FROM journal_entries WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [journalIds],
  )).rows;
  assert.equal(journals.length, 8, "A linked journal entry is missing");
  assert(journals.every(journal => journal.status === "Posted"),
    "A linked journal is not posted");
  const otherJournalEvents = (await client.query(
    `SELECT count(*)::int AS n FROM finance_posting_events
     WHERE journal_id=ANY($1::text[])
       AND NOT (source_type='stock_adjustment' AND source_id=ANY($2::text[]) AND event_type='posted')`,
    [journalIds, adjustmentIds],
  )).rows[0].n;
  assert.equal(otherJournalEvents, 0, "A target journal is referenced by another finance event");

  const approvals = (await client.query(
    `SELECT * FROM approvals
     WHERE source_type='stock_adjustment' AND source_id=ANY($1::text[]) ORDER BY id`,
    [adjustmentIds],
  )).rows;
  assert.equal(approvals.length, 8, "Expected exactly eight linked approval records");
  assert(approvals.every(row => row.source_type === "stock_adjustment"),
    "Unexpected approval record type");

  const sourceReferenceColumns = (await client.query(
    `SELECT table_name FROM information_schema.columns
     WHERE table_schema='public' AND column_name IN ('source_type','source_id')
     GROUP BY table_name HAVING count(DISTINCT column_name)=2 ORDER BY table_name`,
  )).rows.map(row => row.table_name);
  const expectedReferenceCounts = new Map([
    ["approvals", 8],
    ["finance_posting_events", 8],
    ["inventory_transactions", 40],
  ]);
  for (const table of sourceReferenceColumns) {
    const n = (await client.query(
      `SELECT count(*)::int AS n FROM ${quote(table)}
       WHERE source_type='stock_adjustment' AND source_id=ANY($1::text[])`,
      [adjustmentIds],
    )).rows[0].n;
    assert.equal(n, expectedReferenceCounts.get(table) ?? 0,
      `Unexpected linked source records in ${table}`);
  }

  const itemReferenceColumns = (await client.query(
    `SELECT table_name,column_name FROM information_schema.columns
     WHERE table_schema='public' AND column_name='inventory_item_id'`,
  )).rows;
  for (const column of itemReferenceColumns) {
    const n = (await client.query(
      `SELECT count(*)::int AS n FROM ${quote(column.table_name)}
       WHERE ${quote(column.column_name)}::text=ANY($1::text[])`,
      [itemIds],
    )).rows[0].n;
    assert.equal(n, column.table_name === "inventory_transactions" ? movements.length : 0,
      `Unexpected linked inventory-item references in ${column.table_name}`);
  }

  const accounts = await readRows("accounts");
  const accountDeltas = journalMovement(journals, accounts.rows);
  const accountIds = [...accountDeltas.keys()];
  assert(accountIds.length > 0, "The linked journals have no account effects");
  targetIds.set("finance_posting_events", new Set(events.map(row => String(row.id))));
  targetIds.set("approvals", new Set(approvals.map(row => String(row.id))));
  targetIds.set("journal_entries", new Set(journalIds));
  targetIds.set("accounts", new Set(accountIds));

  const accountBalancesAfter = Object.fromEntries(accountIds.map(id => {
    const account = accounts.rows.find(row => row.id === id);
    assert(account, `Missing account ${id} from a posted opening-stock journal`);
    return [id, decimal(milli(account.balance) - accountDeltas.get(id))];
  }));

  for (const table of [
    "stock_adjustments", "inventory_transactions", "finance_posting_events",
    "approvals", "journal_entries",
  ]) {
    rawBackup[table] = (await readRows(table, idsFor(table))).raw;
  }
  rawBackup.inventory_items = (await readRows("inventory_items", itemIds)).raw;
  rawBackup.accounts = (await readRows("accounts", accountIds)).raw;

  const before = {}, retained = {};
  for (const table of publicTables) {
    before[table] = await fingerprint(table);
    retained[table] = await fingerprint(table, idsFor(table));
  }
  const itemDetailsBefore = Object.fromEntries(items.map(item => [
    item.id, { current_stock: String(item.current_stock), status: item.status },
  ]));
  const accountDetailsBefore = Object.fromEntries(accounts.rows
    .filter(row => accountIds.includes(row.id))
    .map(row => [row.id, { balance: String(row.balance), updated_at: row.updated_at }]));

  let backupPath;
  if (apply) {
    const dir = path.join(root, "generated-artifacts/stock-adjustment-cleanup");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    backupPath = path.join(dir, `before-${Date.now()}.json.gz`);
    const backupText = JSON.stringify({
      metadata: {
        kind: "Explicitly approved cleanup of eight posted opening-stock adjustments",
        adjustmentNumbers: [...expectedAdjustments.keys()],
        inventoryItemsAfter: itemBalancesAfter,
        accountBalancesAfter,
        beforeFingerprints: before,
      },
      tables: Object.fromEntries(Object.entries(rawBackup)
        .map(([table, rows]) => [table, rows.map(row => JSON.parse(row))])),
    });
    await writeFile(`${backupPath}.tmp`, gzipSync(backupText), { mode: 0o600 });
    await rename(`${backupPath}.tmp`, backupPath);
    assert.equal(gunzipSync(await readFile(backupPath)).toString(), backupText,
      "Recovery copy verification failed");
  }

  for (const table of deletedTables) {
    const ids = idsFor(table);
    if (!ids.length) continue;
    const result = await client.query(
      `DELETE FROM ${quote(table)} WHERE id::text=ANY($1::text[])`,
      [ids],
    );
    assert.equal(result.rowCount, ids.length, `Unexpected deleted row count in ${table}`);
  }
  for (const [itemId, values] of Object.entries(itemBalancesAfter)) {
    assert.equal((await client.query(
      `UPDATE inventory_items SET current_stock=$1,status=$2 WHERE id=$3`,
      [values.current_stock, values.status, itemId],
    )).rowCount, 1);
  }
  for (const [accountId, balance] of Object.entries(accountBalancesAfter)) {
    assert.equal((await client.query(
      `UPDATE accounts SET balance=$1,updated_at=NOW() WHERE id=$2`,
      [balance, accountId],
    )).rowCount, 1);
  }

  for (const table of publicTables) {
    assert.deepEqual(await fingerprint(table, idsFor(table)), retained[table],
      `Unrelated ${table} records changed`);
  }
  const itemsAfter = (await client.query(
    `SELECT id,current_stock,status FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id`,
    [itemIds],
  )).rows;
  assert.equal(itemsAfter.length, 40);
  for (const item of itemsAfter) {
    assert.equal(String(item.current_stock), itemBalancesAfter[item.id].current_stock);
    assert.equal(item.status, itemBalancesAfter[item.id].status);
  }
  for (const [accountId, balance] of Object.entries(accountBalancesAfter)) {
    assert.equal((await client.query(
      `SELECT balance::text FROM accounts WHERE id=$1`,
      [accountId],
    )).rows[0]?.balance, balance);
  }

  let restorationVerified = false;
  if (!apply) {
    for (const table of [
      "stock_adjustments", "journal_entries", "approvals",
      "inventory_transactions", "finance_posting_events",
    ]) {
      const raw = rawBackup[table];
      if (!raw.length) continue;
      await client.query(
        `INSERT INTO ${quote(table)}
         SELECT * FROM jsonb_populate_recordset(NULL::${quote(table)},$1::jsonb)`,
        [`[${raw.join(",")}]`],
      );
    }
    for (const [itemId, values] of Object.entries(itemDetailsBefore)) {
      await client.query(
        `UPDATE inventory_items SET current_stock=$1,status=$2 WHERE id=$3`,
        [values.current_stock, values.status, itemId],
      );
    }
    for (const [accountId, values] of Object.entries(accountDetailsBefore)) {
      await client.query(
        `UPDATE accounts SET balance=$1,updated_at=$2 WHERE id=$3`,
        [values.balance, values.updated_at, accountId],
      );
    }
    for (const table of publicTables) {
      assert.deepEqual(await fingerprint(table), before[table],
        `Rollback restoration verification failed for ${table}`);
    }
    restorationVerified = true;
  }

  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    mode: apply ? "COMMITTED" : "ROLLED BACK AFTER VERIFIED RESTORE",
    deleted: Object.fromEntries(deletedTables.map(table => [table, idsFor(table).length])),
    reversedStockItems: Object.keys(itemBalancesAfter).length,
    postedJournalsReversed: journalIds.length,
    accountsAdjusted: accountIds.length,
    resultingStock: Object.values(itemBalancesAfter),
    unrelatedPurchasesAndProductionPreserved: true,
    restorationVerified,
    backupPath,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
