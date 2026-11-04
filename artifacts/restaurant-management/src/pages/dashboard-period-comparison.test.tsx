import { fireEvent, render, screen } from "@testing-library/react";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { describe, expect, it, vi } from "vitest";
import type { DashboardDateRange } from "@/lib/dashboard-date-ranges";
import { PeriodComparison } from "@/components/dashboard/period-comparison";

const data = {
  range: { from: "2026-10-29", to: "2026-11-04" },
  summary: { revenue: 99, grossProfit: 88, netProfit: 77 },
  periodOrders: 66,
  comparison: {
    range: { from: "2026-10-22", to: "2026-10-28" },
    summary: { revenue: 12, grossProfit: 8, netProfit: 5 },
    orders: 4,
  },
} as unknown as ExecutiveOverview;

describe("executive dashboard period comparison", () => {
  const comparisonRange: DashboardDateRange = { from: "2026-10-22", to: "2026-10-28" };

  it("shows only the selected comparison-period metrics", () => {
    render(
      <PeriodComparison
        data={data}
        comparisonRange={comparisonRange}
        comparisonLabel="Previous 7 days"
        customRange={false}
        rangeValid
        loadingComparison={false}
        comparisonError={false}
        onRangeChange={() => undefined}
        onResetRange={() => undefined}
        onRetry={() => undefined}
      />,
    );

    expect(screen.getByTestId("comparison-revenue").textContent).toContain("12.000");
    expect(screen.getByTestId("comparison-orders").textContent).toContain("4");
    expect(screen.getByTestId("comparison-gross-profit").textContent).toContain("8.000");
    expect(screen.getByTestId("comparison-net-profit").textContent).toContain("5.000");
    expect(screen.queryByText("Current")).toBeNull();
    expect(screen.queryByText("99.000")).toBeNull();
    expect(screen.queryByText("66")).toBeNull();
  });

  it("changes only the comparison date range and allows resetting to the previous period", () => {
    const onRangeChange = vi.fn();
    const onResetRange = vi.fn();
    render(
      <PeriodComparison
        data={data}
        comparisonRange={comparisonRange}
        comparisonLabel="Custom comparison"
        customRange
        rangeValid
        loadingComparison={false}
        comparisonError={false}
        onRangeChange={onRangeChange}
        onResetRange={onResetRange}
        onRetry={() => undefined}
      />,
    );

    fireEvent.change(screen.getByLabelText("Comparison start date"), { target: { value: "2026-10-20" } });
    expect(onRangeChange).toHaveBeenCalledWith({ from: "2026-10-20", to: "2026-10-28" });
    fireEvent.click(screen.getByRole("button", { name: "Use previous period" }));
    expect(onResetRange).toHaveBeenCalledOnce();
  });
});
