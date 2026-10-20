import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip,
  ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell
} from "recharts";
import { ArrowLeft, TrendingUp, ShoppingBag, Clock, CheckCircle } from "lucide-react";

const ordersOverTime: { hour: string; orders: number }[] = [];
const REPORT_START_DATE = "2026-10-02";

const STATUS_COLORS: Record<string, string> = {
  Served: "#10b981",
  Ready: "#6366f1",
  Preparing: "#f59e0b",
};

export default function OrdersReport() {
  const [, setLocation] = useLocation();

  const { data: rawOrders = [] } = useQuery({
    queryKey: ["orders-report"],
    queryFn: () => api.orders.list(),
  });
  const allOrders = rawOrders.filter((order: any) => String(order.date ?? "").slice(0, 10) >= REPORT_START_DATE);

  // Derive chart data from real orders
  const recentOrders = allOrders.slice(0, 20);

  const statusCounts = allOrders.reduce<Record<string, number>>((acc, o: any) => {
    acc[o.status] = (acc[o.status] || 0) + 1;
    return acc;
  }, {});
  const statusData = Object.entries(statusCounts).map(([name, value]) => ({
    name, value, color: STATUS_COLORS[name] ?? "#94a3b8",
  }));

  const locationCounts = allOrders.reduce<Record<string, number>>((acc, o: any) => {
    const loc = (o.location || "").replace(" Branch", "").replace("Mohammed Noor Bukhari Restaurant", "Main");
    acc[loc] = (acc[loc] || 0) + 1;
    return acc;
  }, {});
  const ordersByLocation = Object.entries(locationCounts)
    .map(([name, orders]) => ({ name, orders }))
    .sort((a, b) => b.orders - a.orders);

  const weeklyOrders = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(day => ({
    day,
    orders: allOrders.filter((o: any) => o.dayOfWeek === day).length,
  }));

  const today = new Date().toISOString().slice(0, 10);
  const totalToday = allOrders.filter((o: any) => String(o.date ?? "").slice(0, 10) === today).length;
  const maxOrders = Math.max(...ordersByLocation.map(o => o.orders), 1);

  const kpis = [
    { label: "Total Orders", value: allOrders.length ? String(allOrders.length) : "—", icon: ShoppingBag, change: allOrders.length ? "All locations" : "", up: true },
    { label: "Avg Prep Time", value: "—", icon: Clock, change: "", up: false },
    { label: "Completion Rate", value: allOrders.length ? `${Math.round((statusCounts["Served"] || 0) / allOrders.length * 100)}%` : "—", icon: CheckCircle, change: allOrders.length ? "Served orders" : "", up: true },
    { label: "Today", value: totalToday ? String(totalToday) : "—", icon: TrendingUp, change: today, up: true },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 md:space-y-8 animate-in fade-in duration-400 pb-20">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/dashboard")} className="rounded-xl hover:bg-muted">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Orders Analytics</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Live order tracking across all 8 locations</p>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="rounded-2xl border-border/50 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-muted-foreground font-medium">{kpi.label}</span>
              <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <kpi.icon className="w-4 h-4 text-primary" />
              </div>
            </div>
            <div className="text-2xl font-bold text-foreground">{kpi.value}</div>
            <div className="text-xs mt-1 font-medium text-emerald-600 flex items-center gap-1">
              <TrendingUp className="w-3 h-3" />{kpi.change}
            </div>
          </Card>
        ))}
      </div>

      {/* Orders over time (pattern data) */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="p-6 pb-2">
          <h3 className="font-semibold text-lg">Orders by Hour — Typical Day</h3>
          <p className="text-sm text-muted-foreground">Hourly distribution pattern across all branches</p>
        </div>
        <div className="h-[240px] px-2 pb-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={ordersOverTime} margin={{ top: 20, right: 20, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="ordersGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
              <XAxis dataKey="hour" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} dy={8} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
              <RechartsTooltip cursor={{ stroke: "#6366f1", strokeWidth: 1, strokeDasharray: "3 3" }}
                content={({ active, payload }) => active && payload?.length ? (
                  <div className="bg-card border border-border shadow-lg rounded-xl p-3">
                    <p className="text-xs text-muted-foreground mb-1">{payload[0].payload.hour}</p>
                    <p className="text-base font-bold">{payload[0].value} orders</p>
                  </div>
                ) : null}
              />
              <Area type="monotone" dataKey="orders" stroke="#6366f1" strokeWidth={2.5} fill="url(#ordersGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Weekly + Status */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-3 rounded-2xl border-border/50 shadow-sm overflow-hidden">
          <div className="p-6 pb-2">
            <h3 className="font-semibold text-lg">Weekly Order Volume</h3>
            <p className="text-sm text-muted-foreground">Total orders per day from database</p>
          </div>
          <div className="h-[240px] px-2 pb-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyOrders} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                <RechartsTooltip cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                  content={({ active, payload, label }) => active && payload?.length ? (
                    <div className="bg-card border border-border shadow-lg rounded-xl p-3">
                      <p className="text-xs text-muted-foreground mb-1">{label}</p>
                      <p className="text-base font-bold text-primary">{payload[0].value} orders</p>
                    </div>
                  ) : null}
                />
                <Bar dataKey="orders" fill="hsl(var(--primary))" radius={[5, 5, 0, 0]} barSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-2 rounded-2xl border-border/50 shadow-sm p-6">
          <div className="mb-4">
            <h3 className="font-semibold text-lg">Order Status</h3>
            <p className="text-sm text-muted-foreground">Live from database</p>
          </div>
          <div className="h-[160px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={statusData} dataKey="value" cx="50%" cy="50%" innerRadius={50} outerRadius={72} paddingAngle={4}>
                  {statusData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <RechartsTooltip content={({ active, payload }) => active && payload?.length ? (
                  <div className="bg-card border border-border shadow-lg rounded-xl p-3">
                    <p className="text-sm font-medium">{payload[0].name}</p>
                    <p className="text-base font-bold" style={{ color: payload[0].payload.color }}>{payload[0].value}</p>
                  </div>
                ) : null} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 space-y-2">
            {statusData.map((s) => (
              <div key={s.name} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="text-sm text-muted-foreground">{s.name}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold">{s.value}</span>
                  <Badge variant="secondary" className="text-[10px] rounded-full px-2 py-0 border-0 bg-muted">
                    {allOrders.length ? Math.round((s.value / allOrders.length) * 100) : 0}%
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Orders by location — real DB data */}
      <Card className="rounded-2xl border-border/50 shadow-sm p-6">
        <div className="mb-5">
          <h3 className="font-semibold text-lg">Orders by Location</h3>
          <p className="text-sm text-muted-foreground">Live from database — all branches</p>
        </div>
        <div className="space-y-3">
          {ordersByLocation.map((item, i) => {
            const pct = (item.orders / maxOrders) * 100;
            return (
              <div key={item.name}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground w-4 font-mono">{i + 1}</span>
                    {i === 0 && <span className="text-[10px] font-semibold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded-full">Top</span>}
                    <span className="text-sm font-medium">{item.name}</span>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">{item.orders} orders</span>
                </div>
                <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, background: i === 0 ? "linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary)/0.7))" : "hsl(var(--primary)/0.3)" }} />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Recent orders table — real DB data */}
      <Card className="rounded-2xl border-border/50 shadow-sm">
        <div className="p-6 border-b border-border/50">
          <h3 className="font-semibold text-lg">Recent Orders</h3>
          <p className="text-sm text-muted-foreground">Live feed from all branches ({allOrders.length} total)</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground font-medium bg-muted/30">
              <tr>
                <th className="px-6 py-3 text-left">Order ID</th>
                <th className="px-6 py-3 text-left">Location</th>
                <th className="px-6 py-3 text-left">Table</th>
                <th className="px-6 py-3 text-right">Amount</th>
                <th className="px-6 py-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {recentOrders.map((order: any) => (
                <tr key={order.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-6 py-4 font-medium">{order.orderNo}</td>
                  <td className="px-6 py-4 text-muted-foreground">{order.location}</td>
                  <td className="px-6 py-4 text-muted-foreground">{order.tableNo}</td>
                  <td className="px-6 py-4 text-right font-semibold">BHD {Number(order.amount).toFixed(3)}</td>
                  <td className="px-6 py-4">
                    <div className="flex justify-center">
                      <Badge variant="secondary" className={`rounded-full px-3 py-1 font-medium text-[11px] uppercase tracking-wider border-0 ${
                        order.status === "Served" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" :
                        order.status === "Preparing" ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" :
                        "bg-blue-500/15 text-blue-700 dark:text-blue-400"
                      }`}>{order.status}</Badge>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
