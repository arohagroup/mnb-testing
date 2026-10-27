import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getGetExecutiveOverviewQueryKey, useGetExecutiveOverview } from "@workspace/api-client-react";
import type { GetExecutiveOverviewParams } from "@workspace/api-client-react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import { api } from "@/lib/api";
import { comparisonLabel, periodRange, priorEquivalentRange, type DashboardDateRange, type DashboardPreset } from "@/lib/dashboard-date-ranges";
import { dateLabel, previousYearRange, validRange, type CompareMode } from "@/lib/dashboard-metrics";
import { useLocationContext } from "@/context/location-context";
import { Button } from "@/components/ui/button";
import { DashboardFilters, type Granularity } from "@/components/dashboard/filters";
import { KpiRow } from "@/components/dashboard/kpi-row";
import { RevenueTrend } from "@/components/dashboard/revenue-trend";
import { PeriodComparison } from "@/components/dashboard/period-comparison";
import { PnlChart } from "@/components/dashboard/pnl-chart";
import { LocationPerformance } from "@/components/dashboard/location-performance";
import { PositionPanel } from "@/components/dashboard/position-panel";
import { AttentionPanel } from "@/components/dashboard/attention-panel";
import { FloorStatus } from "@/components/dashboard/floor-status";
import "./dashboard.css";

const safeError = (error: unknown) => error instanceof Error ? error.message : "The overview could not be loaded.";

export default function Dashboard() {
  const { selectedLocation, setSelectedLocation } = useLocationContext();
  const [preset, setPreset] = useState<DashboardPreset>("7d");
  const [range, setRange] = useState<DashboardDateRange>(() => periodRange("7d"));
  const [granularity, setGranularity] = useState<Granularity>("day");
  const [mode, setMode] = useState<CompareMode>("previous");
  const [customCompare, setCustomCompare] = useState<DashboardDateRange>(() => priorEquivalentRange("7d", periodRange("7d")));
  const [location, setLocation] = useState<string>(selectedLocation);
  const { data: branches = [] } = useQuery({ queryKey: ["config-branches"], queryFn: api.config.branches, staleTime: 300000 });
  useEffect(() => { setLocation(selectedLocation); }, [selectedLocation]);

  const currentValid = validRange(range);
  const filtersValid = currentValid && (mode !== "custom" || validRange(customCompare));
  const safeRange = currentValid ? range : periodRange("7d");
  const prior = priorEquivalentRange(preset, safeRange);
  const compare = mode === "year" ? previousYearRange(safeRange) : mode === "custom" && validRange(customCompare) ? customCompare : prior;
  const compareText = mode === "year" ? "Previous year" : mode === "custom" && validRange(customCompare) ? "Custom comparison" : comparisonLabel(preset, false);

  const params = useMemo<GetExecutiveOverviewParams>(() => ({ location, from: safeRange.from, to: safeRange.to, compareFrom: compare.from, compareTo: compare.to, granularity }), [location, safeRange.from, safeRange.to, compare.from, compare.to, granularity]);
  const { data, isLoading, isFetching, isError, error, refetch } = useGetExecutiveOverview(params, { query: { queryKey: getGetExecutiveOverviewQueryKey(params), refetchInterval: 60000, enabled: filtersValid } });

  return <main className="exec-dashboard min-h-[100dvh] px-4 pb-12 pt-5 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-[1580px] space-y-4 sm:space-y-5">
      <DashboardFilters location={location} branches={branches} onLocation={v => { setLocation(v); setSelectedLocation(v as typeof selectedLocation); }}
        preset={preset} onPreset={next => { setPreset(next); setRange(periodRange(next)); }} onCustomPreset={() => setPreset("custom")}
        range={range} onRange={(k, v) => { setPreset("custom"); setRange(r => ({ ...r, [k]: v })); }}
        granularity={granularity} onGranularity={setGranularity}
        mode={mode} onMode={m => { if (m === "custom" && mode !== "custom") setCustomCompare(prior); setMode(m); }}
        compare={compare} compareLabel={compareText} customCompare={customCompare} onCustomCompare={(k, v) => setCustomCompare(r => ({ ...r, [k]: v }))}
        fetching={isFetching} onRefresh={() => { if (filtersValid) void refetch(); }} />

      {filtersValid && isError && <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" /><div><p className="text-sm font-semibold text-rose-900">Overview data unavailable</p><p className="mt-1 text-xs text-rose-800">{safeError(error)}</p></div></div><Button variant="outline" size="sm" onClick={() => void refetch()} className="border-rose-200 bg-white text-rose-800">Try again</Button></div>}

      {!filtersValid ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Enter valid start and end dates for both periods. Each range must be in chronological order and no longer than ten years. Results are paused until the dates are corrected.</div> : isLoading && !data ? <LoadingDashboard /> : data ? <>
        {data.dataNotes.length > 0 && <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3"><Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" /><ul className="space-y-0.5 text-xs text-slate-700">{data.dataNotes.map(n => <li key={n}>{n}</li>)}</ul></div>}
        {data.financialPosition.mappingWarnings.length > 0 && <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-[#fff8e8] px-4 py-3"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" /><div><p className="text-xs font-bold text-[#785616]">Some finance values are incomplete</p><p className="mt-1 text-xs text-[#886a2a]">{data.financialPosition.mappingWarnings.join(" · ")}</p></div></div>}
        <p className="text-[11px] text-slate-500">Today's cards and floor status are live operations for {dateLabel(data.businessDate)}. Revenue, profit and comparisons below are posted results for {dateLabel(data.range.from)} to {dateLabel(data.range.to)}.</p>
        <KpiRow data={data} compareLabel={compareText} />
        <PeriodComparison data={data} compareLabel={compareText} />
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <RevenueTrend data={data} granularity={granularity} compareLabel={compareText} />
          <PnlChart data={data} granularity={granularity} compareLabel={compareText} />
        </section>
        <LocationPerformance rows={data.locationPerformance} compareLabel={compareText} />
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2"><PositionPanel data={data} /><AttentionPanel data={data} /></section>
        <FloorStatus data={data} />
        <footer className="flex flex-col gap-1 border-t border-slate-200 pt-3 text-[10px] text-slate-500 sm:flex-row sm:justify-between"><span>Source: posted accounting records. Live operations refresh every minute.</span><span>Business date {dateLabel(data.businessDate)} · {data.location}</span></footer>
      </> : !isError ? <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="text-base font-semibold text-slate-700">No overview data available</h2><p className="mt-1 text-sm text-slate-500">There is no posted or operational data for this selection yet.</p></div> : null}
    </div>
  </main>;
}

function LoadingDashboard() {
  const block = (h: string, k: number) => <div key={k} className={`animate-pulse rounded-xl bg-[#e4e8f1] ${h}`} />;
  return <div className="space-y-4" aria-label="Loading executive overview"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">{[1, 2, 3, 4, 5].map(i => block("h-[130px]", i))}</div>{block("h-[240px]", 9)}<div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{[1, 2].map(i => block("h-[360px]", i))}</div>{block("h-[360px]", 8)}</div>;
}
