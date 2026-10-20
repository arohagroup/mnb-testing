import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(testsDir, "..");
const repoRoot = path.resolve(artifactDir, "../..");
const tempDir = await mkdtemp(path.join(artifactDir, ".pos-payment-tests-"));
const bundledTests = path.join(tempDir, "pos-payment-api.test.mjs");

try {
  await build({
    entryPoints: [path.join(testsDir, "pos-payments/pos-payment-api.test.ts")],
    outfile: bundledTests,
    bundle: true,
    platform: "node",
    format: "esm",
    alias: {
      "@workspace/db/schema": path.join(testsDir, "pos-payments/pos-payment-schema-test-db.ts"),
      "@workspace/db": path.join(testsDir, "pos-payments/pos-payment-test-db.ts"),
    },
    external: ["express", "drizzle-orm"],
    logLevel: "silent",
  });

  const result = spawnSync(
    process.execPath,
    ["--test", bundledTests],
    {
      stdio: "inherit",
      cwd: repoRoot,
      env: { ...process.env, NODE_ENV: "production" },
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  await rm(tempDir, { recursive: true, force: true });
}