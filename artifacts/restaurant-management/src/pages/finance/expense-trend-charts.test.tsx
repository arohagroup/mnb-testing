import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { GridApi } from "ag-grid-community";
import { DataTable } from "@/components/ui/data-table";
import { useGridFilteredRows } from "@/hooks/use-grid-filtered-rows";
import { MonthlyTrendChart } from "@/components/finance/monthly-trend-chart";
import Expenses from "./expenses";
import PettyCash from "./petty-cash";

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  BarChart: ({ data }: { data: unknown }) => <output data-testid="chart">{JSON.stringify(data)}</output>,
  Bar: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null, CartesianGrid: () => null,
}));

vi.mock("@/lib/api", () => ({
  api: {
    expenses: { list: async () => [
      { id: "1", no: "EXP-1", date: "2026-11-02", amount: "10", category: "Rent", approvalStatus: "Approved", supplier: "Alpha" },
      { id: "2", no: "EXP-2", date: "2026-12-03", amount: "20", category: "Utilities", approvalStatus: "Pending", supplier: "Beta" },
      { id: "3", no: "EXP-3", date: "2026-12-04", amount: "99", category: "Rent", approvalStatus: "Cancelled", supplier: "Alpha" },
    ] },
    pettyCash: {
      list: async () => [
        { id: "1", no: "PC-1", date: "2026-11-05", amount: "5", status: "Posted" },
        { id: "2", no: "PC-2", date: "2026-12-06", amount: "7", status: "Draft" },
      ],
      config: async () => ({ vatRegistered: false, vatRate: 0 }),
    },
    config: { branches: async () => [] },
    accounts: { list: async () => [] },
    finance: { bankAccounts: async () => [], accountMappings: async () => ({}) },
  },
}));

const show = (ui: ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>,
);
const chart = () => JSON.parse(screen.getByTestId("chart").textContent ?? "[]");
const month = (name: string, amount: number, year = 2026) => ({ name, period: `${name} ${year}`, amount });

describe("expense and petty cash trend charts", () => {
  it("follows the Expenses search and category filters and excludes cancelled expenses", async () => {
    const user = userEvent.setup();
    show(<Expenses />);
    await waitFor(() => expect(chart()).toEqual([month("Nov", 10), month("Dec", 20)]));
    await user.click(screen.getByRole("button", { name: /^Rent \(/ }));
    expect(chart()).toEqual([month("Nov", 10)]);
    await user.click(screen.getByRole("button", { name: /^All \(/ }));
    await user.type(screen.getByPlaceholderText("Search expenses…"), "Beta");
    expect(chart()).toEqual([month("Dec", 20)]);
  });

  it("follows the Petty Cash status filter", async () => {
    const user = userEvent.setup();
    show(<PettyCash />);
    await waitFor(() => expect(chart()).toEqual([month("Nov", 5), month("Dec", 7)]));
    await user.click(screen.getByRole("button", { name: "Posted" }));
    expect(chart()).toEqual([month("Nov", 5)]);
  });

  it("adds the year to month names when the chart crosses a year end", () => {
    show(<MonthlyTrendChart title="Trend" rows={[{ date: "2027-01-04", amount: 2 }, { date: "2026-12-30", amount: 1 }]} />);
    expect(chart()).toEqual([
      { name: "Dec 2026", period: "Dec 2026", amount: 1 },
      { name: "Jan 2027", period: "Jan 2027", amount: 2 },
    ]);
  });

  it("applies the grid date filter, even to rows inside a collapsed group", async () => {
    const user = userEvent.setup();
    const rows = [{ id: "a", group: "G", date: "2026-11-02" }, { id: "b", group: "G", date: "2026-12-03" }];
    let grid!: GridApi;
    function Harness() {
      const { filteredRows, onGridApiReady } = useGridFilteredRows(rows);
      return <>
        <output data-testid="ids">{filteredRows.map(r => r.id).join()}</output>
        <DataTable data={rows} groupBy="group" getRowId={r => r.id}
          columns={[{ field: "date", headerName: "Date", dataType: "date", filterable: true }]}
          onGridApiReady={api => { grid = api; onGridApiReady(api); }} />
      </>;
    }
    show(<Harness />);
    await waitFor(() => expect(grid).toBeTruthy());
    await user.click(screen.getByRole("button", { name: /Collapse all/ }));
    await act(async () => { grid.setFilterModel({ date: { filterType: "date", type: "greaterThan", dateFrom: "2026-11-30" } }); });
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("b"));
    await act(async () => { grid.setFilterModel(null); });
    await waitFor(() => expect(screen.getByTestId("ids").textContent).toBe("a,b"));
  });
});
