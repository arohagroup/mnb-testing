import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { alignTrend, money } from "@/lib/dashboard-metrics";
import { EmptyState, Panel, Segmented, compactNumber, tooltipStyle } from "./shared";

const METRICS = [["revenue", "Revenue"], ["cogs", "COGS"], ["operatingExpenses", "Operating expenses"], ["netProfit", "Net profit"]] as const;
type Metric = typeof METRICS[number][0];
type View = "summary" | "time";
// Typed component aliases avoid generic JSX, which the preview metadata transform cannot handle.
const ViewSwitch = Segmented<View>;
const MetricSwitch = Segmented<Metric>;

export function PnlChart({ data, compareLabel, granularity }: { data: ExecutiveOverview; compareLabel: string; granularity: string }) {
  const [view, setView] = useState<View>("summary");
  const [metric, setMetric] = useState<Metric>("netProfit");
  const summaryRows = METRICS.map(([key, label]) => ({ label, current: data.summary[key], prior: data.comparison.summary[key] }));
  const timeRows = useMemo(() => alignTrend(data.trend, data.comparison.trend, [metric]), [data.trend, data.comparison.trend, metric]);
  const metricLabel = METRICS.find(m => m[0] === metric)![1];
  const empty = METRICS.every(([k]) => data.summary[k] === 0 && data.comparison.summary[k] === 0);
  return <Panel title="Profit & Loss" subtitle={`Posted accounting only · current vs ${compareLabel.toLowerCase()}`}
    action={<div className="flex flex-wrap gap-2"><ViewSwitch label="P&L view" value={view} onChange={setView} testId="button-pnl-view" options={[["summary", "Summary"], ["time", `By ${granularity}`]]} />
      {view === "time" && <MetricSwitch label="P&L metric" value={metric} onChange={setMetric} testId="button-pnl-metric" options={METRICS.map(([k, l]) => [k, l] as const)} />}</div>}>
    <div className="h-[290px] w-full">
      {empty ? <EmptyState title="No posted P&L activity" detail="No posted revenue, cost or expense in the selected or comparison period." height="h-full" /> :
        <ResponsiveContainer width="100%" height="100%">
          {view === "summary" ? <BarChart data={summaryRows} margin={{ top: 8, right: 8, left: -10, bottom: 0 }} barGap={4}>
            <CartesianGrid stroke="#edf0f5" vertical={false} strokeDasharray="3 5" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} tickFormatter={compactNumber} />
            <ReferenceLine y={0} stroke="#cbd5e1" />
            <Tooltip {...tooltipStyle} formatter={(v: number) => money(v)} cursor={{ fill: "#f5f6fa" }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="current" name="Current period" fill="#6c63ff" radius={[3, 3, 0, 0]} />
            <Bar dataKey="prior" name={compareLabel} fill="#b8c0d0" radius={[3, 3, 0, 0]} />
          </BarChart> : <BarChart data={timeRows} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
            <CartesianGrid stroke="#edf0f5" vertical={false} strokeDasharray="3 5" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} minTickGap={20} />
            <YAxis tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} tickFormatter={compactNumber} />
            <ReferenceLine y={0} stroke="#cbd5e1" />
            <Tooltip {...tooltipStyle} cursor={{ fill: "#f5f6fa" }} formatter={(v: unknown) => typeof v === "number" ? money(v) : "No bucket"} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey={metric} name={`${metricLabel} (current)`} fill="#6c63ff" radius={[3, 3, 0, 0]} />
            <Bar dataKey={`prev_${metric}`} name={`${metricLabel} (${compareLabel})`} fill="#b8c0d0" radius={[3, 3, 0, 0]} />
          </BarChart>}
        </ResponsiveContainer>}
    </div>
    <p className="mt-2 text-[11px] text-slate-500">Operating expenses and net profit come from posted journals. Negative values fall below the zero line.</p>
  </Panel>;
}
