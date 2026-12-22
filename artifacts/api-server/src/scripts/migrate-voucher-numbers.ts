import { pool } from "@workspace/db";
import { runVoucherNumberMigration } from "../lib/voucher-number-migration";

function parseArgs(argv: string[]) {
  const dryRun = argv.includes("--dry-run") || !argv.includes("--apply");
  return { dryRun };
}

async function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));

  const targetHost = (() => {
    const raw =
      process.env.NODE_ENV === "production"
        ? process.env.PRODUCTION_NEON_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL
        : process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
    if (!raw) return "unknown";
    try {
      const u = new URL(raw);
      return `${u.hostname}:${u.port || 5432}/${u.pathname.replace(/^\//, "")}`;
    } catch {
      return "unknown";
    }
  })();

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const report = await runVoucherNumberMigration(client, { dryRun });
    if (dryRun) {
      await client.query("ROLLBACK");
    } else {
      await client.query("COMMIT");
    }

    console.log(JSON.stringify({
      mode: dryRun ? "dry-run" : "applied",
      targetHost,
      plannedCount: report.planned.length,
      skippedAlreadyMigrated: report.skippedAlreadyMigrated,
      skippedUnrecognized: report.skippedUnrecognized,
      updatedApprovals: report.updatedApprovals,
      updatedDescriptions: report.updatedDescriptions,
      duplicatesFound: report.duplicatesFound,
      uniquenessConstraintsVerified: report.uniquenessConstraintsVerified,
      sampleMappings: report.planned.slice(0, 15).map((item) => ({
        table: item.table,
        oldNo: item.oldNo,
        newNo: item.newNo,
        date: item.recordDate,
      })),
    }, null, 2));
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Voucher number migration failed:", err);
  process.exit(1);
});
