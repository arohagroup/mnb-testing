import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tests = path.dirname(fileURLToPath(import.meta.url));
const artifact = path.resolve(tests, "../..");
const temp = await mkdtemp(path.join(artifact, ".finance-tests-inventory-"));
try {
  const out = path.join(temp, "inventory.test.mjs");
  const fixture = path.join(tests, "workflow-db.ts");
  await build({
    entryPoints: [path.join(tests, "workflow-api.test.ts")], outfile: out,
    bundle: true, platform: "node", format: "esm", external: ["express", "drizzle-orm"],
    alias: { "@workspace/db": fixture }, logLevel: "silent",
    plugins: [{
      name: "isolated-posting-dependencies",
      setup(build) {
        build.onResolve({ filter: /(?:finance-posting|inventory-posting)$/ }, args => {
          if (/(?:procurement-entries|wastage-posting)\.ts$/.test(args.importer)) return { path: fixture };
          return undefined;
        });
      },
    }],
  });
  const adjustments = path.join(temp, "adjustments.test.mjs");
  await build({
    entryPoints: [path.join(tests, "../finance/stock-adjustment-accounting.test.ts")], outfile: adjustments,
    bundle: true, platform: "node", format: "esm", logLevel: "silent",
  });
  const result = spawnSync(process.execPath, ["--test", out, adjustments], {
    cwd: path.resolve(artifact, "../.."), stdio: "inherit", env: { ...process.env, NODE_ENV: "production" },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally { await rm(temp, { recursive: true, force: true }); }
