import pg from "pg";

const { Pool } = pg;
const connectionString = process.env.PRODUCTION_NEON_DATABASE_URL;

if (!connectionString) {
  throw new Error("PRODUCTION_NEON_DATABASE_URL is not available in this environment.");
}

const ssl = connectionString.includes("sslmode=require")
  ? { rejectUnauthorized: false }
  : undefined;
const pool = new Pool({ connectionString, ssl, connectionTimeoutMillis: 8000 });

try {
  const { rows: [schema] } = await pool.query(`
    SELECT
      to_regclass('public.order_payments') IS NOT NULL AS has_order_payments,
      to_regclass('public.order_payments_order_id_idx') IS NOT NULL AS has_order_payments_index,
      COALESCE((
        SELECT COUNT(*) = 2
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cash_closings'
          AND column_name IN ('payment_totals_snapshot', 'declared_payment_totals')
      ), false) AS has_cash_closing_payment_columns
  `);

  console.log(JSON.stringify({ connected: true, schema }));
  if (
    !schema.has_order_payments ||
    !schema.has_order_payments_index ||
    !schema.has_cash_closing_payment_columns
  ) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error("Production schema verification failed.", {
    name: error?.name ?? "Error",
    code: error?.code ?? null,
  });
  process.exitCode = 1;
} finally {
  await pool.end();
}