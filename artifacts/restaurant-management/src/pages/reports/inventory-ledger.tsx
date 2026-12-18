import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocationContext } from "@/context/location-context";
import { Search, Package, AlertTriangle, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const STATUS_COLORS: Record<string, string> = {
  Critical: "bg-red-100 text-red-700 border-red-200",
  Low:      "bg-amber-100 text-amber-700 border-amber-200",
  OK:       "bg-emerald-100 text-emerald-700 border-emerald-200",
};

const CATEGORY_COLORS: Record<string, string> = {
  Meat:       "bg-red-50 text-red-700 border-red-200",
  Produce:    "bg-lime-50 text-lime-700 border-lime-200",
  "Dry Goods":"bg-amber-50 text-amber-700 border-amber-200",
  Beverages:  "bg-blue-50 text-blue-700 border-blue-200",
  Condiments: "bg-purple-50 text-purple-700 border-purple-200",
};

export default function InventoryLedger() {
  const { selectedLocation } = useLocationContext();
  const [search, setSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState<any | null>(null);
  const detailPanelRef = useRef<HTMLDivElement>(null);
  const selectedItemKey = selectedItem ? `${selectedItem.item}::${selectedItem.location}` : null;
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

  useEffect(() => {
    setSelectedItem(null);
  }, [selectedLocation]);

  useEffect(() => {
    if (!selectedItemKey) return;
    detailPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedItemKey]);

  const { data: items = [], isLoading, isError } = useQuery({
    queryKey: ["inventory-ledger", selectedLocation],
    queryFn: () => api.operations.inventoryAll(selectedLocation),
  });

  if (isError) return <div role="alert" className="p-8 text-destructive">Inventory Ledger could not be loaded. No stock totals are available. Please reload.</div>;

  const categories = [...new Set(items.map((i: any) => i.category).filter(Boolean))];

  const filtered = items.filter((i: any) => {
    const q = search.toLowerCase();
    const matchSearch = i.item?.toLowerCase().includes(q) || i.category?.toLowerCase().includes(q) || i.location?.toLowerCase().includes(q);
    const matchCat = !categoryFilter || i.category === categoryFilter;
    return matchSearch && matchCat;
  });

  const totalValue = items.reduce((s: number, i: any) => s + Number(i.currentStock) * Number(i.unitCost || 0), 0);
  const critCount = items.filter((i: any) => i.status === "Critical").length;
  const lowCount  = items.filter((i: any) => i.status === "Low").length;
  const okCount   = items.filter((i: any) => i.status === "OK").length;

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Inventory Ledger</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          {selectedLocation === "all"
            ? "Complete stock register — all items, all locations, live from database"
            : `Stock register for ${selectedLocation} — live from database`}
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-primary/5 border-primary/20">
          <p className="text-sm text-muted-foreground">Total Items</p>
          <p className="text-2xl font-bold mt-1 text-primary">{items.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20 border-red-200/60">
          <p className="text-sm text-muted-foreground">Critical</p>
          <p className="text-2xl font-bold mt-1 text-red-600">{critCount}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20 border-amber-200/60">
          <p className="text-sm text-muted-foreground">Low Stock</p>
          <p className="text-2xl font-bold mt-1 text-amber-600">{lowCount}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60">
          <p className="text-sm text-muted-foreground">OK</p>
          <p className="text-2xl font-bold mt-1 text-emerald-600">{okCount}</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Item list */}
        <div className="lg:col-span-1 space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search items…" className="pl-9 rounded-xl" />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => setCategoryFilter(null)} className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${!categoryFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All</button>
            {categories.map((c: string) => (
              <button key={c} onClick={() => setCategoryFilter(c)} className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${categoryFilter === c ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>{c}</button>
            ))}
          </div>
          <Card className="rounded-2xl border-border/50 overflow-hidden">
            {isLoading ? (
              <div className="p-8 text-center text-muted-foreground text-sm">Loading inventory…</div>
            ) : filtered.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm"><Package className="w-8 h-8 mx-auto mb-2 opacity-20" />No items found.</div>
            ) : (
              <div className="divide-y divide-border/50 max-h-[520px] overflow-y-auto">
                {filtered.map((item: any) => (
                  <div key={`${item.item}::${item.location}`} onClick={() => setSelectedItem(item)}
                    className={`px-4 py-3 cursor-pointer hover:bg-muted/20 transition-colors ${selectedItem?.item === item.item && selectedItem?.location === item.location ? "bg-primary/5 border-l-2 border-primary" : ""}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium truncate pr-2">{item.item}</span>
                      <Badge variant="outline" className={`text-[10px] border shrink-0 ${STATUS_COLORS[item.status] ?? ""}`}>{item.status}</Badge>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-muted-foreground">{item.location?.replace(" Branch","")}</span>
                      <span className="text-xs text-muted-foreground">·</span>
                      <span className="text-xs text-muted-foreground">{item.currentStock} {item.unit}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Right: Item detail */}
        <div ref={detailPanelRef} className="lg:col-span-2 min-w-0 scroll-mt-4">
          {selectedItem ? (
            <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              <div className="p-6 border-b border-border/50 bg-muted/20">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-xl font-bold">{selectedItem.item}</h2>
                    <p className="text-sm text-muted-foreground mt-0.5">{selectedItem.location} · {selectedItem.category}</p>
                  </div>
                  <Badge variant="outline" className={`border text-sm px-3 py-1 ${STATUS_COLORS[selectedItem.status] ?? ""}`}>{selectedItem.status}</Badge>
                </div>
              </div>
              <div className="p-6 space-y-6">
                {/* Stock summary */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="bg-muted/30 rounded-xl p-4 border border-border/50">
                    <p className="text-xs text-muted-foreground mb-1">Current Stock</p>
                    <p className="text-xl font-bold">{selectedItem.currentStock} <span className="text-sm text-muted-foreground font-normal">{selectedItem.unit}</span></p>
                  </div>
                  <div className="bg-muted/30 rounded-xl p-4 border border-border/50">
                    <p className="text-xs text-muted-foreground mb-1">Min Stock Level</p>
                    <p className="text-xl font-bold">{selectedItem.minStock} <span className="text-sm text-muted-foreground font-normal">{selectedItem.unit}</span></p>
                  </div>
                  <div className={`rounded-xl p-4 border ${selectedItem.status === "Critical" ? "bg-red-50 border-red-200" : selectedItem.status === "Low" ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200"}`}>
                    <p className="text-xs text-muted-foreground mb-1">Coverage</p>
                    <p className="text-xl font-bold">
                      {selectedItem.minStock > 0 ? `${Math.round((Number(selectedItem.currentStock) / Number(selectedItem.minStock)) * 100)}%` : "—"}
                    </p>
                  </div>
                </div>

                {/* Stock level bar */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium">Stock vs Minimum Threshold</span>
                    <span className="text-xs text-muted-foreground">{selectedItem.currentStock} / {selectedItem.minStock} {selectedItem.unit}</span>
                  </div>
                  <div className="h-4 w-full bg-muted rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${Math.min(100, selectedItem.minStock > 0 ? (Number(selectedItem.currentStock) / Number(selectedItem.minStock)) * 100 : 0)}%`,
                        backgroundColor: selectedItem.status === "Critical" ? "#ef4444" : selectedItem.status === "Low" ? "#f59e0b" : "#10b981",
                      }}
                    />
                  </div>
                </div>

                {/* Status indicator */}
                <div className={`rounded-xl p-4 flex items-center gap-3 ${selectedItem.status === "Critical" ? "bg-red-50 border border-red-200" : selectedItem.status === "Low" ? "bg-amber-50 border border-amber-200" : "bg-emerald-50 border border-emerald-200"}`}>
                  {selectedItem.status === "Critical"
                    ? <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
                    : selectedItem.status === "Low"
                    ? <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                    : <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />}
                  <div>
                    <p className="font-semibold text-sm">
                      {selectedItem.status === "Critical" ? "Immediate restock required" : selectedItem.status === "Low" ? "Order soon to avoid stockout" : "Stock level is healthy"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {selectedItem.status !== "OK"
                        ? `Current stock (${selectedItem.currentStock} ${selectedItem.unit}) is ${selectedItem.status === "Critical" ? "critically below" : "below"} minimum threshold (${selectedItem.minStock} ${selectedItem.unit})`
                        : `Current stock (${selectedItem.currentStock} ${selectedItem.unit}) meets or exceeds minimum threshold (${selectedItem.minStock} ${selectedItem.unit})`}
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          ) : (
            <div className="min-h-[300px] flex flex-col items-center justify-center border-2 border-dashed border-border/50 rounded-2xl bg-muted/10 text-muted-foreground p-8 lg:sticky lg:top-6 lg:self-start">
              <Package className="w-16 h-16 opacity-20 mb-4" />
              <p className="font-medium text-lg text-foreground mb-1">Select an item</p>
              <p className="text-sm text-center max-w-sm">Click on any inventory item in the list to view its stock details.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
