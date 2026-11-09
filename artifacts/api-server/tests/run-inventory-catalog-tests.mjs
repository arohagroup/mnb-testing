import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const output = await mkdtemp(path.join(os.tmpdir(), "inventory-catalog-tests-"));
try {
  const bundle = path.join(output, "catalog.cjs");
  await build({ entryPoints: [path.join(dir, "inventory-catalog.test.ts")], outfile: bundle,
    bundle: true, platform: "node", format: "cjs", external: ["pg-native"], logLevel: "warning" });
  const result = spawnSync(process.execPath, ["--test", bundle], { stdio: "inherit",
    env: { ...process.env, INVENTORY_CATALOG_MIGRATION: path.resolve(dir, "../../../lib/db/migrations/inventory-catalog.sql") } });
  process.exitCode = result.status ?? 1;
} finally { await rm(output, { recursive: true, force: true }); }
