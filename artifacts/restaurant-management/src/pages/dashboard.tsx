import { useEffect, useMemo, useState } from "react";
import { getGetExecutiveOverviewQueryKey, useGetExecutiveOverview } from "@workspace/api-client-react";
import type { GetExecutiveOverviewParams } from "@workspace/api-client-react";
import { CircleAlert, Info } from "lucide-react";
import { comparisonLabel, periodRange, priorEquivalentRange, type DashboardDateRange } from "@/lib/dashboard-date-ranges";
import { dateLabel, validRange } from "@/lib/dashboard-metrics";
import { LOCATION_NAMES, useLocationContext } from "@/context/location-context";
import { Button } from "@/components/ui/button";
import { DashboardFilters } from "@/components/dashboard/filters";
import { KpiRow } from "@/components/dashboard/kpi-row";
import { RevenueTrend } from "@/components/dashboard/revenue-trend";
import { PeriodComparison } from "@/components/dashboard/period-comparison";
import { PnlChart } from "@/components/dashboard/pnl-chart";
import { LocationPerformance } from "@/components/dashboard/location-performance";
import { PositionPanel } from "@/components/dashboard/position-panel";
import { AttentionPanel } from "@/components/dashboard/attention-panel";
import { WorkforcePanel } from "@/components/dashboard/workforce-panel";
import { FloorStatus } from "@/components/dashboard/floor-status";
import { QuickSummary } from "@/components/dashboard/quick-summary";
import "./dashboard.css";

const safeError = (error: unknown) => error instanceof Error ? error.message : "The overview could not be loaded.";
const POSTING_REVIEWS_VISIBILITY_KEY = "executive-dashboard:show-posting-reviews";
type OverviewPreset = "today" | "7d" | "30d" | "custom";

export default function Dashboard() {
  const { selectedLocation, setSelectedLocation } = useLocationContext();
  const [preset, setPreset] = useState<OverviewPreset>("7d");
  const [range, setRange] = useState<DashboardDateRange>(() => periodRange("7d"));
  const [customComparisonRange, setCustomComparisonRange] = useState<DashboardDateRange | null>(null);
  const [location, setLocation] = useState<string>(selectedLocation);
  const [showPostingReviews, setShowPostingReviews] = useState(() => {
    try {
      return window.localStorage.getItem(POSTING_REVIEWS_VISIBILITY_KEY) === "true";
    } catch {
      return false;
    }
  });
  const branches = [...LOCATION_NAMES];
  useEffect(() => {
    setLocation(selectedLocation);
    setCustomComparisonRange(null);
  }, [selectedLocation]);
  useEffect(() => {
    try {
      window.localStorage.setItem(POSTING_REVIEWS_VISIBILITY_KEY, String(showPostingReviews));
    } catch {
      // The visibility choice still works for this session if storage is unavailable.
    }
  }, [showPostingReviews]);

  const currentValid = validRange(range);
  const filtersValid = currentValid;
  const safeRange = currentValid ? range : periodRange("7d");
  const defaultComparisonRange = priorEquivalentRange(preset, safeRange);
  const selectedComparisonRange = customComparisonRange ?? defaultComparisonRange;
  const comparisonValid = validRange(selectedComparisonRange);
  const safeComparisonRange = comparisonValid ? selectedComparisonRange : defaultComparisonRange;
  const compareText = comparisonLabel(preset, false);
  const periodComparisonLabel = customComparisonRange ? "Custom date range" : compareText;

  const params = useMemo<GetExecutiveOverviewParams>(() => ({
    location,
    from: safeRange.from,
    to: safeRange.to,
    compareFrom: defaultComparisonRange.from,
    compareTo: defaultComparisonRange.to,
    granularity: "day",
  }), [location, safeRange.from, safeRange.to, defaultComparisonRange.from, defaultComparisonRange.to]);
  const { data, isLoading, isFetching, isError, error, refetch } = useGetExecutiveOverview(params, {
    query: {
      queryKey: getGetExecutiveOverviewQueryKey(params),
      refetchInterval: 60000,
      enabled: filtersValid,
      placeholderData: previousData => previousData?.range.from === safeRange.from
        && previousData.range.to === safeRange.to
        && previousData.location === location
        ? previousData
        : undefined,
    },
  });
  const customComparisonParams = useMemo<GetExecutiveOverviewParams>(() => ({
    ...params,
    compareFrom: safeComparisonRange.from,
    compareTo: safeComparisonRange.to,
  }), [params, safeComparisonRange.from, safeComparisonRange.to]);
  const customComparisonQuery = useGetExecutiveOverview(customComparisonParams, {
    query: {
      queryKey: getGetExecutiveOverviewQueryKey(customComparisonParams),
      enabled: filtersValid && comparisonValid && customComparisonRange !== null,
    },
  });
  const periodComparisonData = customComparisonRange
    ? customComparisonQuery.data ?? data
    : data;
  const comparisonResponseMatches = Boolean(
    periodComparisonData
    && periodComparisonData.range.from === safeRange.from
    && periodComparisonData.range.to === safeRange.to
    && periodComparisonData.comparison.range.from === safeComparisonRange.from
    && periodComparisonData.comparison.range.to === safeComparisonRange.to,
  );

  return <main className="exec-dashboard px-4 pb-5 pt-5 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-[1580px] space-y-4 sm:space-y-5">
      {filtersValid && data && <QuickSummary data={data} showPostingReviews={showPostingReviews} />}
      <DashboardFilters location={location} branches={branches} onLocation={v => { setLocation(v); setSelectedLocation(v as typeof selectedLocation); setCustomComparisonRange(null); }}
        preset={preset} range={range}
        onPreset={next => { setPreset(next); setRange(periodRange(next)); setCustomComparisonRange(null); }}
        onRangeChange={next => { setPreset("custom"); setRange(next); setCustomComparisonRange(null); }}
        fetching={isFetching} onRefresh={() => { if (filtersValid) void refetch(); }} />

      {filtersValid && isError && <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" /><div><p className="text-sm font-semibold text-rose-900">Overview data unavailable</p><p className="mt-1 text-xs text-rose-800">{safeError(error)}</p></div></div><Button variant="outline" size="sm" onClick={() => void refetch()} className="border-rose-200 bg-white text-rose-800">Try again</Button></div>}

      {!filtersValid ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Enter valid start and end dates for the selected period. The range must be in chronological order and no longer than ten years. Results are paused until the dates are corrected.</div> : isLoading && !data ? <LoadingDashboard /> : data ? <>
        {data.dataNotes.length > 0 && <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3"><Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" /><ul className="space-y-0.5 text-xs text-slate-700">{data.dataNotes.map(n => <li key={n}>{n}</li>)}</ul></div>}
        <p className="text-[11px] text-slate-500">Today's cards and floor status are live operations for {dateLabel(data.businessDate)}. Revenue, profit and comparisons below are posted results for {dateLabel(data.range.from)} to {dateLabel(data.range.to)}.</p>
        <KpiRow data={data} compareLabel={compareText} />
         <PeriodComparison
           data={periodComparisonData ?? data}
           comparisonRange={selectedComparisonRange}
           comparisonLabel={periodComparisonLabel}
           customRange={customComparisonRange !== null}
           rangeValid={comparisonValid}
           loadingComparison={customComparisonRange !== null && !comparisonResponseMatches && customComparisonQuery.isFetching}
           comparisonError={customComparisonRange !== null && customComparisonQuery.isError}
           onRangeChange={setCustomComparisonRange}
           onResetRange={() => setCustomComparisonRange(null)}
           onRetry={() => void customComparisonQuery.refetch()}
         />
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <RevenueTrend data={data} granularity="day" compareLabel={compareText} />
          <PnlChart data={data} granularity="day" compareLabel={compareText} />
        </section>
        <LocationPerformance rows={data.locationPerformance} compareLabel={compareText} />
         <section className="grid grid-cols-1 gap-4 xl:grid-cols-2"><PositionPanel data={data} /><AttentionPanel data={data} showPostingReviews={showPostingReviews} onTogglePostingReviews={() => setShowPostingReviews(current => !current)} /></section>
        <WorkforcePanel data={data.workforce} location={data.location} />
        <FloorStatus />
        <footer className="flex flex-col gap-1 border-t border-slate-200 pt-3 text-[10px] text-slate-500 sm:flex-row sm:justify-between"><span>Source: posted accounting records. Live operations refresh every minute.</span><span>Business date {dateLabel(data.businessDate)} · {data.location}</span></footer>
      </> : !isError ? <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="text-base font-semibold text-slate-700">No overview data available</h2><p className="mt-1 text-sm text-slate-500">There is no posted or operational data for this selection yet.</p></div> : null}
    </div>
  </main>;
}

function LoadingDashboard() {
  const block = (h: string, k: number) => <div key={k} className={`animate-pulse rounded-xl bg-[#e4e8f1] ${h}`} />;
  return <div className="space-y-4" aria-label="Loading executive overview"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">{[1, 2, 3, 4, 5].map(i => block("h-[130px]", i))}</div>{block("h-[240px]", 9)}<div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{[1, 2].map(i => block("h-[360px]", i))}</div>{block("h-[360px]", 8)}</div>;
}
