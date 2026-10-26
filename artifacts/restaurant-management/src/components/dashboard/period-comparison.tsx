import { Bar, BarChart, Cell, ResponsiveContainer, XAxis, YAxis } from "recharts";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { rangeDays, type DashboardDateRange } from "@/lib/dashboard-date-ranges";
import { change, count, dailyAverage, dateLabel, money, pctText, signedMoney } from "@/lib/dashboard-metrics";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { ChangeChip, Panel } from "./shared";

export function PeriodComparison({ data, compareLabel }: { data: ExecutiveOverview; compareLabel: string }) {
  const cur: DashboardDateRange = data.range, prev: DashboardDateRange = data.comparison.range;
  const cd = rangeDays(cur), pd = rangeDays(prev);
  const unequal = cd !== pd;
  const items = [
    { label: "Revenue", c: data.summary.revenue, p: data.comparison.summary.revenue, fmt: money, avg: true },
    { label: "Orders", c: data.periodOrders, p: data.comparison.orders, fmt: (v: number) => count(v), avg: true, avgFmt: (v: number) => v.toLocaleString("en-BH", { maximumFractionDigits: 1 }) },
    { label: "Gross profit", c: data.summary.grossProfit, p: data.comparison.summary.grossProfit, fmt: money, avg: true },
    { label: "Net profit", c: data.summary.netProfit, p: data.comparison.summary.netProfit, fmt: money, avg: true },
  ];
  return <Panel title="Period Comparison" subtitle={`Selected period vs ${compareLabel.toLowerCase()}`}>
    <div className="mb-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
      <div className="rounded-lg bg-indigo-50 px-3 py-2 text-indigo-900"><b>Current</b> · {dateLabel(cur.from)} – {dateLabel(cur.to)} · {cd} day{cd === 1 ? "" : "s"}</div>
      <div className="rounded-lg bg-slate-100 px-3 py-2 text-slate-700"><b>Comparison</b> · {dateLabel(prev.from)} – {dateLabel(prev.to)} · {pd} day{pd === 1 ? "" : "s"}</div>
    </div>
    {unequal && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Periods have different lengths ({cd} vs {pd} days). Totals are not like-for-like; compare the daily averages.</p>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map(it => {
        const ch = change(it.c, it.p);
        const Icon = ch.direction === "up" ? ArrowUpRight : ch.direction === "down" ? ArrowDownRight : Minus;
        const word = ch.direction === "up" ? "Increase" : ch.direction === "down" ? "Decrease" : "No change";
        const avgFmt = it.avgFmt ?? ((v: number) => money(v));
        const chart = [{ n: "Current", v: it.c }, { n: "Prior", v: it.p }];
        return <div key={it.label} className="rounded-lg border border-slate-100 p-3" data-testid={`comparison-${it.label.toLowerCase().replace(/\s/g, "-")}`}>
          <div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-600">{it.label}</p><ChangeChip current={it.c} previous={it.p} /></div>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-slate-900">{it.fmt(it.c)}</p>
          <p className="text-[11px] text-slate-500">Prior {it.fmt(it.p)}</p>
          <div className="h-[54px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart} layout="vertical" margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <XAxis type="number" hide domain={[Math.min(0, it.c, it.p), Math.max(0, it.c, it.p)]} /><YAxis type="category" dataKey="n" width={46} tick={{ fontSize: 10, fill: "#8390a1" }} axisLine={false} tickLine={false} />
            <Bar dataKey="v" radius={3} barSize={9}>{chart.map((e, i) => <Cell key={e.n} fill={i === 0 ? "#6c63ff" : "#b8c0d0"} />)}</Bar></BarChart></ResponsiveContainer></div>
          <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700"><Icon className="h-3 w-3" aria-hidden="true" />{word}: {it.label === "Orders" ? (ch.delta == null ? "n/a" : `${ch.delta > 0 ? "+" : ""}${ch.delta.toLocaleString("en-BH")}`) : signedMoney(ch.delta)} ({pctText(ch.pct)})</div>
          {it.avg && <p className="mt-1 text-[10px] text-slate-500">Daily avg {avgFmt(dailyAverage(it.c, cur))} vs {avgFmt(dailyAverage(it.p, prev))}</p>}
        </div>;
      })}
    </div>
  </Panel>;
}
