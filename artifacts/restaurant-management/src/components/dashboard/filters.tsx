import { MapPin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DashboardDateRange } from "@/lib/dashboard-date-ranges";

const PRESETS = [["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]] as const;
type QuickPreset = (typeof PRESETS)[number][0];
type FilterPreset = QuickPreset | "custom";

type Props = {
  location: string; branches: string[]; onLocation: (v: string) => void;
  preset: FilterPreset;
  range: DashboardDateRange;
  onPreset: (p: QuickPreset) => void;
  onRangeChange: (range: DashboardDateRange) => void;
  fetching: boolean; onRefresh: () => void;
};

const btn = (on: boolean) => `rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${on ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"}`;

export function DashboardFilters(p: Props) {
  return <section className="exec-filters rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-3.5" aria-label="Dashboard filters">
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 lg:flex-1">
        <Select value={p.location} onValueChange={p.onLocation}>
          <SelectTrigger
            aria-label="Filter by location"
            data-testid="select-dashboard-location"
            className="mr-2 h-9 w-[176px] rounded-lg border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-sm focus:ring-indigo-500"
          >
            <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" className="max-h-72 min-w-[176px] rounded-xl border-slate-200 p-1 shadow-lg">
            <SelectItem value="all" className="rounded-lg text-xs focus:bg-indigo-50 focus:text-indigo-700">All locations</SelectItem>
            {p.branches.map(b => <SelectItem key={b} value={b} className="rounded-lg text-xs focus:bg-indigo-50 focus:text-indigo-700">{b}</SelectItem>)}
            {!p.branches.includes(p.location) && p.location !== "all" && <SelectItem value={p.location} className="rounded-lg text-xs focus:bg-indigo-50 focus:text-indigo-700">{p.location}</SelectItem>}
          </SelectContent>
        </Select>
        {PRESETS.map(([id, label]) => <button type="button" key={id} onClick={() => p.onPreset(id)} data-testid={`button-period-${id}`} className={btn(p.preset === id)}>{label}</button>)}
        <label className="flex items-center gap-1.5 pl-1 text-xs font-medium text-slate-500">
          From
          <Input
            aria-label="From date"
            type="date"
            value={p.range.from}
            onChange={e => p.onRangeChange({ ...p.range, from: e.target.value })}
            className="h-8 w-[145px] bg-white px-2 text-xs"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
          To
          <Input
            aria-label="To date"
            type="date"
            value={p.range.to}
            onChange={e => p.onRangeChange({ ...p.range, to: e.target.value })}
            className="h-8 w-[145px] bg-white px-2 text-xs"
          />
        </label>
      </div>
      <div className="flex w-full flex-wrap items-center gap-2.5 sm:justify-end lg:w-auto lg:shrink-0 lg:flex-nowrap">
        <Button variant="outline" size="sm" onClick={p.onRefresh} data-testid="button-refresh-overview" className="h-9 rounded-lg border-slate-200 bg-white px-3 text-slate-700"><RefreshCw className={`mr-2 h-3.5 w-3.5 ${p.fetching ? "animate-spin" : ""}`} />Refresh</Button>
      </div>
    </div>
  </section>;
}
