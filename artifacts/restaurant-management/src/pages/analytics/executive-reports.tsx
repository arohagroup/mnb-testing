import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp, ShoppingCart, Package, Percent, MapPin, Star } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell, RadialBarChart, RadialBar, Legend,
} from "recharts";
import { Card } from "@/components/ui/card";
import {
  AnalyticsReportError,
  AnalyticsReportFilters,
  fetchAnalyticsReport,
  useAnalyticsReportFilters,
} from "@/components/analytics-report-filters";

const COLORS = ["#6366f1","#10b981","#f59e0b","#3b82f6","#ef4444","#8b5cf6"];

function fmt(n: number) {
  if (!n) return "BHD 0";
  if (n >= 1000) return "BHD " + (n / 1000).toFixed(1) + "K";
  return "BHD " + n.toFixed(3);
}

function pct(n: number) { return (n ?? 0).toFixed(1) + "%"; }

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: {typeof p.value === "number" && p.value > 100 ? fmt(p.value) : p.value}
        </p>
      ))}
    </div>
  );
}

export default function ExecutiveReports() {
  const filters = useAnalyticsReportFilters();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["analytics-executive", filters.queryString],
    queryFn: () => fetchAnalyticsReport("/api/analytics/executive", filters.queryString),
  });

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (isError) return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Executive Reports</h1>
      <AnalyticsReportFilters filters={filters}/>
      <AnalyticsReportError error={error}/>
    </div>
  );

  const {
    sales, inventory, locationPerformance, topProducts, channels, costs,
    supportLocationCount = 0, supportLocationRevenue = 0,
  } = data ?? {};

  const kpis = [
    { label: "Total Revenue",    value: fmt(sales?.total_revenue ?? 0),            sub: `${sales?.total_orders ?? 0} orders`,      icon: <TrendingUp className="w-4 h-4 text-indigo-500"/>,  bg: "bg-indigo-50" },
    { label: "Avg POS Order Value", value: fmt(sales?.avg_order_value ?? 0),        sub: "gross POS per transaction",                icon: <ShoppingCart className="w-4 h-4 text-emerald-500"/>, bg: "bg-emerald-50" },
    { label: "Stock Value",      value: fmt(inventory?.stock_value ?? 0),           sub: `${inventory?.at_risk ?? 0} at risk · ${inventory?.valuation_review_count ?? 0} valuation review`, icon: <Package className="w-4 h-4 text-amber-500"/>,      bg: "bg-amber-50" },
    { label: "Avg Gross Margin", value: pct(costs?.avg_margin_pct ?? 0),            sub: "across all products",                      icon: <Percent className="w-4 h-4 text-rose-500"/>,       bg: "bg-rose-50" },
    { label: "Branches",         value: (sales?.locations ?? 0).toString(),         sub: "active locations",                         icon: <MapPin className="w-4 h-4 text-blue-500"/>,        bg: "bg-blue-50" },
    { label: "Food Cost",        value: fmt(costs?.total_food_cost ?? 0),           sub: `vs ${fmt(costs?.total_pm_revenue ?? 0)} PMix revenue`, icon: <Star className="w-4 h-4 text-purple-500"/>, bg: "bg-purple-50" },
  ];

  const totalRevenue = (locationPerformance ?? []).reduce((s: number, l: any) => s + l.revenue, 0);
  const totalChannelRev = (channels ?? []).reduce((s: number, c: any) => s + c.revenue, 0);

  // Cost vs Revenue donut data
  const foodCost = costs?.total_food_cost ?? 0;
  const pmRev    = costs?.total_pm_revenue ?? 0;
  const margin   = pmRev > 0 ? pmRev - foodCost : 0;
  const costPieData = [
    { name: "Gross Margin", value: Math.round(margin), fill: "#10b981" },
    { name: "Food Cost",    value: Math.round(foodCost), fill: "#ef4444" },
  ];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Executive Reports</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Top-level KPIs, location ranking, and profitability overview</p>
      </div>
      <AnalyticsReportFilters filters={filters}/>
      <p className="text-xs text-muted-foreground">
        Posted journal revenue and restaurant rankings use these filters. Orders, average POS order value, and top products use POS data. Stock value is a live snapshot; product-mix and cost data have no transaction dates.
      </p>
      {supportLocationRevenue !== 0 && (
        <p className="text-xs text-muted-foreground">
          {fmt(supportLocationRevenue)} from {supportLocationCount} support or historical location(s) is included in total revenue, but not in restaurant rankings.
        </p>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {kpis.map(k => (
          <Card key={k.label} className="p-4 flex items-center gap-3">
            <div className={`p-2.5 rounded-xl ${k.bg} shrink-0`}>{k.icon}</div>
            <div>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="font-bold text-xl">{k.value}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">{k.sub}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Location Revenue Ranking */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Branch Revenue Ranking</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={locationPerformance} layout="vertical" barSize={18}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
              <XAxis type="number" tickFormatter={v => "BHD "+(v/1000).toFixed(0)+"K"} tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis dataKey="location" type="category" tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={90}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="revenue" name="Revenue" radius={[0,4,4,0]}>
                {(locationPerformance ?? []).map((_: any, i: number) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]}/>
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          {/* Share breakdown */}
          <div className="mt-3 space-y-1.5">
            {(locationPerformance ?? []).map((l: any, i: number) => {
              const share = totalRevenue > 0 ? (l.revenue / totalRevenue * 100) : 0;
              return (
                <div key={l.location} className="flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length]}}/>
                  <span className="flex-1 truncate">{l.location}</span>
                  <span className="text-muted-foreground">{l.orders} orders</span>
                  <span className="font-semibold w-10 text-right">{share.toFixed(1)}%</span>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Margin vs Cost */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue Structure</h3>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width={180} height={180}>
              <PieChart>
                <Pie data={costPieData} dataKey="value" nameKey="name" cx="50%" cy="50%"
                  outerRadius={80} innerRadius={50} labelLine={false}>
                  {costPieData.map((entry, i) => <Cell key={i} fill={entry.fill}/>)}
                </Pie>
                <Tooltip formatter={(v: any) => fmt(v)}/>
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-4">
              {costPieData.map(d => (
                <div key={d.name}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: d.fill}}/>
                      {d.name}
                    </span>
                    <span>{fmt(d.value)}</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full">
                    <div className="h-full rounded-full"
                      style={{ width: `${pmRev > 0 ? (d.value / pmRev * 100) : 0}%`, background: d.fill}}/>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {pmRev > 0 ? (d.value / pmRev * 100).toFixed(1) : 0}% of product mix revenue
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Products */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Top 5 Products by Revenue</h3>
          <div className="space-y-3">
            {(topProducts ?? []).map((p: any, i: number) => (
              <div key={p.name} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                  style={{ background: COLORS[i % COLORS.length]}}>
                  {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between text-xs mb-0.5">
                    <span className="font-medium truncate">{p.name}</span>
                    <span className="text-indigo-600 font-semibold shrink-0 ml-2">{fmt(p.revenue)}</span>
                  </div>
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>
                      {p.qty.toLocaleString()} sold
                      {p.margin_pct == null ? " · Margin unavailable" : ` · ${pct(p.margin_pct)} margin`}
                    </span>
                  </div>
                  <div className="h-1 bg-muted rounded-full mt-1">
                    <div className="h-full rounded-full" style={{
                      width: `${(topProducts ?? [])[0]?.revenue > 0 ? (p.revenue / (topProducts ?? [])[0].revenue * 100) : 0}%`,
                      background: COLORS[i % COLORS.length]
                    }}/>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Channel Revenue */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Sales Channel</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={channels} barSize={28}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
              <XAxis dataKey="channel" tick={{ fontSize: 11 }} tickLine={false} axisLine={false}/>
              <YAxis tickFormatter={v => (v/1000).toFixed(0)+"K"} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={44}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="revenue" name="Revenue" radius={[4,4,0,0]}>
                {(channels ?? []).map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 space-y-1">
            {(channels ?? []).map((c: any, i: number) => {
              const share = totalChannelRev > 0 ? (c.revenue / totalChannelRev * 100) : 0;
              return (
                <div key={c.channel} className="flex justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length]}}/>
                    {c.channel}
                  </span>
                  <span>{share.toFixed(1)}% · {fmt(c.revenue)}</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
