import {
  convertLegacyVoucherNumber,
  isNewVoucherNumberFormat,
  type VoucherNumberTable,
} from "./voucher-numbering";

export interface MigrationPlanItem {
  table: VoucherNumberTable;
  recordId: string;
  oldNo: string;
  newNo: string;
  recordDate: string | null;
}

export interface MigrationReport {
  dryRun: boolean;
  planned: MigrationPlanItem[];
  skippedAlreadyMigrated: number;
  skippedUnrecognized: Array<{ table: VoucherNumberTable; recordId: string; no: string }>;
  updatedApprovals: number;
  updatedDescriptions: number;
  duplicatesFound: Array<{ table: VoucherNumberTable; newNo: string; recordIds: string[] }>;
  uniquenessConstraintsVerified: VoucherNumberTable[];
}

type Queryable = {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
};

const TABLES_CONFIG: Array<{
  table: VoucherNumberTable;
  dateColumn: string;
  createdAtColumn: string | null;
  uniqueIndexName: string;
}> = [
  { table: "journal_entries", dateColumn: "date", createdAtColumn: null, uniqueIndexName: "journal_entries_no_unique_idx" },
  { table: "expenses", dateColumn: "date", createdAtColumn: "created_at", uniqueIndexName: "expenses_no_unique_idx" },
  { table: "petty_cash_vouchers", dateColumn: "date", createdAtColumn: "created_at", uniqueIndexName: "petty_cash_vouchers_no_unique_idx" },
];

export function buildMigrationPlan(
  table: VoucherNumberTable,
  rows: Array<{ id: string; no: string; date?: string | null; created_at?: string | Date | null }>,
): {
  planned: MigrationPlanItem[];
  skippedAlreadyMigrated: number;
  skippedUnrecognized: Array<{ table: VoucherNumberTable; recordId: string; no: string }>;
  duplicates: Array<{ table: VoucherNumberTable; newNo: string; recordIds: string[] }>;
} {
  const planned: MigrationPlanItem[] = [];
  const skippedUnrecognized: Array<{ table: VoucherNumberTable; recordId: string; no: string }> = [];
  let skippedAlreadyMigrated = 0;
  const finalNumbers = new Map<string, string[]>();

  for (const row of rows) {
    const id = String(row.id);
    const oldNo = String(row.no ?? "").trim();
    if (isNewVoucherNumberFormat(oldNo)) {
      skippedAlreadyMigrated += 1;
      const list = finalNumbers.get(oldNo) ?? [];
      list.push(id);
      finalNumbers.set(oldNo, list);
      continue;
    }

    const converted = convertLegacyVoucherNumber(oldNo, row.date, row.created_at, 3);
    if (!converted) {
      skippedUnrecognized.push({ table, recordId: id, no: oldNo });
      const list = finalNumbers.get(oldNo) ?? [];
      list.push(id);
      finalNumbers.set(oldNo, list);
      continue;
    }

    planned.push({
      table,
      recordId: id,
      oldNo,
      newNo: converted,
      recordDate: row.date ? String(row.date).slice(0, 10) : null,
    });
    const list = finalNumbers.get(converted) ?? [];
    list.push(id);
    finalNumbers.set(converted, list);
  }

  const duplicates: Array<{ table: VoucherNumberTable; newNo: string; recordIds: string[] }> = [];
  for (const [newNo, recordIds] of finalNumbers.entries()) {
    if (recordIds.length > 1) {
      duplicates.push({ table, newNo, recordIds });
    }
  }

  return { planned, skippedAlreadyMigrated, skippedUnrecognized, duplicates };
}

/**
 * Migrates existing voucher and expense numbers to [Type][YYYY]-[MM]-[NNN].
 *
 * - Preserves internal primary key `id` values.
 * - Maintains backward compatibility in `voucher_number_migrations`.
 * - Updates denormalized display fields (`approvals.source_no` and expense
 *   labels in `journal_entries.description`) without mutating idempotency keys
 *   in `journal_entries.reference_no`.
 * - Verifies uniqueness constraints and aborts if any duplicate would occur.
 */
export async function runVoucherNumberMigration(
  client: Queryable,
  options: { dryRun?: boolean } = {},
): Promise<MigrationReport> {
  const dryRun = options.dryRun === true;
  const allPlanned: MigrationPlanItem[] = [];
  const allSkippedUnrecognized: Array<{ table: VoucherNumberTable; recordId: string; no: string }> = [];
  const allDuplicates: Array<{ table: VoucherNumberTable; newNo: string; recordIds: string[] }> = [];
  const uniquenessConstraintsVerified: VoucherNumberTable[] = [];
  let totalSkippedAlreadyMigrated = 0;

  for (const cfg of TABLES_CONFIG) {
    const reg = await client.query("SELECT to_regclass($1) AS tbl", [`public.${cfg.table}`]);
    if (!reg.rows[0]?.tbl) continue;

    const selectSql = cfg.createdAtColumn
      ? `SELECT id, no, ${cfg.dateColumn} AS date, ${cfg.createdAtColumn} AS created_at FROM ${cfg.table} ORDER BY no, id`
      : `SELECT id, no, ${cfg.dateColumn} AS date FROM ${cfg.table} ORDER BY no, id`;
    const { rows } = await client.query(selectSql);

    const plan = buildMigrationPlan(cfg.table, rows);
    allPlanned.push(...plan.planned);
    totalSkippedAlreadyMigrated += plan.skippedAlreadyMigrated;
    allSkippedUnrecognized.push(...plan.skippedUnrecognized);
    allDuplicates.push(...plan.duplicates);
  }

  if (allDuplicates.length > 0) {
    const summary = allDuplicates
      .map((d) => `${d.table}:${d.newNo} (${d.recordIds.join(", ")})`)
      .join("; ");
    throw new Error(`Migration aborted: duplicate target voucher numbers detected: ${summary}`);
  }

  let updatedApprovals = 0;
  let updatedDescriptions = 0;

  if (!dryRun) {
    await client.query(`
      CREATE TABLE IF NOT EXISTS voucher_number_migrations (
        id BIGSERIAL PRIMARY KEY,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        old_no TEXT NOT NULL,
        new_no TEXT NOT NULL,
        migrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (table_name, record_id),
        UNIQUE (table_name, old_no),
        UNIQUE (table_name, new_no)
      )
    `);

    for (const item of allPlanned) {
      await client.query(
        `UPDATE ${item.table} SET no = $1 WHERE id = $2 AND no = $3`,
        [item.newNo, item.recordId, item.oldNo],
      );
      await client.query(
        `INSERT INTO voucher_number_migrations (table_name, record_id, old_no, new_no)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (table_name, record_id) DO NOTHING`,
        [item.table, item.recordId, item.oldNo, item.newNo],
      );
    }

    const approvalsReg = await client.query("SELECT to_regclass('public.approvals') AS tbl");
    if (approvalsReg.rows[0]?.tbl) {
      for (const item of allPlanned) {
        const sourceTypes = item.table === "expenses"
          ? ["expense"]
          : item.table === "journal_entries"
            ? ["journal_entry", "journal"]
            : ["petty_cash", "petty_cash_voucher"];
        const res = await client.query(
          `UPDATE approvals
           SET source_no = $1
           WHERE source_type = ANY($2::text[]) AND source_id = $3 AND source_no = $4`,
          [item.newNo, sourceTypes, item.recordId, item.oldNo],
        );
        updatedApprovals += Number(res.rowCount ?? 0);
      }
    }

    const jeReg = await client.query("SELECT to_regclass('public.journal_entries') AS tbl");
    if (jeReg.rows[0]?.tbl) {
      const expenseItems = allPlanned.filter((i) => i.table === "expenses");
      for (const item of expenseItems) {
        const res = await client.query(
          `UPDATE journal_entries
           SET description = replace(description, $1, $2)
           WHERE strpos(description, $1) > 0`,
          [item.oldNo, item.newNo],
        );
        updatedDescriptions += Number(res.rowCount ?? 0);
      }
    }

    for (const cfg of TABLES_CONFIG) {
      const reg = await client.query("SELECT to_regclass($1) AS tbl", [`public.${cfg.table}`]);
      if (!reg.rows[0]?.tbl) continue;
      const existingUnique = await client.query(
        `SELECT 1 FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = $1 AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%(no)%'
         LIMIT 1`,
        [cfg.table],
      );
      if (existingUnique.rows.length === 0) {
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${cfg.uniqueIndexName} ON ${cfg.table} (no)`);
      }
      uniquenessConstraintsVerified.push(cfg.table);
    }
  } else {
    for (const cfg of TABLES_CONFIG) {
      const reg = await client.query("SELECT to_regclass($1) AS tbl", [`public.${cfg.table}`]);
      if (reg.rows[0]?.tbl) uniquenessConstraintsVerified.push(cfg.table);
    }
  }

  return {
    dryRun,
    planned: allPlanned,
    skippedAlreadyMigrated: totalSkippedAlreadyMigrated,
    skippedUnrecognized: allSkippedUnrecognized,
    updatedApprovals,
    updatedDescriptions,
    duplicatesFound: allDuplicates,
    uniquenessConstraintsVerified,
  };
}
