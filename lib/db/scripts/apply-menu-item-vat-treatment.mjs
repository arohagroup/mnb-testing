import pg from "pg";
import { readFile } from "node:fs/promises";

const dryRun = process.argv.includes("--dry-run");
if (!dryRun && !process.argv.includes("--apply")) {
  throw new Error("This migration writes to shared Neon. Use --dry-run or run with --apply after explicit approval.");
}

const connectionString = process.env.NEON_DATABASE_URL;
if (!connectionString) throw new Error("The shared NEON_DATABASE_URL connection is not configured.");

const connection = new URL(connectionString);
if (connection.searchParams.get("sslmode") === "require") {
  connection.searchParams.set("sslmode", "verify-full");
}

const pool = new pg.Pool({
  connectionString: connection.toString(),
  connectionTimeoutMillis: 10000,
  max: 1,
});
const client = await pool.connect();

const tableExists = async (tableName) => {
  const { rows } = await client.query(
    "SELECT to_regclass($1) IS NOT NULL AS present",
    [`public.${tableName}`],
  );
  return rows[0]?.present === true;
};

const snapshot = async () => {
  const { rows: [menu] } = await client.query("SELECT count(*)::text AS count FROM public.menu_items");
  const { rows: [tax] } = await client.query(`
    SELECT
      count(*) FILTER (WHERE section = 'categories')::text AS category_rows,
      count(*) FILTER (WHERE section = 'categories' AND data <> '{}'::jsonb)::text AS populated_category_rows,
      COALESCE(
        jsonb_agg(jsonb_build_object('section', section, 'data', data) ORDER BY section)
          FILTER (WHERE section <> 'categories'),
        '[]'::jsonb
      )::text AS other_tax_settings
    FROM public.tax_settings
  `);
  const { rows: [column] } = await client.query(`
    SELECT count(*)::int AS present
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'menu_items'
      AND column_name = 'vat_treatment'
  `);
  let treatments = null;
  if (column.present === 1) {
    const { rows } = await client.query(`
      SELECT COALESCE(vat_treatment, '(unassigned)') AS treatment, count(*)::text AS count
      FROM public.menu_items
      GROUP BY COALESCE(vat_treatment, '(unassigned)')
      ORDER BY treatment
    `);
    treatments = rows;
  }
  return {
    menuItems: menu.count,
    vatTreatmentColumn: column.present === 1,
    treatments,
    categoryRows: tax.category_rows,
    populatedCategoryRows: tax.populated_category_rows,
    otherTaxSettings: tax.other_tax_settings,
  };
};

try {
  const { rows: [identity] } = await client.query(`
    SELECT current_database() AS database_name, current_schema() AS schema_name,
      inet_server_addr()::text AS server_address
  `);
  if (!identity.database_name || identity.schema_name !== "public") {
    throw new Error("The connected database target could not be verified; no changes were made.");
  }
  if (!(await tableExists("menu_items")) || !(await tableExists("tax_settings"))) {
    throw new Error("The expected menu and tax-settings tables were not found; no changes were made.");
  }

  await client.query("BEGIN");
  await client.query("SET LOCAL search_path TO public");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query(`
    LOCK TABLE public.menu_items, public.tax_settings
    IN SHARE ROW EXCLUSIVE MODE
  `);
  const before = await snapshot();

  const migration = await readFile(
    new URL("../migrations/20261107_menu_item_vat_treatment.sql", import.meta.url),
    "utf8",
  );
  await client.query(migration);

  const after = await snapshot();
  const { rows: [schema] } = await client.query(`
    SELECT
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_schema='public' AND table_name='menu_items' AND column_name='vat_treatment') AS vat_column,
      (SELECT count(*)::int FROM public.tax_settings
       WHERE section='categories' AND data <> '{}'::jsonb) AS active_category_rates
  `);
  if (
    schema.vat_column !== 1 ||
    schema.active_category_rates !== 0 ||
    before.menuItems !== after.menuItems ||
    before.categoryRows !== after.categoryRows ||
    before.otherTaxSettings !== after.otherTaxSettings ||
    (before.vatTreatmentColumn && JSON.stringify(before.treatments) !== JSON.stringify(after.treatments)) ||
    (!before.vatTreatmentColumn &&
      after.treatments?.reduce((sum, item) => sum + Number(item.count), 0) !== Number(before.menuItems))
  ) {
    throw new Error("The migration verification failed; the transaction was rolled back.");
  }

  await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  console.log(JSON.stringify({
    databaseHost: connection.hostname,
    databaseName: identity.database_name,
    schema: identity.schema_name,
    serverAddress: identity.server_address,
    dryRun,
    applied: !dryRun,
    menuItemsPreserved: before.menuItems,
    existingItemTreatmentsPreserved: true,
    legacyCategoryRatesCleared: schema.active_category_rates === 0,
    otherTaxSettingsPreserved: before.otherTaxSettings === after.otherTaxSettings,
  }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
