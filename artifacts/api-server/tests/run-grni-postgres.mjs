import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, "../../..");
const { Client } = createRequire(path.join(root, "lib/db/package.json"))("pg");
if (!process.argv.includes("--temporary-tables")) throw Error("Pass --temporary-tables; persistent tables are never test targets");
if (!process.env.DATABASE_URL) throw Error("Development DATABASE_URL is required");
const client = new Client({ connectionString: process.env.DATABASE_URL });
const tmp = await mkdtemp(path.join(dir, ".grni-tests-"));
await client.connect();
try {
  const target = (await client.query("SELECT current_database() AS name, inet_server_addr()::text AS host")).rows[0];
  assert.equal(target.name, "heliumdb", "Refusing a non-Replit-development target");
  assert(!target.host || ["127.0.0.1", "::1"].includes(target.host), "Refusing a remote target");
  const tables = ["vendors", "accounts", "journal_entries", "finance_posting_events", "company_settings",
    "goods_receiving", "goods_receiving_returns", "purchase_entries", "inventory_items", "inventory_transactions"];
  const fingerprints = async () => {
    const values = {};
    for (const table of tables) values[table] = (await client.query(
      `SELECT md5(COALESCE(string_agg(row_to_json(t)::text,'~' ORDER BY row_to_json(t)::text),'')) AS hash FROM public.${table} t`,
    )).rows[0].hash;
    return values;
  };
  const before = await fingerprints();
  await client.query("BEGIN");
  for (const table of tables) {
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES) ON COMMIT DROP`);
    assert((await client.query("SELECT $1::regclass::oid <> $2::regclass::oid AS isolated", [table, `public.${table}`])).rows[0].isolated);
  }
  // LIKE copies sequence defaults; replace them so even sequence counters stay untouched.
  for (const table of ["goods_receiving", "goods_receiving_returns", "purchase_entries"]) {
    await client.query(`CREATE TEMP SEQUENCE test_${table}_id`);
    await client.query(`ALTER TABLE ${table} ALTER COLUMN id SET DEFAULT nextval('pg_temp.test_${table}_id')`);
    await client.query(`ALTER SEQUENCE pg_temp.test_${table}_id OWNED BY pg_temp.${table}.id`);
  }
  const outfile = path.join(tmp, "grni.mjs");
  await build({
    entryPoints: [path.join(dir, "finance/grni-postgres.ts")], outfile, bundle: true,
    platform: "node", format: "esm", logLevel: "silent",
    alias: { "@workspace/db": path.join(dir, "finance/finance-test-db.ts") },
    external: ["express", "drizzle-orm"],
  });
  const pinned = {
    query(sql, params) {
      if (sql.trim() === "BEGIN") return client.query("SAVEPOINT grni_service");
      if (sql.trim() === "COMMIT") return client.query("RELEASE SAVEPOINT grni_service");
      if (sql.trim() === "ROLLBACK") return client.query("ROLLBACK TO SAVEPOINT grni_service");
      return client.query(sql, params);
    },
  };
  await (await import(pathToFileURL(outfile).href)).run(pinned);
  await client.query("ROLLBACK");
  assert.deepEqual(await fingerprints(), before, "Persistent data changed during test");
  console.log("PASS: GRNI workflow; persistent data and public sequence counters were not test targets.");
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
  await rm(tmp, { recursive: true, force: true });
}
