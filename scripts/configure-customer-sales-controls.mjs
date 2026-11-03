// Explicitly approved shared-data setup. Dry-runs roll back; never posts transactions.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

assert(process.argv.includes("--shared-database"), "Select the approved --shared-database explicitly.");
const apply = process.argv.includes("--apply");
const root = fileURLToPath(new URL("../", import.meta.url));
const { build } = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url))("esbuild");
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
assert(process.env.NEON_DATABASE_URL, "The existing shared Neon connection must be configured.");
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
        contents: "export const pool = { query() { throw new Error('Validation cannot query a database'); } };",
        loader: "js",
      }));
    },
  }],
});
const { validateAccount, validateJournalLines, resolveFinanceMappings, RESTAURANT_OUTLETS } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
const client = new Client({ connectionString: process.env.NEON_DATABASE_URL });
const quoteIdentifier = value => `"${value.replaceAll('"', '""')}"`;
await client.connect();
try {
  assert.equal((await client.query("SELECT current_database() AS name")).rows[0].name, "neondb",
    "Unexpected shared database; refusing to change configuration.");
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='60s'");
  await client.query("LOCK TABLE accounts,company_settings,payment_methods IN SHARE ROW EXCLUSIVE MODE");
  const branches = (await client.query("SELECT name FROM branches WHERE status='Active'")).rows.map(row => row.name);
  for (const branch of RESTAURANT_OUTLETS) assert(branches.includes(branch), `Missing active branch: ${branch}`);
  const tableNames = (await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('accounts','company_settings','payment_methods') ORDER BY tablename",
  )).rows.map(row => row.tablename);
  const historyFingerprint = async () => {
    const result = {};
    for (const name of tableNames) {
      result[name] = (await client.query(`SELECT md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS hash
        FROM (SELECT md5(to_jsonb(t)::text) AS h FROM public.${quoteIdentifier(name)} t) r`)).rows[0].hash;
    }
    return result;
  };
  const beforeHistory = await historyFingerprint();
  const originalAccounts = (await client.query("SELECT * FROM accounts ORDER BY id")).rows;
  const originalMethods = (await client.query("SELECT * FROM payment_methods ORDER BY id")).rows;
  const otherSettingsHash = async () => (await client.query(`SELECT md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS hash
    FROM (SELECT md5(to_jsonb(t)::text) AS h FROM company_settings t WHERE key<>'finance_account_mappings') r`)).rows[0].hash;
  const beforeSettingsHash = await otherSettingsHash();
  const setting = (await client.query(
    "SELECT value FROM company_settings WHERE key='finance_account_mappings' FOR UPDATE",
  )).rows[0];
  assert(setting, "Finance mapping setting is missing.");
  const originalMappings = typeof setting.value === "string" ? JSON.parse(setting.value) : setting.value;
  const mappings = structuredClone(originalMappings);
  const expectedMappings = structuredClone(originalMappings);
  const corporateMethods = originalMethods.filter(method => method.type === "corporate" && method.enabled);
  const voucherMethods = originalMethods.filter(method => method.type === "voucher");
  assert.equal(corporateMethods.length, 1, "Expected one enabled corporate tender.");
  assert.equal(voucherMethods.length, 1, "Expected one voucher/gift-card tender.");
  const corporateId = corporateMethods[0].id;
  const voucherId = voucherMethods[0].id;
  const accounts = [...originalAccounts];
  const created = [], checks = [];
  const compatible = (account, branch) => account?.branch === branch && account.status === "Active" &&
    account.type === "Assets" && account.classification === "Current Assets" && !account.is_group_account &&
    !accounts.some(candidate => candidate.parent_id === account.id);

  for (const branch of RESTAURANT_OUTLETS) {
    assert(mappings.branchMappings?.[branch], `Missing explicit branch setup for ${branch}`);
    const code = `12080-${branch.toUpperCase().replaceAll(" ", "-")}`;
    const name = `Accounts Receivable — ${branch}`;
    const candidates = accounts.filter(account => account.name === name && compatible(account, branch));
    assert(candidates.length <= 1, `Ambiguous customer receivable accounts for ${branch}`);
    let target = candidates[0];
    const reused = !!target;
    if (!target) {
      assert(!accounts.some(account => account.code === code), `Account code collision: ${code}`);
      const body = validateAccount({
        code, name, type: "Assets", classification: "Current Assets", branch,
        parentId: null, isGroupAccount: false, status: "Active",
      }, accounts, ["All Branches", ...RESTAURANT_OUTLETS]);
      target = (await client.query(`INSERT INTO accounts
        (id,code,name,type,classification,branch,status,is_group_account,parent_id,balance,created_by,created_date)
        VALUES($1,$2,$3,$4,$5,$6,'Active',false,NULL,0,$7,CURRENT_DATE::text) RETURNING *`,
      [randomUUID(), body.code, body.name, body.type, body.classification, branch,
        "Approved customer sales control setup"])).rows[0];
      assert.equal(Number(target.balance), 0);
      created.push({ id: target.id, code: target.code, branch });
      accounts.push(target);
    }
    for (const value of [mappings, expectedMappings]) {
      value.branchMappings[branch].accountsReceivable = target.id;
      value.branchMappings[branch].paymentMethodAccounts = {
        ...value.branchMappings[branch].paymentMethodAccounts, [corporateId]: target.id,
      };
    }
    const resolved = resolveFinanceMappings(mappings, branch);
    assert.equal(resolved.accountsReceivable, target.id);
    assert.equal(resolved.paymentMethodAccounts[corporateId], target.id);
    for (const lines of [
      [{ accountId: target.id, debit: 11, credit: 0 }, { accountId: resolved.salesRevenue, debit: 0, credit: 10 }, { accountId: resolved.vatControl, debit: 0, credit: 1 }],
      [{ accountId: resolved.cashOnHand, debit: 11, credit: 0 }, { accountId: target.id, debit: 0, credit: 11 }],
    ]) {
      const validated = validateJournalLines(lines, accounts, true);
      assert(validated.ok, `${branch}: ${validated.error}`);
      for (const line of lines) {
        const account = accounts.find(value => value.id === line.accountId);
        assert(account && [branch, "All Branches"].includes(account.branch) &&
          account.status === "Active" && !account.is_group_account, `Invalid ${branch} preflight account`);
      }
    }
    checks.push({ branch, account: target.code, reused, newOpeningBalance: reused ? undefined : "0.000",
      corporateMapping: "customer receivable", invoiceAndReceiptPreflight: "passed" });
  }
  assert.deepEqual(mappings, expectedMappings);
  await client.query("UPDATE company_settings SET value=$1 WHERE key='finance_account_mappings'", [JSON.stringify(mappings)]);
  await client.query("UPDATE payment_methods SET enabled=false WHERE id=$1", [voucherId]);
  const retainedAccounts = (await client.query(
    "SELECT * FROM accounts WHERE id=ANY($1::text[]) ORDER BY id", [originalAccounts.map(account => account.id)],
  )).rows;
  assert.deepEqual(retainedAccounts, originalAccounts, "An existing account or balance changed.");
  const expectedMethods = originalMethods.map(method => method.id === voucherId ? { ...method, enabled: false } : method);
  assert.deepEqual((await client.query("SELECT * FROM payment_methods ORDER BY id")).rows, expectedMethods);
  assert.equal(await otherSettingsHash(), beforeSettingsHash);
  assert.deepEqual(await historyFingerprint(), beforeHistory, "Historical or unrelated data changed.");
  let recoveryFile;
  if (apply) {
    const dir = path.join(root, "generated-artifacts/customer-sales-controls");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    recoveryFile = path.join(dir, `before-${Date.now()}.json`);
    await writeFile(recoveryFile, JSON.stringify({
      originalMappings, voucher: { id: voucherId, enabled: voucherMethods[0].enabled }, created,
    }, null, 2), { mode: 0o600 });
  }
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({
    mode: apply ? "applied" : "dry-run rolled back", accountsCreated: created.length,
    branchesCovered: checks.length, voucherEnabled: false, existingAccountsAndBalances: "unchanged",
    historicalAndUnrelatedTables: "unchanged", checks, recoveryFile,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally { await client.end(); }
