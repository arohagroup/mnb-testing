import { CashAlerts } from "@/components/finance/cash-reconciliation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import {
  Building2, Users, DollarSign, TrendingUp, ShoppingCart, AlertTriangle,
  Clock, Package, FileText, ChefHat, Wallet, Award, Activity, HeartPulse
} from "lucide-react";

const ROLES = [
  { id: "owner", label: "Owner" },
  { id: "gm",    label: "General Manager" },
  { id: "rm",    label: "Restaurant Manager" },
  { id: "fm",    label: "Finance Manager" },
  { id: "pm",    label: "Procurement Manager" },
  { id: "wm",    label: "Warehouse Manager" },
  { id: "hr",    label: "HR Manager" },
  { id: "km",    label: "Kitchen Manager" },
];

const BRANCH_PERF: { name: string; value: number }[] = [];
const HOURLY_TRAFFIC: { time: string; covers: number }[] = [];
const COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-popover border border-border p-3 rounded-lg shadow-md text-sm">
        <p className="font-medium text-foreground mb-1">{label || payload[0].name}</p>
        <p className="text-primary font-bold">{payload[0].value?.toLocaleString()}</p>
      </div>
    );
  }
  return null;
};

// Helper: parse date strings like "15 Jan 2026" or ISO strings
function parseMonth(dateStr: string): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) return d.toLocaleString("default", { month: "short" });
  // Try "dd Mmm yyyy" format
  const parts = dateStr.trim().split(" ");
  if (parts.length >= 2) return parts[1].slice(0, 3);
  return "";
}

// Group array items by month, summing a numeric field
function groupByMonth(items: any[], dateField: string, valueField: string) {
  const ORDER = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const acc: Record<string, number> = {};
  for (const item of items) {
    const m = parseMonth(item[dateField]);
    if (m) acc[m] = (acc[m] ?? 0) + Number(item[valueField] ?? 0);
  }
  return ORDER.filter(m => acc[m] !== undefined).map(m => ({ name: m, value: Math.round(acc[m]) }));
}

function bhd(n: number) {
  return `BHD ${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export default function SuperAdminRoleDashboards() {
  const [role, setRole] = useState("owner");

  // ── Live data queries ──────────────────────────────────────────────
  const { data: invoices = []       } = useQuery({ queryKey: ["invoices"],       queryFn: api.invoices.list });
  const { data: expenses = []       } = useQuery({ queryKey: ["expenses"],       queryFn: api.expenses.list });
  const { data: vendors = []        } = useQuery({ queryKey: ["vendors"],        queryFn: api.vendors.list });
  const { data: purchaseOrders = [] } = useQuery({ queryKey: ["purchase-orders"],queryFn: api.purchaseOrders.list });
  const { data: vendorPayments = [] } = useQuery({ queryKey: ["vendor-payments"],queryFn: api.vendorPayments.list });
  const { data: employees = []      } = useQuery({ queryKey: ["employees"],      queryFn: api.employees.list });
  const { data: payroll = []        } = useQuery({ queryKey: ["payroll"],        queryFn: api.payroll.list });
  // Operations — orders, tables, inventory
  const { data: opsStats            } = useQuery({ queryKey: ["operations-stats-all"],   queryFn: () => api.operations.stats("all") });
  const { data: inventoryAlertsList = [] } = useQuery({ queryKey: ["inventory-items-all"], queryFn: () => api.operations.inventory("all") });

  // ── Owner summaries ────────────────────────────────────────────────
  const totalRevenue   = invoices.reduce((s, i) => s + Number(i.total ?? 0), 0);
  const totalExpenses  = expenses.reduce((s, e) => s + Number(e.amount ?? 0), 0);
  const netProfit      = totalRevenue - totalExpenses;
  const profitMargin   = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : "0.0";
  const revenueTrend   = groupByMonth(invoices, "date", "total");

  // ── Finance Manager summaries ─────────────────────────────────────
  const unpaidInvoices = invoices.filter(i => i.status !== "Paid");
  const overdueInvoices = invoices.filter(i => i.status === "Overdue");
  const totalAR        = unpaidInvoices.reduce((s, i) => s + Number(i.amountDue ?? 0), 0);
  const overdueAR      = overdueInvoices.reduce((s, i) => s + Number(i.amountDue ?? 0), 0);
  const totalVAT       = unpaidInvoices.reduce((s, i) => s + Number(i.vat ?? 0), 0);
  const totalAP        = purchaseOrders
    .filter(p => !["Received","Cancelled","Closed"].includes(p.status))
    .reduce((s, p) => s + Number(p.total ?? 0), 0);

  // Income vs Expenses chart by month
  const incomeByMonth: Record<string, number> = {};
  for (const inv of invoices) {
    const m = parseMonth(inv.date ?? inv.invoiceDate);
    if (m) incomeByMonth[m] = (incomeByMonth[m] ?? 0) + Number(inv.total ?? 0);
  }
  const expByMonth: Record<string, number> = {};
  for (const exp of expenses) {
    const m = parseMonth(exp.date);
    if (m) expByMonth[m] = (expByMonth[m] ?? 0) + Number(exp.amount ?? 0);
  }
  const allMonths = [...new Set([...Object.keys(incomeByMonth), ...Object.keys(expByMonth)])];
  const ORDER = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const incomeExpChart = ORDER.filter(m => allMonths.includes(m)).map(m => ({
    name: m,
    inc:  Math.round((incomeByMonth[m] ?? 0) / 100) * 100,   // scale to hundreds for chart
    exp:  Math.round((expByMonth[m] ?? 0) / 100) * 100,
  }));

  // Expense breakdown by category
  const catAcc: Record<string, number> = {};
  for (const e of expenses) catAcc[e.category] = (catAcc[e.category] ?? 0) + Number(e.amount ?? 0);
  const totalCatSum = Object.values(catAcc).reduce((a, b) => a + b, 0);
  const costBreakdown = Object.entries(catAcc)
    .sort((a, b) => b[1] - a[1])
    .map(([name, v]) => ({ name: name.length > 10 ? name.slice(0, 10) : name, value: Math.round((v / totalCatSum) * 100) }));

  // ── Procurement Manager summaries ─────────────────────────────────
  const activeVendors = vendors.filter(v => v.status === "Active");
  const openPOs       = purchaseOrders.filter(p => !["Received","Cancelled","Closed"].includes(p.status));
  const openPOValue   = openPOs.reduce((s, p) => s + Number(p.total ?? 0), 0);
  const totalSpend    = vendorPayments.reduce((s, p) => s + Number(p.amount ?? 0), 0);

  // Top vendors by payment amount
  const vendorSpendMap: Record<string, number> = {};
  for (const p of vendorPayments) {
    const name = p.vendorName ?? "Unknown";
    vendorSpendMap[name] = (vendorSpendMap[name] ?? 0) + Number(p.amount ?? 0);
  }
  const topVendors = Object.entries(vendorSpendMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, amount], i, arr) => ({
      name,
      amount: bhd(amount),
      trend: "",
      cat: vendors.find(v => v.name?.includes(name.split(" ")[0]))?.category ?? "Supplier",
    }));

  // Vendor spend chart data
  const vendorChartData = Object.entries(vendorSpendMap)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name: name.split(" ")[0], value: Math.round(value) }));

  // ── HR Manager summaries ──────────────────────────────────────────
  const activeEmployees = employees.filter(e => e.status === "Active");
  const pendingPayroll  = payroll.filter(p => p.status === "Pending");

  // Headcount by department
  const deptAcc: Record<string, number> = {};
  for (const e of activeEmployees) deptAcc[e.department] = (deptAcc[e.department] ?? 0) + 1;
  const deptData = Object.entries(deptAcc)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name: name === "Front of House" ? "Front" : name, value }));

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">

      {/* Header & Switcher */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-border/50 pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Role Dashboards</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Tailored views for enterprise leadership</p>
        </div>
        <div className="w-full md:w-64">
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger className="w-full rounded-xl border-2 h-11">
              <SelectValue placeholder="Select a role view" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {ROLES.map(r => (
                <SelectItem key={r.id} value={r.id} className="rounded-lg">{r.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-6">

        {/* ==================== OWNER ==================== */}
        {role === "owner" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Total Revenue (YTD)" value={bhd(totalRevenue)} trend={`+${profitMargin}% margin`} icon={<span className="text-xs font-black text-emerald-500">BHD</span>} />
              <KpiCard title="Net Profit" value={bhd(netProfit)} trend={`${profitMargin}% margin`} icon={<TrendingUp className="w-5 h-5 text-blue-500" />} />
              <KpiCard title="Active Vendors" value={String(activeVendors.length)} sub="Verified suppliers" icon={<Building2 className="w-5 h-5 text-indigo-500" />} />
              <KpiCard title="Active Locations" value="—" sub="No activity data" icon={<Activity className="w-5 h-5 text-fuchsia-500" />} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card className="col-span-1 md:col-span-2 p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-1">Revenue by Month</h3>
                <p className="text-sm text-muted-foreground mb-6">Invoice totals from database</p>
                <div className="h-[300px] w-full">
                  {revenueTrend.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={revenueTrend}>
                        <defs>
                          <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                            <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dy={10} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dx={-10} tickFormatter={v => `${(v/1000).toFixed(0)}k`} />
                        <Tooltip content={<CustomTooltip />} />
                        <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" strokeWidth={3} fillOpacity={1} fill="url(#colorRev)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No invoice data yet</div>
                  )}
                </div>
              </Card>

              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-6">Financial Summary</h3>
                <div className="space-y-5">
                  {[
                    { label: "Total Invoiced", value: bhd(totalRevenue), color: "text-emerald-600" },
                    { label: "Total Expenses", value: bhd(totalExpenses), color: "text-rose-500" },
                    { label: "Net Profit", value: bhd(netProfit), color: "text-primary" },
                    { label: "Outstanding A/R", value: bhd(totalAR), color: "text-amber-600" },
                    { label: "Vendor Spend", value: bhd(totalSpend), color: "text-blue-500" },
                  ].map((row, i) => (
                    <div key={i} className="flex items-center justify-between border-b border-border/40 pb-3 last:border-0 last:pb-0">
                      <span className="text-sm text-muted-foreground">{row.label}</span>
                      <span className={`font-bold text-sm ${row.color}`}>{row.value}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ==================== GENERAL MANAGER ==================== */}
        {role === "gm" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Active Staff" value={String(activeEmployees.length)} sub="Across branches" icon={<Users className="w-5 h-5 text-blue-500" />} />
              <KpiCard title="Avg CSAT" value="—" icon={<HeartPulse className="w-5 h-5 text-red-500" />} />
              <KpiCard title="Pending Approvals" value={String(pendingPayroll.length + openPOs.length)} sub="Payroll + POs" icon={<FileText className="w-5 h-5 text-amber-500" />} />
              <KpiCard title="Today's Ops Score" value="—" icon={<Award className="w-5 h-5 text-emerald-500" />} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-6">Operations Health by Branch</h3>
                <div className="h-[300px] w-full">
                  {BRANCH_PERF.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No branch performance data yet</div>
                  ) : <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={BRANCH_PERF}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dy={10} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dx={-10} hide />
                      <Tooltip cursor={{ fill: "hsl(var(--muted)/0.5)" }} />
                      <Bar dataKey="value" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>}
                </div>
              </Card>
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden flex flex-col">
                <h3 className="font-bold text-lg mb-4">Manager Leaderboard</h3>
                <div className="flex-1 overflow-auto -mx-6 px-6">
                  <div className="space-y-4">
                    <p className="py-8 text-center text-sm text-muted-foreground">No manager data yet</p>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ==================== RESTAURANT MANAGER ==================== */}
        {role === "rm" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Today's Orders" value={String(opsStats?.totalOrders ?? 0)} sub="All branches today" icon={<Users className="w-5 h-5 text-indigo-500" />} />
              <KpiCard title="Active Tables" value={String(opsStats?.activeTables ?? 0)} sub={`${opsStats?.occupiedTables ?? 0} occupied`} icon={<Clock className="w-5 h-5 text-emerald-500" />} />
              <KpiCard title="Inventory Alerts" value={String(opsStats?.inventoryAlerts ?? 0)} sub="Items need restock" icon={<ShoppingCart className="w-5 h-5 text-amber-500" />} />
              <KpiCard title="Staff Active" value={String(activeEmployees.length)} sub="From HR system" icon={<AlertTriangle className="w-5 h-5 text-red-500" />} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-6">Today's Traffic</h3>
                <div className="h-[300px] w-full">
                  {HOURLY_TRAFFIC.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No traffic data yet</div>
                  ) : <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={HOURLY_TRAFFIC}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dy={10} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dx={-10} />
                      <Tooltip contentStyle={{ borderRadius: "8px", border: "1px solid hsl(var(--border))" }} />
                      <Line type="monotone" dataKey="covers" stroke="hsl(var(--chart-1))" strokeWidth={4} dot={{ r: 4, fill: "hsl(var(--chart-1))" }} />
                    </LineChart>
                  </ResponsiveContainer>}
                </div>
              </Card>
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden">
                <h3 className="font-bold text-lg mb-4">Top Menu Items (Today)</h3>
                <div className="space-y-4 mt-2">
                  <p className="py-8 text-center text-sm text-muted-foreground">No menu sales data yet</p>
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ==================== FINANCE MANAGER ==================== */}
        {role === "fm" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="col-span-full"><CashAlerts /></div>
              <KpiCard title="Total Invoiced" value={bhd(totalRevenue)} trend={`${unpaidInvoices.length} unpaid`} icon={<Wallet className="w-5 h-5 text-emerald-500" />} />
              <KpiCard title="A/R Outstanding" value={bhd(totalAR)} sub={overdueAR > 0 ? `${bhd(overdueAR)} overdue` : "No overdue"} icon={<span className="text-xs font-black text-amber-500">BHD</span>} />
              <KpiCard title="A/P (Open POs)" value={bhd(totalAP)} sub={`${openPOs.length} open orders`} icon={<FileText className="w-5 h-5 text-blue-500" />} />
              <KpiCard title="VAT Payable" value={bhd(totalVAT)} sub="On unpaid invoices" icon={<Building2 className="w-5 h-5 text-fuchsia-500" />} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card className="col-span-1 md:col-span-2 p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-1">Income vs Expenses</h3>
                <p className="text-sm text-muted-foreground mb-6">From database — invoices vs expense records</p>
                <div className="h-[300px] w-full">
                  {incomeExpChart.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={incomeExpChart}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dy={10} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dx={-10} tickFormatter={v => `${v/1000}k`} />
                        <Tooltip cursor={{ fill: "hsl(var(--muted)/0.5)" }} contentStyle={{ borderRadius: "8px", border: "1px solid hsl(var(--border))" }} />
                        <Bar dataKey="inc" name="Income (BHD)" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} maxBarSize={30} />
                        <Bar dataKey="exp" name="Expenses (BHD)" fill="hsl(var(--chart-5))" radius={[4, 4, 0, 0]} maxBarSize={30} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground text-sm">Loading data…</div>
                  )}
                </div>
              </Card>

              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-1">Cost Breakdown</h3>
                <p className="text-sm text-muted-foreground mb-4">By expense category</p>
                {costBreakdown.length > 0 ? (
                  <>
                    <div className="h-[200px] w-full flex items-center justify-center">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={costBreakdown} innerRadius={55} outerRadius={75} paddingAngle={5} dataKey="value">
                            {costBreakdown.map((_, index) => (
                              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v) => [`${v}%`]} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      {costBreakdown.map((entry, index) => (
                        <div key={index} className="flex items-center gap-2 text-xs">
                          <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                          <span className="text-muted-foreground truncate">{entry.name} ({entry.value}%)</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="h-[200px] flex items-center justify-center text-muted-foreground text-sm">Loading…</div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* ==================== PROCUREMENT MANAGER ==================== */}
        {role === "pm" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Open POs" value={String(openPOs.length)} sub={`Value: ${bhd(openPOValue)}`} icon={<ShoppingCart className="w-5 h-5 text-indigo-500" />} />
              <KpiCard title="Total POs" value={String(purchaseOrders.length)} sub="All time" icon={<AlertTriangle className="w-5 h-5 text-amber-500" />} />
              <KpiCard title="Active Vendors" value={String(activeVendors.length)} sub={`of ${vendors.length} total`} icon={<Building2 className="w-5 h-5 text-blue-500" />} />
              <KpiCard title="Total Spend" value={bhd(totalSpend)} sub="All vendor payments" icon={<span className="text-xs font-black text-emerald-500">BHD</span>} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden">
                <h3 className="font-bold text-lg mb-1">Top Vendors by Spend</h3>
                <p className="text-sm text-muted-foreground mb-4">From payment records</p>
                {topVendors.length > 0 ? (
                  <div className="space-y-4 mt-2">
                    {topVendors.map((v, i) => (
                      <div key={i} className="flex items-center justify-between pb-4 border-b border-border/50 last:border-0 last:pb-0">
                        <div>
                          <p className="font-semibold text-sm">{v.name}</p>
                          <p className="text-xs text-muted-foreground">{v.cat}</p>
                        </div>
                        <div className="text-right">
                          <span className="font-bold text-sm text-foreground block">{v.amount}</span>
                          <span className={`text-[10px] font-bold ${v.trend.startsWith('+') ? 'text-rose-500' : v.trend.startsWith('-') ? 'text-emerald-500' : 'text-muted-foreground'}`}>{v.trend} spend</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="h-32 flex items-center justify-center text-muted-foreground text-sm">No payment data yet</div>
                )}
              </Card>
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-1">Spend by Vendor</h3>
                <p className="text-sm text-muted-foreground mb-4">Total payments from database</p>
                <div className="h-[280px] w-full">
                  {vendorChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={vendorChartData} layout="vertical" margin={{ left: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} width={55} />
                        <Tooltip cursor={{ fill: "hsl(var(--muted)/0.5)" }} contentStyle={{ borderRadius: "8px", border: "1px solid hsl(var(--border))" }} />
                        <Bar dataKey="value" name="BHD" fill="hsl(var(--chart-2))" radius={[0, 4, 4, 0]} maxBarSize={24} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground text-sm">No data yet</div>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ==================== WAREHOUSE MANAGER ==================== */}
        {role === "wm" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Low Stock Alerts" value={String(opsStats?.inventoryAlerts ?? 0)} sub="Needs reorder" icon={<AlertTriangle className="w-5 h-5 text-red-500" />} />
              <KpiCard title="Critical Items" value={String(inventoryAlertsList.filter((i: any) => i.status === "Critical").length)} sub="Immediate action" icon={<Package className="w-5 h-5 text-blue-500" />} />
              <KpiCard title="Locations Affected" value={String(new Set(inventoryAlertsList.map((i: any) => i.location)).size)} sub="Branches with alerts" icon={<Activity className="w-5 h-5 text-amber-500" />} />
              <KpiCard title="Total Alert Items" value={String(inventoryAlertsList.length)} sub="Critical + Low" icon={<TrendingUp className="w-5 h-5 text-emerald-500" />} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden flex flex-col">
                <h3 className="font-bold text-lg mb-4 text-rose-500 flex items-center gap-2"><AlertTriangle className="w-5 h-5"/> Critical Stock Items</h3>
                <div className="flex-1 overflow-auto -mx-6 px-6">
                  <div className="space-y-3">
                    {inventoryAlertsList.filter((i: any) => i.status === "Critical").map((m: any, i: number) => (
                      <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30">
                        <div>
                          <p className="font-semibold text-sm text-rose-900 dark:text-rose-400">{m.item}</p>
                          <p className="text-xs text-rose-700/70 dark:text-rose-400/70">{m.location}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-sm text-rose-600">{m.currentStock}</p>
                          <p className="text-[10px] text-rose-500/70">Min: {m.minStock}</p>
                        </div>
                      </div>
                    ))}
                    {inventoryAlertsList.filter((i: any) => i.status === "Critical").length === 0 && (
                      <div className="py-6 text-center text-sm text-muted-foreground">No critical items</div>
                    )}
                  </div>
                </div>
              </Card>
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden flex flex-col">
                <h3 className="font-bold text-lg mb-4 text-amber-600 flex items-center gap-2"><AlertTriangle className="w-5 h-5"/> Low Stock Items</h3>
                <div className="flex-1 overflow-auto -mx-6 px-6">
                  <div className="space-y-3">
                    {inventoryAlertsList.filter((i: any) => i.status === "Low").map((m: any, i: number) => (
                      <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30">
                        <div>
                          <p className="font-semibold text-sm text-amber-900 dark:text-amber-400">{m.item}</p>
                          <p className="text-xs text-amber-700/70 dark:text-amber-400/70">{m.location}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-sm text-amber-600">{m.currentStock}</p>
                          <p className="text-[10px] text-amber-500/70">Min: {m.minStock}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ==================== HR MANAGER ==================== */}
        {role === "hr" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Total Headcount" value={String(employees.length)} sub={`${activeEmployees.length} active`} icon={<Users className="w-5 h-5 text-indigo-500" />} />
              <KpiCard title="Departments" value={String(Object.keys(deptAcc).length)} sub="Active teams" icon={<Building2 className="w-5 h-5 text-blue-500" />} />
              <KpiCard title="Pending Payroll" value={String(pendingPayroll.length)} sub={pendingPayroll.length > 0 ? "Needs approval" : "All up to date"} icon={<FileText className="w-5 h-5 text-amber-500" />} />
              <KpiCard title="Payroll Entries" value={String(payroll.length)} sub="This period" icon={<Clock className="w-5 h-5 text-emerald-500" />} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-1">Headcount by Department</h3>
                <p className="text-sm text-muted-foreground mb-6">Active employees from HR system</p>
                <div className="h-[300px] w-full">
                  {deptData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={deptData} layout="vertical" margin={{ left: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                        <Tooltip cursor={{ fill: "hsl(var(--muted)/0.5)" }} contentStyle={{ borderRadius: "8px", border: "1px solid hsl(var(--border))" }} />
                        <Bar dataKey="value" name="Employees" fill="hsl(var(--chart-4))" radius={[0, 4, 4, 0]} maxBarSize={30} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground text-sm">Loading…</div>
                  )}
                </div>
              </Card>
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden flex flex-col">
                <h3 className="font-bold text-lg mb-4">Employee List</h3>
                <div className="flex-1 overflow-auto -mx-6 px-6 space-y-3">
                  {activeEmployees.slice(0, 6).map((e, i) => (
                    <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border/50">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center font-bold text-primary text-sm">
                          {(e.name ?? e.fullName ?? "?")[0]}
                        </div>
                        <div>
                          <p className="font-semibold text-sm">{e.name ?? e.fullName}</p>
                          <p className="text-xs text-muted-foreground">{e.position ?? e.jobTitle} · {e.branch}</p>
                        </div>
                      </div>
                      <Badge variant="outline" className={`text-[10px] rounded-full border-0 ${e.status === 'Active' ? 'bg-emerald-500/10 text-emerald-700' : 'bg-muted text-muted-foreground'}`}>
                        {e.status}
                      </Badge>
                    </div>
                  ))}
                  {activeEmployees.length > 6 && (
                    <p className="text-center text-xs text-muted-foreground pt-2">+{activeEmployees.length - 6} more employees</p>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ==================== KITCHEN MANAGER ==================== */}
        {role === "km" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <KpiCard title="Today's Orders" value={String(opsStats?.totalOrders ?? 0)} sub="All branches" icon={<ChefHat className="w-5 h-5 text-orange-500" />} />
              <KpiCard title="Active Tables" value={String(opsStats?.activeTables ?? 0)} sub={`${opsStats?.occupiedTables ?? 0} occupied`} icon={<Activity className="w-5 h-5 text-emerald-500" />} />
              <KpiCard title="Stock Alerts" value={String(opsStats?.inventoryAlerts ?? 0)} sub="Items to reorder" icon={<Clock className="w-5 h-5 text-amber-500" />} />
              <KpiCard title="Revenue Today" value={`BHD ${Number(opsStats?.revenue ?? 0).toFixed(3)}`} sub="Completed sales incl. VAT · before credits" icon={<Activity className="w-5 h-5 text-blue-500" />} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm">
                <h3 className="font-bold text-lg mb-6">Food Cost vs Target (%)</h3>
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={[
                      { name: 'Mon', actual: 29.1, target: 28.0 }, { name: 'Tue', actual: 28.5, target: 28.0 },
                      { name: 'Wed', actual: 28.2, target: 28.0 }, { name: 'Thu', actual: 27.8, target: 28.0 },
                      { name: 'Fri', actual: 28.4, target: 28.0 }, { name: 'Sat', actual: 29.5, target: 28.0 }
                    ]}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} dy={10} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12 }} dx={-10} domain={[25, 32]} />
                      <Tooltip />
                      <Line type="monotone" dataKey="actual" name="Actual %" stroke="hsl(var(--chart-2))" strokeWidth={3} />
                      <Line type="monotone" dataKey="target" name="Target %" stroke="hsl(var(--muted-foreground))" strokeWidth={2} strokeDasharray="5 5" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card className="p-6 rounded-2xl border-border/50 shadow-sm overflow-hidden flex flex-col">
                <h3 className="font-bold text-lg mb-4">Top Recipes Volume</h3>
                <div className="flex-1 overflow-auto -mx-6 px-6">
                  <div className="space-y-4">
                    {[
                      { name: "Lamb Machboos", prep: "25m", qty: 85 },
                      { name: "Grilled Chicken", prep: "15m", qty: 72 },
                      { name: "Hummus", prep: "5m", qty: 110 },
                      { name: "Seafood Platter", prep: "20m", qty: 45 },
                    ].map((m, i) => (
                      <div key={i} className="flex items-center justify-between pb-4 border-b border-border/50 last:border-0 last:pb-0">
                        <div>
                          <p className="font-semibold text-sm">{m.name}</p>
                          <p className="text-xs text-muted-foreground">Prep: {m.prep}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-sm text-primary">{m.qty}</p>
                          <p className="text-[10px] text-muted-foreground uppercase">Portions</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

function KpiCard({ title, value, trend, sub, icon }: { title: string, value: string, trend?: string, sub?: string, icon: React.ReactNode }) {
  const isPositive = trend?.startsWith('+');
  const isNegative = trend?.startsWith('-');

  return (
    <Card className="rounded-2xl border-border/60 shadow-sm p-5 flex flex-col justify-between bg-card hover:shadow-md transition-shadow">
      <div className="flex justify-between items-start mb-2">
        <p className="text-sm font-medium text-muted-foreground line-clamp-1">{title}</p>
        <div className="p-2 bg-muted/50 rounded-lg shrink-0">{icon}</div>
      </div>
      <div>
        <p className="text-2xl font-bold text-foreground tracking-tight">{value}</p>
        {(trend || sub) && (
          <p className="text-xs mt-1 font-medium flex items-center gap-1.5">
            {trend && (
              <span className={`${isPositive ? 'text-emerald-600 dark:text-emerald-400' : isNegative ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}`}>
                {trend}
              </span>
            )}
            {sub && <span className="text-muted-foreground">{sub}</span>}
          </p>
        )}
      </div>
    </Card>
  );
}