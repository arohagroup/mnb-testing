// One-time multi-level Chart of Accounts migration.
// Usage: node scripts/apply-coa-hierarchy.mjs --dry-run | --apply
// Creates Level 1 (category) and Level 2 (classification) group nodes, links the
// 204 existing posting accounts to them, and stores the approved new codes.
// Account IDs, old codes, balances and journals are never changed.
import pg from "pg";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const dryRun = process.argv.includes("--dry-run");
if (!dryRun && !process.argv.includes("--apply")) {
  throw new Error("This migration writes to shared Neon. Use --dry-run or run with --apply after explicit approval.");
}
const connectionString = process.env.NEON_DATABASE_URL;
if (!connectionString) throw new Error("The shared NEON_DATABASE_URL connection is not configured.");
const connection = new URL(connectionString);
if (connection.searchParams.get("sslmode") === "require") connection.searchParams.set("sslmode", "verify-full");

// Level 1 categories in reporting order, each with its Level 2 classifications.
// refCode values are the workbook's group codes; missing ones stay null.
export const COA_STRUCTURE = [
  { type: "Assets", refCode: "1", classes: [["Current Assets", "11"], ["Fixed Assets", "12"]] },
  { type: "Liabilities", refCode: "2", classes: [["Current Liabilities", "21"], ["Long Term Liabilities", "22"]] },
  { type: "Equity", refCode: "3", classes: [["Equity / Capital", "31"]] },
  { type: "Revenue", refCode: "4", classes: [["Income", "41"], ["Other Income", "42"]] },
  { type: "Expenses", refCode: "5", classes: [["Cost of Sales", "51"], ["Expenses", "61"]] },
  { type: "Cost of Goods Sold", refCode: null, classes: [["Cost of Sales", "51"]] },
  { type: "Other Expenses", refCode: null, classes: [["Expenses", "71"]] },
  { type: "Other Income", refCode: null, classes: [["Other Income", "42"]] },
];
const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const groupId = (type, classification) => `coa-group-${slug(type)}${classification ? `--${slug(classification)}` : ""}`;
const groupCode = (type, classification) => `G-${slug(type).toUpperCase()}${classification ? `-${slug(classification).toUpperCase()}` : ""}`;

const source = JSON.parse(await readFile(new URL("../migrations/data/coa-new-codes.json", import.meta.url), "utf8"));
const overrides = source.approvedOverrides ?? {};
const mapping = source.accounts.map((row) => ({ ...row, newCode: overrides[row.code] ?? row.newCode }));

const report = { generatedAt: new Date().toISOString(), source: source.source, dryRun, workbookRows: mapping.length,
  approvedOverrides: overrides, successful: [], duplicates: [], missingMappings: [], errors: [], groupsCreated: [] };

const pool = new pg.Pool({ connectionString: connection.toString(), connectionTimeoutMillis: 10000, max: 1 });
const client = await pool.connect();
try {
  // Validate the workbook mapping before touching the database.
  const seenOld = new Map(); const seenNew = new Map();
  for (const row of mapping) {
    if (seenOld.has(row.code)) report.duplicates.push({ field: "Existing Code", value: row.code, accounts: [seenOld.get(row.code), row.name] });
    if (seenNew.has(row.newCode)) report.duplicates.push({ field: "New Code", value: row.newCode, accounts: [seenNew.get(row.newCode), row.name] });
    seenOld.set(row.code, row.name); seenNew.set(row.newCode, row.name);
    if (!/^\d{6}$/.test(row.newCode)) report.errors.push({ code: row.code, error: `New code ${row.newCode} is not 6 digits` });
    if (!COA_STRUCTURE.some((t) => t.type === row.type && t.classes.some(([c]) => c === row.classification))) {
      report.errors.push({ code: row.code, error: `No category/classification group for ${row.type} / ${row.classification}` });
    }
  }

  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='10s'");
  await client.query(await readFile(new URL("../migrations/20261211_coa_hierarchy.sql", import.meta.url), "utf8"));
  await client.query("LOCK TABLE accounts IN SHARE ROW EXCLUSIVE MODE");

  const before = await client.query(`SELECT count(*)::int AS n, COALESCE(sum(balance),0)::text AS total,
    md5(string_agg(id||':'||code||':'||balance::text, ',' ORDER BY id) FILTER (WHERE id NOT LIKE 'coa-group-%')) AS fingerprint FROM accounts`);
  const journalsBefore = await client.query(`SELECT count(*)::int AS n, md5(COALESCE(string_agg(lines::text, ',' ORDER BY id), '')) AS fp FROM journal_entries`);
  const { rows: existing } = await client.query("SELECT * FROM accounts");
  const byCode = new Map(); 
  for (const account of existing.filter((a) => !a.id.startsWith("coa-group-"))) {
    if (byCode.has(account.code)) report.duplicates.push({ field: "Database Code", value: account.code });
    byCode.set(account.code, account);
  }
  for (const row of mapping) if (!byCode.has(row.code)) report.missingMappings.push({ code: row.code, name: row.name, issue: "Workbook account not found in database" });
  const mapped = new Set(mapping.map((row) => row.code));
  for (const account of byCode.values()) if (!mapped.has(account.code)) report.missingMappings.push({ code: account.code, name: account.name, issue: "Database account has no workbook new code" });
  if (report.duplicates.length || report.errors.length || report.missingMappings.length) {
    throw Object.assign(new Error("Workbook validation failed; nothing was changed."), { report });
  }

  // Create (or refresh) the group nodes.
  let order = 0;
  for (const category of COA_STRUCTURE) {
    order += 1;
    const l1 = groupId(category.type);
    await client.query(
      `INSERT INTO accounts (id,code,new_code,name,type,classification,is_group_account,parent_id,branch,status,created_by,created_date,balance,hierarchy_level,display_order)
       VALUES ($1,$2,$3,$4,$5,NULL,true,NULL,'All Branches','Active','COA migration',CURRENT_DATE::text,0,1,$6)
       ON CONFLICT (id) DO UPDATE SET new_code=EXCLUDED.new_code,name=EXCLUDED.name,hierarchy_level=1,display_order=EXCLUDED.display_order,is_group_account=true,updated_at=NOW()`,
      [l1, groupCode(category.type), category.refCode, category.type, category.type, order]);
    report.groupsCreated.push({ level: 1, name: category.type, code: category.refCode });
    let classOrder = 0;
    for (const [classification, refCode] of category.classes) {
      classOrder += 1;
      await client.query(
        `INSERT INTO accounts (id,code,new_code,name,type,classification,is_group_account,parent_id,branch,status,created_by,created_date,balance,hierarchy_level,display_order)
         VALUES ($1,$2,$3,$4,$5,$4,true,$6,'All Branches','Active','COA migration',CURRENT_DATE::text,0,2,$7)
         ON CONFLICT (id) DO UPDATE SET new_code=EXCLUDED.new_code,parent_id=EXCLUDED.parent_id,hierarchy_level=2,display_order=EXCLUDED.display_order,is_group_account=true,updated_at=NOW()`,
        [groupId(category.type, classification), groupCode(category.type, classification), refCode, classification, category.type, l1, classOrder]);
      report.groupsCreated.push({ level: 2, name: `${category.type} / ${classification}`, code: refCode });
    }
  }

  // Link each posting account; keep id, code, name, type, classification and balance.
  for (const row of mapping) {
    const account = byCode.get(row.code);
    const parentId = groupId(account.type, account.classification);
    const displayOrder = Number(row.newCode);
    const { rowCount } = await client.query(
      `UPDATE accounts SET new_code=$1,parent_id=$2,hierarchy_level=3,display_order=$3,is_group_account=false,updated_at=NOW() WHERE id=$4`,
      [row.newCode, parentId, displayOrder, account.id]);
    if (rowCount !== 1) { report.errors.push({ code: row.code, error: "Update failed" }); continue; }
    await client.query(
      `INSERT INTO account_audit_log (account_id,action,changes,actor_name) VALUES ($1,'Imported',$2,'COA migration')`,
      [account.id, JSON.stringify({ newCode: { from: account.new_code ?? null, to: row.newCode }, parentId: { from: account.parent_id ?? null, to: parentId }, hierarchyLevel: { from: account.hierarchy_level ?? null, to: 3 } })]);
    report.successful.push({ code: row.code, newCode: row.newCode, name: account.name, type: account.type, classification: account.classification });
  }

  const after = await client.query(`SELECT count(*)::int AS n, COALESCE(sum(balance),0)::text AS total,
    md5(string_agg(id||':'||code||':'||balance::text, ',' ORDER BY id) FILTER (WHERE id NOT LIKE 'coa-group-%')) AS fingerprint FROM accounts`);
  const journalsAfter = await client.query(`SELECT count(*)::int AS n, md5(COALESCE(string_agg(lines::text, ',' ORDER BY id), '')) AS fp FROM journal_entries`);
  const orphan = await client.query(`SELECT count(*)::int AS n FROM accounts a WHERE a.is_group_account=false AND (a.parent_id IS NULL OR a.hierarchy_level IS DISTINCT FROM 3 OR NOT EXISTS (SELECT 1 FROM accounts p WHERE p.id=a.parent_id AND p.hierarchy_level=2))`);
  const fingerprintBefore = before.rows[0].fingerprint;
  if (after.rows[0].total !== before.rows[0].total || after.rows[0].fingerprint !== fingerprintBefore ||
      journalsAfter.rows[0].fp !== journalsBefore.rows[0].fp || orphan.rows[0].n !== 0 || report.errors.length ||
      report.successful.length !== mapping.length) {
    throw Object.assign(new Error("Post-migration verification failed; the transaction was rolled back."), { report });
  }
  report.verification = { accountsBefore: before.rows[0].n, accountsAfter: after.rows[0].n, balanceTotal: after.rows[0].total,
    balancesAndCodesUnchanged: true, journalsUnchanged: true, postingAccountsWithoutValidParent: 0 };
  if (!dryRun) {
    await client.query(
      `INSERT INTO company_settings (key,value) VALUES ('coa_import_report',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
      [JSON.stringify(report)]);
  }
  await client.query(dryRun ? "ROLLBACK" : "COMMIT");
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  if (error.report) console.error(JSON.stringify(error.report, null, 1));
  throw error;
} finally {
  client.release();
  await pool.end();
}
await mkdir(new URL("../../../exports/", import.meta.url), { recursive: true });
await writeFile(new URL(`../../../exports/coa-import-report${dryRun ? "-dry-run" : ""}.json`, import.meta.url), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ dryRun, successful: report.successful.length, duplicates: report.duplicates.length,
  missingMappings: report.missingMappings.length, errors: report.errors.length, groups: report.groupsCreated.length, verification: report.verification }));
