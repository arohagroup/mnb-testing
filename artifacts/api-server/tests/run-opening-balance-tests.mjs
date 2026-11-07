import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const output = await mkdtemp(path.join(os.tmpdir(), "opening-balance-tests-"));
try {
  const bundle = path.join(output, "opening-balances.cjs");
  await build({ entryPoints: [path.join(dir, "finance/opening-balances.test.ts")], outfile: bundle,
    bundle: true, platform: "node", format: "cjs", external: ["pg-native"], logLevel: "warning" });
  const result = spawnSync(process.execPath, ["--test", bundle], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally { await rm(output, { recursive: true, force: true }); }
