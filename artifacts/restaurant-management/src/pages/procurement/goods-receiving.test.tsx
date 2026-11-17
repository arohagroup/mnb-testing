import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GoodsReceiving from "./goods-receiving";

const mocks = vi.hoisted(() => ({
  branches: vi.fn(),
  accountOptions: vi.fn(),
  goodsReceivingList: vi.fn(),
  goodsReceivingCreate: vi.fn(),
  goodsReceivingUpdateLines: vi.fn(),
  goodsReceivingUpdateAccount: vi.fn(),
  goodsReceivingUpdateStatus: vi.fn(),
  vendorsList: vi.fn(),
  purchaseOrdersList: vi.fn(),
  inventoryAll: vi.fn(),
  listInventoryUnits: vi.fn(),
  taxSettings: vi.fn(),
  catalog: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    config: { branches: mocks.branches },
    goodsReceiving: {
      list: mocks.goodsReceivingList,
      accountOptions: mocks.accountOptions,
      create: mocks.goodsReceivingCreate,
      updateLines: mocks.goodsReceivingUpdateLines,
      updateAccount: mocks.goodsReceivingUpdateAccount,
      updateStatus: mocks.goodsReceivingUpdateStatus,
    },
    vendors: { list: mocks.vendorsList },
    purchaseOrders: { list: mocks.purchaseOrdersList },
    operations: { inventoryAll: mocks.inventoryAll },
    settings: { tax: mocks.taxSettings },
  },
}));

vi.mock("@workspace/api-client-react", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    listInventoryUnits: mocks.listInventoryUnits,
    getGetInventoryCatalogQueryKey: () => ["/api/inventory/catalog"],
    useGetInventoryCatalog: (options?: any) => useQuery({ queryKey: ["/api/inventory/catalog"], queryFn: mocks.catalog, ...(options?.query ?? {}) }),
  };
});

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
    vi.clearAllMocks();
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
    Element.prototype.scrollIntoView = vi.fn();
    HTMLElement.prototype.hasPointerCapture = () => false;
    HTMLElement.prototype.setPointerCapture = () => {};
    HTMLElement.prototype.releasePointerCapture = () => {};
    mocks.branches.mockResolvedValue(["Adliya Block 338", "Isa Town", "Central Kitchen", "All Branches"]);
    mocks.accountOptions.mockResolvedValue([
      { id: "acct-cash", code: "12000", name: "Cash in Hand", type: "Assets", status: "Active", isGroupAccount: false },
      { id: "acct-inactive", code: "13000", name: "Old Bank Account", type: "Assets", status: "Inactive", isGroupAccount: true },
    ]);
    mocks.goodsReceivingList.mockResolvedValue([]);
    mocks.goodsReceivingCreate.mockResolvedValue({ no: "GRN-TEST" });
    mocks.goodsReceivingUpdateLines.mockImplementation(async (id: string, lines: any[]) => ({
      id, status: "Draft", lines,
    }));
    mocks.vendorsList.mockResolvedValue([
      { id: "active", name: "Approved Supplier", status: "Active" },
      { id: "pending", name: "Pending Supplier", status: "Pending" },
      { id: "inactive", name: "Inactive Supplier", status: "Inactive" },
    ]);
    mocks.purchaseOrdersList.mockResolvedValue([]);
    mocks.inventoryAll.mockResolvedValue([]);
    mocks.catalog.mockResolvedValue({ items: [], needsReview: [] });
    mocks.listInventoryUnits.mockResolvedValue(["kg"]);
    mocks.taxSettings.mockResolvedValue({ vat: { vatRegistered: true, vatRate: 10 }, categories: {} });
  });

  it("shows the restaurant outlets, excludes All Branches, and requires a deliberate selection", async () => {
    const user = userEvent.setup();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));

    await screen.findByRole("option", { name: "Hoora" });
    const branchSelect = await screen.findByRole("combobox", { name: "Branch *" }) as HTMLSelectElement;
    expect(branchSelect.value).toBe("");
    expect(branchSelect.options[0].textContent).toBe("Select branch…");
    expect(Array.from(branchSelect.options).map(option => option.value)).toEqual([
      "", "Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya",
    ]);
    expect(screen.queryByRole("option", { name: "All Branches" })).toBeNull();

    const createButton = screen.getByRole("button", { name: "Create GRN" });
    expect((createButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(branchSelect, { target: { value: "Hoora" } });
    expect(branchSelect.value).toBe("Hoora");
    const vendorSelect = await screen.findByRole("combobox", { name: "Vendor *" });
    await screen.findByRole("option", { name: "Approved Supplier" });
    fireEvent.change(vendorSelect, { target: { value: "Approved Supplier" } });
    expect((createButton as HTMLButtonElement).disabled).toBe(true);

    const accountSelect = await screen.findByRole("combobox", { name: "Account *" });
    await user.click(accountSelect);
    expect(await screen.findByRole("option", { name: "Select receipt account" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /13000 — Old Bank Account/ })).toBeNull();
    await user.click(screen.getByRole("option", { name: /^12000 — Cash in Hand/ }));
    expect(accountSelect.textContent).toContain("12000 — Cash in Hand");
    expect((createButton as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Create & Post" })).toBeNull();
  });

  it.each([
    {
      from: "account-activity",
      origin: "Accounts & Finance",
      pageTestId: "account-activity-breadcrumb",
      dialogTestId: "account-activity-grn-breadcrumb",
    },
    {
      from: "all-vendors",
      origin: "Purchase",
      pageTestId: "navigation-context-breadcrumb",
      dialogTestId: "source-document-grn-breadcrumb",
    },
  ])("shows the $origin breadcrumb when opened from a linked account activity record", async ({
    from, origin, pageTestId, dialogTestId,
  }) => {
    const grn = {
      id: "grn-linked",
      no: "GRN-2026-005",
      date: "2026-11-06",
      poRef: "PO-2026-003",
      vendor: "Approved Supplier",
      branch: "Hoora",
      status: "Posted",
      lines: [{ item: "Rice", orderedQty: 2, receivedQty: 2, unit: "kg", unitCost: 3 }],
      remarks: "",
    };
    mocks.goodsReceivingList.mockResolvedValue([grn]);
    const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.replaceState(
      {},
      "",
      `/procurement/receiving?grnId=grn-linked&grnNo=GRN-2026-005&from=${from}`,
    );
    try {
      renderPage();

      const pageBreadcrumb = await screen.findByTestId(pageTestId);
      expect(pageBreadcrumb.textContent).toContain(origin);
      expect(pageBreadcrumb.textContent).toContain("Goods Receipt Note");
      const dialogBreadcrumb = await screen.findByTestId(dialogTestId);
      expect(dialogBreadcrumb.textContent).toContain(origin);
      expect(dialogBreadcrumb.textContent).toContain("Goods Receipt Note");
    } finally {
      window.history.replaceState({}, "", originalUrl || "/");
    }
  });

  it("offers draft creation without an immediate-post action", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));

    expect(screen.getByRole("button", { name: "Create GRN" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create & Post" })).toBeNull();
  });

  it("keeps the full catalog selectable inside the GRN dialog", async () => {
    const items = Array.from({ length: 72 }, (_, index) => ({
      id: `cat-${index + 1}`,
      item: `Catalog item ${index + 1}`,
      category: "Dry Goods",
      unit: "kg",
      stockCount: 0,
    }));
    mocks.catalog.mockResolvedValue({ items, needsReview: [] });
    const user = userEvent.setup();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));

    const itemSelect = await screen.findByRole("combobox", { name: "Item 1" }) as HTMLSelectElement;
    await waitFor(() => expect(itemSelect.options).toHaveLength(73));
    await user.selectOptions(itemSelect, "Catalog item 72");

    expect(itemSelect.value).toBe("Catalog item 72");
  });

  it("carries PO catalog identity, branch, vendor and units into a locked linked GRN", async () => {
    mocks.purchaseOrdersList.mockResolvedValue([{
      id: "po", poNumber: "PO-CAT", vendorName: "Approved Supplier", branch: "Juffair", vatRate: 10,
      lines: [
        { item: "Olive Oil", qty: 4, unit: "Car", unitPrice: 9, catalogId: "cat-oil" },
        { item: "Legacy Salt", qty: 2, unit: "kg", unitPrice: 1 },
      ],
    }]);
    mocks.catalog.mockResolvedValue({ items: [{ id: "cat-rice", item: "Rice", category: "Dry Goods", unit: "kg", stockCount: 0 }], needsReview: [] });
    const user = userEvent.setup();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));
    await user.click(await screen.findByRole("combobox", { name: "PO Reference" }));
    await user.click(await screen.findByRole("option", { name: "PO-CAT — Approved Supplier" }));
    const branch = screen.getByRole("combobox", { name: "Branch *" }) as HTMLSelectElement;
    expect(branch.value).toBe("Juffair");
    expect(branch.disabled).toBe(true);
    expect((screen.getByRole("combobox", { name: "Vendor" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Add Line/ }) as HTMLButtonElement).disabled).toBe(true);
    const poLineFields = screen.getAllByRole("spinbutton") as HTMLInputElement[];
    expect(poLineFields).toHaveLength(6);
    for (const rowStart of [0, 3]) {
      expect(poLineFields[rowStart].disabled).toBe(true); // Ordered
      expect(poLineFields[rowStart + 1].disabled).toBe(false); // Received
      expect(poLineFields[rowStart + 2].disabled).toBe(true); // Unit cost
    }
    fireEvent.change(poLineFields[1], { target: { value: "3" } });
    await user.click(await screen.findByRole("combobox", { name: "Receipt account" }));
    await user.click(await screen.findByRole("option", { name: /^12000 — Cash in Hand/ }));
    await user.click(screen.getByRole("button", { name: "Create GRN" }));
    await waitFor(() => expect(mocks.goodsReceivingCreate).toHaveBeenCalled());
    const payload = mocks.goodsReceivingCreate.mock.calls[0][0];
    expect(payload.branch).toBe("Juffair");
    expect(payload.lines).toHaveLength(2);
    expect(payload.lines[0]).toEqual(expect.objectContaining({ catalogItemId: "cat-oil", item: "Olive Oil", unit: "Car", orderedQty: 4, receivedQty: 3, unitCost: 9 }));
    expect(payload.lines[1].catalogItemId).toBeUndefined();
    expect(payload.lines.some((line: any) => line.item === "Rice")).toBe(false);
  });

  it("shows only approved active suppliers", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));
    await screen.findByRole("option", { name: "Approved Supplier" });
    const select = screen.getByRole("combobox", { name: "Vendor *" }) as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.textContent)).toEqual(["— Select vendor —", "Approved Supplier"]);
    expect(screen.queryByRole("option", { name: "Pending Supplier" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Inactive Supplier" })).toBeNull();
  });

  it("carries the selected PO estimate into the GRN and permits an override", async () => {
    mocks.purchaseOrdersList.mockResolvedValue([
      { id: "po", poNumber: "PO-VAT", vendorName: "Approved Supplier", vatRate: 7.5 },
      { id: "old", poNumber: "PO-OLD", vendorName: "Approved Supplier", vatRate: null },
    ]);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));
    await screen.findByRole("option", { name: "PO-VAT — Approved Supplier" });
    const vat = screen.getByRole("combobox", { name: "VAT Rate (estimate)" }) as HTMLSelectElement;
    await waitFor(() => expect(vat.value).toBe("10"));
    const po = screen.getByRole("combobox", { name: "PO Reference" });
    fireEvent.change(po, { target: { value: "PO-VAT" } });
    expect(vat.value).toBe("7.5");
    fireEvent.change(vat, { target: { value: "5" } });
    expect(vat.value).toBe("5");
    fireEvent.change(po, { target: { value: "PO-OLD" } });
    expect(vat.value).toBe("10");
    fireEvent.change(po, { target: { value: "" } });
    expect(vat.value).toBe("10");
  });

  it("shows the configured VAT rate as an estimate without changing the GRN posting value", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));

    const vatSelect = await screen.findByRole("combobox", { name: "VAT Rate (estimate)" }) as HTMLSelectElement;
    await waitFor(() => expect(vatSelect.value).toBe("10"));
    expect(screen.getByText("Estimated VAT (10%) — not posted")).toBeTruthy();
    expect(screen.getAllByText("Goods value before VAT").length).toBeGreaterThan(0);
    expect(screen.getByText("Estimate only; it will not change inventory value or the GRNI posting. The invoice records actual VAT.")).toBeTruthy();
  });

  it("does not allow a typed supplier when no approved suppliers exist", async () => {
    mocks.vendorsList.mockResolvedValue([{ id: "pending", name: "Pending Supplier", status: "Pending" }]);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));
    await screen.findByRole("option", { name: "No approved suppliers available" });
    expect((screen.getByRole("combobox", { name: "Vendor *" }) as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByPlaceholderText("Vendor name")).toBeNull();
    expect((screen.getByRole("button", { name: "Create GRN" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.goodsReceivingCreate).not.toHaveBeenCalled();
  });

  it("blocks supplier selection and creation if suppliers fail to load", async () => {
    mocks.vendorsList.mockRejectedValue(new Error("Unavailable"));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New GRN" }));
    await screen.findByRole("option", { name: "Unable to load suppliers" });
    expect((screen.getByRole("combobox", { name: "Vendor *" }) as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Create GRN" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("blocks posting a verified GRN with no positive goods value", async () => {
    mocks.goodsReceivingList.mockResolvedValue([{
      id: "grn-zero",
      no: "GRN-ZERO",
      date: "2026-10-30",
      poRef: "PO-ZERO",
      vendor: "Approved Supplier",
      branch: "Hoora",
      status: "Verified",
      lines: [{ item: "Spice", orderedQty: 2, receivedQty: 0, unit: "kg", unitCost: 1 }],
      remarks: "",
    }]);
    renderPage();

    fireEvent.click(await screen.findByText("GRN-ZERO"));
    const postButton = await screen.findByRole("button", { name: "Post to Inventory" }) as HTMLButtonElement;
    expect(postButton.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/positive received quantity and unit cost/i);
    expect(mocks.goodsReceivingCreate).not.toHaveBeenCalled();
  });

  it("lets staff correct an unposted verified GRN and returns it to Draft", async () => {
    const grn = {
      id: "grn-zero",
      no: "GRN-ZERO",
      date: "2026-10-30",
      poRef: "PO-ZERO",
      vendor: "Approved Supplier",
      branch: "Hoora",
      accountId: "acct-cash",
      grniFlow: true,
      status: "Verified",
      lines: [{ item: "Rice", orderedQty: 2, receivedQty: 0, unit: "kg", unitCost: 0 }],
      remarks: "",
    };
    mocks.goodsReceivingList.mockResolvedValue([grn]);
    const user = userEvent.setup();
    renderPage();

    fireEvent.click(await screen.findByText("GRN-ZERO"));
    expect(screen.getByRole("alert").textContent).toMatch(/edit receipt/i);
    await user.click(screen.getByRole("button", { name: "Edit receipt" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Received quantity for item 1" }), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Unit cost for item 1" }), { target: { value: "1.35" } });
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mocks.goodsReceivingUpdateLines).toHaveBeenCalledWith("grn-zero", [
      expect.objectContaining({ item: "Rice", receivedQty: 2, unitCost: 1.35 }),
    ]));
    expect(await screen.findByRole("button", { name: "Verify GRN" })).toBeTruthy();
    expect(mocks.goodsReceivingUpdateStatus).not.toHaveBeenCalled();
  });

  it("lets staff save a receipt account on a verified GRN without posting stock or finance", async () => {
    const grn = {
      id: "grn-missing-account",
      no: "GRN-MISSING",
      date: "2026-11-06",
      poRef: "PO-1",
      vendor: "Approved Supplier",
      branch: "Hoora",
      status: "Verified",
      grniFlow: true,
      accountId: null,
      lines: [{ item: "Cooking Oil", orderedQty: 250, receivedQty: 250, unit: "Can", unitCost: 10.15 }],
      remarks: "",
    };
    mocks.goodsReceivingList.mockResolvedValue([grn]);
    mocks.goodsReceivingUpdateAccount.mockImplementation(async (_id: string, accountId: string) => ({ ...grn, accountId }));
    const user = userEvent.setup();
    renderPage();

    fireEvent.click(await screen.findByText("GRN-MISSING"));
    const accountSelect = await screen.findByRole("combobox", { name: "Receipt account" });
    await user.click(accountSelect);
    await user.click(await screen.findByRole("option", { name: /12000 — Cash in Hand/ }));
    await user.click(screen.getByRole("button", { name: "Save account" }));

    await waitFor(() => expect(mocks.goodsReceivingUpdateAccount).toHaveBeenCalledWith("grn-missing-account", "acct-cash"));
    expect(await screen.findByRole("button", { name: "Post to Inventory" })).toBeTruthy();
    expect(mocks.goodsReceivingUpdateStatus).not.toHaveBeenCalled();
  });
});
