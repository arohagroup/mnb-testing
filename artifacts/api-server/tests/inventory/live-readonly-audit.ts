import { pool } from "@workspace/db";
import { RESTAURANT_OUTLETS } from "../../src/lib/outlets";
import { resolveFinanceMappings } from "../../src/lib/finance-account-mappings";

// Deliberately read-only: safe to run against the user's shared Neon database.
// Prints operational coverage, not credentials, people, or account balances.
const normalize = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const expected: Record<string, string> = {
  inventoryAsset: "Assets", costOfSales: "Cost of Goods Sold", inventoryAdjustmentLoss: "Other Expenses",
  inventoryAdjustmentGain: "Other Income", openingBalanceEquity: "Equity", grniClearing: "Liabilities",
  interbranchReceivable: "Assets", interbranchPayable: "Liabilities",
};
const client = await pool.connect();
try {
  await client.query("BEGIN READ ONLY");
  await client.query("SET LOCAL statement_timeout='15s'");
  await client.query("SET LOCAL lock_timeout='2s'");
  const settings = (await client.query("SELECT value FROM company_settings WHERE key=$1", ["finance_account_mappings"])).rows[0]?.value;
  const stored = typeof settings === "string" ? JSON.parse(settings) : settings ?? {};
  const accounts = (await client.query("SELECT id,code,name,type,branch,status,is_group_account,parent_id FROM accounts")).rows;
  const items = (await client.query(
    "SELECT id,item,location,unit,current_stock,unit_cost FROM inventory_items WHERE location=ANY($1::text[])",
    [[...RESTAURANT_OUTLETS]],
  )).rows;
  const recipes = (await client.query("SELECT menu_item,yield_portions,ingredients FROM recipes")).rows;
  const menu = (await client.query("SELECT name FROM menu_items")).rows;
  const recipeProblems = menu.filter(row => recipes.filter(recipe => normalize(recipe.menu_item) === normalize(row.name)).length !== 1).map(row => row.name);
  const branches = RESTAURANT_OUTLETS.map(branch => {
    const mappings = resolveFinanceMappings(stored, branch);
    const mappingIssues = Object.entries(expected).flatMap(([field, type]) => {
      const account = accounts.find(account => account.id === mappings[field]);
      const hasChildren = accounts.some(child => child.parent_id === account?.id);
      const branchAllowed = account?.branch === branch || (field === "grniClearing" && account?.branch === "All Branches");
      return !account || account.status !== "Active" || account.is_group_account || hasChildren ||
        account.type !== type || !branchAllowed ? [{
          field, problem: !account ? "Missing account" : account.branch !== branch ? `Assigned to ${account.branch}` :
            account.type !== type ? `Type is ${account.type}; expected ${type}` : "Inactive or group account",
          account: account ? { id: account.id, code: account.code, name: account.name, branch: account.branch, type: account.type } : null,
        }] : [];
    });
    const stock = items.filter(item => item.location === branch);
    const missing = new Set<string>();
    const ambiguous = new Set<string>();
    const unitDifferences = new Set<string>();
    for (const recipe of recipes) {
      for (const ingredient of Array.isArray(recipe.ingredients) ? recipe.ingredients : []) {
        const matches = stock.filter(item => normalize(item.item) === normalize(ingredient.name));
        if (!matches.length) missing.add(ingredient.name);
        if (matches.length > 1) ambiguous.add(ingredient.name);
        if (matches.length === 1 && normalize(matches[0].unit) !== normalize(ingredient.unit)) {
          unitDifferences.add(`${ingredient.name}: ${ingredient.unit} → ${matches[0].unit}`);
        }
      }
    }
    return { branch, stockRows: stock.length, zeroStockRows: stock.filter(item => Number(item.current_stock) <= 0).length,
      invalidCostRows: stock.filter(item => !Number.isFinite(Number(item.unit_cost)) || Number(item.unit_cost) <= 0).length,
      mappingIssues, missingIngredients: [...missing], ambiguousIngredients: [...ambiguous], unitDifferences: [...unitDifferences] };
  });
  const inventoryReviews = (await client.query(
    "SELECT source_type,COUNT(*)::integer AS count FROM inventory_transactions WHERE status='NeedsReview' GROUP BY source_type",
  )).rows;
  const financeReviews = (await client.query(
    "SELECT source_type,COUNT(*)::integer AS count FROM finance_posting_events WHERE status='NeedsReview' GROUP BY source_type",
  )).rows;
  await client.query("ROLLBACK");
  const missingNames = new Set(branches.flatMap(branch => branch.missingIngredients));
  const missingIngredientDefinitions = recipes.flatMap(recipe =>
    (Array.isArray(recipe.ingredients) ? recipe.ingredients : [])
      .filter((ingredient: any) => missingNames.has(ingredient.name))
      .map((ingredient: any) => ({ recipe: recipe.menu_item, ...ingredient })));
  process.stdout.write(JSON.stringify({ readOnly: true, recipes: recipes.length, menuItems: menu.length, menuRecipeProblems: recipeProblems, branches, missingIngredientDefinitions, inventoryReviews, financeReviews }, null, 2) + "\n");
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  // Never dump connection errors that might contain a connection string.
  process.stderr.write(`Read-only inventory audit failed: ${error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted]") : "unknown error"}\n`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
