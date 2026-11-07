import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(testsDir, "..");
const outputDir = await mkdtemp(path.join(os.tmpdir(), "bank-reconciliation-tests-"));
const bundledTest = path.join(outputDir, "bank-reconciliation.test.mjs");

try {
  await build({
    entryPoints: [path.join(testsDir, "finance/bank-reconciliation.test.ts")],
    outfile: bundledTest,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const result = spawnSync(process.execPath, ["--test", bundledTest], {
    cwd: artifactDir,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  await rm(outputDir, { recursive: true, force: true });
}
