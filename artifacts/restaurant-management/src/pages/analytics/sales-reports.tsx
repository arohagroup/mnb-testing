import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp, ShoppingCart, MapPin, Star } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  AreaChart, Area, PieChart, Pie, Cell, Legend,
} from "recharts";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import {
  AnalyticsReportError,
  AnalyticsReportFilters,
  fetchAnalyticsReport,
  useAnalyticsReportFilters,
} from "@/components/analytics-report-filters";

const COLORS = ["#6366f1","#10b981","#f59e0b","#3b82f6","#ef4444","#8b5cf6","#ec4899"];

function fmt(n: number) {
  if (n >= 1000) return "BHD " + (n / 1000).toFixed(1) + "K";
  return "BHD " + (n ?? 0).toFixed(3);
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

export default function SalesReports() {
  const filters = useAnalyticsReportFilters();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["analytics-sales", filters.queryString],
    queryFn: () => fetchAnalyticsReport("/api/analytics/sales", filters.queryString),
  });

  const topItemColumns = useMemo<DataTableColumn<any>[]>(() => [
    { colId: "rank", headerName: "#", valueGetter: ({ node }) => (node?.rowIndex ?? 0) + 1, maxWidth: 60, sortable: false, cellClass: "text-muted-foreground text-xs" },
    { field: "item_name", headerName: "Item", filterable: true, minWidth: 170, flex: 1.8, cellClass: "font-medium" },
    { field: "total_qty", headerName: "Total Qty", dataType: "number", filterable: true, minWidth: 105, valueFormatter: ({ value }) => `${Number(value ?? 0).toLocaleString()} pcs` },
    { field: "total_revenue", headerName: "Revenue", dataType: "currency", filterable: true, minWidth: 125, cellClass: "text-indigo-600 font-medium" },
    { field: "order_count", headerName: "Avg Order Freq", dataType: "number", minWidth: 120, valueFormatter: ({ value }) => `${Number(value ?? 0).toLocaleString()} orders`, cellClass: "text-muted-foreground" },
  ], []);

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (isError) return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Sales Reports</h1>
      <AnalyticsReportFilters filters={filters}/>
      <AnalyticsReportError error={error}/>
    </div>
  );

  const { kpis, byDay, byLocation, topItems, byStatus, byChannel, supportLocationCount, supportLocationRevenue } = data ?? {};

  const kpiCards = [
    { label: "Posted Revenue",   value: fmt(kpis?.total_revenue ?? 0),         icon: <TrendingUp className="w-4 h-4 text-indigo-500"/>,  bg: "bg-indigo-50" },
    { label: "Total Orders",     value: (kpis?.total_orders ?? 0).toLocaleString(), icon: <ShoppingCart className="w-4 h-4 text-emerald-500"/>, bg: "bg-emerald-50" },
    { label: "Avg Order Value",  value: fmt(kpis?.avg_order_value ?? 0),        icon: <Star className="w-4 h-4 text-amber-500"/>,         bg: "bg-amber-50" },
    { label: "Locations",        value: (kpis?.location_count ?? 0).toString(), icon: <MapPin className="w-4 h-4 text-rose-500"/>,        bg: "bg-rose-50" },
  ];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Sales Reports</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Sales breakdown for the selected location and dates</p>
      </div>
      <AnalyticsReportFilters filters={filters}/>
      <p className="text-xs text-muted-foreground">
        Dated metrics use the same reporting cutoff as Executive Overview. Revenue and restaurant-location totals use posted journals; orders, average order value, status, and item sales use POS data. Channel mix has no transaction dates, and unconfirmed legacy branch labels are not assigned to named outlets.
      </p>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map(k => (
          <Card key={k.label} className="p-4 flex items-center gap-3">
            <div className={`p-2 rounded-lg ${k.bg}`}>{k.icon}</div>
            <div>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="font-bold text-lg">{k.value}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue by Day */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Day of Week</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={byDay} barSize={24}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
              <XAxis dataKey="day_of_week" tick={{ fontSize: 11 }} tickLine={false} axisLine={false}/>
              <YAxis tickFormatter={v => "BHD " + (v/1000).toFixed(0) + "K"} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={72}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="revenue" name="Revenue" fill="#6366f1" radius={[4,4,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Revenue by Location */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Location</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={byLocation} layout="vertical" barSize={18}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
              <XAxis type="number" tickFormatter={v => "BHD " + (v/1000).toFixed(0) + "K"} tick={{ fontSize: 10 }} tickLine={false} axisLine={false}/>
              <YAxis dataKey="location" type="category" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={90}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="revenue" name="Revenue" fill="#10b981" radius={[0,4,4,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
      {supportLocationCount > 0 && (
        <p role="note" className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
          {supportLocationCount} historical or support location{supportLocationCount === 1 ? "" : "s"} have {fmt(supportLocationRevenue ?? 0)} in posted revenue.
          This remains in the overall total, but is not assigned to the eight restaurant bars.
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sales Channel Split */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Channel</h3>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width={180} height={180}>
              <PieChart>
                <Pie data={byChannel} dataKey="revenue" nameKey="channel" cx="50%" cy="50%" outerRadius={80} labelLine={false}>
                  {(byChannel ?? []).map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
                </Pie>
                <Tooltip formatter={(v: any) => fmt(v)}/>
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2">
              {(byChannel ?? []).map((c: any, i: number) => {
                const total = (byChannel ?? []).reduce((s: number, x: any) => s + x.revenue, 0);
                const pct = total > 0 ? (c.revenue / total * 100).toFixed(1) : "0";
                return (
                  <div key={c.channel}>
                    <div className="flex justify-between text-xs mb-0.5">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length]}}/>
                        {c.channel}
                      </span>
                      <span className="font-medium">{pct}%</span>
                    </div>
                    <div className="h-1.5 bg-muted rounded-full">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: COLORS[i % COLORS.length]}}/>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        {/* Order Status */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Orders by Status</h3>
          <div className="space-y-3">
            {(byStatus ?? []).map((s: any) => {
              const totalOrders = (byStatus ?? []).reduce((acc: number, x: any) => acc + x.count, 0);
              const pct = totalOrders > 0 ? (s.count / totalOrders * 100) : 0;
              const color = s.status === "Served" ? "bg-emerald-500" : s.status === "Preparing" ? "bg-amber-500" : "bg-blue-500";
              const badge = s.status === "Served" ? "bg-emerald-50 text-emerald-700" : s.status === "Preparing" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700";
              return (
                <div key={s.status}>
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${badge}`}>{s.status}</span>
                    <span className="text-xs text-muted-foreground">{s.count.toLocaleString()} orders · {fmt(s.revenue)}</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full">
                    <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%`}}/>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Top Selling Items */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Top Selling Items</h3>
        <DataTable
          data={topItems ?? []}
          columns={topItemColumns}
          exportFilename="top_selling_items"
          ariaLabel="Top selling items"
          getRowId={(row) => String(row.item_name)}
        />
      </Card>
    </div>
  );
}
