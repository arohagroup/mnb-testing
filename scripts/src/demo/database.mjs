import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
const { Client } = createRequire(new URL("../../../lib/db/package.json", import.meta.url))("pg");
export const output = "generated-artifacts/demo-reset";
export async function connect() {
  assert(process.argv.includes("--development-only"), "Explicit --development-only flag is required.");
  assert(process.env.USE_PRODUCTION_DATABASE === "false", "Development database mode must be explicit.");
  assert(process.env.NODE_ENV !== "production", "Production mode is forbidden.");
  assert(!process.env.NEON_DATABASE_URL, "Refusing an external development database.");
  const url = new URL(process.env.DATABASE_URL);
  assert(["localhost", "127.0.0.1", "::1", "[::1]", "helium", "heliumdb"].includes(url.hostname), "Only the local development server is allowed.");
  assert.equal(decodeURIComponent(url.pathname), "/heliumdb", "Unexpected development database.");
  if (process.env.PRODUCTION_NEON_DATABASE_URL) {
    const production = new URL(process.env.PRODUCTION_NEON_DATABASE_URL);
    assert(!["localhost", "127.0.0.1", "::1", "[::1]", "helium", "heliumdb"].includes(production.hostname), "Production target cannot be ruled out.");
  }
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const { rows: [target] } = await client.query("SELECT current_database() AS name, inet_server_addr()::text AS host");
  assert.equal(target.name, "heliumdb");
  assert(!target.host || ["127.0.0.1", "::1"].includes(target.host), "Nonlocal database server.");
  await mkdir(output, { recursive: true, mode: 0o700 });
  return { client, url, Client };
}
export async function tables(client) {
  return (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r => r.tablename);
}
export const identifier = value => {
  assert(/^[a-z_][a-z0-9_]*$/.test(value), "Unsafe database identifier");
  return `"${value}"`;
};
export async function fingerprints(client) {
  const result = {};
  for (const table of await tables(client)) {
    result[table] = (await client.query(`SELECT count(*)::int AS count,
      md5(coalesce(string_agg(to_jsonb(t)::text, '|' ORDER BY to_jsonb(t)::text),'')) AS hash
      FROM public.${identifier(table)} t`)).rows[0];
  }
  return result;
}
export async function save(name, data) {
  await writeFile(`${output}/${name}`, JSON.stringify(data, null, 2), { mode: 0o600 });
}
/** A maintenance run already write-locks every public table for its full
 * transaction. Reuse a real advisory lock rather than exhausting PostgreSQL's
 * finite shared lock table with tens of thousands of per-document locks.
 * Source-event uniqueness checks and all journal/inventory posting remain live.
 * This adapter is never used by the application or its concurrent workflows. */
export function maintenanceClient(client, allTablesWriteLocked) {
  assert.equal(allTablesWriteLocked, true, "Lock consolidation requires all public tables to be write-locked.");
  return {
    query(sql, params) {
      const compact = sql.trim().replace(/\s+/g, " ");
      return client.query(sql, compact === "SELECT pg_advisory_xact_lock(hashtext($1))"
        ? ["rms-demo-reset:isolated-development-writer"] : params);
    },
  };
}
