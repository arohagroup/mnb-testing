import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const tests = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(tests, "../../..");
const temp = await mkdtemp(path.join(tests, ".dashboard-tests-"));
try {
  const unit = path.join(temp, "metrics.test.mjs");
  await build({ entryPoints: [path.join(tests, "executive-overview-metrics.test.ts")], outfile: unit, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  const result = spawnSync(process.execPath, ["--test", unit], { stdio: "inherit" });
  if (result.status !== 0) throw Error("Dashboard calculation tests failed");
  if (process.argv.includes("--read-only-database")) {
    const { Client } = createRequire(path.join(root, "lib/db/package.json"))("pg");
    const connectionString = process.env.PRODUCTION_NEON_DATABASE_URL;
    if (!connectionString) throw Error("Read-only database target is not configured");
    const client = new Client({ connectionString });
    await client.connect();
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout='30s'");
      const probe = path.join(temp, "probe.mjs");
      await build({
        entryPoints: [path.join(tests, "finance/executive-overview-readonly.ts")], outfile: probe,
        bundle: true, platform: "node", format: "esm", logLevel: "silent",
        alias: { "@workspace/db": path.join(tests, "finance/finance-test-db.ts") },
        external: ["express"],
      });
      const payload = await (await import(pathToFileURL(probe).href)).run(client);
      if (process.argv.includes("--save-test-payload")) {
        // Local test fixture only; never loaded by the application.
        await writeFile("/tmp/executive-dashboard-readonly-payload.json", JSON.stringify(payload));
      }
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      await client.end();
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
