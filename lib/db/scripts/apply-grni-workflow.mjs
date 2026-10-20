import pg from "pg";
import { readFile } from "node:fs/promises";

const production = process.argv.includes("--production");
const dryRun = process.argv.includes("--dry-run");
if (production && !dryRun && process.env.CONFIRM_GRNI_WORKFLOW_MIGRATION !== "YES") {
  throw new Error("Review this additive migration, then set CONFIRM_GRNI_WORKFLOW_MIGRATION=YES.");
}
const connectionString = production ? process.env.PRODUCTION_NEON_DATABASE_URL : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("The selected database is not configured.");
const url = new URL(connectionString);
if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");
const pool = new pg.Pool({ connectionString: url.toString(), connectionTimeoutMillis: 10000 });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  const counts = async () => (await client.query(`SELECT
    (SELECT count(*) FROM goods_receiving)::text AS receipts,
    (SELECT count(*) FROM purchase_entries)::text AS invoices,
    (SELECT count(*) FROM journal_entries)::text AS journals,
    (SELECT count(*) FROM inventory_items)::text AS items`)).rows[0];
  const before = await counts();
  for (const migration of ["20261019_inventory_transactions.sql", "20261020_grni_workflow.sql"]) {
    await client.query(await readFile(new URL(`../migrations/${migration}`, import.meta.url), "utf8"));
  }
  if (JSON.stringify(before) !== JSON.stringify(await counts())) throw new Error("Existing record counts unexpectedly changed.");
  await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  console.log(JSON.stringify({ environment: production ? "production" : "development", dryRun, existingRecordsPreserved: true }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally { client.release(); await pool.end(); }
