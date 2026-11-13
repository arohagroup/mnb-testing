import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { AccountGoodsReceiptsDialog } from "./account-goods-receipts-dialog";

const { useActivityMock, activityQueryKeyMock } = vi.hoisted(() => ({
  useActivityMock: vi.fn(),
  activityQueryKeyMock: vi.fn((params: unknown) => ["account-activity", params]),
}));

vi.mock("@workspace/api-client-react", async importOriginal => {
  const actual = await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useListAccountActivity: useActivityMock,
    getListAccountActivityQueryKey: activityQueryKeyMock,
  };
});

vi.mock("@/lib/api", () => ({
  api: {
    accounts: {
      goodsReceipts: vi.fn(),
    },
  },
}));

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("Chart of Accounts account activity detail", () => {
  afterEach(() => vi.clearAllMocks());

  it("reconciles the balance, paginates posted movements, and preserves linked GRNs", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.goodsReceipts).mockResolvedValue([{
      id: "grn-1",
      no: "GRN-2026-005",
      date: "2026-10-30",
      poRef: "PO-2026-014",
      vendor: "Bahrain Office Supply",
      branch: "Hoora",
      accountId: "account-computers",
      status: "Posted",
      lines: [{ item: "Computer", receivedQty: 2, unit: "pcs", unitCost: 120 }],
      remarks: "",
    }] as any);

    useActivityMock.mockImplementation(({ accountId, page }: { accountId: string; page: number }) => ({
      data: {
        account: {
          id: accountId,
          code: "10030",
          name: "Computers & Accessories",
          type: "Assets",
          classification: "Fixed Assets",
          branch: "All Branches",
          isGroupAccount: false,
        },
        openingBalance: 0,
        totalDebit: 240,
        totalCredit: 0,
        closingBalance: 240,
        page,
        pageSize: 25,
        totalCount: 26,
        totalPages: 2,
        availableBranches: ["Hoora", "Muharraq"],
        availableSources: ["goods_receiving:posted", "expense:approved"],
        lines: [{
          id: `journal-${page}:1`,
          journalId: `journal-${page}`,
          sourceId: `grn-id-${page}`,
          postingEventId: `event-id-${page}`,
          date: page === 1 ? "2026-10-30" : "2026-11-01",
          voucher: page === 1 ? "JV-GRN-005" : "JV-GRN-006",
          voucherType: "JV",
          sourceType: "goods_receiving",
          sourceEventType: "posted",
          referenceNo: page === 1 ? "GRN-2026-005" : "GRN-2026-006",
          journalDescription: "Goods receipt",
          description: page === 1 ? "Computer received" : "Printer received",
          branch: "Hoora",
          accountId,
          accountCode: "10030",
          accountName: "Computers & Accessories",
          division: "",
          costCenter: "",
          debit: page === 1 ? 240 : 0,
          credit: 0,
          balance: page === 1 ? 240 : 240,
        }],
      },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    }));

    renderWithQuery(
      <AccountGoodsReceiptsDialog
        account={{ id: "account-computers", code: "10030", name: "Computers & Accessories" }}
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByTestId("account-reconciliation")).toBeTruthy();
    expect(screen.getByTestId("value-opening-balance").textContent).toContain("BHD 0.000");
    expect(screen.getByTestId("value-total-debit").textContent).toContain("BHD 240.000");
    expect(screen.getByTestId("value-total-credit").textContent).toContain("BHD 0.000");
    expect(screen.getByTestId("value-closing-balance").textContent).toContain("BHD 240.000");
    expect(screen.getByTestId("activity-balance-journal-1:1").textContent).toContain("BHD 240.000");
    expect(screen.getByText("Account ID:").parentElement?.textContent).toContain("account-computers");
    expect(screen.getByText("Transaction ID:").parentElement?.textContent).toContain("journal-1");
    expect(screen.getByText("Journal line ID:").parentElement?.textContent).toContain("journal-1:1");
    expect(screen.getByRole("link", { name: "account-computers" }).getAttribute("href")).toBe("/finance/general-ledger?accountId=account-computers");
    expect(screen.getByText("Posting event ID:").parentElement?.textContent).toContain("event-id-1");
    expect(screen.getByLabelText("Search")).toBeTruthy();
    expect(screen.queryByText("Division:")).toBeNull();
    expect(screen.queryByText("Cost centre:")).toBeNull();
    expect(screen.getByRole("link", { name: "JV-GRN-005" }).getAttribute("href")).toBe("/finance/journal-entries?journal=journal-1");
    expect(screen.getByRole("link", { name: "GRN-2026-005" }).getAttribute("href")).toContain("grnId=grn-id-1");
    expect(activityQueryKeyMock).toHaveBeenCalledWith({
      accountId: "account-computers",
      page: 1,
      dateFrom: undefined,
      dateTo: undefined,
      branch: undefined,
      sourceType: undefined,
      search: undefined,
    });

    fireEvent.change(screen.getByTestId("activity-filter-branch"), { target: { value: "Hoora" } });
    expect(await screen.findByTestId("activity-result-range")).toBeTruthy();
    expect(activityQueryKeyMock).toHaveBeenLastCalledWith({
      accountId: "account-computers",
      page: 1,
      dateFrom: undefined,
      dateTo: undefined,
      branch: "Hoora",
      sourceType: undefined,
      search: undefined,
    });

    await user.click(screen.getByRole("button", { name: "Next activity page" }));
    expect(await screen.findByText("JV-GRN-006")).toBeTruthy();
    expect(activityQueryKeyMock).toHaveBeenCalledWith({
      accountId: "account-computers",
      page: 2,
      dateFrom: undefined,
      dateTo: undefined,
      branch: "Hoora",
      sourceType: undefined,
      search: undefined,
    });

    await user.click(screen.getByRole("tab", { name: /Linked GRNs/ }));
    expect(await screen.findByText("Bahrain Office Supply")).toBeTruthy();
    expect(screen.getByText("PO-2026-014")).toBeTruthy();
    expect(api.accounts.goodsReceipts).toHaveBeenCalledWith("account-computers");
  });
});
