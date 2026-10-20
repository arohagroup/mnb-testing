import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./index";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.resolve(
  currentDirectory,
  "../migrations/20261016_inventory_unit_settings.sql",
);

async function runMigration() {
  try {
    const migrationSql = await readFile(migrationPath, "utf8");
    await pool.query(migrationSql);
    console.log("Inventory unit settings migration applied.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown migration error.";
    console.error(`Inventory unit settings migration failed: ${message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void runMigration();
