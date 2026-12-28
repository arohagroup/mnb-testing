// Bundles and runs scripts/add-cit-accounts.ts against COA_DATABASE_URL.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scripts = path.dirname(fileURLToPath(import.meta.url));
const temp = await mkdtemp(path.join(os.tmpdir(), "cit-accounts-"));
const bundle = path.join(temp, "add-cit-accounts.cjs");
try {
  await build({
    entryPoints: [path.join(scripts, "add-cit-accounts.ts")],
    outfile: bundle, bundle: true, platform: "node", format: "cjs", external: ["pg-native"], logLevel: "silent",
    alias: { "@workspace/db": path.join(scripts, "coa-database.ts") },
    nodePaths: [path.resolve(scripts, "../../../lib/db/node_modules")],
  });
  const result = spawnSync(process.execPath, ["--no-warnings", bundle, ...process.argv.slice(2)], { stdio: "inherit" });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temp, { recursive: true, force: true });
}
