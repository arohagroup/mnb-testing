import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { maintenanceClient } from "./database.mjs";
const require = createRequire(new URL("../../../artifacts/api-server/package.json", import.meta.url));
const { build } = require("esbuild");
await mkdir("generated-artifacts/demo-reset", { recursive: true });
await build({ entryPoints: ["artifacts/api-server/src/lib/reporting-start-date.ts"],
  outfile: "generated-artifacts/demo-reset/reporting-start-test.mjs", bundle: true, format: "esm", platform: "node" });
const base = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development",
  USE_PRODUCTION_DATABASE: "false", DATABASE_URL: "postgresql://test:test@helium/heliumdb" };
function run(code, env = {}, args = []) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", code, ...args],
    { env: { ...base, ...env }, encoding: "utf8" });
}
const guarded = 'import {connect} from "./scripts/src/demo/database.mjs"; await connect();';
test("demo reset rejects production mode before connecting", () => {
  const result = run(guarded, { NODE_ENV: "production" }, ["--", "--development-only"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Production mode is forbidden/);
});
test("demo reset requires explicit development approval flag", () => {
  const result = run(guarded);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Explicit --development-only/);
});
test("demo reset refuses external and remote database targets", () => {
  for (const env of [{ NEON_DATABASE_URL: "postgresql://test:test@remote.invalid/demo" },
    { DATABASE_URL: "postgresql://test:test@remote.invalid/heliumdb" },
    { DATABASE_URL: "postgresql://test:test@helium/production" }]) {
    const result = run(guarded, env, ["--", "--development-only"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Refusing an external|Only the local|Unexpected development/);
  }
});
test("demo reset rejects any configured local production target", () => {
  const result = run(guarded, { PRODUCTION_NEON_DATABASE_URL: base.DATABASE_URL }, ["--", "--development-only"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Production target cannot be ruled out/);
});
const readDate = `
  import {reportingStartDate} from "./generated-artifacts/demo-reset/reporting-start-test.mjs";
  const reader={query:async()=>({rows:[{value:JSON.stringify({label:"DEMO DATA — NOT REAL BUSINESS PERFORMANCE",from:"2025-10-01"})}]})};
  console.log(await reportingStartDate(reader));
`;
test("production reports retain their existing live cutoff even with a demo marker", () => {
  const result = run(readDate, { NODE_ENV: "production" });
  assert.equal(result.status, 0); assert.equal(result.stdout.trim(), "2026-10-02");
});
test("external development reports retain their existing cutoff", () => {
  const result = run(readDate, { NEON_DATABASE_URL: "postgresql://test:test@external.invalid/demo" });
  assert.equal(result.status, 0); assert.equal(result.stdout.trim(), "2026-10-02");
});
test("only explicitly labelled local demo reports use the demo history", () => {
  const result = run(readDate);
  assert.equal(result.status, 0); assert.equal(result.stdout.trim(), "2025-10-01");
});
test("an unmarked local database keeps its normal cutoff", () => {
  const result = run(`import {reportingStartDate} from "./generated-artifacts/demo-reset/reporting-start-test.mjs";
    console.log(await reportingStartDate({query:async()=>({rows:[]})}));`);
  assert.equal(result.status, 0); assert.equal(result.stdout.trim(), "2026-10-02");
});
test("an invalid demo date is rejected instead of silently altering periods", () => {
  const result = run(readDate.replace("2025-10-01", "2025-02-30"));
  assert.notEqual(result.status, 0); assert.match(result.stderr, /Invalid demo reporting start/);
});
test("maintenance lock consolidation is forbidden without all-table write locks", () => {
  assert.throws(() => maintenanceClient({ query() {} }, false), /all public tables/);
});
test("maintenance uses a real common advisory lock and leaves accounting queries unchanged", async () => {
  const calls = [];
  const client = maintenanceClient({ query: async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; } }, true);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["finance:A"]);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["inventory:B"]);
  await client.query("SELECT * FROM accounts FOR UPDATE");
  assert.equal(calls[0].params[0], calls[1].params[0]);
  assert.match(calls[0].sql, /pg_advisory_xact_lock/);
  assert.deepEqual(calls[2], { sql: "SELECT * FROM accounts FOR UPDATE", params: undefined });
});
