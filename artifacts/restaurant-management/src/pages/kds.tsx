import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocationContext } from "@/context/location-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ChefHat, Clock, CheckCircle2, RefreshCw, Utensils,
  ArrowRight, Bell, Timer,
} from "lucide-react";
import { LOCATION_NAMES } from "@/context/location-context";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";

const BASE = "/api";
async function patchOrderStatus(orderId: string, status: string) {
  const res = await fetch(`${BASE}/orders/${encodeURIComponent(orderId)}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

type OrderStatus = "Preparing" | "Ready" | "Served";

interface OrderItem {
  name: string;
  quantity: number;
  unitPrice: number;
}

interface KDSOrder {
  id: string;
  orderNo?: string;
  table: string;
  tableNo?: string;
  amount: number;
  items: OrderItem[];
  status: OrderStatus;
  restaurant?: string;
  arrivedAt: number; // epoch ms when we first saw it
}

const STATUS_CONFIG: Record<OrderStatus, { label: string; color: string; bg: string; border: string; glow: string; nextStatus: OrderStatus | null; nextLabel: string }> = {
  Preparing: {
    label: "Preparing",
    color: "text-amber-400",
    bg: "bg-amber-500/10",
    border: "border-amber-500/30",
    glow: "shadow-amber-500/10",
    nextStatus: "Ready",
    nextLabel: "Mark Ready →",
  },
  Ready: {
    label: "Ready to Serve",
    color: "text-blue-400",
    bg: "bg-blue-500/10",
    border: "border-blue-500/30",
    glow: "shadow-blue-500/10",
    nextStatus: "Served",
    nextLabel: "Mark Served ✓",
  },
  Served: {
    label: "Served",
    color: "text-emerald-400",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/30",
    glow: "",
    nextStatus: null,
    nextLabel: "",
  },
};

function useElapsed(arrivedAt: number) {
  const [elapsed, setElapsed] = useState(Date.now() - arrivedAt);
  useEffect(() => {
    const id = setInterval(() => setElapsed(Date.now() - arrivedAt), 5_000);
    return () => clearInterval(id);
  }, [arrivedAt]);
  const mins = Math.floor(elapsed / 60_000);
  const secs = Math.floor((elapsed % 60_000) / 1000);
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

// urgency colouring for time elapsed
function urgencyClass(arrivedAt: number, status: OrderStatus) {
  const mins = (Date.now() - arrivedAt) / 60_000;
  if (status === "Served") return "border-emerald-500/30";
  if (mins > 20) return "border-red-500/50 animate-pulse";
  if (mins > 12) return "border-amber-500/50";
  return STATUS_CONFIG[status].border;
}

// per-order timer component so parent doesn't re-render every tick
function OrderTimer({ arrivedAt, status }: { arrivedAt: number; status: OrderStatus }) {
  const elapsed = useElapsed(arrivedAt);
  const mins = (Date.now() - arrivedAt) / 60_000;
  const urgency = status === "Served" ? "text-emerald-400" : mins > 20 ? "text-red-400" : mins > 12 ? "text-amber-400" : "text-muted-foreground";
  return (
    <span className={`flex items-center gap-1 tabular-nums ${urgency}`}>
      <Timer className="h-3 w-3" />
      {elapsed}
    </span>
  );
}

function OrderCard({ order, onAdvance, advancing }: {
  order: KDSOrder;
  onAdvance: (id: string, status: OrderStatus) => void;
  advancing: boolean;
}) {
  const cfg = STATUS_CONFIG[order.status];
  const nextStatus = cfg.nextStatus;
  const tableLabel = order.table ?? order.tableNo ?? "—";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.97 }}
      transition={{ duration: 0.2 }}
      className={`rounded-xl border bg-card shadow-sm ${urgencyClass(order.arrivedAt, order.status)} overflow-hidden`}
    >
      {/* Status stripe */}
      <div className={`h-1 w-full ${
        order.status === "Preparing" ? "bg-amber-500" :
        order.status === "Ready" ? "bg-blue-500" : "bg-emerald-500"
      }`} />

      <div className="p-3 space-y-2.5">
        {/* Top row: order ID + status badge */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-bold text-sm font-mono text-primary leading-tight">
              {order.id ?? order.orderNo}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Table {tableLabel}
            </div>
          </div>
          <Badge
            variant="outline"
            className={`text-[10px] px-1.5 border shrink-0 ${cfg.bg} ${cfg.color} ${cfg.border}`}
          >
            {cfg.label}
          </Badge>
        </div>

        {/* Food items list */}
        <div className="space-y-1">
          {order.items.length > 0 ? (
            order.items.map((item, i) => (
              <div key={i} className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`shrink-0 text-[10px] font-bold w-5 h-5 rounded flex items-center justify-center ${cfg.bg} ${cfg.color}`}>
                    {item.quantity}×
                  </span>
                  <span className="text-xs truncate">{item.name}</span>
                </div>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground/50 italic">No items recorded</p>
          )}
        </div>

        {/* Timer row */}
        <div className="flex items-center justify-between text-xs pt-0.5 border-t border-border/40">
          <span className="text-muted-foreground">{order.items.length} item{order.items.length !== 1 ? "s" : ""}</span>
          <OrderTimer arrivedAt={order.arrivedAt} status={order.status} />
        </div>

        {/* Advance button */}
        {nextStatus && (
          <Button
            size="sm"
            variant={order.status === "Ready" ? "default" : "outline"}
            className={`w-full h-7 text-[11px] gap-1 ${
              order.status === "Ready"
                ? "bg-emerald-600 hover:bg-emerald-700 text-white border-0"
                : "border-amber-500/40 text-amber-400 hover:bg-amber-500/10"
            }`}
            disabled={advancing}
            onClick={() => onAdvance(order.id, nextStatus)}
          >
            {advancing ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : order.status === "Ready" ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : (
              <ArrowRight className="h-3 w-3" />
            )}
            {cfg.nextLabel}
          </Button>
        )}
      </div>
    </motion.div>
  );
}

// Module-level cache: remember arrivedAt timestamps so they don't reset on refetch
const arrivedAtCache: Record<string, number> = {};

export default function KDS() {
  const { toast } = useToast();
  const { selectedLocation } = useLocationContext();
  const [filterLoc, setFilterLoc] = useState<string>(
    selectedLocation === "all" ? LOCATION_NAMES[0] : selectedLocation
  );
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());
  const qc = useQueryClient();

  const { data: rawOrders = [], isFetching, refetch } = useQuery<any[]>({
    queryKey: ["kds-orders", filterLoc],
    queryFn: () => api.orders.list(filterLoc),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  // Keep arrivedAt stable across refetches
  const orders: KDSOrder[] = rawOrders.map((o) => {
    const id = o.id ?? o.orderNo ?? String(Math.random());
    if (!arrivedAtCache[id]) arrivedAtCache[id] = Date.now();
    return {
      id,
      table: o.table ?? o.table_no ?? o.tableNo ?? "—",
      amount: Number(o.amount ?? 0),
      items: Array.isArray(o.items) ? o.items : [],
      status: (o.status as OrderStatus) ?? "Preparing",
      arrivedAt: arrivedAtCache[id],
    };
  });

  const advanceMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OrderStatus }) =>
      patchOrderStatus(id, status),
    onMutate: ({ id }) => setAdvancingId(id),
    onSuccess: (data, variables) => {
      if (variables.status === "Served") {
        void qc.invalidateQueries();
        if (data.financePosting?.status === "NeedsReview" || data.costPosting?.status === "NeedsReview") {
          toast({ title: "Order served — accounting review required",
            description: data.financePosting?.reason ?? data.costPosting?.reason });
        }
      }
    },
    onSettled: () => {
      setAdvancingId(null);
      qc.invalidateQueries({ queryKey: ["kds-orders"] });
    },
  });

  const handleAdvance = (id: string, status: OrderStatus) => {
    advanceMutation.mutate({ id, status });
  };

  // auto-refresh timestamp display
  useEffect(() => {
    const id = setInterval(() => setLastRefreshed(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  const preparing = orders.filter((o) => o.status === "Preparing");
  const ready     = orders.filter((o) => o.status === "Ready");
  const served    = orders.filter((o) => o.status === "Served");

  const COLUMNS: { key: OrderStatus; orders: KDSOrder[]; icon: any; headerBg: string }[] = [
    { key: "Preparing", orders: preparing, icon: ChefHat,      headerBg: "bg-amber-500/10 border-amber-500/30" },
    { key: "Ready",     orders: ready,     icon: Bell,         headerBg: "bg-blue-500/10 border-blue-500/30" },
    { key: "Served",    orders: served,    icon: CheckCircle2, headerBg: "bg-emerald-500/10 border-emerald-500/30" },
  ];

  return (
    <div className="p-4 sm:p-6 min-h-screen bg-background space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ChefHat className="h-6 w-6 text-primary" />
            Kitchen Display System
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
            <Clock className="h-3 w-3" />
            Last refreshed: {lastRefreshed.toLocaleTimeString()} · auto-refresh every 15s
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Live indicator */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
            <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs text-emerald-400 font-medium">Live</span>
          </div>

          <Select value={filterLoc} onValueChange={setFilterLoc}>
            <SelectTrigger className="w-44 h-9 text-xs">
              <SelectValue placeholder="Location" />
            </SelectTrigger>
            <SelectContent>
              {LOCATION_NAMES.map((l) => (
                <SelectItem key={l} value={l} className="text-xs">{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            size="sm"
            variant="outline"
            onClick={() => { refetch(); setLastRefreshed(new Date()); }}
            className="h-9 gap-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Summary counts */}
      <div className="grid grid-cols-3 gap-3">
        {COLUMNS.map(({ key, orders: col, icon: Icon, headerBg }) => {
          const cfg = STATUS_CONFIG[key];
          return (
            <div key={key} className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${headerBg}`}>
              <Icon className={`h-5 w-5 shrink-0 ${cfg.color}`} />
              <div>
                <div className={`text-xl font-bold ${cfg.color}`}>{col.length}</div>
                <div className="text-[11px] text-muted-foreground">{cfg.label}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Kanban columns */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {COLUMNS.map(({ key, orders: col, icon: Icon, headerBg }) => {
          const cfg = STATUS_CONFIG[key];
          return (
            <div key={key} className="flex flex-col gap-3">
              {/* Column header */}
              <div className={`flex items-center justify-between px-3 py-2 rounded-xl border ${headerBg}`}>
                <div className="flex items-center gap-2">
                  <Icon className={`h-4 w-4 ${cfg.color}`} />
                  <span className={`text-sm font-semibold ${cfg.color}`}>{cfg.label}</span>
                </div>
                <span className={`text-xs font-bold ${cfg.color} bg-white/10 px-2 py-0.5 rounded-full`}>
                  {col.length}
                </span>
              </div>

              {/* Order cards */}
              <div className="space-y-2.5 min-h-[120px]">
                <AnimatePresence mode="popLayout">
                  {col.length === 0 ? (
                    <motion.div
                      key="empty"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="flex flex-col items-center justify-center gap-2 py-10 text-center"
                    >
                      <Utensils className="h-8 w-8 text-muted-foreground/30" />
                      <p className="text-xs text-muted-foreground/50">No orders</p>
                    </motion.div>
                  ) : (
                    col.map((order) => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        onAdvance={handleAdvance}
                        advancing={advancingId === order.id}
                      />
                    ))
                  )}
                </AnimatePresence>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
