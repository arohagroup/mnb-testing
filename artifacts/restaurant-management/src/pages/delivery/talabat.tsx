import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { RefreshCw, TrendingUp, ShoppingBag, Star, XCircle, CheckCircle2, Clock } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchStats = () => fetch(`${BASE}/api/delivery/platform/talabat/stats`).then(r => r.json());
const fetchOrders = () => fetch(`${BASE}/api/delivery/orders?platform=talabat`).then(r => r.json());

const STATUS_COLOR: Record<string, string> = {
  Delivered: "bg-green-100 text-green-700",
  "Out for Delivery": "bg-blue-100 text-blue-700",
  Preparing: "bg-yellow-100 text-yellow-700",
  Pending: "bg-gray-100 text-gray-700",
  Cancelled: "bg-red-100 text-red-700",
};

export default function TalabatIntegration() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: stats, isLoading: loadingStats } = useQuery({ queryKey: ["talabat-stats"], queryFn: fetchStats });
  const { data: ordersData } = useQuery({ queryKey: ["talabat-orders"], queryFn: fetchOrders });

  const syncMutation = useMutation({
    mutationFn: () =>
      fetch(`${BASE}/api/delivery-platforms/talabat`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name:"Talabat", storeId:"TLB-BH-40291", apiKey:"tlbt_live_8f92********************", webhookUrl:"https://api.alzain-group.bh/webhooks/talabat", status:"Connected", syncStatus:"Synced", lastSync:"Just now" }),
      }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["talabat-stats"] });
      toast({ title: "Synced", description: "Talabat data refreshed successfully." });
    },
  });

  const orders = ordersData?.orders ?? [];
  const recent = orders.slice(0, 8);

  if (loadingStats) return (
    <div className="p-8 flex items-center justify-center">
      <div className="animate-spin h-8 w-8 border-4 border-orange-500 border-t-transparent rounded-full" />
    </div>
  );

  const platform = stats?.platform;
  const isConnected = platform?.status === "Connected";

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-orange-500 rounded-xl flex items-center justify-center text-white text-xl font-bold shadow">T</div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Talabat Integration</h1>
            <p className="text-sm text-gray-500">Store ID: {platform?.storeId} · Webhook active</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Badge className={isConnected ? "bg-green-100 text-green-700 border-green-200" : "bg-red-100 text-red-700"}>
            {isConnected ? "● Connected" : "● Disconnected"}
          </Badge>
          <Button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="bg-orange-500 hover:bg-orange-600 text-white">
            <RefreshCw className={`h-4 w-4 mr-2 ${syncMutation.isPending ? "animate-spin" : ""}`} />
            Sync Now
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Today's Orders", value: stats?.todayOrders ?? 0, icon: ShoppingBag, color: "text-orange-600", bg: "bg-orange-50" },
          { label: "Today's Revenue", value: `BD ${(stats?.todayRevenue ?? 0).toFixed(2)}`, icon: TrendingUp, color: "text-green-600", bg: "bg-green-50" },
          { label: "Avg Order Value", value: `BD ${(stats?.avgOrderValue ?? 0).toFixed(2)}`, icon: CheckCircle2, color: "text-blue-600", bg: "bg-blue-50" },
          { label: "Rating", value: `${stats?.rating ?? "—"} ★`, icon: Star, color: "text-yellow-600", bg: "bg-yellow-50" },
        ].map((kpi) => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon className={`h-5 w-5 ${kpi.color}`} /></div>
              <div>
                <p className="text-xs text-gray-500">{kpi.label}</p>
                <p className="text-xl font-bold text-gray-900">{kpi.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Order breakdown */}
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-base">Order Breakdown</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {[
              { label: "Total Orders", value: stats?.totalOrders ?? 0, icon: ShoppingBag, color: "text-gray-700" },
              { label: "Completed", value: stats?.completed ?? 0, icon: CheckCircle2, color: "text-green-600" },
              { label: "Cancelled", value: stats?.cancelled ?? 0, icon: XCircle, color: "text-red-500" },
              { label: "Total Revenue", value: `BD ${(stats?.totalRevenue ?? 0).toFixed(2)}`, icon: TrendingUp, color: "text-blue-600" },
            ].map(item => (
              <div key={item.label} className="flex items-center justify-between py-1 border-b border-gray-50 last:border-0">
                <div className="flex items-center gap-2 text-sm text-gray-500"><item.icon className={`h-4 w-4 ${item.color}`} />{item.label}</div>
                <span className={`font-semibold text-sm ${item.color}`}>{item.value}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Top Items */}
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-base">Top Selling Items</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {(stats?.topItems ?? []).map((item: any, i: number) => (
              <div key={item.name} className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-400 w-4">{i+1}</span>
                <div className="flex-1">
                  <div className="flex justify-between text-sm mb-0.5">
                    <span className="text-gray-700 truncate">{item.name}</span>
                    <span className="text-gray-500 ml-2">{item.qty} sold</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full">
                    <div className="h-1.5 bg-orange-400 rounded-full" style={{ width: `${Math.min(100, (item.qty / ((stats?.topItems[0]?.qty ?? 1))) * 100)}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Connection Info */}
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-base">Connection Details</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[
              { label: "Store ID", value: platform?.storeId },
              { label: "API Key", value: platform?.apiKey },
              { label: "Webhook URL", value: "✓ Active", extra: "text-green-600" },
              { label: "Sync Status", value: platform?.syncStatus },
              { label: "Last Sync", value: platform?.lastSync },
            ].map(row => (
              <div key={row.label} className="flex justify-between gap-2 border-b border-gray-50 pb-1 last:border-0">
                <span className="text-gray-500">{row.label}</span>
                <span className={`font-medium text-right truncate max-w-[160px] ${row.extra ?? "text-gray-800"}`}>{row.value ?? "—"}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Recent Orders */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base">Recent Orders</CardTitle>
          <span className="text-xs text-gray-400">{orders.length} total</span>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-400 border-b">
                  <th className="text-left px-4 py-2 font-medium">Order #</th>
                  <th className="text-left px-4 py-2 font-medium">Customer</th>
                  <th className="text-left px-4 py-2 font-medium">Items</th>
                  <th className="text-left px-4 py-2 font-medium">Total</th>
                  <th className="text-left px-4 py-2 font-medium">Driver</th>
                  <th className="text-left px-4 py-2 font-medium">Status</th>
                  <th className="text-left px-4 py-2 font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((order: any) => (
                  <tr key={order.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-4 py-2 font-mono text-orange-600 font-medium">{order.orderNumber}</td>
                    <td className="px-4 py-2 text-gray-700">{order.customerName}</td>
                    <td className="px-4 py-2 text-gray-500 max-w-[180px] truncate">
                      {order.items.map((i: any) => `${i.name} ×${i.qty}`).join(", ")}
                    </td>
                    <td className="px-4 py-2 font-semibold text-gray-800">BD {order.total.toFixed(2)}</td>
                    <td className="px-4 py-2 text-gray-500">{order.driverName || "—"}</td>
                    <td className="px-4 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[order.status] ?? "bg-gray-100 text-gray-600"}`}>{order.status}</span>
                    </td>
                    <td className="px-4 py-2 text-gray-400 text-xs">
                      <Clock className="inline h-3 w-3 mr-1" />
                      {new Date(order.createdAt).toLocaleTimeString("en-BH",{hour:"2-digit",minute:"2-digit"})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {recent.length === 0 && <p className="text-center text-gray-400 py-8">No orders yet</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
