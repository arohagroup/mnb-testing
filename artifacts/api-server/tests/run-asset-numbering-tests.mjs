// Runs against a throwaway local PostgreSQL cluster; never touches application data.
import { build } from "esbuild";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tests = path.dirname(fileURLToPath(import.meta.url));
const temp = await mkdtemp(path.join(os.tmpdir(), "asset-numbering-"));
const bundle = path.join(tests, `.asset-numbering-${process.pid}.cjs`);
const data = path.join(temp, "db");
const port = "55441";
let started = false;
try {
  execFileSync("initdb", ["-D", data, "--auth=trust", "--no-locale", "-U", "postgres"], { stdio: "ignore" });
  execFileSync("pg_ctl", ["-D", data, "-o", `-p ${port} -h 127.0.0.1 -k ${temp}`, "-l", path.join(temp, "log"), "-w", "start"], { stdio: "ignore" });
  started = true;
  await build({
    entryPoints: [path.join(tests, "asset-numbering/asset-numbering.test.ts")],
    outfile: bundle, bundle: true, platform: "node", format: "cjs", external: ["pg-native"], logLevel: "silent",
    nodePaths: [path.resolve(tests, "../../../lib/db/node_modules")],
  });
  const result = spawnSync(process.execPath, ["--test", bundle], {
    stdio: "inherit",
    env: { ...process.env, ASSET_TEST_DATABASE_URL: `postgres://postgres@127.0.0.1:${port}/postgres` },
  });
  process.exitCode = result.status ?? 1;
} finally {
  if (started) execFileSync("pg_ctl", ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" });
  await rm(temp, { recursive: true, force: true });
  await rm(bundle, { force: true });
}
