import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Search, Package, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const fmtBHD = (v: number) => `BHD ${v.toFixed(3)}`;

const STATUS_COLORS: Record<string, string> = {
  OK:       "bg-emerald-100 text-emerald-700 border-emerald-200",
  Low:      "bg-amber-100 text-amber-700 border-amber-200",
  Critical: "bg-red-100 text-red-700 border-red-200",
};

const METHODS = ["FIFO", "Weighted Avg", "Standard Cost"] as const;
type ValuationMethod = typeof METHODS[number];

export default function StockValuation() {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [locationFilter, setLocationFilter] = useState("All Locations");
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [method, setMethod] = useState<ValuationMethod>("Weighted Avg");

  const { data: rawItems = [], isLoading } = useQuery({
    queryKey: ["stock-valuation"],
    queryFn: async () => {
      const locs = ["Manama Branch","Seef Branch","Riffa Branch","Muharraq Branch","Hoora Branch","Zallaq Branch","Isa Town Branch","Central Kitchen"];
      const results = await Promise.all(locs.map(l => api.operations.inventory(l)));
      const seen = new Set<string>();
      const all: any[] = [];
      for (const arr of results) {
        for (const row of arr) {
          const key = `${row.item}::${row.location}`;
          if (!seen.has(key)) { seen.add(key); all.push(row); }
        }
      }
      return all;
    },
  });

  const categories = [...new Set(rawItems.map((i: any) => i.category).filter(Boolean))];
  const locations  = ["All Locations", ...new Set(rawItems.map((i: any) => i.location).filter(Boolean))];

  const filtered = rawItems.filter((i: any) => {
    const q = search.toLowerCase();
    const matchSearch = i.item?.toLowerCase().includes(q) || i.category?.toLowerCase().includes(q);
    const matchCat    = !categoryFilter || i.category === categoryFilter;
    const matchLoc    = locationFilter === "All Locations" || i.location === locationFilter;
    const matchStatus = !statusFilter || i.status === statusFilter;
    return matchSearch && matchCat && matchLoc && matchStatus;
  });

  const totalValue   = filtered.reduce((s: number, i: any) => s + Number(i.currentStock) * Number(i.unitCost || 0), 0);
  const criticalValue = filtered.filter((i: any) => i.status === "Critical").reduce((s: number, i: any) => s + Number(i.currentStock) * Number(i.unitCost || 0), 0);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Stock Valuation</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Inventory value by location, category, and status — live from database</p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-primary/5 border-primary/20 col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Total Stock Value</p>
              <p className="text-3xl font-bold mt-1 text-primary">{fmtBHD(totalValue)}</p>
              <p className="text-xs text-muted-foreground mt-1">{filtered.length} items · {method}</p>
            </div>
            <BarChart3 className="w-10 h-10 text-primary/30" />
          </div>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 border-red-200/60">
          <p className="text-sm text-muted-foreground">At-Risk Value</p>
          <p className="text-2xl font-bold mt-1 text-red-600">{fmtBHD(criticalValue)}</p>
          <p className="text-xs text-muted-foreground mt-1">Critical items</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30 border-border/60">
          <p className="text-sm text-muted-foreground">Items Tracked</p>
          <p className="text-2xl font-bold mt-1">{rawItems.length}</p>
          <p className="text-xs text-muted-foreground mt-1">All locations</p>
        </Card>
      </div>

      {/* Valuation method */}
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium text-muted-foreground">Valuation Method:</span>
        <div className="flex gap-2">
          {METHODS.map(m => (
            <button key={m} onClick={() => setMethod(m)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${method === m ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>{m}</button>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative w-56">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search items…" className="pl-9 rounded-xl" />
        </div>
        <select value={categoryFilter ?? ""} onChange={e => setCategoryFilter(e.target.value || null)} className="rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
          <option value="">All Categories</option>
          {categories.map((c: string) => <option key={c}>{c}</option>)}
        </select>
        <select value={locationFilter} onChange={e => setLocationFilter(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
          {locations.map((l: string) => <option key={l}>{l}</option>)}
        </select>
        <div className="flex gap-1.5">
          {[null, "OK", "Low", "Critical"].map(s => (
            <button key={s ?? "all"} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
              {s ?? "All"}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[auto_2fr_1fr_1.5fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>#</span><span>Item</span><span>Category</span><span>Location</span><span>Qty</span><span>Unit Cost</span><span>Total Value</span><span>Status</span>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading stock valuation…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <Package className="w-12 h-12 opacity-20" /><p className="text-sm">No items match your filters.</p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-border/50 max-h-[520px] overflow-y-auto">
              {filtered.map((item: any, i: number) => {
                const unitCost  = Number(item.unitCost || 0);
                const qty       = Number(item.currentStock);
                const lineValue = qty * unitCost;
                return (
                  <div key={`${item.item}::${item.location}`} className="grid md:grid-cols-[auto_2fr_1fr_1.5fr_1fr_1fr_1fr_auto] gap-4 px-4 md:px-6 py-3.5 items-center hover:bg-muted/20 transition-colors">
                    <span className="text-xs text-muted-foreground font-mono w-6">{i + 1}</span>
                    <span className="text-sm font-medium">{item.item}</span>
                    <span className="text-xs text-muted-foreground hidden md:block">{item.category}</span>
                    <span className="text-xs text-muted-foreground hidden md:block">{item.location?.replace(" Branch","")}</span>
                    <span className="text-sm tabular-nums hidden md:block">{qty} {item.unit}</span>
                    <span className="text-sm tabular-nums hidden md:block">{unitCost > 0 ? fmtBHD(unitCost) : "—"}</span>
                    <span className="text-sm font-bold tabular-nums hidden md:block">{unitCost > 0 ? fmtBHD(lineValue) : "—"}</span>
                    <Badge variant="outline" className={`text-xs border ${STATUS_COLORS[item.status] ?? ""}`}>{item.status}</Badge>
                  </div>
                );
              })}
            </div>
            <div className="grid md:grid-cols-[auto_2fr_1fr_1.5fr_1fr_1fr_1fr_auto] gap-4 px-6 py-4 bg-muted/30 border-t-2 border-border font-bold text-sm">
              <span className="col-span-6 text-right text-muted-foreground">Total Stock Value ({filtered.length} items):</span>
              <span className="text-primary tabular-nums">{fmtBHD(totalValue)}</span>
              <span></span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
