// Asset-number migration. Dry run unless --apply is given.
//   migrate  [--apply] [--set FA-0001:IT:2026-12-21 ...]
//   rollback [--apply]
import pg from "pg";
import { migrateAssetNumbers, rollbackAssetNumbers, type MigrationOverrides } from "../src/lib/asset-numbering";

const [command, ...args] = process.argv.slice(2);
const url = process.env.ASSET_MIGRATION_DATABASE_URL;
if (!url || !["migrate", "rollback"].includes(command)) {
  console.error("Usage: ASSET_MIGRATION_DATABASE_URL=... (migrate|rollback) [--apply] [--set FA-0001:Department:YYYY-MM-DD]");
  process.exit(1);
}
const apply = args.includes("--apply");
const overrides: MigrationOverrides = {};
args.forEach((arg, index) => {
  if (args[index - 1] !== "--set") return;
  const [number, department, capitalisationDate] = arg.split(":");
  overrides[number] = { department: department || undefined, capitalisationDate: capitalisationDate || undefined };
});

async function main() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='10s'");
    const result = command === "migrate"
      ? await migrateAssetNumbers(client, overrides, "Asset numbering migration")
      : await rollbackAssetNumbers(client, "Asset numbering rollback");
    console.log(JSON.stringify(result, null, 2));
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    console.log(apply ? "Committed." : "Dry run: rolled back, nothing changed.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
