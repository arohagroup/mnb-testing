import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { PosAccountingReadiness } from "./pos-accounting-readiness";

vi.mock("@/lib/api", () => ({
  api: {
    menu: { items: vi.fn() },
    recipes: { list: vi.fn() },
    operations: { inventory: vi.fn() },
  },
}));

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("POS recipe and stock readiness dialog", () => {
  afterEach(() => vi.clearAllMocks());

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
});
