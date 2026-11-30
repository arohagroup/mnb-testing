import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
    const accountUuid = "f5c877d1-49db-48d0-bfc8-eb6531fbb0dc";
    const journalUuid = "2a5d894f-8f54-405b-a0b5-df65d8b40112";
    const sourceUuid = "8dbbf8de-e187-4b60-83c3-f6298f9b1dd4";
    const postingEventUuid = "1d47042f-d8f4-4c40-90fb-57d3f022ca9c";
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
        lines: page === 1 ? [
          {
            id: `${journalUuid}:${page}:1`,
            journalId: journalUuid,
            sourceId: sourceUuid,
            postingEventId: postingEventUuid,
            date: "2026-10-30",
            voucher: "JV-GRN-005",
            voucherType: "JV",
            sourceType: "goods_receiving",
            sourceEventType: "posted",
            referenceNo: "GRN-2026-005",
            journalDescription: "Goods receipt",
            description: "Computer received · unit 1",
            branch: "Hoora",
            accountId,
            accountCode: "10030",
            accountName: "Computers & Accessories",
            division: "",
            costCenter: "",
            debit: 120,
            credit: 0,
            balance: 120,
          },
          {
            id: `${journalUuid}:${page}:2`,
            journalId: journalUuid,
            sourceId: sourceUuid,
            postingEventId: postingEventUuid,
            date: "2026-10-30",
            voucher: "JV-GRN-005",
            voucherType: "JV",
            sourceType: "goods_receiving",
            sourceEventType: "posted",
            referenceNo: postingEventUuid,
            journalDescription: "Goods receipt",
            description: "Computer received · unit 2",
            branch: "Hoora",
            accountId,
            accountCode: accountUuid,
            accountName: "Computers & Accessories",
            division: "",
            costCenter: "",
            debit: 120,
            credit: 0,
            balance: 240,
          },
        ] : [{
          id: `${journalUuid}:${page}:1`,
          journalId: journalUuid,
          sourceId: sourceUuid,
          postingEventId: postingEventUuid,
          date: "2026-11-01",
          voucher: "JV-GRN-006",
          voucherType: "JV",
          sourceType: "goods_receiving",
          sourceEventType: "posted",
          referenceNo: "GRN-2026-006",
          journalDescription: "Goods receipt",
          description: "Printer received",
          branch: "Hoora",
          accountId,
          accountCode: "10030",
          accountName: "Computers & Accessories",
          division: "",
          costCenter: "",
          debit: 0,
          credit: 0,
          balance: 240,
        }],
      },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    }));

    renderWithQuery(
      <AccountGoodsReceiptsDialog
        account={{ id: accountUuid, code: "10030", name: "Computers & Accessories" }}
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByTestId("account-reconciliation")).toBeTruthy();
    expect(screen.getByTestId("value-opening-balance").textContent).toContain("BHD 0.000");
    expect(screen.getByTestId("value-total-debit").textContent).toContain("BHD 240.000");
    expect(screen.getByTestId("value-total-credit").textContent).toContain("BHD 0.000");
    expect(screen.getByTestId("value-closing-balance").textContent).toContain("BHD 240.000");
    expect(screen.getByRole("table", { name: "Balance reconciliation totals" })).toBeTruthy();
    const activityTable = screen.getByRole("table", { name: "Posted movements and account lines" });
    const transaction = screen.getByTestId("activity-transaction-JV-GRN-005");
    expect(within(activityTable).getAllByRole("row")).toHaveLength(3);
    expect(within(transaction).getAllByRole("row")).toHaveLength(2);
    expect(within(transaction).getByRole("link", { name: "JV-GRN-005" })).toBeTruthy();
    expect(within(transaction).getByText("Goods receipt")).toBeTruthy();
    expect(within(transaction).getByText("2 lines in this transaction")).toBeTruthy();
    expect(within(transaction).getByText("Computer received · unit 1")).toBeTruthy();
    expect(within(transaction).getByText("Computer received · unit 2")).toBeTruthy();
    expect(screen.getByTestId(`activity-balance-${journalUuid}:1:2`).textContent).toContain("BHD 240.000");
    expect(screen.queryByText("Account ID:")).toBeNull();
    expect(screen.queryByText("Transaction ID:")).toBeNull();
    expect(screen.queryByText("Journal line ID:")).toBeNull();
    expect(screen.queryByText("Source record ID:")).toBeNull();
    expect(screen.queryByText("Posting event ID:")).toBeNull();
    expect(screen.getByText("10030 · Computers & Accessories")).toBeTruthy();
    expect(screen.queryByText(accountUuid)).toBeNull();
    expect(screen.queryByText(journalUuid)).toBeNull();
    expect(screen.queryByText(sourceUuid)).toBeNull();
    expect(screen.queryByText(postingEventUuid)).toBeNull();
    expect(screen.getByRole("dialog").textContent).not.toMatch(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i);
    expect(screen.getByLabelText("Search")).toBeTruthy();
    expect(screen.queryByText("Division:")).toBeNull();
    expect(screen.queryByText("Cost centre:")).toBeNull();
    expect(screen.getByRole("link", { name: "JV-GRN-005" }).getAttribute("href")).toBe(`/finance/journal-entries?journal=${journalUuid}&from=account-activity`);
    expect(screen.getAllByRole("link", { name: "GRN-2026-005" })[0].getAttribute("href")).toContain(`grnId=${sourceUuid}&grnNo=GRN-2026-005&from=account-activity`);
    expect(activityQueryKeyMock).toHaveBeenCalledWith({
      accountId: accountUuid,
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
      accountId: accountUuid,
      page: 1,
      dateFrom: undefined,
      dateTo: undefined,
      branch: "Hoora",
      sourceType: undefined,
      search: undefined,
    });

    await user.click(screen.getByRole("button", { name: "Next activity page" }));
    expect(await screen.findByText("JV-GRN-006")).toBeTruthy();
    const singleLineTransaction = screen.getByTestId("activity-transaction-JV-GRN-006");
    expect(within(singleLineTransaction).queryByText(/lines in this transaction/)).toBeNull();
    expect(activityQueryKeyMock).toHaveBeenCalledWith({
      accountId: accountUuid,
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
    const receiptTable = screen.getByRole("table", { name: "Items received on GRN-2026-005" });
    expect(within(receiptTable).getAllByRole("row")).toHaveLength(3);
    expect(within(receiptTable).getByText("Total received for this GRN")).toBeTruthy();
    expect(within(receiptTable).getAllByText("BHD 240.000")).toHaveLength(2);
    expect(api.accounts.goodsReceipts).toHaveBeenCalledWith(accountUuid);
  });
});
