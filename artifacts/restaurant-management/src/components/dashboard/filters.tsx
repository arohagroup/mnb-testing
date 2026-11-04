import { CalendarDays, ChevronDown, MapPin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DashboardDateRange } from "@/lib/dashboard-date-ranges";

const PRESETS = [["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]] as const;
type QuickPreset = (typeof PRESETS)[number][0];
type FilterPreset = QuickPreset | "custom";

type Props = {
  location: string; branches: string[]; onLocation: (v: string) => void;
  preset: FilterPreset;
  range: DashboardDateRange;
  onPreset: (p: QuickPreset) => void;
  onCustom: () => void;
  onRangeChange: (range: DashboardDateRange) => void;
  fetching: boolean; onRefresh: () => void;
};

const btn = (on: boolean) => `rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${on ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"}`;

export function DashboardFilters(p: Props) {
  return <section className="exec-filters rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-3.5" aria-label="Dashboard filters">
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 lg:flex-1">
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
        <button type="button" onClick={p.onCustom} data-testid="button-period-custom" className={btn(p.preset === "custom")}>Custom</button>
        {p.preset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 pl-1" data-testid="custom-date-range">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              From
              <Input
                aria-label="Custom start date"
                type="date"
                value={p.range.from}
                onChange={e => p.onRangeChange({ ...p.range, from: e.target.value })}
                className="h-8 w-[145px] bg-white px-2 text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              To
              <Input
                aria-label="Custom end date"
                type="date"
                value={p.range.to}
                onChange={e => p.onRangeChange({ ...p.range, to: e.target.value })}
                className="h-8 w-[145px] bg-white px-2 text-xs"
              />
            </label>
          </div>
        )}
      </div>
      <div className="flex w-full flex-wrap items-center gap-2.5 sm:justify-end lg:w-auto lg:shrink-0 lg:flex-nowrap">
        <Button variant="outline" size="sm" onClick={p.onRefresh} data-testid="button-refresh-overview" className="h-9 rounded-lg border-slate-200 bg-white px-3 text-slate-700"><RefreshCw className={`mr-2 h-3.5 w-3.5 ${p.fetching ? "animate-spin" : ""}`} />Refresh</Button>
      </div>
    </div>
  </section>;
}
