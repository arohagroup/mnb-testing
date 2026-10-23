import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EInvoices from "./e-invoices";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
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

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <EInvoices />
    </QueryClientProvider>,
  );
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
    mocks.branchesList.mockResolvedValue(["Central Kitchen", "All Branches"]);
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
    expect(screen.getByText("Paid at POS")).toBeTruthy();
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

  it("creates a draft E-Invoice with item lines and VAT-derived values", async () => {
    renderPage();
    const newInvoiceButton = await screen.findByRole("button", { name: "New E-Invoice" });
    await waitFor(() => expect((newInvoiceButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(newInvoiceButton);

    fireEvent.change(await screen.findByLabelText("Customer *"), { target: { value: "customer-1" } });
    fireEvent.change(screen.getByLabelText("Branch *"), { target: { value: "Head Office" } });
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
      branch: "Head Office",
      status: "Draft",
      lines: [{ description: "Catering", qty: 2, unit: "service", unitPrice: 10 }],
    });
    expect(payload.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(payload.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.queryByRole("dialog")).toBeNull();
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
