import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import JournalRegister from "./journal-register";

vi.mock("@/lib/api", () => ({
  api: {
    finance: { journalRegister: vi.fn() },
    accounts: { list: vi.fn() },
  },
}));

describe("Journal Register account display", () => {
  beforeEach(() => {
    vi.mocked(api.finance.journalRegister).mockResolvedValue([{
      id: "journal-1",
      no: "JV-2026-005",
      date: "2026-11-04",
      voucher_type: "JV",
      description: "Staff flat rent",
      branch: "Head Office",
      status: "Posted",
      lines: [
        {
          accountId: "52f55e02-0651-45c5-97a5-6d935ca724f9",
          debit: 1000,
          credit: 0,
        },
        {
          accountId: "cash-account-id",
          debit: 0,
          credit: 1000,
        },
      ],
    }] as any);
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "52f55e02-0651-45c5-97a5-6d935ca724f9", code: "16350", new_code: "610101", name: "Staff Flat rent" },
      { id: "cash-account-id", code: "11000", new_code: "110101", name: "Cash on Hand" },
    ] as any);
  });

  it("shows the chart code and account name instead of the internal UUID", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <JournalRegister />
      </QueryClientProvider>,
    );

    const voucher = await screen.findByText("JV-2026-005");
    fireEvent.click(voucher.closest('[role="row"]')!);

    expect(await screen.findByText("610101 — Staff Flat rent")).toBeTruthy();
    expect(screen.getByText("110101 — Cash on Hand")).toBeTruthy();
    expect(screen.queryByText("16350 — Staff Flat rent")).toBeNull();
    expect(screen.queryByText("11000 — Cash on Hand")).toBeNull();
    expect(screen.queryByText("52f55e02-0651-45c5-97a5-6d935ca724f9")).toBeNull();
    const lineRows = within(screen.getAllByRole("grid")[1]).getAllByRole("row");
    expect(lineRows[1].textContent).toContain("Staff flat rent");
    expect(lineRows[1].textContent).toContain("Head Office");
    expect(lineRows[2].textContent).toContain("Staff flat rent");
    expect(lineRows[2].textContent).toContain("Head Office");
  });

  it("resolves a repeated legacy account code using the journal branch", async () => {
    vi.mocked(api.finance.journalRegister).mockResolvedValue([{
      id: "journal-branch-code",
      no: "JV-2026-006",
      date: "2026-11-05",
      voucher_type: "JV",
      description: "Petty cash test",
      branch: "Hoora",
      status: "Posted",
      lines: [{ accountId: "12000", debit: 10, credit: 0 }],
    }] as any);
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "budaiya-cash", code: "12000", new_code: "110201", name: "Petty Cash — Budaiya", branch: "Budaiya" },
      { id: "hoora-cash", code: "12000", new_code: "110202", name: "Petty Cash — Hoora", branch: "Hoora" },
    ] as any);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <JournalRegister />
      </QueryClientProvider>,
    );

    fireEvent.click((await screen.findByText("JV-2026-006")).closest('[role="row"]')!);
    expect(await screen.findByText("110202 — Petty Cash — Hoora")).toBeTruthy();
    expect(screen.queryByText("110201 — Petty Cash — Budaiya")).toBeNull();
    expect(screen.queryByText("12000 — Petty Cash — Hoora")).toBeNull();
  });

  it("shows the source expense description instead of the generated journal description", async () => {
    vi.mocked(api.finance.journalRegister).mockResolvedValue([{
      id: "expense-journal",
      no: "AUTO-EXPENSE-002",
      date: "2026-10-31",
      voucher_type: "JV",
      description: "Expense EXP-2026-002",
      source_description: "October Electricity Retest",
      branch: "Hoora",
      status: "Posted",
      lines: [{ accountId: "utilities-account", debit: 100, credit: 0 }],
    }] as any);
    vi.mocked(api.accounts.list).mockResolvedValue([
      { id: "utilities-account", code: "16100", name: "Utilities" },
    ] as any);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <JournalRegister />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("October Electricity Retest")).toBeTruthy();
    expect(screen.queryByText("Expense EXP-2026-002")).toBeNull();
    fireEvent.click(screen.getByText("AUTO-EXPENSE-002").closest('[role="row"]')!);
    const lineRows = within(await screen.findByRole("grid", { name: "Lines for AUTO-EXPENSE-002" })).getAllByRole("row");
    expect(lineRows[1].textContent).toContain("October Electricity Retest");
    expect(lineRows[1].textContent).toContain("Hoora");
  });
});
