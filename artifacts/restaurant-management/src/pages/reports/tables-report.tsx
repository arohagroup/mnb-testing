import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocationContext } from "@/context/location-context";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip,
  ResponsiveContainer, AreaChart, Area, PieChart, Pie, Cell
} from "recharts";
import { ArrowLeft, Armchair, Users, Clock, RotateCcw } from "lucide-react";

const occupancyOverTime = [
  { hour: "9am",  occupied: 4,  available: 38 },
  { hour: "10am", occupied: 8,  available: 34 },
  { hour: "11am", occupied: 16, available: 26 },
  { hour: "12pm", occupied: 34, available: 8  },
  { hour: "1pm",  occupied: 40, available: 2  },
  { hour: "2pm",  occupied: 36, available: 6  },
  { hour: "3pm",  occupied: 22, available: 20 },
  { hour: "4pm",  occupied: 14, available: 28 },
  { hour: "5pm",  occupied: 18, available: 24 },
  { hour: "6pm",  occupied: 28, available: 14 },
  { hour: "7pm",  occupied: 38, available: 4  },
  { hour: "8pm",  occupied: 35, available: 7  },
  { hour: "9pm",  occupied: 28, available: 14 },
  { hour: "10pm", occupied: 18, available: 24 },
];
occupancyOverTime.length = 0;

const TABLE_STATUS_COLORS: Record<string, string> = {
  Occupied:  "bg-red-500",
  Available: "bg-emerald-500",
  Reserved:  "bg-amber-400",
  Cleaning:  "bg-blue-400",
};

export default function TablesReport() {
  const [, setLocation] = useLocation();
  const { selectedLocation } = useLocationContext();
  const isAll = selectedLocation === "all";

  const { data: allTables = [] } = useQuery({
    queryKey: ["restaurant-tables-all"],
    queryFn: () => api.tables.list("all"),
  });

  // Filter by location
  const tables = isAll
    ? allTables
    : allTables.filter((t: any) => t.location === selectedLocation);

  // KPI counts from real data
  const occupied  = tables.filter((t: any) => t.status === "Occupied").length;
  const available = tables.filter((t: any) => t.status === "Available").length;
  const reserved  = tables.filter((t: any) => t.status === "Reserved").length;
  const total     = tables.length;

  // Status breakdown pie
  const statusCounts = tables.reduce((acc: Record<string, number>, t: any) => {
    acc[t.status] = (acc[t.status] || 0) + 1;
    return acc;
  }, {});
  const statusPie = Object.entries(statusCounts).map(([name, value]) => ({
    name, value,
    color: name === "Occupied" ? "#ef4444" : name === "Available" ? "#10b981" : name === "Reserved" ? "#f59e0b" : "#60a5fa",
  }));

  const turnoverByLocation: { name: string; turnover: number }[] = [];

  const kpis = [
    { label: "Total Tables", value: String(total), icon: Armchair, change: `${available} available` },
    { label: "Occupied Now", value: String(occupied), icon: Users, change: `${total > 0 ? Math.round((occupied / total) * 100) : 0}% occupancy` },
    { label: "Avg Seat Time", value: "—", icon: Clock, change: "No history" },
    { label: "Avg Turnover", value: "—", icon: RotateCcw, change: "No history" },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 md:space-y-8 animate-in fade-in duration-400 pb-20">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/dashboard")} className="rounded-xl hover:bg-muted">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Tables Report</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Real-time table occupancy — {isAll ? "all branches" : selectedLocation}</p>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="rounded-2xl border-border/50 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-muted-foreground font-medium">{kpi.label}</span>
              <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <kpi.icon className="w-4 h-4 text-primary" />
              </div>
            </div>
            <div className="text-2xl font-bold">{kpi.value}</div>
            <div className="text-xs mt-1 text-muted-foreground">{kpi.change}</div>
          </Card>
        ))}
      </div>

      {/* Occupancy trend + status pie */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-3 rounded-2xl border-border/50 shadow-sm overflow-hidden">
          <div className="p-6 pb-2">
            <h3 className="font-semibold text-lg">Occupancy Pattern</h3>
            <p className="text-sm text-muted-foreground">Tables occupied vs available by hour</p>
          </div>
          <div className="h-[240px] px-2 pb-2">
            {occupancyOverTime.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No occupancy history yet</div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={occupancyOverTime} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="occGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="avGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                <XAxis dataKey="hour" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} dy={8} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                <RechartsTooltip content={({ active, payload, label }) => active && payload?.length ? (
                  <div className="bg-card border border-border shadow-lg rounded-xl p-3 space-y-1">
                    <p className="text-xs text-muted-foreground mb-1">{label}</p>
                    {payload.map(p => <div key={String(p.name)} className="flex justify-between gap-4"><span className="text-xs capitalize text-muted-foreground">{p.name}</span><span className="text-sm font-bold" style={{ color: p.color }}>{p.value}</span></div>)}
                  </div>
                ) : null} />
                <Area type="monotone" dataKey="occupied" stroke="#ef4444" strokeWidth={2} fill="url(#occGrad)" name="occupied" />
                <Area type="monotone" dataKey="available" stroke="#10b981" strokeWidth={2} fill="url(#avGrad)" name="available" />
              </AreaChart>
            </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-2 rounded-2xl border-border/50 shadow-sm p-6">
          <div className="mb-4">
            <h3 className="font-semibold text-lg">Status Now</h3>
            <p className="text-sm text-muted-foreground">Live from database · {total} tables</p>
          </div>
          <div className="h-[160px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={statusPie} dataKey="value" cx="50%" cy="50%" innerRadius={50} outerRadius={72} paddingAngle={4}>
                  {statusPie.map((entry, i) => <Cell key={i} fill={entry.color} />)}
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
            {statusPie.map((s) => (
              <div key={s.name} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="text-sm text-muted-foreground">{s.name}</span>
                </div>
                <span className="text-sm font-semibold">{Number(s.value)} tables</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Turnover by location */}
      {isAll && (
        <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
          <div className="p-6 pb-2">
            <h3 className="font-semibold text-lg">Tables by Branch</h3>
            <p className="text-sm text-muted-foreground">Table count per location from DB</p>
          </div>
          <div className="h-[220px] px-2 pb-2">
            {turnoverByLocation.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No turnover data yet</div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={turnoverByLocation} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                <RechartsTooltip content={({ active, payload, label }) => active && payload?.length ? (
                  <div className="bg-card border border-border shadow-lg rounded-xl p-3">
                    <p className="text-xs text-muted-foreground mb-1">{label}</p>
                    <p className="text-base font-bold text-primary">{payload[0].value}× avg turnover</p>
                  </div>
                ) : null} />
                <Bar dataKey="turnover" fill="hsl(var(--primary))" radius={[5, 5, 0, 0]} barSize={28} />
              </BarChart>
            </ResponsiveContainer>
            )}
          </div>
        </Card>
      )}

      {/* Table grid — real DB data */}
      <Card className="rounded-2xl border-border/50 shadow-sm p-6">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-lg">Floor Snapshot</h3>
            <p className="text-sm text-muted-foreground">Current status for each table — click to manage in Table Management</p>
          </div>
          <div className="flex gap-3">
            {Object.entries(TABLE_STATUS_COLORS).slice(0, 3).map(([status, color]) => (
              <div key={status} className="flex items-center gap-1.5">
                <div className={`w-2.5 h-2.5 rounded-full ${color}`} />
                <span className="text-xs text-muted-foreground">{status}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-12 gap-2">
          {tables.map((t: any) => (
            <button
              key={t.id}
              onClick={() => setLocation("/tables")}
              title={`Table ${t.tableNumber ?? t.tableNo ?? t.number} — ${t.status}${t.location ? ` (${t.location})` : ""}`}
              className={`aspect-square rounded-xl border-2 flex items-center justify-center text-xs font-bold transition-all hover:scale-105 ${
                t.status === "Occupied"  ? "bg-red-500/15 border-red-400 text-red-700" :
                t.status === "Reserved"  ? "bg-amber-400/15 border-amber-400 text-amber-700" :
                t.status === "Cleaning"  ? "bg-blue-400/15 border-blue-400 text-blue-700" :
                "bg-emerald-500/10 border-emerald-400/50 text-emerald-700"
              }`}
            >
              {t.tableNumber ?? t.tableNo ?? t.number}
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
