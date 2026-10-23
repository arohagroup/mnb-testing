// Explicitly approved development maintenance; never imported by application startup.
// Default: roll back the proposed changes. --apply --development-only commits them.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
assert(process.argv.includes("--development-only"), "Pass --development-only; this maintenance is not for production.");
const apply = process.argv.includes("--apply");
const client = new Client({ connectionString: process.env.DATABASE_URL });
const roles = [
  ["cashOnHand", "Cash on Hand", "Assets", "Current Assets", "CASH"],
  ["salesRevenue", "Sales Revenue", "Revenue", "Income", "SALES"],
  ["serviceChargeRevenue", "Service-charge Revenue", "Revenue", "Income", "SERVICE"],
  ["vatControl", "Output VAT", "Liabilities", "Current Liabilities", "VAT"],
  ["inventoryAsset", "Ingredient Inventory", "Assets", "Current Assets", "STOCK"],
  ["costOfSales", "Cost of Sales", "Cost of Goods Sold", "Cost of Sales", "COGS"],
];
const tenders = {
  cash: ["POS Cash", "CASH"],
  card: ["Card Settlement Clearing", "CARD"],
  benefit: ["Benefit Pay Clearing", "BENEFIT"],
  online: ["Online Payment Clearing", "ONLINE"],
};
// These are existing, user-identified posting accounts. No historical type or balance is changed.
const approvedReuse = {
  "Central Kitchen": { inventoryAsset: "12120" },
  "Head Office": { costOfSales: "15500" },
};
const protectedTables = [
  "journal_entries", "finance_posting_events", "orders", "order_payments",
  "inventory_items", "inventory_transactions", "purchase_entries", "goods_receiving",
];
const fingerprint = async () => {
  const values = {};
  for (const table of protectedTables) {
    // Table names above are a fixed maintenance allowlist, never external input.
    values[table] = (await client.query(`SELECT md5(COALESCE(
      string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text),'')) AS hash FROM public.${table} t`)).rows[0].hash;
  }
  return values;
};

await client.connect();
try {
  const target = (await client.query("SELECT current_database() AS name,inet_server_addr()::text AS host")).rows[0];
  assert.equal(target.name, "heliumdb", "Refusing a non-development database.");
  assert(!target.host || ["127.0.0.1", "::1"].includes(target.host), "Refusing a remote database.");
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout='5s'");
  await client.query("LOCK TABLE accounts, company_settings IN SHARE ROW EXCLUSIVE MODE");
  const beforeHistory = await fingerprint();
  const { rows: originals } = await client.query("SELECT * FROM accounts ORDER BY id");
  const accounts = [...originals];
  const setting = (await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"])).rows[0];
  assert(setting, "An explicit existing finance mapping configuration is required.");
  const originalMappings = JSON.parse(setting.value);
  const mappings = structuredClone(originalMappings);
  const branches = (await client.query(`SELECT DISTINCT location AS name FROM restaurant_tables
    UNION SELECT 'Central Kitchen' UNION SELECT 'Head Office' ORDER BY name`)).rows.map(row => row.name);
  assert(branches.every(name => typeof name === "string" && name.trim() && name !== "All Branches"));
  const methods = (await client.query("SELECT id,name,type,enabled FROM payment_methods ORDER BY id")).rows;
  const compatible = (id, branch, type) => accounts.find(a => a.id === id && a.branch === branch &&
    a.type === type && a.status === "Active" && !a.is_group_account && !accounts.some(child => child.parent_id === a.id));
  const created = [];
  const reused = new Set();
  const choose = async (branch, suffix, name, type, classification, existingId, reuseCode) => {
    let account = compatible(existingId, branch, type);
    if (!account && reuseCode) {
      const candidates = accounts.filter(a => a.code === reuseCode);
      assert.equal(candidates.length, 1, `Approved reuse code ${reuseCode} is missing or ambiguous.`);
      account = compatible(candidates[0].id, branch, type);
      assert(account, `Approved reuse code ${reuseCode} is not a compatible posting account.`);
    }
    if (account) { reused.add(account.id); return account.id; }
    const token = createHash("sha256").update(branch).digest("hex").slice(0, 10).toUpperCase();
    const code = `POS-${token}-${suffix}`;
    const prior = accounts.filter(a => a.code === code);
    assert(prior.length <= 1, `Duplicate account code: ${code}`);
    if (prior.length) {
      assert(compatible(prior[0].id, branch, type), `Previously created account ${code} needs manual review.`);
      reused.add(prior[0].id);
      return prior[0].id;
    }
    const { rows } = await client.query(`INSERT INTO accounts
      (id,code,name,type,classification,branch,status,is_group_account,created_by,created_date,balance)
      VALUES($1,$2,$3,$4,$5,$6,'Active',false,$7,CURRENT_DATE::text,0) RETURNING *`,
    [randomUUID(), code, `${name} — ${branch}`, type, classification, branch, "Approved development POS setup"]);
    accounts.push(rows[0]); created.push({ branch, role: suffix, code });
    return rows[0].id;
  };
  mappings.branchMappings ??= {};
  for (const branch of branches) {
    const existing = mappings.branchMappings[branch] ?? {};
    const resolved = { ...mappings, ...existing,
      paymentMethodAccounts: { ...mappings.paymentMethodAccounts, ...existing.paymentMethodAccounts } };
    const next = { ...existing, paymentMethodAccounts: { ...existing.paymentMethodAccounts } };
    for (const [field, name, type, classification, suffix] of roles) {
      next[field] = await choose(branch, suffix, name, type, classification, resolved[field], approvedReuse[branch]?.[field]);
    }
    for (const method of methods.filter(m => m.enabled && Object.hasOwn(tenders, m.type))) {
      const [name, suffix] = tenders[method.type];
      next.paymentMethodAccounts[method.id] = method.type === "cash"
        ? compatible(resolved.paymentMethodAccounts[method.id], branch, "Assets")?.id ?? next.cashOnHand
        : await choose(branch, suffix, name, "Assets", "Current Assets", resolved.paymentMethodAccounts[method.id]);
    }
    // Corporate credit, vouchers and disabled/unknown methods retain their existing explicit settings.
    mappings.branchMappings[branch] = next;
  }
  const { branchMappings: _oldBranches, ...oldBase } = originalMappings;
  const { branchMappings: _newBranches, ...newBase } = mappings;
  assert.deepEqual(newBase, oldBase, "Default and non-POS configuration must not change.");
  for (const branch of branches) {
    const next = mappings.branchMappings[branch];
    for (const [field, , type] of roles) assert(compatible(next[field], branch, type));
    for (const method of methods.filter(m => m.enabled && Object.hasOwn(tenders, m.type))) {
      assert(compatible(next.paymentMethodAccounts[method.id], branch, "Assets"));
    }
    const original = originalMappings.branchMappings?.[branch] ?? {};
    for (const [key, value] of Object.entries(original)) {
      if (roles.some(([field]) => field === key)) continue;
      if (key === "paymentMethodAccounts") {
        for (const [method, account] of Object.entries(value)) {
          if (methods.some(m => m.id === method && m.enabled && Object.hasOwn(tenders, m.type))) continue;
          assert.equal(next.paymentMethodAccounts[method], account);
        }
      } else assert.deepEqual(next[key], value);
    }
  }
  await client.query("UPDATE company_settings SET value=$1 WHERE key=$2",
    [JSON.stringify(mappings), "finance_account_mappings"]);
  const currentOriginals = (await client.query("SELECT * FROM accounts WHERE id=ANY($1::text[]) ORDER BY id",
    [originals.map(a => a.id)])).rows;
  assert.deepEqual(currentOriginals, originals, "Existing account rows or balances changed.");
  assert.deepEqual(await fingerprint(), beforeHistory, "Historical source, stock or journal records changed.");
  console.log(JSON.stringify({
    mode: apply ? "apply" : "dry run (rolled back)", branches: branches.length,
    createdAccounts: created.length, reusedAccounts: reused.size, created,
    notNewlyConfigured: methods.filter(m => m.enabled && !Object.hasOwn(tenders, m.type)).map(m => m.name),
    existingAccountsAndHistoryUnchanged: true,
  }, null, 2));
  await client.query(apply ? "COMMIT" : "ROLLBACK");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally { await client.end(); }
