import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getGetExecutiveOverviewQueryKey, useGetExecutiveOverview } from "@workspace/api-client-react";
import type { GetExecutiveOverviewParams } from "@workspace/api-client-react";
import { api } from "@/lib/api";
import { useLocationContext } from "@/context/location-context";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Area, AreaChart, CartesianGrid, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Banknote, CalendarDays, Check, ChevronDown, CircleAlert, Clock3, Layers3, MapPin, RefreshCw, ShoppingBag, Table2, Wallet } from "lucide-react";
import "./dashboard.css";

type Granularity = "day" | "week" | "month" | "year";
type Preset = "today" | "7d" | "wtd" | "mtd" | "fytd" | "custom";
type DateRange = { from: string; to: string };

const pad = (value: number) => String(value).padStart(2, "0");
const toIso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const bahrainToday = () => {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const parseDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const addDays = (value: string, amount: number) => {
  const date = parseDate(value);
  date.setDate(date.getDate() + amount);
  return toIso(date);
};
const rangeDays = (range: DateRange) => Math.max(1, Math.round((parseDate(range.to).getTime() - parseDate(range.from).getTime()) / 86400000) + 1);
const previousRange = (range: DateRange): DateRange => {
  const days = rangeDays(range);
  return { from: addDays(range.from, -days), to: addDays(range.to, -days) };
};
const money = (value: number | null | undefined, digits = 3) => value == null ? "Not mapped" : `BHD ${value.toLocaleString("en-BH", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const dateLabel = (value: string) => parseDate(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const safeError = (error: unknown) => error instanceof Error ? error.message : "The overview could not be loaded.";

function periodRange(preset: Exclude<Preset, "custom">, today = bahrainToday()): DateRange {
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  const date = parseDate(today);
  if (preset === "wtd") {
    const daysSinceMonday = (date.getDay() + 6) % 7;
    return { from: addDays(today, -daysSinceMonday), to: today };
  }
  if (preset === "mtd") return { from: `${today.slice(0, 7)}-01`, to: today };
  const financialYear = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return { from: `${financialYear}-04-01`, to: today };
}

function priorEquivalentRange(preset: Preset, range: DateRange): DateRange {
  if (preset === "mtd") {
    const currentStart = parseDate(range.from);
    const priorMonthStart = new Date(currentStart.getFullYear(), currentStart.getMonth() - 1, 1);
    const priorMonthLength = new Date(priorMonthStart.getFullYear(), priorMonthStart.getMonth() + 1, 0).getDate();
    const elapsedDays = Math.min(rangeDays(range), priorMonthLength);
    return { from: toIso(priorMonthStart), to: addDays(toIso(priorMonthStart), elapsedDays - 1) };
  }
  if (preset === "fytd") {
    const priorStart = `${parseDate(range.from).getFullYear() - 1}-04-01`;
    const elapsedDays = rangeDays(range);
    return { from: priorStart, to: addDays(priorStart, elapsedDays - 1) };
  }
  return previousRange(range);
}

function comparisonLabel(preset: Preset, custom: boolean): string {
  if (custom) return "Custom comparison";
  if (preset === "today") return "Yesterday";
  if (preset === "7d") return "Previous 7 days";
  if (preset === "wtd") return "Same elapsed days last week";
  if (preset === "mtd") return "Same elapsed days prior month";
  if (preset === "fytd") return "Same elapsed days prior financial year";
  return "Previous equal-length period";
}

function Delta({ current, previous, inverse = false }: { current: number; previous: number; inverse?: boolean }) {
  const delta = current - previous;
  const pct = previous === 0 ? (current === 0 ? 0 : null) : (delta / Math.abs(previous)) * 100;
  const positive = inverse ? delta < 0 : delta > 0;
  const Icon = delta === 0 ? null : delta < 0 ? ArrowDownRight : ArrowUpRight;
  const tone = delta === 0 ? "bg-slate-100 text-slate-600" : positive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700";
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${tone}`}>{Icon && <Icon className="h-3 w-3" />}{pct == null ? "New" : `${Math.abs(pct).toFixed(1)}%`}</span>;
}

function MetricCard({ label, value, previous, accent, note, icon: Icon, inverse = false }: { label: string; value: number; previous?: number; accent: string; note?: string; icon: typeof Activity; inverse?: boolean }) {
  return <Card className="exec-metric group rounded-xl border p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm font-semibold text-slate-600">{label}</p>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform group-hover:scale-105" style={{ color: accent, backgroundColor: `${accent}14` }}>
        <Icon className="h-[17px] w-[17px]" />
      </span>
    </div>
    <p className="mt-3 text-[25px] font-bold leading-tight tracking-tight text-slate-900 tabular-nums sm:text-[28px]">{money(value)}</p>
    <div className="mt-4 flex min-h-8 items-center justify-between gap-2 border-t border-slate-100 pt-3">
      {previous !== undefined ? <>
        <span className="min-w-0 truncate text-[11px] text-slate-500">vs {money(previous)}</span>
        <Delta current={value} previous={previous} inverse={inverse} />
      </> : <span className="text-[11px] text-slate-500">{note ?? "Posted accounting performance"}</span>}
    </div>
  </Card>;
}

function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-[#e9eeec] ${className}`} />;
}

export default function Dashboard() {
  const { selectedLocation, setSelectedLocation } = useLocationContext();
  const [range, setRange] = useState<DateRange>(() => periodRange("mtd"));
  const [preset, setPreset] = useState<Preset>("mtd");
  const [granularity, setGranularity] = useState<Granularity>("day");
  const [customCompare, setCustomCompare] = useState(false);
  const [compareRange, setCompareRange] = useState<DateRange>(() => priorEquivalentRange("mtd", range));
  const [location, setLocation] = useState<string>(selectedLocation);
  const { data: branches = [] } = useQuery({ queryKey: ["config-branches"], queryFn: api.config.branches, staleTime: 300000 });

  useEffect(() => { setLocation(selectedLocation); }, [selectedLocation]);
  const comparison = customCompare ? compareRange : priorEquivalentRange(preset, range);
  const params = useMemo<GetExecutiveOverviewParams>(() => ({
    location,
    from: range.from,
    to: range.to,
    compareFrom: comparison.from,
    compareTo: comparison.to,
    granularity,
  }), [location, range.from, range.to, comparison.from, comparison.to, granularity]);
  const queryKey = getGetExecutiveOverviewQueryKey(params);
  const { data, isLoading, isFetching, isError, error, refetch } = useGetExecutiveOverview(params, { query: { queryKey, refetchInterval: 60000 } });
  const hasMappingWarnings = (data?.financialPosition.mappingWarnings.length ?? 0) > 0;
  const currentSummary = data?.summary;
  const priorSummary = data?.comparison.summary;
  const locations = branches.length ? branches : [];

  const applyPreset = (next: Exclude<Preset, "custom">) => {
    const nextRange = periodRange(next);
    setPreset(next);
    setRange(nextRange);
    setCustomCompare(false);
  };

  const chooseLocation = (value: string) => {
    setLocation(value);
    setSelectedLocation(value as typeof selectedLocation);
  };

  const setCurrentDate = (key: keyof DateRange, value: string) => {
    setPreset("custom");
    setRange(previous => ({ ...previous, [key]: value }));
  };

  const setComparisonDate = (key: keyof DateRange, value: string) => setCompareRange(previous => ({ ...previous, [key]: value }));

  return <main className="exec-dashboard min-h-[100dvh] px-4 pb-12 pt-5 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-[1580px] space-y-4 sm:space-y-5">
       <section className="exec-filters rounded-xl border border-slate-200 bg-white p-3 sm:p-3.5 shadow-sm" aria-label="Overview filters">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
             <label className="mr-2 flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs shadow-sm">
               <MapPin className="h-3.5 w-3.5 text-indigo-500" /><span className="sr-only">Filter by location</span>
               <select aria-label="Filter by location" data-testid="select-dashboard-location" value={location} onChange={event => chooseLocation(event.target.value)} className="max-w-[160px] bg-transparent pr-1 font-semibold text-slate-700 outline-none">
                 <option value="all">All locations</option>{locations.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                 {!locations.includes(location) && location !== "all" && <option value={location}>{location}</option>}
               </select><ChevronDown className="h-3 w-3 text-slate-400" />
             </label>
             <span className="mr-1 flex items-center gap-2 pr-2 text-xs font-semibold text-slate-500"><CalendarDays className="h-4 w-4 text-indigo-500" /> Period</span>
             {([ ["today", "Today"], ["7d", "7 days"], ["wtd", "Week to date"], ["mtd", "Month to date"], ["fytd", "Financial year to date"] ] as const).map(([id, label]) => <button type="button" key={id} onClick={() => applyPreset(id)} data-testid={`button-period-${id}`} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${preset === id ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"}`}>{label}</button>)}
             <button type="button" onClick={() => setPreset("custom")} data-testid="button-period-custom" className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${preset === "custom" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"}`}>Custom</button>
          </div>
           <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"><input type="date" aria-label="Period start date" data-testid="input-range-from" value={range.from} onChange={event => event.target.value && setCurrentDate("from", event.target.value)} className="min-w-0 bg-transparent text-xs font-medium text-slate-700 outline-none" /><span className="text-xs text-slate-400">to</span><input type="date" aria-label="Period end date" data-testid="input-range-to" value={range.to} onChange={event => event.target.value && setCurrentDate("to", event.target.value)} className="min-w-0 bg-transparent text-xs font-medium text-slate-700 outline-none" /></div>
            <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1" aria-label="Trend granularity">{(["day", "week", "month", "year"] as Granularity[]).map(unit => <button type="button" key={unit} onClick={() => setGranularity(unit)} data-testid={`button-granularity-${unit}`} className={`rounded-md px-2.5 py-1.5 text-[11px] font-bold capitalize transition-colors ${granularity === unit ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}>{unit}</button>)}</div>
            <Button variant="outline" size="sm" onClick={() => void refetch()} data-testid="button-refresh-overview" className="h-9 rounded-lg border-slate-200 bg-white px-3 text-slate-700 hover:bg-slate-50"><RefreshCw className={`mr-2 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />Refresh</Button>
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500"><span className="font-semibold text-slate-700">Current</span><span>{dateLabel(range.from)} – {dateLabel(range.to)}</span><span className="text-slate-300">vs</span><span className="font-semibold text-slate-700">{comparisonLabel(preset, customCompare)}</span><span>{dateLabel(comparison.from)} – {dateLabel(comparison.to)}</span></div>
          <button type="button" aria-pressed={customCompare} onClick={() => { if (!customCompare) setCompareRange(priorEquivalentRange(preset, range)); setCustomCompare(value => !value); }} data-testid="button-toggle-custom-comparison" className={`inline-flex items-center gap-2 self-start rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:self-auto ${customCompare ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50"}`}><span className={`flex h-4 w-4 items-center justify-center rounded border ${customCompare ? "border-indigo-500 bg-indigo-600 text-white" : "border-slate-300 bg-white"}`}>{customCompare && <Check className="h-3 w-3" />}</span>Choose comparison range</button>
        </div>
        {customCompare && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"><span className="mr-1 text-xs font-semibold text-slate-600">Comparison dates</span><input type="date" aria-label="Comparison start date" data-testid="input-compare-from" value={compareRange.from} onChange={event => event.target.value && setComparisonDate("from", event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700" /><span className="text-xs text-slate-400">to</span><input type="date" aria-label="Comparison end date" data-testid="input-compare-to" value={compareRange.to} onChange={event => event.target.value && setComparisonDate("to", event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700" /></div>}
      </section>

      {isError && <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" /><div><p className="text-sm font-semibold text-rose-900">Overview data unavailable</p><p className="mt-1 text-xs text-rose-800">{safeError(error)}</p></div></div><Button variant="outline" size="sm" onClick={() => void refetch()} className="border-rose-200 bg-white text-rose-800">Try again</Button></div>}

      {isLoading && !data ? <LoadingDashboard /> : data ? <>
        {hasMappingWarnings && <div className="exec-enter flex items-start gap-3 rounded-xl border border-amber-200 bg-[#fff8e8] px-4 py-3"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" /><div><p className="text-xs font-bold text-[#785616]">Some finance values are incomplete</p><p className="mt-1 text-xs leading-relaxed text-[#886a2a]">{data.financialPosition.mappingWarnings.join(" · ")}</p></div></div>}
        <section className="overview-kpi-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" aria-label="Business overview KPIs">
          <article className="overview-kpi overview-kpi-purple"><div><p>Today’s Revenue</p><strong>{money(data.today.revenue)}</strong><span>Today · {dateLabel(data.businessDate)}</span></div><Banknote aria-hidden="true" /></article>
          <article className="overview-kpi overview-kpi-blue"><div><p>Today’s Orders</p><strong>{data.today.orders.toLocaleString()}</strong><span>Served orders · all selected locations</span></div><ShoppingBag aria-hidden="true" /></article>
          <article className="overview-kpi overview-kpi-light"><div><p>Active Tables</p><strong>{data.operations.activeTables.toLocaleString()}</strong><span>{data.operations.occupiedTables} occupied · {data.operations.reservedTables} reserved of {data.operations.totalTables}</span></div><Table2 aria-hidden="true" /></article>
          <article className="overview-kpi overview-kpi-light"><div><p>Gross Profit</p><strong>{money(currentSummary?.grossProfit ?? 0)}</strong><span>For selected period · {comparisonLabel(preset, customCompare)}</span></div><Activity aria-hidden="true" /></article>
          <article className="overview-kpi overview-kpi-light"><div><p>Net Profit</p><strong>{money(currentSummary?.netProfit ?? 0)}</strong><span>For selected period · {comparisonLabel(preset, customCompare)}</span></div><Wallet aria-hidden="true" /></article>
        </section>

        <section className="exec-enter grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(320px,0.9fr)]">
          <Card className="rounded-xl border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-slate-800">Revenue Trend</h2>
                <p className="mt-1 text-xs text-slate-500">Revenue, COGS, operating expenses and net profit · {granularity}</p>
              </div>
              <span className="rounded-md bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600">{dateLabel(range.from)} — {dateLabel(range.to)}</span>
            </div>
            <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] font-semibold text-slate-600">
              <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-[#6c63ff]" />Revenue</span>
              <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-[#f0a34a]" />COGS</span>
              <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-[#ef6262]" />Operating expenses</span>
              <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-[#3182ce]" />Net profit</span>
            </div>
            <div className="h-[285px] w-full sm:h-[330px]">
              {data.trend.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.trend} margin={{ top: 8, right: 6, left: -22, bottom: 0 }}>
                <defs><linearGradient id="execRevFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6c63ff" stopOpacity={0.22} /><stop offset="95%" stopColor="#6c63ff" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="#edf0f5" vertical={false} strokeDasharray="3 5" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} minTickGap={22} />
                <YAxis tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} tickFormatter={value => Number(value).toLocaleString("en-BH", { maximumFractionDigits: 0 })} />
                <Tooltip formatter={(value: number) => money(value)} contentStyle={{ border: "1px solid #e1e5ee", borderRadius: 10, boxShadow: "0 8px 30px rgba(37,48,74,.10)", fontSize: 12 }} labelStyle={{ color: "#526075", fontWeight: 700 }} />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#6c63ff" strokeWidth={2.5} fill="url(#execRevFill)" />
                <Line type="monotone" dataKey="cogs" name="COGS" stroke="#f0a34a" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="operatingExpenses" name="Operating expenses" stroke="#ef6262" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="netProfit" name="Net profit" stroke="#3182ce" strokeWidth={2.2} dot={false} />
              </AreaChart></ResponsiveContainer> : <div className="flex h-full flex-col items-center justify-center rounded-lg bg-slate-50 text-center"><Activity className="h-7 w-7 text-slate-300" /><p className="mt-2 text-sm font-semibold text-slate-600">No trend data in this range</p><p className="mt-1 text-xs text-slate-400">Try a wider period or another location.</p></div>}
            </div>
          </Card>
          <Card className="rounded-xl border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex items-start justify-between">
              <div><h2 className="text-lg font-semibold tracking-tight text-slate-800">Location Performance</h2><p className="mt-1 text-xs text-slate-500">Revenue and profit by restaurant</p></div>
              <MapPin className="mt-1 h-4 w-4 text-indigo-500" />
            </div>
            {data.locationPerformance.length ? <div className="space-y-4">{[...data.locationPerformance].sort((a, b) => b.revenue - a.revenue).map((item, index) => { const max = Math.max(...data.locationPerformance.map(row => row.revenue), 1); return <div key={item.name} data-testid={`row-location-performance-${index}`}>
              <div className="mb-1.5 flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className={`h-2 w-2 shrink-0 rounded-full ${index === 0 ? "bg-indigo-500" : "bg-indigo-200"}`} /><span className="truncate text-xs font-semibold text-slate-700">{item.name}</span></div><span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700">{money(item.revenue)}</span></div>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`rounded-full transition-[width] duration-500 ${index === 0 ? "bg-indigo-500" : "bg-indigo-300"}`} style={{ width: `${Math.max(2, (item.revenue / max) * 100)}%` }} /></div>
              <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>Profit {money(item.profit)}</span>{index === 0 && <span className="font-bold uppercase tracking-wider text-indigo-600">Leading</span>}</div>
            </div>; })}</div> : <div className="flex min-h-44 flex-col items-center justify-center rounded-lg bg-slate-50 text-center"><MapPin className="h-6 w-6 text-slate-300" /><p className="mt-2 text-sm font-semibold text-slate-600">No location performance</p><p className="mt-1 text-xs text-slate-400">No posted revenue for this selection.</p></div>}
          </Card>
        </section>

        <section className="exec-enter grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Profit and loss summary">
          <MetricCard label="Revenue" value={currentSummary?.revenue ?? 0} previous={priorSummary?.revenue} accent="#6c63ff" icon={Banknote} />
          <MetricCard label="Gross Profit" value={currentSummary?.grossProfit ?? 0} previous={priorSummary?.grossProfit} accent="#3182ce" icon={Activity} />
          <MetricCard label="Operating Expenses" value={currentSummary?.operatingExpenses ?? 0} previous={priorSummary?.operatingExpenses} accent="#ef6262" icon={Layers3} inverse />
          <MetricCard label="Net Profit" value={currentSummary?.netProfit ?? 0} previous={priorSummary?.netProfit} accent="#14866d" icon={Wallet} />
        </section>

        <section className="exec-enter grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="rounded-xl border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-medium text-slate-500">Restaurant Operations</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-800">Floor / Table Stats</h2></div><Table2 className="h-4 w-4 text-indigo-500" /></div>
            <div className="grid grid-cols-2 gap-2">
              {[["Occupied", data.operations.occupiedTables], ["Available", data.operations.availableTables], ["Reserved", data.operations.reservedTables], ["Total Tables", data.operations.totalTables]].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-slate-50 px-3 py-2"><p className="text-[10px] font-medium text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-800">{Number(value).toLocaleString()}</p></div>)}
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500 transition-[width] duration-500" style={{ width: `${data.operations.totalTables ? Math.min(100, (data.operations.occupiedTables / data.operations.totalTables) * 100) : 0}%` }} /></div>
          </Card>
          <Card className="rounded-xl border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-medium text-slate-500">Balance Snapshot</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-800">Financial Position</h2></div><Wallet className="h-4 w-4 text-indigo-500" /></div><div className="space-y-0">{[["Cash & Bank", data.financialPosition.cashBank], ["Accounts Receivable", data.financialPosition.accountsReceivable], ["Accounts Payable", data.financialPosition.accountsPayable], ["Inventory Value", data.financialPosition.inventoryValue]].map(([label, value], index) => <div key={String(label)} className={`flex items-center justify-between gap-3 py-2.5 ${index < 3 ? "border-b border-slate-100" : ""}`}><span className="text-xs font-medium text-slate-500">{label}</span><span className={`text-sm font-semibold tabular-nums ${value == null ? "text-amber-700" : "text-slate-800"}`}>{money(value as number | null)}</span></div>)}</div><p className="mt-2 text-[10px] leading-relaxed text-slate-400">Mapped finance balances only; missing mappings are not estimated.</p></Card>
           <Card className="overflow-hidden rounded-2xl border-[#dce5e0] bg-white shadow-sm"><div className="flex items-start justify-between border-b border-[#edf1ee] px-5 py-4"><div><p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#83928b]">Operations</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#263d34]">Inventory alerts</h2></div><Badge className="rounded-full border-0 bg-[#fff3e4] text-[#98622b] hover:bg-[#fff3e4]">{data.operations.inventoryAlertCount}</Badge></div><div className="max-h-[270px] space-y-1 overflow-auto p-2">{data.alerts.inventoryAlerts.length ? data.alerts.inventoryAlerts.slice(0, 8).map((alert, index) => <div key={`${alert.item}-${alert.location}-${index}`} data-testid={`row-inventory-alert-${index}`} className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-[#f7f9f7]"><div className="flex min-w-0 items-start gap-2.5"><span className={`mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${alert.status.toLowerCase().includes("critical") ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}><AlertTriangle className="h-3.5 w-3.5" /></span><div className="min-w-0"><p className="truncate text-xs font-semibold text-[#3c5148]">{alert.item}</p><p className="mt-0.5 text-[10px] text-[#87958e]">{alert.location} · {alert.currentStock} {alert.unit} / min {alert.minStock}</p></div></div><span className="shrink-0 rounded-full bg-[#f4f5f2] px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-[#8a6b45]">{alert.status}</span></div>) : <EmptyNotice icon={Check} title="Stock is in range" detail="No inventory alerts for this selection." />}</div></Card>
          <Card className="overflow-hidden rounded-2xl border-[#dce5e0] bg-white shadow-sm"><div className="flex items-start justify-between border-b border-[#edf1ee] px-5 py-4"><div><p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#83928b]">Finance control</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#263d34]">Needs attention</h2></div><CircleAlert className="mt-1 h-4 w-4 text-[#b67b3b]" /></div><div className="grid grid-cols-2 gap-2 p-3"><div className="rounded-xl bg-[#f7f9f7] p-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-[#819088]">Pending approvals</p><p className="mt-1 text-2xl font-semibold tabular-nums text-[#334a40]">{data.alerts.pendingApprovals}</p></div><div className="rounded-xl bg-[#f7f9f7] p-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-[#819088]">Posting reviews</p><p className="mt-1 text-2xl font-semibold tabular-nums text-[#334a40]">{data.alerts.financeReviewCount}</p></div></div><div className="max-h-[185px] space-y-1 overflow-auto px-2 pb-2">{data.alerts.financeReviews.length ? data.alerts.financeReviews.slice(0, 5).map((review, index) => <div key={`${review.sourceType}-${review.sourceId}-${index}`} data-testid={`row-finance-review-${index}`} className="flex items-start gap-2.5 rounded-lg px-3 py-2.5"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#fff3e4] text-[#a46c2f]"><Clock3 className="h-3.5 w-3.5" /></span><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-[#75857d]">{review.sourceType} · {review.sourceId}</p><p className="mt-0.5 text-xs leading-relaxed text-[#4d6157]">{review.reason}</p></div></div>) : <div className="px-2 pb-3"><EmptyNotice icon={Check} title="All clear" detail="No finance posting reviews are waiting." compact /></div>}</div></Card>
        </section>

        {data.financialPosition.inventoryReviewCount > 0 && <div className="flex flex-col gap-2 rounded-xl border border-[#dce5e0] bg-[#f6f8f6] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-2.5"><Layers3 className="mt-0.5 h-4 w-4 shrink-0 text-[#6e8479]" /><p className="text-xs leading-relaxed text-[#63756c]"><span className="font-semibold text-[#44584f]">Inventory valuation review excluded.</span> {data.financialPosition.inventoryReviewCount} inventory item{data.financialPosition.inventoryReviewCount === 1 ? " is" : "s are"} awaiting review and excluded from the reported inventory value.</p></div><span className="shrink-0 text-xs font-bold text-[#6b7e74]">{money(data.financialPosition.inventoryValue)} reported</span></div>}
        <footer className="flex flex-col gap-1 border-t border-[#dfe6e2] pt-3 text-[10px] text-[#87958e] sm:flex-row sm:items-center sm:justify-between"><span>Source: posted accounting records · Live operations refreshed every minute</span><span>Business date {dateLabel(data.businessDate)} · {data.location}</span></footer>
      </> : !isError ? <div className="rounded-2xl border border-dashed border-[#d2ddd6] bg-white p-10 text-center"><ShoppingBag className="mx-auto h-8 w-8 text-[#9cada4]" /><h2 className="mt-3 text-base font-semibold text-[#364d43]">No overview data available</h2><p className="mt-1 text-sm text-[#829189]">There is no posted or operational data for this selection yet.</p></div> : null}
    </div>
  </main>;
}

function EmptyNotice({ icon: Icon, title, detail, compact = false }: { icon: typeof Check; title: string; detail: string; compact?: boolean }) {
  return <div className={`flex flex-col items-center justify-center text-center ${compact ? "py-3" : "min-h-[150px]"}`}><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#eaf3ed] text-[#42806a]"><Icon className="h-4 w-4" /></span><p className="mt-2 text-xs font-semibold text-[#4d6258]">{title}</p><p className="mt-1 text-[10px] text-[#89968f]">{detail}</p></div>;
}

function LoadingDashboard() {
  return <div className="space-y-4" aria-label="Loading executive overview"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map(item => <SkeletonBlock key={item} className="h-[155px]" />)}</div><div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1.6fr]"><SkeletonBlock className="h-[180px]" /><SkeletonBlock className="h-[180px]" /></div><div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(320px,0.9fr)]"><SkeletonBlock className="h-[390px]" /><SkeletonBlock className="h-[390px]" /></div><div className="grid grid-cols-1 gap-4 xl:grid-cols-3">{[1, 2, 3].map(item => <SkeletonBlock key={item} className="h-[300px]" />)}</div></div>;
}
