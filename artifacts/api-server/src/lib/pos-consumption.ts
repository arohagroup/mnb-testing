import { resolveFinanceMappings } from "./finance-account-mappings";
import { createFinancePostingEvent, type FinancePostingClient } from "./finance-posting";
import { postInventoryMovement, type InventoryMovementLine } from "./inventory-posting";

/** Called only on a new finalization transition. Finance retries use this stored valuation, not today's recipe or cost. */
export async function postPosConsumption(client: FinancePostingClient, order: {
  id: string; branch: string; date: string; items: any[]; createdBy?: string;
}) {
  const lines: InventoryMovementLine[] = [];
  const issues: string[] = [];
  for (const sold of order.items) {
    const recipes = (await client.query(
      "SELECT * FROM recipes WHERE lower(trim(menu_item))=$1",
      [String(sold.name ?? "").trim().toLowerCase()],
    )).rows;
    if (recipes.length !== 1) { issues.push(`Exactly one recipe is required for ${sold.name}`); continue; }
    const recipe = recipes[0];
    const ingredients = typeof recipe.ingredients === "string" ? JSON.parse(recipe.ingredients) : recipe.ingredients;
    const portions = Number(recipe.yield_portions);
    if (!Array.isArray(ingredients) || !ingredients.length || !Number.isFinite(portions) || portions <= 0) {
      issues.push(`Recipe ingredients and positive yield are required for ${sold.name}`); continue;
    }
    for (const ingredient of ingredients) {
      const quantity = Number(ingredient.quantity) * Number(sold.quantity) / portions;
      if (!ingredient.name || !ingredient.unit || !Number.isFinite(quantity) || quantity <= 0) {
        issues.push(`Invalid ingredient quantity or unit in ${sold.name}`); continue;
      }
      lines.push({ itemName: ingredient.name, unit: ingredient.unit, quantity: -quantity });
    }
  }
  // Incomplete recipes must not silently consume only a subset of the ingredients.
  const movements = issues.length ? [] : await postInventoryMovement(client, {
    sourceType: "pos_order", sourceId: order.id, eventType: "served",
    branch: order.branch, lines, createdBy: order.createdBy,
    requireAllLinesPosted: true,
  });
  if (!lines.length && !issues.length) issues.push("Itemized recipes are required to calculate the cost of this sale");
  if (movements.some(row => row.status !== "Posted")) issues.push("Some ingredient movements require inventory review");
  if (movements.some(row => row.unit_cost === null || row.unit_cost === "" || !Number.isFinite(Number(row.unit_cost)))) {
    issues.push("Ingredient costs are missing; an accountant must review the original valuation");
  }
  const totalCost = Math.round(movements.reduce((sum, row) =>
    sum + Math.abs(Number(row.quantity)) * Number(row.unit_cost), 0) * 1000) / 1000;
  if (!issues.length && (!Number.isFinite(totalCost) || totalCost <= 0)) issues.push("A positive verified ingredient cost is required");
  const value = (await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"])).rows[0]?.value;
  const mappings = resolveFinanceMappings(value, order.branch);
  const reason = issues.length ? issues.join("; ") : !(mappings.inventoryAsset && mappings.costOfSales)
    ? "Configure this branch's inventory asset and cost-of-sales accounts" : undefined;
  return createFinancePostingEvent(client, {
    sourceType: "pos_order_cost", sourceId: order.id, eventType: "consumed",
    description: `Ingredient cost for POS order ${order.id}`, date: order.date, branch: order.branch,
    sourcePayload: { totalCost, valuationVerified: !issues.length, manualReviewOnly: !!issues.length,
      inventoryTransactions: movements.map(row => ({ id: row.id, quantity: row.quantity, unitCost: row.unit_cost, status: row.status })) },
    reason,
    lines: !reason ? [{ accountId: mappings.costOfSales, debit: totalCost, credit: 0 },
      { accountId: mappings.inventoryAsset, debit: 0, credit: totalCost }] : undefined,
  });
}
