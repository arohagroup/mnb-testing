import pg from "pg";
import { readFile } from "node:fs/promises";

const production = process.argv.includes("--production");
const dryRun = process.argv.includes("--dry-run");
if (production && !dryRun && process.env.CONFIRM_PURCHASE_RETURNS_MIGRATION !== "YES") {
  throw new Error("Review the additive migration and set CONFIRM_PURCHASE_RETURNS_MIGRATION=YES.");
}
const connectionString = production
  ? process.env.PRODUCTION_NEON_DATABASE_URL
  : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Selected database is not configured.");
// Preserve hostname verification explicitly, rather than relying on require's changing semantics.
const url = new URL(connectionString);
if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");
const pool = new pg.Pool({ connectionString: url.toString(), connectionTimeoutMillis: 10000 });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL search_path TO public");
  await client.query("SET LOCAL lock_timeout='10s'");
  const counts = async () => (await client.query(`SELECT
    (SELECT COUNT(*) FROM purchase_entries)::text AS invoices,
    (SELECT COUNT(*) FROM purchase_orders)::text AS orders,
    (SELECT COUNT(*) FROM vendor_payments)::text AS payments,
    (SELECT COUNT(*) FROM goods_receiving)::text AS receipts,
    (SELECT COUNT(*) FROM journal_entries)::text AS journals`)).rows[0];
  const before = await counts();
  await client.query(await readFile(new URL("../migrations/20261016_purchase_returns.sql", import.meta.url), "utf8"));
  if (JSON.stringify(before) !== JSON.stringify(await counts())) throw new Error("Existing record counts changed.");
  await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  console.log(JSON.stringify({ environment: production ? "production" : "development", dryRun, existingRecordsPreserved: true, applied: !dryRun }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
