// A full restore rehearsal in a disposable database, never in the application database.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, chmod, access } from "node:fs/promises";
import { connect, fingerprints, output, save } from "./database.mjs";
const { client, url, Client } = await connect();
const verificationName = `rms_backup_check_${Date.now()}`;
const file = `${output}/before-reset.dump`;
const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || "5432",
  PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
  PGDATABASE: "heliumdb" };
function command(name, args) {
  const result = spawnSync(name, args, { env, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
  assert.equal(result.status, 0, `${name} failed; no reset is permitted.`);
}
let verifier;
try {
  assert.equal((await client.query("SELECT 1 FROM company_settings WHERE key='demo_dataset'")).rows.length, 0,
    "A demo dataset already exists. A new reset requires renewed approval and a separately reviewed backup location.");
  let existingArchive = false;
  try { await access(file); existingArchive = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
  assert.equal(existingArchive, false, "Refusing to overwrite the preserved pre-reset backup.");
  const before = await fingerprints(client);
  command("pg_dump", ["--format=custom", "--no-owner", "--no-acl", "--file", file]);
  await chmod(file, 0o600);
  await client.query(`CREATE DATABASE "${verificationName}" TEMPLATE template0`);
  command("pg_restore", ["--exit-on-error", "--single-transaction", "--no-owner", "--no-acl", "--dbname", verificationName, file]);
  const target = new URL(url);
  target.pathname = `/${verificationName}`;
  verifier = new Client({ connectionString: target.toString() });
  await verifier.connect();
  const restored = await fingerprints(verifier);
  assert.deepEqual(restored, before, "Restored rows differ from the backup source.");
  const columns = (await client.query(`SELECT table_name,column_name,data_type,is_nullable,column_default
    FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`)).rows;
  const constraints = (await client.query(`SELECT conrelid::regclass::text AS table_name, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY conrelid::regclass::text,conname`)).rows;
  await save("schema.json", { columns, constraints });
  const settings = (await client.query(`SELECT key,value FROM company_settings WHERE key IN
    ('finance_account_mappings','petty_cash_config','fiscal_year_start_month')`)).rows;
  const tax = (await client.query("SELECT * FROM tax_settings")).rows;
  const branches = (await client.query("SELECT id,code,name,type,status FROM branches ORDER BY name")).rows;
  const payments = (await client.query("SELECT id,name,type,enabled FROM payment_methods ORDER BY id")).rows;
  await save("configuration.json", { settings, tax, branches, payments });
  await save("backup-verification.json", { verified: true, target: "isolated local development",
    file, sha256: createHash("sha256").update(await readFile(file)).digest("hex"),
    tables: before, restoredTables: restored, verifiedAt: new Date().toISOString() });
  console.log(`Backup restored successfully; ${Object.keys(before).length} tables match by exact row count and content hash.`);
} finally {
  await verifier?.end();
  await client.query(`DROP DATABASE IF EXISTS "${verificationName}"`);
  await client.end();
}
