import { describe, expect, it } from "vitest";
import { analyzePosRecipeStock } from "./pos-recipe-stock-readiness";

const menuItems = [{ id: "m1", name: "Test Bowl", price: 4.5, available: true }];
const recipes = [{
  name: "Test Bowl Recipe",
  menuItem: "Test Bowl",
  yieldPortions: 2,
  ingredients: [
    { name: "Rice", quantity: 600, unit: "g" },
    { name: "Oil", quantity: 20, unit: "ml" },
  ],
}];
const inventory = [
  { item: "Rice", location: "Hoora", current_stock: "1.2", unit: "kg", unit_cost: "2" },
  { item: "Oil", location: "Hoora", current_stock: "0.005", unit: "l", unit_cost: "3" },
];

describe("POS recipe and branch-stock readiness", () => {
  it("calculates portions using compatible units and flags short ingredients", () => {
    const [result] = analyzePosRecipeStock({ menuItems, recipes, inventory });
    expect(result.status).toBe("issue");
    expect(result.portionsAvailable).toBe(0);
    expect(result.costPerPortion).toBe(0.63);
    expect(result.ingredients.map(item => item.status)).toEqual(["ready", "short"]);
    expect(result.ingredients[1].message).toContain("Short:");
  });

  it("reports missing and duplicate recipes instead of guessing", () => {
    const results = analyzePosRecipeStock({
      menuItems: [...menuItems, { id: "m2", name: "No Recipe", price: 2, available: true }],
      recipes: [...recipes, { ...recipes[0], name: "Duplicate", menuItem: "Test Bowl" }],
      inventory,
    });
    expect(results[0].issue).toContain("found 2");
    expect(results[1].issue).toContain("No recipe");
  });

  it("does not report disabled menu items as missing recipes", () => {
    const results = analyzePosRecipeStock({
      menuItems: [...menuItems, { id: "m2", name: "Disabled", available: false }],
      recipes,
      inventory,
    });
    expect(results).toHaveLength(1);
  });
});
