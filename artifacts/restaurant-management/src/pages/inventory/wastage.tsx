import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, Trash2, AlertTriangle } from "lucide-react";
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

const fmtBHD = (v: number) => `BHD ${v.toFixed(3)}`;
const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

type WastageReason = "Expired" | "Damaged" | "Over-production" | "Spillage" | "Quality Reject";
interface WastageEntry {
  id: string; no: string; date: string; branch: string; item: string;
  qty: number; unit: string; unitCost: number; reason: WastageReason; approvedBy: string;
}

const BRANCHES = ["Manama Branch","Seef Branch","Riffa Branch","Muharraq Branch","Hoora Branch","Zallaq Branch","Isa Town Branch","Central Kitchen"];
const REASONS: WastageReason[] = ["Expired","Damaged","Over-production","Spillage","Quality Reject"];
const UNITS = ["kg","pcs","ltr","portion"];

const REASON_COLORS: Record<WastageReason, string> = {
  Expired: "bg-red-100 text-red-700 border-red-200",
  Damaged: "bg-orange-100 text-orange-700 border-orange-200",
  "Over-production": "bg-amber-100 text-amber-700 border-amber-200",
  Spillage: "bg-blue-100 text-blue-700 border-blue-200",
  "Quality Reject": "bg-purple-100 text-purple-700 border-purple-200",
};

export default function Wastage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState<WastageReason | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ branch: BRANCHES[0], item: "", qty: "", unit: "kg", unitCost: "", reason: "Expired" as WastageReason, approvedBy: "", date: "" });

  const { data: entries = [], isLoading } = useQuery<WastageEntry[]>({
    queryKey: ["wastage"],
    queryFn: () => api.wastage.list(),
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.wastage.create(data),
    onSuccess: (newEntry) => {
      qc.invalidateQueries({ queryKey: ["wastage"] });
      setCreateOpen(false);
      setForm({ branch: BRANCHES[0], item: "", qty: "", unit: "kg", unitCost: "", reason: "Expired", approvedBy: "", date: "" });
      toast({ title: "Wastage Logged", description: `${newEntry.no} recorded.` });
    },
  });

  const filtered = entries.filter(e => {
    const q = search.toLowerCase();
    return (e.no.toLowerCase().includes(q) || e.item.toLowerCase().includes(q) || e.branch.toLowerCase().includes(q)) && (!reasonFilter || e.reason === reasonFilter);
  });

  const totalLoss = entries.reduce((s, e) => s + Number(e.qty) * Number(e.unitCost), 0);

  const handleCreate = () => {
    const qty = parseFloat(form.qty);
    const unitCost = parseFloat(form.unitCost);
    if (!form.item || isNaN(qty) || qty <= 0 || isNaN(unitCost) || unitCost < 0) {
      toast({ title: "Validation Error", description: "Item, quantity, and unit cost are required.", variant: "destructive" }); return;
    }
    createMutation.mutate({ branch: form.branch, item: form.item, qty, unit: form.unit, unit_cost: unitCost, reason: form.reason, approved_by: form.approvedBy, date: form.date || undefined });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Wastage Management</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Log and monitor stock losses across all branches</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search wastage…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 shrink-0"><Plus className="w-4 h-4" /> Log Wastage</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20 border-red-200/60 col-span-2">
          <p className="text-sm text-muted-foreground">Total Wastage Cost (MTD)</p>
          <p className="text-3xl font-bold text-red-600 mt-1">{fmtBHD(totalLoss)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30 border-border/60">
          <p className="text-sm text-muted-foreground">Total Entries</p>
          <p className="text-2xl font-bold mt-1">{entries.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30 border-border/60">
          <p className="text-sm text-muted-foreground">Avg Loss / Entry</p>
          <p className="text-2xl font-bold mt-1">{fmtBHD(totalLoss / (entries.length || 1))}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {([null, ...REASONS] as (WastageReason | null)[]).map(r => (
          <button key={r ?? "all"} onClick={() => setReasonFilter(r)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${reasonFilter === r ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {r ?? "All"} ({r ? entries.filter(e => e.reason === r).length : entries.length})
          </button>
        ))}
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1fr_1.5fr_1.5fr_1fr_1fr_1fr_1fr] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Entry No</span><span>Item</span><span>Branch</span><span>Date</span><span>Qty</span><span>Reason</span><span className="text-right">Loss Value</span>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading wastage entries…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <Trash2 className="w-12 h-12 opacity-20" /><p className="text-sm">No wastage entries found.</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(e => (
              <div key={e.id} className="grid md:grid-cols-[1fr_1.5fr_1.5fr_1fr_1fr_1fr_1fr] gap-4 px-4 md:px-6 py-4 items-center hover:bg-muted/20 transition-colors">
                <span className="font-semibold text-primary text-sm">{e.no}</span>
                <span className="text-sm font-medium">{e.item}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{e.branch}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{fmtDate(e.date)}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{Number(e.qty)} {e.unit}</span>
                <span className="hidden md:block"><Badge variant="outline" className={`text-xs border ${REASON_COLORS[e.reason]}`}>{e.reason}</Badge></span>
                <span className="text-sm font-bold text-red-600 text-right">{fmtBHD(Number(e.qty) * Number(e.unitCost))}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl">
          <DialogHeader>
            <DialogTitle>Log Wastage Entry</DialogTitle>
            <DialogDescription>Record a stock loss. Accounting entry: Dr Wastage Expense / Cr Inventory.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <Label>Item Name *</Label>
                <Input value={form.item} onChange={e => setForm(p => ({ ...p, item: e.target.value }))} placeholder="e.g. Chicken Breast" className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Branch</Label>
                <select value={form.branch} onChange={e => setForm(p => ({ ...p, branch: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {BRANCHES.map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Quantity *</Label>
                <Input type="number" min="0" step="0.001" value={form.qty} onChange={e => setForm(p => ({ ...p, qty: e.target.value }))} placeholder="0.000" className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Unit</Label>
                <select value={form.unit} onChange={e => setForm(p => ({ ...p, unit: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {UNITS.map(u => <option key={u}>{u}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label>Unit Cost (BHD) *</Label>
                <Input type="number" min="0" step="0.001" value={form.unitCost} onChange={e => setForm(p => ({ ...p, unitCost: e.target.value }))} placeholder="0.000" className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Reason</Label>
                <select value={form.reason} onChange={e => setForm(p => ({ ...p, reason: e.target.value as WastageReason }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {REASONS.map(r => <option key={r}>{r}</option>)}
                </select>
              </div>
              <div className="space-y-2 col-span-2">
                <Label>Approved By</Label>
                <Input value={form.approvedBy} onChange={e => setForm(p => ({ ...p, approvedBy: e.target.value }))} placeholder="Manager name" className="rounded-xl" />
              </div>
            </div>
            {form.qty && form.unitCost && (
              <div className="bg-red-50 dark:bg-red-900/20 rounded-xl p-3 flex items-center gap-2 text-sm text-red-700 dark:text-red-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Loss value: <strong>{fmtBHD(parseFloat(form.qty || "0") * parseFloat(form.unitCost || "0"))}</strong></span>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending} className="rounded-xl bg-red-600 hover:bg-red-700 text-white">
              {createMutation.isPending ? "Saving…" : "Log Wastage"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
