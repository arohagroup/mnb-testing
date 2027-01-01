import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import JournalEntries from "./journal-entries";

vi.mock("@/lib/api", () => ({
  api: {
    accounts: { list: vi.fn() },
    config: { branches: vi.fn() },
    finance: { journalApprovals: vi.fn() },
    journalEntries: { list: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/context/auth-context", () => ({
  useStaffAuth: () => ({ staff: { role: "Super Admin" } }),
  useOptionalStaffAuth: () => null,
}));

describe("Editing an imported journal entry", () => {
  it("changes and removes only the chosen line when saved lines have no id", async () => {
    const user = userEvent.setup();
    const line = (debit: number, credit: number, description: string) =>
      ({ accountId: "a1", debit, credit, description, branch: "Seef" });
    vi.mocked(api.accounts.list).mockResolvedValue([]);
    vi.mocked(api.config.branches).mockResolvedValue(["Seef"] as any);
    vi.mocked(api.finance.journalApprovals).mockResolvedValue([] as any);
    vi.mocked(api.journalEntries.list).mockResolvedValue({ entries: [{
      id: "je1", no: "JV2026-12-041", date: "2026-12-18", branch: "Seef", voucher_type: "JV",
      reference_no: "IMP", description: "Imported", status: "Draft",
      lines: [line(10, 0, "first"), line(20, 0, "second"), line(0, 30, "third")],
    }], totalCount: 1 } as any);
    vi.mocked(api.journalEntries.update).mockResolvedValue({} as any);

    render(<QueryClientProvider client={new QueryClient()}><JournalEntries /></QueryClientProvider>);
    await user.click(await screen.findByRole("button", { name: "Edit JV2026-12-041" }));
    const amounts = () => screen.getAllByPlaceholderText("0.000").map(input => (input as HTMLInputElement).value);
    expect(amounts()).toEqual(["10", "0", "20", "0", "0", "30"]);

    await user.clear(screen.getAllByPlaceholderText("0.000")[0]);
    await user.type(screen.getAllByPlaceholderText("0.000")[0], "15");
    expect(amounts()).toEqual(["15", "0", "20", "0", "0", "30"]);

    const remove = document.querySelectorAll("tbody button.text-destructive");
    await user.click(remove[1] as HTMLElement);
    expect(amounts()).toEqual(["15", "0", "0", "30"]);
  });
});
