// Adds the Corporate Income Tax provision and expense accounts through the normal account
// maintenance service (same validation and audit trail as the screen).
// Safe to re-run. `--rollback` deactivates these accounts.
import { pool } from "@workspace/db";
import { maintainAccount } from "../src/lib/account-maintenance";

const ACTOR = { id: null, name: "COA update: Corporate Income Tax", role: "Super Admin", branch: "All Branches", outlets: [] };
const ACCOUNTS = [
  { newCode: "230350", name: "Corporate Income Tax", type: "Liabilities", parent: "230000", isGroupAccount: true },
  { newCode: "230351", name: "Provision for Corporate Income Tax", type: "Liabilities", classification: "Current Liabilities", parent: "230350", isGroupAccount: false },
  { newCode: "420825", name: "Corporate Income Tax Expense", type: "Expenses", classification: "Expenses", parent: "420800", isGroupAccount: false },
];

async function find(newCode: string) {
  const { rows } = await pool.query("SELECT * FROM accounts WHERE new_code=$1", [newCode]);
  if (rows.length > 1) throw new Error(`Code ${newCode} is used more than once; resolve before continuing.`);
  return rows[0];
}

async function add() {
  for (const account of ACCOUNTS) {
    const parent = await find(account.parent);
    if (!parent) throw new Error(`Parent ${account.parent} is missing.`);
    const existing = await find(account.newCode);
    if (existing) {
      if (existing.name !== account.name || existing.parent_id !== parent.id || existing.is_group_account !== account.isGroupAccount) {
        throw new Error(`Code ${account.newCode} already belongs to "${existing.name}". Nothing changed for it.`);
      }
      console.log(`${account.newCode} already exists (${existing.status}); skipped.`);
      continue;
    }
    await maintainAccount(ACTOR, {
      newCode: account.newCode,
      name: account.name,
      type: account.type,
      parentId: parent.id,
      branch: "All Branches",
      status: "Active",
      isGroupAccount: account.isGroupAccount,
      ...(account.classification ? { classification: account.classification } : {}),
    });
    console.log(`${account.newCode} ${account.name} created.`);
  }
}

async function rollback() {
  // Posting account first: a head with active children cannot be deactivated.
  for (const account of [...ACCOUNTS].reverse()) {
    const existing = await find(account.newCode);
    if (!existing || existing.status === "Inactive") continue;
    const used = await pool.query(
      `SELECT 1 FROM journal_entries j WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(j.lines) l
       WHERE COALESCE(l->>'accountId',l->>'account_id')=$1) LIMIT 1`, [existing.id]);
    if (used.rows.length) throw new Error(`${account.newCode} has journal lines; it cannot be rolled back.`);
    await maintainAccount(ACTOR, {}, existing.id, true);
    console.log(`${account.newCode} deactivated.`);
  }
}

(process.argv.includes("--rollback") ? rollback() : add())
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => pool.end());
