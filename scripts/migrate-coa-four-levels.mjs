// Restructure the stored Chart of Accounts into four levels from the client workbook.
// Usage: node scripts/migrate-coa-four-levels.mjs            (dry run, always rolls back)
//        node scripts/migrate-coa-four-levels.mjs --apply    (backs up the accounts table, then commits)
// Balances, account IDs, client (existing) codes and journal history are never changed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildPlan, loadWorkbookPlan, validatePlan } from "./lib/coa-four-level-plan.mjs";

const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const apply = process.argv.includes("--apply");
const BACKUP_TABLE = "accounts_backup_before_coa4_20261214";
const canonical = type => ({ "Cost of Goods Sold": "Expenses", "Other Expenses": "Expenses", "Other Income": "Revenue" }[type] || type);

const client = new Client({ connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN");
  const { rows: accounts } = await client.query("SELECT * FROM accounts ORDER BY id FOR UPDATE");
  assert(!accounts.some(a => Number(a.hierarchy_level) === 4), "The chart already has level-4 accounts; migration was already applied.");
  const livePostings = accounts.filter(a => !a.is_group_account);
  const oldGroups = accounts.filter(a => a.is_group_account);
  const balanceBefore = livePostings.reduce((sum, a) => sum + Number(a.balance), 0).toFixed(3);

  const plan = buildPlan(loadWorkbookPlan(), livePostings);
  const problems = validatePlan(plan);
  const blocking = plan.exceptions.filter(e => e.issue === "Duplicated" || (e.issue === "Unmapped" && !e.newCode) || (e.issue === "Missing" && e.clientCode));
  assert.equal(problems.length, 0, `Plan validation failed:\n${problems.join("\n")}`);
  assert.equal(blocking.length, 0, `Unresolved client codes:\n${JSON.stringify(blocking, null, 2)}`);
  assert.equal(plan.postings.length, livePostings.length, "Every live posting account must map to exactly one level-4 account");

  const byCode = new Map([...plan.groups, ...plan.postings].map(node => [node.code, node]));
  for (const node of [...plan.groups.filter(g => g.level >= 2), ...plan.postings]) {
    const parent = byCode.get(node.parentCode);
    if (parent.level >= 2) assert.equal(canonical(node.type), canonical(parent.type), `${node.code} type ${node.type} differs from parent ${parent.code} ${parent.type}`);
  }

  if (apply) {
    await client.query(`DROP TABLE IF EXISTS ${BACKUP_TABLE}`);
    await client.query(`CREATE TABLE ${BACKUP_TABLE} AS SELECT * FROM accounts`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const idFor = code => `coa4-${code}`;
  for (const group of [...plan.groups].sort((a, b) => a.level - b.level || a.code.localeCompare(b.code))) {
    await client.query(
      `INSERT INTO accounts (id, code, new_code, name, type, classification, is_group_account, parent_id, branch, status,
        created_by, created_date, balance, hierarchy_level, display_order)
       VALUES ($1,$2,$3,$4,$5,NULL,true,$6,'All Branches','Active','COA four-level migration',$7,0,$8,$9)`,
      [idFor(group.code), `G-${group.code}`, group.code, group.name, group.type,
        group.parentCode ? idFor(group.parentCode) : null, today, group.level, Number(group.code)],
    );
  }
  // Clear posting codes first so the unique posting-code index never sees a transient clash.
  await client.query("UPDATE accounts SET new_code = NULL WHERE is_group_account = false");
  for (const posting of plan.postings) {
    const before = livePostings.find(a => a.id === posting.accountId);
    await client.query(
      `UPDATE accounts SET parent_id=$1, new_code=$2, hierarchy_level=4, display_order=$3, updated_at=NOW() WHERE id=$4`,
      [idFor(posting.parentCode), posting.code, Number(posting.code), posting.accountId],
    );
    await client.query(
      `INSERT INTO account_audit_log (account_id, action, changes, actor_id, actor_name) VALUES ($1,'Moved',$2,NULL,'COA four-level migration')`,
      [posting.accountId, JSON.stringify({
        parentId: { from: before.parent_id, to: idFor(posting.parentCode) },
        newCode: { from: before.new_code, to: posting.code },
        hierarchyLevel: { from: before.hierarchy_level, to: 4 },
      })],
    );
  }
  const oldIds = oldGroups.map(g => g.id);
  const { rows: stillChildren } = await client.query("SELECT id FROM accounts WHERE parent_id = ANY($1) AND NOT (id = ANY($1))", [oldIds]);
  assert.equal(stillChildren.length, 0, "Old three-level groups still have children");
  await client.query("DELETE FROM accounts WHERE id = ANY($1) AND is_group_account = true AND balance = 0", [oldIds]);

  const { rows: after } = await client.query("SELECT * FROM accounts");
  const afterById = new Map(after.map(a => [a.id, a]));
  const balanceAfter = after.filter(a => !a.is_group_account).reduce((sum, a) => sum + Number(a.balance), 0).toFixed(3);
  assert.equal(balanceAfter, balanceBefore, "Posting balances changed");
  for (const account of after) {
    const level = Number(account.hierarchy_level);
    assert(level >= 1 && level <= 4, `${account.code} has no level`);
    if (level === 1) { assert(!account.parent_id, `${account.code} level 1 has a parent`); continue; }
    const parent = afterById.get(account.parent_id);
    assert(parent && Number(parent.hierarchy_level) === level - 1, `Orphan or wrong level: ${account.new_code} ${account.name}`);
    assert.equal(account.is_group_account, level < 4, `${account.new_code} posting role does not match level ${level}`);
  }
  const counts = after.reduce((acc, a) => ({ ...acc, [a.hierarchy_level]: (acc[a.hierarchy_level] ?? 0) + 1 }), {});
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", counts, balanceBefore, balanceAfter, removedOldGroups: oldIds.length, exceptions: plan.exceptions.length }, null, 2));
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(apply ? `Committed. Backup table: ${BACKUP_TABLE}` : "Dry run rolled back; nothing was changed.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
