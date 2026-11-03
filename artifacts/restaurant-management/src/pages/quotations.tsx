import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Search, Plus, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const STATUS_COLORS: Record<string, string> = {
  Accepted: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
  Pending:  "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  Rejected: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
  Draft:    "bg-muted text-muted-foreground border-border",
};

const ALL_STATUSES = ["Accepted", "Pending", "Rejected", "Draft"];

export default function Quotations() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ customer: "", subject: "", amount: "" });
  const [selected, setSelected] = useState<any | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  const { data: quotations = [], isLoading, isError } = useQuery({
    queryKey: ["quotations"],
    queryFn: api.quotations.list,
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.quotations.create(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["quotations"] }); setCreateOpen(false); setForm({ customer: "", subject: "", amount: "" }); },
    onError: (error: Error) => toast({ title: "Quotation not saved", description: error.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.quotations.updateStatus(id, status),
    onSuccess: (saved) => {
      setSelected((previous: any) => previous?.id === saved.id ? { ...previous, ...saved } : previous);
      qc.invalidateQueries({ queryKey: ["quotations"] });
    },
    onError: (error: Error) => toast({ title: "Status not changed", description: error.message, variant: "destructive" }),
  });
  const amount = Number(form.amount);
  const validAmount = form.amount.trim() !== "" && Number.isFinite(amount) && amount >= 0 &&
    amount <= 999_999_999.999 && Number(amount.toFixed(3)) === amount;

  const filtered = quotations.filter((q: any) => {
    const matchSearch = q.no.toLowerCase().includes(search.toLowerCase()) ||
      q.customer.toLowerCase().includes(search.toLowerCase()) ||
      q.subject.toLowerCase().includes(search.toLowerCase());
    return matchSearch && (!statusFilter || q.status === statusFilter);
  });

  const counts = {
    accepted: quotations.filter((q: any) => q.status === "Accepted").length,
    pending:  quotations.filter((q: any) => q.status === "Pending").length,
    rejected: quotations.filter((q: any) => q.status === "Rejected").length,
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Quotations</h1>
          <p className="text-muted-foreground text-sm mt-0.5">{quotations.length} total quotations</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search quotations…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="gap-2 rounded-xl shrink-0">
            <Plus className="w-4 h-4" /> New Quotation
          </Button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Accepted", count: counts.accepted, color: "text-emerald-600" },
          { label: "Pending",  count: counts.pending,  color: "text-amber-600"   },
          { label: "Rejected", count: counts.rejected, color: "text-red-600"     },
        ].map(c => (
          <Card key={c.label} className="p-4 rounded-2xl border-border/50 shadow-sm">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider mb-1">{c.label}</p>
            <p className={`text-3xl font-bold ${c.color}`}>{c.count}</p>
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

      {/* List */}
      {isError ? <div role="alert" className="py-8 text-destructive">Quotations could not be loaded. Please retry.</div> : isLoading ? (
        <div className="py-16 text-center text-muted-foreground">Loading quotations…</div>
      ) : (
        <div className="space-y-3">
          {filtered.map((q: any) => (
            <Card key={q.id} onClick={() => setSelected(q)}
              className="p-4 rounded-2xl border-border/50 shadow-sm cursor-pointer hover:border-primary/30 hover:shadow-md transition-all">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{q.no}</span>
                    <Badge variant="outline" className={`text-[10px] font-semibold border rounded-full px-2 ${STATUS_COLORS[q.status] ?? ""}`}>{q.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{q.customer} · {q.subject}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-sm text-foreground">BHD {Number(q.amount).toFixed(3)}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{q.date}</p>
                </div>
              </div>
            </Card>
          ))}
          {filtered.length === 0 && <div className="py-16 text-center text-muted-foreground">No quotations found</div>}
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
                <div><p className="text-xs text-muted-foreground mb-0.5">Date</p><p className="font-medium">{selected.date}</p></div>
                <div className="col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Subject</p><p className="font-medium">{selected.subject}</p></div>
                <div className="col-span-2"><p className="text-xs text-muted-foreground mb-0.5">Amount</p><p className="text-xl font-bold text-primary">BHD {Number(selected.amount).toFixed(3)}</p></div>
              </div>
              <div className="border-t border-border pt-4 space-y-2">
                <Label className="text-sm font-semibold">Change Status</Label>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_STATUSES.map(s => (
                    <button key={s}
                      disabled={statusMutation.isPending || selected.status === s}
                      onClick={() => statusMutation.mutate({ id: selected.id, status: s })}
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
          <DialogHeader><DialogTitle>Create Quotation</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="quotation-customer">Customer Name</Label>
              <Input id="quotation-customer" maxLength={200} placeholder="e.g. Al Rashid Group" value={form.customer} onChange={e => setForm(p => ({ ...p, customer: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quotation-subject">Subject</Label>
              <Input id="quotation-subject" maxLength={500} placeholder="e.g. Corporate Catering — July" value={form.subject} onChange={e => setForm(p => ({ ...p, subject: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quotation-amount">Amount (BHD)</Label>
              <Input id="quotation-amount" type="number" min="0" max="999999999.999" step="0.001" placeholder="0.000" value={form.amount} onChange={e => setForm(p => ({ ...p, amount: e.target.value }))} className="rounded-xl" />
              <p className="text-xs text-muted-foreground">Use up to three decimal places. Enter 0 for a no-charge quotation.</p>
              {form.amount !== "" && !validAmount && <p role="alert" className="text-xs text-destructive">Enter a non-negative amount with at most three decimal places.</p>}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button disabled={!form.customer.trim() || !form.subject.trim() || !validAmount || createMutation.isPending}
              onClick={() => createMutation.mutate({ customer: form.customer.trim(), subject: form.subject.trim(), amount })}
              className="rounded-xl bg-primary hover:bg-primary/90">
              {createMutation.isPending ? "Creating…" : "Create Quotation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
