import pg from "pg";
import { readFile } from "node:fs/promises";

const dryRun = process.argv.includes("--dry-run");
if (!dryRun && !process.argv.includes("--apply")) {
  throw new Error("This migration writes to shared Neon. Use --dry-run or run with --apply after explicit approval.");
}

const connectionString = process.env.NEON_DATABASE_URL;
if (!connectionString) throw new Error("The shared NEON_DATABASE_URL connection is not configured.");

const connection = new URL(connectionString);
if (connection.searchParams.get("sslmode") === "require") connection.searchParams.set("sslmode", "verify-full");
const pool = new pg.Pool({ connectionString: connection.toString(), connectionTimeoutMillis: 10000, max: 1 });
const client = await pool.connect();

const snapshot = async () => {
  const { rows } = await client.query(`
    SELECT
      (SELECT count(*)::text FROM public.bank_accounts) AS bank_accounts,
      (SELECT count(*)::text FROM public.bank_transactions) AS bank_transactions,
      (SELECT count(*)::text FROM public.accounts) AS accounts,
      (SELECT count(*)::text FROM public.journal_entries) AS journal_entries
  `);
  return rows[0];
};

try {
  await client.query("BEGIN");
  await client.query("SET LOCAL search_path TO public");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query(`
    LOCK TABLE public.bank_accounts, public.bank_transactions, public.accounts,
      public.journal_entries
    IN SHARE ROW EXCLUSIVE MODE
  `);
  const before = await snapshot();
  if (before.bank_accounts !== "0" || before.bank_transactions !== "0") {
    throw new Error("Bank account or statement records appeared since the safety check; migration stopped without changing them.");
  }

  const migration = await readFile(
    new URL("../migrations/20261107_bank_reconciliation_workflow.sql", import.meta.url),
    "utf8",
  );
  await client.query(migration);

  const after = await snapshot();
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error("Existing bank, account, or journal records changed; migration rolled back.");
  }
  const { rows: schema } = await client.query(`
    SELECT
      (SELECT count(*)::int FROM information_schema.tables
       WHERE table_schema='public' AND table_name = ANY(ARRAY[
         'bank_reconciliation_sessions',
         'bank_reconciliation_statement_lines',
         'bank_reconciliation_matches'
       ])) AS tables_created,
      (SELECT count(*)::int FROM pg_indexes
       WHERE schemaname='public' AND indexname='bank_accounts_code_lower_unique'
         AND indexdef ILIKE '%lower(code)%') AS bank_code_index
  `);
  if (schema[0].tables_created !== 3 || schema[0].bank_code_index !== 1) {
    throw new Error("The bank reconciliation schema did not validate; migration rolled back.");
  }

  await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  console.log(JSON.stringify({
    environment: "shared Neon",
    dryRun,
    applied: !dryRun,
    existingRecordsPreserved: true,
    recordsBefore: before,
    tablesVerified: schema[0].tables_created,
    bankCodeIndexVerified: schema[0].bank_code_index,
  }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
