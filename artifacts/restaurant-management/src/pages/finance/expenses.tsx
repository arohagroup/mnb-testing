import { useMemo, useState } from "react";
import { MonthlyTrendChart } from "@/components/finance/monthly-trend-chart";
import { useGridFilteredRows } from "@/hooks/use-grid-filtered-rows";
import { Search, Plus, Receipt, Pencil, Trash2, CreditCard } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { newCodeLabel } from "@/lib/account-hierarchy";
import { useQuery as useBranchQuery } from "@tanstack/react-query";
import { getGetBankReconciliationHomeQueryKey } from "@workspace/api-client-react";

type ExpenseCategory = "Rent"|"Utilities"|"Maintenance"|"Marketing"|"Insurance"|"Professional Fees"|"Miscellaneous";
const CATEGORIES: ExpenseCategory[] = ["Rent","Utilities","Maintenance","Marketing","Insurance","Professional Fees","Miscellaneous"];
const METHODS = ["Bank Transfer","Cheque","Cash"] as const;
const today = () => new Date().toISOString().slice(0, 10);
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
  Cancelled: "bg-slate-100 text-slate-600 border-slate-200",
};
const PAYMENT_COLORS: Record<string, string> = {
  Paid: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Unpaid: "bg-amber-100 text-amber-700 border-amber-200",
};
const EDITABLE_STATUSES = new Set(["Pending", "Returned", "Rejected"]);

export default function Expenses() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch]         = useState(() =>
    typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("search") ?? "",
  );
  const [catFilter, setCatFilter]   = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expenseToDelete, setExpenseToDelete] = useState<any>(null);
  const [expenseToPay, setExpenseToPay] = useState<any>(null);
  const [paymentForm, setPaymentForm] = useState<any>({ method: "", paymentDate: today(), paymentReference: "", paymentBankAccountId: "" });
  const [form, setForm] = useState<any>({ category: "Rent", branch: "" });

  const { data: expenses, isLoading, isError } = useQuery({ queryKey: ["expenses"], queryFn: api.expenses.list });
  const { data: branches = [] } = useBranchQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const { data: bankAccounts = [] } = useQuery({ queryKey: ["bank-accounts"], queryFn: api.finance.bankAccounts });
  const { data: financeMappings = {} } = useQuery({ queryKey: ["finance-account-mappings"], queryFn: api.finance.accountMappings });
  const { data: chartAccounts = [] } = useQuery({ queryKey: ["accounts"], queryFn: api.accounts.list });

  const createMutation = useMutation({
    mutationFn: api.expenses.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["staff-dashboard-expense-summary"] });
      toast({ title: "Expense Submitted", description: "The expense is awaiting approval." });
      setCreateOpen(false);
      setEditingExpenseId(null);
      setForm({ category: "Rent", branch: "" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.expenses.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["staff-dashboard-expense-summary"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
      toast({ title: "Expense updated", description: "The approval request now shows the updated details." });
      setCreateOpen(false);
      setEditingExpenseId(null);
    },
    onError: (e: any) => toast({ title: "Update failed", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: api.expenses.delete,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["staff-dashboard-expense-summary"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
      toast({ title: "Expense cancelled", description: "It remains in the approval history and is excluded from active totals." });
      setExpenseToDelete(null);
    },
    onError: (e: any) => toast({ title: "Could not remove expense", description: e.message, variant: "destructive" }),
  });

  const payMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.expenses.pay(id, data),
    onSuccess: (result: any) => {
      [
        ["expenses"], ["staff-dashboard-expense-summary"], ["approvals"],
        ["accounts-payable"], ["balance-sheet"], ["trial-balance"], ["general-ledger"],
        ["journal-entries"], ["journal-register"], ["finance-posting-events"],
      ].forEach(queryKey => qc.invalidateQueries({ queryKey }));
      qc.invalidateQueries({ queryKey: getGetBankReconciliationHomeQueryKey() });
      toast({
        title: "Expense payment recorded",
        description: result.paymentPostingStatus === "Posted"
          ? "The payment journal was posted and Accounts Payable is cleared for this expense."
          : `The payment is recorded and in Finance review: ${result.paymentPostingReason ?? "required account mapping needs review."}`,
      });
      setExpenseToPay(null);
    },
    onError: (e: any) => toast({ title: "Payment not recorded", description: e.message, variant: "destructive" }),
  });

  const items: any[] = Array.isArray(expenses) ? expenses : [];
  const activeItems = items.filter(e => e.approvalStatus !== "Cancelled");
  const filtered = useMemo(() => (Array.isArray(expenses) ? expenses : []).filter((e: any) => {
    const q = search.toLowerCase();
    const matchQ = (e.description||"").toLowerCase().includes(q) || (e.supplier||"").toLowerCase().includes(q) ||
      (e.no||"").toLowerCase().includes(q) || (e.id||"").toLowerCase().includes(q) ||
      (e.reference||"").toLowerCase().includes(q) || (e.paymentReference||"").toLowerCase().includes(q);
    return matchQ && (!catFilter || e.category === catFilter);
  }), [expenses, search, catFilter]);
  const tableRows = useMemo(() => filtered.map((e: any) => ({
    ...e,
    amountNum: Number(e.amount ?? 0),
    methodDisplay: e.paymentStatus === "Paid" ? e.method || "Recorded" : "—",
    approvalDisplay: e.approvalStatus ?? "Approved",
    paymentDisplay: e.paymentStatus ?? "Not recorded",
  })), [filtered]);
  const { filteredRows: chartRows, onGridApiReady } = useGridFilteredRows<any>(tableRows);
  const activeFiltered = filtered.filter(e => e.approvalStatus !== "Cancelled");

  const totalByCategory = (cat: string) =>
    activeItems.filter(e => e.category === cat).reduce((s: number, e: any) => s + Number(e.amount), 0);
  const grandTotal = activeItems.reduce((s: number, e: any) => s + Number(e.amount), 0);
  const bankOptionsFor = (branch: string) => (Array.isArray(bankAccounts) ? bankAccounts : [])
    .filter((bank: any) => bank.branch === branch && bank.status === "Active" && bank.ledgerAccountId);
  const cashMapping = (branch: string) => {
    const root = financeMappings as any;
    const accountId = root?.branchMappings?.[branch]?.cashOnHand ?? root?.cashOnHand ?? null;
    return (Array.isArray(chartAccounts) ? chartAccounts : []).find((account: any) => account.id === accountId);
  };
  const cashAccountFor = (branch: string) => cashMapping(branch);
  const handleSave = () => {
    if (!form.description || !form.amount || !form.supplier) {
      toast({ title: "Validation Error", description: "Description, amount, and supplier are required.", variant: "destructive" });
      return;
    }
    if (!branches.includes(form.branch)) {
      toast({ title: "Validation Error", description: "Choose an active configured branch.", variant: "destructive" });
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 1e-7) {
      toast({ title: "Validation Error", description: "Enter a positive amount with no more than three decimal places.", variant: "destructive" });
      return;
    }
    const payload = { ...form, amount, date: form.date || new Date().toISOString().slice(0,10) };
    if (editingExpenseId) updateMutation.mutate({ id: editingExpenseId, data: payload });
    else createMutation.mutate(payload);
  };

  const openNewExpense = () => {
    setEditingExpenseId(null);
    setForm({ category: "Rent", branch: "" });
    setCreateOpen(true);
  };

  const openEditExpense = (expense: any) => {
    setEditingExpenseId(expense.id);
    setForm({
      category: expense.category,
      branch: branches.includes(expense.branch) ? expense.branch : "",
      description: expense.description,
      supplier: expense.supplier,
      amount: String(expense.amount),
      date: expense.date,
      reference: expense.reference ?? "",
    });
    setCreateOpen(true);
  };

  const openRecordPayment = (expense: any) => {
    setExpenseToPay(expense);
    setPaymentForm({
      method: "",
      paymentDate: today(),
      paymentReference: "",
      paymentBankAccountId: "",
    });
  };

  const submitPayment = () => {
    if (!expenseToPay) return;
    if (!METHODS.includes(paymentForm.method)) {
      toast({ title: "Validation Error", description: "Choose the payment method used.", variant: "destructive" });
      return;
    }
    if (paymentForm.method === "Cheque" && !String(paymentForm.paymentReference ?? "").trim()) {
      toast({ title: "Validation Error", description: "Enter the cheque number in Payment Reference.", variant: "destructive" });
      return;
    }
    if (paymentForm.method !== "Cash" &&
        !bankOptionsFor(expenseToPay.branch).some((bank: any) => bank.id === paymentForm.paymentBankAccountId)) {
      toast({ title: "Validation Error", description: "Select an active, mapped bank account for this payment.", variant: "destructive" });
      return;
    }
    if (paymentForm.method === "Cash" && !cashAccountFor(expenseToPay.branch)) {
      toast({ title: "Validation Error", description: "This branch has no active mapped Cash on hand account.", variant: "destructive" });
      return;
    }
    payMutation.mutate({ id: expenseToPay.id, data: paymentForm });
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
          <Button onClick={openNewExpense} className="rounded-xl gap-2 flex-1 sm:flex-none">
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

      <MonthlyTrendChart title="Monthly Expense Trend" rows={chartRows.filter(e => e.approvalStatus !== "Cancelled")} />

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={catFilter === null ? "default" : "outline"} onClick={() => setCatFilter(null)} className="rounded-full">All ({activeItems.length})</Button>
        {CATEGORIES.map(c => (
          <Button key={c} size="sm" variant={catFilter === c ? "default" : "outline"} onClick={() => setCatFilter(c === catFilter ? null : c)} className="rounded-full">
            {c} ({activeItems.filter((e:any) => e.category===c).length})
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
        <Card className="rounded-2xl border overflow-hidden p-4">
          <DataTable
            data={tableRows}
            onGridApiReady={onGridApiReady}
            columns={[
              { field: "no", headerName: "Expense No", filterable: true, minWidth: 140, cellClass: "font-mono text-xs font-medium text-primary" },
              {
                field: "category",
                headerName: "Category",
                filterable: true,
                minWidth: 130,
                cellRenderer: ({ value }: { value?: string }) =>
                  value ? <Badge variant="outline" className={`text-xs ${CAT_COLORS[value] || ""}`}>{value}</Badge> : null,
              },
              { field: "description", headerName: "Description", filterable: true, minWidth: 170, flex: 1.5 },
              { field: "supplier", headerName: "Supplier", filterable: true, minWidth: 135 },
              { field: "branch", headerName: "Branch", filterable: true, minWidth: 115 },
              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
              { field: "methodDisplay", headerName: "Method", minWidth: 110, cellClass: "text-muted-foreground" },
              { field: "amountNum", headerName: "Amount", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
              {
                field: "paymentDisplay",
                headerName: "Payment Status",
                filterable: true,
                minWidth: 130,
                cellRenderer: ({ data: e }: { data?: any }) =>
                  e ? (
                    <Badge variant="outline" className={`text-xs ${PAYMENT_COLORS[e.paymentStatus ?? ""] ?? ""}`}>
                      {e.paymentDisplay}
                    </Badge>
                  ) : null,
              },
              {
                field: "approvalDisplay",
                headerName: "Approval",
                filterable: true,
                minWidth: 115,
                cellRenderer: ({ data: e }: { data?: any }) =>
                  e ? <Badge variant="outline" className={`text-xs ${APPROVAL_COLORS[e.approvalStatus] ?? ""}`}>{e.approvalDisplay}</Badge> : null,
              },
              {
                colId: "actions",
                headerName: "Actions",
                sortable: false,
                excludeFromExport: true,
                minWidth: 165,
                cellRenderer: ({ data: e }: { data?: any }) => {
                  if (!e) return null;
                  if (EDITABLE_STATUSES.has(e.approvalStatus)) {
                    return (
                      <div className="flex items-center gap-1 h-full">
                        <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => openEditExpense(e)} aria-label={`Edit expense ${e.no}`}>
                          <Pencil className="mr-1 h-3 w-3" />Edit
                        </Button>
                        <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs text-destructive hover:text-destructive" onClick={() => setExpenseToDelete(e)} aria-label={`Delete expense ${e.no}`}>
                          <Trash2 className="mr-1 h-3 w-3" />Delete
                        </Button>
                      </div>
                    );
                  }
                  if (e.approvalStatus === "Approved" && e.paymentStatus === "Unpaid") {
                    return (
                      <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => openRecordPayment(e)} aria-label={`Record payment for expense ${e.no}`}>
                        <CreditCard className="mr-1 h-3 w-3" />Record Payment
                      </Button>
                    );
                  }
                  if (e.approvalStatus === "Approved" && !e.paymentStatus) {
                    return <span className="text-xs text-muted-foreground" title="Verify existing journals and payments before updating legacy expenses">Payment status not recorded</span>;
                  }
                  if (e.approvalStatus === "Cancelled") {
                    return <span className="text-xs text-muted-foreground">Cancelled · kept for audit</span>;
                  }
                  return <span className="text-xs text-muted-foreground" title="Approved expenses are locked to preserve accounting history">Locked after approval</span>;
                },
              },
            ]}
            groupBy={!catFilter ? "category" : undefined}
            groupByLabel="Category"
            groupAggregations={!catFilter ? { amountNum: "sum" } : undefined}
            pinnedBottomRowData={filtered.length > 0 ? [{
              description: "Active total",
              amountNum: activeFiltered.reduce((s: number, e: any) => s + Number(e.amount), 0),
            }] : undefined}
            exportFilename="expenses"
            emptyMessage="No expenses found"
            ariaLabel="Expenses"
            getRowId={(row) => String(row.id)}
          />
        </Card>
      )}
      {isError && expenses !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh expenses. Showing the last loaded data.</p>
      )}

      <Dialog open={createOpen} onOpenChange={(open) => {
        setCreateOpen(open);
        if (!open) setEditingExpenseId(null);
      }}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Receipt className="w-5 h-5"/>{editingExpenseId ? "Edit Expense" : "Add Expense"}</DialogTitle>
            <DialogDescription>
              {editingExpenseId
                ? "Update the details while this expense is pending, returned, or rejected."
              : "Record a new operational expense. Payment details are added after approval."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.category} onChange={e => setForm((f:any)=>({...f,category:e.target.value}))}>
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Branch *</Label>
              <select required className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e => setForm((f:any)=>({...f,branch:e.target.value}))}>
                <option value="">Select branch…</option>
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
            <div className="col-span-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
              This expense will be submitted as Unpaid. After approval, record the payment method and account to clear Accounts Payable.
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Reference No</Label>
              <Input value={form.reference||""} onChange={e => setForm((f:any)=>({...f,reference:e.target.value}))} placeholder="Invoice/receipt number" className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending || updateMutation.isPending} className="rounded-xl">
              {createMutation.isPending || updateMutation.isPending
                ? editingExpenseId ? "Saving…" : "Submitting…"
                : editingExpenseId ? "Save Changes" : "Submit Expense"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(expenseToPay)} onOpenChange={(open) => !open && setExpenseToPay(null)}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5" />Record Expense Payment</DialogTitle>
            <DialogDescription>
              {expenseToPay
                ? `Record payment for ${expenseToPay.no} (${fmtBHD(Number(expenseToPay.amount))}). This creates a separate journal debiting Accounts Payable and crediting the selected cash or bank account.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Payment Method *</Label>
              <select required className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={paymentForm.method} onChange={e => setPaymentForm((f:any)=>({...f,method:e.target.value,paymentBankAccountId:""}))}>
                <option value="">Select payment method…</option>
                {METHODS.map(method => <option key={method}>{method}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Payment Date *</Label>
              <Input type="date" value={paymentForm.paymentDate} onChange={e => setPaymentForm((f:any)=>({...f,paymentDate:e.target.value}))} className="rounded-xl" />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>{paymentForm.method === "Cheque" ? "Cheque No. / Payment Reference *" : "Payment Reference"}</Label>
              <Input value={paymentForm.paymentReference} onChange={e => setPaymentForm((f:any)=>({...f,paymentReference:e.target.value}))} placeholder={paymentForm.method === "Cheque" ? "Cheque number" : "Transfer/reference number"} className="rounded-xl" />
            </div>
            {paymentForm.method !== "Cash" ? (
              <div className="col-span-2 space-y-1.5">
                <Label>Paid From Bank Account *</Label>
                <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={paymentForm.paymentBankAccountId} onChange={e => setPaymentForm((f:any)=>({...f,paymentBankAccountId:e.target.value}))}>
                  <option value="">Select mapped bank account…</option>
                  {expenseToPay && bankOptionsFor(expenseToPay.branch).map((bank: any) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.code} — {bank.name} · {newCodeLabel(chartAccounts.find((account: any) => String(account.id) === String(bank.ledgerAccountId))) || "—"} — {bank.ledgerAccountName}
                    </option>
                  ))}
                </select>
                {expenseToPay && bankOptionsFor(expenseToPay.branch).length === 0 && (
                  <p className="text-xs text-destructive">No active mapped bank account is available for this branch.</p>
                )}
              </div>
            ) : (
              <div className="col-span-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                Paid from this branch’s mapped Cash on hand account
                {expenseToPay && cashAccountFor(expenseToPay.branch)
                  ? ` (${newCodeLabel(cashAccountFor(expenseToPay.branch)) || "—"} — ${cashAccountFor(expenseToPay.branch).name})`
                  : "."}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setExpenseToPay(null)} className="rounded-xl">Cancel</Button>
            <Button type="button" disabled={payMutation.isPending} onClick={submitPayment} className="rounded-xl">
              {payMutation.isPending ? "Recording…" : "Record Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(expenseToDelete)} onOpenChange={(open) => !open && setExpenseToDelete(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Delete this expense?</DialogTitle>
            <DialogDescription>
              {expenseToDelete
                ? `${expenseToDelete.no} will be marked Cancelled and removed from active totals. Its approval history will be kept; it will not be permanently erased.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setExpenseToDelete(null)} className="rounded-xl">Keep Expense</Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => expenseToDelete && deleteMutation.mutate(expenseToDelete.id)}
              className="rounded-xl"
            >
              {deleteMutation.isPending ? "Cancelling…" : "Delete Expense"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
