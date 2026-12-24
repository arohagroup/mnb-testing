import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VatReports from "./vat";

vi.mock("@/components/ui/data-table", () => ({ DataTable: () => null }));
vi.mock("@/lib/api", () => ({
  api: {
    finance: {
      vatReports: vi.fn(async () => ({
        company: { name: "Test Co", fiscalYear: "January - December" },
        output_lines: [
          { date: "2026-11-05", source: "POS", net_amount: 200, vat_amount: 20 },
          { date: "2026-10-05", source: "POS", net_amount: 100, vat_amount: 10 },
        ],
        input_lines: [],
      })),
    },
  },
}));

describe("VAT report", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T09:00:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("applies a quick period, compares it, and clears on manual edit", async () => {
    render(<QueryClientProvider client={new QueryClient()}><VatReports /></QueryClientProvider>);
    await screen.findByText("Period: All recorded transactions");
    const compare = screen.getByRole("checkbox") as HTMLInputElement;
    expect(compare.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Last Month" }));
    screen.getByText("Period: 01-Nov-2026 to 30-Nov-2026");
    fireEvent.click(compare);
    screen.getByText("Compared with: 01-Oct-2026 to 31-Oct-2026");
    const row = screen.getByRole("row", { name: /^Total Output VAT · VAT/ });
    expect(within(row).getAllByRole("cell").map(cell => cell.textContent))
      .toEqual(["20.000", "10.000", "10.000", "100.00%"]);

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-01" } });
    expect(screen.getByRole("button", { name: "Last Month" }).getAttribute("aria-pressed")).toBe("false");
    expect(compare.disabled).toBe(true);
    expect(screen.queryByText(/Compared with/)).toBeNull();
    screen.getByText("Period: 01-Oct-2026 to 30-Nov-2026");
  });
});
