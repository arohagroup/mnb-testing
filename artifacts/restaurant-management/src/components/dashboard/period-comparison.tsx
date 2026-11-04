import type { ExecutiveOverview } from "@workspace/api-client-react";
import { rangeDays, type DashboardDateRange } from "@/lib/dashboard-date-ranges";
import { count, dateLabel, money } from "@/lib/dashboard-metrics";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "./shared";

type Props = {
  data: ExecutiveOverview;
  comparisonRange: DashboardDateRange;
  comparisonLabel: string;
  customRange: boolean;
  rangeValid: boolean;
  loadingComparison: boolean;
  comparisonError: boolean;
  onRangeChange: (range: DashboardDateRange) => void;
  onResetRange: () => void;
  onRetry: () => void;
};

export function PeriodComparison({
  data,
  comparisonRange,
  comparisonLabel,
  customRange,
  rangeValid,
  loadingComparison,
  comparisonError,
  onRangeChange,
  onResetRange,
  onRetry,
}: Props) {
  const days = rangeValid ? rangeDays(comparisonRange) : 0;
  const items = [
    { label: "Revenue", value: data.comparison.summary.revenue, format: money },
    { label: "Orders", value: data.comparison.orders, format: (value: number) => count(value) },
    { label: "Gross profit", value: data.comparison.summary.grossProfit, format: money },
    { label: "Net profit", value: data.comparison.summary.netProfit, format: money },
  ];
  return <Panel title="Period Comparison" subtitle={`Showing ${comparisonLabel.toLowerCase()} only`}>
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
          From
          <Input
            aria-label="Comparison start date"
            type="date"
            value={comparisonRange.from}
            onChange={event => onRangeChange({ ...comparisonRange, from: event.target.value })}
            className="h-8 w-[145px] bg-white px-2 text-xs"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
          To
          <Input
            aria-label="Comparison end date"
            type="date"
            value={comparisonRange.to}
            onChange={event => onRangeChange({ ...comparisonRange, to: event.target.value })}
            className="h-8 w-[145px] bg-white px-2 text-xs"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {rangeValid && <p className="text-xs text-slate-500">
          Comparison · {dateLabel(comparisonRange.from)} – {dateLabel(comparisonRange.to)} · {days} day{days === 1 ? "" : "s"}
        </p>}
        {customRange && (
          <Button type="button" variant="outline" size="sm" onClick={onResetRange} className="h-8 gap-1.5 px-2.5 text-xs">
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Use previous period
          </Button>
        )}
      </div>
    </div>
    {!rangeValid ? (
      <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        Choose a valid comparison date range with the start date on or before the end date.
      </p>
    ) : comparisonError ? (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
        <span>Could not load this comparison range.</span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry} className="h-7 border-rose-200 bg-white px-2.5 text-rose-800">
          Try again
        </Button>
      </div>
    ) : <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map(item => (
        <div key={item.label} className="min-h-[100px] rounded-lg border border-slate-100 p-3" data-testid={`comparison-${item.label.toLowerCase().replace(/\s/g, "-")}`}>
          <p className="text-xs font-semibold text-slate-600">{item.label}</p>
          {loadingComparison ? (
            <div className="mt-3 h-6 w-28 animate-pulse rounded bg-slate-100" aria-label={`Loading ${item.label.toLowerCase()}`} />
          ) : (
            <p className="mt-2 text-lg font-bold tabular-nums text-slate-900">{item.format(item.value)}</p>
          )}
        </div>
      ))}
    </div>}
  </Panel>;
}
