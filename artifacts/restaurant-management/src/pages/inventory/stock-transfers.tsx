import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { useLocationContext } from "@/context/location-context";

const fmtBHD = (v: number) => `BHD ${v.toFixed(3)}`;
const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

type TransferStatus = "Draft" | "In Transit" | "Received" | "Cancelled";
interface TransferLine { itemId: string; item: string; qty: number; unit: string; unitCost: number; }
interface InventoryRow {
  id: string;
  item: string;
  location: string;
  current_stock?: number | string;
  currentStock?: number | string;
  unit: string;
  unit_cost?: number | string;
  unitCost?: number | string;
}
interface BranchRow { name: string; status: string; }
interface StockTransfer {
  id: string; no: string; date: string; fromLocation: string; toLocation: string;
  status: TransferStatus; lines: TransferLine[]; notes: string;
}

const STATUS_COLORS: Record<TransferStatus, string> = {
  Draft: "bg-slate-100 text-slate-600 border-slate-200",
  "In Transit": "bg-amber-100 text-amber-700 border-amber-200",
  Received: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Cancelled: "bg-red-100 text-red-700 border-red-200",
};

const emptyLine = (): TransferLine => ({ item: "", itemId: "", qty: 1, unit: "", unitCost: 0 });

export default function StockTransfers() {
  const { selectedLocation } = useLocationContext();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<TransferStatus | null>(null);
  const [viewST, setViewST] = useState<StockTransfer | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ from: "", to: "", date: "", notes: "", lines: [emptyLine()] });

  const { data: allTransfers = [], isLoading } = useQuery<StockTransfer[]>({
    queryKey: ["stockTransfers"],
    queryFn: () => api.stockTransfers.list(),
    refetchOnMount: "always", refetchInterval: 20000,
  });
  const transfers = allTransfers.filter(transfer => selectedLocation === "all" ||
    transfer.fromLocation === selectedLocation || transfer.toLocation === selectedLocation);

  const { data: branchRows = [] } = useQuery<BranchRow[]>({
    queryKey: ["stockTransferBranches"],
    queryFn: () => api.settings.getBranches(),
  });
  const locations = useMemo(
    () => branchRows.filter(branch => branch.status === "Active").map(branch => branch.name).sort((a, b) => a.localeCompare(b)),
    [branchRows],
  );
  const { data: inventoryItems = [] } = useQuery<InventoryRow[]>({
    queryKey: ["inventoryItems", "stockTransfers"],
    queryFn: () => api.operations.inventoryAll(),
  });
  useEffect(() => {
    if (locations.length < 2) return;
    setForm(previous => {
      const from = locations.includes(previous.from) ? previous.from : (locations.includes("Central Kitchen") ? "Central Kitchen" : locations[0]);
      const to = locations.includes(previous.to) && previous.to !== from
        ? previous.to
        : locations.find(location => location !== from) ?? "";
      if (from === previous.from && to === previous.to) return previous;
      return { ...previous, from, to, lines: [emptyLine()] };
    });
  }, [locations]);

  const rowName = (row?: InventoryRow) => row?.item?.trim() ?? "";
  const rowLocation = (row?: InventoryRow) => row?.location?.trim() ?? "";
  const rowStock = (row?: InventoryRow) => Number(row?.current_stock ?? row?.currentStock ?? 0);
  const rowCost = (row?: InventoryRow) => Number(row?.unit_cost ?? row?.unitCost ?? 0);
  const transferableItems = useMemo(() => {
    const sourceItems = inventoryItems.filter(item => rowLocation(item).toLowerCase() === form.from.toLowerCase());
    return sourceItems.filter(source => {
      const destinationMatches = inventoryItems.filter(item =>
        rowLocation(item).toLowerCase() === form.to.toLowerCase() &&
        rowName(item).toLowerCase() === rowName(source).toLowerCase(),
      );
      if (destinationMatches.length !== 1 || !source.id || !rowName(source)) return false;
      const destination = destinationMatches[0];
      const sourceCost = rowCost(source);
      const destinationStock = rowStock(destination);
      return Number.isFinite(rowStock(source)) && rowStock(source) >= 0 &&
        Number.isFinite(sourceCost) && sourceCost > 0 &&
        source.unit?.trim().toLowerCase() === destination.unit?.trim().toLowerCase() &&
        Number.isFinite(destinationStock) && destinationStock >= 0 &&
        (destinationStock === 0 || rowCost(destination) === sourceCost);
    });
  }, [inventoryItems, form.from, form.to]);

  const createMutation = useMutation({
    mutationFn: (data: any) => api.stockTransfers.create(data),
    onSuccess: (newST) => {
      qc.invalidateQueries({ queryKey: ["stockTransfers"] });
      setCreateOpen(false);
      setForm(previous => ({ ...previous, date: "", notes: "", lines: [emptyLine()] }));
      toast({ title: "Transfer Created", description: `${newST.no} saved as Draft.` });
    },
    onError: (error: any) => toast({
      title: "Transfer not created",
      description: error?.message ?? "Check the selected branches, stock, and item valuation.",
      variant: "destructive",
    }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.stockTransfers.updateStatus(id, status),
    onSuccess: (updated) => {
      qc.invalidateQueries();
      setViewST(prev => prev ? { ...prev, ...updated, status: updated.status, lines: updated.lines ?? prev.lines } : prev);
      toast({
        title: "Transfer Updated",
        description: updated.status === "In Transit" || updated.status === "Received"
          ? `Inventory and branch accounting updated for ${updated.status.toLowerCase()}.`
          : `Transfer is now ${updated.status}.`,
      });
    },
    onError: (error: any) => toast({
      title: "Transfer was not posted",
      description: error?.message ?? "Check stock, account mappings, and item costs, then retry.",
      variant: "destructive",
    }),
  });

  const filtered = transfers.filter(t => {
    const q = search.toLowerCase();
    return (t.no.toLowerCase().includes(q) || t.fromLocation.toLowerCase().includes(q) || t.toLocation.toLowerCase().includes(q)) && (!statusFilter || t.status === statusFilter)
      && (selectedLocation === "all" || t.fromLocation === selectedLocation || t.toLocation === selectedLocation);
  });

  const stTotal = (t: StockTransfer) => t.lines.reduce((s, l) => s + Number((l as any).transferValue ?? l.qty * l.unitCost), 0);
  const addLine = () => setForm(p => ({ ...p, lines: [...p.lines, emptyLine()] }));
  const updateLine = (i: number, f: Partial<TransferLine>) => setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, ...f } : l) }));

  const changeLocation = (key: "from" | "to", value: string) => {
    setForm(previous => ({ ...previous, [key]: value, lines: [emptyLine()] }));
  };
  const stockIssueForLine = (line: TransferLine) => {
    if (!line.itemId) return "";
    const item = transferableItems.find(row => String(row.id) === line.itemId);
    if (!item) return "";
    const available = rowStock(item);
    const requested = Number(line.qty);
    if (available <= 0) {
      return `No stock is available at ${form.from} for ${line.item}. This transfer cannot be created.`;
    }
    if (Number.isFinite(requested) && requested > available) {
      return `Requested ${requested.toFixed(3)} ${line.unit}; only ${available.toFixed(3)} ${line.unit} is available at ${form.from}.`;
    }
    return "";
  };
  const selectItem = (lineIndex: number, itemId: string) => {
    const item = transferableItems.find(row => String(row.id) === itemId);
    if (!item) {
      updateLine(lineIndex, { itemId: "", item: "", unit: "", unitCost: 0 });
      return;
    }
    const stock = rowStock(item);
    updateLine(lineIndex, {
      itemId: String(item.id),
      item: rowName(item),
      qty: Math.min(1, stock),
      unit: item.unit,
      unitCost: rowCost(item),
    });
  };

  const handleCreate = () => {
    if (form.from === form.to) { toast({ title: "Error", description: "From and To locations cannot be the same.", variant: "destructive" }); return; }
    const stockIssue = form.lines.map(stockIssueForLine).find(Boolean);
    if (stockIssue) {
      toast({ title: "Insufficient stock", description: stockIssue, variant: "destructive" });
      return;
    }
    if (!form.lines.length || form.lines.some(l => !l.itemId || !Number.isFinite(l.qty) || l.qty <= 0)) {
      toast({ title: "Error", description: "Select an inventory item and enter a positive quantity for every line.", variant: "destructive" }); return;
    }
    if (new Set(form.lines.map(line => line.itemId)).size !== form.lines.length) {
      toast({ title: "Error", description: "Each inventory item can appear only once in a transfer.", variant: "destructive" }); return;
    }
    createMutation.mutate({
      from_location: form.from,
      to_location: form.to,
      notes: form.notes,
      lines: form.lines.map(line => ({ itemId: line.itemId, item: line.item, qty: line.qty, unit: line.unit })),
      date: form.date || undefined,
    });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Stock Transfers</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Dispatch and receive stock between active branches</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search transfers…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 shrink-0"><Plus className="w-4 h-4" /> New Transfer</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {([null, "Draft", "In Transit", "Received", "Cancelled"] as (TransferStatus | null)[]).map(s => (
          <button key={s ?? "all"} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s ?? "All"} ({s ? transfers.filter(t => t.status === s).length : transfers.length})
          </button>
        ))}
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1fr_1.5fr_1.5fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Transfer No</span><span>From</span><span>To</span><span>Date</span><span>Value</span><span className="text-right">Status</span>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading transfers…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <ArrowRightLeft className="w-12 h-12 opacity-20" /><p className="text-sm">No transfers found.</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(t => (
              <div key={t.id} onClick={() => setViewST(t)} className="grid md:grid-cols-[1fr_1.5fr_1.5fr_1fr_1fr_auto] gap-4 px-4 md:px-6 py-4 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="font-semibold text-primary text-sm">{t.no}</span>
                <span className="text-sm font-medium hidden md:block">{t.fromLocation}</span>
                <span className="text-sm text-muted-foreground hidden md:block">→ {t.toLocation}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{fmtDate(t.date)}</span>
                <span className="text-sm font-bold hidden md:block">{fmtBHD(stTotal(t))}</span>
                <div className="flex items-center gap-2 justify-end">
                  <span className="md:hidden text-sm">{t.fromLocation} → {t.toLocation}</span>
                  <Badge variant="outline" className={`text-xs border ${STATUS_COLORS[t.status]}`}>{t.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View Dialog */}
      <Dialog open={!!viewST} onOpenChange={v => !v && setViewST(null)}>
        <DialogContent className="sm:max-w-[600px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewST?.no}</DialogTitle>
            <DialogDescription>{viewST?.fromLocation} → {viewST?.toLocation} · {fmtDate(viewST?.date ?? "")}</DialogDescription>
          </DialogHeader>
          {viewST && (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3">
                <Badge variant="outline" className={`border ${STATUS_COLORS[viewST.status]}`}>{viewST.status}</Badge>
                {viewST.notes && <span className="text-sm text-muted-foreground italic">"{viewST.notes}"</span>}
              </div>
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-2 px-4 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span className="text-center">Qty</span><span className="text-center">Unit</span><span className="text-right">Value</span>
                </div>
                {viewST.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-2 px-4 py-2.5 border-t border-border/50 text-sm">
                    <span className="font-medium">{l.item}</span>
                    <span className="text-center text-muted-foreground">{l.qty}</span>
                    <span className="text-center text-muted-foreground">{l.unit}</span>
                    <span className="text-right font-semibold">{fmtBHD(l.qty * l.unitCost)}</span>
                  </div>
                ))}
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-2 px-4 py-3 bg-muted/30 border-t-2 border-border text-sm font-bold">
                  <span className="col-span-3">Total Transfer Value</span>
                  <span className="text-right text-primary">{fmtBHD(stTotal(viewST))}</span>
                </div>
              </Card>
              {viewST.status === "Draft" && (
                <div className="flex gap-2 pt-1">
                  <Button size="sm" variant="outline" className="rounded-xl border-amber-300 text-amber-700"
                    onClick={() => statusMutation.mutate({ id: viewST.id, status: "In Transit" })}>
                    Dispatch (In Transit)
                  </Button>
                  <Button size="sm" variant="outline" className="rounded-xl border-red-300 text-red-600"
                    onClick={() => statusMutation.mutate({ id: viewST.id, status: "Cancelled" })}>
                    Cancel Draft
                  </Button>
                </div>
              )}
              {viewST.status === "In Transit" && (
                <div className="flex gap-2 pt-1">
                  <Button size="sm" className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => statusMutation.mutate({ id: viewST.id, status: "Received" })}>
                    Mark Received
                  </Button>
                </div>
              )}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setViewST(null)} className="rounded-xl">Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[620px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Stock Transfer</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>From Location</Label>
                <select value={form.from} onChange={e => changeLocation("from", e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" disabled={locations.length === 0}>
                  {locations.map(l => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>To Location</Label>
                <select value={form.to} onChange={e => changeLocation("to", e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" disabled={locations.length < 2}>
                  {locations.filter(location => location !== form.from).map(l => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Notes</Label>
                <Input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Handling instructions…" className="rounded-xl" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Items</Label>
                <Button variant="outline" size="sm" onClick={addLine} className="rounded-lg text-xs h-7">+ Add Line</Button>
              </div>
              {transferableItems.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No transferable items found. An item must exist at both locations with matching units; the receiving item may have zero stock.
                </p>
              )}
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="grid grid-cols-[3fr_1fr_1fr_1.5fr] gap-2 px-3 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span>Qty</span><span>Unit</span><span>Unit Cost</span>
                </div>
                {form.lines.map((l, i) => {
                  const stockIssue = stockIssueForLine(l);
                  return (
                    <div key={i} className="border-t border-border/50">
                      <div className="grid grid-cols-[3fr_1fr_1fr_1.5fr] gap-2 px-3 py-2 items-center">
                        <select value={l.itemId} onChange={e => selectItem(i, e.target.value)} className="w-full min-w-0 rounded-lg border border-input bg-background px-2 py-1 text-sm h-8">
                          <option value="">Select item</option>
                          {transferableItems
                            .filter(item => item.id === l.itemId || !form.lines.some((other, index) => index !== i && other.itemId === String(item.id)))
                            .map(item => (
                              <option key={item.id} value={item.id}>
                                {rowName(item)} — {rowStock(item)} {item.unit} available
                              </option>
                            ))}
                        </select>
                        <Input type="number" min="0.001" step="0.001" max={l.itemId ? rowStock(transferableItems.find(item => String(item.id) === l.itemId)) : undefined}
                          value={l.qty} onChange={e => updateLine(i, { qty: Number(e.target.value) })}
                          aria-invalid={Boolean(stockIssue)}
                          className={`rounded-lg text-sm h-8 ${stockIssue ? "border-destructive focus-visible:ring-destructive" : ""}`} />
                        <span className="text-xs text-muted-foreground">{l.unit || "—"}</span>
                        <span className="text-xs text-muted-foreground text-right">{l.unitCost > 0 ? `${fmtBHD(l.unitCost)} / ${l.unit}` : "—"}</span>
                      </div>
                      {stockIssue && (
                        <p role="alert" className="px-3 pb-2 text-xs font-medium text-destructive">
                          {stockIssue}
                        </p>
                      )}
                    </div>
                  );
                })}
              </Card>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending || !form.from || !form.to || transferableItems.length === 0} className="rounded-xl">
              {createMutation.isPending ? "Saving…" : "Create Transfer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
