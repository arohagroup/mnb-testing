import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const migrations = [
  "20261001_finance_posting_events.sql",
  "20261002_finance_account_setup.sql",
];
const expectedAccounts = [
  ["acc-1001", "1001", "Cash in Hand", "Assets"],
  ["acc-1010", "1010", "Petty Cash Fund", "Assets"],
  ["acc-1011", "1011", "Card Payment Clearing", "Assets"],
  ["acc-1012", "1012", "BenefitPay Clearing", "Assets"],
  ["acc-1013", "1013", "Online Payment Clearing", "Assets"],
  ["acc-1014", "1014", "VAT Recoverable / Input VAT", "Assets"],
  ["acc-1015", "1015", "Fixed Assets at Cost", "Assets"],
  ["acc-4006", "4006", "Back Office Invoice Revenue", "Revenue"],
  ["acc-6011", "6011", "Staff Training & Development", "Expenses"],
  ["acc-6012", "6012", "Office & Administrative", "Expenses"],
  ["acc-6013", "6013", "Utilities — General", "Expenses"],
  ["acc-7002", "7002", "Cash Overages", "Other Income"],
  ["acc-8002", "8002", "Cash Shortages", "Other Expenses"],
];
const dryRun = process.argv.includes("--dry-run");
const sql = await Promise.all(migrations.map((name) =>
  readFile(path.resolve(scriptDir, "../migrations", name), "utf8"),
));
const connectionString = process.env.PRODUCTION_NEON_DATABASE_URL;

if (process.env.CONFIRM_PRODUCTION_NEON_FINANCE_MIGRATION !== "YES") {
  throw new Error("Set CONFIRM_PRODUCTION_NEON_FINANCE_MIGRATION=YES to apply the approved finance setup.");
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
  const { rows: [target] } = await client.query(`
    SELECT current_database() AS database_name, current_schema() AS schema_name,
      to_regclass('public.accounts') IS NOT NULL AS has_accounts,
      to_regclass('public.journal_entries') IS NOT NULL AS has_journal_entries,
      to_regclass('public.company_settings') IS NOT NULL AS has_company_settings
  `);
  if (target.database_name !== "neondb" || target.schema_name !== "public" ||
      !target.has_accounts || !target.has_journal_entries || !target.has_company_settings) {
    throw new Error("Production target or required finance tables do not match the reviewed database; refusing to apply.");
  }

  await client.query("BEGIN");
  for (const migration of sql) await client.query(migration);

  const { rows: [schemaCheck] } = await client.query(`
    SELECT
      to_regclass('public.finance_posting_events') IS NOT NULL AS has_events,
      EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname='public' AND indexname='finance_posting_events_source_event_unique'
      ) AS has_idempotency_index
  `);
  if (!schemaCheck.has_events || !schemaCheck.has_idempotency_index) {
    throw new Error("Finance posting event schema verification failed.");
  }

  const { rows: configured } = await client.query(`
    SELECT id, code, name, type, status FROM accounts
    WHERE id = ANY($1::text[])
  `, [expectedAccounts.map(([id]) => id)]);
  const accountsById = new Map(configured.map((account) => [account.id, account]));
  if (configured.length !== expectedAccounts.length || expectedAccounts.some(([id, code, name, type]) => {
    const account = accountsById.get(id);
    return !account || account.code !== code || account.name !== name ||
      account.type !== type || account.status !== "Active";
  })) {
    throw new Error("Finance account verification failed.");
  }

  const { rows: [settings] } = await client.query(
    `SELECT value FROM company_settings WHERE key=$1`,
    ["finance_account_mappings"],
  );
  const mappings = typeof settings?.value === "string" ? JSON.parse(settings.value) : settings?.value;
  if (mappings?.cashOnHand !== "acc-1001" || mappings?.accountsReceivable !== "acc-1005" ||
      mappings?.accountsPayable !== "acc-2001" || mappings?.payrollExpense !== "acc-6001" ||
      mappings?.salesRevenue !== "acc-4006" || mappings?.fixedAssets !== "acc-1015" ||
      mappings?.vatInputControl !== "acc-1014" ||
      mappings?.paymentMethodAccounts?.["pm-1"] !== "acc-1001" ||
      mappings?.paymentMethodAccounts?.["pm-5"] !== "acc-1005" ||
      mappings?.paymentMethodAccounts?.["pm-6"] !== undefined ||
      mappings?.expenseCategoryAccounts?.["HR & Training"] !== "acc-6011" ||
      mappings?.purchaseCategoryAccounts?.Packaging !== "acc-5003") {
    throw new Error("Finance account mapping verification failed.");
  }

  if (dryRun) {
    await client.query("ROLLBACK");
    console.log("Production finance posting migration dry-run succeeded; no changes committed.");
  } else {
    await client.query("COMMIT");
    console.log("Production finance posting schema and approved account mappings applied and verified.");
  }
} catch (error) {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Preserve the original failure.
  }
  console.error("Production finance posting migration failed.", {
    name: error?.name ?? "Error",
    code: error?.code ?? null,
  });
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}