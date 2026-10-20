import { useState } from "react";
import { Search, Plus, Eye, ShoppingCart } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { fmtBHD, type PurchaseOrder, type POStatus } from "@/data/shared-data";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { purchaseOrderImportDefinition } from "@/lib/excel-import-transactions";

const STATUS_COLORS: Record<POStatus, string> = {
  Draft:     "bg-slate-100 text-slate-600 border-slate-200",
  Pending:   "bg-amber-100 text-amber-700 border-amber-200",
  Approved:  "bg-blue-100 text-blue-700 border-blue-200",
  Sent:      "bg-indigo-100 text-indigo-700 border-indigo-200",
  Received:  "bg-emerald-100 text-emerald-700 border-emerald-200",
  Closed:    "bg-slate-100 text-slate-600 border-slate-200",
  Partially: "bg-amber-100 text-amber-700 border-amber-200",
  Cancelled: "bg-red-100 text-red-600 border-red-200",
};

export default function PurchaseOrders() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [statusFilter, setStatusFilter] = useState<POStatus | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewPO, setViewPO]         = useState<PurchaseOrder | null>(null);

  const { data: orders = [] } = useQuery({ queryKey: ["purchase-orders"], queryFn: api.purchaseOrders.list });
  const { data: vendors = [], isLoading: vendorsLoading } = useQuery<any[]>({ queryKey: ["vendors"], queryFn: api.vendors.list });
  const { data: branches = [], isLoading: branchesLoading } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.purchaseOrders.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast({ title: "Purchase Order Created", description: `${saved.poNumber} submitted as Draft.` });
      setCreateOpen(false);
      setForm({ vendorId: (vendors as any[])[0]?.id ?? "", deliveryDate: "", notes: "", lines: [{ description: "", qty: 1, unit: "kg", unitPrice: 0 }] });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.purchaseOrders.updateStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["purchase-orders"] }),
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const [form, setForm] = useState<{
    vendorId: string; deliveryDate: string; notes: string;
    lines: { description: string; qty: number; unit: string; unitPrice: number }[];
  }>({
    vendorId: (vendors as any[])[0]?.id ?? "",
    deliveryDate: "",
    notes: "",
    lines: [{ description: "", qty: 1, unit: "kg", unitPrice: 0 }],
  });

  const filtered = (orders as PurchaseOrder[]).filter(o => {
    const q = search.toLowerCase();
    const matchQ = (o.poNumber ?? "").toLowerCase().includes(q) || (o.vendorName ?? "").toLowerCase().includes(q);
    return matchQ && (!statusFilter || o.status === statusFilter);
  });

  const updateLine = (i: number, field: string, value: string | number) => {
    setForm(p => ({
      ...p,
      lines: p.lines.map((l, idx) => idx === i ? { ...l, [field]: value } : l),
    }));
  };
  const addLine    = () => setForm(p => ({ ...p, lines: [...p.lines, { description: "", qty: 1, unit: "kg", unitPrice: 0 }] }));
  const removeLine = (i: number) => setForm(p => ({ ...p, lines: p.lines.filter((_, idx) => idx !== i) }));

  const formTotal = form.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);

  const handleCreate = () => {
    if (!form.vendorId || form.lines.every(l => !l.description)) {
      toast({ title: "Validation Error", description: "Select a vendor and add at least one item.", variant: "destructive" });
      return;
    }
    const vendor = (vendors as any[]).find(v => v.id === form.vendorId);
    createMutation.mutate({
      vendorId:     form.vendorId,
      vendorName:   vendor?.name ?? "",
      branch:       (vendors as any[]).find(v => v.id === form.vendorId)?.name ?? "",
      deliveryDate: form.deliveryDate,
      status:       "Draft",
      notes:        form.notes,
      lines:        form.lines.map(l => ({ item: l.description, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice })),
    });
  };

  const advanceStatus = (id: string) => {
    const o = (orders as PurchaseOrder[]).find(x => x.id === id);
    if (!o) return;
    const sequence: POStatus[] = ["Draft", "Pending", "Approved", "Sent", "Received"];
    const idx = sequence.indexOf(o.status as POStatus);
    const next = idx >= 0 && idx < sequence.length - 1 ? sequence[idx + 1] : o.status;
    statusMutation.mutate({ id, status: next });
  };

  const totalValue   = (orders as PurchaseOrder[]).reduce((s, o) => s + Number(o.total), 0);
  const pendingValue = (orders as PurchaseOrder[]).filter(o => ["Draft", "Approved", "Sent"].includes(o.status)).reduce((s, o) => s + Number(o.total), 0);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Purchase Order - LPO</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Procurement — July 2026</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search POs…" className="pl-9 rounded-xl" />
          </div>
          <ExcelBulkImport
            {...purchaseOrderImportDefinition(vendors, branches as string[])}
            title="Import Purchase Orders"
            description="Use one Import Group value for all lines belonging to the same purchase order."
            filename="purchase-orders-sample"
            notice="Imported purchase orders are Draft only. They are not submitted for approval, sent to a vendor, or received into stock."
            disabled={vendorsLoading || branchesLoading}
            onImport={data => api.purchaseOrders.create(data)}
            onComplete={() => queryClient.invalidateQueries({ queryKey: ["purchase-orders"] })}
          />
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 flex-1 sm:flex-none"><Plus className="w-4 h-4" /> New PO</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30"><p className="text-sm text-muted-foreground">Total POs</p><p className="text-2xl font-bold mt-1">{orders.length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60"><p className="text-sm text-muted-foreground">Received</p><p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{orders.filter(o => o.status === "Received").length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20 border-amber-200/60"><p className="text-sm text-muted-foreground">Pending Value</p><p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{fmtBHD(pendingValue)}</p></Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60"><p className="text-sm text-muted-foreground">Total Ordered Value</p><p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalValue)}</p></Card>
      </div>

      {/* Status filter */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setStatusFilter(null)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${!statusFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All ({orders.length})</button>
        {(["Draft","Pending","Approved","Sent","Received","Partially","Cancelled"] as POStatus[]).map(s => (
          <button key={s} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s} ({orders.filter(o => o.status === s).length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>PO No.</span><span>Vendor</span><span>Issued</span><span>Delivery</span><span className="text-right">Total</span><span>Status</span><span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground"><ShoppingCart className="w-12 h-12 opacity-20" /><p className="text-sm">No purchase orders found</p></div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(o => (
              <div key={o.id} onClick={() => setViewPO(o)} className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3.5 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="text-sm font-mono font-semibold text-primary">{o.poNumber}</span>
                <span className="text-sm font-medium text-foreground">{o.vendorName}</span>
                <span className="text-sm text-muted-foreground">{o.issueDate}</span>
                <span className="text-sm text-muted-foreground">{o.deliveryDate || "—"}</span>
                <span className="text-sm font-semibold font-mono text-right">{fmtBHD(o.total)}</span>
                <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${STATUS_COLORS[o.status as POStatus] ?? ""}`}>{o.status}</Badge>
                <div className="flex items-center justify-end gap-1 opacity-60 hover:opacity-100">
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={ev => { ev.stopPropagation(); setViewPO(o); }}><Eye className="w-4 h-4" /></Button>
                  {(["Draft","Approved","Sent"] as POStatus[]).includes(o.status as POStatus) && (
                    <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs px-2" onClick={ev => { ev.stopPropagation(); advanceStatus(o.id); }}>
                      {o.status === "Draft" ? "Submit →" : "Advance →"}
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {filtered.map(o => (
              <div key={`m-${o.id}`} onClick={() => setViewPO(o)} className="md:hidden px-4 py-3 cursor-pointer active:bg-muted/30 space-y-1.5">
                <div className="flex items-start justify-between">
                  <div><p className="text-sm font-mono font-semibold text-primary">{o.poNumber}</p><p className="text-xs text-muted-foreground">{o.vendorName}</p></div>
                  <Badge variant="outline" className={`text-[9px] font-semibold border ${STATUS_COLORS[o.status as POStatus] ?? ""}`}>{o.status}</Badge>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{o.issueDate}</span>
                  <span className="font-semibold text-foreground">{fmtBHD(o.total)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View PO dialog */}
      <Dialog open={!!viewPO} onOpenChange={v => !v && setViewPO(null)}>
        <DialogContent className="sm:max-w-[660px] rounded-2xl max-h-[90vh] overflow-y-auto">
          {viewPO && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-3">{viewPO.poNumber}<Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[viewPO.status as POStatus] ?? ""}`}>{viewPO.status}</Badge></DialogTitle>
                <DialogDescription>{viewPO.vendorName} · Issued {viewPO.issueDate}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-3 text-sm py-2">
                {[
                  { label: "Vendor",        value: viewPO.vendorName      },
                  { label: "Issue Date",    value: viewPO.issueDate       },
                  { label: "Delivery Date", value: viewPO.deliveryDate || "—" },
                  { label: "Total",         value: fmtBHD(viewPO.total)   },
                ].map(f => (
                  <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                    <p className="text-xs text-muted-foreground">{f.label}</p>
                    <p className="font-semibold mt-0.5">{f.value}</p>
                  </div>
                ))}
              </div>
              {/* Items */}
              <div>
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr_1fr] gap-3 px-3 py-2 bg-muted/40 rounded-t-xl text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span className="text-right">Qty</span><span>Unit</span><span className="text-right">Unit Price</span><span className="text-right">Total</span>
                </div>
                <Card className="rounded-t-none rounded-b-xl border-border/50 overflow-hidden divide-y divide-border/50">
                  {viewPO.items.map(item => (
                    <div key={item.id} className="grid grid-cols-[3fr_1fr_1fr_1fr_1fr] gap-3 px-3 py-2.5 text-sm">
                      <span className="font-medium">{item.description}</span>
                      <span className="text-right font-mono">{item.qty}</span>
                      <span className="text-muted-foreground">{item.unit}</span>
                      <span className="text-right font-mono">{fmtBHD(item.unitPrice)}</span>
                      <span className="text-right font-mono font-semibold">{fmtBHD(item.total ?? item.qty * item.unitPrice)}</span>
                    </div>
                  ))}
                  <div className="grid grid-cols-[3fr_1fr_1fr_1fr_1fr] gap-3 px-3 py-2.5 font-bold text-sm bg-muted/20">
                    <span className="col-span-4 text-right text-primary">Total</span>
                    <span className="text-right font-mono">{fmtBHD(viewPO.total)}</span>
                  </div>
                </Card>
              </div>
              {viewPO.notes && <p className="text-sm text-muted-foreground bg-muted/30 rounded-xl px-4 py-3"><span className="font-semibold">Notes: </span>{viewPO.notes}</p>}
              <DialogFooter className="gap-2 border-t pt-4">
                <Button variant="outline" onClick={() => setViewPO(null)} className="rounded-xl">Close</Button>
                {(["Draft","Approved","Sent"] as POStatus[]).includes(viewPO.status as POStatus) && (
                  <Button onClick={() => { advanceStatus(viewPO.id); setViewPO(null); }} className="rounded-xl">
                    {viewPO.status === "Draft" ? "Submit for Approval" : "Advance Status →"}
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Create PO dialog */}
      <Dialog open={createOpen} onOpenChange={v => !v && setCreateOpen(false)}>
        <DialogContent className="sm:max-w-[680px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Purchase Order - LPO</DialogTitle><DialogDescription>Create a purchase order for a vendor.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2"><Label>Vendor *</Label>
                <select value={form.vendorId} onChange={e => setForm(p => ({ ...p, vendorId: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {(vendors as any[]).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Expected Delivery</Label><Input type="date" value={form.deliveryDate} onChange={e => setForm(p => ({ ...p, deliveryDate: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Notes</Label><Input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional notes…" className="rounded-xl" /></div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <Label>Order Lines</Label>
                <Button variant="ghost" size="sm" onClick={addLine} className="text-xs rounded-lg">+ Add Line</Button>
              </div>
              <div className="space-y-2">
                {form.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[2.5fr_0.8fr_0.8fr_1fr_0.4fr] gap-2 items-end">
                    <div className="space-y-1"><Label className="text-xs">Description</Label><Input value={l.description} onChange={e => updateLine(i, "description", e.target.value)} placeholder="Item name" className="rounded-xl text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">Qty</Label><Input type="number" min="1" value={l.qty} onChange={e => updateLine(i, "qty", Number(e.target.value))} className="rounded-xl text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">Unit</Label><Input value={l.unit} onChange={e => updateLine(i, "unit", e.target.value)} placeholder="kg" className="rounded-xl text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">Unit Price</Label><Input type="number" min="0" step="0.001" value={l.unitPrice} onChange={e => updateLine(i, "unitPrice", Number(e.target.value))} className="rounded-xl text-sm" /></div>
                    <Button variant="ghost" size="icon" onClick={() => removeLine(i)} className="h-9 w-9 text-red-500 rounded-xl">×</Button>
                  </div>
                ))}
              </div>
              {form.lines.length > 0 && <p className="text-sm font-semibold text-right mt-3 text-primary">Total: {fmtBHD(formTotal)}</p>}
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} className="rounded-xl bg-primary hover:bg-primary/90">Create PO</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
