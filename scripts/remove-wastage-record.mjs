// One-time cleanup for the explicitly requested WS-2026-001 record.
// Default mode is rollback-only and verifies that the other wastage rows are unchanged.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const targetNo = "WS-2026-001";
const target = {
  date: "2026-10-03",
  branch: "Riffa Branch",
  item: "BISHAWER RICE ",
  qtyMilli: 12000n,
  unit: "kg",
  unitCostMilli: 270n,
  reason: "Over-production",
};
const quote = value => `"${value.replaceAll('"', '""')}"`;

assert(process.argv.includes("--approved-wastage-entry"),
  "The explicit one-entry wastage cleanup scope is required");
assert(process.argv.includes("--preview-database"),
  "Select the connected preview database explicitly");
assert(process.env.NODE_ENV !== "production" && process.env.USE_PRODUCTION_DATABASE !== "true",
  "This command must not silently switch to a production target");
assert(process.env.NEON_DATABASE_URL || process.env.DATABASE_URL,
  "The preview database connection is not configured");

const apply = process.argv.includes("--apply");
const client = new Client({
  connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL,
});
const tableHash = async (table, excludeId = null) => {
  const params = excludeId === null ? [] : [excludeId];
  return (await client.query(
    `SELECT count(*)::int AS count,
       md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) AS hash
     FROM ${quote(table)} t
     ${excludeId === null ? "" : "WHERE id::text<>$1"}`,
    params,
  )).rows[0];
};

await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='60s'");
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await client.query(
    `LOCK TABLE public.wastage, public.inventory_transactions, public.finance_posting_events,
     public.approvals, public.journal_entries, public.inventory_items
     IN SHARE ROW EXCLUSIVE MODE`,
  );

  const result = await client.query(
    `SELECT to_jsonb(w)::text AS raw FROM wastage w WHERE no=$1 FOR UPDATE`,
    [targetNo],
  );
  assert.equal(result.rowCount, 1, `Expected exactly one ${targetNo} record`);
  const rawRow = result.rows[0].raw;
  const row = JSON.parse(rawRow);
  assert.equal(String(row.date).slice(0, 10), target.date);
  assert.equal(row.branch, target.branch);
  assert.equal(row.item, target.item);
  assert.equal(BigInt(Math.round(Number(row.qty) * 1000)), target.qtyMilli);
  assert.equal(row.unit, target.unit);
  assert.equal(BigInt(Math.round(Number(row.unit_cost) * 1000)), target.unitCostMilli);
  assert.equal(row.reason, target.reason);
  const rowId = String(row.id);

  const sourceTables = (await client.query(
    `SELECT table_name FROM information_schema.columns
     WHERE table_schema='public' AND column_name IN ('source_type','source_id')
     GROUP BY table_name HAVING count(DISTINCT column_name)=2 ORDER BY table_name`,
  )).rows.map(record => record.table_name);
  const directSourceRefs = [];
  for (const table of sourceTables) {
    const refs = await client.query(
      `SELECT count(*)::int AS n FROM ${quote(table)}
       WHERE source_type='wastage' AND source_id=ANY($1::text[])`,
      [[rowId, targetNo]],
    );
    if (refs.rows[0].n) directSourceRefs.push({ table, count: refs.rows[0].n });
  }
  assert.deepEqual(directSourceRefs, [],
    "This wastage record has linked source rows; inspect and reverse them before deleting");

  const journalReferenceCount = (await client.query(
    `SELECT count(*)::int AS n FROM journal_entries
     WHERE reference_no=$1 OR description ILIKE '%' || $1 || '%'`,
    [targetNo],
  )).rows[0].n;
  assert.equal(journalReferenceCount, 0,
    "A journal directly references this wastage record; inspect before deleting");

  const itemMatches = (await client.query(
    `SELECT count(*)::int AS n FROM inventory_items
     WHERE lower(trim(item))=lower(trim($1))
       AND lower(trim(location)) IN (lower(trim($2)), lower(trim(regexp_replace($2,'\\s+Branch$',''))))`,
    [row.item, row.branch],
  )).rows[0].n;
  assert.equal(itemMatches, 0,
    "A matching branch inventory item exists; confirm whether stock must be adjusted");

  const before = await tableHash("wastage");
  const othersBefore = await tableHash("wastage", rowId);
  const backupText = JSON.stringify({ table: "wastage", rowJson: rawRow });
  let backupPath;
  if (apply) {
    const dir = path.join(root, "generated-artifacts/wastage-cleanup");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    backupPath = path.join(dir, `${targetNo}-before-${Date.now()}.json.gz`);
    await writeFile(`${backupPath}.tmp`, gzipSync(backupText), { mode: 0o600 });
    await rename(`${backupPath}.tmp`, backupPath);
    assert.equal(gunzipSync(await readFile(backupPath)).toString(), backupText,
      "Recovery copy verification failed");
  }

  const deleted = await client.query(
    `DELETE FROM wastage WHERE id=$1 AND no=$2`,
    [row.id, targetNo],
  );
  assert.equal(deleted.rowCount, 1);
  assert.equal((await client.query(`SELECT count(*)::int n FROM wastage WHERE no=$1`, [targetNo])).rows[0].n, 0);
  assert.deepEqual(await tableHash("wastage", rowId), othersBefore,
    "Another wastage record changed");

  let restorationVerified = false;
  if (!apply) {
    await client.query(
      `INSERT INTO wastage SELECT * FROM jsonb_populate_record(NULL::wastage,$1::jsonb)`,
      [rawRow],
    );
    assert.deepEqual(await tableHash("wastage"), before,
      "Rollback restoration verification failed");
    restorationVerified = true;
  }

  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    mode: apply ? "COMMITTED" : "ROLLED BACK AFTER VERIFIED RESTORE",
    removed: apply ? targetNo : null,
    inventoryChanged: false,
    financeChanged: false,
    otherWastageRecordsPreserved: true,
    recoveryBackup: backupPath,
    restorationVerified,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
