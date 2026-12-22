import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(scriptsDir, "../..");
const tempDir = await mkdtemp(path.join(artifactDir, ".voucher-migration-"));
const outFile = path.join(tempDir, "migrate-voucher-numbers.cjs");

try {
  await build({
    entryPoints: [path.join(scriptsDir, "migrate-voucher-numbers.ts")],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["pg-native"],
    logLevel: "silent",
  });

  const result = spawnSync(process.execPath, [outFile, ...process.argv.slice(2)], {
    cwd: artifactDir,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 0;
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
