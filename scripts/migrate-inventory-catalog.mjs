import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
// Match the application's selector exactly; mode flags do not prove isolation.
const production = process.env.NODE_ENV === "production";
const connectionString = production
  ? process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL
  : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("No configured database target.");
if (production && !process.env.NEON_DATABASE_URL && !process.env.PRODUCTION_NEON_DATABASE_URL) {
  throw new Error("Managed production schema changes belong to Publish, not this external-database migration.");
}
const targetSource = production && process.env.PRODUCTION_NEON_DATABASE_URL
  ? "PRODUCTION_NEON_DATABASE_URL" : process.env.NEON_DATABASE_URL ? "NEON_DATABASE_URL" : "DATABASE_URL";
const external = targetSource !== "DATABASE_URL";
let url;
try { url = new URL(connectionString); } catch { throw new Error("Invalid configured database URL."); }
if (external) url.searchParams.set("sslmode", "verify-full");
const pool = new Pool({ connectionString: url.href,
  ...(external ? { ssl: { rejectUnauthorized: true, ca: readFileSync("/etc/ssl/certs/ca-certificates.crt", "utf8") } } : {}) });
const client = await pool.connect().catch(error => {
  console.error("Could not connect for the catalog migration.", error.code || "CONNECTION_FAILED");
  process.exit(1);
});
const apply = process.argv.includes("--apply");
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('inventory_catalog_migration'))");
  const snapshot = async () => (await client.query(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg((to_jsonb(i)-'catalog_id')::text,'' ORDER BY id),'')) AS hash
    FROM inventory_items i`)).rows[0];
  const before = await snapshot();
  await client.query(readFileSync(new URL("../lib/db/migrations/inventory-catalog.sql", import.meta.url), "utf8"));
  const after = await snapshot();
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("Existing stock values changed; refusing migration.");
  const audit = (await client.query(`SELECT
    (SELECT count(*)::int FROM inventory_catalog) AS catalog_items,
    count(*) FILTER(WHERE catalog_id IS NOT NULL)::int AS linked_stock_rows,
    count(*) FILTER(WHERE catalog_id IS NULL)::int AS review_stock_rows FROM inventory_items`)).rows[0];
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({ applied: apply, targetSource,
    existingStockUnchanged: true, ...audit }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  // Do not print connection diagnostics that could contain credentials.
  console.error("Inventory catalog migration failed and was rolled back.", error.code || "CHECK_FAILED");
  process.exitCode = 1;
} finally { client.release(); await pool.end(); }
