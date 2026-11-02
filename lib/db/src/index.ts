import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

const connectionString = process.env.NODE_ENV === "production"
  ? process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL
  : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

function databaseTarget(value: string): string | undefined {
  try {
    const url = new URL(value);
    return [
      url.hostname.toLowerCase(),
      url.port || "5432",
      decodeURIComponent(url.pathname),
    ].join(":");
  } catch {
    return undefined;
  }
}

if (!connectionString) {
  throw new Error(
    "A database connection is required. Set PRODUCTION_NEON_DATABASE_URL or DATABASE_URL for production, or NEON_DATABASE_URL or DATABASE_URL for development.",
  );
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

  const selectedTarget = databaseTarget(connectionString!);
  const productionTarget = databaseTarget(productionConnection);
  if (!selectedTarget || !productionTarget || selectedTarget === productionTarget) {
    throw new Error("The selected database is not demonstrably separate from production; no demo data was written.");
  }
}

// Neon requires SSL; the pg driver respects sslmode in the connection string URL.
// For connections that include sslmode=require we also set ssl: true explicitly.
const ssl = connectionString.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined;

export const pool = new Pool({ connectionString, ssl });
export const db = drizzle(pool, { schema });

export * from "./schema";
