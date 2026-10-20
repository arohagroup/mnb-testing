import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GoodsReceiving from "./goods-receiving";

const mocks = vi.hoisted(() => ({
  branches: vi.fn(),
  goodsReceivingList: vi.fn(),
  goodsReceivingCreate: vi.fn(),
  vendorsList: vi.fn(),
  purchaseOrdersList: vi.fn(),
  inventoryAll: vi.fn(),
  listInventoryUnits: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    config: { branches: mocks.branches },
    goodsReceiving: {
      list: mocks.goodsReceivingList,
      create: mocks.goodsReceivingCreate,
      updateStatus: vi.fn(),
    },
    vendors: { list: mocks.vendorsList },
    purchaseOrders: { list: mocks.purchaseOrdersList },
    operations: { inventoryAll: mocks.inventoryAll },
  },
}));

vi.mock("@workspace/api-client-react", () => ({
  listInventoryUnits: mocks.listInventoryUnits,
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <GoodsReceiving />
    </QueryClientProvider>,
  );
}

describe("Goods Receiving branch selector", () => {
  beforeEach(() => {
    mocks.branches.mockResolvedValue(["Adliya Block 338", "Isa Town"]);
    mocks.goodsReceivingList.mockResolvedValue([]);
    mocks.goodsReceivingCreate.mockResolvedValue({ no: "GRN-TEST" });
    mocks.vendorsList.mockResolvedValue([]);
    mocks.purchaseOrdersList.mockResolvedValue([]);
    mocks.inventoryAll.mockResolvedValue([]);
    mocks.listInventoryUnits.mockResolvedValue(["kg"]);
  });

  it("shows available branches and requires a deliberate selection", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));

    await screen.findByRole("option", { name: "Adliya Block 338" });
    const branchSelect = await screen.findByRole("combobox", { name: "Branch *" }) as HTMLSelectElement;
    expect(branchSelect.value).toBe("");
    expect(branchSelect.options[0].textContent).toBe("Select branch…");
    expect(Array.from(branchSelect.options).map(option => option.value)).toContain("Adliya Block 338");

    const createButton = screen.getByRole("button", { name: "Create GRN" });
    expect((createButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(branchSelect, { target: { value: "Adliya Block 338" } });
    expect(branchSelect.value).toBe("Adliya Block 338");
    expect((createButton as HTMLButtonElement).disabled).toBe(false);
  });
});
