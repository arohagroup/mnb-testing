import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import QrRequestQueue from "@/components/qr-request-queue";
import { useLocationContext } from "@/context/location-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  QrCode, Download, Printer, RefreshCw, TableProperties,
  CheckCircle2, Clock, Users, TrendingUp,
} from "lucide-react";
import { LOCATION_NAMES } from "@/context/location-context";
import { motion } from "framer-motion";

// Build a QR code image URL (no extra dependency required)
function qrUrl(value: string, size = 160) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(value)}&bgcolor=ffffff&color=111827&margin=8`;
}

// The URL a customer scans — points to the order landing page for this table
function tableOrderUrl(tableId: string, tableNumber: string, location: string) {
  const base = window.location.origin + (import.meta.env.BASE_URL ?? "/");
  return `${base}customer-order?table=${encodeURIComponent(tableId)}&no=${encodeURIComponent(tableNumber)}&loc=${encodeURIComponent(location)}`;
}

const STATUS_COLOR: Record<string, string> = {
  Available: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  Occupied:  "bg-red-500/15 text-red-400 border-red-500/30",
  Reserved:  "bg-amber-500/15 text-amber-400 border-amber-500/30",
};

function downloadQR(src: string, label: string) {
  const a = document.createElement("a");
  a.href = src;
  a.download = `QR-${label}.png`;
  a.click();
}

interface TableEntry {
  id: string; number: string; zone: string; capacity: number;
  status: string; location: string; bill?: number;
}

export default function QROrdering() {
  const { selectedLocation } = useLocationContext();
  const [filterLoc, setFilterLoc] = useState<string>(
    selectedLocation === "all" ? LOCATION_NAMES[0] : selectedLocation
  );
  const [filterZone, setFilterZone] = useState("all");

  const { data: tables = [], isFetching, refetch } = useQuery<TableEntry[]>({
    queryKey: ["qr-tables", filterLoc],
    queryFn: () => api.tables.list(filterLoc),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const { data: orders = [] } = useQuery<any[]>({
    queryKey: ["qr-orders", filterLoc],
    queryFn: () => api.orders.list(filterLoc),
    staleTime: 15_000,
    refetchInterval: 15_000,
  });

  const zones = ["all", ...Array.from(new Set(tables.map((t) => t.zone))).sort()];
  const filtered = filterZone === "all" ? tables : tables.filter((t) => t.zone === filterZone);

  const stats = {
    total: tables.length,
    occupied: tables.filter((t) => t.status === "Occupied").length,
    available: tables.filter((t) => t.status === "Available").length,
    reserved: tables.filter((t) => t.status === "Reserved").length,
    todayOrders: orders.length,
  };

  return (
    <div className="p-6 space-y-6 min-h-screen bg-background">
      <QrRequestQueue />
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <QrCode className="h-6 w-6 text-primary" />
            QR Ordering
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Generate &amp; manage QR codes for contactless table ordering
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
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
          <Select value={filterZone} onValueChange={setFilterZone}>
            <SelectTrigger className="w-36 h-9 text-xs">
              <SelectValue placeholder="All Zones" />
            </SelectTrigger>
            <SelectContent>
              {zones.map((z) => (
                <SelectItem key={z} value={z} className="text-xs capitalize">
                  {z === "all" ? "All Zones" : z}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={() => refetch()} className="h-9 gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total Tables", value: stats.total, icon: TableProperties, color: "text-indigo-400", bg: "bg-indigo-500/10" },
          { label: "Occupied", value: stats.occupied, icon: Users, color: "text-red-400", bg: "bg-red-500/10" },
          { label: "Available", value: stats.available, icon: CheckCircle2, color: "text-emerald-400", bg: "bg-emerald-500/10" },
          { label: "Today's Orders", value: stats.todayOrders, icon: TrendingUp, color: "text-amber-400", bg: "bg-amber-500/10" },
        ].map((s) => (
          <Card key={s.label} className="border-border/60">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${s.bg}`}>
                <s.icon className={`h-5 w-5 ${s.color}`} />
              </div>
              <div>
                <div className="text-xl font-bold">{s.value}</div>
                <div className="text-xs text-muted-foreground">{s.label}</div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Zone tabs */}
      {zones.length > 2 && (
        <div className="flex gap-2 flex-wrap">
          {zones.map((z) => (
            <button
              key={z}
              onClick={() => setFilterZone(z)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                filterZone === z
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-primary/50"
              }`}
            >
              {z === "all" ? "All Zones" : z}
            </button>
          ))}
        </div>
      )}

      {/* QR Grid */}
      {filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-12 flex flex-col items-center gap-3 text-center">
            <QrCode className="h-10 w-10 text-muted-foreground/40" />
            <p className="text-muted-foreground text-sm">No tables found for this location/zone.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {filtered.map((table, i) => {
            const orderUrl = tableOrderUrl(table.id, table.number, filterLoc);
            const qr = qrUrl(orderUrl, 200);
            const statusCls = STATUS_COLOR[table.status] ?? "bg-gray-500/15 text-gray-400 border-gray-500/30";
            return (
              <motion.div
                key={table.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
              >
                <Card className="border-border/60 hover:border-primary/40 transition-colors overflow-hidden">
                  <CardContent className="p-0">
                    {/* Status stripe */}
                    <div className={`h-1 w-full ${
                      table.status === "Occupied" ? "bg-red-500" :
                      table.status === "Reserved" ? "bg-amber-500" : "bg-emerald-500"
                    }`} />

                    <div className="p-3 space-y-2.5">
                      {/* Header */}
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">T-{table.number}</span>
                        <Badge variant="outline" className={`text-[10px] px-1.5 py-0.5 border ${statusCls}`}>
                          {table.status}
                        </Badge>
                      </div>

                      <div className="text-[10px] text-muted-foreground">
                        {table.zone} · {table.capacity} seats
                      </div>

                      {/* QR Code */}
                      <div className="flex justify-center">
                        <div className="p-2 bg-white rounded-xl border border-gray-100 shadow-sm">
                          <img
                            src={qr}
                            alt={`QR Table ${table.number}`}
                            className="w-28 h-28 object-contain"
                            loading="lazy"
                          />
                        </div>
                      </div>

                      {/* URL preview */}
                      <div className="bg-muted/40 rounded-lg px-2 py-1.5">
                        <p className="text-[9px] text-muted-foreground font-mono break-all leading-relaxed line-clamp-2">
                          Table {table.number} · {filterLoc}
                        </p>
                      </div>

                      {/* Actions */}
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 h-7 text-[10px] gap-1"
                          onClick={() => downloadQR(qr, `T${table.number}-${filterLoc}`)}
                        >
                          <Download className="h-3 w-3" />
                          Save
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 h-7 text-[10px] gap-1"
                          onClick={() => {
                            const win = window.open("", "_blank");
                            if (!win) return;
                            win.document.write(`
                              <html><head><title>QR - Table ${table.number}</title></head>
                              <body style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;gap:12px;">
                                <h2 style="margin:0;font-size:18px;">Table ${table.number}</h2>
                                <p style="margin:0;color:#666;font-size:13px;">${filterLoc}</p>
                                <img src="${qr.replace("160x160","300x300")}" style="width:260px;height:260px;" />
                                <p style="margin:0;font-size:12px;color:#888;">Scan to order</p>
                                <script>window.onload=()=>window.print();</script>
                              </body></html>
                            `);
                            win.document.close();
                          }}
                        >
                          <Printer className="h-3 w-3" />
                          Print
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Recent Orders via QR */}
      {orders.length > 0 && (
        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" />
              Today's Orders — {filterLoc}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/50">
                    {["Order ID", "Table", "Amount", "Status"].map((h) => (
                      <th key={h} className="text-left py-2 px-3 text-muted-foreground font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 15).map((o: any) => (
                    <tr key={o.id ?? o.orderNo} className="border-b border-border/30 hover:bg-muted/30 transition-colors">
                      <td className="py-2 px-3 font-mono font-medium text-primary">{o.id ?? o.orderNo}</td>
                      <td className="py-2 px-3 text-muted-foreground">{o.table ?? o.tableNo}</td>
                      <td className="py-2 px-3 font-semibold">BHD {Number(o.amount ?? 0).toFixed(3)}</td>
                      <td className="py-2 px-3">
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-1.5 border ${
                            o.status === "Served" ? "text-emerald-500 border-emerald-500/30 bg-emerald-500/10" :
                            o.status === "Ready"  ? "text-blue-500 border-blue-500/30 bg-blue-500/10" :
                            "text-amber-500 border-amber-500/30 bg-amber-500/10"
                          }`}
                        >
                          {o.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
