import { useEffect, useState } from "react";
import { Search, Plus, Calculator, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const SHIFTS = ["Morning","Afternoon","Evening","Night"];

const STATUS_COLORS: Record<string,string> = {
  Balanced: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Short:    "bg-red-100 text-red-700 border-red-200",
  Over:     "bg-amber-100 text-amber-700 border-amber-200",
};

const closingPaymentSummary = (closing: any) => {
  const snapshot = closing.paymentTotalsSnapshot ?? closing.payment_totals_snapshot ?? {};
  const rows = snapshot.paymentTotals ?? snapshot.payment_totals ?? [];
  const declaredRows = closing.declaredPaymentTotals ?? closing.declared_payment_totals ?? [];
  const declaredById = new Map(
    (Array.isArray(declaredRows) ? declaredRows : []).map((row: any) => [
      row.paymentMethodId ?? row.payment_method_id,
      Number(row.amount),
    ]),
  );
  const methodText = Array.isArray(rows)
    ? rows.filter((row: any) =>
      Number(row.amount) > 0 ||
      Number(declaredById.get(row.paymentMethodId ?? row.payment_method_id) ?? 0) > 0,
    )
      .map((row: any) => {
        const id = row.paymentMethodId ?? row.payment_method_id;
        const declared = declaredById.get(id);
        const posAmount = fmtBHD(Number(row.amount));
        const closingAmount = declared === undefined ? "not declared" : fmtBHD(declared);
        return `${row.methodName ?? row.method_name}: POS ${posAmount} / Close ${closingAmount}`;
      })
      .join(" · ")
    : "";
  const unrecorded = Number(snapshot.unrecordedAmount ?? snapshot.unrecorded_amount ?? 0);
  return [
    methodText || "No recorded tenders",
    unrecorded > 0 ? `Legacy: ${fmtBHD(unrecorded)}` : "",
  ].filter(Boolean).join(" · ");
};

export default function CashClosing() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    date:"", cashier:"", branch:"", shift:SHIFTS[0], openingCash:"", closingCash:"", notes:"",
    paymentSales: {} as Record<string, string>,
    paymentSalesDirty: false,
  });

  const { data: raw, isLoading, isError } = useQuery({ queryKey: ["cash-closings"], queryFn: api.cashClosings.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const {
    data: paymentReport,
    isLoading: paymentReportLoading,
    isError: paymentReportError,
  } = useQuery({
    queryKey: ["pos-payment-totals", form.date, form.branch],
    queryFn: () => api.paymentReports.totals(form.date, form.date, form.branch),
    enabled: createOpen && Boolean(form.date && form.branch),
  });
  const posPaymentRows: any[] = paymentReport?.paymentTotals ?? [];
  useEffect(() => {
    if (!form.date || !form.branch || form.paymentSalesDirty || paymentReportLoading || paymentReportError) return;
    setForm(current => {
      if (current.paymentSalesDirty) return current;
      const paymentSales = Object.fromEntries(posPaymentRows.map(method => [
        method.paymentMethodId,
        Number(method.amount).toFixed(3),
      ]));
      return { ...current, paymentSales, paymentSalesDirty: false };
    });
  }, [paymentReport, paymentReportError, paymentReportLoading, form.branch, form.date, form.paymentSalesDirty]);
  const closings: any[] = Array.isArray(raw) ? raw : [];

  const createMutation = useMutation({
    mutationFn: api.cashClosings.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cash-closings"] });
      for (const key of ["general-ledger", "trial-balance", "accounts", "journal-entries", "journal-register", "pnl", "balance-sheet"]) qc.invalidateQueries({ queryKey: [key] });
      toast({ title: "Closing Recorded", description: "Daily cash closing saved." });
      setCreateOpen(false);
      setForm({
        date:"", cashier:"", branch:"", shift:SHIFTS[0], openingCash:"", closingCash:"", notes:"",
        paymentSales: {}, paymentSalesDirty: false,
      });
    },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const tabFiltered = closings.filter(c => {
    const q = search.toLowerCase();
    const matchQ = (c.branch||"").toLowerCase().includes(q)||(c.cashier||"").toLowerCase().includes(q)||(c.no||"").toLowerCase().includes(q);
    if (!matchQ) return false;
    if (tab === "balanced") return c.status === "Balanced";
    if (tab === "short")    return c.status === "Short";
    if (tab === "over")     return c.status === "Over";
    return true;
  });

  const stats = {
    total:     closings.length,
    balanced:  closings.filter(c=>c.status==="Balanced").length,
    short:     closings.filter(c=>c.status==="Short").length,
    over:      closings.filter(c=>c.status==="Over").length,
    totalSales:closings.reduce((s,c)=>s+Number(c.totalSales??c.total_sales)||0,0),
  };

  const handleSave = () => {
    if (!form.date || !form.cashier || !form.branch || form.openingCash.trim() === "" || form.closingCash.trim() === "") {
      toast({ title: "Validation Error", description: "Date, cashier, branch, opening cash count and closing cash count are required.", variant: "destructive" });
      return;
    }
    if (paymentReportLoading || paymentReportError) {
      toast({ title: "Tender totals unavailable", description: "Load the POS totals before saving this closing.", variant: "destructive" });
      return;
    }
    createMutation.mutate({
      ...form,
      openingCash: Number(form.openingCash),
      closingCash: Number(form.closingCash),
      paymentSales: posPaymentRows.map(method => ({
        paymentMethodId: method.paymentMethodId,
        amount: Number(form.paymentSales[method.paymentMethodId] ?? Number(method.amount).toFixed(3)),
      })),
    });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Daily Cash Closing</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Shift counts and POS tenders. For payments, deposits and owner handovers, compare the final count in Cash & Bank Ledger.</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search closings…" className="pl-9 rounded-xl"/>
          </div>
          <Button onClick={()=>setCreateOpen(true)} className="rounded-xl gap-2"><Plus className="w-4 h-4"/>New Closing</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Closings</p>
          <p className="text-2xl font-bold mt-1">{stats.total}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Balanced</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{stats.balanced}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">Short</p>
          <p className="text-2xl font-bold text-red-600 mt-1">{stats.short}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Over</p>
          <p className="text-2xl font-bold text-amber-600 mt-1">{stats.over}</p>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="rounded-xl">
          <TabsTrigger value="all">All ({closings.length})</TabsTrigger>
          <TabsTrigger value="balanced">Balanced ({stats.balanced})</TabsTrigger>
          <TabsTrigger value="short">Short ({stats.short})</TabsTrigger>
          <TabsTrigger value="over">Over ({stats.over})</TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-4">
          {isLoading ? (
            <div className="text-center py-12 text-muted-foreground">Loading…</div>
          ) : isError && raw === undefined ? (
            <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
              Unable to load daily cash closings. Please try again.
            </Card>
          ) : (
            <Card className="rounded-2xl border overflow-hidden p-4">
              <DataTable
                data={tabFiltered.map((c: any) => ({
                  ...c,
                  totalSalesNum: Number(c.totalSales ?? c.total_sales) || 0,
                  tenderSummary: closingPaymentSummary(c),
                  expectedCashNum: Number(c.expectedCash ?? c.expected_cash) || 0,
                  closingCashNum: Number(c.closingCash ?? c.closing_cash) || 0,
                  differenceNum: Number(c.difference ?? 0),
                }))}
                columns={[
                  { field: "no", headerName: "No", filterable: true, minWidth: 110, cellClass: "font-mono text-xs font-medium text-primary" },
                  { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
                  { field: "branch", headerName: "Branch", filterable: true, minWidth: 115 },
                  { field: "cashier", headerName: "Cashier", filterable: true, minWidth: 120 },
                  { field: "shift", headerName: "Shift", minWidth: 95, cellClass: "text-xs" },
                  { field: "totalSalesNum", headerName: "Total Sales", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-medium" },
                  { field: "tenderSummary", headerName: "Tender Totals", minWidth: 185, flex: 1.4, cellClass: "text-xs text-muted-foreground" },
                  { field: "expectedCashNum", headerName: "Expected Cash", dataType: "currency", minWidth: 120 },
                  { field: "closingCashNum", headerName: "Closing Cash", dataType: "currency", minWidth: 120 },
                  {
                    field: "differenceNum",
                    headerName: "Difference",
                    dataType: "currency",
                    filterable: true,
                    minWidth: 115,
                    valueFormatter: ({ value }) => {
                      const n = Number(value ?? 0);
                      return `${n >= 0 ? "+" : ""}${fmtBHD(n)}`;
                    },
                    cellClass: ({ value }) => {
                      const n = Number(value ?? 0);
                      return n < 0 ? "font-semibold text-red-600" : n > 0 ? "font-semibold text-amber-600" : "font-semibold text-emerald-600";
                    },
                  },
                  {
                    field: "status",
                    headerName: "Status",
                    filterable: true,
                    minWidth: 115,
                    cellRenderer: ({ value }: { value?: string }) =>
                      value ? (
                        <Badge variant="outline" className={`text-xs ${STATUS_COLORS[value] || ""}`}>
                          {value === "Balanced" ? <CheckCircle2 className="w-3 h-3 mr-1 inline" /> : <AlertTriangle className="w-3 h-3 mr-1 inline" />}{value}
                        </Badge>
                      ) : null,
                  },
                ]}
                exportFilename="daily_cash_closing"
                emptyMessage="No closings found"
                ariaLabel="Daily cash closings"
                getRowId={(row) => String(row.id)}
              />
            </Card>
          )}
          {isError && raw !== undefined && (
            <p role="status" className="text-sm text-amber-700">Could not refresh daily cash closings. Showing the last loaded data.</p>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Calculator className="w-5 h-5"/>New Cash Closing</DialogTitle>
            <DialogDescription info>Compare saved POS tenders with declared method totals and counted cash.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Date *</Label>
              <Input type="date" value={form.date} onChange={e=>setForm(f=>({...f,date:e.target.value,paymentSales:{},paymentSalesDirty:false}))} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Shift</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.shift} onChange={e=>setForm(f=>({...f,shift:e.target.value}))}>
                {SHIFTS.map(s=><option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Branch *</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e=>setForm(f=>({...f,branch:e.target.value,paymentSales:{},paymentSalesDirty:false}))}>
                <option value="">Select branch…</option>
                {branches.map(b=><option key={b}>{b}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Cashier *</Label>
              <Input value={form.cashier} onChange={e=>setForm(f=>({...f,cashier:e.target.value}))} placeholder="Cashier name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Opening Cash Count (BHD) *</Label>
              <Input aria-label="Opening Cash Count (BHD)" required type="number" min="0" step="0.001" value={form.openingCash} onChange={e=>setForm(f=>({...f,openingCash:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
              <p className="text-xs text-muted-foreground mt-1">Record the physical till count at shift start.</p>
            </div>
            <div className="col-span-2 rounded-xl border border-border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <Label>POS totals and declared sales by method</Label>
                {paymentReport && <span className="text-xs text-muted-foreground">POS total: {fmtBHD(Number(paymentReport.totalAmount))}</span>}
              </div>
              {!form.date || !form.branch ? (
                <p className="text-xs text-muted-foreground">Choose a date and branch to load the POS totals.</p>
              ) : paymentReportLoading ? (
                <p className="text-xs text-muted-foreground">Loading recorded tender totals…</p>
              ) : paymentReportError ? (
                <p className="text-xs text-red-600">POS tender totals could not be loaded. Retry by changing the date or branch.</p>
              ) : posPaymentRows.length === 0 ? (
                <p className="text-xs text-muted-foreground">No payment methods are configured for reconciliation.</p>
              ) : (
                <div className="space-y-1">
                  <div className="grid grid-cols-[1fr_auto_9rem] gap-3 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <span>Method</span><span>POS recorded</span><span>Closing amount</span>
                  </div>
                  {posPaymentRows.map(method => (
                    <div key={method.paymentMethodId} className="grid grid-cols-[1fr_auto_9rem] items-center gap-3 rounded-lg bg-muted/30 px-2 py-1.5">
                      <span className="truncate text-sm font-medium">{method.methodName}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{fmtBHD(Number(method.amount))}</span>
                      <Input
                        type="number" min="0" step="0.001" inputMode="decimal"
                        aria-label={`${method.methodName} closing amount`}
                        value={form.paymentSales[method.paymentMethodId] ?? Number(method.amount).toFixed(3)}
                        onChange={e=>setForm(f=>({
                          ...f,
                          paymentSales:{...f.paymentSales,[method.paymentMethodId]:e.target.value},
                          paymentSalesDirty:true,
                        }))}
                        className="h-9 rounded-lg text-right"
                      />
                    </div>
                  ))}
                </div>
              )}
              {Number(paymentReport?.unrecordedOrderCount ?? 0) > 0 && (
                <p className="text-xs text-amber-700">
                  {paymentReport.unrecordedOrderCount} historical order(s), BHD {Number(paymentReport.unrecordedAmount).toFixed(3)}, have no saved tender details and are excluded from method totals.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Closing Cash Count (BHD) *</Label>
              <Input type="number" min="0" step="0.001" required value={form.closingCash} onChange={e=>setForm(f=>({...f,closingCash:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Notes</Label>
              <Input value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} placeholder="Any remarks…" className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setCreateOpen(false)} className="rounded-xl">Cancel</Button>
              <Button onClick={handleSave} disabled={createMutation.isPending || paymentReportLoading || paymentReportError || !form.date || !form.branch} className="rounded-xl">
              {createMutation.isPending?"Saving…":"Save Closing"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
