import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import SalesReturnRefundDialog from "@/components/sales-return-refund-dialog";
import { Search, Plus, RotateCcw, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { LOCATION_NAMES, useLocationContext } from "@/context/location-context";

const fmtBHD = (v: number) => `BHD ${v.toFixed(3)}`;

type ReturnStatus = "Pending" | "Approved" | "Refunded" | "Rejected";
type ReturnReason = "Wrong Order" | "Poor Quality" | "Duplicate Charge" | "Customer Dissatisfied" | "Other";

const STATUS_COLORS: Record<string, string> = {
  Pending:  "bg-amber-100 text-amber-700 border-amber-200",
  Approved: "bg-blue-100 text-blue-700 border-blue-200",
  Refunded: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Rejected: "bg-red-100 text-red-700 border-red-200",
};

const REASONS: ReturnReason[] = ["Wrong Order", "Poor Quality", "Duplicate Charge", "Customer Dissatisfied", "Other"];
const ALL_STATUSES: ReturnStatus[] = ["Pending", "Approved", "Refunded", "Rejected"];

export default function SalesReturns() {
  const { selectedLocation } = useLocationContext();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ReturnStatus | null>(null);
  const [viewReturn, setViewReturn] = useState<any | null>(null);
  const [refundReturnId, setRefundReturnId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<{
    invoiceRef: string; customer: string; branch: string;
    reason: ReturnReason; date: string; notes: string;
    lines: { item: string; qty: number; unitPrice: number }[];
  }>({
    invoiceRef: "", customer: "", branch: selectedLocation === "all" ? "" : selectedLocation,
    reason: "Wrong Order", date: "", notes: "",
    lines: [{ item: "", qty: 1, unitPrice: 0 }],
  });

  const { data: returns = [], isLoading } = useQuery({
    queryKey: ["sales-returns"],
    queryFn: api.salesReturns.list,
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.salesReturns.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales-returns"] });
      setCreateOpen(false);
      setForm({ invoiceRef: "", customer: "", branch: selectedLocation === "all" ? "" : selectedLocation, reason: "Wrong Order", date: "", notes: "", lines: [{ item: "", qty: 1, unitPrice: 0 }] });
      toast({ title: "Return Created", description: "Sales return submitted successfully." });
    },
    onError: (error: Error) => toast({ title: "Return not created", description: error.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.salesReturns.updateStatus(id, status),
    onSuccess: () => { qc.invalidateQueries(); setViewReturn(null); },
    onError: (error: Error) => toast({ title: "Return could not be updated", description: error.message, variant: "destructive" }),
  });

  const returnTotal = (r: any) => (r.lines ?? []).reduce((s: number, l: any) => s + l.qty * l.unitPrice, 0);

  const addLine = () => setForm(p => ({ ...p, lines: [...p.lines, { item: "", qty: 1, unitPrice: 0 }] }));
  const updateLine = (i: number, f: any) => setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, ...f } : l) }));

  useEffect(() => {
    if (selectedLocation !== "all") {
      setForm(previous => ({ ...previous, branch: selectedLocation }));
      setViewReturn((previous: any) => previous && previous.branch !== selectedLocation ? null : previous);
      setRefundReturnId(null);
    }
  }, [selectedLocation]);
  const scopedReturns = returns.filter((row: any) => selectedLocation === "all" || row.branch === selectedLocation);
  const filtered = scopedReturns.filter((r: any) => {
    const q = search.toLowerCase();
    return (r.no.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q) || (r.invoiceRef || r.invoice_ref || "").toLowerCase().includes(q))
      && (!statusFilter || r.status === statusFilter);
  });

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Sales Returns</h1>
          <p className="text-muted-foreground text-sm mt-0.5">{scopedReturns.length} total returns</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search returns…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => {
            setForm({ invoiceRef: "", customer: "", branch: selectedLocation === "all" ? "" : selectedLocation,
              reason: "Wrong Order", date: "", notes: "", lines: [{ item: "", qty: 1, unitPrice: 0 }] });
            setCreateOpen(true);
          }} className="gap-2 rounded-xl shrink-0">
            <Plus className="w-4 h-4" /> New Return
          </Button>
        </div>
      </div>

      {/* Status filter */}
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => setStatusFilter(null)}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${!statusFilter ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:border-primary/40"}`}>
          All
        </button>
        {ALL_STATUSES.map(s => (
          <button key={s} onClick={() => setStatusFilter(s === statusFilter ? null : s)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${statusFilter === s ? `${STATUS_COLORS[s]} border-current` : "border-border text-muted-foreground hover:border-primary/40"}`}>
            {s}
          </button>
        ))}
      </div>

      {/* List */}
      {isLoading ? (
        <div className="py-16 text-center text-muted-foreground">Loading returns…</div>
      ) : (
        <div className="space-y-3">
          {filtered.map((r: any) => (
            <Card key={r.id} onClick={() => setViewReturn(r)}
              className="p-4 rounded-2xl border-border/50 shadow-sm cursor-pointer hover:border-primary/30 hover:shadow-md transition-all">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5 text-orange-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">{r.no}</span>
                    <Badge variant="outline" className={`text-[10px] font-semibold border rounded-full px-2 ${STATUS_COLORS[r.status] ?? ""}`}>{r.status}</Badge>
                    <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{r.reason}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{r.customer} · {r.branch} · ref {r.invoiceRef}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-sm text-foreground">{fmtBHD(returnTotal(r))}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{r.date}</p>
                </div>
              </div>
            </Card>
          ))}
          {filtered.length === 0 && <div className="py-16 text-center text-muted-foreground">No returns found</div>}
        </div>
      )}

      {/* View dialog */}
      <Dialog open={!!viewReturn} onOpenChange={v => !v && setViewReturn(null)}>
        <DialogContent className="sm:max-w-[480px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {viewReturn?.no}
              <Badge variant="outline" className={`text-xs font-semibold border ${STATUS_COLORS[viewReturn?.status] ?? ""}`}>{viewReturn?.status}</Badge>
            </DialogTitle>
            <DialogDescription>{viewReturn?.customer} · {viewReturn?.branch}</DialogDescription>
          </DialogHeader>
          {viewReturn && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-xs text-muted-foreground mb-0.5">Invoice / POS receipt reference</p><p className="font-medium">{viewReturn.invoiceRef}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Date</p><p className="font-medium">{viewReturn.date}</p></div>
                <div className="col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Reason</p><p className="font-medium">{viewReturn.reason}</p></div>
                {viewReturn.notes && <div className="col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Notes</p><p className="text-sm text-muted-foreground">{viewReturn.notes}</p></div>}
              </div>
              {viewReturn.lines?.length > 0 && (
                <Card className="rounded-xl overflow-hidden border-border/50">
                  <div className="grid grid-cols-[3fr_1fr_1.5fr] gap-2 px-3 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    <span>Item</span><span>Qty</span><span>Unit Price</span>
                  </div>
                  {viewReturn.lines.map((l: any, i: number) => (
                    <div key={i} className="grid grid-cols-[3fr_1fr_1.5fr] gap-2 px-3 py-2 border-t border-border/50 text-sm">
                      <span className="font-medium">{l.item}</span>
                      <span>{l.qty}</span>
                      <span>{fmtBHD(l.unitPrice)}</span>
                    </div>
                  ))}
                  <div className="px-3 py-2 border-t border-border/50 flex justify-between font-bold text-sm">
                    <span>Total</span><span>{fmtBHD(returnTotal(viewReturn))}</span>
                  </div>
                </Card>
              )}
              <div className="border-t border-border pt-3">
                <Label className="text-sm font-semibold mb-2 block">Update Status</Label>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_STATUSES.filter(s => s !== "Refunded").map(s => (
                    <button key={s} disabled={statusMutation.isPending}
                      onClick={() => statusMutation.mutate({ id: viewReturn.id, status: s })}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all disabled:opacity-60 ${viewReturn.status === s ? `${STATUS_COLORS[s]} border-current scale-[1.02]` : "border-border text-muted-foreground hover:border-primary/40"}`}>
                      {viewReturn.status === s && <div className="w-1.5 h-1.5 rounded-full bg-current" />}
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {viewReturn?.creditPostingStatus && <p className="text-sm" role="status">
            Credit accounting: {viewReturn.creditPostingStatus}. {viewReturn.creditPostingReason}
          </p>}
          <p className="text-xs text-muted-foreground">Approving records a sales credit, not a cash payout. Full credits can post automatically; partial credits require tax review. Returned cooked food is not restocked.</p>
          <DialogFooter>
            {viewReturn?.status === "Approved" && <Button onClick={() => { setRefundReturnId(viewReturn.id); setViewReturn(null); }}>Record Refund</Button>}
            <Button variant="outline" onClick={() => setViewReturn(null)} className="rounded-xl">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {refundReturnId && <SalesReturnRefundDialog
        salesReturn={returns.find((row: any) => row.id === refundReturnId) || { id: refundReturnId }}
        onClose={() => setRefundReturnId(null)} onSuccess={() => qc.invalidateQueries()} />}
      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[600px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Sales Return</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Invoice / POS receipt reference</Label>
                <Input value={form.invoiceRef} onChange={e => setForm(p => ({ ...p, invoiceRef: e.target.value }))} placeholder="Customer invoice number or POS order number" className="rounded-xl" />
                <p className="text-xs text-muted-foreground">Use the original sale reference. For automatic full credit, enter its full total including original VAT. Partial credits stay in accounting review.</p>
              </div>
              <div className="space-y-2">
                <Label>Customer</Label>
                <Input value={form.customer} onChange={e => setForm(p => ({ ...p, customer: e.target.value }))} placeholder="Customer name" className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sales-return-branch">Branch</Label>
                <select id="sales-return-branch" value={form.branch} disabled={selectedLocation !== "all"} onChange={e => setForm(p => ({ ...p, branch: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">Select the original sale's branch…</option>
                  {LOCATION_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Return Reason</Label>
                <select value={form.reason} onChange={e => setForm(p => ({ ...p, reason: e.target.value as ReturnReason }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {REASONS.map(r => <option key={r}>{r}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Notes</Label>
                <Input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Details…" className="rounded-xl" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Return Items</Label>
                <Button variant="outline" size="sm" onClick={addLine} className="rounded-lg text-xs h-7">+ Add</Button>
              </div>
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="grid grid-cols-[3fr_1fr_1.5fr] gap-2 px-3 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span>Qty</span><span>Unit Price</span>
                </div>
                {form.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[3fr_1fr_1.5fr] gap-2 px-3 py-2 border-t border-border/50 items-center">
                    <Input value={l.item} onChange={e => updateLine(i, { item: e.target.value })} placeholder="Item name" className="rounded-lg text-sm h-8" />
                    <Input type="number" min="1" value={l.qty} onChange={e => updateLine(i, { qty: Number(e.target.value) })} className="rounded-lg text-sm h-8" />
                    <Input type="number" min="0" step="0.001" value={l.unitPrice} onChange={e => updateLine(i, { unitPrice: Number(e.target.value) })} className="rounded-lg text-sm h-8" />
                  </div>
                ))}
              </Card>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button disabled={!form.invoiceRef.trim() || !form.customer.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate(form)}
              className="rounded-xl">
              {createMutation.isPending ? "Submitting…" : "Create Return"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
