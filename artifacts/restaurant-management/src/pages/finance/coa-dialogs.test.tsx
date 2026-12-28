import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { AccountHistoryDialog } from "./coa-dialogs";

vi.mock("@/lib/api", () => ({
  api: {
    accounts: {
      audit: vi.fn(),
    },
  },
}));

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("Account history dates", () => {
  it("renders camel-cased audit timestamps and actor names, with a safe fallback for invalid dates", async () => {
    vi.mocked(api.accounts.audit).mockResolvedValue([
      {
        id: "audit-valid",
        action: "Created",
        createdAt: "2026-12-28T12:30:00.000Z",
        actorName: "Finance Admin",
        changes: {},
      },
      {
        id: "audit-invalid",
        action: "Updated",
        created_at: "not-a-date",
        actor_name: "Legacy Admin",
        changes: {},
      },
    ] as any);

    renderWithQuery(
      <AccountHistoryDialog
        account={{ id: "account-1", code: "420825", name: "Corporate Income Tax Expense" }}
        accounts={[]}
        onClose={() => undefined}
      />,
    );

    const formattedDate = new Date("2026-12-28T12:30:00.000Z").toLocaleString();
    expect(await screen.findByText(`${formattedDate} · Finance Admin`)).toBeTruthy();
    expect(screen.getByText("Date unavailable · Legacy Admin")).toBeTruthy();
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
  });
});
