import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import InventoryLedger from "./reports/inventory-ledger";
import StockValuation from "./reports/stock-valuation";
import { DemoDatasetNotice } from "@/components/demo-dataset-notice";

const mocks = vi.hoisted(() => ({ selectedLocation: "all" as string }));

vi.mock("@/lib/api", () => ({ api: {
  operations: { inventoryAll: vi.fn(), inventory: vi.fn() },
  config: { demoDataset: vi.fn() },
} }));
vi.mock("@/context/location-context", () => ({
  useLocationContext: () => ({ selectedLocation: mocks.selectedLocation }),
}));
vi.mock("@/context/auth-context", () => ({
  useStaffAuth: () => ({ staff: { id: "test-staff" }, can: () => false }),
}));
const wrap = (ui: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
    {ui}
  </QueryClientProvider>,
);
const rows = [
  { id: "1", item: "DEMO Basmati Rice", category: "Raw Materials", location: "Seef Mall Branch",
    currentStock: "10", minStock: "2", unitCost: "1", unit: "kg", status: "OK" },
  { id: "2", item: "DEMO Chicken", category: "Raw Materials", location: "Juffair Square",
    currentStock: "5", minStock: "1", unitCost: "2", unit: "kg", status: "OK" },
];
const hooraRow = {
  id: "3", item: "DEMO Hoora Rice", category: "Raw Materials", location: "Hoora",
  currentStock: "8", minStock: "2", unitCost: "1", unit: "kg", status: "OK",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.selectedLocation = "all";
  vi.mocked(api.operations.inventoryAll).mockImplementation(async (location = "all") =>
    location === "all" ? rows : rows.filter(item => item.location === location),
  );
  vi.mocked(api.config.demoDataset).mockResolvedValue({
    isDemo: true, label: "DEMO DATA — NOT REAL BUSINESS PERFORMANCE", from: "2025-10-01", to: "2026-10-27",
  });
});
describe("Demo dataset visibility", () => {
  it("loads the complete inventory register without legacy location requests", async () => {
    wrap(<InventoryLedger />);
    expect(await screen.findByText("DEMO Basmati Rice")).toBeTruthy();
    expect(screen.getByText("DEMO Chicken")).toBeTruthy();
    fireEvent.click(screen.getByText("DEMO Basmati Rice"));
    expect(screen.getByText(/Seef Mall Branch/)).toBeTruthy();
    expect(api.operations.inventoryAll).toHaveBeenCalledTimes(1);
    expect(api.operations.inventory).not.toHaveBeenCalled();
  });
  it("filters the inventory register to the globally selected branch", async () => {
    mocks.selectedLocation = "Hoora";
    vi.mocked(api.operations.inventoryAll).mockImplementation(async location =>
      location === "Hoora" ? [hooraRow] : rows,
    );
    wrap(<InventoryLedger />);
    expect(await screen.findByText("DEMO Hoora Rice")).toBeTruthy();
    expect(screen.queryByText("DEMO Basmati Rice")).toBeNull();
    expect(screen.queryByText("DEMO Chicken")).toBeNull();
    expect(api.operations.inventoryAll).toHaveBeenCalledWith("Hoora");
  });
  it("values stock at the configured locations, including healthy stock", async () => {
    wrap(<StockValuation />);
    expect(await screen.findByText("DEMO Basmati Rice")).toBeTruthy();
    expect(screen.getAllByText("Juffair Square").length).toBeGreaterThan(0);
    expect(screen.getAllByText("BHD 20.000").length).toBeGreaterThan(0);
    expect(api.operations.inventory).not.toHaveBeenCalled();
  });
  it("does not silently turn a failed inventory request into zero balances", async () => {
    vi.mocked(api.operations.inventoryAll).mockRejectedValue(new Error("Offline"));
    wrap(<InventoryLedger />);
    expect((await screen.findByRole("alert")).textContent).toContain("No stock totals are available");
  });
  it("does not silently turn a failed valuation request into zero balances", async () => {
    vi.mocked(api.operations.inventoryAll).mockRejectedValue(new Error("Offline"));
    wrap(<StockValuation />);
    expect((await screen.findByRole("alert")).textContent).toContain("No valuation totals are available");
  });
  it("shows the database-backed demo label to staff without settings access", async () => {
    wrap(<DemoDatasetNotice />);
    expect((await screen.findByRole("note")).textContent).toContain("NOT REAL BUSINESS PERFORMANCE");
  });
  it("shows no demo label for an unmarked dataset", async () => {
    vi.mocked(api.config.demoDataset).mockResolvedValue({ isDemo: false, label: null, from: null, to: null });
    wrap(<DemoDatasetNotice />);
    expect(screen.queryByRole("note")).toBeNull();
  });
});
