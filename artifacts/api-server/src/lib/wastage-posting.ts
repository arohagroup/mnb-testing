import { resolveFinanceMappings } from "./finance-account-mappings";
import { createFinancePostingEvent } from "./finance-posting";
import { postInventoryMovement } from "./inventory-posting";

type Client = { query: (sql: string, values?: any[]) => Promise<{ rows: any[] }> };
const blocked = (message: string) => Object.assign(new Error(message), { statusCode: 409 });

/** Called inside the approval transaction. A write-off and its journal are inseparable.
 * Existing, unlinked wastage is never backfilled. The configured branch inventory-loss
 * account is used explicitly, rather than guessing or creating an expense account. */
export async function postApprovedWastage(client: Client, sourceId: string, actor: { id: string; name: string }) {
  const source = (await client.query("SELECT * FROM wastage WHERE id::text=$1 FOR UPDATE", [sourceId])).rows[0];
  if (!source) throw blocked("Wastage record not found.");
  const existing = await client.query(
    "SELECT status FROM finance_posting_events WHERE source_type='wastage' AND source_id=$1 AND event_type='approved' FOR UPDATE",
    [sourceId],
  );
  if (existing.rows[0]?.status === "Posted") throw blocked("This wastage already has a posted journal; it cannot be posted twice.");
  const items = await client.query(
    "SELECT * FROM inventory_items WHERE lower(trim(item))=lower(trim($1)) AND location=$2 ORDER BY id FOR UPDATE",
    [source.item, source.branch],
  );
  if (items.rows.length !== 1) throw blocked("The wastage item must match exactly one inventory item at this branch.");
  const item = items.rows[0];
  const qty = Number(source.qty);
  const cost = Number(source.unit_cost);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost <= 0 ||
      String(source.unit).trim().toLowerCase() !== String(item.unit).trim().toLowerCase() ||
      !Number.isFinite(Number(item.current_stock)) || Number(item.current_stock) < qty) {
    throw blocked("Check the wastage quantity, stock unit, positive cost and available branch stock. Nothing was deducted.");
  }
  if (Math.abs(Number(item.unit_cost) - cost) > 0.0005 || !Number.isFinite(Number(item.unit_cost))) {
    throw blocked("The stock unit cost changed after submission. Reject this request and submit a new wastage entry at the current cost.");
  }
  const settings = await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"]);
  let stored: any;
  try { stored = typeof settings.rows[0]?.value === "string" ? JSON.parse(settings.rows[0].value) : settings.rows[0]?.value; }
  catch { throw blocked("Finance mappings are invalid; correct them before approving wastage."); }
  if (!stored?.branchMappings?.[source.branch]) throw blocked(`Configure explicit inventory finance mappings for ${source.branch}.`);
  const mappings = resolveFinanceMappings(stored, source.branch);
  const debit = mappings.inventoryAdjustmentLoss;
  const credit = mappings.inventoryAsset;
  if (!debit || !credit || debit === credit) throw blocked(`Configure separate inventory-loss expense and inventory-asset accounts for ${source.branch}.`);
  const accounts = await client.query(
    `SELECT a.*, EXISTS(SELECT 1 FROM accounts child WHERE child.parent_id=a.id) AS has_children
     FROM accounts a WHERE a.id=ANY($1::text[]) FOR UPDATE`,
    [[debit, credit]],
  );
  for (const [id, type] of [[debit, "Other Expenses"], [credit, "Assets"]]) {
    const account = accounts.rows.find(row => row.id === id);
    if (!account || account.status !== "Active" || account.is_group_account || account.has_children ||
        account.type !== type || ![source.branch, "All Branches"].includes(String(account.branch))) {
      throw blocked(`The ${source.branch} inventory-loss and inventory accounts must be active, correctly classified branch leaf accounts.`);
    }
  }
  const amount = Math.round(qty * cost * 1000) / 1000;
  if (!Number.isFinite(amount) || amount <= 0) throw blocked("The wastage valuation must be finite and at least BHD 0.001.");
  const movements = await postInventoryMovement(client, {
    sourceType: "wastage", sourceId, eventType: "approved", branch: source.branch, createdBy: actor.name,
    requireAllLinesPosted: true,
    lines: [{ inventoryItemId: String(item.id), itemName: item.item, quantity: -qty, unit: item.unit, unitCost: cost }],
  });
  if (movements.length !== 1 || movements[0].status !== "Posted") throw blocked("Wastage stock movement could not post. No stock or accounting changes were saved.");
  const finance = await createFinancePostingEvent(client, {
    sourceType: "wastage", sourceId, eventType: "approved", branch: source.branch, date: source.date,
    createdBy: actor.name, description: `Wastage ${source.no}: ${source.item} — ${source.reason}`,
    sourcePayload: { sourceNo: source.no, item: source.item, qty, unit: item.unit, unitCost: cost, amount },
    lines: [{ accountId: debit, debit: amount, credit: 0 }, { accountId: credit, debit: 0, credit: amount }],
  }, actor);
  if (finance.status !== "Posted") throw blocked(`Wastage accounting could not post: ${finance.reason ?? "check the branch accounts"}. No changes were saved.`);
  await client.query("UPDATE wastage SET approved_by=$1 WHERE id::text=$2", [actor.name, sourceId]);
  return finance;
}
