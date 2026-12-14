import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EInvoices from "./e-invoices";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  selectedLocation: "all" as string,
  xlsxWriteFile: vi.fn(),
  invoicesList: vi.fn(),
  invoicesListByType: vi.fn(),
  invoiceCreate: vi.fn(),
  invoiceUpdateStatus: vi.fn(),
  invoiceReceiptCreate: vi.fn(),
  customersList: vi.fn(),
  branchesList: vi.fn(),
  taxSettings: vi.fn(),
  paymentMethodsList: vi.fn(),
}));

vi.mock("xlsx", async importOriginal => {
  const actual = await importOriginal<typeof import("xlsx")>();
  return { ...actual, writeFile: mocks.xlsxWriteFile };
});

vi.mock("@/lib/api", () => ({
  api: {
    invoices: {
      list: mocks.invoicesList,
      listByType: mocks.invoicesListByType,
      create: mocks.invoiceCreate,
      updateStatus: mocks.invoiceUpdateStatus,
    },
    invoiceReceipts: { create: mocks.invoiceReceiptCreate },
    customers: { list: mocks.customersList },
    config: { branches: mocks.branchesList },
    settings: { tax: mocks.taxSettings },
    paymentMethods: { list: mocks.paymentMethodsList },
  },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/context/location-context", () => ({
  LOCATION_NAMES: ["Budaiya", "Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat"],
  useLocationContext: () => ({ selectedLocation: mocks.selectedLocation }),
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <EInvoices />
      </QueryClientProvider>,
    ),
  };
}

const sampleInvoice = (overrides: Record<string, unknown> = {}) => ({
  id: "einv-test",
  invoiceNo: "EINV-2026-TEST",
  issueDate: "2026-10-21",
  dueDate: "2026-11-20",
  customerId: "customer-1",
  customerName: "ABC Customer",
  branch: "Head Office",
  status: "Draft",
  subtotal: 20,
  vat: 2,
  total: 22,
  amountDue: 0,
  items: [{ description: "Lunch service", qty: 2, unit: "meal", unitPrice: 10, total: 20 }],
  ...overrides,
});

describe("E-Invoices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    HTMLElement.prototype.scrollIntoView = vi.fn();
    mocks.selectedLocation = "all";
    mocks.xlsxWriteFile.mockClear();
    mocks.invoicesList.mockResolvedValue([]);
    mocks.invoicesListByType.mockImplementation((documentType: string) => {
      expect(documentType).toBe("EInvoice");
      return mocks.invoicesList();
    });
    mocks.invoiceCreate.mockResolvedValue(sampleInvoice());
    mocks.invoiceUpdateStatus.mockResolvedValue({
      ...sampleInvoice({ status: "Sent", amountDue: 22 }),
      financePosting: { status: "Posted" },
    });
    mocks.invoiceReceiptCreate.mockResolvedValue({ status: "Posted" });
    mocks.customersList.mockResolvedValue([{ id: "customer-1", name: "ABC Customer", status: "Active" }]);
    mocks.branchesList.mockResolvedValue(["Hoora", "Isa Town", "All Branches"]);
    mocks.taxSettings.mockResolvedValue({ vat: { vatRegistered: true, vatRate: 10, vatInclusive: false } });
    mocks.paymentMethodsList.mockResolvedValue([{ id: "method-1", name: "Cash", enabled: true }]);
  });

  it("loads only the E-Invoice register, separate from Back-Office invoices", async () => {
    renderPage();
    await waitFor(() => expect(mocks.invoicesListByType).toHaveBeenCalledWith("EInvoice"));
  });

  it("shows completed POS bills as read-only paid receipts with their payment details", async () => {
    mocks.invoicesList.mockResolvedValue([
      sampleInvoice({
        invoiceNo: "POS-ORD-00042",
        no: "POS-ORD-00042",
        sourceType: "pos_order",
        status: "Paid",
        amountDue: 0,
        discount: 1,
        itemVat: 1,
        serviceCharge: 0,
        serviceChargeVat: 0,
        payments: [{ paymentMethodId: "cash", methodName: "Cash", amount: 11 }],
        financePosting: { status: "Posted" },
      }),
    ]);
    renderPage();

    fireEvent.click(await screen.findByText("POS-ORD-00042"));
    expect(await screen.findByText("Paid at POS")).toBeTruthy();
    expect(screen.getAllByText("POS").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Issue invoice" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record receipt" })).toBeNull();
  });

  it("shows Back-Office Invoices in the shared register with issue and receipt actions", async () => {
    mocks.invoicesList.mockResolvedValue([
      sampleInvoice({
        id: "boi-1",
        invoiceNo: "BOI-2026-001",
        sourceType: "back_office",
        status: "Draft",
        amountDue: 0,
      }),
      sampleInvoice({
        id: "boi-2",
        invoiceNo: "BOI-2026-002",
        sourceType: "back_office",
        status: "Sent",
        amountDue: 22,
      }),
    ]);
    renderPage();

    expect((await screen.findAllByText("Back Office")).length).toBe(2);
    fireEvent.click(screen.getByText("BOI-2026-001"));
    fireEvent.click(await screen.findByRole("button", { name: "Issue invoice" }));
    await waitFor(() => expect(mocks.invoiceUpdateStatus).toHaveBeenCalledWith("boi-1", "Sent"));
    fireEvent.click(screen.getByText("BOI-2026-002"));
    fireEvent.click(await screen.findByRole("button", { name: "Record receipt" }));
    fireEvent.click(await screen.findByRole("button", { name: "Record receipt" }));
    await waitFor(() => expect(mocks.invoiceReceiptCreate).toHaveBeenCalledWith(expect.objectContaining({
      sourceType: "back_office",
      invoiceId: "boi-2",
      amount: 22,
      paymentMethodId: "method-1",
    })));
  });

  it("filters by issue-date range and downloads only the matching invoices", async () => {
    mocks.invoicesList.mockResolvedValue([
      sampleInvoice({ id: "old", invoiceNo: "EINV-2026-OLD", issueDate: "2026-10-01" }),
      sampleInvoice({ id: "current", invoiceNo: "EINV-2026-CURRENT", issueDate: "2026-10-22" }),
    ]);
    renderPage();

    fireEvent.change(await screen.findByLabelText("Issue date from"), { target: { value: "2026-10-20" } });
    fireEvent.change(screen.getByLabelText("Issue date to"), { target: { value: "2026-10-31" } });

    expect(screen.queryByText("EINV-2026-OLD")).toBeNull();
    expect(screen.getByText("EINV-2026-CURRENT")).toBeTruthy();
    expect(screen.getByText(/1 matching invoice/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Download Excel" }));
    await waitFor(() => expect(mocks.xlsxWriteFile).toHaveBeenCalledTimes(1));
    const [workbook, filename] = mocks.xlsxWriteFile.mock.calls[0];
    expect(filename).toBe("e-invoices-2026-10-20-to-2026-10-31.xlsx");
    const rows = (await import("xlsx")).utils.sheet_to_json((workbook as any).Sheets["E-Invoices"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      "Invoice No": "EINV-2026-CURRENT",
      "Issue Date": "2026-10-22",
    });
  });

  it("shows a location filter for All Locations and scopes the register and totals", async () => {
    mocks.branchesList.mockResolvedValue(["Hoora", "Juffair", "All Branches"]);
    mocks.invoicesList.mockResolvedValue([
      sampleInvoice({ id: "hoora-invoice", invoiceNo: "EINV-HOORA", branch: "Hoora" }),
      sampleInvoice({ id: "juffair-invoice", invoiceNo: "EINV-JUFFAIR", branch: "Juffair" }),
    ]);
    renderPage();

    expect(await screen.findByText("EINV-HOORA")).toBeTruthy();
    expect(screen.getByText("EINV-JUFFAIR")).toBeTruthy();
    const locationSelect = screen.getByLabelText("Location");
    fireEvent.change(locationSelect, { target: { value: "Hoora" } });

    await waitFor(() => {
      expect(screen.getByText("EINV-HOORA")).toBeTruthy();
      expect(screen.queryByText("EINV-JUFFAIR")).toBeNull();
    });
    expect(screen.getByText("Total invoices").parentElement?.textContent).toContain("1");
    expect(screen.getByText(/1 matching invoice/)).toBeTruthy();
  });

  it("uses the global branch selection and hides the local location filter", async () => {
    mocks.selectedLocation = "Hoora";
    mocks.invoicesList.mockResolvedValue([
      sampleInvoice({ id: "hoora-invoice", invoiceNo: "EINV-HOORA", branch: "Hoora" }),
      sampleInvoice({ id: "juffair-invoice", invoiceNo: "EINV-JUFFAIR", branch: "Juffair" }),
    ]);
    renderPage();

    expect(await screen.findByText("EINV-HOORA")).toBeTruthy();
    expect(screen.queryByText("EINV-JUFFAIR")).toBeNull();
    expect(screen.queryByLabelText("Location")).toBeNull();
  });

  it("fits the create dialog to the viewport and links to customer setup when no active customers exist", async () => {
    const { queryClient } = renderPage();
    const newInvoiceButton = await screen.findByRole("button", { name: "New Customer Invoice" });
    await waitFor(() => expect((newInvoiceButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(newInvoiceButton);
    queryClient.setQueryData(["customers"], []);

    const dialog = await screen.findByRole("dialog");
    expect(dialog.className).toContain("w-[calc(100vw-1.5rem)]");
    expect(dialog.className).toContain("overflow-x-hidden");
    expect(dialog.className).toContain("max-h-[calc(100dvh-1.5rem)]");
    const customerLink = await screen.findByRole("link", { name: /add or activate one in Customer Management/i });
    expect(customerLink.getAttribute("href")).toBe("/crm/customers");
    expect(customerLink.getAttribute("target")).toBe("_blank");
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("searches customers by email and selects the matching customer", async () => {
    mocks.customersList.mockResolvedValue([
      { id: "customer-1", name: "ABC Customer", status: "Active", email: "accounts@abc.test" },
      { id: "customer-2", name: "Testing Spice Supplier", status: "Active", phone: "+973 3333 4567", email: "testing@example.test" },
    ]);
    renderPage();
    const newInvoiceButton = await screen.findByRole("button", { name: "New Customer Invoice" });
    await waitFor(() => expect((newInvoiceButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(newInvoiceButton);
    const customerPicker = await screen.findByLabelText("Customer *");
    expect(customerPicker.tagName).toBe("BUTTON");
    fireEvent.click(customerPicker);
    expect(customerPicker.getAttribute("aria-expanded")).toBe("true");

    const customerSearch = await screen.findByRole("combobox", { name: "Search customers" });
    fireEvent.change(customerSearch, { target: { value: "testing@example.test" } });
    expect(await screen.findByRole("option", { name: /Testing Spice Supplier/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /ABC Customer/ })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: /Testing Spice Supplier/ }));

    expect(customerPicker.textContent).toContain("Testing Spice Supplier");
    expect(customerPicker.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("link", { name: "add a customer" }).getAttribute("href")).toBe("/crm/customers");
  });

  it("imports CSV invoices as E-Invoice drafts without issuing them", async () => {
    renderPage();
    const uploadButton = await screen.findByRole("button", { name: "Import Excel/CSV" });
    await waitFor(() => expect((uploadButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(uploadButton);
    const csv = [
      "Import Group,Customer,Invoice Date,Due Date,Branch,Notes,Line Description,Quantity,Unit,Unit Price (BHD)",
      "BATCH-001,ABC Customer,2026-10-21,2026-11-20,Hoora,Uploaded draft,Lunch service,2,meal,10",
    ].join("\n");
    const file = new File([csv], "e-invoices.csv", { type: "text/csv" });
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => new TextEncoder().encode(csv).buffer,
    });
    fireEvent.change(screen.getByTestId("input-excel-file"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText("Selected: e-invoices.csv")).toBeTruthy());

    expect(await screen.findByText(/1 ready to import/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Import 1 record" }));
    await waitFor(() => expect(mocks.invoiceCreate).toHaveBeenCalledTimes(1));
    expect(mocks.invoiceCreate.mock.calls[0][0]).toMatchObject({
      documentType: "EInvoice",
      customerId: "customer-1",
      customerName: "ABC Customer",
      branch: "Hoora",
      status: "Draft",
      lines: [{ description: "Lunch service", qty: 2, unit: "meal", unitPrice: 10 }],
    });
    expect(mocks.invoiceUpdateStatus).not.toHaveBeenCalled();
  });

  it("creates a draft E-Invoice with item lines and VAT-derived values", async () => {
    renderPage();
    const newInvoiceButton = await screen.findByRole("button", { name: "New Customer Invoice" });
    await waitFor(() => expect((newInvoiceButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(newInvoiceButton);

    fireEvent.click(await screen.findByLabelText("Customer *"));
    fireEvent.click(await screen.findByRole("option", { name: /ABC Customer/ }));
    fireEvent.change(screen.getByLabelText("Branch *"), { target: { value: "Hoora" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Catering" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Unit"), { target: { value: "service" } });
    fireEvent.change(screen.getByLabelText("Unit price (BHD)"), { target: { value: "10" } });

    expect(screen.getByText("BHD 22.000")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(mocks.invoiceCreate).toHaveBeenCalledTimes(1));
    const payload = mocks.invoiceCreate.mock.calls[0][0];
    expect(payload).toMatchObject({
      documentType: "EInvoice",
      customerId: "customer-1",
      customerName: "ABC Customer",
      branch: "Hoora",
      status: "Draft",
      lines: [{ description: "Catering", qty: 2, unit: "service", unitPrice: 10 }],
    });
    expect(payload.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(payload.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("defaults a new E-Invoice to the currently selected branch", async () => {
    mocks.selectedLocation = "Riffa";
    mocks.branchesList.mockResolvedValue(["Riffa", "Central Kitchen"]);
    renderPage();

    const newInvoiceButton = await screen.findByRole("button", { name: "New Customer Invoice" });
    await waitFor(() => expect((newInvoiceButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(newInvoiceButton);

    expect((await screen.findByLabelText("Branch *") as HTMLSelectElement).value).toBe("Riffa");
  });

  it("issues a draft through the status workflow and refreshes accounting reports", async () => {
    mocks.invoicesList.mockResolvedValue([sampleInvoice()]);
    renderPage();
    fireEvent.click(await screen.findByText("EINV-2026-TEST"));
    fireEvent.click(await screen.findByRole("button", { name: "Issue invoice" }));

    await waitFor(() => expect(mocks.invoiceUpdateStatus).toHaveBeenCalledWith("einv-test", "Sent"));
    await waitFor(() => expect(mocks.invoicesList.mock.calls.length).toBeGreaterThan(1));
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Invoice issued" }));
  });

  it("records a receipt against the outstanding amount with the selected payment method", async () => {
    mocks.invoicesList.mockResolvedValue([
      sampleInvoice({ status: "Sent", amountDue: 22 }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByText("EINV-2026-TEST"));
    fireEvent.click(await screen.findByRole("button", { name: "Record receipt" }));

    fireEvent.change(await screen.findByLabelText("Amount (BHD) *"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Payment method *"), { target: { value: "method-1" } });
    fireEvent.change(screen.getByLabelText("Reference (optional)"), { target: { value: "CASH-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Record receipt" }));

    await waitFor(() => expect(mocks.invoiceReceiptCreate).toHaveBeenCalledWith(expect.objectContaining({
      sourceType: "back_office",
      invoiceId: "einv-test",
      amount: 12,
      paymentMethodId: "method-1",
      reference: "CASH-01",
    })));
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Receipt recorded" }));
  });
});
