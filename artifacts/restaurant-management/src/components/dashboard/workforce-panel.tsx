import { Link } from "wouter";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { dateLabel } from "@/lib/dashboard-metrics";
import { Panel } from "./shared";

type Workforce = ExecutiveOverview["workforce"];
type WorkforceBranch = Workforce["branches"][number];

const WORKFORCE_COLUMNS: DataTableColumn<WorkforceBranch>[] = [
  { field: "name", headerName: "Location", filterable: true, minWidth: 140, flex: 1.4, cellClass: "font-medium text-slate-700" },
  { field: "totalStaff", headerName: "Total", dataType: "number", filterable: true, minWidth: 80, cellClass: "font-semibold" },
  { field: "storeStaff", headerName: "Store", dataType: "number", minWidth: 80 },
  { field: "warehouseStaff", headerName: "Warehouse", dataType: "number", minWidth: 95 },
  { field: "officeStaff", headerName: "Office", dataType: "number", minWidth: 80 },
];

export function WorkforcePanel({ data, location }: { data: Workforce; location: string }) {
  const cards = [
    ["Total staff", data.totalStaff, "text-slate-900"],
    ["Active", data.activeStaff, "text-emerald-700"],
    ["On vacation", data.onVacationStaff, "text-amber-700"],
    ["Inactive", data.inactiveStaff, "text-slate-500"],
  ] as const;

  return <Panel
    title="Workforce Overview"
    subtitle={`Current staff snapshot as of ${dateLabel(data.asOf)} · ${location === "all" ? "All locations" : location}`}
    action={<Link href="/hr/employees" className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">View employees</Link>}
  >
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <span className="text-[11px] text-slate-500">{data.syntheticStaff} synthetic employee records · aggregated counts only</span>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {cards.map(([label, count, color]) => <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
        <p className="text-[10px] font-semibold text-slate-500">{label}</p>
        <p className={`mt-1 text-xl font-bold tabular-nums ${color}`}>{count.toLocaleString()}</p>
      </div>)}
    </div>
    <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(260px,0.75fr)]">
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Staff by location and work area</h3>
        {data.branches.length ? (
          <DataTable
            data={data.branches}
            columns={WORKFORCE_COLUMNS}
            exportFilename="workforce_by_location"
            ariaLabel="Staff by location and work area"
            getRowId={(row) => row.name}
          />
        ) : <p className="rounded-lg bg-slate-50 px-3 py-4 text-xs text-slate-500">No employee records for this location.</p>}
      </div>
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Nationality breakdown</h3>
        {data.nationalities.length ? <ul className="space-y-2">
          {data.nationalities.map(row => <li key={row.nationality} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs">
            <span className="truncate text-slate-600">{row.nationality}</span><span className="font-semibold tabular-nums text-slate-800">{row.count}</span>
          </li>)}
        </ul> : <p className="rounded-lg bg-slate-50 px-3 py-4 text-xs text-slate-500">No nationality data available.</p>}
        <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700">Store {data.storeStaff}</span>
          <span className="rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">Warehouse {data.warehouseStaff}</span>
          <span className="rounded-full bg-violet-50 px-2.5 py-1 text-violet-700">Office {data.officeStaff}</span>
        </div>
      </div>
    </div>
  </Panel>;
}
