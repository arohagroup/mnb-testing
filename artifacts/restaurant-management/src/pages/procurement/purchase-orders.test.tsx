import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PurchaseOrders from "./purchase-orders";
import { purchaseOrderImportDefinition } from "@/lib/excel-import-transactions";

const mocks = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), vendors: vi.fn(), branches: vi.fn(), tax: vi.fn(), inventory: vi.fn(), catalog: vi.fn(), listInventoryUnits: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: {
  purchaseOrders: { list: mocks.list, create: mocks.create, updateStatus: vi.fn() },
  vendors: { list: mocks.vendors }, config: { branches: mocks.branches }, settings: { tax: mocks.tax },
  operations: { inventoryAll: mocks.inventory },
} }));
vi.mock("@workspace/api-client-react", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    listInventoryUnits: mocks.listInventoryUnits,
    getGetInventoryCatalogQueryKey: () => ["/api/inventory/catalog"],
    useGetInventoryCatalog: (options?: any) => useQuery({ queryKey: ["/api/inventory/catalog"], queryFn: mocks.catalog, ...(options?.query ?? {}) }),
  };
});
vi.mock("@/components/excel-bulk-import", () => ({ ExcelBulkImport: () => null }));

function renderPage() {
  return render(<QueryClientProvider client={new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })}><PurchaseOrders /></QueryClientProvider>);
}
describe("Purchase order VAT estimates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    mocks.list.mockResolvedValue([]);
    mocks.create.mockResolvedValue({ poNumber: "PO-TEST" });
    mocks.vendors.mockResolvedValue([{ id: "vendor", name: "ABC Spice Supplier", status: "Active" }]);
    mocks.branches.mockResolvedValue(["Central Kitchen"]);
    mocks.tax.mockResolvedValue({ vat: { vatRegistered: true, vatRate: 10 } });
    mocks.catalog.mockResolvedValue({ items: [
      { id: "cat-spices", item: "Spices", category: "Spices", unit: "g", stockCount: 0 },
      { id: "cat-paprika", item: "Paprika", category: "Spices", unit: "kg", stockCount: 2 },
    ], needsReview: [] });
  });

  it("shows estimated VAT separately and saves the rate, not gross goods prices", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New PO" }));
    const vat = screen.getByRole("combobox", { name: "VAT Rate (estimate)" }) as HTMLSelectElement;
    await waitFor(() => expect(vat.value).toBe("10"));
    await screen.findByRole("option", { name: "ABC Spice Supplier" });
    fireEvent.change(screen.getByRole("combobox", { name: "Vendor *" }), { target: { value: "vendor" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Branch *" }), { target: { value: "Hoora" } });
    await screen.findByRole("option", { name: "Spices (g)" });
    fireEvent.change(screen.getByRole("combobox", { name: "Item 1" }), { target: { value: "cat-spices" } });
    expect(screen.getByDisplayValue("g")).toBeTruthy();
    const [qty, price] = screen.getAllByRole("spinbutton");
    fireEvent.change(qty, { target: { value: "5" } });
    fireEvent.change(price, { target: { value: "10" } });
    expect(screen.getByText(/Estimated VAT \(10%\) — not posted:/).textContent).toContain("5.000");
    expect(screen.getByText(/Estimated total including VAT:/).textContent).toContain("55.000");
    fireEvent.click(screen.getByRole("button", { name: "Create PO" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      branch: "Hoora", vendorName: "ABC Spice Supplier",
      vatRate: 10, lines: [{ catalogItemId: "cat-spices", item: "Spices", qty: 5, unit: "g", unitPrice: 10 }],
    })));
  });

  it("opens the purchase order detail view from a source link", async () => {
    mocks.list.mockResolvedValue([{
      id: "po-42", no: "PO-2026-042", poNumber: "PO-2026-042", vendorName: "ABC Spice Supplier",
      vendor: "ABC Spice Supplier", vendorId: "vendor", branch: "Hoora", issueDate: "2026-11-04",
      deliveryDate: "2026-11-08", status: "Sent", total: 50, items: [], notes: "",
    }]);
    window.history.replaceState({}, "", "/procurement/orders?poId=po-42&poNo=PO-2026-042");

    renderPage();

    expect(await screen.findByRole("dialog", { name: /PO-2026-042/ })).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("ABC Spice Supplier");
  });

  it("uses the selected inventory item and its unit in the PO line", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New PO" }));
    await screen.findByRole("combobox", { name: "Item 1" });
    await screen.findByRole("option", { name: "Spices (g)" });
    fireEvent.change(screen.getByRole("combobox", { name: "Item 1" }), { target: { value: "cat-spices" } });
    expect(screen.getByDisplayValue("g")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Vendor *" }), { target: { value: "vendor" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Branch *" }), { target: { value: "Hoora" } });
    fireEvent.click(screen.getByRole("button", { name: "Create PO" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      lines: [{ catalogItemId: "cat-spices", item: "Spices", qty: 1, unit: "g", unitPrice: 0 }],
    })));
  });

  it("offers the shared catalog even when no branch holds stock", async () => {
    mocks.inventory.mockResolvedValue([]);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New PO" }));
    expect(await screen.findByRole("option", { name: "Spices (g)" })).toBeTruthy();
    expect(mocks.inventory).not.toHaveBeenCalled();
  });

  it("displays the saved estimate when an order is reopened from the list", async () => {
    mocks.list.mockResolvedValue([{
      id: "po", poNumber: "PO-TEST", vendorName: "ABC Spice Supplier", issueDate: "2026-10-22",
      status: "Draft", total: "50", vatRate: 10, estimatedVat: 5, estimatedGrossTotal: 55,
      items: [{ id: "line", description: "Spices", qty: 5, unit: "kg", unitPrice: 10 }],
    }]);
    renderPage();
    fireEvent.click((await screen.findAllByText("PO-TEST"))[0]);
    expect(await screen.findByText("Estimated VAT (10%) — not posted")).toBeTruthy();
    expect(screen.getByText("Estimated total including VAT")).toBeTruthy();
    expect(screen.getByText(/This order does not post to finance/)).toBeTruthy();
  });

  it("requires an explicit receiving branch and excludes All Branches", async () => {
    mocks.branches.mockResolvedValue(["Hoora", "All Branches", "Hoora"]);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New PO" }));
    await screen.findByRole("option", { name: "Hoora" });
    const branch = screen.getByRole("combobox", { name: "Branch *" }) as HTMLSelectElement;
    expect(branch.value).toBe("");
    expect(Array.from(branch.options).map(option => option.value)).toEqual(["", "Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"]);
    expect((screen.getByRole("button", { name: "Create PO" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("does not save an incomplete extra line or a pending supplier", async () => {
    mocks.vendors.mockResolvedValue([
      { id: "vendor", name: "ABC Spice Supplier", status: "Active" },
      { id: "pending", name: "Unapproved Supplier", status: "Pending" },
    ]);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New PO" }));
    await screen.findByRole("option", { name: "Spices (g)" });
    expect(screen.queryByRole("option", { name: "Unapproved Supplier" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Vendor *" }), { target: { value: "vendor" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Branch *" }), { target: { value: "Hoora" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Item 1" }), { target: { value: "cat-spices" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add Line" }));
    fireEvent.click(screen.getByRole("button", { name: "Create PO" }));
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("uses zero VAT when registration is disabled", async () => {
    mocks.tax.mockResolvedValue({ vat: { vatRegistered: false, vatRate: 10 } });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New PO" }));
    await screen.findByText("VAT is not enabled in tax settings, so the estimate is 0%.");
    const vat = screen.getByRole("combobox", { name: "VAT Rate (estimate)" }) as HTMLSelectElement;
    expect(vat.value).toBe("0");
    expect(vat.disabled).toBe(true);
  });

  it("imports an optional VAT estimate and rejects mixed rates within a single order", () => {
    const definition = purchaseOrderImportDefinition([{ id: "vendor", name: "ABC Spice Supplier" }], ["Central Kitchen"]);
    const values = { group: "PO-1", vendor: "ABC Spice Supplier", date: "2026-10-22",
      branch: "Central Kitchen", item: "Spices", qty: 5, unit: "kg", unitPrice: 10, vatRate: 5 };
    const [valid] = definition.buildCandidates([{ rowNumber: 2, values }]);
    expect(valid.errors).toEqual([]);
    expect(valid.data).toMatchObject({ vatRate: 5, status: "Draft" });
    const [mixed] = definition.buildCandidates([
      { rowNumber: 2, values },
      { rowNumber: 3, values: { ...values, vatRate: 10 } },
    ]);
    expect(mixed.errors).toContain("VAT Rate (%) must be the same on every row in this group.");
    const [defaults] = definition.buildCandidates([{ rowNumber: 2, values: { ...values, vatRate: "" } }]);
    expect(defaults.errors).toEqual([]);
    expect(defaults.data).not.toHaveProperty("vatRate");
  });
});
