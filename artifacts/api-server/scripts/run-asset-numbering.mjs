// Bundles and runs scripts/asset-numbering.ts with the workspace PostgreSQL driver.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scripts = path.dirname(fileURLToPath(import.meta.url));
const temp = await mkdtemp(path.join(os.tmpdir(), "asset-migration-"));
const bundle = path.join(temp, "asset-numbering.cjs");
try {
  await build({
    entryPoints: [path.join(scripts, "asset-numbering.ts")],
    outfile: bundle, bundle: true, platform: "node", format: "cjs", external: ["pg-native"], logLevel: "silent",
    nodePaths: [path.resolve(scripts, "../../../lib/db/node_modules")],
  });
  const result = spawnSync(process.execPath, [bundle, ...process.argv.slice(2)], { stdio: "inherit" });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temp, { recursive: true, force: true });
}
