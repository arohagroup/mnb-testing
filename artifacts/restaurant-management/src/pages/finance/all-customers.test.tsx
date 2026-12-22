import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AllCustomers from "./all-customers";

const mocks = vi.hoisted(() => ({
  useGetAccountsReceivable: vi.fn(),
  useGetOpeningBalanceWorkspace: vi.fn(),
  useListInvoiceReceipts: vi.fn(),
  listCustomers: vi.fn(),
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  useGetAccountsReceivable: mocks.useGetAccountsReceivable,
  useGetOpeningBalanceWorkspace: mocks.useGetOpeningBalanceWorkspace,
  useListInvoiceReceipts: mocks.useListInvoiceReceipts,
  getGetAccountsReceivableQueryKey: () => ["accounts-receivable"],
  getGetOpeningBalanceWorkspaceQueryKey: () => ["opening-balance-workspace"],
  getListInvoiceReceiptsQueryKey: () => ["invoice-receipts"],
}));

vi.mock("@/lib/api", () => ({
  api: {
    customers: {
      list: mocks.listCustomers,
      create: mocks.createCustomer,
      update: mocks.updateCustomer,
    },
  },
}));

const customers = [
  {
    id: "customer-events",
    type: "Corporate",
    name: "Blue Events Catering",
    phone: "+973 30000000",
    email: "events@example.test",
    contactPerson: "Amina",
    crNumber: "CR-123",
    vatNumber: "VAT-123",
    billingAddress: "Manama",
    totalOrders: 12,
    totalSpend: 900,
    status: "Active",
  },
  {
    id: "customer-account-name",
    type: "Corporate",
    name: "Accounts Receivable",
    phone: "+973 31111111",
    email: "",
    totalOrders: 0,
    totalSpend: 0,
    status: "Active",
  },
];

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}><AllCustomers /></QueryClientProvider>);
}

describe("All Customer finance submodule", () => {
  beforeEach(() => {
    mocks.listCustomers.mockResolvedValue(customers);
    mocks.useGetAccountsReceivable.mockReturnValue({
      data: {
        sources: {
          legacy: { all: [] },
          back_office: {
            all: [
              { id: "invoice-1", no: "BOI-001", customer_name: "Blue Events Catering", date: "2026-01-01", status: "Issued", total: 150 },
              { id: "invoice-draft", no: "BOI-DRAFT", customer_name: "Blue Events Catering", date: "2026-01-02", status: "Draft", total: 999 },
            ],
          },
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.useGetOpeningBalanceWorkspace.mockReturnValue({
      data: {
        batches: [{
          id: "batch-1",
          no: "OB-CUST-001",
          kind: "customer",
          branch: "Hoora",
          status: "Posted",
          lines: [{
            id: "opening-line-1",
            entityId: "customer-events",
            date: "2025-12-31",
            journalNo: "RV2025-12-001",
            transactionNo: "OPEN-001",
            reference: "REF-OPEN-001",
            description: "Opening receivable",
            debit: 100,
            credit: 0,
            journalId: "journal-open-1",
          }],
          settlements: [{
            id: "settlement-1",
            lineId: "opening-line-1",
            date: "2026-02-01",
            amount: 25,
            reference: "SETTLE-001",
            status: "Posted",
            journalId: "journal-settle-1",
            journalNo: "RV2026-02-001",
          }],
        }],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.useListInvoiceReceipts.mockReturnValue({
      data: [
        {
          id: "receipt-1",
          invoiceId: "invoice-1",
          invoiceSource: "back_office",
          invoiceNo: "BOI-001",
          customerName: "Blue Events Catering",
          branch: "Hoora",
          date: "2026-02-02",
          amount: 30,
          status: "Posted",
          paymentMethodName: "Cash",
        },
        {
          id: "receipt-review",
          invoiceId: "invoice-1",
          invoiceSource: "back_office",
          invoiceNo: "BOI-001",
          customerName: "Blue Events Catering",
          branch: "Hoora",
          date: "2026-02-03",
          amount: 500,
          status: "NeedsReview",
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.createCustomer.mockImplementation(async (payload) => ({
      id: "customer-new",
      ...payload,
      totalOrders: 0,
      totalSpend: 0,
    }));
    mocks.updateCustomer.mockImplementation(async (id, payload) => ({
      ...customers.find(customer => customer.id === id),
      ...payload,
      id,
    }));
  });

  it("shows customer receivables and detailed posted activity without guessing opening-balance ownership", async () => {
    renderPage();

    const eventsRow = (await screen.findByText("Blue Events Catering")).closest('[role="row"]');
    expect(eventsRow?.textContent).toContain("BHD 195.000");
    const arRow = screen.getByText("Accounts Receivable").closest('[role="row"]');
    expect(arRow?.textContent).toContain("BHD 0.000");

    fireEvent.click(screen.getByRole("button", { name: "View Blue Events Catering account activity" }));
    const activity = await screen.findByRole("grid", { name: "Blue Events Catering account activity" });
    const printStatement = screen.getByTestId("customer-print-only");
    expect(within(printStatement).getByText("MOHAMMED NOOR BUKHARI RESTAURANT W.L.L.")).toBeTruthy();
    expect(within(printStatement).getByText("Customer Account Activity Statement")).toBeTruthy();
    const printInfo = [...printStatement.querySelectorAll(".customer-print-info p")];
    expect(printInfo.find(paragraph => paragraph.textContent?.includes("Report period"))?.textContent).toContain("Beginning to Current");
    expect(printInfo.find(paragraph => paragraph.textContent?.includes("Billing address"))?.textContent).toContain("Manama");
    expect(within(printStatement).queryByRole("combobox")).toBeNull();
    expect(within(printStatement).queryByRole("button")).toBeNull();
    expect(within(activity).getByText("Opening balance")).toBeTruthy();
    expect(within(activity).getByText("Opening settlement")).toBeTruthy();
    expect(within(activity).getByText("Receipt")).toBeTruthy();
    expect(within(activity).getByText("Invoice")).toBeTruthy();
    expect(within(activity).getByText(/RV2025-12-001/)).toBeTruthy();
    expect(within(activity).getByText(/RV2026-02-001/)).toBeTruthy();
    expect(within(activity).getByText(/SETTLE-001/)).toBeTruthy();
    expect(within(activity).getAllByText(/BOI-001/).length).toBeGreaterThan(0);
    expect(within(activity).queryByText("BOI-DRAFT")).toBeNull();
    expect(within(activity).queryByText("NeedsReview")).toBeNull();

    fireEvent.change(screen.getByLabelText("Invoice / reference"), { target: { value: "SETTLE-001" } });
    expect(within(activity).getByText("Opening settlement")).toBeTruthy();
    expect(within(activity).queryByText("Opening balance")).toBeNull();
    expect(within(activity).getByText("BHD 195.000")).toBeTruthy();
  });

  it("adds corporate customers through the existing customer master", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("button-add-customer"));
    const dialog = screen.getByRole("dialog", { name: "Add customer" });
    fireEvent.change(within(dialog).getByLabelText("Customer / company name *"), { target: { value: "Harbor Catering" } });
    fireEvent.change(within(dialog).getByLabelText("Customer type"), { target: { value: "Corporate" } });
    fireEvent.change(within(dialog).getByLabelText("Phone *"), { target: { value: "+973 32222222" } });
    fireEvent.change(within(dialog).getByLabelText("Contact person"), { target: { value: "Sara" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add customer" }));

    await waitFor(() => expect(mocks.createCustomer).toHaveBeenCalledWith(expect.objectContaining({
      name: "Harbor Catering",
      type: "Corporate",
      phone: "+973 32222222",
      contactPerson: "Sara",
    })));
  });

  it("edits existing customer contact and billing details", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "View Blue Events Catering account activity" }));
    fireEvent.click(screen.getByTestId("button-edit-customer"));

    const dialog = screen.getByRole("dialog", { name: "Edit customer" });
    expect((within(dialog).getByLabelText("Contact person") as HTMLInputElement).value).toBe("Amina");
    expect((within(dialog).getByLabelText("Billing address") as HTMLInputElement).value).toBe("Manama");

    fireEvent.change(within(dialog).getByLabelText("Contact person"), { target: { value: "Mariam" } });
    fireEvent.change(within(dialog).getByLabelText("Billing address"), { target: { value: "Seef, Manama" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mocks.updateCustomer).toHaveBeenCalledWith("customer-events", expect.objectContaining({
      contactPerson: "Mariam",
      billingAddress: "Seef, Manama",
      name: "Blue Events Catering",
    })));
  });
});
