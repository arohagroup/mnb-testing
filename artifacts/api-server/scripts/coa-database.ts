// The maintenance script connects only to the database named explicitly here.
import pg from "pg";

if (!process.env.COA_DATABASE_URL) throw new Error("Set COA_DATABASE_URL to the target database.");
export const pool = new pg.Pool({ connectionString: process.env.COA_DATABASE_URL, max: 2 });
