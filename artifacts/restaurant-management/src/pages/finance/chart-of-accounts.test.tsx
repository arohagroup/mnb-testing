import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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
      updateAccountMappings: vi.fn(),
    },
    paymentMethods: {
      list: vi.fn(),
    },
    expenses: {
      list: vi.fn(),
    },
    pettyCash: {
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
      { id: "account-isa", code: "12250-ISA-TOWN", name: "Isa Town Input VAT",
        type: "Assets", status: "Active", branch: "Isa Town", balance: 0 },
      { id: "account-ck", code: "12120", name: "Kitchen inventory",
        type: "Assets", status: "Active", branch: "Central Kitchen", balance: 0 },
      { id: "account-adliya", code: "STI-AD", name: "Adliya inventory",
        type: "Assets", status: "Active", branch: "Adliya Block 338", balance: 0 },
    ] as any);
    vi.mocked(api.accounts.classifications).mockResolvedValue({} as any);
    vi.mocked(api.config.branches).mockResolvedValue([] as any);
    vi.mocked(api.finance.accountMappings).mockResolvedValue({} as any);
    vi.mocked(api.finance.bankAccounts).mockResolvedValue([] as any);
    vi.mocked(api.finance.postingEvents).mockResolvedValue({ events: [] } as any);
    vi.mocked(api.paymentMethods.list).mockResolvedValue([] as any);
    vi.mocked(api.expenses.list).mockResolvedValue([] as any);
    vi.mocked(api.pettyCash.list).mockResolvedValue([] as any);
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

    await screen.findByRole("button", { name: "View goods receipt notes for Isa Town Input VAT" });
    expect(screen.queryByRole("button", { name: "View goods receipt notes for Furniture & Fixture" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View goods receipt notes for Kitchen inventory" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View goods receipt notes for Adliya inventory" })).toBeNull();
    expect(screen.getByRole("button", { name: "View goods receipt notes for Goods Received Not Invoiced (GRNI)" })).toBeTruthy();
    const retainedToggle = screen.getByRole("checkbox", { name: "Show retained linked accounts (4)" });
    await user.click(retainedToggle);
    expect(screen.getByRole("button", { name: "View goods receipt notes for Kitchen inventory" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View goods receipt notes for Adliya inventory" })).toBeTruthy();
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
    await user.click(screen.getByRole("button", { name: "Close GRN notes" }));
    await user.click(retainedToggle);
    expect(screen.queryByRole("button", { name: "View goods receipt notes for Cash in Hand" })).toBeNull();
    expect(screen.getByRole("button", { name: "View goods receipt notes for Isa Town Input VAT" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View goods receipt notes for Goods Received Not Invoiced (GRNI)" })).toBeTruthy();
  });

  it("edits a branch's mapping without replacing base or other branch mappings", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "ho-cash", code: "12000", name: "Head Office cash", type: "Assets", status: "Active", branch: "Head Office" },
      { id: "ck-cash", code: "12000-RF", name: "Riffa cash", type: "Assets", status: "Active", branch: "Riffa" },
      { id: "hoora-cash", code: "12000-HOORA", name: "Hoora cash", type: "Assets", status: "Active", branch: "Hoora" },
      { id: "riffa-fixed", code: "15000", name: "Fixed Assets", type: "Assets", classification: "Fixed Assets", status: "Active", branch: "Riffa" },
    ] as any);
    vi.mocked(api.accounts.classifications).mockResolvedValue({});
    vi.mocked(api.config.branches).mockResolvedValue(["Riffa", "Hoora"] as any);
    vi.mocked(api.finance.accountMappings).mockResolvedValue({
      pettyCash: "ho-cash",
      branchMappings: { Hoora: { pettyCash: "hoora-cash" } },
    });
    vi.mocked(api.finance.updateAccountMappings).mockResolvedValue({});
    vi.mocked(api.finance.bankAccounts).mockResolvedValue([]);
    vi.mocked(api.finance.postingEvents).mockResolvedValue({ events: [] });
    vi.mocked(api.paymentMethods.list).mockResolvedValue([]);
    vi.mocked(api.expenses.list).mockResolvedValue([]);
    vi.mocked(api.pettyCash.list).mockResolvedValue([{ category: "Fuel" }] as any);
    vi.mocked(api.purchaseEntries.list).mockResolvedValue([]);
    renderWithQuery(<ChartOfAccounts />);
    await screen.findByRole("button", { name: "View goods receipt notes for Riffa cash" });
    await user.selectOptions(screen.getByLabelText("Mapping scope"), "Riffa");
    const petty = screen.getByLabelText("Petty cash", { exact: false });
    expect(within(petty).queryByRole("option", { name: "12000 — Head Office cash" })).toBeNull();
    await user.selectOptions(petty, "ck-cash");
    const fixedAssets = screen.getByLabelText(/Fixed assets/);
    expect(within(fixedAssets).queryByRole("option", { name: "12000-RF — Riffa cash" })).toBeNull();
    expect(within(fixedAssets).getByRole("option", { name: "15000 — Fixed Assets" })).toBeTruthy();
    await user.selectOptions(fixedAssets, "riffa-fixed");
    expect(screen.getByText("Fuel")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save mappings" }));
    await waitFor(() => expect(vi.mocked(api.finance.updateAccountMappings).mock.calls[0]?.[0]).toEqual({
      pettyCash: "ho-cash",
      branchMappings: {
        Hoora: { pettyCash: "hoora-cash" },
        Riffa: { pettyCash: "ck-cash", fixedAssets: "riffa-fixed" },
      },
    }));
  });

  it("fills blank branch mappings with the first eligible account and preserves saved choices", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "riffa-first-asset", code: "1001", name: "Riffa first asset", type: "Assets", status: "Active", branch: "Riffa" },
      { id: "riffa-second-asset", code: "1002", name: "Riffa second asset", type: "Assets", status: "Active", branch: "Riffa" },
      { id: "riffa-liability", code: "2001", name: "Riffa liability", type: "Liabilities", status: "Active", branch: "Riffa" },
      { id: "riffa-revenue", code: "4001", name: "Riffa revenue", type: "Revenue", status: "Active", branch: "Riffa" },
      { id: "riffa-expense", code: "6001", name: "Riffa expense", type: "Expenses", status: "Active", branch: "Riffa" },
      { id: "hoora-first-asset", code: "1001-H", name: "Hoora first asset", type: "Assets", status: "Active", branch: "Hoora" },
      { id: "hoora-second-asset", code: "1002-H", name: "Hoora second asset", type: "Assets", status: "Active", branch: "Hoora" },
      { id: "hoora-liability", code: "2001-H", name: "Hoora liability", type: "Liabilities", status: "Active", branch: "Hoora" },
      { id: "hoora-revenue", code: "4001-H", name: "Hoora revenue", type: "Revenue", status: "Active", branch: "Hoora" },
      { id: "hoora-expense", code: "6001-H", name: "Hoora expense", type: "Expenses", status: "Active", branch: "Hoora" },
    ] as any);
    vi.mocked(api.accounts.classifications).mockResolvedValue({});
    vi.mocked(api.config.branches).mockResolvedValue(["Riffa", "Hoora"] as any);
    vi.mocked(api.finance.accountMappings).mockResolvedValue({
      branchMappings: { Hoora: { cashOnHand: "hoora-second-asset" } },
    } as any);
    vi.mocked(api.finance.updateAccountMappings).mockResolvedValue({} as any);
    vi.mocked(api.finance.bankAccounts).mockResolvedValue([]);
    vi.mocked(api.finance.postingEvents).mockResolvedValue({ events: [] } as any);
    vi.mocked(api.paymentMethods.list).mockResolvedValue([]);
    vi.mocked(api.expenses.list).mockResolvedValue([]);
    vi.mocked(api.pettyCash.list).mockResolvedValue([]);
    vi.mocked(api.purchaseEntries.list).mockResolvedValue([]);

    renderWithQuery(<ChartOfAccounts />);
    const fillButton = await screen.findByRole("button", { name: "Fill blanks with first eligible" });
    await waitFor(() => expect((fillButton as HTMLButtonElement).disabled).toBe(false));
    await user.click(fillButton);
    expect(await screen.findByText(/using the first eligible account in each dropdown/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Fill and save" }));

    await waitFor(() => expect(api.finance.updateAccountMappings).toHaveBeenCalledTimes(1));
    const savedMappings = vi.mocked(api.finance.updateAccountMappings).mock.calls[0]?.[0] as any;
    expect(savedMappings.branchMappings.Riffa.cashOnHand).toBe("riffa-first-asset");
    expect(savedMappings.branchMappings.Hoora.cashOnHand).toBe("hoora-second-asset");
    expect(savedMappings.branchMappings.Riffa.payrollExpense).toBe("riffa-expense");
    expect(savedMappings.branchMappings.Hoora.payrollExpense).toBe("hoora-expense");
  });
});
