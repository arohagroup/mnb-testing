import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { MapPin } from "lucide-react";
import { api } from "@/lib/api";
import { LOCATION_NAMES, type LocationFilter } from "@/context/location-context";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Panel, EmptyState } from "./shared";

const tone = (s: string) => /occupied/i.test(s) ? "border-indigo-300 bg-indigo-50 text-indigo-800" : /reserved/i.test(s) ? "border-amber-300 bg-amber-50 text-amber-800" : /available/i.test(s) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600";

export function FloorStatus() {
  const [location, setLocation] = useState<LocationFilter>("all");
  const tablesQuery = useQuery({
    queryKey: ["executive-floor-tables", location],
    queryFn: () => api.analytics.floorTables(location),
    refetchInterval: 60_000,
  });
  const tables = tablesQuery.data ?? [];
  const count = (status: string) => tables.filter(table => table.status === status).length;
  const locationLabel = location === "all" ? "all locations" : location;

  return <Panel title="Floor Status" subtitle={`Live now · ${locationLabel}. Not filtered by the selected period.`}
    action={<Link href="/tables" className="text-xs font-semibold text-indigo-600 hover:underline">Open tables</Link>}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2 text-xs">{[["Occupied", count("Occupied")], ["Reserved", count("Reserved")], ["Available", count("Available")], ["Total", tables.length]].map(([label, value]) => <span key={label} className="rounded-lg bg-slate-50 px-3 py-1.5 text-slate-600">{label} <b className="ml-1 tabular-nums text-slate-800">{value}</b></span>)}</div>
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-slate-500">Floor location</span>
        <Select value={location} onValueChange={value => setLocation(value as LocationFilter)}>
          <SelectTrigger aria-label="Filter floor status by location" data-testid="select-floor-location" className="h-9 w-[176px] rounded-lg border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-sm focus:ring-indigo-500">
            <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end" className="max-h-72 min-w-[176px] rounded-xl border-slate-200 p-1 shadow-lg">
            <SelectItem value="all" className="rounded-lg text-xs focus:bg-indigo-50 focus:text-indigo-700">All locations</SelectItem>
            {LOCATION_NAMES.map(name => <SelectItem key={name} value={name} className="rounded-lg text-xs focus:bg-indigo-50 focus:text-indigo-700">{name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </div>
    {tablesQuery.isLoading ? <p className="py-8 text-center text-xs text-slate-500">Loading live floor status…</p>
      : tablesQuery.isError ? <p role="alert" className="py-8 text-center text-xs text-rose-700">Floor status could not be loaded. Refresh the dashboard to try again.</p>
      : tables.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8" data-testid="grid-floor-tables">
        {tables.map(t => <div key={t.id} className={`rounded-lg border p-2 ${tone(String(t.status))}`}><p className="text-sm font-bold">Table {t.number}</p><p className="text-[10px]">{t.status}</p><p className="mt-0.5 truncate text-[10px] opacity-80">{t.zone} · {t.capacity} seats</p>{location === "all" && <p className="truncate text-[10px] opacity-70">{t.location}</p>}</div>)}
      </div> : <EmptyState title="No tables configured" detail={`No tables exist for ${locationLabel}.`} height="h-28" />}
  </Panel>;
}
