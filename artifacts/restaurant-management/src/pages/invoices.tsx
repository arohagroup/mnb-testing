import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Search, Plus, FileText, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

type InvoiceStatus = "Paid" | "Unpaid" | "Overdue" | "Draft" | "Credited";

const STATUS_COLORS: Record<string, string> = {
  Paid:    "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
  Unpaid:  "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  Overdue: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
  Draft:   "bg-muted text-muted-foreground border-border",
  Credited: "bg-violet-100 text-violet-700 border-violet-200",
};

const ALL_STATUSES = ["Paid", "Unpaid", "Overdue", "Draft", "Credited"];

function fmtDate(d: string) {
  if (!d) return "—";
  try { return new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }); }
  catch { return d; }
}

export default function Invoices() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ customer: "", type: "Sales", dueDate: "", amount: "" });
  const [selected, setSelected] = useState<any | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  const { data: rawInvoices = [], isLoading } = useQuery({
    queryKey: ["front-invoices"],
    queryFn: api.invoices.list,
  });

  // Normalise to front-invoices shape
  const invoices = rawInvoices.map((inv: any) => ({
    id: inv.id,
    no: inv.invoiceNumber ?? inv.no ?? `INV-${inv.id}`,
    type: inv.type ?? "Sales",
    status: inv.status ?? "Draft",
    customer: inv.customerName ?? inv.customer ?? "—",
    issueDate: fmtDate(inv.invoiceDate ?? inv.issueDate ?? inv.date),
    dueDate:   fmtDate(inv.dueDate),
    amount: Number(inv.totalAmount ?? inv.amount ?? 0),
  }));

  const createMutation = useMutation({
    mutationFn: (data: any) => api.invoices.create(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["front-invoices"] }); setCreateOpen(false); setForm({ customer: "", type: "Sales", dueDate: "", amount: "" }); },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.invoices.updateStatus(id, status),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["front-invoices"] }); },
  });

  const filtered = invoices.filter(inv => {
    const matchSearch = inv.no.toLowerCase().includes(search.toLowerCase()) ||
      inv.customer.toLowerCase().includes(search.toLowerCase()) ||
      inv.type.toLowerCase().includes(search.toLowerCase());
    return matchSearch && (!statusFilter || inv.status === statusFilter);
  });

  const totals = {
    paid:    invoices.filter(i => i.status === "Paid").reduce((s, i) => s + i.amount, 0),
    unpaid:  invoices.filter(i => i.status === "Unpaid").reduce((s, i) => s + i.amount, 0),
    overdue: invoices.filter(i => i.status === "Overdue").reduce((s, i) => s + i.amount, 0),
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Invoices</h1>
          <p className="text-muted-foreground text-sm mt-0.5">{invoices.length} total invoices</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search invoices…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="gap-2 rounded-xl shrink-0">
            <Plus className="w-4 h-4" /> New Invoice
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Paid",    value: totals.paid,    color: "text-emerald-600" },
          { label: "Unpaid",  value: totals.unpaid,  color: "text-amber-600"   },
          { label: "Overdue", value: totals.overdue, color: "text-red-600"     },
        ].map(c => (
          <Card key={c.label} className="p-4 rounded-2xl border-border/50 shadow-sm">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider mb-1">{c.label}</p>
            <p className={`text-2xl font-bold ${c.color}`}>BHD {c.value.toFixed(3)}</p>
          </Card>
        ))}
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

      {/* Invoice list */}
      {isLoading ? (
        <div className="py-16 text-center text-muted-foreground">Loading invoices…</div>
      ) : (
        <div className="space-y-3">
          {filtered.map(inv => (
            <Card key={inv.id} onClick={() => setSelected(inv)}
              className="p-4 rounded-2xl border-border/50 shadow-sm cursor-pointer hover:border-primary/30 hover:shadow-md transition-all">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{inv.no}</span>
                    <Badge variant="outline" className={`text-[10px] font-semibold border rounded-full px-2 ${STATUS_COLORS[inv.status] ?? ""}`}>{inv.status}</Badge>
                    <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{inv.type}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{inv.customer}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-sm text-foreground">BHD {inv.amount.toFixed(3)}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">Due {inv.dueDate}</p>
                </div>
              </div>
            </Card>
          ))}
          {filtered.length === 0 && (
            <div className="py-16 text-center text-muted-foreground">No invoices found</div>
          )}
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={!!selected} onOpenChange={v => !v && setSelected(null)}>
        <DialogContent className="sm:max-w-[420px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span>{selected?.no}</span>
              <Badge variant="outline" className={`text-xs font-semibold border ${selected ? STATUS_COLORS[selected.status] ?? "" : ""}`}>{selected?.status}</Badge>
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 py-1">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-xs text-muted-foreground mb-0.5">Customer</p><p className="font-medium">{selected.customer}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Type</p><p className="font-medium">{selected.type}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Issue Date</p><p className="font-medium">{selected.issueDate}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Due Date</p><p className="font-medium">{selected.dueDate}</p></div>
                <div className="col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Amount</p><p className="text-xl font-bold text-primary">BHD {selected.amount.toFixed(3)}</p></div>
              </div>
              <div className="border-t border-border pt-4 space-y-2">
                <Label className="text-sm font-semibold">Change Status</Label>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_STATUSES.map(s => (
                    <button key={s}
                      onClick={() => { statusMutation.mutate({ id: selected.id, status: s }); setSelected((p: any) => p ? { ...p, status: s } : null); }}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all ${selected.status === s ? `${STATUS_COLORS[s]} border-current scale-[1.02]` : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"}`}>
                      {selected.status === s && <div className="w-1.5 h-1.5 rounded-full bg-current" />}
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setSelected(null)} className="rounded-xl">Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[440px] rounded-2xl">
          <DialogHeader><DialogTitle>Create Invoice</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Customer Name</Label>
              <Input placeholder="e.g. Al Rashid Group" value={form.customer} onChange={e => setForm(p => ({ ...p, customer: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label>Type</Label>
              <select value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value }))}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                <option>Sales</option><option>Service</option><option>Catering</option><option>Event</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label>Amount (BHD)</Label>
              <Input type="number" placeholder="0.000" value={form.amount} onChange={e => setForm(p => ({ ...p, amount: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label>Due Date</Label>
              <Input type="date" value={form.dueDate} onChange={e => setForm(p => ({ ...p, dueDate: e.target.value }))} className="rounded-xl" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button disabled={!form.customer.trim() || !form.amount || createMutation.isPending}
              onClick={() => createMutation.mutate({ customerName: form.customer, type: form.type, dueDate: form.dueDate, totalAmount: parseFloat(form.amount) })}
              className="rounded-xl bg-primary hover:bg-primary/90">
              {createMutation.isPending ? "Creating…" : "Create Invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
