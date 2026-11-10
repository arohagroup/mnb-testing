import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, ChefHat, Trash2, Factory, CheckCircle2, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

type ProdStatus = "Draft" | "In Progress" | "Completed" | "Cancelled";

interface BOMLine { rawMaterial: string; qty: number; unit: string; unitCost: number; }
interface ProductionEntry {
  id: string; no: string; date: string; branch: string;
  finishedProduct: string; outputQty: number; outputUnit: string;
  status: ProdStatus; bom: BOMLine[]; notes: string;
}

const STATUS_COLORS: Record<ProdStatus, string> = {
  Draft:         "bg-slate-100 text-slate-600 border-slate-200",
  "In Progress": "bg-amber-100 text-amber-700 border-amber-200",
  Completed:     "bg-emerald-100 text-emerald-700 border-emerald-200",
  Cancelled:     "bg-red-100 text-red-700 border-red-200",
};

const emptyBOM = (unit = "kg"): BOMLine => ({ rawMaterial: "", qty: 1, unit, unitCost: 0 });
const emptyForm = () => ({ branch: "", finishedProduct: "", customProduct: "", outputQty: "", outputUnit: "", date: "", notes: "", bom: [emptyBOM()] });

export default function ProductionEntries() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProdStatus | null>(null);
  const [viewEntry, setViewEntry] = useState<ProductionEntry | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm());

  // ── Live DB lookups ──────────────────────────────────────────────────────────
  const { data: entries = [], isLoading } = useQuery<ProductionEntry[]>({
    queryKey: ["productionEntries"],
    queryFn: () => api.production.list(),
  });
  const { data: branches = [] } = useQuery<string[]>({
    queryKey: ["branches"],
    queryFn: () => api.config.branches(),
  });
  const { data: units = [] } = useQuery<string[]>({
    queryKey: ["units"],
    queryFn: () => api.config.units(),
  });
  const { data: menuItems = [] } = useQuery<any[]>({
    queryKey: ["menu-items"],
    queryFn: () => api.menu.items(),
  });
  const { data: inventoryItems = [] } = useQuery<any[]>({
    queryKey: ["inventory-items"],
    queryFn: () => api.operations.inventory(),
  });

  // Default first branch/unit once loaded
  const firstBranch = branches[0] ?? "";
  const firstUnit   = units.find(u => u === "kg") ?? units[0] ?? "kg";

  // ── Mutations ────────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: any) => api.production.create(data),
    onSuccess: (newEntry) => {
      qc.invalidateQueries({ queryKey: ["productionEntries"] });
      setCreateOpen(false);
      setForm(emptyForm());
      toast({ title: "Production Entry Created", description: `${newEntry.no} saved as Draft.` });
    },
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.production.updateStatus(id, status),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["productionEntries"] });
      setViewEntry(prev => prev ? { ...prev, status: updated.status } : prev);
      toast({ title: "Status Updated", description: `Entry is now ${updated.status}.` });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.production.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["productionEntries"] });
      setViewEntry(null);
      toast({ title: "Entry Deleted" });
    },
  });

  const filtered = entries.filter(e => {
    const q = search.toLowerCase();
    return (e.no.toLowerCase().includes(q) || e.finishedProduct.toLowerCase().includes(q) || e.branch.toLowerCase().includes(q))
      && (!statusFilter || e.status === statusFilter);
  });

  const rawCost = (entry: ProductionEntry) => entry.bom.reduce((s, l) => s + Number(l.qty) * Number(l.unitCost), 0);

  const addBOM    = () => setForm(p => ({ ...p, bom: [...p.bom, emptyBOM(firstUnit)] }));
  const removeBOM = (i: number) => setForm(p => ({ ...p, bom: p.bom.filter((_, idx) => idx !== i) }));
  const updateBOM = (i: number, f: Partial<BOMLine>) => setForm(p => ({ ...p, bom: p.bom.map((l, idx) => idx === i ? { ...l, ...f } : l) }));

  const handleCreate = () => {
    const product = form.finishedProduct === "__custom__" ? form.customProduct : form.finishedProduct;
    const branch  = form.branch || firstBranch;
    const outUnit = form.outputUnit || firstUnit;
    const qty = parseFloat(form.outputQty);
    if (!product || isNaN(qty) || qty <= 0 || form.bom.some(l => !l.rawMaterial)) {
      toast({ title: "Validation Error", description: "Product, output qty, and all BOM materials are required.", variant: "destructive" }); return;
    }
    createMutation.mutate({ branch, finishedProduct: product, outputQty: qty, outputUnit: outUnit, date: form.date || undefined, notes: form.notes, bom: form.bom });
  };

  const kpis = [
    { label: "Total Entries",  value: entries.length, sub: "All time" },
    { label: "In Progress",    value: entries.filter(e => e.status === "In Progress").length, sub: "Active batches" },
    { label: "Completed",      value: entries.filter(e => e.status === "Completed").length, sub: "Finished" },
    { label: "Total Raw Cost", value: fmtBHD(entries.filter(e => e.status !== "Cancelled").reduce((s, e) => s + rawCost(e), 0)), sub: "excl. cancelled" },
  ];

  // Inventory item names for BOM raw material suggestions
  const inventoryNames = inventoryItems.map((i: any) => i.item || i.name).filter(Boolean);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Production Entries</h1>
          <p className="text-muted-foreground text-sm mt-0.5">BOM-based production — consume raw materials, produce finished goods</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search production…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 shrink-0"><Plus className="w-4 h-4" /> New Entry</Button>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map(k => (
          <Card key={k.label} className="rounded-2xl border-border/50 p-5 shadow-sm">
            <p className="text-sm text-muted-foreground font-medium">{k.label}</p>
            <p className="text-2xl font-bold mt-1">{k.value}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{k.sub}</p>
          </Card>
        ))}
      </div>

      {/* Status filter pills */}
      <div className="flex flex-wrap gap-2">
        {([null, "Draft", "In Progress", "Completed", "Cancelled"] as (ProdStatus | null)[]).map(s => (
          <button key={s ?? "all"} onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s ?? "All"} ({s ? entries.filter(e => e.status === s).length : entries.length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1fr_2fr_1.2fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Entry No</span><span>Finished Product</span><span>Branch</span><span>Date</span><span>Raw Cost</span><span className="text-right">Status</span>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading production entries…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <ChefHat className="w-12 h-12 opacity-20" /><p className="text-sm">No production entries found.</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(e => (
              <div key={e.id} onClick={() => setViewEntry(e)}
                className="grid md:grid-cols-[1fr_2fr_1.2fr_1fr_1fr_auto] gap-4 px-4 md:px-6 py-4 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="font-semibold text-primary text-sm">{e.no}</span>
                <span className="text-sm font-medium">
                  {e.finishedProduct}
                  <span className="text-muted-foreground text-xs ml-1.5">({Number(e.outputQty)} {e.outputUnit})</span>
                </span>
                <span className="text-sm text-muted-foreground hidden md:block">{e.branch}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{fmtDate(e.date)}</span>
                <span className="text-sm font-bold hidden md:block">{fmtBHD(rawCost(e))}</span>
                <Badge variant="outline" className={`text-xs border shrink-0 ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View Dialog */}
      <Dialog open={!!viewEntry} onOpenChange={v => !v && setViewEntry(null)}>
        <DialogContent className="sm:max-w-[660px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewEntry?.no} — {viewEntry?.finishedProduct}</DialogTitle>
            <DialogDescription>{viewEntry?.branch} · {fmtDate(viewEntry?.date ?? "")} · Output: {Number(viewEntry?.outputQty)} {viewEntry?.outputUnit}</DialogDescription>
          </DialogHeader>
          {viewEntry && (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className={`border ${STATUS_COLORS[viewEntry.status]}`}>{viewEntry.status}</Badge>
                {viewEntry.notes && <span className="text-sm text-muted-foreground italic border-l-2 border-primary/30 pl-3">"{viewEntry.notes}"</span>}
              </div>
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="px-4 py-2.5 bg-muted/40 border-b border-border/50">
                  <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Bill of Materials</p>
                </div>
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-2 px-4 py-2 bg-muted/20 text-[10px] font-bold uppercase tracking-widest text-muted-foreground border-b border-border/50">
                  <span>Raw Material</span><span className="text-center">Qty</span><span className="text-center">Unit</span><span className="text-right">Cost</span>
                </div>
                {viewEntry.bom.map((l, i) => (
                  <div key={i} className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-2 px-4 py-2.5 border-t border-border/50 text-sm">
                    <span className="font-medium">{l.rawMaterial}</span>
                    <span className="text-center text-muted-foreground">{Number(l.qty)}</span>
                    <span className="text-center text-muted-foreground">{l.unit}</span>
                    <span className="text-right font-semibold">{fmtBHD(Number(l.qty) * Number(l.unitCost))}</span>
                  </div>
                ))}
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-2 px-4 py-3 bg-muted/30 border-t-2 border-border text-sm font-bold">
                  <span className="col-span-3 text-right text-muted-foreground">Total Raw Material Cost</span>
                  <span className="text-right text-primary">{fmtBHD(rawCost(viewEntry))}</span>
                </div>
              </Card>
              <div className="bg-muted/30 rounded-xl p-4 text-xs space-y-1">
                <div className="flex items-center gap-2 mb-2">
                  <Factory className="w-4 h-4 text-muted-foreground" />
                  <p className="font-semibold text-foreground text-sm">Accounting Entry (on Complete)</p>
                </div>
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 font-bold uppercase tracking-wider text-[10px] text-muted-foreground">
                  <span>Account</span><span className="text-right">Dr</span><span className="text-right">Cr</span>
                </div>
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground">
                  <span>Finished Goods Inventory</span>
                  <span className="text-right font-mono">{fmtBHD(rawCost(viewEntry))}</span>
                  <span className="text-right">—</span>
                </div>
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground">
                  <span>Raw Materials Inventory</span>
                  <span className="text-right">—</span>
                  <span className="text-right font-mono">{fmtBHD(rawCost(viewEntry))}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                {viewEntry.status === "Draft" && (
                  <>
                    <Button size="sm" variant="outline" className="rounded-xl border-amber-300 text-amber-700 gap-1.5"
                      onClick={() => statusMutation.mutate({ id: viewEntry.id, status: "In Progress" })}
                      disabled={statusMutation.isPending}>
                      <PlayCircle className="w-3.5 h-3.5" /> Start Production
                    </Button>
                    <Button size="sm" variant="ghost" className="rounded-xl text-red-600 hover:text-red-700 hover:bg-red-50 gap-1.5"
                      onClick={() => deleteMutation.mutate(viewEntry.id)} disabled={deleteMutation.isPending}>
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </Button>
                  </>
                )}
                {viewEntry.status === "In Progress" && (
                  <>
                    <Button size="sm" className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                      onClick={() => statusMutation.mutate({ id: viewEntry.id, status: "Completed" })}
                      disabled={statusMutation.isPending}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Completed
                    </Button>
                    <Button size="sm" variant="outline" className="rounded-xl border-red-300 text-red-600 gap-1.5"
                      onClick={() => statusMutation.mutate({ id: viewEntry.id, status: "Cancelled" })}
                      disabled={statusMutation.isPending}>Cancel</Button>
                  </>
                )}
                {viewEntry.status === "Completed" && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Production complete — inventory updated.
                  </p>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewEntry(null)} className="rounded-xl">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[700px] rounded-2xl max-h-[90vh] overflow-y-auto p-0 gap-0">
          <div className="p-6 pb-4 border-b border-border/50 sticky top-0 bg-background/95 backdrop-blur z-10">
            <DialogHeader>
              <DialogTitle>New Production Entry</DialogTitle>
              <DialogDescription>Record a production batch using BOM — raw materials consumed, finished goods produced.</DialogDescription>
            </DialogHeader>
          </div>
          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <Label>Finished Product *</Label>
                <SearchableSelect
                  value={form.finishedProduct}
                  onValueChange={value => setForm(p => ({ ...p, finishedProduct: value }))}
                  options={[
                    { value: "", label: "— Select product —" },
                    ...menuItems.map((m: any) => ({ value: String(m.name), label: String(m.name), searchText: `${m.name} ${m.category ?? ""}` })),
                    { value: "__custom__", label: "Custom Product…" },
                  ]}
                  placeholder="— Select product —"
                  searchPlaceholder="Search finished products…"
                  className="h-10 rounded-xl text-left"
                  aria-label="Finished Product"
                />
              </div>
              {form.finishedProduct === "__custom__" && (
                <div className="space-y-2 col-span-2">
                  <Label>Custom Product Name *</Label>
                  <Input value={form.customProduct} onChange={e => setForm(p => ({ ...p, customProduct: e.target.value }))} placeholder="Enter product name…" className="rounded-xl" />
                </div>
              )}
              <div className="space-y-2">
                <Label>Output Qty *</Label>
                <Input type="number" min="0" step="0.001" value={form.outputQty} onChange={e => setForm(p => ({ ...p, outputQty: e.target.value }))} placeholder="0.000" className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Unit</Label>
                <select value={form.outputUnit || firstUnit} onChange={e => setForm(p => ({ ...p, outputUnit: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {units.map(u => <option key={u}>{u}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Branch</Label>
                <select value={form.branch || firstBranch} onChange={e => setForm(p => ({ ...p, branch: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {branches.map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2">
                <Label>Notes</Label>
                <Input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="e.g. Morning batch for all branches…" className="rounded-xl" />
              </div>
            </div>

            {/* BOM Lines */}
            <div className="space-y-3 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between">
                <Label className="text-base font-bold">Bill of Materials</Label>
                <Button variant="outline" size="sm" onClick={addBOM} className="rounded-lg text-xs h-7 gap-1"><Plus className="w-3 h-3" /> Add Material</Button>
              </div>
              <div className="bg-muted/20 rounded-xl border border-border/50 overflow-hidden">
                <div className="grid grid-cols-[2.5fr_1fr_1fr_1.5fr_auto] gap-2 px-3 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Raw Material</span><span>Qty</span><span>Unit</span><span>Unit Cost (BHD)</span><span></span>
                </div>
                <div className="divide-y divide-border/50">
                  {form.bom.map((l, i) => (
                    <div key={i} className="grid grid-cols-[2.5fr_1fr_1fr_1.5fr_auto] gap-2 px-3 py-2 items-center">
                      {inventoryNames.length > 0 ? (
                        <SearchableSelect
                          value={l.rawMaterial}
                          onValueChange={value => updateBOM(i, { rawMaterial: value })}
                          options={[
                            { value: "", label: "— Select item —" },
                            ...inventoryNames.map((n: string) => ({ value: n, label: n })),
                            { value: "__other__", label: "Other (type below)" },
                          ]}
                          placeholder="— Select item —"
                          searchPlaceholder="Search inventory items…"
                          className="h-8 rounded-lg px-2 py-1 text-sm"
                          aria-label={`Raw material ${i + 1}`}
                        />
                      ) : (
                        <Input value={l.rawMaterial} onChange={e => updateBOM(i, { rawMaterial: e.target.value })} placeholder="Raw material" className="rounded-lg text-sm h-8" />
                      )}
                      <Input type="number" min="0" step="0.001" value={l.qty} onChange={e => updateBOM(i, { qty: Number(e.target.value) })} className="rounded-lg text-sm h-8" />
                      <select value={l.unit} onChange={e => updateBOM(i, { unit: e.target.value })}
                        className="rounded-lg border border-input bg-background px-2 py-1 text-sm h-8">
                        {units.map(u => <option key={u}>{u}</option>)}
                      </select>
                      <Input type="number" min="0" step="0.001" value={l.unitCost} onChange={e => updateBOM(i, { unitCost: Number(e.target.value) })} className="rounded-lg text-sm h-8" />
                      <Button variant="ghost" size="icon" onClick={() => removeBOM(i)} disabled={form.bom.length === 1}
                        className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50 rounded-md">
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200/50 rounded-xl px-4 py-3 flex items-center justify-between">
                <span className="text-sm text-emerald-700 font-medium">Estimated Raw Material Cost</span>
                <span className="text-base font-bold text-emerald-700 tabular-nums">
                  {fmtBHD(form.bom.reduce((s, l) => s + Number(l.qty) * Number(l.unitCost), 0))}
                </span>
              </div>
            </div>
          </div>
          <div className="p-6 pt-4 border-t border-border/50 sticky bottom-0 bg-background/95 backdrop-blur z-10 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending} className="rounded-xl gap-2">
              <Factory className="w-4 h-4" />
              {createMutation.isPending ? "Saving…" : "Create Entry"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
