import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { PostedCashBankLedger } from "./posted-cash-bank-ledger";
import { api } from "@/lib/api";

vi.mock("@/lib/api", () => ({ api: { finance: { generalLedger: vi.fn(), accountMappings: vi.fn() } } }));
beforeEach(() => { vi.resetAllMocks(); });
function show() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <PostedCashBankLedger />
  </QueryClientProvider>);
}
it("shows POS posted cash and card balances from the general ledger, not bank statements", async () => {
  vi.mocked(api.finance.accountMappings).mockResolvedValue({
    branchMappings: { Hoora: { paymentMethodAccounts: { cash: "cash", card: "card" } } },
  });
  vi.mocked(api.finance.generalLedger).mockResolvedValue({
    accounts: [
      { id: "cash", code: "100", name: "Cash", branch: "Hoora", closing_balance: 4 },
      { id: "card", code: "101", name: "Card clearing", branch: "Hoora", closing_balance: 7 },
      { id: "sales", code: "400", name: "Sales", branch: "Hoora", closing_balance: -10 },
    ],
    lines: [
      { id: "l1", account_id: "cash", date: "2026-10-23", voucher: "AUTO-1", reference_no: "POS-1",
        branch: "Hoora", description: "POS cash", debit: 4, credit: 0, balance: 4 },
      { id: "l2", account_id: "card", date: "2026-10-23", voucher: "AUTO-1", reference_no: "POS-1",
        branch: "Hoora", description: "POS card", debit: 7, credit: 0, balance: 7 },
    ],
  } as any);
  show();
  expect(await screen.findByText("POS cash")).toBeTruthy();
  expect(screen.getByText("POS-1")).toBeTruthy();
  expect(screen.queryByText("POS card")).toBeNull();
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(screen.getByRole("option", { name: "100 — Cash" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "101 — Card clearing" })).toBeTruthy();
  expect(screen.getAllByRole("option").every(option => !option.textContent?.includes("Hoora"))).toBe(true);
  await userEvent.selectOptions(screen.getByRole("combobox"), "card");
  expect(screen.getByText("POS card")).toBeTruthy();
  expect(screen.queryByText("POS cash")).toBeNull();
});
it("does not turn a failed mapping read into a zero balance", async () => {
  vi.mocked(api.finance.generalLedger).mockResolvedValue({ accounts: [], lines: [] } as any);
  vi.mocked(api.finance.accountMappings).mockRejectedValue(new Error("Failed"));
  show();
  expect((await screen.findByRole("alert")).textContent).toContain("No balances have been substituted");
  expect(screen.queryByText("BHD 0.000")).toBeNull();
});
