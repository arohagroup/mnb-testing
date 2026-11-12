const { Pool } = require("pg");

const connectionString = process.env.NODE_ENV === "production"
  ? process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL
  : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("The configured database connection is unavailable.");
}

const pool = new Pool({ connectionString });

const expectedColumns = new Map([
  ["id", "text"],
  ["platform", "text"],
  ["branch", "text"],
  ["payout_date", "date"],
  ["period_from", "date"],
  ["period_to", "date"],
  ["amount_received", "numeric"],
  ["platform_fees", "numeric"],
  ["adjustments", "numeric"],
  ["payout_reference", "text"],
  ["bank_reference", "text"],
  ["notes", "text"],
  ["created_by_id", "text"],
  ["created_by_name", "text"],
  ["created_at", "timestamp with time zone"],
]);

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: columns } = await client.query(
      `SELECT column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'delivery_platform_payouts'`,
    );
    if (columns.length === 0) {
      await client.query(`
        CREATE TABLE delivery_platform_payouts (
          id TEXT PRIMARY KEY,
          platform TEXT NOT NULL,
          branch TEXT NOT NULL,
          payout_date DATE NOT NULL,
          period_from DATE NOT NULL,
          period_to DATE NOT NULL,
          amount_received NUMERIC(13,3) NOT NULL,
          platform_fees NUMERIC(13,3) NOT NULL DEFAULT 0,
          adjustments NUMERIC(13,3) NOT NULL DEFAULT 0,
          payout_reference TEXT NOT NULL,
          bank_reference TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_by_id TEXT NOT NULL,
          created_by_name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT delivery_platform_payouts_amount_positive CHECK (amount_received > 0),
          CONSTRAINT delivery_platform_payouts_fees_nonnegative CHECK (platform_fees >= 0)
        )
      `);
    } else {
      const foundColumns = new Map(columns.map((column) => [column.column_name, column.data_type]));
      const mismatches = [...expectedColumns].filter(([name, type]) => foundColumns.get(name) !== type);
      if (mismatches.length > 0) {
        throw new Error("An existing delivery_platform_payouts table has an unexpected schema; no changes were applied.");
      }
    }

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS delivery_platform_payouts_reference_uq
      ON delivery_platform_payouts (platform, branch, payout_reference)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS delivery_platform_payouts_branch_date_idx
      ON delivery_platform_payouts (branch, payout_date)
    `);
    await client.query("COMMIT");
    process.stdout.write("Delivery platform payout table and indexes are ready. No existing records or finance balances were changed.\n");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
