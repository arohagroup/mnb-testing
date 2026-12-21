import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { api } from "@/lib/api";
import GeneralLedger from "./general-ledger";
import TrialBalance from "./trial-balance";
import BalanceSheet from "./balance-sheet";
import PnL from "./pnl";
import JournalEntries from "./journal-entries";
import { SearchableSelect } from "@/components/ui/searchable-select";

const xlsxMocks = vi.hoisted(() => ({
  aoaToSheet: vi.fn((rows: unknown[][]) => ({ rows })),
  bookNew: vi.fn(() => ({})),
  bookAppendSheet: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock("xlsx", () => ({
  utils: {
    aoa_to_sheet: xlsxMocks.aoaToSheet,
    book_new: xlsxMocks.bookNew,
    book_append_sheet: xlsxMocks.bookAppendSheet,
  },
  writeFile: xlsxMocks.writeFile,
}));

vi.mock("recharts", async () => {
  const { createElement } = await import("react");
  const emptyChartElement = () => null;
  return {
    BarChart: emptyChartElement,
    Bar: emptyChartElement,
    XAxis: emptyChartElement,
    YAxis: emptyChartElement,
    Tooltip: emptyChartElement,
    CartesianGrid: emptyChartElement,
    Legend: emptyChartElement,
    ResponsiveContainer: ({ children }: { children?: any }) => createElement("div", null, children),
  };
});

vi.mock("@/lib/api", () => ({
  api: {
    finance: {
      generalLedger: vi.fn(),
      trialBalance: vi.fn(),
      pnl: vi.fn(),
      createYearEndCloseDraft: vi.fn(),
      balanceSheet: vi.fn(),
      journalApprovals: vi.fn(),
    },
    journalEntries: {
      list: vi.fn(),
    },
    accounts: {
      list: vi.fn(),
    },
    config: {
      branches: vi.fn(),
    },
  },
}));

vi.mock("@/context/auth-context", () => ({
  useStaffAuth: () => ({ staff: { role: "Cashier", permissions: {} } }),
}));

const accounts = [
  { id: "cash", code: "1000", new_code: "110101", name: "Cash", branch: "Main", opening_balance: 100, closing_balance: 200 },
  { id: "sales", code: "4000", new_code: "410101", name: "Sales", branch: "Main", opening_balance: 0, closing_balance: 100 },
];

const journalLines = [
  {
    accountId: "cash",
    accountName: "Cash",
    accountCode: "1000",
    description: "Cash received",
    branch: "Main",
    costCenter: "Head Office",
    debit: 100,
    credit: 0,
  },
  {
    accountId: "sales",
    accountName: "Sales",
    accountCode: "4000",
    description: "Operating revenue",
    branch: "Main",
    costCenter: "Restaurant",
    debit: 0,
    credit: 100,
  },
];

const ledgerLines = [
  {
    id: "line-jv-cash",
    voucher: "JV-100",
    voucher_type: "JV",
    date: "2026-09-01",
    reference_no: "REF-JV",
    status: "Posted",
    branch: "Main",
    created_by: "Finance Tester",
    created_at: "2026-09-01T09:30:00.000Z",
    account_id: "cash",
    account_code: "1000",
    account_name: "Cash",
    description: "Cash received",
    debit: 100,
    credit: 0,
    balance: 200,
    opening_balance: 100,
    journal_description: "Journal voucher header",
    journal_lines: journalLines,
  },
  {
    id: "line-jv-sales",
    voucher: "JV-101",
    voucher_type: "JV",
    date: "2026-09-02",
    account_id: "sales",
    account_code: "4000",
    account_name: "Sales",
    description: "Revenue adjustment",
    debit: 0,
    credit: 25,
    balance: 75,
    journal_lines: [],
  },
  {
    id: "line-rv",
    voucher: "RV-200",
    voucher_type: "RV",
    date: "2026-09-03",
    reference_no: "REF-RV",
    status: "Posted",
    branch: "Main",
    created_by: "Finance Tester",
    created_at: "2026-09-03T10:15:00.000Z",
    account_id: "cash",
    account_code: "1000",
    account_name: "Cash",
    description: "Receipt from customer",
    debit: 100,
    credit: 0,
    balance: 300,
    opening_balance: 200,
    journal_description: "Receipt customer payment",
    journal_lines: journalLines,
  },
  {
    id: "line-bpv",
    voucher: "BPV-300",
    voucher_type: "BPV",
    date: "2026-09-04",
    account_id: "cash",
    branch: "Main",
    account_code: "1000",
    account_name: "Cash",
    description: "Bank payment",
    debit: 0,
    credit: 20,
    balance: 280,
    journal_lines: [],
  },
];

const trialBalanceRows = [
  {
    id: "cash",
    code: "1000",
    new_code: "110101",
    name: "Cash",
    type: "Assets",
    opening_debit: 100,
    opening_credit: 0,
    period_debit: 100,
    period_credit: 0,
    closing_debit: 200,
    closing_credit: 0,
    ptd_net: 100,
    ytd_net: 200,
  },
  {
    id: "bank",
    code: "1010",
    new_code: "110201",
    name: "Bank",
    type: "Assets",
    opening_debit: 50,
    opening_credit: 0,
    period_debit: 25,
    period_credit: 0,
    closing_debit: 75,
    closing_credit: 0,
    ptd_net: 25,
    ytd_net: 50,
  },
  {
    id: "sales",
    code: "4000",
    new_code: "410101",
    name: "Sales",
    type: "Revenue",
    opening_debit: 0,
    opening_credit: 0,
    period_debit: 0,
    period_credit: 100,
    closing_debit: 0,
    closing_credit: 100,
    ptd_net: -100,
    ytd_net: -200,
  },
  {
    id: "expense-zero",
    code: "5000",
    new_code: "610101",
    name: "Zero Balance Expense",
    type: "Expenses",
    opening_debit: 0,
    opening_credit: 0,
    period_debit: 0,
    period_credit: 0,
    closing_debit: 0,
    closing_credit: 0,
    ptd_net: 0,
    ytd_net: 0,
  },
];

const balanceSheetRows = [
  { id: "asset", code: "12047", new_code: "110101", name: "Al Salam Bank", type: "Assets", statementBalance: -389721 },
  { id: "payable", code: "13000", new_code: "210101", name: "Salary Payable", type: "Liabilities", statementBalance: -5750 },
  { id: "capital", code: "14012", new_code: "310101", name: "Owner Current Account", type: "Equity", statementBalance: -1000 },
  { id: "calculated-unclosed-pnl", code: "", new_code: "", name: "Unclosed Profit & Loss balance", type: "Equity", statementBalance: -382971 },
];

const journalEntryRows = [
  { id: "je-sep", no: "JV-SEP-30", date: "2026-09-30", voucher_type: "JV", description: "September entry", reference_no: "SEP-30", branch: "Hoora", status: "Posted", created_by: "Finance Tester", lines: [{ debit: 10, credit: 10 }] },
  { id: "je-oct-start", no: "JV-OCT-01", date: "2026-10-01", voucher_type: "JV", description: "October start", reference_no: "OCT-01", branch: "Hoora", status: "Posted", created_by: "Finance Tester", lines: [{ debit: 12, credit: 12 }] },
  { id: "je-oct-end", no: "JV-OCT-24", date: "2026-10-24", voucher_type: "JV", description: "October end", reference_no: "OCT-24", branch: "Hoora", status: "Posted", created_by: "Finance Tester", lines: [{ debit: 15, credit: 15 }] },
];

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

function mockLedger() {
  vi.mocked(api.finance.generalLedger).mockImplementation(async (params?: any) => {
    const filtered = ledgerLines.filter((line) =>
      (!params?.accountId || line.account_id === params.accountId) &&
      (!params?.branch || line.branch === params.branch) &&
      (!params?.voucherType || (params.voucherType === "__UNSPECIFIED__" ? !line.voucher_type : line.voucher_type === params.voucherType)) &&
      (!params?.dateFrom || line.date >= params.dateFrom) &&
      (!params?.dateTo || line.date <= params.dateTo) &&
      (!params?.search || [
        line.description,
        line.voucher,
        line.reference_no,
        line.account_name,
      ].some((value) => String(value ?? "").toLowerCase().includes(params.search.toLowerCase()))),
    );
    const selected = accounts.find((account) => account.id === params?.accountId);
    const selectedLines = ledgerLines.filter((line) => line.account_id === params?.accountId);
    const balanceScope = !params?.branch
      ? "consolidated"
      : selected?.branch === params.branch ? "branch_account" : "branch_activity";
    const openingBalance = (balanceScope === "branch_activity" ? 0 : Number(selected?.opening_balance ?? 0)) + selectedLines
      .filter((line) => (!params?.branch || line.branch === params.branch) && params?.dateFrom && line.date < params.dateFrom)
      .reduce((sum, line) => sum + Number(line.debit) - Number(line.credit), 0);
    const scopedPeriodLines = selectedLines.filter((line) =>
      (!params?.branch || line.branch === params.branch) &&
      (!params?.dateFrom || line.date >= params.dateFrom) &&
      (!params?.dateTo || line.date <= params.dateTo) &&
      (!params?.voucherType || (params.voucherType === "__UNSPECIFIED__" ? !line.voucher_type : line.voucher_type === params.voucherType)),
    );
    const periodDebit = scopedPeriodLines.reduce((sum, line) => sum + Number(line.debit), 0);
    const periodCredit = scopedPeriodLines.reduce((sum, line) => sum + Number(line.credit), 0);
    const closingBalance = openingBalance + periodDebit - periodCredit;
    return {
      accounts,
      lines: filtered.slice(((params?.page ?? 1) - 1) * 50, (params?.page ?? 1) * 50),
      page: params?.page ?? 1,
      pageSize: 50,
      totalCount: filtered.length,
      totalPages: Math.ceil(filtered.length / 50),
      totalDebit: filtered.reduce((sum, line) => sum + Number(line.debit), 0),
      totalCredit: filtered.reduce((sum, line) => sum + Number(line.credit), 0),
      selectedAccountSummary: selected ? { openingBalance, periodDebit, periodCredit, closingBalance, balanceScope } : null,
      voucherTypes: ["JV", "PV", "RV", "BPV", "BRV", "CN", "DN", "LEGACY"],
      unspecifiedVoucherTypeCount: 1,
    } as Awaited<ReturnType<typeof api.finance.generalLedger>>;
  });
  vi.mocked(api.journalEntries.list).mockImplementation(async (params?: any) => {
    if (!params) return journalEntryRows as Awaited<ReturnType<typeof api.journalEntries.list>>;
    const entries = journalEntryRows.filter((entry) =>
      (!params.search || [entry.no, entry.description, entry.reference_no]
        .some((value) => String(value ?? "").toLowerCase().includes(params.search.toLowerCase()))) &&
      (!params.status || entry.status === params.status) &&
      (!params.voucherType || entry.voucher_type === params.voucherType) &&
      (!params.branch || entry.branch === params.branch) &&
      (!params.dateFrom || entry.date >= params.dateFrom) &&
      (!params.dateTo || entry.date <= params.dateTo),
    );
    return {
      entries: entries.slice((params.page - 1) * 50, params.page * 50),
      page: params.page,
      pageSize: 50,
      totalCount: entries.length,
      totalPages: Math.ceil(entries.length / 50),
      statusCounts: { Posted: journalEntryRows.filter((entry) => entry.status === "Posted").length },
    } as Awaited<ReturnType<typeof api.journalEntries.list>>;
  });
  vi.mocked(api.config.branches).mockResolvedValue(["Main"] as Awaited<ReturnType<typeof api.config.branches>>);
}

describe("finance report interactions", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true,
      value: class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    });
    Object.defineProperty(HTMLElement.prototype, "hasPointerCapture", { configurable: true, value: () => false });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: () => undefined });
    Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: () => undefined });
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: () => undefined });
    mockLedger();
    vi.mocked(api.finance.trialBalance).mockResolvedValue(trialBalanceRows as Awaited<ReturnType<typeof api.finance.trialBalance>>);
    vi.mocked(api.finance.pnl).mockResolvedValue([] as Awaited<ReturnType<typeof api.finance.pnl>>);
    vi.mocked(api.finance.createYearEndCloseDraft).mockResolvedValue({ no: "JV-CLOSE-001", branch: "Main" });
    vi.mocked(api.finance.journalApprovals).mockResolvedValue([]);
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "equity-main", code: "3000", new_code: "310101", name: "Retained Earnings", type: "Equity", status: "Active", branch: "Main", isGroupAccount: false },
    ]);
    vi.mocked(api.finance.balanceSheet).mockResolvedValue(balanceSheetRows as Awaited<ReturnType<typeof api.finance.balanceSheet>>);
  });

  it("filters long searchable dropdowns and returns the selected value", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SearchableSelect
        value=""
        onValueChange={onValueChange}
        aria-label="Account"
        placeholder="Select account"
        searchPlaceholder="Search account code or name"
        options={[
          { value: "bank", label: "12000 — Bank", searchText: "12000 Bank" },
          { value: "payable", label: "13040 — Accounts Payable", searchText: "13040 Accounts Payable" },
        ]}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Account" }));
    await user.type(screen.getByPlaceholderText("Search account code or name"), "12000");

    expect(await screen.findByRole("option", { name: "12000 — Bank" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "13040 — Accounts Payable" })).toBeNull();
    await user.click(screen.getByRole("option", { name: "12000 — Bank" }));
    expect(onValueChange).toHaveBeenCalledWith("bank");
  });

  afterEach(() => {
    window.history.replaceState({}, "", "/");
    vi.clearAllMocks();
  });

  it("filters ledger rows by supported voucher types and restores all rows when filters are cleared", async () => {
    const user = userEvent.setup();
    renderWithQuery(<GeneralLedger />);
    const voucherType = screen.getByRole("combobox", { name: "Filter by voucher type" });

    expect(await screen.findByRole("button", { name: "JV-100" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "JV-101" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "RV-200" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "BPV-300" })).toBeTruthy();

    await user.selectOptions(voucherType, "JV");
    expect(screen.getByRole("button", { name: "JV-100" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "JV-101" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "RV-200" })).toBeNull();
    expect(screen.queryByRole("button", { name: "BPV-300" })).toBeNull();

    await user.selectOptions(voucherType, "RV");
    expect(screen.getByRole("button", { name: "RV-200" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "JV-100" })).toBeNull();
    expect(screen.queryByRole("button", { name: "BPV-300" })).toBeNull();

    await user.selectOptions(voucherType, "BPV");
    expect(screen.getByRole("button", { name: "BPV-300" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "JV-100" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("button", { name: "JV-100" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "JV-101" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "RV-200" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "BPV-300" })).toBeTruthy();
  });

  it("offers all supported and discovered voucher types, including unspecified legacy rows", async () => {
    renderWithQuery(<GeneralLedger />);
    const voucherType = await screen.findByRole("combobox", { name: "Filter by voucher type" });
    await screen.findByRole("option", { name: /^LEGACY/ });
    for (const type of ["JV", "PV", "RV", "BPV", "BRV", "CN", "DN", "LEGACY"]) {
      expect(within(voucherType).getByRole("option", { name: new RegExp(`^${type}`) })).toBeTruthy();
    }
    expect(within(voucherType).getByRole("option", { name: "Unspecified / Legacy" })).toBeTruthy();
    expect(await screen.findByText(/1 posted journal entry has no voucher type/)).toBeTruthy();
  });

  it("reconciles the selected account summary for date, branch, and voucher filters", async () => {
    const user = userEvent.setup();
    renderWithQuery(<GeneralLedger />);
    await user.click(screen.getByRole("combobox", { name: "Filter by account" }));
    await user.click(await screen.findByRole("option", { name: "110101 — Cash" }));
    await screen.findByRole("option", { name: "Main" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by branch" }), "Main");
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by voucher type" }), "BPV");
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-09-02" } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-09-04" } });

    await waitFor(() => {
      const summaryValue = (label: string) => screen.getByText(label).parentElement?.textContent ?? "";
      expect(summaryValue("Opening Balance")).toContain("BHD 200.000");
      expect(summaryValue("Period Debit")).toContain("BHD 0.000");
      expect(summaryValue("Period Credit")).toContain("BHD 20.000");
      expect(summaryValue("Filtered Closing Balance")).toContain("BHD 180.000");
    });
    await waitFor(() => expect(api.finance.generalLedger).toHaveBeenLastCalledWith(expect.objectContaining({
      accountId: "cash",
      branch: "Main",
      voucherType: "BPV",
      dateFrom: "2026-09-02",
      dateTo: "2026-09-04",
    })));
  });

  it("does not allocate a shared account opening balance to a branch", async () => {
    const user = userEvent.setup();
    const previousBranch = accounts[0].branch;
    accounts[0].branch = "Head Office";
    try {
      renderWithQuery(<GeneralLedger />);
      await user.click(screen.getByRole("combobox", { name: "Filter by account" }));
      await user.click(await screen.findByRole("option", { name: "110101 — Cash" }));
      await screen.findByRole("option", { name: "Main" });
      await user.selectOptions(screen.getByRole("combobox", { name: "Filter by branch" }), "Main");
      fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-09-02" } });

      await waitFor(() => {
        const summaryValue = (label: string) => screen.getByText(label).parentElement?.textContent ?? "";
        expect(summaryValue("Opening Balance")).toContain("BHD 100.000");
        expect(summaryValue("Filtered Closing Balance")).toContain("BHD 180.000");
      });
      expect(screen.getAllByRole("note").some((note) => note.textContent?.includes("No branch-specific opening allocation is stored"))).toBe(true);
    } finally {
      accounts[0].branch = previousBranch;
    }
  });

  it("collapses and expands Trial Balance groups and links each account to its ledger", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrialBalance />);

    const assets = await screen.findByRole("button", { name: /Assets \(2 accounts\)/ });
    expect(assets.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link", { name: "Open general ledger for 110101 Cash" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open general ledger for 5000 Zero Balance Expense" })).toBeNull();
    const collapsedAssetsRow = assets.closest("tr")!;
    expect(within(collapsedAssetsRow).getByText("150.000")).toBeTruthy();
    expect(within(collapsedAssetsRow).getByText("125.000")).toBeTruthy();
    expect(within(collapsedAssetsRow).getByText("275.000")).toBeTruthy();
    expect(within(collapsedAssetsRow).getByText("125.000 Dr")).toBeTruthy();
    expect(within(collapsedAssetsRow).getByText("250.000 Dr")).toBeTruthy();

    await user.click(assets);
    expect(assets.getAttribute("aria-expanded")).toBe("true");
    const cashLink = screen.getByRole("link", { name: "Open general ledger for 110101 Cash" });
    expect(cashLink.getAttribute("href")).toBe("/finance/general-ledger?accountId=cash");

    await user.click(assets);
    expect(assets.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link", { name: "Open general ledger for 110101 Cash" })).toBeNull();
  });

  it("searches trial balance accounts but exports every account", async () => {
    const user = userEvent.setup();
    xlsxMocks.aoaToSheet.mockClear();
    xlsxMocks.writeFile.mockClear();
    renderWithQuery(<TrialBalance />);
    const reportMonth = (await screen.findByLabelText("Month for PTD and YTD") as HTMLInputElement).value;

    const search = await screen.findByRole("searchbox", { name: "Search accounts" });
    await user.type(search, "Zero Balance Expense");

    const expenses = await screen.findByRole("button", { name: /Expenses \(1 account\)/ });
    expect(expenses.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByRole("link", { name: "Open general ledger for 610101 Zero Balance Expense" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open general ledger for 110101 Cash" })).toBeNull();
    expect(screen.getByText("1 matching account")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Download Excel/ }));
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(expect.anything(), `trial-balance-${reportMonth}.xlsx`);
    const searchExport = xlsxMocks.aoaToSheet.mock.calls[0]?.[0] ?? [];
    expect(searchExport.some((row) => row[2] === "610101")).toBe(true);
    expect(searchExport.some((row) => row[2] === "110101")).toBe(true);
    expect(searchExport.flat()).not.toContain("5000");
    expect(searchExport.flat()).not.toContain("1000");

    await user.clear(search);
    expect(await screen.findByRole("button", { name: /Assets \(2 accounts\)/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open general ledger for 610101 Zero Balance Expense" })).toBeNull();
  });

  it("downloads all accounts and totals even when the account groups are collapsed", async () => {
    const user = userEvent.setup();
    xlsxMocks.aoaToSheet.mockClear();
    xlsxMocks.writeFile.mockClear();
    renderWithQuery(<TrialBalance />);
    const reportMonth = (await screen.findByLabelText("Month for PTD and YTD") as HTMLInputElement).value;

    await user.click(await screen.findByRole("button", { name: /Download Excel/ }));

    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(expect.anything(), `trial-balance-${reportMonth}.xlsx`);
    const rows = xlsxMocks.aoaToSheet.mock.calls[0]?.[0] ?? [];
    expect(rows.some((row) => row[2] === "110101")).toBe(true);
    expect(rows.some((row) => row[2] === "610101")).toBe(true);
    expect(rows.flat()).not.toContain("1000");
    expect(rows.flat()).not.toContain("5000");
    expect(rows.at(-1)?.[0]).toBe("TOTAL");
  });

  it("shows PTD/YTD movement and lets the user choose the month without changing existing balance columns", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrialBalance />);
    const monthInput = await screen.findByLabelText("Month for PTD and YTD");

    expect(await screen.findByRole("columnheader", { name: "PTD" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "YTD" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: /Assets \(2 accounts\)/ }));
    const cashRow = screen.getByRole("row", { name: /110101 Cash All Branches Assets/ });
    expect(within(cashRow).getByText("100.000 Dr")).toBeTruthy();
    expect(within(cashRow).getByText("200.000 Dr")).toBeTruthy();

    fireEvent.change(monthInput, { target: { value: "2026-10" } });
    await waitFor(() => expect(api.finance.trialBalance).toHaveBeenCalledWith("2026-10"));
    expect(screen.getByText(/PTD: 1–31 October 2026/)).toBeTruthy();
    expect(screen.getByText(/YTD: 1 April 2026–31 October 2026/)).toBeTruthy();
  });

  it("filters Profit & Loss using the selected start and end dates", async () => {
    renderWithQuery(<PnL />);
    expect(await screen.findByRole("heading", { name: "Profit & Loss" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("P&L from date"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText("P&L to date"), { target: { value: "2026-01-31" } });

    await waitFor(() => expect(api.finance.pnl).toHaveBeenLastCalledWith("2026-01-01", "2026-01-31", "All Branches"));
    expect(screen.getByText("Only posted entries dated in this range are included.")).toBeTruthy();
  });

  it("hides zero-value accounts from other branches when a branch is selected", async () => {
    vi.mocked(api.config.branches).mockResolvedValue(["Hoora", "Juffair"] as Awaited<ReturnType<typeof api.config.branches>>);
    vi.mocked(api.finance.pnl).mockResolvedValue([
      { id: "hoora-sales", code: "4001", name: "Sales Revenue — Hoora", type: "Revenue", branch: "Hoora", periodAmount: 31.028 },
      { id: "juffair-sales", code: "4002", name: "Sales Revenue — Juffair", type: "Revenue", branch: "Juffair", periodAmount: 0 },
    ] as Awaited<ReturnType<typeof api.finance.pnl>>);

    renderWithQuery(<PnL />);
    expect(await screen.findByText("Sales Revenue — Juffair")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("combobox", { name: "P&L branch" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Hoora" }));
    await waitFor(() => expect(api.finance.pnl).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), "Hoora"));

    expect(await screen.findByText("Sales Revenue — Hoora")).toBeTruthy();
    expect(screen.queryByText("Sales Revenue — Juffair")).toBeNull();
  });

  it("searches P&L accounts without changing the report totals", async () => {
    vi.mocked(api.finance.pnl).mockResolvedValue([
      { id: "sales", code: "4000", new_code: "410101", name: "Sales Revenue", type: "Revenue", periodAmount: 100 },
      { id: "service", code: "4010", new_code: "410201", name: "Service Charge", type: "Other Income", periodAmount: 10 },
      { id: "food-cost", code: "5000", new_code: "610101", name: "Food Cost", type: "Cost of Goods Sold", periodAmount: 20 },
      { id: "rent", code: "5010", new_code: "610201", name: "Rent", type: "Expenses", periodAmount: 3 },
    ] as Awaited<ReturnType<typeof api.finance.pnl>>);

    renderWithQuery(<PnL />);
    expect(await screen.findByText("Sales Revenue")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search P&L accounts" }), { target: { value: "410201" } });

    expect(screen.getByText("Service Charge")).toBeTruthy();
    expect(screen.queryByText("Sales Revenue")).toBeNull();
    expect(screen.queryByText("Food Cost")).toBeNull();
    expect(screen.queryByText("Rent")).toBeNull();
    expect(screen.getByText("BHD 100.000")).toBeTruthy();
  });

  it("includes unclosed Profit & Loss in Equity and preserves abnormal balance signs", async () => {
    renderWithQuery(<BalanceSheet />);

    expect(await screen.findByLabelText("Balance sheet as-of date")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Search Balance Sheet accounts" })).toBeTruthy();
    expect(await screen.findByText("Unclosed Profit & Loss balance")).toBeTruthy();
    expect(screen.getByText("✓ Balanced")).toBeTruthy();
    expect(screen.getByText("BHD -389721.000 = BHD -389721.000")).toBeTruthy();
    expect(screen.getByText("BHD -382971.000")).toBeTruthy();
  });

  it("filters Balance Sheet account rows without changing full-statement totals and reloads for the selected date", async () => {
    const user = userEvent.setup();
    renderWithQuery(<BalanceSheet />);

    const search = await screen.findByRole("searchbox", { name: "Search Balance Sheet accounts" });
    await user.type(search, "Al Salam");
    expect(await screen.findByText("Al Salam Bank")).toBeTruthy();
    expect(screen.queryByText("Salary Payable")).toBeNull();
    expect(screen.getByText("1 matching account; totals remain for the full statement.")).toBeTruthy();
    expect(screen.getByText("BHD -389721.000 = BHD -389721.000")).toBeTruthy();

    const dateInput = screen.getByLabelText("Balance sheet as-of date");
    fireEvent.change(dateInput, { target: { value: "2026-09-30" } });
    await waitFor(() => expect(api.finance.balanceSheet).toHaveBeenLastCalledWith("2026-09-30"));
  });

  it("downloads Balance Sheet sections, totals, and the signed unclosed Profit & Loss line", async () => {
    const user = userEvent.setup();
    xlsxMocks.aoaToSheet.mockClear();
    xlsxMocks.writeFile.mockClear();
    renderWithQuery(<BalanceSheet />);

    await user.click(await screen.findByRole("button", { name: /Download Excel/ }));

    const dateInput = screen.getByLabelText("Balance sheet as-of date") as HTMLInputElement;
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(expect.anything(), `balance-sheet-as-of-${dateInput.value}.xlsx`);
    const rows = xlsxMocks.aoaToSheet.mock.calls[0]?.[0] ?? [];
    expect(rows.some((row) => row[2] === "110101" && row[3] === "Al Salam Bank" && row[5] === -389721)).toBe(true);
    expect(rows.flat()).not.toContain("12047");
    expect(rows.some((row) => row[0] === "As of date" && row[1] === dateInput.value)).toBe(true);
    expect(rows.some((row) => row[3] === "Unclosed Profit & Loss balance" && row[5] === -382971)).toBe(true);
    expect(rows.some((row) => row[0] === "Total Assets" && row[5] === -389721)).toBe(true);
    expect(rows.some((row) => row[0] === "Difference" && row[5] === 0)).toBe(true);
  });

  it("opens the selected account's filtered General Ledger from its URL", async () => {
    window.history.replaceState({}, "", "/finance/general-ledger?accountId=cash");
    mockLedger();
    renderWithQuery(<GeneralLedger />);

    expect(await screen.findByRole("button", { name: "JV-100" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "RV-200" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "JV-101" })).toBeNull();
    expect(screen.getByRole("button", { name: "BPV-300" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Filter by account" }).textContent).toContain("110101 — Cash");
  });

  it("clears General Ledger date filters with the other filters", async () => {
    renderWithQuery(<GeneralLedger />);
    const fromDate = screen.getByLabelText("From date") as HTMLInputElement;
    const toDate = screen.getByLabelText("To date") as HTMLInputElement;

    fireEvent.change(fromDate, { target: { value: "2026-09-02" } });
    fireEvent.change(toDate, { target: { value: "2026-09-03" } });
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(fromDate.value).toBe("");
    expect(toDate.value).toBe("");
  });

  it("shows voucher metadata and every journal account line in the detail dialog", async () => {
    const user = userEvent.setup();
    renderWithQuery(<GeneralLedger />);
    await user.click(await screen.findByRole("button", { name: "RV-200" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Journal RV-200")).toBeTruthy();
    expect(dialog.textContent).toContain("Receipt customer payment");
    expect(dialog.textContent).toContain("2026-09-03");
    expect(dialog.textContent).toContain("REF-RV");
    expect(dialog.textContent).toContain("Posted");
    expect(dialog.textContent).toContain("Main");
    expect(dialog.textContent).toContain("Finance Tester");
    expect(dialog.textContent).toContain("Cash received");
    expect(dialog.textContent).toContain("Operating revenue");
    expect(dialog.textContent).toContain("Head Office");
    expect(dialog.textContent).toContain("Restaurant");
    expect(dialog.textContent).toContain("Cash");
    expect(dialog.textContent).toContain("Sales");
  });

  it("links expense source IDs and shows description, branch, and cost center in the ledger", async () => {
    const expenseLine = {
      ...ledgerLines[0],
      id: "expense-line-004",
      voucher: "JV-EXP-004",
      source_type: "expense",
      source_event_type: "approved",
      source_id: "expense-id-004",
      source_reference: "EXP-2026-004",
      source_related_reference: "UTIL-INV-004",
      source_description: "October Electricity Retest",
      description: "October Electricity Retest",
      branch: "Hoora",
      cost_center: "Head Office",
      journal_lines: [{
        accountId: "cash",
        accountName: "Utilities",
        accountCode: "6100",
        description: "",
        branch: "",
        costCenter: "",
        debit: 100,
        credit: 0,
      }],
    };
    vi.mocked(api.finance.generalLedger).mockResolvedValue({
      accounts,
      lines: [expenseLine],
      page: 1,
      pageSize: 50,
      totalCount: 1,
      totalPages: 1,
      totalDebit: 100,
      totalCredit: 0,
      voucherTypes: ["JV"],
      unspecifiedVoucherTypeCount: 0,
      selectedAccountSummary: null,
    } as any);

    renderWithQuery(<GeneralLedger />);
    const expenseLink = await screen.findByRole("link", { name: "EXP-2026-004" });
    expect(expenseLink.getAttribute("href")).toContain("/finance/expenses?search=EXP-2026-004");
    expect(screen.getByRole("link", { name: "UTIL-INV-004" }).getAttribute("href")).toContain("/finance/expenses?search=UTIL-INV-004");
    const ledgerRow = expenseLink.closest('[role="row"]');
    expect(ledgerRow?.textContent).toContain("October Electricity Retest");
    expect(ledgerRow?.textContent).toContain("Hoora");
    expect(ledgerRow?.textContent).toContain("Head Office");

    fireEvent.click(screen.getByRole("button", { name: "JV-EXP-004" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("expense-id-004");
    expect(dialog.textContent).toContain("Journal voucher header");
    expect(dialog.textContent).toContain("Hoora");
    expect(dialog.textContent).toContain("Not specified");
  });

  it("labels journal accounts with current code and name while preserving branch filtering", async () => {
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "shared-label", code: "10000", new_code: "120101", name: "Furniture & Fixtures", branch: "All Branches", status: "Active", is_group_account: false },
      { id: "main-label", code: "12000", new_code: "110101", name: "Cash", branch: "Main", status: "Active", is_group_account: false },
      { id: "other-label", code: "13000", name: "Other outlet cash", branch: "Another outlet", status: "Active", is_group_account: false },
    ] as any);
    renderWithQuery(<JournalEntries />);
    fireEvent.click(await screen.findByRole("button", { name: "New Entry" }));
    const dialog = document.body;
    const branchSelect = Array.from(dialog.querySelectorAll("select")).find(select =>
      Array.from(select.options).some(option => option.value === "Main"),
    );
    expect(branchSelect).toBeTruthy();
    fireEvent.change(branchSelect!, { target: { value: "Main" } });
    const accountSelect = (await screen.findAllByRole("combobox", { name: "Journal line account" }))[0];
    await userEvent.setup().click(accountSelect);
    expect(await screen.findByRole("option", { name: "120101 — Furniture & Fixtures" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "110101 — Cash" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "13000 — Other outlet cash" })).toBeNull();
  });

  it("opens the exact journal linked from an opening-balance row", async () => {
    window.history.replaceState({}, "", "/finance/journal-entries?journal=opening-linked-id");
    vi.mocked(api.journalEntries.list).mockResolvedValue([{
      id: "opening-linked-id", no: "OB-LINK-TEST", date: "2026-11-01", branch: "Main",
      voucher_type: "JV", status: "Posted", description: "Opening link source", lines: [],
      approval_history: [], created_by: "Finance Tester",
    }] as any);
    try {
      renderWithQuery(<JournalEntries />);
      await waitFor(() => {
        expect(screen.getByText("OB-LINK-TEST")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "New Entry" })).toBeNull();
      });
      expect(api.journalEntries.list).toHaveBeenCalledWith(expect.objectContaining({ search: "opening-linked-id" }));
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });

  it("uses the linked expense description instead of the generated journal description", async () => {
    window.history.replaceState({}, "", "/finance/journal-entries?journal=expense-journal");
    vi.mocked(api.journalEntries.list).mockResolvedValue({
      entries: [{
        id: "expense-journal",
        no: "AUTO-EXPENSE-001",
        date: "2026-10-31",
        branch: "Hoora",
        voucher_type: "JV",
        status: "Posted",
        description: "Expense EXP-2026-002",
        source_description: "October Electricity Retest",
        lines: [
          { accountId: "utilities", debit: 100, credit: 0 },
          { accountId: "payable", debit: 0, credit: 100, description: "Vendor payable", branch: "Riffa" },
        ],
        approval_history: [],
        created_by: "Finance Tester",
      }],
      page: 1,
      pageSize: 50,
      totalCount: 1,
      totalPages: 1,
      statusCounts: { Posted: 1 },
    } as any);

    try {
      renderWithQuery(<JournalEntries />);
      await screen.findByText("AUTO-EXPENSE-001");

      const rows = within(screen.getByLabelText("Journal lines")).getAllByRole("row");
      expect(rows[1].textContent).toContain("October Electricity Retest");
      expect(rows[1].textContent).not.toContain("Expense EXP-2026-002");
      expect(rows[1].textContent).toContain("Hoora");
      expect(rows[2].textContent).toContain("Vendor payable");
      expect(rows[2].textContent).toContain("Riffa");
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });

  it("filters Journal Entries by an inclusive date range and clears the dates", async () => {
    renderWithQuery(<JournalEntries />);

    expect(await screen.findByText("JV-SEP-30")).toBeTruthy();
    expect(screen.getByText("JV-OCT-01")).toBeTruthy();
    expect(screen.getByText("JV-OCT-24")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Journal entries from date"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Journal entries to date"), { target: { value: "2026-10-01" } });

    await waitFor(() => {
      expect(screen.getByText("JV-OCT-01")).toBeTruthy();
      expect(screen.queryByText("JV-SEP-30")).toBeNull();
      expect(screen.queryByText("JV-OCT-24")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => {
      expect(screen.getByText("JV-SEP-30")).toBeTruthy();
      expect(screen.getByText("JV-OCT-24")).toBeTruthy();
    });
  });

  it("shows the API reason when journal entries fail and allows retry", async () => {
    const user = userEvent.setup();
    vi.mocked(api.journalEntries.list)
      .mockRejectedValueOnce(new Error("You do not have permission to use this module."))
      .mockResolvedValueOnce({
        entries: [],
        page: 1,
        pageSize: 50,
        totalCount: 0,
        totalPages: 0,
        statusCounts: {},
      } as Awaited<ReturnType<typeof api.journalEntries.list>>);

    renderWithQuery(<JournalEntries />);

    expect((await screen.findByTestId("text-journal-entries-error")).textContent)
      .toBe("You do not have permission to use this module.");

    await user.click(screen.getByTestId("button-retry-journal-entries"));

    expect(await screen.findByText("No journal entries found")).toBeTruthy();
  });

  it("downloads the complete journal history and line details without the current page filters", async () => {
    const user = userEvent.setup();
    xlsxMocks.aoaToSheet.mockClear();
    xlsxMocks.writeFile.mockClear();
    vi.mocked(api.journalEntries.list).mockClear();
    renderWithQuery(<JournalEntries />);

    await screen.findByText("JV-SEP-30");
    await user.type(screen.getByPlaceholderText("Search journal entries…"), "JV-OCT-01");
    await waitFor(() => expect(screen.queryByText("JV-SEP-30")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Download Excel" }));

    await waitFor(() => expect(api.journalEntries.list).toHaveBeenLastCalledWith());
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(expect.anything(), "journal-entries-all.xlsx");
    const entryRows = xlsxMocks.aoaToSheet.mock.calls[0]?.[0] ?? [];
    const lineRows = xlsxMocks.aoaToSheet.mock.calls[1]?.[0] ?? [];
    expect(entryRows.some((row) => row[0] === "JV-SEP-30")).toBe(true);
    expect(entryRows.some((row) => row[0] === "JV-OCT-24")).toBe(true);
    expect(lineRows[0]?.[0]).toBe("Journal No");
  });
});