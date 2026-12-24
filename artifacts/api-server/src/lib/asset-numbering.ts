// Structured fixed-asset numbers: COMPANY-BRANCH-DEPT-CATEGORY-YYYY-MM-NNN.
// `fixed_assets.code` holds the asset number; old numbers are kept only in `asset_number_log`.

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export type SegmentKind = "company" | "department" | "category";

export class AssetNumberError extends Error {
  constructor(message: string, readonly statusCode = 400) { super(message); }
}

export const ASSET_SEGMENT_SEED: Record<SegmentKind, Record<string, string>> = {
  company: { company: "MNB" },
  department: {
    IT: "IT", Finance: "FIN", HR: "HRD", Kitchen: "KIT", "Front of House": "FOH", Management: "MGT",
    Delivery: "DEL", Procurement: "PRC", "Store Operations": "STO", Warehouse: "WHS", Office: "OFF",
  },
  category: {
    Laptop: "COM", Printer: "PRN", Refrigerator: "REF", Freezer: "FRZ", "POS Machine": "POS",
    "Kitchen Equipment": "KEQ", Furniture: "FUR", "Security Equipment": "SEC", Other: "OTH",
  },
};

const CODE_PATTERN = /^[A-Z0-9]{2,5}$/;

export const ASSET_NUMBERING_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS asset_segment_codes (
    kind TEXT NOT NULL CHECK (kind IN ('company','department','category')),
    name TEXT NOT NULL,
    code TEXT NOT NULL CHECK (code ~ '^[A-Z0-9]{2,5}$'),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by TEXT NOT NULL DEFAULT 'System',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (kind, name),
    UNIQUE (kind, code)
  );
  CREATE TABLE IF NOT EXISTS asset_number_counters (
    prefix TEXT PRIMARY KEY,
    last_serial INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS asset_number_log (
    id SERIAL PRIMARY KEY,
    asset_id TEXT NOT NULL,
    old_number TEXT NOT NULL,
    new_number TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('migration','rollback','renumber')),
    reason TEXT NOT NULL,
    actor TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS department TEXT;
  ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS capitalisation_date TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS fixed_assets_code_key ON fixed_assets (code);

  CREATE OR REPLACE FUNCTION guard_asset_number() RETURNS trigger AS $guard$
  BEGIN
    IF NEW.code IS DISTINCT FROM OLD.code
       AND current_setting('app.asset_renumber', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Asset Number is system-generated and cannot be edited';
    END IF;
    RETURN NEW;
  END
  $guard$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS fixed_assets_number_guard ON fixed_assets;
  CREATE TRIGGER fixed_assets_number_guard BEFORE UPDATE ON fixed_assets
    FOR EACH ROW EXECUTE FUNCTION guard_asset_number();
`;

export async function ensureAssetNumberingSchema(db: Db) {
  await db.query(ASSET_NUMBERING_SCHEMA_SQL);
  for (const [kind, entries] of Object.entries(ASSET_SEGMENT_SEED)) {
    for (const [name, code] of Object.entries(entries)) {
      // Never overwrite codes an administrator has since changed.
      await db.query(
        `INSERT INTO asset_segment_codes (kind,name,code) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [kind, name, code],
      );
    }
  }
}

export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export type BranchCode = { name: string; code: string; problem: string | null };

export async function branchCodes(db: Db): Promise<BranchCode[]> {
  const { rows } = await db.query(`SELECT name, code FROM branches WHERE status='Active' ORDER BY name`);
  return rows.map(row => {
    const code = String(row.code ?? "").trim().toUpperCase();
    const shared = rows.filter(other => String(other.code ?? "").trim().toUpperCase() === code);
    const problem = !CODE_PATTERN.test(code)
      ? `Branch ${row.name} needs a 2–5 character code (letters and numbers only).`
      : shared.length > 1
        ? `Branch code ${code} is shared by ${shared.map(other => other.name).join(" and ")}. Give each branch a unique code first.`
        : null;
    return { name: String(row.name), code, problem };
  });
}

async function segmentCode(db: Db, kind: SegmentKind, name: string) {
  const { rows: [row] } = await db.query(
    `SELECT code, active FROM asset_segment_codes WHERE kind=$1 AND name=$2`, [kind, name],
  );
  const label = kind === "company" ? "Company" : `${kind === "category" ? "Category" : "Department"} "${name}"`;
  if (!row) throw new AssetNumberError(`${label} has no asset code. Ask an administrator to add one.`);
  if (!row.active) throw new AssetNumberError(`${label} has an inactive asset code.`);
  return String(row.code);
}

export type AssetClassification = {
  branch: string;
  department: string;
  category: string;
  capitalisationDate: string;
};

export async function assetPrefix(db: Db, input: AssetClassification) {
  if (!input.department) throw new AssetNumberError("Department is required.");
  if (!validDate(input.capitalisationDate)) throw new AssetNumberError("A valid capitalisation date is required.");
  const branch = (await branchCodes(db)).find(item => item.name === input.branch);
  if (!branch) throw new AssetNumberError(`Branch "${input.branch}" is not an active branch with a code.`);
  if (branch.problem) throw new AssetNumberError(branch.problem);
  return [
    await segmentCode(db, "company", "company"),
    branch.code,
    await segmentCode(db, "department", input.department),
    await segmentCode(db, "category", input.category),
    input.capitalisationDate.slice(0, 4),
    input.capitalisationDate.slice(5, 7),
  ].join("-");
}

/**
 * Must run inside the transaction that saves the asset: the counter row stays
 * locked until commit, and a rollback returns the serial.
 */
export async function allocateAssetNumber(client: Db, input: AssetClassification) {
  const prefix = await assetPrefix(client, input);
  const { rows: [row] } = await client.query(
    `INSERT INTO asset_number_counters (prefix,last_serial) VALUES ($1,1)
     ON CONFLICT (prefix) DO UPDATE SET last_serial=asset_number_counters.last_serial+1
     RETURNING last_serial`,
    [prefix],
  );
  if (row.last_serial > 999) throw new AssetNumberError(`All 999 serial numbers for ${prefix} are used.`, 409);
  return `${prefix}-${String(row.last_serial).padStart(3, "0")}`;
}

/** The only sanctioned way to change a stored number; always logged. Needs an open transaction. */
export async function changeAssetNumber(
  client: Db,
  change: { assetId: string; from: string; to: string; action: "migration" | "rollback" | "renumber"; reason: string; actor: string },
) {
  await client.query(`SELECT set_config('app.asset_renumber','on',true)`);
  await client.query(`UPDATE fixed_assets SET code=$1, updated_at=NOW() WHERE id=$2`, [change.to, change.assetId]);
  await client.query(`SELECT set_config('app.asset_renumber','off',true)`);
  // An undecided approval should show the current number; decided ones and journals keep history.
  await client.query(
    `UPDATE approvals SET source_no=$1 WHERE source_type='asset_purchase' AND source_id=$2 AND status='Pending'`,
    [change.to, change.assetId],
  );
  await client.query(
    `INSERT INTO asset_number_log (asset_id,old_number,new_number,action,reason,actor) VALUES ($1,$2,$3,$4,$5,$6)`,
    [change.assetId, change.from, change.to, change.action, change.reason, change.actor],
  );
}

export type MigrationOverrides = Record<string, { department?: string; capitalisationDate?: string }>;

/**
 * Renumbers legacy FA-0001 style assets. The caller owns the transaction, so a
 * dry run is simply a rollback. Assets with missing data are listed, never guessed.
 */
export async function migrateAssetNumbers(client: Db, overrides: MigrationOverrides, actor: string) {
  await ensureAssetNumberingSchema(client);
  await client.query(`LOCK TABLE fixed_assets IN SHARE ROW EXCLUSIVE MODE`);
  const count = async () => Number((await client.query(`SELECT COUNT(*) AS n FROM fixed_assets`)).rows[0].n);
  const before = await count();
  const { rows: assets } = await client.query(`SELECT * FROM fixed_assets ORDER BY code`);
  const migrated: { id: string; oldNumber: string; newNumber: string }[] = [];
  const exceptions: { id: string; number: string; reason: string }[] = [];
  let untouched = 0;
  for (const asset of assets) {
    if (!/^FA-\d+$/.test(asset.code)) { untouched += 1; continue; }
    const override = overrides[asset.code] ?? {};
    const input = {
      branch: String(asset.branch ?? ""),
      category: String(asset.category ?? ""),
      department: override.department ?? asset.department ?? "",
      capitalisationDate: override.capitalisationDate ?? asset.capitalisation_date ?? "",
    };
    let newNumber: string;
    try {
      newNumber = await allocateAssetNumber(client, input);
    } catch (error) {
      if (!(error instanceof AssetNumberError)) throw error;
      exceptions.push({ id: asset.id, number: asset.code, reason: error.message });
      continue;
    }
    await client.query(
      `UPDATE fixed_assets SET department=$1, capitalisation_date=$2 WHERE id=$3`,
      [input.department, input.capitalisationDate, asset.id],
    );
    await changeAssetNumber(client, {
      assetId: asset.id, from: asset.code, to: newNumber, action: "migration",
      reason: "Structured asset numbering", actor,
    });
    migrated.push({ id: asset.id, oldNumber: asset.code, newNumber });
  }
  const after = await count();
  if (before !== after || migrated.length + exceptions.length + untouched !== after) {
    throw new Error(`Record count reconciliation failed (before ${before}, after ${after})`);
  }
  return { before, after, migrated, exceptions, untouched };
}

/** Restores the pre-migration numbers from the audit log. Serial counters are kept so a number is never reissued. */
export async function rollbackAssetNumbers(client: Db, actor: string) {
  await client.query(`LOCK TABLE fixed_assets IN SHARE ROW EXCLUSIVE MODE`);
  // Latest migration entry per asset; assets already carrying that number need nothing.
  const { rows } = await client.query(`
    SELECT a.id, a.code, m.old_number FROM fixed_assets a
    JOIN LATERAL (
      SELECT old_number FROM asset_number_log
      WHERE asset_id=a.id AND action='migration' ORDER BY id DESC LIMIT 1
    ) m ON TRUE
    WHERE a.code <> m.old_number ORDER BY m.old_number`);
  for (const asset of rows) {
    await changeAssetNumber(client, {
      assetId: asset.id, from: asset.code, to: asset.old_number, action: "rollback",
      reason: "Migration rolled back", actor,
    });
  }
  return { restored: rows.length };
}
