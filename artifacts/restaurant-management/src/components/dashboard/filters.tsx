import { CalendarDays, ChevronDown, MapPin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DashboardPreset } from "@/lib/dashboard-date-ranges";

const PRESETS = [["today", "Today"], ["7d", "Last 7 days"], ["wtd", "This week"], ["mtd", "This month"], ["ytd", "This year"]] as const;

type Props = {
  location: string; branches: string[]; onLocation: (v: string) => void;
  preset: Exclude<DashboardPreset, "custom" | "fytd">;
  onPreset: (p: Exclude<DashboardPreset, "custom" | "fytd">) => void;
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
      </div>
      <div className="flex w-full flex-wrap items-center gap-2.5 sm:justify-end lg:w-auto lg:shrink-0 lg:flex-nowrap">
        <Button variant="outline" size="sm" onClick={p.onRefresh} data-testid="button-refresh-overview" className="h-9 rounded-lg border-slate-200 bg-white px-3 text-slate-700"><RefreshCw className={`mr-2 h-3.5 w-3.5 ${p.fetching ? "animate-spin" : ""}`} />Refresh</Button>
      </div>
    </div>
  </section>;
}
