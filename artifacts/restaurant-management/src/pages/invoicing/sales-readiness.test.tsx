import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BackOfficeInvoice from "./back-office-invoice";
import Quotations from "../quotations";
import SalesReturns from "./sales-returns";
import * as XLSX from "xlsx";

const mocks = vi.hoisted(() => ({
  location: "all", toast: vi.fn(), list: vi.fn(), create: vi.fn(), status: vi.fn(),
  quotes: vi.fn(), quoteCreate: vi.fn(), quoteStatus: vi.fn(), returns: vi.fn(), writeFile: vi.fn(), inventoryAll: vi.fn(),
}));
vi.mock("@/context/location-context", () => ({
  LOCATION_NAMES: ["Budaiya", "Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat"],
  useLocationContext: () => ({ selectedLocation: mocks.location }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/components/excel-bulk-import", () => ({ ExcelBulkImport: () => null }));
vi.mock("@/components/sales-return-refund-dialog", () => ({ default: () => null }));
vi.mock("xlsx", async importOriginal => ({ ...await importOriginal<typeof import("xlsx")>(), writeFile: mocks.writeFile }));
vi.mock("@/lib/api", () => ({
  api: {
    invoices: { listByType: mocks.list, create: mocks.create, updateStatus: mocks.status },
    customers: { list: async () => [{ id: "customer", name: "Customer" }] },
    config: { branches: async () => ["Head Office", "Hoora", "Isa Town"] },
    operations: { inventoryAll: mocks.inventoryAll },
    settings: { tax: async () => ({ vat: { vatRegistered: true, vatRate: 10, vatInclusive: false } }) },
    quotations: { list: mocks.quotes, create: mocks.quoteCreate, updateStatus: mocks.quoteStatus },
    salesReturns: { list: mocks.returns, create: vi.fn(), updateStatus: vi.fn() },
  },
}));
const invoice = (branch: string, total: number) => ({
  id: branch, invoiceNo: `BOI-${branch}`, branch, customerName: "Customer", status: "Draft",
  issueDate: "2026-11-03", dueDate: "2026-11-30", total, subtotal: total / 1.1,
  vat: total / 11, amountDue: total, lines: [],
});
const quote = { id: "q1", no: "QT-0001", customer: "Customer", subject: "Catering", status: "Draft", amount: 25, date: "03 Nov 2026" };
function mount(component: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{component}</QueryClientProvider>);
}
beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.location = "all";
  mocks.inventoryAll.mockResolvedValue([]);
  mocks.list.mockResolvedValue([invoice("Hoora", 11), invoice("Isa Town", 22)]);
  mocks.create.mockResolvedValue({ id: "new", invoiceNumber: "BOI-NEW" });
  mocks.quotes.mockResolvedValue([quote]);
  mocks.quoteCreate.mockResolvedValue({ ...quote, id: "new" });
  mocks.quoteStatus.mockResolvedValue({ ...quote, status: "Pending" });
  mocks.returns.mockResolvedValue([
    { id: "r1", no: "SR-HOORA", branch: "Hoora", customer: "Customer", status: "Pending", lines: [] },
    { id: "r2", no: "SR-ISA", branch: "Isa Town", customer: "Customer", status: "Pending", lines: [] },
  ]);
});
describe("customer sales readiness", () => {
  it("creates Back Office invoices for the selected branch, never hard-coded Head Office", async () => {
    mocks.location = "Isa Town";
    mount(<BackOfficeInvoice />);
    await waitFor(() => expect(screen.getByRole("button", { name: "New Invoice" })).toHaveProperty("disabled", false));
    expect(screen.queryByText("BOI-Hoora")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New Invoice" }));
    expect(screen.getByLabelText("Branch *")).toHaveProperty("value", "Isa Town");
    expect(screen.getByLabelText("Branch *")).toHaveProperty("disabled", true);
    expect(within(screen.getByLabelText("Branch *")).queryByText("Head Office")).toBeNull();
    fireEvent.change(screen.getByLabelText("Customer *"), { target: { value: "customer" } });
    fireEvent.change(screen.getByPlaceholderText("Service/item name"), { target: { value: "Catering" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Invoice" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      branch: "Isa Town", documentType: "BackOffice", status: "Draft",
    })));
  });
  it("requires explicit branch selection under All Locations and exports only visible records", async () => {
    mocks.location = "Isa Town";
    mount(<BackOfficeInvoice />);
    await screen.findAllByText("BOI-Isa Town");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const workbook = mocks.writeFile.mock.calls[0][0];
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets["Back Office Invoices"]);
    expect(rows).toEqual([expect.objectContaining({ Branch: "Isa Town", "Total (BHD)": 22 })]);
  });
  it("does not silently default an All Locations invoice to Head Office or the first branch", async () => {
    mount(<BackOfficeInvoice />);
    await waitFor(() => expect(screen.getByRole("button", { name: "New Invoice" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "New Invoice" }));
    expect(screen.getByLabelText("Branch *")).toHaveProperty("value", "");
    fireEvent.change(screen.getByLabelText("Customer *"), { target: { value: "customer" } });
    fireEvent.change(screen.getByPlaceholderText("Service/item name"), { target: { value: "Catering" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Invoice" }));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Validation Error" }));
  });
  it("links a branch stock item to the invoice without treating inventory cost as its selling price", async () => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "hasPointerCapture", { configurable: true, value: () => false });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: vi.fn() });
    mocks.location = "Isa Town";
    mocks.inventoryAll.mockResolvedValue([{
      id: "stock-oil", item: "Cooking Oil", unit: "l", location: "Isa Town",
      currentStock: "24", unitCost: "1.200",
    }]);
    mount(<BackOfficeInvoice />);
    await waitFor(() => expect(screen.getByRole("button", { name: "New Invoice" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "New Invoice" }));
    fireEvent.change(screen.getByLabelText("Customer *"), { target: { value: "customer" } });
    await waitFor(() => expect(mocks.inventoryAll).toHaveBeenCalledWith("Isa Town"));
    const user = userEvent.setup();
    const catalogPicker = screen.getByRole("combobox", { name: "Catalog item for line 1" });
    await waitFor(() => expect(catalogPicker).toHaveProperty("disabled", false));
    await user.click(catalogPicker);
    expect(screen.getByRole("listbox").getAttribute("data-side")).toBe("bottom");
    expect(screen.getByRole("option", { name: /stock 24/ })).toBeTruthy();
    await user.click(await screen.findByRole("option", { name: /Cooking Oil/ }));
    fireEvent.change(screen.getByLabelText("Unit Price (BHD)"), { target: { value: "4.250" } });
    expect(screen.getByLabelText("Description")).toHaveProperty("value", "Cooking Oil");
    expect(screen.getByLabelText("Unit")).toHaveProperty("value", "l");
    expect(screen.getByText(/does not deduct stock/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create Invoice" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      branch: "Isa Town",
      lines: [expect.objectContaining({
        inventoryItemId: "stock-oil",
        description: "Cooking Oil",
        unit: "l",
        unitPrice: 4.25,
      })],
    })));
    expect(mocks.inventoryAll).toHaveBeenCalledWith("Isa Town");
  });
  it("rejects negative/over-precision quotation amounts but allows an explicit zero", async () => {
    mount(<Quotations />);
    fireEvent.click(screen.getByRole("button", { name: "New Quotation" }));
    fireEvent.change(screen.getByLabelText("Customer Name"), { target: { value: "  Customer  " } });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "  Catering  " } });
    for (const amount of ["-1", "0.0001", "1000000000"]) {
      fireEvent.change(screen.getByLabelText("Amount (BHD)"), { target: { value: amount } });
      expect(screen.getByRole("button", { name: "Create Quotation" })).toHaveProperty("disabled", true);
    }
    fireEvent.change(screen.getByLabelText("Amount (BHD)"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Quotation" }));
    await waitFor(() => expect(mocks.quoteCreate).toHaveBeenCalledWith({ customer: "Customer", subject: "Catering", amount: 0 }));
  });
  it("shows quotation save/status errors and never displays an unsaved status", async () => {
    mocks.quoteStatus.mockRejectedValue(new Error("Status blocked"));
    mount(<Quotations />);
    fireEvent.click(await screen.findByText("QT-0001"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Pending" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Status not changed", description: "Status blocked" })));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Draft" })).toHaveProperty("disabled", true);
  });
  it("updates the open quotation detail only after a successful response", async () => {
    mount(<Quotations />);
    fireEvent.click(await screen.findByText("QT-0001"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Pending" }));
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Pending" })).toHaveProperty("disabled", true));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Draft" })).toHaveProperty("disabled", false);
  });
  it("scopes Sales Returns and new-return branch to the global outlet", async () => {
    mocks.location = "Isa Town";
    mount(<SalesReturns />);
    await screen.findByText("SR-ISA");
    expect(screen.queryByText("SR-HOORA")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New Return" }));
    expect(screen.getByLabelText("Branch")).toHaveProperty("value", "Isa Town");
    expect(screen.getByLabelText("Branch")).toHaveProperty("disabled", true);
  });
});
