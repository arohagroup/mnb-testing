import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, SlidersHorizontal, TrendingUp, TrendingDown } from "lucide-react";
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
import { useLocationContext } from "@/context/location-context";
import { broadcastFinancePostingUpdate, refreshFinancePostingQueries } from "@/lib/finance-query-sync";

const fmtBHD = (v: number) => `BHD ${v.toFixed(3)}`;
const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

type AdjType = "Opening Stock" | "Increase" | "Decrease";
type AdjStatus = "Draft" | "Pending" | "Approved" | "Rejected" | "Posted";

interface AdjLine { itemId: string; item: string; systemQty: number; actualQty: number; unit: string; unitCost: number; }
interface StockAdjustment {
  id: string; no: string; date: string; branch: string; type: AdjType;
  status: AdjStatus; lines: AdjLine[]; reason: string;
}

const STATUS_COLORS: Record<AdjStatus, string> = {
  Draft: "bg-slate-100 text-slate-600 border-slate-200",
  Pending: "bg-amber-100 text-amber-700 border-amber-200",
  Approved: "bg-blue-100 text-blue-700 border-blue-200",
  Rejected: "bg-red-100 text-red-700 border-red-200",
  Posted: "bg-emerald-100 text-emerald-700 border-emerald-200",
};

export default function StockAdjustments() {
  const { selectedLocation } = useLocationContext();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdjStatus | null>(null);
  const [viewAdj, setViewAdj] = useState<StockAdjustment | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ branch: "", type: "Opening Stock" as AdjType, date: "", reason: "", lines: [{ itemId: "", item: "", systemQty: 0, actualQty: 0, unit: "", unitCost: 0 }] });

  const { data: allAdjs = [], isLoading } = useQuery<StockAdjustment[]>({
    queryKey: ["stockAdjustments"],
    queryFn: () => api.stockAdjustments.list(),
    refetchOnMount: "always", refetchInterval: 20000,
  });
  const adjs = allAdjs.filter(adjustment => selectedLocation === "all" || adjustment.branch === selectedLocation);
  const { data: inventoryItems = [] } = useQuery<any[]>({
    queryKey: ["inventory-adjustment-inventory"],
    queryFn: () => api.operations.inventoryAll(),
  });
  const branches = Array.from(new Set(inventoryItems.map(item => String(item.location ?? "").trim()).filter(Boolean))).sort();
  const branchItems = inventoryItems.filter(item => item.location === form.branch);

  const createMutation = useMutation({
    mutationFn: (data: any) => api.stockAdjustments.create(data),
    onSuccess: (newAdj) => {
      qc.invalidateQueries({ queryKey: ["stockAdjustments"] });
      setCreateOpen(false);
      setForm({ branch: "", type: "Opening Stock", date: "", reason: "", lines: [{ itemId: "", item: "", systemQty: 0, actualQty: 0, unit: "", unitCost: 0 }] });
      toast({ title: "Adjustment Created", description: `${newAdj.no} saved as Draft.` });
    },
    onError: (error: any) => toast({ title: "Could not create adjustment", description: error.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.stockAdjustments.updateStatus(id, status),
    onSuccess: async (updated) => {
      if (updated.status === "Posted") broadcastFinancePostingUpdate();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["stockAdjustments"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["inv-items"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["inventory-adjustment-inventory"], refetchType: "all" }),
        ...(updated.status === "Posted" ? [refreshFinancePostingQueries(qc)] : []),
      ]);
      setViewAdj(prev => prev ? { ...prev, status: updated.status } : prev);
      toast({
        title: updated.status === "Posted" ? "Stock and Accounts Updated" : "Status Updated",
        description: updated.status === "Posted"
          ? `${updated.no} updated inventory and posted its balanced finance entry.`
          : `Adjustment is now ${updated.status}.`,
      });
    },
    onError: async (error: any, variables) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["stockAdjustments"] }),
        qc.invalidateQueries({ queryKey: ["inv-items"] }),
        qc.invalidateQueries({ queryKey: ["inventory-adjustment-inventory"] }),
      ]);
      const latest = qc.getQueryData<StockAdjustment[]>(["stockAdjustments"])
        ?.find(adjustment => adjustment.id === variables.id);
      if (latest) setViewAdj(latest);
      if (latest?.status === variables.status) {
        toast({
          title: variables.status === "Posted" ? "Stock and Accounts Updated" : "Status Updated",
          description: `${latest.no} is already ${latest.status}.`,
        });
        return;
      }
      toast({
        title: "Could not update adjustment",
        description: latest ? `${error.message} Current status: ${latest.status}.` : error.message,
        variant: "destructive",
      });
    },
  });

  const filtered = adjs.filter(a => {
    const q = search.toLowerCase();
    return (a.no.toLowerCase().includes(q) || a.branch.toLowerCase().includes(q)) && (!statusFilter || a.status === statusFilter)
      && (selectedLocation === "all" || a.branch === selectedLocation);
  });

  const adjVariance = (adj: StockAdjustment) => adj.lines.reduce((s, l) => s + Math.abs(l.actualQty - l.systemQty) * l.unitCost, 0);
  const addLine = () => setForm(p => ({ ...p, lines: [...p.lines, { itemId: "", item: "", systemQty: 0, actualQty: 0, unit: "", unitCost: 0 }] }));
  const updateLine = (i: number, f: Partial<AdjLine>) => setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, ...f } : l) }));

  const handleCreate = () => {
    if (!form.branch || !form.reason.trim() || form.lines.some(l => !l.itemId || !Number.isFinite(l.actualQty))) {
      toast({ title: "Check the adjustment", description: "Choose a branch and item, enter each physical quantity, and add a reason.", variant: "destructive" }); return;
    }
    createMutation.mutate({
      branch: form.branch,
      type: form.type,
      reason: form.reason.trim(),
      lines: form.lines.map(line => ({ itemId: line.itemId, actualQty: line.actualQty })),
      date: form.date || undefined,
    });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Stock Adjustments</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Physical count reconciliation — adjust system quantities to match actuals</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search adjustments…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 shrink-0"><Plus className="w-4 h-4" /> New Adjustment</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {([null, "Draft", "Pending", "Approved", "Rejected", "Posted"] as (AdjStatus | null)[]).map(s => (
          <button key={s ?? "all"} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s ?? "All"} ({s ? adjs.filter(a => a.status === s).length : adjs.length})
          </button>
        ))}
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1fr_1.5fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Adj No</span><span>Branch</span><span>Type</span><span>Date</span><span>Variance</span><span className="text-right">Status</span>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading adjustments…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <SlidersHorizontal className="w-12 h-12 opacity-20" /><p className="text-sm">No adjustments found.</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(a => (
              <div key={a.id} onClick={() => setViewAdj(a)} className="grid md:grid-cols-[1fr_1.5fr_1fr_1fr_1fr_auto] gap-4 px-4 md:px-6 py-4 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="font-semibold text-primary text-sm">{a.no}</span>
                <span className="text-sm font-medium hidden md:block">{a.branch}</span>
                <span className="hidden md:flex items-center gap-1 text-sm">
                  {a.type === "Decrease" ? <TrendingDown className="w-3.5 h-3.5 text-red-600" /> : <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />}
                  <span className={a.type === "Decrease" ? "text-red-600" : "text-emerald-600"}>{a.type}</span>
                </span>
                <span className="text-sm text-muted-foreground hidden md:block">{fmtDate(a.date)}</span>
                <span className="text-sm font-bold hidden md:block">{fmtBHD(adjVariance(a))}</span>
                <div className="flex items-center gap-2 justify-end">
                  <span className="md:hidden text-sm">{a.branch}</span>
                  <Badge variant="outline" className={`text-xs border ${STATUS_COLORS[a.status]}`}>{a.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View Dialog */}
      <Dialog open={!!viewAdj} onOpenChange={v => !v && setViewAdj(null)}>
        <DialogContent className="sm:max-w-[640px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewAdj?.no}</DialogTitle>
            <DialogDescription>{viewAdj?.branch} · {fmtDate(viewAdj?.date ?? "")}</DialogDescription>
          </DialogHeader>
          {viewAdj && (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3 flex-wrap">
                <Badge variant="outline" className={`border ${STATUS_COLORS[viewAdj.status]}`}>{viewAdj.status}</Badge>
                 <Badge variant="outline" className={viewAdj.type === "Decrease" ? "bg-red-100 text-red-700 border-red-200" : "bg-emerald-100 text-emerald-700 border-emerald-200"}>{viewAdj.type}</Badge>
                <span className="text-sm text-muted-foreground italic">"{viewAdj.reason}"</span>
              </div>
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1fr] gap-2 px-4 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span className="text-center">System</span><span className="text-center">Actual</span><span className="text-center">Diff</span><span className="text-right">Value</span>
                </div>
                {viewAdj.lines.map((l, i) => {
                  const diff = l.actualQty - l.systemQty;
                  return (
                    <div key={i} className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1fr] gap-2 px-4 py-2.5 border-t border-border/50 text-sm">
                      <span className="font-medium">{l.item} <span className="text-muted-foreground text-xs">({l.unit})</span></span>
                      <span className="text-center text-muted-foreground">{l.systemQty}</span>
                      <span className="text-center font-semibold">{l.actualQty}</span>
                      <span className={`text-center font-bold ${diff > 0 ? "text-emerald-600" : diff < 0 ? "text-red-600" : ""}`}>{diff > 0 ? "+" : ""}{diff}</span>
                      <span className="text-right font-semibold">{fmtBHD(Math.abs(diff) * l.unitCost)}</span>
                    </div>
                  );
                })}
                <div className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1fr] gap-2 px-4 py-3 bg-muted/30 border-t-2 border-border text-sm font-bold">
                  <span className="col-span-4">Total Variance</span>
                  <span className="text-right text-primary">{fmtBHD(adjVariance(viewAdj))}</span>
                </div>
              </Card>
              <div className="bg-muted/30 rounded-xl p-3 text-xs space-y-1">
                <p className="font-semibold text-foreground text-sm mb-2">Accounting Entry (on Post)</p>
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 font-bold uppercase tracking-wider text-[10px]"><span>Account</span><span className="text-right">Dr</span><span className="text-right">Cr</span></div>
                 {viewAdj.type === "Opening Stock" ? (
                   <>
                     <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground"><span>Inventory / Stock</span><span className="text-right">{fmtBHD(adjVariance(viewAdj))}</span><span>—</span></div>
                     <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground"><span>Opening Balance Equity</span><span>—</span><span className="text-right">{fmtBHD(adjVariance(viewAdj))}</span></div>
                   </>
                 ) : viewAdj.type === "Increase" ? (
                  <>
                    <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground"><span>Inventory / Stock</span><span className="text-right">{fmtBHD(adjVariance(viewAdj))}</span><span className="text-right">—</span></div>
                    <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground"><span>Stock Adjustment Gain</span><span className="text-right">—</span><span className="text-right">{fmtBHD(adjVariance(viewAdj))}</span></div>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground"><span>Stock Adjustment Loss</span><span className="text-right">{fmtBHD(adjVariance(viewAdj))}</span><span className="text-right">—</span></div>
                    <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 text-muted-foreground"><span>Inventory / Stock</span><span className="text-right">—</span><span className="text-right">{fmtBHD(adjVariance(viewAdj))}</span></div>
                  </>
                )}
              </div>
              {viewAdj.status !== "Posted" && (
                <div className="flex gap-2 pt-1">
                  {(viewAdj.status === "Draft" || viewAdj.status === "Rejected") && (
                    <Button size="sm" variant="outline" className="rounded-xl border-blue-300 text-blue-700"
                      disabled={statusMutation.isPending}
                      onClick={() => statusMutation.mutate({ id: viewAdj.id, status: "Pending" })}>
                      {statusMutation.isPending ? "Submitting…" : "Submit for Approval"}
                    </Button>
                  )}
                  {viewAdj.status === "Pending" && (
                  <span className="text-sm text-muted-foreground">Approval does not change stock yet. After approval, use Post to update stock and the ledger.</span>
                  )}
                  {viewAdj.status === "Approved" && (
                    <Button size="sm" className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                      disabled={statusMutation.isPending}
                      onClick={() => statusMutation.mutate({ id: viewAdj.id, status: "Posted" })}>
                      {statusMutation.isPending ? "Posting…" : "Post to Inventory & Accounts"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setViewAdj(null)} className="rounded-xl">Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[680px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New Stock Adjustment</DialogTitle>
            <DialogDescription>Use Opening Stock for a new zero-stock item, or record a physical count increase or decrease. Stock and accounting change only after approval and Post.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Branch</Label>
                <select value={form.branch} onChange={e => setForm(p => ({
                  ...p,
                  branch: e.target.value,
                  lines: p.lines.map(() => ({ itemId: "", item: "", systemQty: 0, actualQty: 0, unit: "", unitCost: 0 })),
                }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">Select branch</option>
                  {branches.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Adjustment Type</Label>
                <select value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value as AdjType }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option>Opening Stock</option><option>Increase</option><option>Decrease</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2">
                <Label>Reason *</Label>
                <Input value={form.reason} onChange={e => setForm(p => ({ ...p, reason: e.target.value }))} placeholder="e.g. Monthly physical count variance" className="rounded-xl" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Line Items</Label>
                <Button variant="outline" size="sm" onClick={addLine} className="rounded-lg text-xs h-7">+ Add Line</Button>
              </div>
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1.5fr] gap-2 px-3 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span>System Qty</span><span>Actual Qty</span><span>Unit</span><span>Unit Cost</span>
                </div>
                {form.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1.5fr] gap-2 px-3 py-2 border-t border-border/50 items-center">
                    <SearchableSelect value={l.itemId} onValueChange={value => {
                      const item = branchItems.find((candidate: any) => String(candidate.id) === value);
                      updateLine(i, item ? {
                        itemId: String(item.id), item: item.item,
                        systemQty: Number(item.current_stock), actualQty: Number(item.current_stock),
                        unit: item.unit, unitCost: Number(item.unit_cost),
                      } : { itemId: "", item: "", systemQty: 0, actualQty: 0, unit: "", unitCost: 0 });
                    }} options={[
                      { value: "", label: "Select item" },
                      ...branchItems.map((item: any) => {
                        const valid = Number.isFinite(Number(item.current_stock)) &&
                          Number(item.current_stock) >= 0 &&
                          Number.isFinite(Number(item.unit_cost)) &&
                          Number(item.unit_cost) > 0;
                        return {
                          value: String(item.id),
                          label: `${item.item}${valid ? "" : " — quantity/cost needs correction"}`,
                          searchText: `${item.item} ${item.unit ?? ""}`,
                          disabled: !valid,
                        };
                      }),
                    ]} placeholder="Select item" searchPlaceholder="Search stock items…" className="h-8 min-w-0 rounded-lg px-2 text-xs" aria-label={`Stock item ${i + 1}`} />
                    <Input type="number" min="0" value={l.systemQty} readOnly className="rounded-lg text-xs h-8" />
                    <Input type="number" min="0" step="0.001" value={l.actualQty} onChange={e => updateLine(i, { actualQty: Number(e.target.value) })} className="rounded-lg text-sm h-8" />
                    <span className="text-xs text-muted-foreground truncate">{l.unit || "—"}</span>
                    <span className="text-xs text-muted-foreground truncate">{l.unitCost > 0 ? fmtBHD(l.unitCost) : "Cost required"}</span>
                  </div>
                ))}
              </Card>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending} className="rounded-xl">
              {createMutation.isPending ? "Saving…" : "Create Adjustment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
