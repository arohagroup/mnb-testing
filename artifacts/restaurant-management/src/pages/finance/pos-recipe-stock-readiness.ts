type ReadinessInput = {
  menuItems: any[];
  recipes: any[];
  inventory: any[];
};

const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const UNIT_FAMILIES: Record<string, { base: string; factor: number }> = {
  g: { base: "kg", factor: 0.001 }, gram: { base: "kg", factor: 0.001 }, grams: { base: "kg", factor: 0.001 },
  kg: { base: "kg", factor: 1 }, kilogram: { base: "kg", factor: 1 }, kilograms: { base: "kg", factor: 1 },
  ml: { base: "l", factor: 0.001 }, milliliter: { base: "l", factor: 0.001 }, milliliters: { base: "l", factor: 0.001 },
  l: { base: "l", factor: 1 }, liter: { base: "l", factor: 1 }, liters: { base: "l", factor: 1 },
  pcs: { base: "pcs", factor: 1 }, pc: { base: "pcs", factor: 1 }, piece: { base: "pcs", factor: 1 }, pieces: { base: "pcs", factor: 1 },
};

function toInventoryQuantity(quantity: number, recipeUnit: string, inventoryUnit: string): number | undefined {
  if (!recipeUnit || !inventoryUnit) return undefined;
  if (normalize(recipeUnit) === normalize(inventoryUnit)) return quantity;
  const from = UNIT_FAMILIES[normalize(recipeUnit)];
  const to = UNIT_FAMILIES[normalize(inventoryUnit)];
  if (!from || !to || from.base !== to.base) return undefined;
  return quantity * from.factor / to.factor;
}

export type PosIngredientCheck = {
  name: string;
  neededPerPortion: number | null;
  recipeUnit: string;
  stock: number | null;
  inventoryUnit: string | null;
  unitCost: number | null;
  status: "ready" | "missing" | "ambiguous" | "unit-mismatch" | "invalid" | "short" | "missing-cost";
  message: string;
};

export type PosRecipeCheck = {
  menuItemId: string;
  menuItemName: string;
  sellingPrice: number | null;
  recipeName: string | null;
  yieldPortions: number | null;
  portionsAvailable: number | null;
  costPerPortion: number | null;
  status: "ready" | "issue";
  issue: string | null;
  ingredients: PosIngredientCheck[];
};

export function analyzePosRecipeStock({ menuItems, recipes, inventory }: ReadinessInput): PosRecipeCheck[] {
  const activeMenuItems = menuItems.filter(item => item.available !== false && String(item.name ?? "").trim());
  const checks: PosRecipeCheck[] = [];

  for (const menuItem of activeMenuItems) {
    const menuItemName = String(menuItem.name).trim();
    const matchingRecipes = recipes.filter(recipe => normalize(recipe.menuItem ?? recipe.menu_item) === normalize(menuItemName));
    const base = {
      menuItemId: String(menuItem.id ?? menuItemName),
      menuItemName,
      sellingPrice: Number.isFinite(Number(menuItem.price)) ? Number(menuItem.price) : null,
    };

    if (matchingRecipes.length !== 1) {
      checks.push({
        ...base,
        recipeName: matchingRecipes.length ? matchingRecipes.map(recipe => String(recipe.name ?? "Unnamed recipe")).join(", ") : null,
        yieldPortions: null,
        portionsAvailable: null,
        costPerPortion: null,
        status: "issue",
        issue: matchingRecipes.length ? `Expected one recipe; found ${matchingRecipes.length}.` : "No recipe is linked to this menu item.",
        ingredients: [],
      });
      continue;
    }

    const recipe = matchingRecipes[0];
    const yieldPortions = Number(recipe.yieldPortions ?? recipe.yield_portions);
    const rawIngredients = Array.isArray(recipe.ingredients)
      ? recipe.ingredients
      : typeof recipe.ingredients === "string" ? JSON.parse(recipe.ingredients) : [];
    const recipeIsValid = Number.isFinite(yieldPortions) && yieldPortions > 0 && rawIngredients.length > 0;
    let computable = recipeIsValid;
    let costIsComplete = recipeIsValid;
    let limitingPortions = Number.POSITIVE_INFINITY;
    let costPerPortion = 0;

    const ingredients: PosIngredientCheck[] = rawIngredients.map((ingredient: any) => {
      const name = String(ingredient.name ?? "").trim();
      const recipeUnit = String(ingredient.unit ?? "").trim();
      const quantity = Number(ingredient.quantity);
      const neededPerPortion = recipeIsValid && Number.isFinite(quantity) && quantity > 0
        ? quantity / yieldPortions
        : null;

      if (!name || !recipeUnit || neededPerPortion === null) {
        computable = false;
        costIsComplete = false;
        return {
          name: name || "Unnamed ingredient",
          neededPerPortion,
          recipeUnit,
          stock: null,
          inventoryUnit: null,
          unitCost: null,
          status: "invalid",
          message: "Recipe needs a valid ingredient name, unit, and positive quantity.",
        };
      }

      const matches = inventory.filter(item => normalize(item.item) === normalize(name));
      if (matches.length === 0) {
        computable = false;
        costIsComplete = false;
        return {
          name, neededPerPortion, recipeUnit, stock: null, inventoryUnit: null, unitCost: null,
          status: "missing", message: `No matching inventory item at this branch for ${name}.`,
        };
      }
      if (matches.length > 1) {
        computable = false;
        costIsComplete = false;
        return {
          name, neededPerPortion, recipeUnit, stock: null, inventoryUnit: null, unitCost: null,
          status: "ambiguous", message: `Found ${matches.length} inventory items named ${name}; use one unambiguous item.`,
        };
      }

      const stockItem = matches[0];
      const inventoryUnit = String(stockItem.unit ?? "").trim();
      const stock = Number(stockItem.current_stock ?? stockItem.currentStock);
      const unitCostValue = stockItem.unitCost ?? stockItem.unit_cost;
      const unitCost = unitCostValue == null || unitCostValue === "" ? null : Number(unitCostValue);
      const neededInInventoryUnit = toInventoryQuantity(neededPerPortion, recipeUnit, inventoryUnit);
      if (neededInInventoryUnit === undefined || !Number.isFinite(stock)) {
        computable = false;
        costIsComplete = false;
        return {
          name, neededPerPortion, recipeUnit, stock: Number.isFinite(stock) ? stock : null, inventoryUnit,
          unitCost: Number.isFinite(unitCost) ? unitCost : null,
          status: "unit-mismatch",
          message: `Cannot reconcile recipe unit "${recipeUnit}" with inventory unit "${inventoryUnit}".`,
        };
      }

      const possible = Math.max(0, Math.floor((stock + 1e-9) / neededInInventoryUnit));
      limitingPortions = Math.min(limitingPortions, possible);
      const hasPositiveCost = unitCost !== null && Number.isFinite(unitCost) && unitCost > 0;
      if (unitCost !== null && hasPositiveCost) costPerPortion += neededInInventoryUnit * unitCost;
      else costIsComplete = false;

      if (stock + 1e-9 < neededInInventoryUnit) {
        return {
          name, neededPerPortion, recipeUnit, stock, inventoryUnit,
          unitCost: Number.isFinite(unitCost) ? unitCost : null,
          status: "short",
          message: `Short: one portion needs ${neededInInventoryUnit.toFixed(3)} ${inventoryUnit}; ${stock.toFixed(3)} ${inventoryUnit} is on hand.`,
        };
      }
      if (!hasPositiveCost) {
        return {
          name, neededPerPortion, recipeUnit, stock, inventoryUnit,
          unitCost: Number.isFinite(unitCost) ? unitCost : null,
          status: "missing-cost",
          message: `A positive unit cost is required for ${name}.`,
        };
      }
      return {
        name, neededPerPortion, recipeUnit, stock, inventoryUnit, unitCost,
        status: "ready",
        message: "Enough stock and a positive unit cost are available.",
      };
    });

    const issue = !recipeIsValid
      ? "Recipe needs a positive yield and at least one ingredient."
      : ingredients.find(item => item.status !== "ready")?.message ?? null;
    const status = recipeIsValid && ingredients.length > 0 && ingredients.every(item => item.status === "ready")
      ? "ready"
      : "issue";
    checks.push({
      ...base,
      recipeName: String(recipe.name ?? "Unnamed recipe"),
      yieldPortions: Number.isFinite(yieldPortions) ? yieldPortions : null,
      portionsAvailable: computable && Number.isFinite(limitingPortions) ? limitingPortions : null,
      costPerPortion: costIsComplete ? Math.round(costPerPortion * 1000) / 1000 : null,
      status,
      issue,
      ingredients,
    });
  }

  return checks;
}
