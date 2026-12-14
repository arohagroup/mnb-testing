import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { useToast } from "@/hooks/use-toast";
import { RefreshCw, CheckCircle2, XCircle, Clock, AlertTriangle, MinusCircle } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchMenuSync = () => fetch(`${BASE}/api/delivery/menu-sync`).then(r => r.json());

const SYNC_ICON: Record<string, React.ReactNode> = {
  Synced:      <CheckCircle2 className="h-4 w-4 text-green-500" />,
  Pending:     <Clock className="h-4 w-4 text-yellow-500" />,
  Failed:      <XCircle className="h-4 w-4 text-red-500" />,
  "Not Listed":<MinusCircle className="h-4 w-4 text-gray-400" />,
};
const SYNC_TEXT: Record<string, string> = {
  Synced: "text-green-700 bg-green-50", Pending: "text-yellow-700 bg-yellow-50",
  Failed: "text-red-700 bg-red-50", "Not Listed": "text-gray-500 bg-gray-50",
};

export default function MenuSynchronization() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState("all");

  const { data, isLoading } = useQuery({ queryKey: ["menu-sync"], queryFn: fetchMenuSync });

  const syncItem = useMutation({
    mutationFn: ({ itemId, platform }: { itemId: string; platform: string }) =>
      fetch(`${BASE}/api/delivery/menu-sync/${itemId}/${platform}`, { method: "POST" }).then(r => r.json()),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["menu-sync"] });
      toast({ title: "Synced", description: `Item synced to ${vars.platform}.` });
    },
  });

  const syncAll = useMutation({
    mutationFn: (platform: string) =>
      fetch(`${BASE}/api/delivery/menu-sync/all/${platform}`, { method: "POST" }).then(r => r.json()),
    onSuccess: (_, platform) => {
      qc.invalidateQueries({ queryKey: ["menu-sync"] });
      toast({ title: "Sync Complete", description: `All items synced to ${platform}.` });
    },
  });

  const items = data?.items ?? [];
  const summary = data?.summary;

  const filtered = items.filter((item: any) => {
    if (filter === "all") return true;
    if (filter === "issues") return item.syncTalabat !== "Synced" || item.syncJahez !== "Synced";
    if (filter === "failed") return item.syncTalabat === "Failed" || item.syncJahez === "Failed";
    if (filter === "pending") return item.syncTalabat === "Pending" || item.syncJahez === "Pending";
    return true;
  });

  const syncColumns = useMemo<DataTableColumn<any>[]>(() => [
    { field: "name", headerName: "Item", filterable: true, minWidth: 165, flex: 1.5, cellClass: "font-medium text-gray-800" },
    { field: "price", headerName: "Price", dataType: "currency", filterable: true, minWidth: 110 },
    {
      field: "syncTalabat",
      headerName: "Talabat",
      filterable: true,
      minWidth: 145,
      cellRenderer: ({ data: item }: { data?: any }) =>
        item ? (
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${SYNC_TEXT[item.syncTalabat] ?? "text-gray-500 bg-gray-50"}`}>
            {SYNC_ICON[item.syncTalabat]}{item.syncTalabat}
          </span>
        ) : null,
    },
    {
      field: "syncJahez",
      headerName: "Jahez",
      filterable: true,
      minWidth: 145,
      cellRenderer: ({ data: item }: { data?: any }) =>
        item ? (
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${SYNC_TEXT[item.syncJahez] ?? "text-gray-500 bg-gray-50"}`}>
            {SYNC_ICON[item.syncJahez]}{item.syncJahez}
          </span>
        ) : null,
    },
    {
      colId: "actions",
      headerName: "Actions",
      sortable: false,
      excludeFromExport: true,
      minWidth: 155,
      headerClass: "ag-right-aligned-header",
      cellRenderer: ({ data: item }: { data?: any }) =>
        item ? (
          <div className="flex justify-end items-center gap-1.5 h-full">
            {item.syncTalabat !== "Synced" && item.syncTalabat !== "Not Listed" && (
              <Button size="sm" variant="outline" className="h-6 text-xs border-orange-300 text-orange-700 hover:bg-orange-50 px-2"
                disabled={syncItem.isPending} onClick={() => syncItem.mutate({ itemId: item.id, platform: "talabat" })}>
                Sync T
              </Button>
            )}
            {item.syncJahez !== "Synced" && item.syncJahez !== "Not Listed" && (
              <Button size="sm" variant="outline" className="h-6 text-xs border-red-300 text-red-700 hover:bg-red-50 px-2"
                disabled={syncItem.isPending} onClick={() => syncItem.mutate({ itemId: item.id, platform: "jahez" })}>
                Sync J
              </Button>
            )}
            {item.syncTalabat === "Synced" && item.syncJahez === "Synced" && (
              <CheckCircle2 className="h-4 w-4 text-green-500 mr-1" />
            )}
          </div>
        ) : null,
    },
  ], [syncItem.isPending]);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Menu Synchronization</h1>
          <p className="text-sm text-gray-500">Keep your menu up to date across all delivery platforms</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => syncAll.mutate("talabat")} disabled={syncAll.isPending} variant="outline" className="border-orange-300 text-orange-700 hover:bg-orange-50">
            <RefreshCw className={`h-4 w-4 mr-2 ${syncAll.isPending ? "animate-spin" : ""}`} /> Sync All → Talabat
          </Button>
          <Button onClick={() => syncAll.mutate("jahez")} disabled={syncAll.isPending} variant="outline" className="border-red-300 text-red-700 hover:bg-red-50">
            <RefreshCw className={`h-4 w-4 mr-2 ${syncAll.isPending ? "animate-spin" : ""}`} /> Sync All → Jahez
          </Button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: "Total Items", value: Number(summary?.total ?? 0), color: "text-gray-700", bg: "bg-gray-50" },
          { label: "Fully Synced", value: Number(summary?.fully_synced ?? 0), color: "text-green-700", bg: "bg-green-50" },
          { label: "Pending", value: Number(summary?.pending ?? 0), color: "text-yellow-700", bg: "bg-yellow-50" },
          { label: "Failed", value: Number(summary?.failed ?? 0), color: "text-red-700", bg: "bg-red-50" },
          { label: "Not Listed", value: Number(summary?.not_listed ?? 0), color: "text-gray-500", bg: "bg-gray-50" },
        ].map(s => (
          <Card key={s.label} className="border-0 shadow-sm">
            <CardContent className={`p-3 text-center ${s.bg} rounded-lg`}>
              <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
              <p className="text-xs text-gray-500 mt-0.5">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 flex-wrap">
        {[
          { key: "all", label: "All Items" },
          { key: "issues", label: "⚠ Has Issues" },
          { key: "failed", label: "✗ Failed" },
          { key: "pending", label: "○ Pending" },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setFilter(tab.key)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              filter === tab.key ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Items by Category */}
      <Card className="border-0 shadow-sm">
        <CardContent className="p-4">
          <DataTable
            data={filtered}
            columns={syncColumns}
            loading={isLoading}
            groupBy="category"
            groupByLabel="Category"
            groupAggregations={{ price: "avg" }}
            exportFilename="delivery_menu_sync"
            ariaLabel="Menu synchronization items"
            getRowId={(row) => String(row.id)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
