import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const migrationSql = await readFile(
  path.resolve(scriptDir, "../migrations/20260930_pos_payments.sql"),
  "utf8",
);
const connectionString = process.env.PRODUCTION_NEON_DATABASE_URL;

if (process.env.CONFIRM_PRODUCTION_NEON_SCHEMA_MIGRATION !== "YES") {
  throw new Error("Set CONFIRM_PRODUCTION_NEON_SCHEMA_MIGRATION=YES to run this production migration.");
}
if (!connectionString) {
  throw new Error("PRODUCTION_NEON_DATABASE_URL is not available in this environment.");
}

const ssl = connectionString.includes("sslmode=require")
  ? { rejectUnauthorized: false }
  : undefined;
const pool = new Pool({ connectionString, ssl, connectionTimeoutMillis: 8000 });
const client = await pool.connect();

try {
  const { rows: [preflight] } = await client.query(`
    SELECT
      to_regclass('public.orders') IS NOT NULL AS has_orders,
      to_regclass('public.cash_closings') IS NOT NULL AS has_cash_closings,
      to_regclass('public.payment_methods') IS NOT NULL AS has_payment_methods
  `);
  if (!preflight.has_orders || !preflight.has_cash_closings || !preflight.has_payment_methods) {
    throw new Error("Production database is missing a required base table; refusing the migration.");
  }

  await client.query("BEGIN");
  await client.query(migrationSql);
  await client.query("COMMIT");

  const { rows: [verification] } = await client.query(`
    SELECT
      to_regclass('public.order_payments') IS NOT NULL AS has_order_payments,
      COALESCE((
        SELECT COUNT(*) = 2
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cash_closings'
          AND column_name IN ('payment_totals_snapshot', 'declared_payment_totals')
      ), false) AS has_cash_closing_payment_columns
  `);
  if (!verification.has_order_payments || !verification.has_cash_closing_payment_columns) {
    throw new Error("Production schema verification failed after migration.");
  }

  console.log("Production POS payment schema migration applied and verified.");
} catch (error) {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Preserve the original failure.
  }
  console.error("Production POS payment schema migration failed.", {
    name: error?.name ?? "Error",
    code: error?.code ?? null,
  });
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}