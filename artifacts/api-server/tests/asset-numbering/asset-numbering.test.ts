import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import {
  allocateAssetNumber, ensureAssetNumberingSchema, migrateAssetNumbers, rollbackAssetNumbers,
} from "../../src/lib/asset-numbering";

const pool = new pg.Pool({ connectionString: process.env.ASSET_TEST_DATABASE_URL, max: 25 });
const input = { branch: "Hoora", department: "IT", category: "Laptop", capitalisationDate: "2026-12-21" };

async function transaction<T>(work: (client: pg.PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

before(async () => {
  await pool.query(`
    CREATE TABLE fixed_assets (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, category TEXT, branch TEXT, updated_at TIMESTAMPTZ);
    CREATE TABLE branches (name TEXT, code TEXT, status TEXT);
    CREATE TABLE approvals (source_type TEXT, source_id TEXT, source_no TEXT, status TEXT);
    INSERT INTO branches VALUES ('Hoora','HBN','Active'),('Sitra','SBN','Active'),('Nuwaidrat','SBN','Active');
  `);
  await ensureAssetNumberingSchema(pool);
});
after(() => pool.end());

test("simultaneous creations get unique, gap-free serials that restart monthly", async () => {
  const numbers = await Promise.all(Array.from({ length: 20 }, () => transaction(c => allocateAssetNumber(c, input))));
  assert.deepEqual([...numbers].sort(), Array.from({ length: 20 }, (_, i) => `MNB-HBN-IT-COM-2026-12-${String(i + 1).padStart(3, "0")}`));
  const january = await transaction(c => allocateAssetNumber(c, { ...input, capitalisationDate: "2027-01-05" }));
  assert.equal(january, "MNB-HBN-IT-COM-2027-01-001");
});

test("missing, inactive and duplicate codes block generation", async () => {
  await assert.rejects(allocateAssetNumber(pool, { ...input, category: "Vehicle" }), /has no asset code/);
  await assert.rejects(allocateAssetNumber(pool, { ...input, branch: "Sitra" }), /shared by/);
  await assert.rejects(allocateAssetNumber(pool, { ...input, capitalisationDate: "2026-02-30" }), /valid capitalisation date/);
  await pool.query(`UPDATE asset_segment_codes SET active=false WHERE kind='department' AND name='IT'`);
  await assert.rejects(allocateAssetNumber(pool, input), /inactive/);
  await pool.query(`UPDATE asset_segment_codes SET active=true`);
});

test("migration reports exceptions, maps old to new, is immutable and rolls back", async () => {
  await pool.query(`
    DELETE FROM asset_number_counters;
    INSERT INTO fixed_assets (id,code,category,branch) VALUES ('a','FA-0001','Laptop','Hoora'),('b','FA-0002','Laptop','Hoora');
    INSERT INTO approvals VALUES ('asset_purchase','a','FA-0001','Pending');
  `);
  const result = await transaction(c => migrateAssetNumbers(c, { "FA-0001": { department: "IT", capitalisationDate: "2026-12-21" } }, "test"));
  assert.equal(result.before, result.after);
  assert.deepEqual(result.migrated.map(row => [row.oldNumber, row.newNumber]), [["FA-0001", "MNB-HBN-IT-COM-2026-12-001"]]);
  assert.deepEqual(result.exceptions.map(row => [row.number, row.reason]), [["FA-0002", "Department is required."]]);
  assert.equal((await pool.query(`SELECT source_no FROM approvals`)).rows[0].source_no, "MNB-HBN-IT-COM-2026-12-001");
  await assert.rejects(pool.query(`UPDATE fixed_assets SET code='X' WHERE id='a'`), /cannot be edited/);
  await assert.rejects(pool.query(`INSERT INTO fixed_assets (id,code) VALUES ('c','MNB-HBN-IT-COM-2026-12-001')`), /duplicate key/);

  assert.deepEqual(await transaction(c => rollbackAssetNumbers(c, "test")), { restored: 1 });
  const { rows } = await pool.query(`SELECT code, legacy_code FROM fixed_assets ORDER BY code`);
  assert.deepEqual(rows, [{ code: "FA-0001", legacy_code: null }, { code: "FA-0002", legacy_code: null }]);
  const log = await pool.query(`SELECT action, old_number, new_number FROM asset_number_log ORDER BY id`);
  assert.deepEqual(log.rows.map(row => row.action), ["migration", "rollback"]);
});
