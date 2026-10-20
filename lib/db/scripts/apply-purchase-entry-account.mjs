import pg from "pg";
import { readFile } from "node:fs/promises";

const production = process.argv.includes("--production");
const dryRun = process.argv.includes("--dry-run");

if (production && !dryRun && process.env.CONFIRM_PURCHASE_ENTRY_ACCOUNT_MIGRATION !== "YES") {
  throw new Error("Set CONFIRM_PURCHASE_ENTRY_ACCOUNT_MIGRATION=YES after reviewing the additive migration.");
}

const connectionString = production
  ? process.env.PRODUCTION_NEON_DATABASE_URL
  : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("The selected database connection is not configured.");
}

const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 10_000 });
const client = await pool.connect();

try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");

  const before = await client.query("SELECT COUNT(*)::integer AS count FROM purchase_entries");
  const migrationSql = await readFile(
    new URL("../migrations/20261020_purchase_entry_account.sql", import.meta.url),
    "utf8",
  );
  await client.query(migrationSql);
  const after = await client.query("SELECT COUNT(*)::integer AS count FROM purchase_entries");

  if (before.rows[0].count !== after.rows[0].count) {
    throw new Error("The migration unexpectedly changed existing vendor invoice records.");
  }

  if (dryRun) {
    await client.query("ROLLBACK");
  } else {
    await client.query("COMMIT");
  }

  console.log(JSON.stringify({
    environment: production ? "production" : "development",
    dryRun,
    existingInvoicesPreserved: true,
    migrationApplied: !dryRun,
  }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
