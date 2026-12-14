import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp, Users, Table2, Target } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, RadarChart, Radar, PolarGrid, PolarAngleAxis,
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

const COLORS = ["#6366f1","#10b981","#f59e0b","#3b82f6","#ef4444","#8b5cf6"];

function fmt(n: number) {
  if (!n) return "BHD 0";
  if (n >= 1000) return "BHD " + (n / 1000).toFixed(1) + "K";
  return "BHD " + n.toFixed(3);
}

function OccBadge({ pct }: { pct: number }) {
  const cls = pct >= 70 ? "bg-emerald-100 text-emerald-700" : pct >= 40 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700";
  return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${cls}`}>{pct}%</span>;
}

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: {p.name.includes("Revenue") || p.name.includes("Order") ? fmt(p.value) : p.value}
        </p>
      ))}
    </div>
  );
}

export default function RestaurantPerformance() {
  const filters = useAnalyticsReportFilters();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["analytics-performance", filters.queryString],
    queryFn: () => fetchAnalyticsReport("/api/analytics/performance", filters.queryString),
  });

  const scorecardColumns = useMemo<DataTableColumn<any>[]>(() => [
    {
      field: "location",
      headerName: "Location",
      filterable: true,
      minWidth: 150,
      flex: 1.4,
      cellRenderer: ({ data: l, node }: { data?: any; node?: any }) =>
        l ? (
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: COLORS[(node?.rowIndex ?? 0) % COLORS.length] }} />
            <span className="font-medium">{l.location}</span>
          </span>
        ) : null,
    },
    { field: "revenue", headerName: "Revenue", dataType: "currency", filterable: true, minWidth: 125, cellClass: "text-indigo-600 font-semibold" },
    { field: "orders", headerName: "Orders", dataType: "number", filterable: true, minWidth: 90 },
    { field: "avg_order_value", headerName: "Avg POS Order", dataType: "currency", minWidth: 120, cellClass: "text-emerald-600" },
    { colId: "totalTables", headerName: "Tables", dataType: "number", minWidth: 80, valueGetter: ({ data: l }) => l?.tables?.total_tables ?? null, cellClass: "text-muted-foreground" },
    { colId: "occupied", headerName: "Occupied", minWidth: 95, valueGetter: ({ data: l }) => (l?.tables ? `${l.tables.occupied}/${l.tables.total_tables}` : "—"), cellClass: "text-muted-foreground" },
    {
      field: "occupancy_pct",
      headerName: "Occupancy",
      dataType: "percent",
      filterable: true,
      minWidth: 105,
      cellRenderer: ({ value }: { value?: number }) => <OccBadge pct={Number(value ?? 0)} />,
    },
    { colId: "topItem", headerName: "Top Item", minWidth: 130, valueGetter: ({ data: l }) => l?.topItem?.top_item ?? "—", cellClass: "text-xs text-muted-foreground" },
  ], []);

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (isError) return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Restaurant Performance</h1>
      <AnalyticsReportFilters filters={filters}/>
      <AnalyticsReportError error={error}/>
    </div>
  );

  const {
    locations = [],
    totalRevenue,
    totalRestaurantRevenue,
    totalOrders,
    totalTables,
    supportLocationCount = 0,
    supportLocationRevenue = 0,
  } = data ?? {};
  const avgOccupancy = locations.length
    ? Math.round(locations.reduce((s: number, l: any) => s + (l.occupancy_pct ?? 0), 0) / locations.length)
    : 0;

  const kpis = [
    { label: "Total Revenue",    value: fmt(totalRevenue ?? 0),         icon: <TrendingUp className="w-4 h-4 text-indigo-500"/>,  bg: "bg-indigo-50" },
    { label: "Total Orders",     value: (totalOrders ?? 0).toLocaleString(), icon: <Users className="w-4 h-4 text-emerald-500"/>,     bg: "bg-emerald-50" },
    { label: "Total Tables",     value: (totalTables ?? 0).toString(),   icon: <Table2 className="w-4 h-4 text-amber-500"/>,       bg: "bg-amber-50" },
    { label: "Avg Occupancy",    value: `${avgOccupancy}%`,              icon: <Target className="w-4 h-4 text-rose-500"/>,        bg: "bg-rose-50" },
  ];

  const barData = locations.map((l: any) => ({
    name: l.location,
    Revenue: Math.round(l.revenue),
    Orders: l.orders,
  }));

  const radarData = locations.map((l: any) => ({
    location: l.location,
    Revenue: Math.round(l.revenue / ((totalRestaurantRevenue ?? totalRevenue) || 1) * 100),
    Orders: Math.round(l.orders / (totalOrders || 1) * 100),
    Occupancy: l.occupancy_pct ?? 0,
    AvgOrder: Math.round((l.avg_order_value ?? 0) / 10),
  }));

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Restaurant Performance</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Branch-by-branch KPIs, table occupancy, and order metrics</p>
      </div>
      <AnalyticsReportFilters filters={filters}/>
      <p className="text-xs text-muted-foreground">
        Revenue uses posted journals for the selected dates. Orders, average POS order value, and top items use POS records; table occupancy is a live snapshot.
      </p>
      {supportLocationRevenue !== 0 && (
        <p className="text-xs text-muted-foreground">
          {fmt(supportLocationRevenue)} from {supportLocationCount} support or historical location(s) is included in total revenue, but not in restaurant rankings.
        </p>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map(k => (
          <Card key={k.label} className="p-4 flex items-center gap-3">
            <div className={`p-2 rounded-lg ${k.bg}`}>{k.icon}</div>
            <div>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="font-bold text-lg">{k.value}</p>
            </div>
          </Card>
        ))}
      </div>

      {/* Revenue comparison */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue & Orders by Branch</h3>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={barData} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
            <XAxis dataKey="name" tick={{ fontSize: 10 }} tickLine={false} axisLine={false}/>
            <YAxis yAxisId="left"  tickFormatter={v => "BHD "+(v/1000).toFixed(0)+"K"} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={72}/>
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={36}/>
            <Tooltip content={<Tip/>}/>
            <Bar yAxisId="left"  dataKey="Revenue" name="Revenue" fill="#6366f1" radius={[4,4,0,0]} barSize={18}/>
            <Bar yAxisId="right" dataKey="Orders"  name="Orders"  fill="#10b981" radius={[4,4,0,0]} barSize={18}/>
          </BarChart>
        </ResponsiveContainer>
      </Card>

      {/* Per-location table */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Location Scorecard</h3>
        <DataTable
          data={locations}
          columns={scorecardColumns}
          exportFilename="location_scorecard"
          ariaLabel="Location scorecard"
          getRowId={(row) => String(row.location)}
        />
      </Card>

      {/* Occupancy bars */}
      <Card className="p-5">
        <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Table Occupancy by Branch</h3>
        <div className="space-y-4">
          {locations.map((l: any, i: number) => (
            <div key={l.location}>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="font-medium">{l.location}</span>
                <span className="text-muted-foreground">
                  {l.tables?.occupied ?? 0} occupied · {l.tables?.reserved ?? 0} reserved · {l.tables?.available ?? 0} available
                </span>
              </div>
              <div className="h-3 bg-muted rounded-full overflow-hidden flex gap-0.5">
                <div className="h-full bg-rose-500 rounded-l-full transition-all"
                  style={{ width: `${l.tables ? (l.tables.occupied / l.tables.total_tables * 100) : 0}%`}}/>
                <div className="h-full bg-amber-400 transition-all"
                  style={{ width: `${l.tables ? (l.tables.reserved / l.tables.total_tables * 100) : 0}%`}}/>
                <div className="h-full bg-emerald-400 rounded-r-full flex-1"/>
              </div>
              <div className="flex gap-4 mt-1 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500"/>Occupied</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400"/>Reserved</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400"/>Available</span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
