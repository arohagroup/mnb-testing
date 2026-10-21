import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import ChartOfAccounts from "./chart-of-accounts";

vi.mock("@/lib/api", () => ({
  api: {
    accounts: {
      list: vi.fn(),
      classifications: vi.fn(),
      goodsReceipts: vi.fn(),
    },
    config: {
      branches: vi.fn(),
    },
    finance: {
      accountMappings: vi.fn(),
      bankAccounts: vi.fn(),
      postingEvents: vi.fn(),
    },
    paymentMethods: {
      list: vi.fn(),
    },
    expenses: {
      list: vi.fn(),
    },
    purchaseEntries: {
      list: vi.fn(),
    },
  },
}));

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("Chart of Accounts GRN links", () => {
  afterEach(() => vi.clearAllMocks());

  it("opens the GRNs assigned to the selected account and shows an empty state for another account", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.list).mockResolvedValue([
      {
        id: "account-furniture",
        code: "10000",
        name: "Furniture & Fixture",
        type: "Assets",
        classification: "Fixed Assets",
        status: "Active",
        branch: "Head Office",
        balance: 0,
        is_group_account: false,
        created_date: "2026-10-03",
      },
      {
        id: "account-cash",
        code: "12000",
        name: "Cash in Hand",
        type: "Assets",
        classification: "Current Assets",
        status: "Active",
        branch: "Head Office",
        balance: 0,
        is_group_account: false,
        created_date: "2026-10-03",
      },
      {
        id: "account-grni",
        code: "13050",
        name: "Goods Received Not Invoiced (GRNI)",
        type: "Liabilities",
        classification: "Current Liabilities",
        status: "Active",
        branch: "All Branches",
        balance: 50,
        is_group_account: false,
        created_date: "2026-10-20",
      },
    ] as any);
    vi.mocked(api.accounts.classifications).mockResolvedValue({} as any);
    vi.mocked(api.config.branches).mockResolvedValue([] as any);
    vi.mocked(api.finance.accountMappings).mockResolvedValue({} as any);
    vi.mocked(api.finance.bankAccounts).mockResolvedValue([] as any);
    vi.mocked(api.finance.postingEvents).mockResolvedValue({ events: [] } as any);
    vi.mocked(api.paymentMethods.list).mockResolvedValue([] as any);
    vi.mocked(api.expenses.list).mockResolvedValue([] as any);
    vi.mocked(api.purchaseEntries.list).mockResolvedValue([] as any);
    vi.mocked(api.accounts.goodsReceipts).mockImplementation(async (id: string) => {
      if (id === "account-furniture") return [{
        id: "grn-furniture",
        no: "GRN-2026-007",
        date: "2026-10-20",
        poRef: "PO-2026-010",
        vendor: "North Supplies",
        branch: "Head Office",
        accountId: "account-furniture",
        status: "Draft",
        remarks: "Equipment received",
        lines: [{ item: "Desk", orderedQty: 1, receivedQty: 1, unit: "pcs", unitCost: 100 }],
      }] as any;
      if (id === "account-grni") return [{
        id: "grn-spices",
        no: "GRN-2026-004",
        date: "2026-10-21",
        poRef: "100",
        vendor: "ABC Spice Supplier",
        branch: "Central Kitchen",
        accountId: "account-inventory",
        status: "Posted",
        lines: [{ item: "Spices", receivedQty: 5, unit: "kg", unitCost: 10 }],
      }] as any;
      return [];
    });

    renderWithQuery(<ChartOfAccounts />);

    await user.click(await screen.findByRole("button", { name: "View goods receipt notes for Furniture & Fixture" }));
    expect(await screen.findByText("GRN-2026-007")).toBeTruthy();
    expect(screen.getByText("North Supplies")).toBeTruthy();
    expect(screen.getByText("Desk")).toBeTruthy();
    expect(screen.getAllByText("BHD 100.000")).toHaveLength(2);
    expect(screen.queryByText("GRN-2026-008")).toBeNull();
    expect(api.accounts.goodsReceipts).toHaveBeenCalledWith("account-furniture");

    await user.click(screen.getByRole("button", { name: "Close GRN notes" }));
    await user.click(screen.getByRole("button", { name: "View goods receipt notes for Cash in Hand" }));
    expect(await screen.findByText("No goods receipt notes are linked to or posted against this account yet.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close GRN notes" }));
    await user.click(screen.getByRole("button", { name: "View goods receipt notes for Goods Received Not Invoiced (GRNI)" }));
    expect(await screen.findByText("GRN-2026-004")).toBeTruthy();
    expect(screen.getByText("ABC Spice Supplier")).toBeTruthy();
    expect(api.accounts.goodsReceipts).toHaveBeenCalledWith("account-grni");
  });
});
