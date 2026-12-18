import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PurchaseEntry from "./purchase-entry";

const mocks = vi.hoisted(() => ({
  accountOptions: vi.fn(),
  purchaseEntriesList: vi.fn(),
  purchaseEntriesCreate: vi.fn(),
  purchaseEntriesUpdateStatus: vi.fn(),
  vendorsList: vi.fn(),
  taxSettings: vi.fn(),
  grnOptions: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    purchaseEntries: {
      accountOptions: mocks.accountOptions,
      grnOptions: mocks.grnOptions,
      list: mocks.purchaseEntriesList,
      create: mocks.purchaseEntriesCreate,
      updateStatus: mocks.purchaseEntriesUpdateStatus,
    },
    vendors: { list: mocks.vendorsList },
    settings: { tax: mocks.taxSettings },
  },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/excel-bulk-import", () => ({
  ExcelBulkImport: () => null,
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PurchaseEntry />
    </QueryClientProvider>,
  );
}

describe("Vendor Invoice account selector", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
    HTMLElement.prototype.hasPointerCapture ??= () => false;
    HTMLElement.prototype.setPointerCapture ??= () => {};
    HTMLElement.prototype.releasePointerCapture ??= () => {};
    HTMLElement.prototype.scrollIntoView ??= () => {};
    mocks.accountOptions.mockResolvedValue([
      { id: "acct-cash", code: "12000", name: "Cash in Hand", type: "Assets", status: "Active", isGroupAccount: false },
      { id: "acct-inactive", code: "13000", name: "Old Bank Account", type: "Assets", status: "Inactive", isGroupAccount: true },
    ]);
    mocks.grnOptions.mockResolvedValue([]);
    mocks.purchaseEntriesList.mockResolvedValue([]);
    mocks.purchaseEntriesCreate.mockResolvedValue({ no: "PUR-TEST" });
    mocks.purchaseEntriesUpdateStatus.mockResolvedValue({});
    mocks.vendorsList.mockResolvedValue([]);
    mocks.taxSettings.mockResolvedValue({ categories: {}, vat: { vatRate: 10 } });
  });

  it("lists Chart of Accounts names and saves the chosen account with the invoice", async () => {
    renderPage();
    const user = userEvent.setup();
    const newPurchaseButton = screen.getByRole("button", { name: /New Purchase/ }) as HTMLButtonElement;
    await waitFor(() => expect(newPurchaseButton.disabled).toBe(false));
    await user.click(newPurchaseButton);

    await user.click(await screen.findByRole("combobox", { name: "Account" }));
    expect(await screen.findByRole("option", { name: "12000 — Cash in Hand" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "13000 — Old Bank Account (Inactive, Group)" })).toBeTruthy();
    await user.click(screen.getByRole("option", { name: "12000 — Cash in Hand" }));

    fireEvent.change(screen.getByPlaceholderText("e.g. Gulf Fresh Produce"), { target: { value: "Test Vendor" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. Tomatoes & Cucumbers"), { target: { value: "Tomatoes" } });
    fireEvent.change(screen.getByLabelText("Invoice Date *"), { target: { value: "2026-11-04" } });
    fireEvent.change(screen.getByLabelText("Category *"), { target: { value: "Produce" } });
    fireEvent.change(screen.getByPlaceholderText("0"), { target: { value: "2" } });
    fireEvent.change(screen.getByPlaceholderText("0.000"), { target: { value: "1.25" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));

    await waitFor(() => expect(mocks.purchaseEntriesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "acct-cash" }),
    ));
  });

  it("fills a full GRN match and keeps the vendor, value and original account fixed", async () => {
    mocks.taxSettings.mockResolvedValue({ categories: {}, vat: { vatRegistered: true, vatRate: 5 } });
    mocks.grnOptions.mockResolvedValue([{ id: 72, no: "GRN-TEST", vendor: "Test Vendor",
      branch: "Muharraq", accountId: "acct-cash", remainingValue: 55, originalValue: 55,
      date: "2026-11-04", vatRate: 10, item: "Spices", category: "Food Ingredients",
      quantity: 5, unit: "kg", unitPrice: 11 }]);
    renderPage();
    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: /New Purchase/ }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    await user.click(button);
    const grnSelect = await screen.findByRole("combobox", { name: "Match Posted GRN (optional)" });
    await user.click(grnSelect);
    await user.click(await screen.findByRole("option", { name: /GRN-TEST/ }));
    expect((screen.getByLabelText("Invoice Date *") as HTMLInputElement).value).toBe("2026-11-04");
    expect((screen.getByLabelText("Category *") as HTMLSelectElement).value).toBe("Food Ingredients");
    expect((screen.getByLabelText("Category *") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText("Quantity (kg) *") as HTMLInputElement).value).toBe("5");
    expect((screen.getByLabelText("Invoice Date *") as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText("VAT (%)") as HTMLSelectElement).value).toBe("10");
    expect((screen.getByPlaceholderText("e.g. Gulf Fresh Produce") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByPlaceholderText("0.000") as HTMLInputElement).value).toBe("11.000");
    expect((screen.getByRole("combobox", { name: "Account" }) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(mocks.purchaseEntriesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ goodsReceiptId: 72, vendor: "Test Vendor", date: "2026-11-04",
        item: "Spices", category: "Food Ingredients", quantity: 5, unitPrice: 11, accountId: "acct-cash" }),
    ));
    expect(mocks.purchaseEntriesCreate).toHaveBeenCalledWith(expect.objectContaining({ vat: 10 }));
  });

  it("opens the invoice detail view from a source link", async () => {
    mocks.purchaseEntriesList.mockResolvedValue([{
      id: "invoice-42", no: "PUR-2026-042", vendor: "Test Vendor", date: "2026-11-04",
      invoiceNo: "SUP-INV-42", item: "Rice", category: "Dry Goods", quantity: 2,
      unitPrice: 25, vat: 10, total: 55, status: "Received",
    }]);
    window.history.replaceState({}, "", "/procurement/purchase-entry?purchaseId=invoice-42&purchaseNo=PUR-2026-042");

    renderPage();

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("PUR-2026-042");
    expect(dialog.textContent).toContain("SUP-INV-42");
  });

  it("shows vendor and item in separate columns and opens full details from the more button", async () => {
    mocks.purchaseEntriesList.mockResolvedValue([{
      id: "invoice-43", no: "PUR-2026-043", vendor: "Test Vendor", date: "2026-11-04",
      invoiceNo: "SUP-INV-43", item: "Rice\nLong-grain basmati", category: "Dry Goods",
      quantity: 2, unitPrice: 25, vat: 10, total: 55, status: "Received",
    }]);

    renderPage();

    expect(await screen.findByRole("columnheader", { name: "Vendor" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Item" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Vendor / Item" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "More details for PUR-2026-043" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Rice\nLong-grain basmati");
  });
});
