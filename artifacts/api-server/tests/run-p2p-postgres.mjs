import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, "../../..");
const { Client } = createRequire(path.join(root, "lib/db/package.json"))("pg");
const disposable = process.argv.includes("--disposable-local");
if (!disposable && !process.env.API_TEST_DATABASE_URL) throw Error("An isolated API_TEST_DATABASE_URL is required; no fallback is allowed.");
const connectionString = disposable ? "postgresql://runner@127.0.0.1:55439/p2p_disposable" : process.env.API_TEST_DATABASE_URL;
const target = value => { if (!value) return ""; const u = new URL(value); return `${u.hostname.toLowerCase()}:${u.port || 5432}:${u.pathname}`; };
const testTarget = target(connectionString);
const comparisons = ["DATABASE_URL", "NEON_DATABASE_URL", "PRODUCTION_NEON_DATABASE_URL", "BACKUP_DATABASE_URL"]
  .map(k => target(process.env[k])).filter(Boolean);
assert(comparisons.length && !comparisons.includes(testTarget), "Test database isolation could not be demonstrated.");
const tmp = await mkdtemp(path.join(dir, ".p2p-tests-"));
const client = new Client({ connectionString });
try {
  await client.connect();
  if (disposable) {
    const meta = (await client.query("SELECT current_database() AS name, inet_server_addr()::text AS host")).rows[0];
    assert.equal(meta.name, "p2p_disposable");
    assert(["127.0.0.1", "127.0.0.1/32"].includes(meta.host), "Disposable PostgreSQL must use loopback.");
  }
  await client.query("BEGIN");
  const tables = ["accounts", "journal_entries", "finance_posting_events", "company_settings", "goods_receiving",
    "goods_receiving_returns", "purchase_entries", "inventory_items", "inventory_transactions", "vendor_payments",
    "purchase_returns", "purchase_orders", "purchase_order_lines", "vendors", "bank_accounts", "tax_settings",
    "branches", "inventory_catalog", "inventory_item_unit_conversions", "opening_balance_batches",
    "opening_balance_lines", "opening_balance_settlements"];
  for (const table of tables) {
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`);
    assert((await client.query("SELECT $1::regclass::oid<>$2::regclass::oid AS isolated", [table, `public.${table}`])).rows[0].isolated);
    const serials = (await client.query(`SELECT column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1 AND column_default LIKE 'nextval(%'`, [table])).rows;
    for (const { column_name } of serials) {
      const sequence = `p2p_${table}_${column_name}`;
      await client.query(`CREATE TEMP SEQUENCE ${sequence}`);
      await client.query(`ALTER TABLE pg_temp.${table} ALTER COLUMN ${column_name} SET DEFAULT nextval('pg_temp.${sequence}')`);
    }
  }
  // Every write must resolve to one of the shadow tables, never the public clone.
  await client.query("SET LOCAL search_path TO pg_temp");
  const outfile = path.join(tmp, "p2p.mjs");
  await build({ entryPoints: [path.join(dir, "finance/p2p-postgres.ts")], outfile,
    bundle: true, platform: "node", format: "esm", logLevel: "silent",
    alias: { "@workspace/db": path.join(dir, "finance/finance-test-db.ts"),
      "@workspace/db/schema": path.join(dir, "pos-payments/pos-payment-schema-test-db.ts") },
    external: ["express", "drizzle-orm"],
  });
  let depth = 0;
  const pinned = { async query(sql, params) {
    if (sql.trim() === "BEGIN") return client.query(`SAVEPOINT p2p_${++depth}`);
    if (sql.trim() === "COMMIT") return client.query(`RELEASE SAVEPOINT p2p_${depth--}`);
    if (sql.trim() === "ROLLBACK") {
      const name = `p2p_${depth--}`;
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      return client.query(`RELEASE SAVEPOINT ${name}`);
    }
    return client.query(sql, params);
  } };
  await (await import(pathToFileURL(outfile).href)).run(pinned);
  await client.query("ROLLBACK");
  console.log("PASS: P2P API lifecycle used only temporary tables and temporary sequences in the isolated test database.");
} catch (error) {
  // Do not print connection details from database driver errors.
  console.error(error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[database URL redacted]") : "P2P test failed");
  process.exitCode = 1;
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
  await rm(tmp, { recursive: true, force: true });
}
