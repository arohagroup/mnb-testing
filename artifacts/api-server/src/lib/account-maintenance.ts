import { pool } from "@workspace/db";
import { randomUUID } from "node:crypto";
import { validateAccount, validateHierarchy, isHierarchicalChart, isGroup, assertJournalScope } from "./accounting-rules";
import { accountBranchOptions } from "./branch-options";

const AUDITED_FIELDS: Array<[string, string]> = [
  ["code", "code"], ["newCode", "new_code"], ["name", "name"], ["type", "type"],
  ["classification", "classification"], ["parentId", "parent_id"], ["branch", "branch"],
  ["status", "status"], ["isGroupAccount", "is_group_account"], ["hierarchyLevel", "hierarchy_level"],
  ["displayOrder", "display_order"],
];

function auditChanges(before: any, after: any) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [label, column] of AUDITED_FIELDS) {
    const from = before?.[column] ?? null;
    const to = after?.[column] ?? null;
    if (String(from ?? "") !== String(to ?? "")) changes[label] = { from, to };
  }
  return changes;
}

async function writeAudit(client: any, staff: any, accountId: string, action: string, changes: Record<string, unknown>) {
  await client.query(
    `INSERT INTO account_audit_log (account_id,action,changes,actor_id,actor_name) VALUES ($1,$2,$3,$4,$5)`,
    [accountId, action, JSON.stringify(changes), staff?.id ?? null, staff?.name ?? null],
  );
}

const groupCodeFor = (type: string, name: string) =>
  `G-${`${type}-${name}`.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

export async function maintainAccount(staff: any, input: any, id?: string, deactivate = false) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Same account lock ordering as posting: prevent hierarchy changes racing a posting.
    const { rows: accounts } = await client.query("SELECT * FROM accounts FOR UPDATE");
    const current = id ? accounts.find(a => a.id === id) : undefined;
    if (id && !current) throw Object.assign(new Error("Account not found"), { statusCode: 404 });
    if (current) assertJournalScope(staff, current);
    const hierarchical = isHierarchicalChart(accounts);
    if (deactivate) {
      if (accounts.some(a => a.parent_id === id && a.status === "Active")) {
        throw Object.assign(new Error("Deactivate or move the active accounts under this group first."), { statusCode: 409 });
      }
      const result = await client.query("UPDATE accounts SET status='Inactive',updated_at=NOW() WHERE id=$1 RETURNING *", [id]);
      await writeAudit(client, staff, id!, "Deactivated", auditChanges(current, result.rows[0]));
      await client.query("COMMIT");
      return result.rows[0];
    }
    const merged = {
      ...current,
      newCode: current?.new_code ?? null,
      parentId: current?.parent_id,
      isGroupAccount: current?.is_group_account ?? false,
      status: current?.status ?? "Active",
      ...input,
    };
    if (typeof merged.newCode === "string") merged.newCode = merged.newCode.trim() || null;
    // New posting accounts use the main-account number as their code when no legacy code is given.
    if (!current && !String(merged.code ?? "").trim()) {
      merged.code = merged.isGroupAccount
        ? (merged.newCode ? `G-${merged.newCode}` : groupCodeFor(String(merged.type ?? ""), String(merged.name ?? "")))
        : merged.newCode ?? "";
    }
    const parent = merged.parentId ? accounts.find(a => a.id === merged.parentId) : undefined;
    // Below the level-1 class, accounts inherit the account type from their parent group.
    // Posting accounts keep their own classification so reports group them as before.
    if (hierarchical && parent && Number(parent.hierarchy_level) >= 2) {
      // An existing posting can have a more specific type (e.g. POS COGS under Expenses).
      // A rename or move must never implicitly reclassify its balances.
      merged.type = current?.type ?? parent.type;
      if (!merged.isGroupAccount && !merged.classification) merged.classification = parent.classification;
    }
    const body = validateAccount(merged, accounts, accountBranchOptions(current?.branch), id);
    const level = hierarchical ? validateHierarchy(body, accounts, id) : (current?.hierarchy_level ?? null);
    assertJournalScope(staff, body);
    if (current) {
      const used = await client.query(
        `SELECT 1 FROM journal_entries j WHERE EXISTS
        (SELECT 1 FROM jsonb_array_elements(j.lines) l WHERE COALESCE(l->>'accountId',l->>'account_id')=$1) LIMIT 1`, [id]);
      const hasHistory = Boolean(used.rows.length || Number(current.balance) !== 0);
      // Moving within the same account type keeps every posted amount on the same
      // account ID, so it is allowed. Type, branch and posting role stay locked.
      if (hasHistory &&
          (body.type !== current.type || body.branch !== current.branch ||
           body.isGroupAccount !== isGroup(current, accounts) ||
           (!hierarchical && body.parentId !== current.parent_id))) {
        throw Object.assign(new Error("Account has historical activity or a balance. Type, branch and posting role require manual review; deactivate instead."), { statusCode: 409 });
      }
    }
    const displayOrder = Number.isFinite(Number(input.displayOrder))
      ? Number(input.displayOrder)
      : current?.display_order ?? (body.newCode && /^\d+$/.test(body.newCode) ? Number(body.newCode) : 0);
    const params = [body.code, body.name, body.type, body.parentId, body.branch, body.status, body.classification || null,
      body.isGroupAccount, body.newCode, level, displayOrder];
    const result = current
      ? await client.query(`UPDATE accounts SET code=$1,name=$2,type=$3,parent_id=$4,branch=$5,status=$6,
          classification=$7,is_group_account=$8,new_code=$9,hierarchy_level=$10,display_order=$11,updated_at=NOW() WHERE id=$12 RETURNING *`, [...params, id])
      : await client.query(`INSERT INTO accounts(code,name,type,parent_id,branch,status,classification,is_group_account,new_code,hierarchy_level,display_order,id,created_by,created_date,balance)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0) RETURNING *`,
          [...params, randomUUID(), staff.name, new Date().toISOString().slice(0,10)]);
    const saved = result.rows[0];
    const changes = auditChanges(current, saved);
    const action = !current ? "Created"
      : changes.parentId ? "Moved"
      : changes.status ? (saved.status === "Active" ? "Activated" : "Deactivated")
      : "Updated";
    if (!current || Object.keys(changes).length) await writeAudit(client, staff, saved.id, action, changes);
    await client.query("COMMIT");
    return saved;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
