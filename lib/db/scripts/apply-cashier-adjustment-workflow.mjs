import pg from "pg";
import { readFile } from "node:fs/promises";

if (!process.argv.includes("--apply")) {
  throw new Error("This migration writes to the shared Neon database. Re-run with --apply only after explicit approval.");
}

const connectionString = process.env.NEON_DATABASE_URL;
if (!connectionString) throw new Error("The shared NEON_DATABASE_URL connection is not configured.");

const connection = new URL(connectionString);
const target = { host: connection.hostname, database: connection.pathname.replace(/^\//, "") };
connection.searchParams.set("sslmode", "verify-full");
const pool = new pg.Pool({ connectionString: connection.toString(), connectionTimeoutMillis: 10000, max: 1 });
const client = await pool.connect();

const snapshot = async () => {
  const { rows } = await client.query(`
    SELECT
      (SELECT count(*)::text FROM public.cashier_adjustments) AS adjustment_count,
      (SELECT md5(COALESCE(string_agg(
         (to_jsonb(t) - ARRAY[
           'status','submitted_by_id','posted_journal_id','reversal_journal_id',
           'reversal_reason','approval_history','updated_at'
         ])::text,
         E'\\n' ORDER BY t.id
       ), '')) FROM public.cashier_adjustments t) AS adjustments,
      (SELECT md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), ''))
       FROM public.accounts t) AS accounts,
      (SELECT md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), ''))
       FROM public.journal_entries t) AS journals,
      (SELECT md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), ''))
       FROM public.finance_posting_events t) AS posting_events
  `);
  return rows[0];
};

try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query(`
    LOCK TABLE public.cashier_adjustments, public.accounts,
      public.journal_entries, public.finance_posting_events
    IN SHARE ROW EXCLUSIVE MODE
  `);

  const before = await snapshot();
  const migration = await readFile(
    new URL("../migrations/20261107_cashier_adjustment_workflow.sql", import.meta.url),
    "utf8",
  );
  const migrationBody = migration
    .replace(/^\s*BEGIN;\s*/i, "")
    .replace(/\s*COMMIT;\s*$/i, "");
  await client.query(migrationBody);

  const after = await snapshot();
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error("Existing adjustments, account balances, journals, or posting events changed; migration rolled back.");
  }

  const { rows: schemaRows } = await client.query(`
    SELECT
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_schema='public' AND table_name='cashier_adjustments'
         AND column_name = ANY(ARRAY[
           'status','submitted_by_id','posted_journal_id','reversal_journal_id',
           'reversal_reason','approval_history','updated_at'
         ])) AS workflow_columns,
      (SELECT count(*)::int FROM pg_constraint
       WHERE conrelid='public.cashier_adjustments'::regclass
         AND conname = ANY(ARRAY[
           'cashier_adjustments_posted_journal_id_journal_entries_id_fk',
           'cashier_adjustments_reversal_journal_id_journal_entries_id_fk'
         ])) AS journal_links
  `);
  if (schemaRows[0].workflow_columns !== 7 || schemaRows[0].journal_links !== 2) {
    throw new Error("The cashier-adjustment workflow schema did not validate; migration rolled back.");
  }

  await client.query("COMMIT");
  console.log(JSON.stringify({
    applied: true,
    target,
    existingAccountingDataUnchanged: true,
    adjustmentRecordsPreserved: before.adjustment_count,
    workflowColumnsVerified: schemaRows[0].workflow_columns,
    journalLinksVerified: schemaRows[0].journal_links,
  }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
