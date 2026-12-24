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
  afterEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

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

    await screen.findByRole("button", { name: "View account activity and linked goods receipt notes for Isa Town Input VAT" });
    expect(screen.queryByRole("button", { name: "View account activity and linked goods receipt notes for Furniture & Fixture" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View account activity and linked goods receipt notes for Kitchen inventory" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View account activity and linked goods receipt notes for Adliya inventory" })).toBeNull();
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Goods Received Not Invoiced (GRNI)" })).toBeTruthy();
    const retainedToggle = screen.getByRole("checkbox", { name: "Show retained linked accounts (4)" });
    await user.click(retainedToggle);
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Kitchen inventory" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Adliya inventory" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "View account activity and linked goods receipt notes for Furniture & Fixture" }));
    await user.click(screen.getByTestId("tab-linked-grns"));
    expect(await screen.findByText("GRN-2026-007")).toBeTruthy();
    expect(screen.getByText("North Supplies")).toBeTruthy();
    expect(screen.getByText("Desk")).toBeTruthy();
    // Line total, pinned GRN total and the GRN value summary.
    expect(within(screen.getByRole("dialog")).getAllByText("BHD 100.000").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("GRN-2026-008")).toBeNull();
    expect(api.accounts.goodsReceipts).toHaveBeenCalledWith("account-furniture");

    await user.click(screen.getByRole("button", { name: "Close details" }));
    await user.click(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Cash in Hand" }));
    await user.click(screen.getByTestId("tab-linked-grns"));
    expect(await screen.findByText("No goods receipt notes are linked to or posted against this account yet.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close details" }));
    await user.click(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Goods Received Not Invoiced (GRNI)" }));
    await user.click(screen.getByTestId("tab-linked-grns"));
    expect(await screen.findByText("GRN-2026-004")).toBeTruthy();
    expect(screen.getByText("ABC Spice Supplier")).toBeTruthy();
    expect(api.accounts.goodsReceipts).toHaveBeenCalledWith("account-grni");
    await user.click(screen.getByRole("button", { name: "Close details" }));
    await user.click(retainedToggle);
    expect(screen.queryByRole("button", { name: "View account activity and linked goods receipt notes for Cash in Hand" })).toBeNull();
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Isa Town Input VAT" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Goods Received Not Invoiced (GRNI)" })).toBeTruthy();
  });

  it("keeps account type and status filtering and clears them together", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.list).mockResolvedValue([
      {
        id: "active-assets",
        code: "12000",
        name: "Cash in Hand",
        type: "Assets",
        status: "Active",
        branch: "All Branches",
        is_group_account: false,
      },
      {
        id: "inactive-revenue",
        code: "41000",
        name: "Archived Sales",
        type: "Revenue",
        status: "Inactive",
        branch: "All Branches",
        is_group_account: false,
      },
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

    renderWithQuery(<ChartOfAccounts />);
    await screen.findByRole("button", { name: "View account activity and linked goods receipt notes for Cash in Hand" });
    expect(screen.getByText("2 accounts")).toBeTruthy();

    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by account type" }), "Assets");
    expect(screen.getByText("1 account")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "View account activity and linked goods receipt notes for Archived Sales" })).toBeNull();

    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by status" }), "Inactive");
    expect(screen.getByText("0 accounts")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("2 accounts")).toBeTruthy();
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Cash in Hand" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View account activity and linked goods receipt notes for Archived Sales" })).toBeTruthy();
  });

  it("starts sections minimized and keeps manually expanded sections open on refresh", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.list).mockResolvedValue([{
      id: "cash-account",
      code: "12000",
      name: "Cash in Hand",
      type: "Assets",
      status: "Active",
      branch: "All Branches",
      is_group_account: false,
    }] as any);
    vi.mocked(api.accounts.classifications).mockResolvedValue({} as any);
    vi.mocked(api.config.branches).mockResolvedValue([] as any);
    vi.mocked(api.finance.accountMappings).mockResolvedValue({ cashOnHand: "cash-account" } as any);
    vi.mocked(api.finance.bankAccounts).mockResolvedValue([] as any);
    vi.mocked(api.finance.postingEvents).mockResolvedValue({ events: [] } as any);
    vi.mocked(api.paymentMethods.list).mockResolvedValue([] as any);
    vi.mocked(api.expenses.list).mockResolvedValue([] as any);
    vi.mocked(api.pettyCash.list).mockResolvedValue([] as any);
    vi.mocked(api.purchaseEntries.list).mockResolvedValue([] as any);

    const page = renderWithQuery(<ChartOfAccounts />);
    await screen.findByRole("button", { name: "View account activity and linked goods receipt notes for Cash in Hand" });
    expect(screen.queryByText("Mapping scope")).toBeNull();
    await user.click(screen.getByTestId("button-toggle-finance-account-mappings"));
    expect(screen.getByText("Mapping scope")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save mappings" })).toBeTruthy();

    await user.click(screen.getByTestId("button-toggle-finance-account-mappings"));
    expect(screen.queryByText("Mapping scope")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save mappings" })).toBeNull();

    await user.click(screen.getByTestId("button-toggle-finance-account-mappings"));
    expect(screen.getByText("Mapping scope")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save mappings" })).toBeTruthy();

    expect(screen.queryByText("No posting review events.")).toBeNull();
    await user.click(screen.getByTestId("button-toggle-posting-review"));
    expect(screen.getByText("No posting review events.")).toBeTruthy();
    await user.click(screen.getByTestId("button-toggle-posting-review"));
    expect(screen.queryByText("No posting review events.")).toBeNull();
    await user.click(screen.getByTestId("button-toggle-posting-review"));
    expect(screen.getByText("No posting review events.")).toBeTruthy();

    await screen.findByTestId("button-toggle-pos-accounting-readiness");
    expect(screen.queryByTestId("pos-accounting-readiness-details")).toBeNull();
    await user.click(screen.getByTestId("button-toggle-pos-accounting-readiness"));
    expect(screen.getByTestId("pos-accounting-readiness-details")).toBeTruthy();

    page.unmount();
    renderWithQuery(<ChartOfAccounts />);
    await screen.findByTestId("button-toggle-pos-accounting-readiness");
    expect(screen.getByText("Mapping scope")).toBeTruthy();
    expect(screen.getByText("No posting review events.")).toBeTruthy();
    expect(screen.getByTestId("pos-accounting-readiness-details")).toBeTruthy();
  });

  it("edits a branch's mapping without replacing base or other branch mappings", async () => {
    const user = userEvent.setup();
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "ho-cash", code: "12000", new_code: "110101", name: "Head Office cash", type: "Assets", status: "Active", branch: "Head Office" },
      { id: "ck-cash", code: "12000-RF", new_code: "110102", name: "Riffa cash", type: "Assets", status: "Active", branch: "Riffa" },
      { id: "hoora-cash", code: "12000-HOORA", new_code: "110103", name: "Hoora cash", type: "Assets", status: "Active", branch: "Hoora" },
      { id: "shared-petty", code: "12020", new_code: "110201", name: "Shared petty cash", type: "Assets", status: "Active", branch: "All Branches" },
      { id: "riffa-fixed", code: "15000", new_code: "160101", name: "Fixed Assets", type: "Assets", classification: "Fixed Assets", status: "Active", branch: "Riffa" },
    ] as any);
    vi.mocked(api.accounts.classifications).mockResolvedValue({});
    vi.mocked(api.config.branches).mockResolvedValue(["Riffa", "Hoora"] as any);
    vi.mocked(api.finance.accountMappings).mockResolvedValue({
      pettyCash: "shared-petty",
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
    await screen.findByRole("button", { name: "View account activity and linked goods receipt notes for Riffa cash" });
    await user.click(screen.getByTestId("button-toggle-finance-account-mappings"));
    await user.selectOptions(screen.getByLabelText("Mapping scope"), "Riffa");
    const petty = screen.getByTestId("select-mapping-pettyCash");
    expect(petty.textContent).toContain("110201 — Shared petty cash");
    await user.click(petty);
    expect(await screen.findByRole("option", { name: "110201 — Shared petty cash" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "12000 — Head Office cash" })).toBeNull();
    await user.click(screen.getByRole("option", { name: "110102 — Riffa cash" }));
    const fixedAssets = screen.getByLabelText(/Fixed assets/);
    await user.click(fixedAssets);
    expect(screen.queryByRole("option", { name: "110102 — Riffa cash" })).toBeNull();
    expect(await screen.findByRole("option", { name: "160101 — Fixed Assets" })).toBeTruthy();
    await user.click(screen.getByRole("option", { name: "160101 — Fixed Assets" }));
    expect(screen.getByText("Fuel")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save mappings" }));
    await waitFor(() => expect(vi.mocked(api.finance.updateAccountMappings).mock.calls[0]?.[0]).toEqual({
      pettyCash: "shared-petty",
      branchMappings: {
        Hoora: { pettyCash: "hoora-cash" },
        Riffa: { pettyCash: "ck-cash", fixedAssets: "riffa-fixed" },
      },
    }));
  });

  it("shows the four-level hierarchy with account codes and expands level by level", async () => {
    const user = userEvent.setup();
    const group = (id: string, name: string, level: number, code: string, parent?: string) => ({
      id, code: `G-${code}`, new_code: code, name, type: "Assets", status: "Active", branch: "All Branches",
      is_group_account: true, hierarchy_level: level, parent_id: parent ?? null, display_order: Number(code), balance: 0,
    });
    vi.mocked(api.accounts.list).mockResolvedValue([
      group("l1", "Assets", 1, "100000"),
      group("l2", "Current Assets", 2, "120000", "l1"),
      group("l3", "Cash in Hand", 3, "120100", "l2"),
      { id: "l4", code: "12000", new_code: "120101", name: "Main Cash", type: "Assets", classification: "Current Assets",
        status: "Active", branch: "All Branches", is_group_account: false, hierarchy_level: 4, parent_id: "l3", balance: 25 },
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

    renderWithQuery(<ChartOfAccounts />);
    const toolbarDescription = await screen.findByText(/Class \(L1\) → Group \(L2\) → Account Head \(L3\) → Posting account \(L4\)/);
    const treeToolbar = toolbarDescription.parentElement?.parentElement;
    expect(treeToolbar?.className).toContain("flex");
    expect(treeToolbar?.querySelector('[data-testid="button-expand-all"]')).toBeTruthy();
    expect(treeToolbar?.querySelector('[data-testid="button-collapse-all"]')).toBeTruthy();
    expect(treeToolbar?.querySelector('[data-testid="button-column-chooser"]')).toBeTruthy();
    expect(treeToolbar?.textContent).toMatch(/\d+ rows?/);
    await user.click(await screen.findByRole("button", { name: "Expand Assets" }));
    await user.click(await screen.findByRole("button", { name: "Expand Current Assets" }));
    await user.click(await screen.findByRole("button", { name: "Expand Cash in Hand" }));
    await screen.findByRole("button", { name: "View account activity and linked goods receipt notes for Main Cash" });
    for (const label of ["L1 · Class", "L2 · Group", "L3 · Account Head", "L4 · Posting"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("120101")).toBeTruthy();
    expect(screen.queryByText("12000")).toBeNull();
    expect(screen.queryByText("Client Current Code")).toBeNull();
    // Group balances roll up the posting accounts below them.
    expect(screen.getAllByText("BHD 25.000").length).toBe(4);
  });
});
