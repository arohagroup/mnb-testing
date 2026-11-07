// Authorized, additive migration for the project's external shared Neon.
// Never run this on startup or as a publish hook.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const pg = require("pg");

if (!process.env.NEON_DATABASE_URL) throw new Error("The approved shared Neon target is not configured.");
const url = new URL(process.env.NEON_DATABASE_URL);
url.searchParams.set("sslmode", "verify-full");
const client = new pg.Client({
  connectionString: url.href,
  ssl: { rejectUnauthorized: true, ca: readFileSync("/etc/ssl/certs/ca-certificates.crt", "utf8") },
});
await client.connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  const before = (await client.query(`SELECT current_database() AS database,
    (SELECT count(*)::int FROM accounts) AS accounts,
    (SELECT count(*)::int FROM journal_entries) AS journals`)).rows[0];
  await client.query(`
    CREATE TABLE IF NOT EXISTS opening_balance_batches (
      id text PRIMARY KEY, no text NOT NULL UNIQUE,
      kind text NOT NULL CHECK(kind IN ('vendor','customer','gl')),
      branch text NOT NULL, control_account_id text REFERENCES accounts(id) ON DELETE RESTRICT,
      offset_account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Pending','Posted','Rejected','Returned')),
      created_by_id text NOT NULL, created_by text NOT NULL, comment text NOT NULL DEFAULT '',
      history jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS opening_balance_lines (
      id text PRIMARY KEY, batch_id text NOT NULL REFERENCES opening_balance_batches(id) ON DELETE CASCADE,
      date date NOT NULL, division text NOT NULL CHECK(length(trim(division))>0), entity_id text NOT NULL,
      account_code text NOT NULL, account_name text NOT NULL,
      ledger_account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      transaction_no text NOT NULL CHECK(length(trim(transaction_no))>0),
      reference text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '',
      debit numeric(14,3) NOT NULL, credit numeric(14,3) NOT NULL,
      dedup_key text NOT NULL, posted boolean NOT NULL DEFAULT false,
      journal_id text REFERENCES journal_entries(id) ON DELETE RESTRICT,
      CHECK ((debit>0 AND credit=0) OR (credit>0 AND debit=0))
    );
    CREATE INDEX IF NOT EXISTS opening_balance_lines_batch_idx ON opening_balance_lines(batch_id);
    CREATE UNIQUE INDEX IF NOT EXISTS opening_balance_lines_posted_key_unique ON opening_balance_lines(dedup_key) WHERE posted=true;
    CREATE TABLE IF NOT EXISTS opening_balance_settlements (
      id text PRIMARY KEY, line_id text NOT NULL REFERENCES opening_balance_lines(id) ON DELETE RESTRICT,
      date date NOT NULL, amount numeric(14,3) NOT NULL CHECK(amount>0),
      cash_account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      reference text NOT NULL CHECK(length(trim(reference))>0),
      status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Posted','Rejected','Returned')),
      created_by_id text NOT NULL, created_by text NOT NULL, comment text NOT NULL DEFAULT '',
      journal_id text REFERENCES journal_entries(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS opening_balance_settlements_line_idx ON opening_balance_settlements(line_id);
  `);
  const after = (await client.query(`SELECT
    (SELECT count(*)::int FROM accounts) AS accounts,
    (SELECT count(*)::int FROM journal_entries) AS journals,
    (SELECT count(*)::int FROM opening_balance_batches) AS opening_batches,
    (SELECT count(*)::int FROM opening_balance_lines) AS opening_lines,
    (SELECT count(*)::int FROM opening_balance_settlements) AS opening_settlements`)).rows[0];
  if (after.accounts !== before.accounts || after.journals !== before.journals) throw new Error("Unexpected existing-data change; migration rolled back.");
  const apply = process.argv.includes("--apply");
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({ applied: apply, database: before.database, existingAccountAndJournalCountsUnchanged: true, ...after }));
} catch (error) {
  await client.query("ROLLBACK");
  // Do not print connection configuration or driver connection details.
  console.error("Opening-balance schema migration failed:", error.code ?? error.name);
  process.exitCode = 1;
} finally { await client.end(); }
