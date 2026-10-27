import { CalendarDays, Check, ChevronDown, MapPin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dateLabel, validRange, type CompareMode } from "@/lib/dashboard-metrics";
import type { DashboardDateRange, DashboardPreset } from "@/lib/dashboard-date-ranges";

export type Granularity = "day" | "week" | "month" | "year";
const PRESETS = [["today", "Today"], ["7d", "Last 7 days"], ["wtd", "This week"], ["mtd", "This month"], ["ytd", "This year"], ["fytd", "Financial year"]] as const;
const MODES = [["previous", "Previous period"], ["year", "Previous year"], ["custom", "Custom"]] as const;

type Props = {
  location: string; branches: string[]; onLocation: (v: string) => void;
  preset: DashboardPreset; onPreset: (p: Exclude<DashboardPreset, "custom">) => void; onCustomPreset: () => void;
  range: DashboardDateRange; onRange: (k: keyof DashboardDateRange, v: string) => void;
  granularity: Granularity; onGranularity: (g: Granularity) => void;
  mode: CompareMode; onMode: (m: CompareMode) => void;
  compare: DashboardDateRange; compareLabel: string; customCompare: DashboardDateRange; onCustomCompare: (k: keyof DashboardDateRange, v: string) => void;
  fetching: boolean; onRefresh: () => void;
};

const btn = (on: boolean) => `rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${on ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"}`;

export function DashboardFilters(p: Props) {
  const badCurrent = !validRange(p.range);
  const badCompare = p.mode === "custom" && !validRange(p.customCompare);
  return <section className="exec-filters rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-3.5" aria-label="Dashboard filters">
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="mr-2 flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs shadow-sm">
          <MapPin className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
          <select aria-label="Filter by location" data-testid="select-dashboard-location" value={p.location} onChange={e => p.onLocation(e.target.value)} className="max-w-[170px] bg-transparent pr-1 font-semibold text-slate-700 outline-none">
            <option value="all">All locations</option>
            {p.branches.map(b => <option key={b} value={b}>{b}</option>)}
            {!p.branches.includes(p.location) && p.location !== "all" && <option value={p.location}>{p.location}</option>}
          </select><ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
        </label>
        <span className="mr-1 flex items-center gap-2 pr-1 text-xs font-semibold text-slate-500"><CalendarDays className="h-4 w-4 text-indigo-500" aria-hidden="true" />Period</span>
        {PRESETS.map(([id, label]) => <button type="button" key={id} onClick={() => p.onPreset(id)} data-testid={`button-period-${id}`} className={btn(p.preset === id)}>{label}</button>)}
        <button type="button" onClick={p.onCustomPreset} data-testid="button-period-custom" className={btn(p.preset === "custom")}>Custom</button>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
          <input type="date" aria-label="Period start date" data-testid="input-range-from" value={p.range.from} onChange={e => e.target.value && p.onRange("from", e.target.value)} className="min-w-0 bg-transparent text-xs font-medium text-slate-700 outline-none" />
          <span className="text-xs text-slate-400">to</span>
          <input type="date" aria-label="Period end date" data-testid="input-range-to" value={p.range.to} onChange={e => e.target.value && p.onRange("to", e.target.value)} className="min-w-0 bg-transparent text-xs font-medium text-slate-700 outline-none" />
        </div>
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1" role="group" aria-label="Trend granularity">
          {(["day", "week", "month", "year"] as Granularity[]).map(u => <button type="button" key={u} aria-pressed={p.granularity === u} onClick={() => p.onGranularity(u)} data-testid={`button-granularity-${u}`} className={`rounded-md px-2.5 py-1.5 text-[11px] font-bold capitalize ${p.granularity === u ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}>{u}</button>)}
        </div>
        <Button variant="outline" size="sm" disabled={badCurrent || badCompare} onClick={p.onRefresh} data-testid="button-refresh-overview" className="h-9 rounded-lg border-slate-200 bg-white px-3 text-slate-700"><RefreshCw className={`mr-2 h-3.5 w-3.5 ${p.fetching ? "animate-spin" : ""}`} />Refresh</Button>
      </div>
    </div>
    <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500"><span className="font-semibold text-slate-700">Current</span><span>{dateLabel(p.range.from)} – {dateLabel(p.range.to)}</span><span className="text-slate-300">vs</span><span className="font-semibold text-slate-700">{p.compareLabel}</span><span>{dateLabel(p.compare.from)} – {dateLabel(p.compare.to)}</span></div>
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-slate-500">Comparison</span>
        <div role="group" aria-label="Comparison basis" className="flex gap-0.5 rounded-lg border border-slate-200 p-1">{MODES.map(([id, label]) => <button type="button" key={id} aria-pressed={p.mode === id} data-testid={`button-compare-${id}`} onClick={() => p.onMode(id)} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${p.mode === id ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}>{p.mode === id && <Check className="h-3 w-3" aria-hidden="true" />}{label}</button>)}</div>
      </div>
    </div>
    {p.mode === "custom" && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"><span className="mr-1 text-xs font-semibold text-slate-600">Comparison dates</span>
      <input type="date" aria-label="Comparison start date" data-testid="input-compare-from" value={p.customCompare.from} onChange={e => e.target.value && p.onCustomCompare("from", e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700" /><span className="text-xs text-slate-400">to</span>
      <input type="date" aria-label="Comparison end date" data-testid="input-compare-to" value={p.customCompare.to} onChange={e => e.target.value && p.onCustomCompare("to", e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700" /></div>}
    {(badCurrent || badCompare) && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{badCurrent ? "Enter a valid period in chronological order, no longer than ten years." : "Enter a valid comparison period in chronological order, no longer than ten years. Results are paused until corrected."}</p>}
  </section>;
}
