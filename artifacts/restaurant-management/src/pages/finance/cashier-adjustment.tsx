import { useState } from "react";
import { Search, Plus, SlidersHorizontal, TrendingUp, TrendingDown, Eye, Edit2, Send, RotateCcw } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { broadcastFinancePostingUpdate, refreshFinancePostingQueries } from "@/lib/finance-query-sync";
import { accountDisplayLabel, accountPaths } from "@/lib/account-hierarchy";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const SHIFTS = ["Morning (6AM–2PM)", "Afternoon (2PM–10PM)", "Night (10PM–6AM)"];

export default function CashierAdjustment() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [viewAdj, setViewAdj] = useState<any | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingAdj, setEditingAdj] = useState<any | null>(null);
  const [submitTarget, setSubmitTarget] = useState<any | null>(null);
  const [postTarget, setPostTarget] = useState<any | null>(null);
  const [reverseTarget, setReverseTarget] = useState<any | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const emptyForm = () => ({ branch: "", cashier: "", shift: SHIFTS[0], date: "", debitAccountId: "", creditAccountId: "", expectedCash: "", actualCash: "", remarks: "" });
  const [form, setForm] = useState(emptyForm);

  const { data: rawAdjs, isLoading, isError } = useQuery({ queryKey: ["cashier-adjustments"], queryFn: api.cashierAdjustments.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const { data: rawAccounts = [], isLoading: accountsLoading, isError: accountsError } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
  });

  const adjs: any[] = Array.isArray(rawAdjs) ? rawAdjs : [];
  const accounts: any[] = Array.isArray(rawAccounts) ? rawAccounts : [];
  const paths = accountPaths(accounts);
  const branchAccounts = accounts.filter(account =>
    Boolean(form.branch) && [form.branch, "All Branches"].includes(account.branch) &&
    (account.status ?? "Active") === "Active" &&
    account.is_group_account !== true &&
    account.isGroupAccount !== true,
  );
  const accountLabel = (accountId: string | null | undefined) => {
    if (!accountId) return "—";
    const account = accounts.find(candidate => candidate.id === accountId);
    return account ? `${accountDisplayLabel(account)}` : accountId;
  };

  const saveMutation = useMutation({
    mutationFn: ({ id, data }: { id?: string; data: any }) =>
      id ? api.cashierAdjustments.update(id, data) : api.cashierAdjustments.create(data),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["cashier-adjustments"], refetchType: "all" });
      toast({ title: "Draft saved", description: "No finance entry has been posted." });
      setCreateOpen(false);
      setEditingAdj(null);
      setForm(emptyForm());
    },
    onError: (e: any) => toast({ title: "Could not save draft", description: e.message, variant: "destructive" }),
  });
  const submitMutation = useMutation({
    mutationFn: api.cashierAdjustments.submit,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["cashier-adjustments"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["approvals"], refetchType: "all" }),
      ]);
      toast({ title: "Submitted for review", description: "The adjustment will not affect Accounts & Finance until it is approved and posted." });
      setSubmitTarget(null);
    },
    onError: (e: any) => toast({ title: "Could not submit for review", description: e.message, variant: "destructive" }),
  });
  const postMutation = useMutation({
    mutationFn: api.cashierAdjustments.post,
    onSuccess: async (result: any) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["cashier-adjustments"], refetchType: "all" }),
        refreshFinancePostingQueries(qc),
      ]);
      broadcastFinancePostingUpdate();
      toast({
        title: result?.status === "No Variance" ? "Adjustment closed" : "Adjustment posted",
        description: result?.status === "No Variance" ? "No cash difference existed, so no journal was created." : "The approved variance is now in Accounts & Finance.",
      });
      setPostTarget(null);
    },
    onError: (e: any) => toast({ title: "Could not post adjustment", description: e.message, variant: "destructive" }),
  });
  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.cashierAdjustments.reverse(id, reason),
    onSuccess: async (journal: any) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["cashier-adjustments"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["journal-entries"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["approvals"], refetchType: "all" }),
      ]);
      toast({ title: "Reversal draft created", description: `${journal.no} is in Journal Entries; submit it for review and post it there.` });
      setReverseTarget(null);
      setReversalReason("");
    },
    onError: (e: any) => toast({ title: "Could not create reversal", description: e.message, variant: "destructive" }),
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
    saveMutation.mutate({
      id: editingAdj?.id,
      data: { ...form, expectedCash: Number(form.expectedCash), actualCash: Number(form.actualCash) },
    });
  };
  const openNew = () => {
    setEditingAdj(null);
    setForm(emptyForm());
    setCreateOpen(true);
  };
  const openEdit = (adjustment: any) => {
    setEditingAdj(adjustment);
    setForm({
      branch: adjustment.branch ?? "",
      cashier: adjustment.cashier ?? "",
      shift: adjustment.shift ?? SHIFTS[0],
      date: adjustment.date ?? "",
      debitAccountId: adjustment.debit_account_id ?? adjustment.debitAccountId ?? "",
      creditAccountId: adjustment.credit_account_id ?? adjustment.creditAccountId ?? "",
      expectedCash: String(exp(adjustment)),
      actualCash: String(act(adjustment)),
      remarks: adjustment.remarks ?? "",
    });
    setCreateOpen(true);
  };
  const statusStyle: Record<string, string> = {
    Draft: "bg-slate-100 text-slate-700 border-slate-200",
    "Pending Approval": "bg-amber-100 text-amber-800 border-amber-200",
    Returned: "bg-orange-100 text-orange-800 border-orange-200",
    Approved: "bg-blue-100 text-blue-800 border-blue-200",
    Posted: "bg-emerald-100 text-emerald-800 border-emerald-200",
    "No Variance": "bg-muted text-muted-foreground border-border",
    "Reversal Draft": "bg-violet-100 text-violet-800 border-violet-200",
    Reversed: "bg-muted text-muted-foreground border-border",
    Rejected: "bg-red-100 text-red-800 border-red-200",
    Legacy: "bg-muted text-muted-foreground border-border",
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
          <Button onClick={openNew} className="rounded-xl gap-2"><Plus className="w-4 h-4" /> New Adjustment</Button>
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
        <Card className="rounded-2xl border overflow-hidden p-4">
          <DataTable
            data={filtered.map((a: any) => ({
              ...a,
              expectedNum: exp(a),
              actualNum: act(a),
              varianceNum: Math.abs(act(a) - exp(a)),
              statusDisplay: a.status ?? "Legacy",
              approverDisplay: a.approvedBy ?? a.approved_by ?? "",
            }))}
            columns={[
              { field: "no", headerName: "No", filterable: true, minWidth: 110, cellClass: "font-mono text-xs font-medium text-primary" },
              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
              { field: "branch", headerName: "Branch", filterable: true, minWidth: 115 },
              { field: "cashier", headerName: "Cashier", filterable: true, minWidth: 120 },
              { field: "shift", headerName: "Shift", minWidth: 105, cellClass: "text-xs" },
              { field: "expectedNum", headerName: "Expected", dataType: "currency", minWidth: 115 },
              { field: "actualNum", headerName: "Actual", dataType: "currency", minWidth: 115 },
              { field: "varianceNum", headerName: "Variance", dataType: "currency", filterable: true, minWidth: 115, cellClass: "font-semibold" },
              {
                field: "type",
                headerName: "Type",
                filterable: true,
                minWidth: 105,
                cellRenderer: ({ value }: { value?: string }) =>
                  value ? (
                    <Badge variant="outline" className={value === "Short" ? "bg-red-100 text-red-700 border-red-200" : "bg-emerald-100 text-emerald-700 border-emerald-200"}>
                      {value === "Short" ? <TrendingDown className="w-3 h-3 mr-1 inline" /> : <TrendingUp className="w-3 h-3 mr-1 inline" />}{value}
                    </Badge>
                  ) : null,
              },
              {
                field: "statusDisplay",
                headerName: "Status",
                filterable: true,
                minWidth: 115,
                cellRenderer: ({ value }: { value?: string }) => (
                  <Badge variant="outline" className={statusStyle[value ?? "Legacy"] ?? statusStyle.Legacy}>
                    {value}
                  </Badge>
                ),
              },
              { field: "approverDisplay", headerName: "Approved By", minWidth: 115, cellClass: "text-muted-foreground" },
              {
                colId: "actions",
                headerName: "Action",
                sortable: false,
                excludeFromExport: true,
                minWidth: 165,
                cellRenderer: ({ data: a }: { data?: any }) =>
                  a ? (
                    <div className="flex items-center gap-1 h-full">
                      <Button size="icon" variant="ghost" aria-label={`View ${a.no}`} onClick={() => setViewAdj(a)} className="h-6 w-6"><Eye className="w-3.5 h-3.5" /></Button>
                      {["Draft", "Returned"].includes(a.status) && (
                        <>
                          <Button size="icon" variant="ghost" aria-label={`Edit ${a.no}`} onClick={() => openEdit(a)} className="h-6 w-6"><Edit2 className="w-3.5 h-3.5" /></Button>
                          <Button size="sm" variant="outline" onClick={() => setSubmitTarget(a)} className="h-6 rounded-lg px-2 text-xs"><Send className="mr-1 h-3 w-3" />Review</Button>
                        </>
                      )}
                      {a.status === "Approved" && (
                        <Button size="sm" onClick={() => setPostTarget(a)} className="h-6 rounded-lg px-2 text-xs">Post</Button>
                      )}
                      {a.status === "Posted" && (
                        <Button size="sm" variant="outline" onClick={() => { setReverseTarget(a); setReversalReason(""); }} className="h-6 rounded-lg px-2 text-xs"><RotateCcw className="mr-1 h-3 w-3" />Revert</Button>
                      )}
                      {a.status === "Reversal Draft" && a.reversal_journal_id && (
                        <a href="/finance/journal-entries" className="text-xs text-primary underline-offset-2 hover:underline">
                          {a.reversal_journal_no ?? "Open reversal draft"}
                        </a>
                      )}
                    </div>
                  ) : null,
              },
            ]}
            exportFilename="cashier_adjustments"
            emptyMessage="No adjustments found"
            ariaLabel="Cashier adjustments"
            getRowId={(row) => String(row.id)}
          />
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
                ["Status",viewAdj.status ?? "Legacy"],
                ["Debit Account",accountLabel(viewAdj.debit_account_id ?? viewAdj.debitAccountId)],
                ["Credit Account",accountLabel(viewAdj.credit_account_id ?? viewAdj.creditAccountId)],
                ["Approved By",viewAdj.approvedBy??viewAdj.approved_by],
                ["Posted Journal",viewAdj.posted_journal_no ?? viewAdj.posted_journal_id ?? "—"],
                ["Reversal Journal",viewAdj.reversal_journal_no ?? viewAdj.reversal_journal_id ?? "—"],
                ["Reversal Reason",viewAdj.reversal_reason ?? "—"],
                ["Remarks",viewAdj.remarks]].map(([k,v]) => (
                <div key={k} className="flex justify-between border-b pb-2">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="font-medium">{v}</span>
                </div>
              ))}
              {Array.isArray(viewAdj.approval_history) && viewAdj.approval_history.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="font-semibold">History</p>
                  {viewAdj.approval_history.map((entry: any, index: number) => (
                    <div key={`${entry.date ?? "entry"}-${index}`} className="border-l-2 pl-3 text-xs text-muted-foreground">
                      <p className="font-medium text-foreground">{entry.action} · {entry.by}</p>
                      {entry.comment && <p>{entry.comment}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setViewAdj(null)} className="rounded-xl">Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><SlidersHorizontal className="w-5 h-5"/>{editingAdj ? `Edit Draft ${editingAdj.no}` : "New Cashier Adjustment"}</DialogTitle>
            <DialogDescription>Save as a draft, submit it for review, and post only after approval.</DialogDescription>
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
              <SearchableSelect
                id="cashier-adjustment-debit-account"
                value={form.debitAccountId}
                disabled={!form.branch || accountsLoading || accountsError}
                onValueChange={value => setForm(f=>({...f,debitAccountId:value}))}
                options={[
                  { value: "", label: !form.branch ? "Select a branch first…" : accountsLoading ? "Loading accounts…" : "Select debit account…" },
                  ...branchAccounts.map(account => ({ value: String(account.id), label: accountDisplayLabel(account), description: paths.get(String(account.id)), searchText: `${account.new_code ?? account.newCode ?? ""} ${account.name}` })),
                ]}
                placeholder={!form.branch ? "Select a branch first…" : accountsLoading ? "Loading accounts…" : "Select debit account…"}
                searchPlaceholder="Search account code or name…"
                className="h-10 rounded-lg text-left"
                aria-label="Debit Account"
              />
              {form.branch && !accountsLoading && !accountsError && branchAccounts.length === 0 &&
                <p className="text-xs text-muted-foreground">No active posting accounts are available for this branch.</p>}
              {accountsError && <p role="alert" className="text-xs text-destructive">Unable to load Chart of Accounts.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-credit-account">Credit Account *</Label>
              <SearchableSelect
                id="cashier-adjustment-credit-account"
                value={form.creditAccountId}
                disabled={!form.branch || accountsLoading || accountsError}
                onValueChange={value => setForm(f=>({...f,creditAccountId:value}))}
                options={[
                  { value: "", label: !form.branch ? "Select a branch first…" : accountsLoading ? "Loading accounts…" : "Select credit account…" },
                  ...branchAccounts.map(account => ({ value: String(account.id), label: accountDisplayLabel(account), description: paths.get(String(account.id)), searchText: `${account.new_code ?? account.newCode ?? ""} ${account.name}` })),
                ]}
                placeholder={!form.branch ? "Select a branch first…" : accountsLoading ? "Loading accounts…" : "Select credit account…"}
                searchPlaceholder="Search account code or name…"
                className="h-10 rounded-lg text-left"
                aria-label="Credit Account"
              />
              {form.branch && !accountsLoading && !accountsError && branchAccounts.length === 0 &&
                <p className="text-xs text-muted-foreground">No active posting accounts are available for this branch.</p>}
              {accountsError && <p role="alert" className="text-xs text-destructive">Unable to load Chart of Accounts.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-expected">Received Amount (BHD) *</Label>
              <Input id="cashier-adjustment-expected" type="number" step="0.001" value={form.expectedCash} onChange={e => setForm(f=>({...f,expectedCash:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cashier-adjustment-actual">Actual Amount (BHD) *</Label>
              <Input id="cashier-adjustment-actual" type="number" step="0.001" value={form.actualCash} onChange={e => setForm(f=>({...f,actualCash:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="cashier-adjustment-remarks">Remarks</Label>
              <Input id="cashier-adjustment-remarks" value={form.remarks} onChange={e => setForm(f=>({...f,remarks:e.target.value}))} placeholder="Notes…" className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditingAdj(null); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={saveMutation.isPending} className="rounded-xl">
              {saveMutation.isPending ? "Saving…" : "Save Draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!submitTarget} onOpenChange={(open) => { if (!open) setSubmitTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit {submitTarget?.no} for review?</DialogTitle>
            <DialogDescription>
              This creates a review request. It will not change account balances. A reviewer can return it for edits or approve it for posting.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmitTarget(null)}>Cancel</Button>
            <Button
              disabled={submitMutation.isPending}
              onClick={() => submitTarget && submitMutation.mutate(submitTarget.id)}
            >
              {submitMutation.isPending ? "Submitting…" : "Submit for Review"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!postTarget} onOpenChange={(open) => { if (!open) setPostTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Post {postTarget?.no}?</DialogTitle>
            <DialogDescription>
              This posts the approved variance to the selected accounts and updates the finance reports. Posted adjustments can only be corrected with a reversal.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPostTarget(null)}>Cancel</Button>
            <Button
              disabled={postMutation.isPending}
              onClick={() => postTarget && postMutation.mutate(postTarget.id)}
            >
              {postMutation.isPending ? "Posting…" : "Confirm Post"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!reverseTarget} onOpenChange={(open) => {
        if (!open) { setReverseTarget(null); setReversalReason(""); }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revert {reverseTarget?.no}?</DialogTitle>
            <DialogDescription>
              This creates a separate reversal journal draft with debit and credit lines swapped. It must be reviewed and posted before the original adjustment is marked Reversed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cashier-adjustment-reversal-reason">Reason *</Label>
            <Input
              id="cashier-adjustment-reversal-reason"
              value={reversalReason}
              onChange={event => setReversalReason(event.target.value)}
              placeholder="Explain why this adjustment is being reversed"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setReverseTarget(null); setReversalReason(""); }}>Cancel</Button>
            <Button
              disabled={reverseMutation.isPending || !reversalReason.trim()}
              onClick={() => reverseTarget && reverseMutation.mutate({ id: reverseTarget.id, reason: reversalReason.trim() })}
            >
              {reverseMutation.isPending ? "Creating…" : "Create Reversal Draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
