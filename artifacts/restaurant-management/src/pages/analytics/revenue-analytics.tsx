import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp, TrendingDown, DollarSign, Percent } from "lucide-react";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend,
} from "recharts";
import { Card } from "@/components/ui/card";
import {
  AnalyticsReportError,
  AnalyticsReportFilters,
  fetchAnalyticsReport,
  useAnalyticsReportFilters,
} from "@/components/analytics-report-filters";

const COLORS = ["#6366f1","#10b981","#f59e0b","#3b82f6","#ef4444","#8b5cf6","#ec4899","#14b8a6"];

function fmt(n: number) {
  return "BHD " + Number(n ?? 0).toLocaleString("en-US", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
}

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: {p.name === "Orders" ? p.value : fmt(p.value)}
        </p>
      ))}
    </div>
  );
}

export default function RevenueAnalytics() {
  const filters = useAnalyticsReportFilters();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["analytics-revenue", filters.queryString],
    queryFn: () => fetchAnalyticsReport("/api/analytics/revenue", filters.queryString),
  });

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (isError) return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Revenue Analytics</h1>
      <AnalyticsReportFilters filters={filters}/>
      <AnalyticsReportError error={error}/>
    </div>
  );

  const {
    kpis: reportKpis,
    weeklyTrend,
    monthlyTrend,
    byLocation,
    byCategory,
    byShift,
    supportLocationCount,
    supportLocationRevenue,
  } = data ?? {};

  const totalRevenue = Number(reportKpis?.postedRevenue ?? 0);
  const totalOrders = Number(reportKpis?.totalOrders ?? 0);
  const avgOrder = Number(reportKpis?.avgPosOrderValue ?? 0);
  const topDay       = [...(weeklyTrend ?? [])].sort((a, b) => b.revenue - a.revenue)[0];
  const topLocation  = (byLocation ?? [])[0];

  const kpis = [
    { label: "Revenue in Period", value: fmt(totalRevenue),        sub: `${totalOrders.toLocaleString()} POS orders · posted`, color: "text-indigo-600",  bg: "bg-indigo-50",  icon: <DollarSign className="w-4 h-4 text-indigo-500"/> },
    { label: "Avg POS Order Value", value: fmt(avgOrder),           sub: "gross POS amount per order",      color: "text-emerald-600", bg: "bg-emerald-50", icon: <TrendingUp className="w-4 h-4 text-emerald-500"/> },
    { label: "Peak Day",         value: topDay?.day ?? "—",        sub: fmt(topDay?.revenue ?? 0),         color: "text-amber-600",   bg: "bg-amber-50",   icon: <TrendingUp className="w-4 h-4 text-amber-500"/> },
    { label: "Top Location",     value: topLocation?.location?.replace("Restaurant","R") ?? "—", sub: fmt(topLocation?.revenue ?? 0), color: "text-rose-600", bg: "bg-rose-50", icon: <Percent className="w-4 h-4 text-rose-500"/> },
  ];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Revenue Analytics</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Revenue trends, category breakdown, and shift analysis</p>
      </div>
      <AnalyticsReportFilters filters={filters}/>
      <p className="text-xs text-muted-foreground">
        Dated revenue totals and trends use posted journals, matching Executive Overview. Order counts and average POS order value use gross POS transactions. Category and shift mix has no transaction dates.
      </p>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map(k => (
          <Card key={k.label} className="p-4 flex items-center gap-3">
            <div className={`p-2 rounded-lg ${k.bg}`}>{k.icon}</div>
            <div>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className={`font-bold text-lg ${k.color}`}>{k.value}</p>
              <p className="text-[10px] text-muted-foreground">{k.sub}</p>
            </div>
          </Card>
        ))}
      </div>
      {supportLocationCount > 0 && (
        <p role="note" className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
          {supportLocationCount} historical or support location{supportLocationCount === 1 ? "" : "s"} have {fmt(supportLocationRevenue ?? 0)} in posted revenue.
          This remains in the total but is not assigned to the restaurant location chart.
        </p>
      )}

      {/* Monthly Trend */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Monthly Revenue Trend</h3>
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={monthlyTrend}>
            <defs>
              <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.25}/>
                <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
            <XAxis dataKey="month" tick={{ fontSize: 11 }} tickLine={false} axisLine={false}/>
            <YAxis tickFormatter={v => "BHD " + (v/1000).toFixed(0) + "K"} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={72}/>
            <Tooltip content={<Tip/>}/>
            <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#6366f1" fill="url(#revGrad)" strokeWidth={2.5}/>
          </AreaChart>
        </ResponsiveContainer>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Weekly breakdown */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Day of Week</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weeklyTrend} barSize={22}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
              <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false}/>
              <YAxis tickFormatter={v => (v/1000).toFixed(0)+"K"} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={40}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="revenue" name="Revenue" fill="#6366f1" radius={[4,4,0,0]}/>
              <Bar dataKey="orders"  name="Orders"  fill="#10b981" radius={[4,4,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Revenue by Category */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Category</h3>
          <div className="flex items-center gap-4">
            <ResponsiveContainer width={160} height={160}>
              <PieChart>
                <Pie data={byCategory} dataKey="revenue" nameKey="category" cx="50%" cy="50%" outerRadius={70} labelLine={false}>
                  {(byCategory ?? []).map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
                </Pie>
                <Tooltip formatter={(v: any) => fmt(v)}/>
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-1.5 overflow-y-auto max-h-40">
              {(byCategory ?? []).map((c: any, i: number) => (
                <div key={c.category} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length]}}/>
                    <span className="truncate max-w-[90px]">{c.category}</span>
                  </span>
                  <span className="font-medium text-indigo-600 shrink-0">{fmt(c.revenue)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* By Location */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Location</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={byLocation} layout="vertical" barSize={16}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
              <XAxis type="number" tickFormatter={v => (v/1000).toFixed(0)+"K"} tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis dataKey="location" type="category" tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={90}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="revenue" name="Revenue" fill="#10b981" radius={[0,4,4,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* By Shift */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Shift</h3>
          <div className="space-y-3 mt-2">
            {(byShift ?? []).map((s: any, i: number) => {
              const total = (byShift ?? []).reduce((a: number, x: any) => a + x.revenue, 0);
              const pct = total > 0 ? (s.revenue / total * 100) : 0;
              return (
                <div key={s.shift}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium">{s.shift}</span>
                    <span className="text-muted-foreground">{fmt(s.revenue)} · {pct.toFixed(1)}%</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full">
                    <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: COLORS[i % COLORS.length]}}/>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
