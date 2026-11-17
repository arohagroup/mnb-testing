import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { PosAccountingReadiness } from "./pos-accounting-readiness";

vi.mock("@/lib/api", () => ({
  api: {
    menu: { items: vi.fn() },
    recipes: { list: vi.fn(), update: vi.fn() },
    operations: { inventory: vi.fn() },
  },
}));

beforeAll(() => {
  if (!HTMLElement.prototype.scrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  }
});

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("POS recipe and stock readiness dialog", () => {
  afterEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it("allows the readiness card to be hidden and shown again", () => {
    renderWithQuery(
      <PosAccountingReadiness
        branches={["Hoora"]}
        mappings={{}}
        accounts={[]}
        methods={[]}
        onConfigure={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Check recipes & stock" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand POS accounting readiness" }));
    expect(screen.getByRole("button", { name: "Check recipes & stock" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("button-toggle-pos-accounting-readiness"));
    expect(screen.queryByRole("button", { name: "Check recipes & stock" })).toBeNull();
    expect(screen.queryByTestId("pos-accounting-readiness-details")).toBeNull();

    fireEvent.click(screen.getByTestId("button-toggle-pos-accounting-readiness"));
    expect(screen.getByRole("button", { name: "Check recipes & stock" })).toBeTruthy();
  });

  it("checks recipes and branch stock together and shows portions and shortages", async () => {
    vi.mocked(api.menu.items).mockResolvedValue([
      { id: "menu-chicken", name: "Chicken Tikka", price: 4.5, available: true },
      { id: "menu-soup", name: "Soup", price: 1.2, available: true },
    ] as any);
    vi.mocked(api.recipes.list).mockResolvedValue([{
      id: "recipe-chicken",
      name: "Chicken Tikka Recipe",
      menuItem: "Chicken Tikka",
      yieldPortions: 1,
      ingredients: [{ name: "Chicken Breast", quantity: 0.3, unit: "kg" }],
    }] as any);
    vi.mocked(api.operations.inventory).mockResolvedValue([{
      id: "stock-chicken",
      item: "Chicken Breast",
      current_stock: "0.1",
      unit: "kg",
      unit_cost: "2",
      location: "Hoora",
    }] as any);

    renderWithQuery(
      <PosAccountingReadiness
        branches={["Hoora"]}
        mappings={{}}
        accounts={[]}
        methods={[]}
        onConfigure={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Expand POS accounting readiness" }));
    fireEvent.click(screen.getByRole("button", { name: "Check recipes & stock" }));
    expect(await screen.findByRole("heading", { name: "Hoora recipe & stock check" })).toBeTruthy();
    expect(api.menu.items).toHaveBeenCalledOnce();
    expect(api.recipes.list).toHaveBeenCalledOnce();
    expect(api.operations.inventory).toHaveBeenCalledWith("Hoora");

    const chickenResult = await screen.findByTestId("result-pos-stock-menu-chicken");
    expect(chickenResult.textContent).toContain("Portions possible: 0");
    expect(chickenResult.textContent).toContain("Short: one portion needs 0.300 kg; 0.100 kg is on hand.");
    expect(await screen.findByText("No recipe is linked to this menu item.")).toBeTruthy();
    expect(within(chickenResult).getByText("Short")).toBeTruthy();
  });

  it("links an unassigned recipe to the missing menu item", async () => {
    const recipe = {
      id: "recipe-soup",
      name: "Soup Base",
      menuItem: "",
      prepTimeMins: 10,
      yieldPortions: 4,
      sellingPrice: 1.5,
      ingredients: [{ name: "Tomato", quantity: 1, unit: "kg" }],
    };
    vi.mocked(api.menu.items).mockResolvedValue([
      { id: "menu-soup", name: "Soup", price: 1.5, available: true },
    ] as any);
    vi.mocked(api.recipes.list).mockResolvedValue([recipe] as any);
    vi.mocked(api.recipes.update).mockResolvedValue({ ...recipe, menuItem: "Soup" } as any);
    vi.mocked(api.operations.inventory).mockResolvedValue([] as any);

    renderWithQuery(
      <PosAccountingReadiness
        branches={["Hoora"]}
        mappings={{}}
        accounts={[]}
        methods={[]}
        onConfigure={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Expand POS accounting readiness" }));
    fireEvent.click(screen.getByRole("button", { name: "Check recipes & stock" }));
    const missingRecipeMessage = await screen.findByText("No recipe is linked to this menu item.");
    const result = missingRecipeMessage.closest("article");
    if (!result) throw new Error("Recipe check result card was not found.");

    fireEvent.click(within(result).getByRole("button", { name: "Link recipe" }));
    fireEvent.click(within(result).getByTestId("select-recipe-link-menu-soup"));
    fireEvent.click(await screen.findByRole("option", { name: "Soup Base · unlinked" }));
    fireEvent.click(within(result).getByRole("button", { name: "Save recipe link" }));

    await waitFor(() => {
      expect(api.recipes.update).toHaveBeenCalledWith("recipe-soup", {
        name: "Soup Base",
        menu_item: "Soup",
        prep_time_mins: 10,
        yield_portions: 4,
        selling_price: 1.5,
        ingredients: recipe.ingredients,
      });
    });
  });

  it("requires confirmation before moving a recipe from another menu item", async () => {
    vi.mocked(api.menu.items).mockResolvedValue([
      { id: "menu-soup", name: "Soup", price: 1.5, available: true },
    ] as any);
    vi.mocked(api.recipes.list).mockResolvedValue([{
      id: "recipe-soup",
      name: "Soup Base",
      menuItem: "Old Soup",
      prepTimeMins: 10,
      yieldPortions: 4,
      sellingPrice: 1.5,
      ingredients: [{ name: "Tomato", quantity: 1, unit: "kg" }],
    }] as any);
    vi.mocked(api.operations.inventory).mockResolvedValue([] as any);

    renderWithQuery(
      <PosAccountingReadiness
        branches={["Hoora"]}
        mappings={{}}
        accounts={[]}
        methods={[]}
        onConfigure={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Expand POS accounting readiness" }));
    fireEvent.click(screen.getByRole("button", { name: "Check recipes & stock" }));
    const missingRecipeMessage = await screen.findByText("No recipe is linked to this menu item.");
    const result = missingRecipeMessage.closest("article");
    if (!result) throw new Error("Recipe check result card was not found.");

    fireEvent.click(within(result).getByRole("button", { name: "Link recipe" }));
    fireEvent.click(within(result).getByTestId("select-recipe-link-menu-soup"));
    fireEvent.click(await screen.findByRole("option", { name: "Soup Base · currently linked to Old Soup" }));

    const saveButton = within(result).getByRole("button", { name: "Save recipe link" }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    expect(result.textContent).toContain("This will unlink the recipe from Old Soup");

    fireEvent.click(within(result).getByTestId("checkbox-confirm-recipe-move-menu-soup"));
    expect(saveButton.disabled).toBe(false);
  });
});
