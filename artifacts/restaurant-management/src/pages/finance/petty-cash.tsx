import { useState } from "react";
import { Search, Plus, FileText, Wallet } from "lucide-react";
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
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

const CATEGORIES = ["Fuel","Repairs","Cleaning","Office Supplies","Miscellaneous"];
const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const CAT_COLORS: Record<string, string> = {
  Fuel: "bg-blue-100 text-blue-700 border-blue-200",
  Repairs: "bg-amber-100 text-amber-700 border-amber-200",
  Cleaning: "bg-emerald-100 text-emerald-700 border-emerald-200",
  "Office Supplies": "bg-purple-100 text-purple-700 border-purple-200",
  Miscellaneous: "bg-slate-100 text-slate-700 border-slate-200",
};

export default function PettyCash() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch]       = useState("");
  const [catFilter, setCatFilter] = useState<string|null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<any>({ category: "Fuel", branch: "", date: "", description: "", amount: "", payee: "" });

  const { data: raw, isLoading, isError } = useQuery({ queryKey: ["petty-cash"], queryFn: api.pettyCash.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const vouchers: any[] = Array.isArray(raw) ? raw : [];

  const createMutation = useMutation({
    mutationFn: api.pettyCash.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["petty-cash"] });
      toast({ title: "Voucher Created", description: "Petty cash voucher saved." });
      setCreateOpen(false);
      setForm({ category: "Fuel", branch: "", date: "", description: "", amount: "", payee: "" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = vouchers.filter(v => {
    const q = search.toLowerCase();
    return ((v.no||"").toLowerCase().includes(q)||(v.description||"").toLowerCase().includes(q)||(v.branch||"").toLowerCase().includes(q))
      && (!catFilter || v.category === catFilter);
  });

  const totalByCategory = (cat: string) => vouchers.filter(v=>v.category===cat).reduce((s,v)=>s+Number(v.amount),0);
  const grandTotal = vouchers.reduce((s,v)=>s+Number(v.amount),0);

  // Monthly chart data computed from vouchers
  const monthlyMap: Record<string,number> = {};
  vouchers.forEach(v => {
    const m = (v.date||"").slice(0,7);
    if (m) monthlyMap[m] = (monthlyMap[m]||0) + Number(v.amount);
  });
  const chartData = Object.entries(monthlyMap).sort().slice(-6).map(([name,amount])=>({ name: name.slice(5), amount: Number(amount.toFixed(3)) }));

  const handleSave = () => {
    if (!form.description || !form.amount || !form.branch || !form.date) {
      toast({ title: "Validation Error", description: "Description, amount, branch and date are required.", variant: "destructive" });
      return;
    }
    createMutation.mutate({ ...form, amount: Number(form.amount) });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Petty Cash</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Small expense voucher management</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search vouchers…" className="pl-9 rounded-xl"/>
          </div>
          <Button onClick={()=>setCreateOpen(true)} className="rounded-xl gap-2"><Plus className="w-4 h-4"/>New Voucher</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Vouchers</p>
          <p className="text-2xl font-bold mt-1">{vouchers.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Spent</p>
          <p className="text-2xl font-bold text-primary mt-1">{fmtBHD(grandTotal)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
          <p className="text-sm text-muted-foreground">Fuel</p>
          <p className="text-xl font-bold text-blue-700 mt-1">{fmtBHD(totalByCategory("Fuel"))}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Repairs</p>
          <p className="text-xl font-bold text-amber-700 mt-1">{fmtBHD(totalByCategory("Repairs"))}</p>
        </Card>
      </div>

      {chartData.length > 0 && (
        <Card className="rounded-2xl border p-6">
          <h2 className="text-lg font-semibold mb-4">Monthly Petty Cash Trend</h2>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border"/>
              <XAxis dataKey="name" className="text-xs"/>
              <YAxis className="text-xs"/>
              <Tooltip formatter={(v:any)=>[fmtBHD(Number(v)),"Amount"]}/>
              <Bar dataKey="amount" fill="#6366f1" radius={[4,4,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={catFilter===null?"default":"outline"} onClick={()=>setCatFilter(null)} className="rounded-full">All ({vouchers.length})</Button>
        {CATEGORIES.map(c => (
          <Button key={c} size="sm" variant={catFilter===c?"default":"outline"} onClick={()=>setCatFilter(c===catFilter?null:c)} className="rounded-full">
            {c} ({vouchers.filter(v=>v.category===c).length})
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading vouchers…</div>
      ) : isError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load petty cash vouchers. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Voucher No","Date","Category","Description","Branch","Payee","Amount","Status"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                  <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No vouchers found</td></tr>
                ) : filtered.map((v:any)=>(
                  <tr key={v.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{v.no}</td>
                    <td className="px-4 py-3 text-muted-foreground">{v.date}</td>
                    <td className="px-4 py-3"><Badge variant="outline" className={`text-xs ${CAT_COLORS[v.category]||""}`}>{v.category}</Badge></td>
                    <td className="px-4 py-3 max-w-xs truncate">{v.description}</td>
                    <td className="px-4 py-3">{v.branch}</td>
                    <td className="px-4 py-3 text-muted-foreground">{v.payee||"—"}</td>
                    <td className="px-4 py-3 font-semibold">{fmtBHD(Number(v.amount))}</td>
                    <td className="px-4 py-3"><Badge variant="outline" className="bg-emerald-100 text-emerald-700 border-emerald-200 text-xs">{v.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
              {filtered.length>0 && (
                <tfoot className="bg-muted/20 border-t">
                  <tr>
                    <td colSpan={6} className="px-4 py-3 font-semibold text-right">Total</td>
                    <td className="px-4 py-3 font-bold">{fmtBHD(filtered.reduce((s,v)=>s+Number(v.amount),0))}</td>
                    <td/>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}
      {isError && raw !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh petty cash vouchers. Showing the last loaded data.</p>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Wallet className="w-5 h-5"/>New Petty Cash Voucher</DialogTitle>
            <DialogDescription>Record a small cash expense.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.category} onChange={e=>setForm((f:any)=>({...f,category:e.target.value}))}>
                {CATEGORIES.map(c=><option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Branch *</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e=>setForm((f:any)=>({...f,branch:e.target.value}))}>
                <option value="">Select branch…</option>
                {branches.map(b=><option key={b}>{b}</option>)}
              </select>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Description *</Label>
              <Input value={form.description} onChange={e=>setForm((f:any)=>({...f,description:e.target.value}))} placeholder="What was purchased?" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Payee</Label>
              <Input value={form.payee} onChange={e=>setForm((f:any)=>({...f,payee:e.target.value}))} placeholder="Supplier / vendor" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Amount (BHD) *</Label>
              <Input type="number" step="0.001" value={form.amount} onChange={e=>setForm((f:any)=>({...f,amount:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Date *</Label>
              <Input type="date" value={form.date} onChange={e=>setForm((f:any)=>({...f,date:e.target.value}))} className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending} className="rounded-xl">
              {createMutation.isPending?"Saving…":"Save Voucher"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
