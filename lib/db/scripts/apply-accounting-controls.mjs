import pg from "pg";
import { readFile } from "node:fs/promises";
const production = process.argv.includes("--production");
const dryRun = process.argv.includes("--dry-run");
if (production && !dryRun && process.env.CONFIRM_ACCOUNTING_MIGRATION !== "YES") {
  throw new Error("Set CONFIRM_ACCOUNTING_MIGRATION=YES after reviewing the additive migration.");
}
const connectionString = production ? process.env.PRODUCTION_NEON_DATABASE_URL : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("The selected database connection is not configured.");
const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 10000 });
const client = await pool.connect();
const snapshot = async () => (await client.query(`
  SELECT
  (SELECT md5(COALESCE(string_agg(concat_ws('|',id,code,name,type,parent_id,branch,status,balance::text),'~' ORDER BY id),'')) FROM accounts) AS accounts,
  (SELECT md5(COALESCE(string_agg(row_to_json(j)::text,'~' ORDER BY id),'')) FROM journal_entries j) AS journals
`)).rows[0];
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query("LOCK TABLE accounts,journal_entries IN SHARE ROW EXCLUSIVE MODE");
  const before = await snapshot();
  await client.query(await readFile(new URL("../migrations/20261005_accounting_controls.sql", import.meta.url), "utf8"));
  const after = await snapshot();
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("Existing account data or journal history changed unexpectedly.");
  const review = await client.query(`SELECT
    COUNT(*) FILTER (WHERE classification IS NULL) AS unclassified_accounts,
    COUNT(*) FILTER (WHERE is_group_account) AS group_accounts
    FROM accounts`);
  await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  console.log(JSON.stringify({ dryRun, existingDataPreserved: true, review: review.rows[0] }));
} catch (error) { await client.query("ROLLBACK"); throw error; }
finally { client.release(); await pool.end(); }
