import { useQuery } from "@tanstack/react-query";
import { Loader2, Package, AlertTriangle, DollarSign, CheckCircle } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell,
} from "recharts";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AnalyticsReportError,
  AnalyticsReportFilters,
  fetchAnalyticsReport,
  useAnalyticsReportFilters,
} from "@/components/analytics-report-filters";

const COLORS = ["#6366f1","#10b981","#f59e0b","#3b82f6","#ef4444","#8b5cf6","#ec4899","#14b8a6","#f97316","#06b6d4"];
const STATUS_COLORS: Record<string, string> = {
  Critical: "#ef4444",
  Low: "#f59e0b",
  OK: "#10b981",
  "Needs Valuation Review": "#8b5cf6",
};

function fmt(n: number) {
  if (!n) return "BHD 0";
  if (n >= 1000) return "BHD " + (n / 1000).toFixed(1) + "K";
  return "BHD " + n.toFixed(3);
}

function StatusBadge({ status }: { status: string }) {
  const cls = status === "Critical"
    ? "bg-red-50 text-red-700 border-red-200"
    : status === "Low"
    ? "bg-amber-50 text-amber-700 border-amber-200"
    : status === "Needs Valuation Review"
    ? "bg-violet-50 text-violet-700 border-violet-200"
    : "bg-emerald-50 text-emerald-700 border-emerald-200";
  return <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${cls}`}>{status}</span>;
}

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: {p.name === "Items" || p.name === "Alerts" ? p.value : fmt(p.value)}
        </p>
      ))}
    </div>
  );
}

export default function InventoryAnalytics() {
  const filters = useAnalyticsReportFilters();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["analytics-inventory", filters.queryString],
    queryFn: () => fetchAnalyticsReport("/api/analytics/inventory", filters.queryString),
  });

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (isError) return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Inventory Analytics</h1>
      <AnalyticsReportFilters filters={filters}/>
      <AnalyticsReportError error={error}/>
    </div>
  );

  const { kpis, byStatus, byCategory, byLocation, alerts, stockActivity } = data ?? {};
  const valuationReviewCount = Number(kpis?.valuation_review_count ?? 0);

  const kpiCards = [
    { label: "Total Items",      value: (kpis?.total_items ?? 0).toLocaleString(),  icon: <Package className="w-4 h-4 text-indigo-500"/>,        bg: "bg-indigo-50" },
    { label: "Stock Value",      value: fmt(kpis?.total_value ?? 0),                 icon: <DollarSign className="w-4 h-4 text-emerald-500"/>,     bg: "bg-emerald-50" },
    { label: "Critical Items",   value: (kpis?.critical_count ?? 0).toString(),      icon: <AlertTriangle className="w-4 h-4 text-red-500"/>,      bg: "bg-red-50" },
    { label: "Healthy Items",    value: (kpis?.ok_count ?? 0).toLocaleString(),      icon: <CheckCircle className="w-4 h-4 text-emerald-500"/>,    bg: "bg-emerald-50" },
  ];

  const statusPieData = (byStatus ?? []).map((s: any) => ({ name: s.status, value: s.count }));

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Inventory Analytics</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Stock health and valuation for the selected location</p>
      </div>
      <AnalyticsReportFilters filters={filters}/>
      <p className="text-xs text-muted-foreground">
        Stock value and alerts are live snapshots. The date range filters posted stock movements below.
        {valuationReviewCount > 0
          ? ` ${valuationReviewCount} item(s) with missing, invalid, or negative stock/cost data are excluded from valuation and need review.`
          : " All included stock and cost values passed valuation checks."}
      </p>

      {/* KPIs */}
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
        {/* Status breakdown */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Items by Stock &amp; Valuation Status</h3>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width={160} height={160}>
              <PieChart>
                <Pie data={statusPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70} labelLine={false}>
                  {statusPieData.map((entry: any) => (
                    <Cell key={entry.name} fill={STATUS_COLORS[entry.name] ?? "#6366f1"}/>
                  ))}
                </Pie>
                <Tooltip formatter={(v: any) => [`${v} items`]}/>
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-3">
              {(byStatus ?? []).map((s: any) => (
                <div key={s.status}>
                  <div className="flex justify-between text-xs mb-1">
                    <StatusBadge status={s.status}/>
                    <span className="font-medium">{s.count} items · {fmt(s.value)}</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full">
                    <div className="h-full rounded-full"
                      style={{ width: `${kpis?.total_items ? (s.count / kpis.total_items * 100) : 0}%`, background: STATUS_COLORS[s.status] ?? "#6366f1" }}/>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* By Location */}
        <Card className="p-5">
          <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Stock Value by Location</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={byLocation} layout="vertical" barSize={16}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
              <XAxis type="number" tickFormatter={v => (v/1000).toFixed(0)+"K"} tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis dataKey="location" type="category" tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={90}/>
              <Tooltip content={<Tip/>}/>
              <Bar dataKey="value" name="Value" fill="#6366f1" radius={[0,4,4,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {/* By Category */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Stock Value by Category</h3>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={byCategory} barSize={22}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
            <XAxis dataKey="category" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} angle={-20} textAnchor="end" height={44}/>
            <YAxis tickFormatter={v => (v/1000).toFixed(0)+"K"} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={48}/>
            <Tooltip content={<Tip/>}/>
            <Bar dataKey="value" name="Value" fill="#6366f1" radius={[4,4,0,0]}>
              {(byCategory ?? []).map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Card>

      {/* Alert Items Table */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">
          Items Requiring Attention
          {(kpis?.critical_count ?? 0) + (kpis?.low_count ?? 0) > 0 && (
            <span className="ml-2 text-xs font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
              {(kpis?.critical_count ?? 0) + (kpis?.low_count ?? 0)} alerts
            </span>
          )}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/50">
                {["Item","Category","Location","Current Stock","Min Stock","Unit","Unit Cost","Status"].map(h => (
                  <th key={h} className="text-left text-[10px] font-bold uppercase tracking-widest text-muted-foreground py-2 pr-4 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(alerts ?? []).map((item: any) => (
                <tr key={item.id} className="border-b border-border/30 hover:bg-muted/20">
                  <td className="py-2.5 pr-4 font-medium">{item.item}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{item.category}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{item.location}</td>
                  <td className="py-2.5 pr-4 font-semibold text-rose-600">{item.current_stock}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{item.min_stock}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{item.unit}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{fmt(item.unit_cost)}</td>
                  <td className="py-2.5 pr-4"><StatusBadge status={item.status}/></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-1">
          Posted Stock Movements in Selected Period
        </h3>
        <p className="mb-4 text-xs text-muted-foreground">Showing up to 100 movements matching the location and date filters.</p>
        {(stockActivity ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No posted stock movements in this date range.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/50">
                  {["Date", "Item", "Location", "Movement", "Quantity", "Source"].map(heading => (
                    <th key={heading} className="whitespace-nowrap py-2 pr-4 text-left text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(stockActivity ?? []).map((movement: any, index: number) => (
                  <tr key={`${movement.source_type}-${movement.event_type}-${movement.item_name}-${index}`} className="border-b border-border/30">
                    <td className="whitespace-nowrap py-2.5 pr-4 text-muted-foreground">{movement.date}</td>
                    <td className="py-2.5 pr-4 font-medium">{movement.item_name}</td>
                    <td className="py-2.5 pr-4 text-muted-foreground">{movement.branch}</td>
                    <td className="py-2.5 pr-4">{movement.event_type}</td>
                    <td className="whitespace-nowrap py-2.5 pr-4 font-medium">
                      {Number(movement.quantity).toFixed(3)} {movement.unit ?? ""}
                    </td>
                    <td className="py-2.5 pr-4 text-muted-foreground">{movement.source_type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
