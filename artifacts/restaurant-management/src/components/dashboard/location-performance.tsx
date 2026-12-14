import { useMemo, useState } from "react";
import { Bar, BarChart, Cell, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ExecutiveOverview, ExecutiveOverviewLocation } from "@workspace/api-client-react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { LOCATION_NAMES } from "@/context/location-context";
import { change, count, money, signedMoney } from "@/lib/dashboard-metrics";
import { ChangeChip, EmptyState, Panel, Segmented, compactNumber, tooltipStyle } from "./shared";

type Key = "revenue" | "grossProfit" | "profit" | "orders";
const RankingSwitch = Segmented<Key>;
const KEYS = [["revenue", "Revenue"], ["grossProfit", "Gross profit"], ["profit", "Net profit"], ["orders", "Orders"]] as const;
const prevKey = { revenue: "previousRevenue", grossProfit: "previousGrossProfit", profit: "previousProfit", orders: "previousOrders" } as const;
const fmt = (k: Key, v: number) => k === "orders" ? count(v) : money(v);

export function LocationPerformance({ rows, compareLabel }: { rows: ExecutiveOverview["locationPerformance"]; compareLabel: string }) {
  const [metric, setMetric] = useState<Key>("revenue");
  const [selected, setSelected] = useState<string | null>(null);
  const label = KEYS.find(k => k[0] === metric)![1];
  const canonical = new Set<string>(LOCATION_NAMES);
  const otherRows = rows.filter(row => !canonical.has(row.name));
  const sorted = rows.filter(row => canonical.has(row.name))
    .sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name));
  const hasNegative = sorted.some(r => r[metric] < 0);
  const total = sorted.reduce((s, r) => s + r[metric], 0);
  const share = (r: ExecutiveOverviewLocation) => !hasNegative && total > 0 ? `${((r[metric] / total) * 100).toFixed(1)}%` : null;
  const sel = selected ? sorted.find(r => r.name === selected) ?? null : null;
  const high = sorted[0], low = sorted[sorted.length - 1];
  const allZero = sorted.every(r => r.revenue === 0 && r.orders === 0 && r.profit === 0 && r.grossProfit === 0);

  const columns = useMemo<DataTableColumn<ExecutiveOverviewLocation>[]>(() => [
    {
      field: "name",
      headerName: "Location",
      filterable: true,
      minWidth: 150,
      flex: 1.3,
      cellRenderer: ({ data }: { data?: ExecutiveOverviewLocation }) => {
        if (!data) return null;
        return (
          <span className="font-semibold text-slate-700">
            {data.name}
            {data.name === high?.name && sorted.length > 1 && !allZero && (
              <span className="ml-1.5 rounded bg-slate-100 px-1 text-[9px] font-bold text-slate-500">Highest</span>
            )}
            {data.name === low?.name && sorted.length > 1 && !allZero && (
              <span className="ml-1.5 rounded bg-slate-100 px-1 text-[9px] font-bold text-slate-500">Lowest</span>
            )}
          </span>
        );
      },
    },
    { field: "revenue", headerName: "Revenue", dataType: "currency", filterable: true, minWidth: 115 },
    { field: "orders", headerName: "Orders", dataType: "number", filterable: true, minWidth: 90 },
    { field: "grossProfit", headerName: "Gross profit", dataType: "currency", minWidth: 115 },
    { field: "profit", headerName: "Net profit", dataType: "currency", filterable: true, minWidth: 115 },
    {
      colId: "share",
      headerName: "Share",
      dataType: "percent",
      minWidth: 85,
      valueGetter: ({ data }) => (data && !hasNegative && total > 0 ? (data[metric] / total) * 100 : null),
      valueFormatter: ({ value }) => (value === null || value === undefined ? "n/a" : `${Number(value).toFixed(1)}%`),
    },
    {
      colId: "change",
      headerName: `${label} change`,
      minWidth: 110,
      headerClass: "ag-right-aligned-header",
      cellClass: "text-right",
      valueGetter: ({ data }) => (data ? change(data[metric], data[prevKey[metric]]).delta : 0),
      cellRenderer: ({ data }: { data?: ExecutiveOverviewLocation }) =>
        data ? <ChangeChip current={data[metric]} previous={data[prevKey[metric]]} /> : null,
    },
  ], [allZero, hasNegative, high?.name, label, low?.name, metric, sorted.length, total]);

  return <Panel title="Location Performance" subtitle="Eight restaurant branches · selected period vs comparison"
    action={<RankingSwitch label="Location metric" value={metric} onChange={setMetric} testId="button-location-metric" options={KEYS} />}>
    {!sorted.length ? <EmptyState title="No restaurant branches for this selection" detail="No current branch data returned for this selection." /> : <>
      {allZero && <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">No posted activity for any location in this period.</p>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div style={{ height: Math.max(220, sorted.length * 42 + 30) }} data-testid="chart-location-bars">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={sorted} layout="vertical" margin={{ top: 4, right: 70, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#edf0f5" horizontal={false} strokeDasharray="3 5" />
            <XAxis type="number" tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} tickFormatter={compactNumber} />
            <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: "#475569" }} axisLine={false} tickLine={false} interval={0} />
            <ReferenceLine x={0} stroke="#cbd5e1" />
            <Tooltip {...tooltipStyle} cursor={{ fill: "#f5f6fa" }} formatter={(v: number) => fmt(metric, v)} />
            <Bar dataKey={metric} name={label} radius={3} barSize={18} cursor="pointer" onClick={(d: { name?: string }) => d?.name && setSelected(d.name)}>
              {sorted.map(r => <Cell key={r.name} fill={r.name === selected ? "#4338ca" : r[metric] < 0 ? "#ef6262" : "#8b84ff"} />)}
              <LabelList dataKey={metric} position="right" formatter={(v: number) => metric === "orders" ? v.toLocaleString() : compactNumber(v)} style={{ fontSize: 10, fill: "#475569" }} />
            </Bar>
          </BarChart></ResponsiveContainer>
        </div>
        <div className="space-y-3">
          {sel ? <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3" data-testid="location-drilldown">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-800">{sel.name}</h3>
              <Button size="sm" variant="outline" onClick={() => setSelected(null)} data-testid="button-location-back" className="h-7 border-indigo-200 bg-white px-2 text-xs"><ArrowLeft className="mr-1 h-3 w-3" />All locations</Button></div>
            <dl className="mt-2 grid grid-cols-2 gap-2">
              {KEYS.map(([k, l]) => { const prior = sel[prevKey[k]]; const c = change(sel[k], prior); return <div key={k} className="rounded-md bg-white p-2"><dt className="text-[10px] font-semibold text-slate-500">{l}</dt><dd className="text-sm font-bold tabular-nums text-slate-800">{fmt(k, sel[k])}</dd>
                <dd className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500"><ChangeChip current={sel[k]} previous={prior} />{k !== "orders" ? signedMoney(c.delta) : ""}</dd></div>; })}
            </dl>
            <p className="mt-2 text-[10px] text-slate-500">Compared with {compareLabel.toLowerCase()}.</p>
          </div> : <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <p>Select a branch bar or table row to see its detail here.</p>
            {!allZero && sorted.length > 1 && <ul className="mt-2 space-y-1"><li><b>Highest {label.toLowerCase()}:</b> {high.name} ({fmt(metric, high[metric])})</li><li><b>Lowest {label.toLowerCase()}:</b> {low.name} ({fmt(metric, low[metric])})</li></ul>}
            <p className="mt-2 text-[10px] text-slate-400">Ranking reflects scale only. Branches differ in size, so rank is not a judgement on performance; use the change columns for context.</p>
            {hasNegative ? <p className="mt-1 text-[10px] text-slate-400">Contribution is not shown because some totals are negative.</p> : total <= 0 && <p className="mt-1 text-[10px] text-slate-400">Contribution is not shown because the total is zero.</p>}
          </div>}
        </div>
      </div>
      <div className="mt-4">
        <DataTable
          data={sorted}
          columns={columns}
          exportFilename="location_performance"
          ariaLabel="Location performance"
          data-testid="table-location-performance"
          onRowClicked={(row) => setSelected(row.name)}
          getRowId={(row) => row.name}
        />
      </div>
    </>}
    {otherRows.length > 0 && <p role="note" className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
      {otherRows.length} historical or support location{otherRows.length === 1 ? "" : "s"} are not ranked as restaurants.
      Their {label.toLowerCase()} total is {fmt(metric, otherRows.reduce((sum, row) => sum + row[metric], 0))}; they remain included in all-location totals.
    </p>}
  </Panel>;
}
