import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, BarChart, Bar } from "recharts";
import { ShoppingBag, Armchair, AlertTriangle, TrendingUp, ArrowRight, Minus, MapPin } from "lucide-react";
import { useLocation } from "wouter";
import { useLocationContext, LOCATION_NAMES, LOCATION_COLORS } from "@/context/location-context";

const REPORT_DATA_START_DATE = "2026-10-02";

function BhdIcon({ className }: { className?: string }) {
  return (
    <span className={`flex items-center justify-center font-black leading-none select-none ${className}`}
      style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      BD
    </span>
  );
}

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const { selectedLocation, revenueBonus } = useLocationContext();
  const isAll = selectedLocation === "all";

  // ── Live DB queries ────────────────────────────────────────────────
  const { data: stats } = useQuery({
    queryKey: ["operations-stats", selectedLocation, REPORT_DATA_START_DATE],
    queryFn: () => api.operations.stats(selectedLocation),
    refetchInterval: 30_000,
  });

  const { data: revenueTrend = [] } = useQuery({
    queryKey: ["operations-trend", selectedLocation, REPORT_DATA_START_DATE],
    queryFn: () => api.operations.revenueTrend(selectedLocation),
  });

  const { data: restaurantPerformance = [] } = useQuery({
    queryKey: ["operations-performance", REPORT_DATA_START_DATE],
    queryFn: () => api.operations.locationPerformance(),
  });

  const { data: locationTables = [] } = useQuery({
    queryKey: ["restaurant-tables", selectedLocation],
    queryFn: () => api.operations.tables(selectedLocation),
    enabled: !isAll,
  });

  const { data: inventoryAlerts = [] } = useQuery({
    queryKey: ["inventory-items", selectedLocation],
    queryFn: () => api.operations.inventory(selectedLocation),
  });

  // Apply any POS revenue bonus on top of live DB revenue
  const dbRevenue = stats?.revenue ?? 0;
  const revenueBonusValue = revenueBonus[selectedLocation] ?? 0;
  const hasFreshActivity = Number(stats?.totalOrders ?? 0) > 0 || revenueBonusValue > 0;
  const displayRevenue = dbRevenue + revenueBonusValue;
  const hasInventoryData = inventoryAlerts.length > 0;

  const tableZones = !isAll ? [...new Set(locationTables.map((t: any) => t.zone))] : [];

  return (
    <div className="p-4 md:p-8 max-w-[1600px] mx-auto space-y-6 md:space-y-8 animate-in fade-in duration-500 pb-20">

      {/* Stats Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          data-testid="card-revenue"
          onClick={() => setLocation("/reports/revenue")}
          className="rounded-2xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-violet-700 p-6 text-white shadow-lg relative overflow-hidden group cursor-pointer text-left transition-all hover:shadow-xl hover:scale-[1.02] active:scale-[0.99]"
        >
          <div className="absolute top-0 right-0 p-4 opacity-20 group-hover:opacity-30 transition-opacity flex items-center justify-center w-32 h-32">
            <span className="text-[88px] font-black leading-none select-none" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>BD</span>
          </div>
          <div className="relative z-10 h-full flex flex-col justify-between">
            <div>
              <div className="text-indigo-100 font-medium mb-1 flex items-center justify-between">
                Today's Revenue
                <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity -translate-x-1 group-hover:translate-x-0 duration-200" />
              </div>
              <div className="text-4xl font-bold tracking-tight">
                {hasFreshActivity ? `BHD ${displayRevenue.toLocaleString()}` : "—"}
              </div>
            </div>
            <div className="flex items-center gap-2 mt-4 bg-white/10 w-fit px-3 py-1.5 rounded-full backdrop-blur-md border border-white/10">
              {hasFreshActivity ? <TrendingUp className="w-4 h-4 text-green-300" /> : <Minus className="w-4 h-4 text-indigo-100" />}
              <span className="text-sm font-medium text-indigo-100">
                {hasFreshActivity ? "Live from database" : "No sales data yet"}
              </span>
            </div>
          </div>
        </button>

        <button
          data-testid="card-orders"
          onClick={() => setLocation("/reports/orders")}
          className="rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 p-6 text-white shadow-lg relative overflow-hidden group cursor-pointer text-left transition-all hover:shadow-xl hover:scale-[1.02] active:scale-[0.99]"
        >
          <div className="absolute top-0 right-0 p-4 opacity-20 group-hover:opacity-30 transition-opacity">
            <ShoppingBag className="w-24 h-24" />
          </div>
          <div className="relative z-10 h-full flex flex-col justify-between">
            <div>
              <div className="text-sky-100 font-medium mb-1 flex items-center justify-between">
                Today's Orders
                <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity -translate-x-1 group-hover:translate-x-0 duration-200" />
              </div>
              <div className="text-4xl font-bold tracking-tight">
                {hasFreshActivity ? stats?.totalOrders ?? 0 : "—"}
              </div>
            </div>
            <div className="mt-4 text-sky-100/80 text-sm">
              {isAll ? "Across all locations" : "Today at this branch"}
            </div>
          </div>
        </button>

        <div className="md:col-span-2 lg:col-span-2 grid grid-cols-2 gap-4">
          <button
            data-testid="card-tables"
            onClick={() => isAll ? setLocation("/reports/tables") : setLocation("/tables")}
            className="rounded-2xl border border-border/50 shadow-sm flex flex-col justify-center p-5 bg-card hover:border-primary/30 hover:shadow-md hover:scale-[1.02] active:scale-[0.99] transition-all cursor-pointer text-left group"
          >
            <div className="flex items-center justify-between text-muted-foreground font-medium text-sm mb-2">
              <div className="flex items-center gap-2"><Armchair className="w-4 h-4" /> Active Tables</div>
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-3xl font-bold text-foreground">{hasFreshActivity ? stats?.activeTables ?? 0 : "—"}</div>
            {hasFreshActivity ? (
              <div className="flex gap-2 mt-2">
                <span className="text-xs text-destructive flex items-center gap-1 font-medium"><div className="w-2 h-2 rounded-full bg-destructive" /> {stats?.occupiedTables ?? 0} Occ</span>
                <span className="text-xs text-green-600 flex items-center gap-1 font-medium"><div className="w-2 h-2 rounded-full bg-green-500" /> {stats?.availableTables ?? 0} Avail</span>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground mt-2">No fresh activity</div>
            )}
          </button>

          <button
            data-testid="card-inventory"
            onClick={() => setLocation("/reports/inventory")}
            className="rounded-2xl border border-border/50 shadow-sm flex flex-col justify-center p-5 bg-gradient-to-br from-card to-orange-50/50 dark:to-orange-950/20 hover:border-orange-400/40 hover:shadow-md hover:scale-[1.02] active:scale-[0.99] transition-all cursor-pointer text-left group relative overflow-hidden"
          >
            <div className="flex items-center justify-between text-orange-600 dark:text-orange-400 font-medium text-sm mb-2">
              <div className="flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Inventory Alerts</div>
              <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-3xl font-bold text-orange-600 dark:text-orange-400">
              {hasInventoryData ? stats?.inventoryAlerts ?? 0 : "—"}
            </div>
            <div className="text-xs text-muted-foreground mt-2 font-medium">
              {hasInventoryData ? "Items need restock" : "No inventory data yet"}
            </div>
          </button>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-3 rounded-2xl shadow-sm border-border/50 overflow-hidden relative">
          <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-primary/50 to-transparent" />
          <div className="p-6 pb-2">
            <h3 className="font-semibold text-lg">Revenue Trend</h3>
            <p className="text-sm text-muted-foreground">Last 7 days — live from orders</p>
          </div>
          <div className="h-[280px] w-full px-2">
            {revenueTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No sales data yet
              </div>
            ) : <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueTrend} margin={{ top: 20, right: 20, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                <RechartsTooltip
                  cursor={{ stroke: "hsl(var(--primary))", strokeWidth: 1, strokeDasharray: "3 3" }}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      return (
                        <div className="bg-card border border-border shadow-lg rounded-xl p-3">
                          <p className="text-sm text-muted-foreground mb-1">{payload[0].payload.name}</p>
                          <p className="text-lg font-bold text-foreground">BHD {payload[0].value}</p>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Area type="monotone" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={3} fillOpacity={1} fill="url(#colorRevenue)" animationDuration={1500} />
              </AreaChart>
            </ResponsiveContainer>}
          </div>
        </Card>

        {/* Right panel: Location Performance (All) OR Floor Status (single) */}
        {isAll ? (
          <Card className="lg:col-span-2 rounded-2xl shadow-sm border-border/50 p-6">
            <div className="mb-5">
              <h3 className="font-semibold text-lg">Location Performance</h3>
              <p className="text-sm text-muted-foreground">Total revenue by branch</p>
            </div>
            <div className="space-y-3">
              {restaurantPerformance.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">No sales data yet</div>
              ) : (() => {
                const max = Math.max(...restaurantPerformance.map((r: any) => r.revenue), 1);
                return restaurantPerformance
                  .slice()
                  .sort((a: any, b: any) => b.revenue - a.revenue)
                  .map((item: any, i: number) => {
                    const pct = (item.revenue / max) * 100;
                    const isTop = i === 0;
                    return (
                      <div key={item.name} className="group">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            {isTop && (
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded-full">Top</span>
                            )}
                            <span className="text-sm font-medium text-foreground">{item.name}</span>
                          </div>
                          <span className="text-sm font-semibold text-foreground tabular-nums">
                            BHD {item.revenue.toLocaleString()}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{
                              width: `${pct}%`,
                              background: isTop
                                ? "linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary)/0.7))"
                                : "hsl(var(--primary)/0.25)",
                            }}
                          />
                        </div>
                      </div>
                    );
                  });
              })()}
            </div>
          </Card>
        ) : (
          <Card className="lg:col-span-2 rounded-2xl shadow-sm border-border/50 p-6">
            <div className="mb-5">
              <h3 className="font-semibold text-lg">Floor Status</h3>
              <p className="text-sm text-muted-foreground">Live table status — {selectedLocation}</p>
            </div>
            {locationTables.length === 0 ? (
              <div className="h-32 flex items-center justify-center text-muted-foreground text-sm">Loading tables…</div>
            ) : (
              <div className="space-y-4">
                {tableZones.map((zone: any) => {
                  const zoneTables = locationTables.filter((t: any) => t.zone === zone);
                  return (
                    <div key={zone}>
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{zone}</p>
                      <div className="flex flex-wrap gap-2">
                        {zoneTables.map((t: any) => (
                          <div
                            key={t.id}
                            title={t.status === "Occupied" ? `Table ${t.number} — BHD ${t.bill?.toFixed(3)}` : t.status === "Reserved" ? `Reserved: ${t.reservationName}` : `Table ${t.number} — Available`}
                            className={`w-10 h-10 rounded-lg flex items-center justify-center text-xs font-bold border-2 cursor-default
                              ${t.status === "Available" ? "bg-green-500/10 border-green-500/40 text-green-600" : ""}
                              ${t.status === "Occupied"  ? "bg-primary/10  border-primary/50  text-primary"      : ""}
                              ${t.status === "Reserved"  ? "bg-amber-500/10 border-amber-500/40 text-amber-600"  : ""}
                            `}
                          >
                            {t.number}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-4 pt-4 border-t border-border/50 flex items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded bg-primary/40" /> Occupied</span>
              <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded bg-green-500/40" /> Available</span>
              <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded bg-amber-500/40" /> Reserved</span>
            </div>
          </Card>
        )}
      </div>

      {/* Supporting panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 rounded-2xl shadow-sm border-orange-500/20 bg-gradient-to-b from-card to-orange-50/30 dark:to-orange-950/10">
            <div className="p-6 border-b border-border/50 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-500" />
              <h3 className="font-semibold text-lg text-foreground">Inventory Alerts</h3>
            </div>
            <div className="p-2 space-y-1">
              {inventoryAlerts.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">No inventory alerts</div>
              ) : (
                inventoryAlerts.slice(0, 6).map((alert: any, i: number) => (
                  <div key={i} className={`flex items-center justify-between p-3 rounded-xl border-l-4 bg-card hover:bg-muted/50 transition-colors ${alert.status === "Critical" ? "border-l-red-500" : "border-l-orange-400"}`}>
                    <div className="flex items-center gap-2 min-w-0">
                      {alert.status === "Critical" ? <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" /> : <Minus className="w-4 h-4 text-orange-400 shrink-0" />}
                      <div className="min-w-0">
                        <span className="font-medium text-sm block truncate">{alert.item}</span>
                        {isAll && (
                          <span className="text-[10px] text-muted-foreground flex items-center gap-1 mt-0.5">
                            <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${LOCATION_COLORS[alert.location as keyof typeof LOCATION_COLORS] ?? "bg-gray-400"}`} />
                            {alert.location}
                          </span>
                        )}
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className={`rounded-full border-0 text-[10px] uppercase tracking-wider shrink-0 ml-2 ${
                        alert.status === "Critical"
                          ? "text-red-700 bg-red-500/10 dark:text-red-400"
                          : "text-orange-700 bg-orange-500/10 dark:text-orange-400"
                      }`}
                    >
                      {alert.status}
                    </Badge>
                  </div>
                ))
              )}
            </div>
            <div className="p-4 pt-0">
              <Button variant="ghost" onClick={() => setLocation("/reports/inventory")} className="w-full text-sm text-muted-foreground hover:text-foreground" data-testid="button-view-all-alerts">View all alerts</Button>
            </div>
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-1 gap-4 content-start">
          <Button variant="outline" onClick={() => setLocation("/tables")} disabled={isAll} className="h-24 rounded-2xl flex flex-col gap-2 hover:border-primary hover:bg-primary/5 active:scale-95 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed" data-testid="button-floor-plan">
            <Armchair className="w-6 h-6 text-muted-foreground" />
            <span className="font-medium">Floor Plan</span>
          </Button>
          <Button variant="outline" onClick={() => setLocation("/reports/tables")} className="h-24 rounded-2xl flex flex-col gap-2 hover:border-primary hover:bg-primary/5 active:scale-95 transition-all shadow-sm" data-testid="button-table-stats">
            <MapPin className="w-6 h-6 text-muted-foreground" />
            <span className="font-medium">Table Stats</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
