import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from "recharts";
import { TrendingUp, ShoppingBag, CheckCircle2, XCircle } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchAnalytics = () => fetch(`${BASE}/api/delivery/analytics`).then(r => r.json());

const STATUS_COLORS: Record<string, string> = {
  Delivered: "#22c55e", "Out for Delivery": "#3b82f6", Preparing: "#f59e0b",
  Pending: "#9ca3af", Cancelled: "#ef4444",
};
const PIE_COLORS = ["#f97316","#ef4444","#3b82f6","#22c55e","#9ca3af"];

export default function DeliveryAnalytics() {
  const { data, isLoading } = useQuery({ queryKey: ["delivery-analytics"], queryFn: fetchAnalytics });

  if (isLoading) return (
    <div className="p-8 flex justify-center">
      <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" />
    </div>
  );

  const byPlatform: any[] = data?.byPlatform ?? [];
  const daily: any[] = data?.daily ?? [];
  const topItems: any[] = data?.topItems ?? [];
  const byStatus: any[] = data?.byStatus ?? [];

  // Build daily chart data keyed by date
  const dateMap: Record<string, { date: string; talabat: number; jahez: number }> = {};
  for (const row of daily) {
    const d = new Date(row.day).toLocaleDateString("en-BH", { month: "short", day: "numeric" });
    if (!dateMap[d]) dateMap[d] = { date: d, talabat: 0, jahez: 0 };
    dateMap[d][row.platform as "talabat"|"jahez"] = row.revenue;
  }
  const dailyChart = Object.values(dateMap).slice(-10);

  const talabat = byPlatform.find(p => p.platform === "talabat");
  const jahez = byPlatform.find(p => p.platform === "jahez");

  const platformCards = [
    { label: "Talabat Revenue", value: `BD ${(talabat?.revenue ?? 0).toFixed(2)}`, sub: `${talabat?.delivered ?? 0} delivered`, color: "text-orange-600", bg: "bg-orange-50", icon: TrendingUp },
    { label: "Jahez Revenue", value: `BD ${(jahez?.revenue ?? 0).toFixed(2)}`, sub: `${jahez?.delivered ?? 0} delivered`, color: "text-red-600", bg: "bg-red-50", icon: TrendingUp },
    { label: "Total Orders", value: byPlatform.reduce((s,p) => s + p.totalOrders, 0), sub: "Across all platforms", color: "text-blue-600", bg: "bg-blue-50", icon: ShoppingBag },
    { label: "Completion Rate", value: (() => {
      const total = byPlatform.reduce((s,p) => s + p.totalOrders, 0);
      const done = byPlatform.reduce((s,p) => s + p.delivered, 0);
      return total ? `${((done/total)*100).toFixed(1)}%` : "—";
    })(), sub: "Orders delivered", color: "text-green-600", bg: "bg-green-50", icon: CheckCircle2 },
  ];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Delivery Analytics</h1>
        <p className="text-sm text-gray-500">Performance across Talabat & Jahez platforms</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {platformCards.map(kpi => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon className={`h-5 w-5 ${kpi.color}`} /></div>
              <div>
                <p className="text-xs text-gray-500">{kpi.label}</p>
                <p className="text-xl font-bold text-gray-900">{kpi.value}</p>
                <p className="text-xs text-gray-400">{kpi.sub}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Platform Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-base">Revenue by Platform (Last 10 Days)</CardTitle></CardHeader>
          <CardContent>
            {dailyChart.length === 0 ? (
              <p className="text-center text-gray-400 py-8">No data yet</p>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={dailyChart} barSize={14}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `BD ${v.toFixed(0)}`} />
                  <Tooltip formatter={(v: any) => [`BD ${Number(v).toFixed(2)}`, ""]} />
                  <Legend />
                  <Bar dataKey="talabat" name="Talabat" fill="#f97316" radius={[3,3,0,0]} />
                  <Bar dataKey="jahez" name="Jahez" fill="#ef4444" radius={[3,3,0,0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-base">Order Status Distribution</CardTitle></CardHeader>
          <CardContent>
            {byStatus.length === 0 ? (
              <p className="text-center text-gray-400 py-8">No data yet</p>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={byStatus} dataKey="count" nameKey="status" cx="50%" cy="50%" outerRadius={80} label={({ status, percent }) => `${status} ${(percent*100).toFixed(0)}%`} labelLine={false}>
                    {byStatus.map((entry) => (
                      <Cell key={entry.status} fill={STATUS_COLORS[entry.status] ?? "#9ca3af"} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Platform Stats Table */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="pb-2"><CardTitle className="text-base">Platform Comparison</CardTitle></CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 border-b bg-gray-50">
                <th className="text-left px-4 py-3 font-medium">Platform</th>
                <th className="text-right px-4 py-3 font-medium">Total Orders</th>
                <th className="text-right px-4 py-3 font-medium">Delivered</th>
                <th className="text-right px-4 py-3 font-medium">Cancelled</th>
                <th className="text-right px-4 py-3 font-medium">Revenue</th>
                <th className="text-right px-4 py-3 font-medium">Avg Order</th>
                <th className="text-right px-4 py-3 font-medium">Completion %</th>
              </tr>
            </thead>
            <tbody>
              {byPlatform.map((p) => (
                <tr key={p.platform} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className={`w-6 h-6 rounded ${p.platform === "talabat" ? "bg-orange-500" : "bg-red-500"} flex items-center justify-center text-white text-xs font-bold`}>
                        {p.platform === "talabat" ? "T" : "J"}
                      </div>
                      <span className="font-medium capitalize text-gray-800">{p.platform}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700">{p.totalOrders}</td>
                  <td className="px-4 py-3 text-right text-green-600 font-medium">{p.delivered}</td>
                  <td className="px-4 py-3 text-right text-red-500">{p.cancelled}</td>
                  <td className="px-4 py-3 text-right font-semibold text-gray-800">BD {p.revenue.toFixed(2)}</td>
                  <td className="px-4 py-3 text-right text-gray-600">BD {p.avgOrder.toFixed(2)}</td>
                  <td className="px-4 py-3 text-right">
                    <span className={`font-semibold ${p.totalOrders ? (p.delivered/p.totalOrders > 0.7 ? "text-green-600" : "text-yellow-600") : "text-gray-400"}`}>
                      {p.totalOrders ? `${((p.delivered/p.totalOrders)*100).toFixed(1)}%` : "—"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Top Items by Platform */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {["talabat","jahez"].map(platform => {
          const items = topItems.filter(i => i.platform === platform).slice(0,5);
          const max = items[0]?.qty ?? 1;
          return (
            <Card key={platform} className="border-0 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <div className={`w-5 h-5 rounded ${platform === "talabat" ? "bg-orange-500" : "bg-red-500"} flex items-center justify-center text-white text-xs font-bold`}>
                    {platform === "talabat" ? "T" : "J"}
                  </div>
                  Top Items — {platform === "talabat" ? "Talabat" : "Jahez"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {items.length === 0 && <p className="text-gray-400 text-sm py-4 text-center">No data yet</p>}
                {items.map((item, i) => (
                  <div key={item.name} className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-400 w-4">{i+1}</span>
                    <div className="flex-1">
                      <div className="flex justify-between text-sm mb-0.5">
                        <span className="text-gray-700">{item.name}</span>
                        <span className="text-gray-500">{item.qty}</span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded-full">
                        <div className={`h-1.5 rounded-full ${platform === "talabat" ? "bg-orange-400" : "bg-red-400"}`} style={{ width: `${(item.qty/max)*100}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
