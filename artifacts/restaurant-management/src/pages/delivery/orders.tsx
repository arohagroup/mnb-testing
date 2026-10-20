import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { ShoppingBag, CheckCircle2, XCircle, Truck, Clock, ChevronDown, ChevronUp } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

const STATUS_COLOR: Record<string, string> = {
  Delivered: "bg-green-100 text-green-700",
  "Out for Delivery": "bg-blue-100 text-blue-700",
  Preparing: "bg-yellow-100 text-yellow-700",
  Pending: "bg-gray-100 text-gray-600",
  Cancelled: "bg-red-100 text-red-600",
};

const PLATFORM_COLOR: Record<string, string> = {
  talabat: "bg-orange-100 text-orange-700",
  jahez: "bg-red-100 text-red-700",
};

const ORDER_STATUSES = ["Pending","Preparing","Out for Delivery","Delivered","Cancelled"];

export default function DeliveryOrders() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [platform, setPlatform] = useState("all");
  const [status, setStatus] = useState("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["delivery-orders", platform, status],
    queryFn: () => {
      const params = new URLSearchParams();
      if (platform !== "all") params.set("platform", platform);
      if (status !== "all") params.set("status", status);
      return fetch(`${BASE}/api/delivery/orders?${params}`).then(r => r.json());
    },
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, newStatus }: { id: string; newStatus: string }) =>
      fetch(`${BASE}/api/delivery/orders/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["delivery-orders"] });
      toast({ title: "Updated", description: "Order status updated." });
    },
  });

  const orders = data?.orders ?? [];
  const summary = data?.summary;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Delivery Orders</h1>
          <p className="text-sm text-gray-500">All orders from Talabat & Jahez</p>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Total Orders", value: Number(summary?.total ?? 0), icon: ShoppingBag, color: "text-blue-600", bg: "bg-blue-50" },
          { label: "Active", value: Number(summary?.active ?? 0), icon: Truck, color: "text-yellow-600", bg: "bg-yellow-50" },
          { label: "Delivered", value: Number(summary?.delivered ?? 0), icon: CheckCircle2, color: "text-green-600", bg: "bg-green-50" },
          { label: "Revenue", value: `BD ${Number(summary?.revenue ?? 0).toFixed(2)}`, icon: CheckCircle2, color: "text-purple-600", bg: "bg-purple-50" },
        ].map(kpi => (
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

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <Select value={platform} onValueChange={setPlatform}>
          <SelectTrigger className="w-40 bg-white border-gray-200">
            <SelectValue placeholder="Platform" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Platforms</SelectItem>
            <SelectItem value="talabat">Talabat</SelectItem>
            <SelectItem value="jahez">Jahez</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-44 bg-white border-gray-200">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {ORDER_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Orders List */}
      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin h-7 w-7 border-4 border-blue-500 border-t-transparent rounded-full" />
            </div>
          ) : orders.length === 0 ? (
            <p className="text-center text-gray-400 py-12">No orders found</p>
          ) : (
            <div className="divide-y divide-gray-50">
              {orders.map((order: any) => (
                <div key={order.id} className="hover:bg-gray-50 transition-colors">
                  {/* Row */}
                  <div className="flex items-center gap-3 px-4 py-3 cursor-pointer" onClick={() => setExpanded(expanded === order.id ? null : order.id)}>
                    <div className="flex-1 grid grid-cols-6 gap-3 items-center text-sm min-w-0">
                      <div>
                        <p className="font-mono font-semibold text-gray-800">{order.orderNumber}</p>
                        <span className={`px-1.5 py-0.5 rounded text-xs font-medium capitalize ${PLATFORM_COLOR[order.platform]}`}>{order.platform}</span>
                      </div>
                      <div>
                        <p className="font-medium text-gray-800 truncate">{order.customerName}</p>
                        <p className="text-gray-400 text-xs truncate">{order.customerPhone}</p>
                      </div>
                      <div className="text-gray-500 text-xs truncate col-span-1">
                        {order.items.map((i: any) => `${i.name} ×${i.qty}`).join(", ")}
                      </div>
                      <div>
                        <p className="font-semibold text-gray-800">BD {order.total.toFixed(2)}</p>
                        <p className="text-gray-400 text-xs">{order.branch}</p>
                      </div>
                      <div>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[order.status] ?? "bg-gray-100 text-gray-600"}`}>{order.status}</span>
                      </div>
                      <div className="text-gray-400 text-xs">
                        <Clock className="inline h-3 w-3 mr-1" />
                        {new Date(order.createdAt).toLocaleDateString("en-BH",{month:"short",day:"numeric"})}
                        {" "}{new Date(order.createdAt).toLocaleTimeString("en-BH",{hour:"2-digit",minute:"2-digit"})}
                      </div>
                    </div>
                    {expanded === order.id ? <ChevronUp className="h-4 w-4 text-gray-400 flex-shrink-0" /> : <ChevronDown className="h-4 w-4 text-gray-400 flex-shrink-0" />}
                  </div>

                  {/* Expanded detail */}
                  {expanded === order.id && (
                    <div className="px-4 pb-4 bg-gray-50 border-t border-gray-100">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3">
                        {/* Items */}
                        <div>
                          <p className="text-xs font-semibold text-gray-500 mb-2 uppercase tracking-wide">Order Items</p>
                          <div className="space-y-1">
                            {order.items.map((item: any, idx: number) => (
                              <div key={idx} className="flex justify-between text-sm">
                                <span className="text-gray-700">{item.name} ×{item.qty}</span>
                                <span className="text-gray-500">BD {(item.qty * item.price).toFixed(2)}</span>
                              </div>
                            ))}
                            <div className="flex justify-between text-xs text-gray-400 pt-1 border-t border-gray-200">
                              <span>Delivery Fee</span><span>BD {order.deliveryFee.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between text-sm font-semibold text-gray-800 pt-1 border-t border-gray-200">
                              <span>Total</span><span>BD {order.total.toFixed(2)}</span>
                            </div>
                          </div>
                        </div>
                        {/* Delivery Info */}
                        <div>
                          <p className="text-xs font-semibold text-gray-500 mb-2 uppercase tracking-wide">Delivery Info</p>
                          <div className="space-y-1 text-sm">
                            <div><span className="text-gray-400">Address: </span><span className="text-gray-700">{order.customerAddress}</span></div>
                            {order.driverName && <div><span className="text-gray-400">Driver: </span><span className="text-gray-700">{order.driverName}</span></div>}
                            {order.driverPhone && <div><span className="text-gray-400">Phone: </span><span className="text-gray-700">{order.driverPhone}</span></div>}
                            <div><span className="text-gray-400">ETA: </span><span className="text-gray-700">{order.estimatedDelivery}</span></div>
                          </div>
                        </div>
                        {/* Update Status */}
                        <div>
                          <p className="text-xs font-semibold text-gray-500 mb-2 uppercase tracking-wide">Update Status</p>
                          <div className="flex flex-col gap-2">
                            {ORDER_STATUSES.filter(s => s !== order.status).map(s => (
                              <Button
                                key={s} size="sm" variant="outline"
                                className="justify-start text-xs"
                                disabled={updateStatus.isPending}
                                onClick={() => updateStatus.mutate({ id: order.id, newStatus: s })}
                              >
                                → {s}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
