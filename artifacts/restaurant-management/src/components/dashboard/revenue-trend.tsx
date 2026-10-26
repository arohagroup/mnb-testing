import { useMemo } from "react";
import { CartesianGrid, ComposedChart, Area, Line, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { alignTrend, dateLabel, money } from "@/lib/dashboard-metrics";
import { EmptyState, Panel, compactNumber, tooltipStyle } from "./shared";

export function RevenueTrend({ data, granularity, compareLabel }: { data: ExecutiveOverview; granularity: string; compareLabel: string }) {
  const rows = useMemo(() => alignTrend(data.trend, data.comparison.trend, ["revenue"]), [data.trend, data.comparison.trend]);
  const hasData = data.trend.some(p => p.revenue !== 0) || data.comparison.trend.some(p => p.revenue !== 0);
  const unequal = data.trend.length !== data.comparison.trend.length;
  return <Panel title="Revenue Trend" subtitle={`Posted sales revenue by ${granularity} · ${dateLabel(data.range.from)} to ${dateLabel(data.range.to)} · ${data.location === "all" ? "all locations" : data.location}`}>
    <div className="h-[290px] w-full">
      {hasData ? <ResponsiveContainer width="100%" height="100%"><ComposedChart data={rows} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
        <defs><linearGradient id="execRevFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6c63ff" stopOpacity={0.22} /><stop offset="95%" stopColor="#6c63ff" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid stroke="#edf0f5" vertical={false} strokeDasharray="3 5" />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} tickFormatter={compactNumber} />
        <Tooltip {...tooltipStyle} content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const r = payload[0].payload as Record<string, unknown>;
          return <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-lg">
            <p className="font-bold text-slate-700">{String(r.currentLabel ?? "No current bucket")}</p>
            <p className="mt-1 text-indigo-700">Revenue: {r.revenue == null ? "No bucket" : money(r.revenue as number)}</p>
            <p className="mt-1 text-slate-500">{compareLabel} · {String(r.priorLabel ?? "No comparison bucket")}: {r.prev_revenue == null ? "No bucket" : money(r.prev_revenue as number)}</p>
          </div>;
        }} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 11 }} />
        <Area type="monotone" dataKey="revenue" name="Current period" stroke="#6c63ff" strokeWidth={2.5} fill="url(#execRevFill)" connectNulls={false} />
        <Line type="monotone" dataKey="prev_revenue" name={compareLabel} stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} />
      </ComposedChart></ResponsiveContainer> : <EmptyState title="No posted revenue in this range" detail="Neither the selected period nor its comparison has posted sales for this location." height="h-full" />}
    </div>
    {unequal && hasData && <p className="mt-2 text-[11px] text-slate-500">Periods have different bucket counts ({data.trend.length} vs {data.comparison.trend.length}). Comparison is aligned by bucket position; unmatched buckets are left blank.</p>}
  </Panel>;
}
