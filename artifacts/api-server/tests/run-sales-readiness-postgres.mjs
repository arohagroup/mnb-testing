import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(path.join(root, "lib/db/package.json"));
const { Client } = require("pg");
const client = new Client({ connectionString: process.env.DATABASE_URL });
const dir = await mkdtemp(path.join(root, "artifacts/api-server/.sales-readiness-"));
try {
  await client.connect();
  const target = (await client.query("SELECT current_database() name, inet_server_addr()::text host")).rows[0];
  assert.equal(target.name, "heliumdb", "Refusing a non-local test database");
  assert(!target.host || ["127.0.0.1", "::1"].includes(target.host), "Refusing a remote test host");
  await client.query("BEGIN");
  const outfile = path.join(dir, "tests.mjs");
  await build({
    entryPoints: [path.join(root, "artifacts/api-server/tests/sales-readiness/postgres.ts")],
    outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent",
    alias: { "@workspace/db/schema": path.join(root, "lib/db/src/schema/index.ts"), "@workspace/db": path.join(root, "artifacts/api-server/tests/sales-readiness/test-db.ts") },
    external: ["express", "drizzle-orm", "drizzle-orm/*"],
  });
  await (await import(pathToFileURL(outfile).href)).run(client);
  await client.query("ROLLBACK");
  console.log("PASS: all test changes rolled back; shared database was never connected.");
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end().catch(() => {});
  await rm(dir, { recursive: true, force: true });
}
