import type { ExecutiveOverview } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Panel, EmptyState } from "./shared";

const tone = (s: string) => /occupied/i.test(s) ? "border-indigo-300 bg-indigo-50 text-indigo-800" : /reserved/i.test(s) ? "border-amber-300 bg-amber-50 text-amber-800" : /available/i.test(s) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600";

export function FloorStatus({ data }: { data: ExecutiveOverview }) {
  const o = data.operations;
  return <Panel title="Floor Status" subtitle={`Live now · ${data.location === "all" ? "all locations" : data.location}. Not filtered by the selected period.`}
    action={<Link href="/tables" className="text-xs font-semibold text-indigo-600 hover:underline">Open tables</Link>}>
    <div className="mb-3 flex flex-wrap gap-2 text-xs">{[["Occupied", o.occupiedTables], ["Reserved", o.reservedTables], ["Available", o.availableTables], ["Total", o.totalTables]].map(([l, v]) => <span key={l} className="rounded-lg bg-slate-50 px-3 py-1.5 text-slate-600">{l} <b className="ml-1 tabular-nums text-slate-800">{v}</b></span>)}</div>
    {o.tables.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8" data-testid="grid-floor-tables">
      {o.tables.map(t => <div key={t.id} className={`rounded-lg border p-2 ${tone(t.status)}`}><p className="text-sm font-bold">Table {t.number}</p><p className="text-[10px]">{t.status}</p><p className="mt-0.5 truncate text-[10px] opacity-80">{t.zone} · {t.capacity} seats</p>{data.location === "all" && <p className="truncate text-[10px] opacity-70">{t.location}</p>}</div>)}
    </div> : <EmptyState title="No tables configured" detail="No tables exist for this location." height="h-28" />}
  </Panel>;
}
