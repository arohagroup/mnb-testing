import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

const connectionString = process.env.NODE_ENV === "production"
  ? process.env.PRODUCTION_NEON_DATABASE_URL || process.env.DATABASE_URL
  : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "A database connection is required. Set PRODUCTION_NEON_DATABASE_URL or DATABASE_URL for production, or NEON_DATABASE_URL or DATABASE_URL for development.",
  );
}

// Neon requires SSL; the pg driver respects sslmode in the connection string URL.
// For connections that include sslmode=require we also set ssl: true explicitly.
const ssl = connectionString.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined;

export const pool = new Pool({ connectionString, ssl });
export const db = drizzle(pool, { schema });

export * from "./schema";
