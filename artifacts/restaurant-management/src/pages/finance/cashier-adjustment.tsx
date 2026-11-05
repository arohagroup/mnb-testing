import { useState } from "react";
import { Search, Plus, SlidersHorizontal, TrendingUp, TrendingDown, Eye } from "lucide-react";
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
import { broadcastFinancePostingUpdate, refreshFinancePostingQueries } from "@/lib/finance-query-sync";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const SHIFTS = ["Morning (6AM–2PM)", "Afternoon (2PM–10PM)", "Night (10PM–6AM)"];

export default function CashierAdjustment() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [viewAdj, setViewAdj] = useState<any | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ branch: "", cashier: "", shift: SHIFTS[0], date: "", debitAccountId: "", creditAccountId: "", expectedCash: "", actualCash: "", approvedBy: "", remarks: "" });

  const { data: rawAdjs, isLoading, isError } = useQuery({ queryKey: ["cashier-adjustments"], queryFn: api.cashierAdjustments.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const { data: rawAccounts = [], isLoading: accountsLoading, isError: accountsError } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
  });

  const adjs: any[] = Array.isArray(rawAdjs) ? rawAdjs : [];
  const accounts: any[] = Array.isArray(rawAccounts) ? rawAccounts : [];
  const branchAccounts = accounts.filter(account =>
    account.branch === form.branch &&
    (account.status ?? "Active") === "Active" &&
    account.is_group_account !== true &&
    account.isGroupAccount !== true,
  );
  const accountLabel = (accountId: string | null | undefined) => {
    if (!accountId) return "—";
    const account = accounts.find(candidate => candidate.id === accountId);
    return account ? `${account.code} — ${account.name}` : accountId;
  };

  const createMutation = useMutation({
    mutationFn: api.cashierAdjustments.create,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["cashier-adjustments"], refetchType: "all" }),
        refreshFinancePostingQueries(qc),
      ]);
      broadcastFinancePostingUpdate();
      toast({ title: "Adjustment Recorded", description: "New cashier adjustment saved." });
      setCreateOpen(false);
      setForm({ branch: "", cashier: "", shift: SHIFTS[0], date: "", debitAccountId: "", creditAccountId: "", expectedCash: "", actualCash: "", approvedBy: "", remarks: "" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = adjs.filter(a => {
    const q = search.toLowerCase();
    return ((a.no||"").toLowerCase().includes(q) || (a.cashier||"").toLowerCase().includes(q) || (a.branch||"").toLowerCase().includes(q))
      && (!typeFilter || a.type === typeFilter);
  });

  const exp = (a: any) => Number(a.expectedCash ?? a.expected_cash) || 0;
  const act = (a: any) => Number(a.actualCash  ?? a.actual_cash)  || 0;
  const totalShort  = adjs.filter(a => a.type === "Short").reduce((s, a) => s + Math.abs(exp(a) - act(a)), 0);
  const totalExcess = adjs.filter(a => a.type === "Excess").reduce((s, a) => s + Math.abs(act(a) - exp(a)), 0);

  const handleSave = () => {
    if (!form.date || !form.branch || !form.cashier.trim() || form.expectedCash === "" || form.actualCash === "" ||
        !form.debitAccountId || !form.creditAccountId) {
      toast({ title: "Validation Error", description: "Date, branch, cashier, both accounts, and cash amounts are required.", variant: "destructive" });
      return;
    }
    if (form.debitAccountId === form.creditAccountId) {
      toast({ title: "Validation Error", description: "Choose different accounts for debit and credit.", variant: "destructive" });
      return;
    }
    if (accountsError || accountsLoading) {
      toast({ title: "Accounts unavailable", description: "Wait for the branch accounts to load, then try again.", variant: "destructive" });
      return;
    }
    createMutation.mutate({ ...form, expectedCash: Number(form.expectedCash), actualCash: Number(form.actualCash) });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Cashier Adjustments</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Cash over/short reconciliation by shift</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search adjustments…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2"><Plus className="w-4 h-4" /> New Adjustment</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Records</p>
          <p className="text-2xl font-bold mt-1">{adjs.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">Short Cases</p>
          <p className="text-2xl font-bold text-red-600 mt-1">{adjs.filter(a=>a.type==="Short").length}</p>
          <p className="text-xs text-red-500 mt-0.5">{fmtBHD(totalShort)} total short</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Excess Cases</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{adjs.filter(a=>a.type==="Excess").length}</p>
          <p className="text-xs text-emerald-500 mt-0.5">{fmtBHD(totalExcess)} total excess</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Net Variance</p>
          <p className={`text-2xl font-bold mt-1 ${totalExcess - totalShort >= 0 ? "text-emerald-600" : "text-red-600"}`}>
            {fmtBHD(Math.abs(totalExcess - totalShort))}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">{totalExcess >= totalShort ? "Net excess" : "Net short"}</p>
        </Card>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant={typeFilter===null?"default":"outline"} onClick={() => setTypeFilter(null)} className="rounded-full">All ({adjs.length})</Button>
        <Button size="sm" variant={typeFilter==="Short"?"default":"outline"} onClick={() => setTypeFilter(typeFilter==="Short"?null:"Short")} className="rounded-full text-red-600">Short ({adjs.filter(a=>a.type==="Short").length})</Button>
        <Button size="sm" variant={typeFilter==="Excess"?"default":"outline"} onClick={() => setTypeFilter(typeFilter==="Excess"?null:"Excess")} className="rounded-full text-emerald-600">Excess ({adjs.filter(a=>a.type==="Excess").length})</Button>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading…</div>
      ) : isError && rawAdjs === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load cashier adjustments. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["No","Date","Branch","Cashier","Shift","Expected","Actual","Variance","Type","Approved By","Action"].map(h => (
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length === 0 ? (
                  <tr><td colSpan={11} className="text-center py-8 text-muted-foreground">No adjustments found</td></tr>
                ) : filtered.map((a: any) => {
                  const variance = Math.abs(act(a) - exp(a));
                  return (
                    <tr key={a.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{a.no}</td>
                      <td className="px-4 py-3 text-muted-foreground">{a.date}</td>
                      <td className="px-4 py-3">{a.branch}</td>
                      <td className="px-4 py-3">{a.cashier}</td>
                      <td className="px-4 py-3 text-xs">{a.shift}</td>
                      <td className="px-4 py-3">{fmtBHD(exp(a))}</td>
                      <td className="px-4 py-3">{fmtBHD(act(a))}</td>
                      <td className="px-4 py-3 font-semibold">{fmtBHD(variance)}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={a.type==="Short" ? "bg-red-100 text-red-700 border-red-200" : "bg-emerald-100 text-emerald-700 border-emerald-200"}>
                          {a.type === "Short" ? <TrendingDown className="w-3 h-3 mr-1 inline"/> : <TrendingUp className="w-3 h-3 mr-1 inline"/>}{a.type}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{a.approvedBy ?? a.approved_by}</td>
                      <td className="px-4 py-3">
                        <Button size="icon" variant="ghost" onClick={() => setViewAdj(a)} className="h-7 w-7"><Eye className="w-3.5 h-3.5"/></Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {isError && rawAdjs !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh cashier adjustments. Showing the last loaded data.</p>
      )}

      {/* View Dialog */}
      <Dialog open={!!viewAdj} onOpenChange={() => setViewAdj(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader><DialogTitle>Adjustment — {viewAdj?.no}</DialogTitle></DialogHeader>
          {viewAdj && (
            <div className="space-y-3 text-sm">
              {[["Date",viewAdj.date],["Branch",viewAdj.branch],["Cashier",viewAdj.cashier],["Shift",viewAdj.shift],
                ["Expected Cash",fmtBHD(exp(viewAdj))],["Actual Cash",fmtBHD(act(viewAdj))],
                ["Variance",fmtBHD(Math.abs(act(viewAdj)-exp(viewAdj)))],
                ["Type",viewAdj.type],
                ["Debit Account",accountLabel(viewAdj.debit_account_id ?? viewAdj.debitAccountId)],
                ["Credit Account",accountLabel(viewAdj.credit_account_id ?? viewAdj.creditAccountId)],
                ["Approved By",viewAdj.approvedBy??viewAdj.approved_by],["Remarks",viewAdj.remarks]].map(([k,v]) => (
                <div key={k} className="flex justify-between border-b pb-2">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="font-medium">{v}</span>
                </div>
              ))}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setViewAdj(null)} className="rounded-xl">Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><SlidersHorizontal className="w-5 h-5"/>New Cashier Adjustment</DialogTitle>
            <DialogDescription>Choose the branch accounts that will receive the variance debit and credit.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-branch">Branch *</Label>
              <select id="cashier-adjustment-branch" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e => setForm(f=>({...f,branch:e.target.value,debitAccountId:"",creditAccountId:""}))}>
                <option value="">Select branch…</option>
                {branches.map(b => <option key={b}>{b}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-cashier">Cashier *</Label>
              <Input id="cashier-adjustment-cashier" value={form.cashier} onChange={e => setForm(f=>({...f,cashier:e.target.value}))} placeholder="Cashier name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-date">Date *</Label>
              <Input id="cashier-adjustment-date" type="date" value={form.date} onChange={e => setForm(f=>({...f,date:e.target.value}))} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-shift">Shift</Label>
              <select id="cashier-adjustment-shift" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.shift} onChange={e => setForm(f=>({...f,shift:e.target.value}))}>
                {SHIFTS.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-debit-account">Debit Account *</Label>
              <select
                id="cashier-adjustment-debit-account"
                className="w-full border rounded-lg px-3 py-2 text-sm bg-background disabled:cursor-not-allowed disabled:opacity-50"
                value={form.debitAccountId}
                onChange={e => setForm(f=>({...f,debitAccountId:e.target.value}))}
                disabled={!form.branch || accountsLoading || accountsError}
              >
                <option value="">{!form.branch ? "Select a branch first…" : accountsLoading ? "Loading accounts…" : "Select debit account…"}</option>
                {branchAccounts.map(account => (
                  <option key={account.id} value={account.id}>{account.code} — {account.name}</option>
                ))}
              </select>
              {form.branch && !accountsLoading && !accountsError && branchAccounts.length === 0 &&
                <p className="text-xs text-muted-foreground">No active posting accounts are available for this branch.</p>}
              {accountsError && <p role="alert" className="text-xs text-destructive">Unable to load Chart of Accounts.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-credit-account">Credit Account *</Label>
              <select
                id="cashier-adjustment-credit-account"
                className="w-full border rounded-lg px-3 py-2 text-sm bg-background disabled:cursor-not-allowed disabled:opacity-50"
                value={form.creditAccountId}
                onChange={e => setForm(f=>({...f,creditAccountId:e.target.value}))}
                disabled={!form.branch || accountsLoading || accountsError}
              >
                <option value="">{!form.branch ? "Select a branch first…" : accountsLoading ? "Loading accounts…" : "Select credit account…"}</option>
                {branchAccounts.map(account => (
                  <option key={account.id} value={account.id}>{account.code} — {account.name}</option>
                ))}
              </select>
              {form.branch && !accountsLoading && !accountsError && branchAccounts.length === 0 &&
                <p className="text-xs text-muted-foreground">No active posting accounts are available for this branch.</p>}
              {accountsError && <p role="alert" className="text-xs text-destructive">Unable to load Chart of Accounts.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-expected">Expected Cash (BHD) *</Label>
              <Input id="cashier-adjustment-expected" type="number" step="0.001" value={form.expectedCash} onChange={e => setForm(f=>({...f,expectedCash:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-actual">Actual Cash (BHD) *</Label>
              <Input id="cashier-adjustment-actual" type="number" step="0.001" value={form.actualCash} onChange={e => setForm(f=>({...f,actualCash:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-approved-by">Approved By</Label>
              <Input id="cashier-adjustment-approved-by" value={form.approvedBy} onChange={e => setForm(f=>({...f,approvedBy:e.target.value}))} placeholder="Manager name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="cashier-adjustment-remarks">Remarks</Label>
              <Input id="cashier-adjustment-remarks" value={form.remarks} onChange={e => setForm(f=>({...f,remarks:e.target.value}))} placeholder="Notes…" className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending} className="rounded-xl">
              {createMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
