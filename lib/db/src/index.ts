import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";
import { assertIsolatedDatabaseTarget, databaseTarget } from "./database-target";

const { Pool } = pg;

export const isApiTestMode = process.env.API_TEST_MODE === "true";

if (
  isApiTestMode &&
  (process.env.NODE_ENV === "production" || process.env.USE_PRODUCTION_DATABASE === "true")
) {
  throw new Error("API test mode cannot run with a production environment.");
}

const connectionString = isApiTestMode
  ? process.env.API_TEST_DATABASE_URL
  : process.env.NODE_ENV === "production"
    ? process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL
    : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    isApiTestMode
      ? "API test mode requires API_TEST_DATABASE_URL."
      : "A database connection is required. Set PRODUCTION_NEON_DATABASE_URL or DATABASE_URL for production, or NEON_DATABASE_URL or DATABASE_URL for development.",
  );
}

if (isApiTestMode) {
  assertIsolatedDatabaseTarget(connectionString, [
    process.env.NEON_DATABASE_URL,
    process.env.DATABASE_URL,
    process.env.PRODUCTION_NEON_DATABASE_URL,
    process.env.BACKUP_DATABASE_URL,
  ]);
}

/** Fail closed before a development-only demo-data command can write to production. */
export function assertNonProductionDatabase(): void {
  if (process.env.NODE_ENV === "production" || process.env.USE_PRODUCTION_DATABASE === "true") {
    throw new Error("Demo POS data can only be created in development mode.");
  }

  const productionConnection = process.env.PRODUCTION_NEON_DATABASE_URL;
  if (!productionConnection) {
    throw new Error("Cannot verify a separate development database without the production database target.");
  }

  const selectedTarget = databaseTarget(connectionString);
  const productionTarget = databaseTarget(productionConnection);
  if (!selectedTarget || !productionTarget || selectedTarget === productionTarget) {
    throw new Error("The selected database is not demonstrably separate from production; no demo data was written.");
  }
}

export async function assertApiTestDatabaseReady(): Promise<void> {
  if (!isApiTestMode) return;
  const { rows } = await pool.query(
    `SELECT
      to_regclass('public.admin_users') AS admin_users,
      to_regclass('public.admin_roles') AS admin_roles,
      to_regclass('public.branches') AS branches,
      to_regclass('public.vendors') AS vendors,
      to_regclass('public.accounts') AS accounts,
      to_regclass('public.journal_entries') AS journal_entries,
      to_regclass('public.purchase_orders') AS purchase_orders,
      to_regclass('public.inventory_items') AS inventory_items`,
  );
  const row = rows[0] as Record<string, string | null> | undefined;
  const missing = Object.entries(row ?? {})
    .filter(([, tableName]) => !tableName)
    .map(([tableName]) => tableName);
  if (missing.length > 0) {
    throw new Error(
      `API test database is isolated but not initialized as an app clone; missing tables: ${missing.join(", ")}. No schema or business data was copied.`,
    );
  }

  const { rows: users } = await pool.query(
    `SELECT COUNT(*)::int AS active_admin_count
       FROM admin_users
      WHERE status = 'Active'
        AND role = 'Super Admin'`,
  );
  if (Number(users[0]?.active_admin_count ?? 0) < 1) {
    throw new Error(
      "API test database has no active Super Admin account. Use a properly prepared isolated app clone before testing.",
    );
  }
}

// Neon requires SSL; the pg driver respects sslmode in the connection string URL.
// For connections that include sslmode=require we also set ssl: true explicitly.
const ssl = connectionString.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined;

export const pool = new Pool({ connectionString, ssl });
export const db = drizzle(pool, { schema });

export * from "./schema";
export * from "./database-target";
