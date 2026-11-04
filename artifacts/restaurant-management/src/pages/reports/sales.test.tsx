import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bahrainToday } from "@/lib/dashboard-date-ranges";
import { LocationProvider } from "@/context/location-context";
import SalesReports from "./sales";

const mocks = vi.hoisted(() => ({
  salesTotals: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: { paymentReports: { salesTotals: mocks.salesTotals } },
}));

vi.mock("@/context/auth-context", () => ({
  useStaffAuth: () => ({
    staff: {
      role: "Super Admin",
      branch: "All Branches",
      outlets: ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"],
    },
  }),
}));

vi.mock("recharts", () => ({
  BarChart: () => null,
  Bar: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  ResponsiveContainer: () => null,
  LineChart: () => null,
  Line: () => null,
}));

const REPORT_START = "2026-11-03";

function mount() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LocationProvider>
        <SalesReports />
      </LocationProvider>
    </QueryClientProvider>,
  );
}

describe("Sales Reports retained history window", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.salesTotals.mockResolvedValue({
      paymentTotals: [],
      unrecordedOrderCount: 0,
      unrecordedAmount: 0,
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      json: async () => ({
        summary: { totalOrders: 1, totalRevenue: 13.8, avgOrderValue: 13.8, completed: 1 },
        daily: [],
        topItems: [],
        byBranch: [],
        byStatus: [],
      }),
    }));
  });

  it("defaults to the retained POS sale and prevents selecting an earlier date", async () => {
    mount();

    const from = screen.getByLabelText("From date") as HTMLInputElement;
    const to = screen.getByLabelText("To date") as HTMLInputElement;
    expect(from.value).toBe(REPORT_START);
    expect(from.min).toBe(REPORT_START);
    expect(to.min).toBe(REPORT_START);

    await waitFor(() => {
      expect(mocks.salesTotals).toHaveBeenCalledWith(REPORT_START, bahrainToday(), "all");
      expect(screen.getByText("Total Orders").parentElement?.textContent).toContain("1");
    });
  });

  it("filters sales and tender totals by the selected location", async () => {
    mount();

    fireEvent.change(screen.getByLabelText("Filter sales report by location"), {
      target: { value: "Hoora" },
    });

    await waitFor(() => {
      expect(mocks.salesTotals).toHaveBeenLastCalledWith(REPORT_START, bahrainToday(), "Hoora");
      expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("location=Hoora"));
    });
  });
});
