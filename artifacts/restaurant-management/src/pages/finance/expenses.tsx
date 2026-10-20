import { useState } from "react";
import { Search, Plus, Receipt } from "lucide-react";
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
import { api } from "@/lib/api";
import { useQuery as useBranchQuery } from "@tanstack/react-query";

type ExpenseCategory = "Rent"|"Utilities"|"Maintenance"|"Marketing"|"Insurance"|"Professional Fees"|"Miscellaneous";
const CATEGORIES: ExpenseCategory[] = ["Rent","Utilities","Maintenance","Marketing","Insurance","Professional Fees","Miscellaneous"];
const METHODS = ["Bank Transfer","Cheque","Cash"] as const;
const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const CAT_COLORS: Record<string, string> = {
  Rent:               "bg-indigo-100 text-indigo-700 border-indigo-200",
  Utilities:          "bg-blue-100 text-blue-700 border-blue-200",
  Maintenance:        "bg-amber-100 text-amber-700 border-amber-200",
  Marketing:          "bg-pink-100 text-pink-700 border-pink-200",
  Insurance:          "bg-purple-100 text-purple-700 border-purple-200",
  "Professional Fees":"bg-slate-100 text-slate-700 border-slate-200",
  Miscellaneous:      "bg-gray-100 text-gray-700 border-gray-200",
};
const APPROVAL_COLORS: Record<string, string> = {
  Pending: "bg-amber-100 text-amber-700 border-amber-200",
  Approved: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Rejected: "bg-red-100 text-red-700 border-red-200",
  Returned: "bg-blue-100 text-blue-700 border-blue-200",
};

export default function Expenses() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch]         = useState("");
  const [catFilter, setCatFilter]   = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<any>({ category: "Rent", method: "Bank Transfer", branch: "Head Office" });

  const { data: expenses, isLoading, isError } = useQuery({ queryKey: ["expenses"], queryFn: api.expenses.list });
  const { data: branches = [] } = useBranchQuery({ queryKey: ["branches"], queryFn: api.config.branches });

  const createMutation = useMutation({
    mutationFn: api.expenses.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      toast({ title: "Expense Submitted", description: "The expense is awaiting approval." });
      setCreateOpen(false);
      setForm({ category: "Rent", method: "Bank Transfer", branch: "Head Office" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const items: any[] = Array.isArray(expenses) ? expenses : [];
  const filtered = items.filter(e => {
    const q = search.toLowerCase();
    const matchQ = (e.description||"").toLowerCase().includes(q) || (e.supplier||"").toLowerCase().includes(q) || (e.no||"").toLowerCase().includes(q);
    return matchQ && (!catFilter || e.category === catFilter);
  });

  const totalByCategory = (cat: string) =>
    items.filter(e => e.category === cat).reduce((s: number, e: any) => s + Number(e.amount), 0);
  const grandTotal = items.reduce((s: number, e: any) => s + Number(e.amount), 0);

  const handleSave = () => {
    if (!form.description || !form.amount || !form.supplier) {
      toast({ title: "Validation Error", description: "Description, amount, and supplier are required.", variant: "destructive" });
      return;
    }
    createMutation.mutate({ ...form, amount: Number(form.amount), date: form.date || new Date().toISOString().slice(0,10) });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Expenses</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Operational expense tracking</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search expenses…" className="pl-9 w-full rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 flex-1 sm:flex-none">
            <Plus className="w-4 h-4" /> Add Expense
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Expenses</p>
          <p className="text-xl font-bold mt-1">{fmtBHD(grandTotal)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-indigo-50 dark:bg-indigo-900/20">
          <p className="text-sm text-muted-foreground">Rent</p>
          <p className="text-xl font-bold text-indigo-700 dark:text-indigo-400 mt-1">{fmtBHD(totalByCategory("Rent"))}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
          <p className="text-sm text-muted-foreground">Utilities</p>
          <p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalByCategory("Utilities"))}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-pink-50 dark:bg-pink-900/20">
          <p className="text-sm text-muted-foreground">Marketing</p>
          <p className="text-xl font-bold text-pink-700 dark:text-pink-400 mt-1">{fmtBHD(totalByCategory("Marketing"))}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={catFilter === null ? "default" : "outline"} onClick={() => setCatFilter(null)} className="rounded-full">All ({items.length})</Button>
        {CATEGORIES.map(c => (
          <Button key={c} size="sm" variant={catFilter === c ? "default" : "outline"} onClick={() => setCatFilter(c === catFilter ? null : c)} className="rounded-full">
            {c} ({items.filter((e:any) => e.category===c).length})
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading expenses…</div>
      ) : isError && expenses === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load expenses. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Expense No","Category","Description","Supplier","Branch","Date","Method","Amount","Approval"].map(h => (
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length === 0 ? (
                  <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No expenses found</td></tr>
                ) : filtered.map((e: any) => (
                  <tr key={e.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{e.no}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-xs ${CAT_COLORS[e.category] || ""}`}>{e.category}</Badge>
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate">{e.description}</td>
                    <td className="px-4 py-3">{e.supplier}</td>
                    <td className="px-4 py-3">{e.branch}</td>
                    <td className="px-4 py-3 text-muted-foreground">{e.date}</td>
                    <td className="px-4 py-3 text-muted-foreground">{e.method}</td>
                    <td className="px-4 py-3 font-semibold">{fmtBHD(Number(e.amount))}</td>
                    <td className="px-4 py-3"><Badge variant="outline" className={`text-xs ${APPROVAL_COLORS[e.approvalStatus] ?? ""}`}>{e.approvalStatus ?? "Approved"}</Badge></td>
                  </tr>
                ))}
              </tbody>
              {filtered.length > 0 && (
                <tfoot className="bg-muted/20 border-t">
                  <tr>
                    <td colSpan={7} className="px-4 py-3 font-semibold text-right">Total</td>
                    <td className="px-4 py-3 font-bold">{fmtBHD(filtered.reduce((s:number,e:any)=>s+Number(e.amount),0))}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}
      {isError && expenses !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh expenses. Showing the last loaded data.</p>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Receipt className="w-5 h-5"/>Add Expense</DialogTitle>
            <DialogDescription>Record a new operational expense.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.category} onChange={e => setForm((f:any)=>({...f,category:e.target.value}))}>
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e => setForm((f:any)=>({...f,branch:e.target.value}))}>
                {branches.map(b => <option key={b}>{b}</option>)}
              </select>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Description *</Label>
              <Input value={form.description||""} onChange={e => setForm((f:any)=>({...f,description:e.target.value}))} placeholder="What was this expense for?" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Supplier *</Label>
              <Input value={form.supplier||""} onChange={e => setForm((f:any)=>({...f,supplier:e.target.value}))} placeholder="Supplier name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Amount (BHD) *</Label>
              <Input type="number" step="0.001" value={form.amount||""} onChange={e => setForm((f:any)=>({...f,amount:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" value={form.date||""} onChange={e => setForm((f:any)=>({...f,date:e.target.value}))} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Payment Method</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.method} onChange={e => setForm((f:any)=>({...f,method:e.target.value}))}>
                {METHODS.map(m => <option key={m}>{m}</option>)}
              </select>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Reference No</Label>
              <Input value={form.reference||""} onChange={e => setForm((f:any)=>({...f,reference:e.target.value}))} placeholder="Invoice/receipt number" className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending} className="rounded-xl">
              {createMutation.isPending ? "Submitting…" : "Submit Expense"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
