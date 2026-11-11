import pg from "pg";
import { readFile } from "node:fs/promises";

const apply = process.argv.includes("--apply");
if (apply && process.env.CONFIRM_EXPENSE_PAYMENT_MIGRATION !== "YES") {
  throw new Error("Review the additive migration and set CONFIRM_EXPENSE_PAYMENT_MIGRATION=YES.");
}

// Match the application's development connection selection for the preview.
const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("The preview database is not configured.");

const selectedTarget = new URL(connectionString);
const productionTarget = process.env.PRODUCTION_NEON_DATABASE_URL
  ? new URL(process.env.PRODUCTION_NEON_DATABASE_URL)
  : null;
const sameAsConfiguredProduction = productionTarget
  ? selectedTarget.hostname === productionTarget.hostname
    && selectedTarget.port === productionTarget.port
    && selectedTarget.pathname === productionTarget.pathname
  : null;

const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 10000 });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL search_path TO public");
  await client.query("SET LOCAL lock_timeout='10s'");

  const baseTable = await client.query("SELECT to_regclass('public.expenses') AS table_name");
  if (!baseTable.rows[0]?.table_name) {
    throw new Error("The selected database has no public.expenses table; refusing the migration.");
  }

  const beforeCount = await client.query("SELECT COUNT(*)::text AS count FROM public.expenses");
  const migrationSql = await readFile(
    new URL("../migrations/20261111_expense_payment_status.sql", import.meta.url),
    "utf8",
  );
  await client.query(migrationSql);

  const columns = await client.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'expenses'
      AND column_name = ANY($1::text[])
  `, [[
    "payment_status",
    "payment_account_id",
    "payment_bank_account_id",
    "payment_date",
    "payment_reference",
    "paid_at",
    "paid_by_id",
    "paid_by",
  ]]);
  const installed = new Set(columns.rows.map((row) => row.column_name));
  if (installed.size !== 8) throw new Error("Expense payment schema verification failed.");

  const afterCount = await client.query("SELECT COUNT(*)::text AS count FROM public.expenses");
  if (beforeCount.rows[0].count !== afterCount.rows[0].count) {
    throw new Error("The migration unexpectedly changed existing expense records.");
  }

  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    environment: "preview",
    dryRun: !apply,
    applied: apply,
    existingExpenseRowsPreserved: true,
    paymentColumnsVerified: installed.size,
    sameAsConfiguredProduction,
  }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
