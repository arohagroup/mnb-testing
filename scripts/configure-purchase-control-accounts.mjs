// Approved purchase-control setup. Defaults to rollback; never posts source documents.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const apiRequire = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { build } = apiRequire("esbuild");
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
assert(process.argv.includes("--preview-database"), "Explicit --preview-database selection is required");
assert(process.env.USE_PRODUCTION_DATABASE !== "true" && process.env.NODE_ENV !== "production",
  "This command targets only the currently approved preview connection");
const apply = process.argv.includes("--apply");
const compiled = await build({
  stdin: {
    contents: `export { validateJournalLines } from "./artifacts/api-server/src/lib/approval-links";
      export { validateAccount } from "./artifacts/api-server/src/lib/accounting-rules";
      export { resolveFinanceMappings } from "./artifacts/api-server/src/lib/finance-account-mappings";
      export { RESTAURANT_OUTLETS } from "./artifacts/api-server/src/lib/outlets";`,
    resolveDir: root, loader: "ts",
  },
  bundle: true, write: false, platform: "node", format: "esm", logLevel: "silent",
  plugins: [{
    name: "pure-validation-only",
    setup(plugin) {
      plugin.onResolve({ filter: /^@workspace\/db$/ }, () => ({ path: "db", namespace: "blocked" }));
      plugin.onLoad({ filter: /.*/, namespace: "blocked" }, () => ({
        contents: "export const pool = { query() { throw new Error('Pure validation must not access a database'); } };",
        loader: "js",
      }));
    },
  }],
});
const { validateAccount, validateJournalLines, resolveFinanceMappings, RESTAURANT_OUTLETS } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
const roles = [
  { key: "vatInputControl", prefix: "12250", name: "Input VAT", type: "Assets", classification: "Current Assets" },
  { key: "accountsPayable", prefix: "13040", name: "Accounts Payable", type: "Liabilities", classification: "Current Liabilities" },
];
const client = new Client({ connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL });
const fingerprint = async () => (await client.query(`SELECT
  (SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),'')) FROM journal_entries t) AS journals,
  (SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),'')) FROM finance_posting_events t) AS events,
  (SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),'')) FROM purchase_entries t) AS invoices,
  (SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY id),'')) FROM goods_receiving t) AS receipts,
  (SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY key),'')) FROM company_settings t
    WHERE key<>'finance_account_mappings') AS other_settings`)).rows[0];
await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='60s'");
  await client.query("LOCK TABLE accounts,company_settings IN SHARE ROW EXCLUSIVE MODE");
  const originalAccounts = (await client.query("SELECT * FROM accounts ORDER BY id")).rows;
  const accounts = [...originalAccounts];
  const unchangedHistory = await fingerprint();
  const originalMappings = JSON.parse((await client.query(
    "SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"],
  )).rows[0].value);
  const mappings = structuredClone(originalMappings);
  assert(mappings.branchMappings && !Array.isArray(mappings.branchMappings));
  const created = [], changes = [], checks = [];
  const compatible = (account, branch) => account &&
    [branch, "All Branches"].includes(account.branch) && account.status === "Active" &&
    !account.is_group_account && !accounts.some(a => a.parent_id === account.id);
  for (const branch of RESTAURANT_OUTLETS) {
    assert(Object.hasOwn(mappings.branchMappings, branch), `Missing existing branch mapping: ${branch}`);
    const override = mappings.branchMappings[branch];
    for (const role of roles) {
      const effective = resolveFinanceMappings(mappings, branch);
      const current = accounts.find(a => a.id === effective[role.key]);
      if (compatible(current, branch) && current.type === role.type && current.classification) continue;
      const code = `${role.prefix}-${branch.toUpperCase().replaceAll(" ", "-")}`;
      const name = `${role.name} — ${branch}`;
      const candidates = accounts.filter(a => a.branch === branch && a.name === name &&
        a.type === role.type && a.classification === role.classification && compatible(a, branch));
      assert(candidates.length <= 1, `Ambiguous ${role.name} accounts for ${branch}`);
      let target = candidates[0];
      if (!target) {
        assert(!accounts.some(a => a.code === code), `Account code collision: ${code}`);
        const body = validateAccount({
          code, name, type: role.type, classification: role.classification, branch,
          parentId: null, isGroupAccount: false, status: "Active",
        }, accounts, ["All Branches", ...RESTAURANT_OUTLETS]);
        const result = await client.query(`INSERT INTO accounts
          (id,code,name,type,classification,branch,status,is_group_account,parent_id,balance,created_by,created_date)
          VALUES ($1,$2,$3,$4,$5,$6,'Active',false,NULL,0,$7,CURRENT_DATE::text) RETURNING *`,
        [randomUUID(), body.code, body.name, body.type, body.classification, branch,
          "Approved purchase control account setup"]);
        target = result.rows[0];
        assert.equal(Number(target.balance), 0);
        accounts.push(target);
        created.push({ id: target.id, code: target.code, branch, role: role.key });
      }
      override[role.key] = target.id;
      changes.push({ branch, role: role.key, previous: current?.id ?? null, accountId: target.id, code: target.code });
    }
    const effective = resolveFinanceMappings(mappings, branch);
    const lines = [
      { accountId: effective.grniClearing, debit: 55, credit: 0 },
      { accountId: effective.vatInputControl, debit: 5.5, credit: 0 },
      { accountId: effective.accountsPayable, debit: 0, credit: 60.5 },
    ];
    const validated = validateJournalLines(lines, accounts, true);
    assert(validated.ok, `${branch}: ${validated.error}`);
    for (const line of lines) assert(compatible(accounts.find(a => a.id === line.accountId), branch),
      `${branch}: incompatible or unavailable posting account`);
    assert.equal(accounts.find(a => a.id === effective.grniClearing).type, "Liabilities");
    assert.equal(new Set(lines.map(l => l.accountId)).size, 3);
    checks.push({
      branch, grni: accounts.find(a => a.id === effective.grniClearing).code,
      inputVAT: accounts.find(a => a.id === effective.vatInputControl).code,
      accountsPayable: accounts.find(a => a.id === effective.accountsPayable).code,
      balancedInvoicePreflight: "passed",
    });
  }
  const expected = structuredClone(originalMappings);
  for (const change of changes) expected.branchMappings[change.branch][change.role] = change.accountId;
  assert.deepEqual(mappings, expected, "An unrelated mapping changed");
  assert.deepEqual(mappings.branchMappings["Isa Town"], originalMappings.branchMappings["Isa Town"]);
  let recoveryBackup;
  if (apply && changes.length) {
    const dir = path.join(root, "generated-artifacts/purchase-control-setup");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    recoveryBackup = path.join(dir, `before-${Date.now()}.json`);
    await writeFile(recoveryBackup, JSON.stringify({ originalMappings, created, changes }, null, 2), { mode: 0o600 });
    await client.query("UPDATE company_settings SET value=$1 WHERE key=$2",
      [JSON.stringify(mappings), "finance_account_mappings"]);
    assert.deepEqual(JSON.parse((await client.query("SELECT value FROM company_settings WHERE key=$1",
      ["finance_account_mappings"])).rows[0].value), expected);
  }
  const originalIds = new Set(originalAccounts.map(a => a.id));
  const after = (await client.query("SELECT * FROM accounts ORDER BY id")).rows;
  assert.deepEqual(after.filter(a => originalIds.has(a.id)), originalAccounts, "An existing account or balance changed");
  assert.equal(after.length, originalAccounts.length + created.length);
  assert.deepEqual(await fingerprint(), unchangedHistory, "Existing source documents, settings or history changed");
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    mode: apply ? "COMMITTED" : "ROLLED BACK", createdAccounts: created.length, mappingChanges: changes.length,
    checks, existingAccountsAndBalancesUnchanged: true, historyAndOtherSettingsUnchanged: true,
    noDocumentsPostedOrRetried: true, recoveryBackup,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
