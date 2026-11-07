import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import CashierAdjustment from "./cashier-adjustment";

vi.mock("@/lib/api", () => ({
  api: {
    accounts: { list: vi.fn() },
    config: { branches: vi.fn() },
    cashierAdjustments: { list: vi.fn(), create: vi.fn(), update: vi.fn(), submit: vi.fn(), post: vi.fn(), reverse: vi.fn() },
  },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/finance-query-sync", () => ({
  broadcastFinancePostingUpdate: vi.fn(),
  refreshFinancePostingQueries: vi.fn(async () => undefined),
}));

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("Cashier adjustment account selection", () => {
  afterEach(() => vi.clearAllMocks());

  it("offers branch and shared posting accounts and submits a shared account without a branch copy", async () => {
    const user = userEvent.setup();
    vi.mocked(api.cashierAdjustments.list).mockResolvedValue([]);
    vi.mocked(api.cashierAdjustments.create).mockResolvedValue({ id: "adjustment-1" } as any);
    vi.mocked(api.cashierAdjustments.post).mockResolvedValue({ status: "Posted" } as any);
    vi.mocked(api.config.branches).mockResolvedValue(["Hoora", "Riffa"] as any);
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "hoora-cash", code: "12000", name: "Cash in Hand", branch: "Hoora", status: "Active", is_group_account: false },
      { id: "hoora-overage", code: "42000", name: "Cash Overage", branch: "Hoora", status: "Active", is_group_account: false },
      { id: "shared-cash", code: "12010", name: "Shared Cash", branch: "All Branches", status: "Active", is_group_account: false },
      { id: "hoora-group", code: "10000", name: "Assets", branch: "Hoora", status: "Active", is_group_account: true },
      { id: "hoora-inactive", code: "43000", name: "Inactive Account", branch: "Hoora", status: "Inactive", is_group_account: false },
      { id: "riffa-cash", code: "12000", name: "Cash in Hand", branch: "Riffa", status: "Active", is_group_account: false },
    ] as any);

    renderWithQuery(<CashierAdjustment />);
    await user.click(await screen.findByRole("button", { name: "New Adjustment" }));

    await user.selectOptions(screen.getByLabelText("Branch *"), "Hoora");
    const debit = screen.getByLabelText("Debit Account *") as HTMLSelectElement;
    const credit = screen.getByLabelText("Credit Account *") as HTMLSelectElement;
    expect(Array.from(debit.options).map(option => option.value)).toEqual(["", "hoora-cash", "hoora-overage", "shared-cash"]);
    expect(Array.from(credit.options).map(option => option.value)).toEqual(["", "hoora-cash", "hoora-overage", "shared-cash"]);

    await user.selectOptions(debit, "shared-cash");
    await user.selectOptions(credit, "hoora-overage");
    fireEvent.change(screen.getByLabelText("Date *"), { target: { value: "2026-11-05" } });
    await user.type(screen.getByLabelText("Cashier *"), "Test Cashier");
    await user.type(screen.getByLabelText("Received Amount (BHD) *"), "100.000");
    await user.type(screen.getByLabelText("Actual Amount (BHD) *"), "97.000");
    await user.click(screen.getByRole("button", { name: "Save Draft" }));

    await waitFor(() => {
      expect(vi.mocked(api.cashierAdjustments.create).mock.calls[0]?.[0]).toMatchObject({
        branch: "Hoora",
        debitAccountId: "shared-cash",
        creditAccountId: "hoora-overage",
        expectedCash: 100,
        actualCash: 97,
      });
    });
    expect(api.cashierAdjustments.post).not.toHaveBeenCalled();
  });

  it("requires a separate confirmation to post an approved adjustment", async () => {
    const user = userEvent.setup();
    vi.mocked(api.cashierAdjustments.list).mockResolvedValue([{
      id: "approved-adjustment",
      no: "CA-2026-010",
      date: "2026-11-05",
      branch: "Hoora",
      cashier: "Test Cashier",
      shift: "Morning",
      expected_cash: "100.000",
      actual_cash: "97.000",
      type: "Short",
      status: "Approved",
    }] as any);
    vi.mocked(api.cashierAdjustments.post).mockResolvedValue({ status: "Posted" } as any);
    vi.mocked(api.config.branches).mockResolvedValue(["Hoora"] as any);
    vi.mocked(api.accounts.list).mockResolvedValue([]);
    renderWithQuery(<CashierAdjustment />);

    await user.click(await screen.findByRole("button", { name: "Post" }));
    expect(api.cashierAdjustments.post).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm Post" }));
    await waitFor(() => expect(vi.mocked(api.cashierAdjustments.post).mock.calls[0]?.[0]).toBe("approved-adjustment"));
  });

  it("creates a reversal draft only after a reason is provided", async () => {
    const user = userEvent.setup();
    vi.mocked(api.cashierAdjustments.list).mockResolvedValue([{
      id: "posted-adjustment",
      no: "CA-2026-011",
      date: "2026-11-05",
      branch: "Hoora",
      cashier: "Test Cashier",
      shift: "Morning",
      expected_cash: "100.000",
      actual_cash: "97.000",
      type: "Short",
      status: "Posted",
    }] as any);
    vi.mocked(api.cashierAdjustments.reverse).mockResolvedValue({ no: "JV-2026-101" } as any);
    vi.mocked(api.config.branches).mockResolvedValue(["Hoora"] as any);
    vi.mocked(api.accounts.list).mockResolvedValue([]);
    renderWithQuery(<CashierAdjustment />);

    await user.click(await screen.findByRole("button", { name: "Revert" }));
    const createReversal = screen.getByRole("button", { name: "Create Reversal Draft" });
    expect((createReversal as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText("Reason *"), "Corrected till count");
    await user.click(createReversal);
    await waitFor(() => {
      expect(api.cashierAdjustments.reverse).toHaveBeenCalledWith("posted-adjustment", "Corrected till count");
    });
  });
});
