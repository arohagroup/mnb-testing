import { pool } from "@workspace/db";
import { randomUUID } from "node:crypto";
import { validateAccount, isGroup, assertJournalScope } from "./accounting-rules";
import { accountBranchOptions, BRANCH_LOCATION_NAMES_SQL } from "./branch-options";

export async function maintainAccount(staff: any, input: any, id?: string, deactivate = false) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Same account lock ordering as posting: prevent hierarchy changes racing a posting.
    const { rows: accounts } = await client.query("SELECT * FROM accounts FOR UPDATE");
    const current = id ? accounts.find(a => a.id === id) : undefined;
    if (id && !current) throw Object.assign(new Error("Account not found"), { statusCode: 404 });
    if (current) assertJournalScope(staff, current);
    if (deactivate) {
      const result = await client.query("UPDATE accounts SET status='Inactive',updated_at=NOW() WHERE id=$1 RETURNING *", [id]);
      await client.query("COMMIT");
      return result.rows[0];
    }
    const branches = await client.query(BRANCH_LOCATION_NAMES_SQL);
    const body = validateAccount({
      ...current,
      parentId: current?.parent_id,
      isGroupAccount: current?.is_group_account ?? false,
      status: current?.status ?? "Active",
      ...input,
    }, accounts, accountBranchOptions(branches.rows.map(b => b.name)), id);
    assertJournalScope(staff, body);
    if (current) {
      const used = await client.query(
        `SELECT 1 FROM journal_entries j WHERE EXISTS
        (SELECT 1 FROM jsonb_array_elements(j.lines) l WHERE l->>'accountId'=$1) LIMIT 1`, [id]);
      if ((used.rows.length || Number(current.balance) !== 0) &&
          (body.type !== current.type || body.branch !== current.branch ||
           body.parentId !== current.parent_id || body.isGroupAccount !== isGroup(current, accounts))) {
        throw Object.assign(new Error("Account has historical activity or a balance. Type, branch, parent and posting role require manual review; deactivate instead."), { statusCode: 409 });
      }
    }
    const params = [body.code, body.name, body.type, body.parentId, body.branch, body.status, body.classification, body.isGroupAccount];
    const result = current
      ? await client.query(`UPDATE accounts SET code=$1,name=$2,type=$3,parent_id=$4,branch=$5,status=$6,
          classification=$7,is_group_account=$8,updated_at=NOW() WHERE id=$9 RETURNING *`, [...params, id])
      : await client.query(`INSERT INTO accounts(code,name,type,parent_id,branch,status,classification,is_group_account,id,created_by,created_date,balance)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0) RETURNING *`,
          [...params, randomUUID(), staff.name, new Date().toISOString().slice(0,10)]);
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
