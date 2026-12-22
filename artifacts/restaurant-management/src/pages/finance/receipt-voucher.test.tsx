import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReceiptVoucher from "./receipt-voucher";

const mocks = vi.hoisted(() => ({
  receiptsList: vi.fn(),
  receiptsCreate: vi.fn(),
  accountsReceivable: vi.fn(),
  paymentMethodsList: vi.fn(),
  accountsList: vi.fn(),
  accountMappings: vi.fn(),
  retryPostingEvent: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    invoiceReceipts: { list: mocks.receiptsList, create: mocks.receiptsCreate },
    finance: {
      accountsReceivable: mocks.accountsReceivable,
      accountMappings: mocks.accountMappings,
      retryPostingEvent: mocks.retryPostingEvent,
    },
    paymentMethods: { list: mocks.paymentMethodsList },
    accounts: { list: mocks.accountsList },
  },
}));

vi.mock("@/lib/finance-query-sync", () => ({
  broadcastFinancePostingUpdate: vi.fn(),
  refreshFinancePostingQueries: vi.fn(async () => undefined),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/context/location-context", () => ({
  LOCATION_NAMES: ["Hoora", "Budaiya"],
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ReceiptVoucher />
    </QueryClientProvider>,
  );
}

describe("Receipt Voucher entry form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.receiptsList.mockResolvedValue([]);
    mocks.receiptsCreate.mockResolvedValue({ status: "Posted" });
    mocks.accountsReceivable.mockResolvedValue({
      sources: {
        backOffice: {
          unpaid: [{
            id: "invoice-1",
            no: "BO-001",
            customerName: "Sample Customer",
            branch: "Hoora",
            amountDue: 75,
          }],
        },
        legacy: { unpaid: [] },
      },
    });
    mocks.paymentMethodsList.mockResolvedValue([{ id: "cash", name: "Cash", enabled: true }]);
    mocks.accountsList.mockResolvedValue([
      { id: "cash-account", code: "1000", new_code: "110101", name: "Cash on Hand" },
      { id: "ar-account", code: "1100", new_code: "110201", name: "Accounts Receivable" },
    ]);
    mocks.accountMappings.mockResolvedValue({
      branchMappings: {
        Hoora: {
          paymentMethodAccounts: { cash: "cash-account" },
          accountsReceivable: "ar-account",
        },
      },
    });
  });

  it("shows the mapped deposit account and an invoice allocation row", async () => {
    renderPage();
    await waitFor(() => expect((screen.getByRole("button", { name: /New Receipt/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /New Receipt/ }));

    expect(screen.getByRole("option", { name: /BO-001 · Sample Customer · Due BHD 75\.000/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Invoice allocation"), {
      target: { value: "back_office:invoice-1" },
    });

    expect(await screen.findByDisplayValue("110101 — Cash on Hand")).toBeTruthy();
    expect((screen.getByLabelText("Division / Branch") as HTMLInputElement).value).toBe("Hoora");
    expect((screen.getByLabelText("Received From") as HTMLInputElement).value).toBe("Sample Customer");
    expect((screen.getByLabelText("Receipt amount") as HTMLInputElement).value).toBe("75.000");
    expect(screen.getByText("Accounting Entry Preview")).toBeTruthy();
    expect(screen.getByTestId("receipt-accounting-deposit-row").textContent).toContain("110101");
    expect(screen.getByTestId("receipt-accounting-receivable-row").textContent).toContain("110201");
    expect(screen.getByTestId("receipt-accounting-deposit-row").textContent).not.toContain("1000");
    expect(screen.getByTestId("receipt-accounting-receivable-row").textContent).not.toContain("1100");
    expect(screen.getByTestId("receipt-account-deposit-name").textContent).toBe("Cash on Hand");
    expect(screen.getByTestId("receipt-account-credit-name").textContent).toBe("Accounts Receivable");
    expect(screen.getByTestId("receipt-accounting-debit").textContent).toContain("BHD 75.000");
    expect(screen.getByTestId("receipt-accounting-credit").textContent).toContain("BHD 75.000");
    expect(screen.getByTestId("receipt-accounting-preview-status").textContent).toContain("Balanced entry ready for Hoora");
    expect(screen.getAllByText("BHD 0.000").length).toBeGreaterThan(0);
  });

  it("warns when a branch account mapping is missing", async () => {
    mocks.accountMappings.mockResolvedValue({
      branchMappings: { Hoora: { paymentMethodAccounts: { cash: "cash-account" } } },
    });
    renderPage();
    await waitFor(() => expect((screen.getByRole("button", { name: /New Receipt/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /New Receipt/ }));
    fireEvent.change(screen.getByLabelText("Invoice allocation"), {
      target: { value: "back_office:invoice-1" },
    });

    expect(screen.getByTestId("receipt-account-credit-name").textContent).toBe("Mapping required");
    expect(screen.getByTestId("receipt-accounting-preview-status").textContent).toContain("may be saved for finance review");
  });

  it("displays Journal Voucher No. and links directly to the filtered journal entry", async () => {
    mocks.receiptsList.mockResolvedValue([
      {
        id: "f479245a-0000-0000-0000-000000000001",
        postingEventId: "evt-1",
        journalId: "je-1",
        journalNo: "RV2026-12-003",
        invoiceId: "invoice-1",
        invoiceSource: "back_office",
        invoiceNo: "BO-001",
        customerName: "Sample Customer",
        branch: "Hoora",
        date: "2026-12-18",
        amount: 75,
        paymentMethodId: "cash",
        paymentMethodName: "Cash",
        reference: "CASH-12",
        status: "Posted",
        reason: null,
      },
      {
        id: "e96e138e-0000-0000-0000-000000000002",
        postingEventId: "evt-2",
        journalId: null,
        journalNo: null,
        invoiceId: "invoice-2",
        invoiceSource: "back_office",
        invoiceNo: "BO-002",
        customerName: "Unposted Customer",
        branch: "Hoora",
        date: "2026-12-19",
        amount: 25,
        paymentMethodId: "cash",
        paymentMethodName: "Cash",
        reference: null,
        status: "NeedsReview",
        reason: "Missing mapping",
      },
    ]);
    renderPage();

    const journalNoLink = await screen.findByRole("link", { name: "RV2026-12-003" });
    expect(journalNoLink.getAttribute("href")).toBe("/finance/journal-entries?journal=je-1&from=receipt-voucher");
    expect(screen.getByText("RV-F479245")).toBeTruthy();
    expect(screen.getByText("RV-E96E138")).toBeTruthy();

    const financeEntryLink = screen.getByRole("link", { name: /Journal linked/i });
    expect(financeEntryLink.getAttribute("href")).toBe("/finance/journal-entries?journal=je-1&from=receipt-voucher");

    expect(screen.getByText("Not posted")).toBeTruthy();
  });
});
