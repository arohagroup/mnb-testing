import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(testsDir, "..");
const root = path.resolve(artifactDir, "../..");
const temp = await mkdtemp(path.join(artifactDir, ".purchase-tests-"));
try {
  const output = path.join(temp, "purchase.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "purchase/purchase.test.ts")],
    outfile: output, bundle: true, platform: "node", format: "esm",
    alias: { "@workspace/db": path.join(testsDir, "purchase/test-db.ts") },
    external: ["express"], logLevel: "silent",
  });
  const result = spawnSync(process.execPath, ["--test", output], {
    cwd: root, stdio: "inherit", env: { ...process.env, NODE_ENV: "production", PURCHASE_REPO_ROOT: root },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally { await rm(temp, { recursive: true, force: true }); }
