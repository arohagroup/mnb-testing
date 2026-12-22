import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pg = require("../../../lib/db/node_modules/pg");

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(testsDir, "..");
const tempDir = await mkdtemp(path.join(artifactDir, ".voucher-staging-"));

try {
  const migrationBundle = path.join(tempDir, "migration.mjs");
  const numberingBundle = path.join(tempDir, "numbering.mjs");
  await Promise.all([
    build({
      entryPoints: [path.join(artifactDir, "src/lib/voucher-number-migration.ts")],
      outfile: migrationBundle,
      bundle: true,
      platform: "node",
      format: "esm",
      logLevel: "silent",
    }),
    build({
      entryPoints: [path.join(artifactDir, "src/lib/voucher-numbering.ts")],
      outfile: numberingBundle,
      bundle: true,
      platform: "node",
      format: "esm",
      logLevel: "silent",
    }),
  ]);

  const { runVoucherNumberMigration } = await import(migrationBundle);
  const { nextMonthlyVoucherNumber, isNewVoucherNumberFormat } = await import(numberingBundle);

  const sourceUrl = process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL;
  const stagingUrl = process.env.DATABASE_URL;
  assert.ok(sourceUrl, "NEON_DATABASE_URL is required to snapshot production records read-only");
  assert.ok(stagingUrl, "DATABASE_URL is required for isolated staging verification");
  assert.notEqual(new URL(sourceUrl).hostname, new URL(stagingUrl).hostname, "Staging DB must be separate from live DB");

  const sourcePool = new pg.Pool({
    connectionString: sourceUrl,
    ssl: sourceUrl.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined,
  });
  const stagingPool = new pg.Pool({ connectionString: stagingUrl });

  let jeRows, expRows, pcvRows, appRows;
  try {
    jeRows = (await sourcePool.query("SELECT id, no, date, voucher_type, reference_no, description FROM journal_entries ORDER BY no")).rows;
    expRows = (await sourcePool.query("SELECT id, no, date, created_at FROM expenses ORDER BY no")).rows;
    pcvRows = (await sourcePool.query("SELECT id, no, date, created_at FROM petty_cash_vouchers ORDER BY no")).rows;
    appRows = (await sourcePool.query("SELECT id, source_type, source_id, source_no FROM approvals ORDER BY id")).rows;
  } finally {
    await sourcePool.end();
  }

  const client = await stagingPool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TEMP TABLE journal_entries (
        id TEXT PRIMARY KEY,
        no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        voucher_type TEXT NOT NULL,
        reference_no TEXT,
        description TEXT
      ) ON COMMIT DROP;
      CREATE TEMP TABLE expenses (
        id TEXT PRIMARY KEY,
        no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        created_at TIMESTAMPTZ
      ) ON COMMIT DROP;
      CREATE TEMP TABLE petty_cash_vouchers (
        id TEXT PRIMARY KEY,
        no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        created_at TIMESTAMPTZ
      ) ON COMMIT DROP;
      CREATE TEMP TABLE approvals (
        id TEXT PRIMARY KEY,
        source_type TEXT,
        source_id TEXT,
        source_no TEXT
      ) ON COMMIT DROP;
    `);
    // Ensure to_regclass('public.X') sees our temp tables by querying pg_temp first via search_path,
    // or create real tables inside this rolled-back transaction in public schema so to_regclass('public.X') matches!
    await client.query("ROLLBACK");
    await client.query("BEGIN");

    await client.query(`
      CREATE TABLE IF NOT EXISTS journal_entries (
        id TEXT PRIMARY KEY,
        no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        voucher_type TEXT NOT NULL,
        reference_no TEXT,
        description TEXT
      );
      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        created_at TIMESTAMPTZ
      );
      CREATE TABLE IF NOT EXISTS petty_cash_vouchers (
        id TEXT PRIMARY KEY,
        no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        created_at TIMESTAMPTZ
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        source_type TEXT,
        source_id TEXT,
        source_no TEXT
      );
    `);

    for (const r of jeRows) {
      await client.query(
        "INSERT INTO journal_entries (id, no, date, voucher_type, reference_no, description) VALUES ($1,$2,$3,$4,$5,$6)",
        [r.id, r.no, r.date, r.voucher_type, r.reference_no, r.description],
      );
    }
    for (const r of expRows) {
      await client.query(
        "INSERT INTO expenses (id, no, date, created_at) VALUES ($1,$2,$3,$4)",
        [r.id, r.no, r.date, r.created_at],
      );
    }
    for (const r of pcvRows) {
      await client.query(
        "INSERT INTO petty_cash_vouchers (id, no, date, created_at) VALUES ($1,$2,$3,$4)",
        [r.id, r.no, r.date, r.created_at],
      );
    }
    for (const r of appRows) {
      await client.query(
        "INSERT INTO approvals (id, source_type, source_id, source_no) VALUES ($1,$2,$3,$4)",
        [r.id, r.source_type, r.source_id, r.source_no],
      );
    }

    const firstRun = await runVoucherNumberMigration(client, { dryRun: false });
    assert.equal(firstRun.duplicatesFound.length, 0, "Expected zero duplicates");
    assert.equal(firstRun.skippedUnrecognized.length, 0, "Expected zero unrecognized voucher numbers");
    assert.equal(firstRun.planned.length, jeRows.length + expRows.length + pcvRows.length);

    const migratedJe = (await client.query("SELECT id, no, date, reference_no, description FROM journal_entries ORDER BY no")).rows;
    const migratedExp = (await client.query("SELECT id, no, date FROM expenses ORDER BY no")).rows;
    const mappings = (await client.query("SELECT table_name, record_id, old_no, new_no FROM voucher_number_migrations ORDER BY table_name, old_no")).rows;

    assert.equal(migratedJe.length, jeRows.length);
    assert.equal(migratedExp.length, expRows.length);
    assert.equal(mappings.length, jeRows.length + expRows.length + pcvRows.length);

    for (const row of [...migratedJe, ...migratedExp]) {
      assert.equal(isNewVoucherNumberFormat(row.no), true, `Row ${row.id} has non-conforming number ${row.no}`);
    }

    // Verify specific examples from the live snapshot
    const rv3 = mappings.find((m) => m.old_no === "RV-2026-003");
    assert.equal(rv3?.new_no, "RV2026-12-003");
    const exp1 = mappings.find((m) => m.old_no === "EXP-2026-001");
    assert.equal(exp1?.new_no, "EXP2026-11-001");
    const exp4 = mappings.find((m) => m.old_no === "EXP-2026-004");
    assert.equal(exp4?.new_no, "EXP2026-12-004");
    const jv1 = mappings.find((m) => m.old_no === "JV-2026-001");
    assert.equal(jv1?.new_no, "JV2026-11-001");

    // Verify idempotency on second run
    const secondRun = await runVoucherNumberMigration(client, { dryRun: false });
    assert.equal(secondRun.planned.length, 0, "Second run should migrate 0 rows");
    assert.equal(secondRun.skippedAlreadyMigrated, jeRows.length + expRows.length + pcvRows.length);

    // Verify serial continuity after migration
    const nextRvDec = await nextMonthlyVoucherNumber(client, "journal_entries", "RV", "2026-12-22");
    assert.equal(nextRvDec, "RV2026-12-004");
    const nextRvJan = await nextMonthlyVoucherNumber(client, "journal_entries", "RV", "2027-01-05");
    assert.equal(nextRvJan, "RV2027-01-001");
    const nextExpDec = await nextMonthlyVoucherNumber(client, "expenses", "EXP", "2026-12-22");
    assert.equal(nextExpDec, "EXP2026-12-005");
    const nextExpJan = await nextMonthlyVoucherNumber(client, "expenses", "EXP", "2027-01-05");
    assert.equal(nextExpJan, "EXP2027-01-001");
    const nextPcvDec = await nextMonthlyVoucherNumber(client, "petty_cash_vouchers", "PCV", "2026-12-22");
    assert.equal(nextPcvDec, "PCV2026-12-001");

    console.log(JSON.stringify({
      stagingVerification: "PASSED",
      migratedJournalEntries: migratedJe.length,
      migratedExpenses: migratedExp.length,
      migratedPettyCash: pcvRows.length,
      mappingTableRows: mappings.length,
      updatedApprovals: firstRun.updatedApprovals,
      updatedDescriptions: firstRun.updatedDescriptions,
      duplicatesFound: firstRun.duplicatesFound.length,
      idempotentSecondRunPlanned: secondRun.planned.length,
      serialContinuity: { nextRvDec, nextRvJan, nextExpDec, nextExpJan, nextPcvDec },
    }, null, 2));

    await client.query("ROLLBACK");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
    await stagingPool.end();
  }
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
