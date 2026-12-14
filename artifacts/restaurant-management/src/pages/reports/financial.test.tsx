import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocationProvider, LOCATION_NAMES } from "@/context/location-context";
import FinancialReports from "./financial";

vi.mock("@/context/auth-context", () => ({
  useStaffAuth: () => ({
    staff: {
      role: "Super Admin",
      branch: "All Branches",
      outlets: [...LOCATION_NAMES],
    },
  }),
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
    ResponsiveContainer: ({ children }: { children?: any }) => createElement("div", null, children),
  };
});

const reportData = {
  pnl: { revenue: 12, totalSpend: 5, grossProfit: 9, grossMargin: 75 },
  journals: { totalEntries: 1, posted: 1, approved: 0, draft: 0 },
  recentJournals: [{
    id: "journal-1",
    no: "AUTO-001",
    description: "POS order ORD-00001",
    branch: "Hoora",
    accountSummary: "1000 Cash, 4000 Sales",
    debit: 12,
    credit: 12,
    status: "Posted",
    date: "2026-11-04",
  }],
  invoices: { total: 1, vatCollected: 0.6, unpaidTotal: 0 },
  purchases: { totalSpend: 4, vatPaid: 0.2, totalPos: 1, paidPos: 1 },
  cash: { closingCount: 0, totalSales: 0, cashSales: 0, cardSales: 0 },
};

function renderReport() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LocationProvider><FinancialReports /></LocationProvider>
    </QueryClientProvider>,
  );
}

describe("Financial Reports", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("filters by location and displays recent journal account and amount details", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      json: async () => reportData,
    }));
    vi.stubGlobal("fetch", fetchMock);
    renderReport();

    expect(await screen.findByText("AUTO-001")).toBeTruthy();
    expect(screen.getByText("1000 Cash, 4000 Sales")).toBeTruthy();
    expect(screen.getAllByText("BHD 12.000")).toHaveLength(2);

    fireEvent.change(screen.getByRole("combobox", { name: "Filter financial report by location" }), {
      target: { value: "Hoora" },
    });
    await waitFor(() => {
      const requestedUrl = String(fetchMock.mock.calls.at(-1)?.[0]);
      expect(requestedUrl).toContain("location=Hoora");
    });
  });
});
