import { useState } from "react";
import { Search, Receipt, Plus, CircleDollarSign } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { OpeningBalanceSummary } from "@/components/finance/opening-balance-summary";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

function ageLabel(dateStr: string): { label: string; color: string } {
  if (!dateStr) return { label: "—", color: "" };
  const timestamp = new Date(dateStr).getTime();
  if (!Number.isFinite(timestamp)) return { label: "Unknown", color: "" };
  const days = Math.floor((Date.now() - timestamp) / 86400000);
  if (days <= 30)  return { label: "Current",   color: "bg-emerald-100 text-emerald-700 border-emerald-200" };
  if (days <= 60)  return { label: "31–60 days", color: "bg-amber-100 text-amber-700 border-amber-200" };
  if (days <= 90)  return { label: "61–90 days", color: "bg-orange-100 text-orange-700 border-orange-200" };
  return { label: ">90 days", color: "bg-red-100 text-red-700 border-red-200" };
}

export default function Receivable() {
  const today = new Date().toISOString().slice(0, 10);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<"back_office" | "legacy">("back_office");
  const [receiptInvoice, setReceiptInvoice] = useState<any | null>(null);
  const [receiptForm, setReceiptForm] = useState({ date: new Date().toISOString().slice(0, 10), amount: "", paymentMethodId: "", reference: "" });
  const [payoutFilters, setPayoutFilters] = useState({ from: "", to: "", branch: "all", platform: "all" });
  const [payoutDialogOpen, setPayoutDialogOpen] = useState(false);
  const [payoutForm, setPayoutForm] = useState({
    platform: "", branch: "", payoutDate: today, periodFrom: today, periodTo: today,
    amountReceived: "", platformFees: "0", adjustments: "0", payoutReference: "", bankReference: "", notes: "",
  });
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ["accounts-receivable"], queryFn: api.finance.accountsReceivable });
  const payoutsQuery = useQuery({
    queryKey: ["delivery-platform-payouts", payoutFilters],
    queryFn: () => api.finance.deliveryPlatformPayouts(payoutFilters),
    enabled: !payoutFilters.from || !payoutFilters.to || payoutFilters.from <= payoutFilters.to,
  });
  const { data: paymentMethods = [] } = useQuery({ queryKey: ["payment-methods"], queryFn: api.paymentMethods.list });
  const receiptMutation = useMutation({
    mutationFn: (payload: any) => api.invoiceReceipts.create(payload),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["finance-posting-events"] });
      setReceiptInvoice(null);
      toast({
        title: "Receipt recorded",
        description: saved?.status === "NeedsReview" ? "The payment was saved; its accounting entry needs review." : undefined,
      });
    },
    onError: (error: any) => toast({ title: "Unable to record receipt", description: error.message, variant: "destructive" }),
  });
  const payoutMutation = useMutation({
    mutationFn: (payload: any) => api.finance.recordDeliveryPlatformPayout(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["delivery-platform-payouts"] });
      setPayoutDialogOpen(false);
      setPayoutForm(form => ({ ...form, amountReceived: "", payoutReference: "", bankReference: "", notes: "" }));
      toast({ title: "Platform payout recorded", description: "Recorded for operational tracking only; no journal was posted." });
    },
    onError: (error: any) => toast({ title: "Unable to record platform payout", description: error.message, variant: "destructive" }),
  });

  const sources = (data as any)?.sources;
  const selectedSource = sources?.[source];
  const unpaid: any[] = selectedSource?.unpaid ?? (source === "legacy" ? (data as any)?.unpaid ?? [] : []);
  const all: any[] = selectedSource?.all ?? (source === "legacy" ? (data as any)?.all ?? [] : []);
  const amountDue = (invoice: any) => Number(
    invoice.amount_due ?? invoice.amountDue ??
    (source === "back_office" ? 0 : invoice.total ?? invoice.grand_total ?? 0),
  );
  const agingDate = (invoice: any) => invoice.due_date || invoice.date || invoice.invoice_date;

  const filtered = unpaid.filter(inv => {
    const q = search.toLowerCase();
    return (inv.no||"").toLowerCase().includes(q) || (inv.customer_name||inv.customer_name_full||"").toLowerCase().includes(q);
  });

  const openingRows: any[] = (data as any)?.openingBalances ?? (data as any)?.opening_balances ?? [];
  const openingDebts = openingRows.filter(row => Number(row.netBalance) > 0);
  const invoiceOutstanding = unpaid.reduce((s,inv)=>s+amountDue(inv),0);
  const totalOutstanding = invoiceOutstanding + openingDebts.reduce((sum, row) => sum + Number(row.netBalance), 0);
  const filteredOutstanding = filtered.reduce((s,inv)=>s+amountDue(inv),0);
  const paidInvoices = all.filter(i=>i.status==="Paid");
  const totalMarkedPaid = paidInvoices.reduce((s,i)=>s+Number(i.paid_amount ?? i.paidAmount ?? i.total ?? i.grand_total ?? 0),0);
  const openReceipt = (invoice: any) => {
    setReceiptInvoice(invoice);
    setReceiptForm({ date: new Date().toISOString().slice(0, 10), amount: String(amountDue(invoice)), paymentMethodId: String((paymentMethods as any[])[0]?.id ?? ""), reference: "" });
  };
  const saveReceipt = () => {
    if (!receiptInvoice || !receiptForm.date || Number(receiptForm.amount) <= 0 || !receiptForm.paymentMethodId) {
      toast({ title: "Validation error", description: "Date, amount, and payment method are required.", variant: "destructive" }); return;
    }
    receiptMutation.mutate({ sourceType: source, invoiceId: receiptInvoice.id, date: receiptForm.date, amount: Number(receiptForm.amount), paymentMethodId: receiptForm.paymentMethodId, ...(receiptForm.reference ? { reference: receiptForm.reference } : {}) });
  };
  const payoutData = payoutsQuery.data as any;
  const payoutPlatforms: Array<{ id: string; name: string }> = payoutData?.platforms ?? [];
  const payoutBranches: string[] = payoutData?.branches ?? [];
  const openPayoutDialog = () => {
    setPayoutForm(form => ({
      ...form,
      platform: payoutPlatforms[0]?.id ?? "",
      branch: payoutBranches[0] ?? "",
      payoutDate: today,
      periodFrom: today,
      periodTo: today,
    }));
    setPayoutDialogOpen(true);
  };
  const savePayout = () => {
    const amount = Number(payoutForm.amountReceived);
    const fees = Number(payoutForm.platformFees || 0);
    const adjustments = Number(payoutForm.adjustments || 0);
    if (!payoutForm.platform || !payoutForm.branch || !payoutForm.payoutDate
      || !payoutForm.periodFrom || !payoutForm.periodTo || payoutForm.periodFrom > payoutForm.periodTo
      || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(fees) || fees < 0
      || !Number.isFinite(adjustments) || !payoutForm.payoutReference.trim()) {
      toast({
        title: "Check the payout details",
        description: "Choose a platform and branch, enter valid dates, a positive amount, and the platform payout reference.",
        variant: "destructive",
      });
      return;
    }
    payoutMutation.mutate({
      platform: payoutForm.platform,
      branch: payoutForm.branch,
      payoutDate: payoutForm.payoutDate,
      periodFrom: payoutForm.periodFrom,
      periodTo: payoutForm.periodTo,
      amountReceived: amount,
      platformFees: fees,
      adjustments,
      payoutReference: payoutForm.payoutReference.trim(),
      bankReference: payoutForm.bankReference.trim(),
      notes: payoutForm.notes.trim(),
    });
  };

  const buckets = { current:0, d30_60:0, d61_90:0, over90:0 };
  for (const inv of [...unpaid, ...openingDebts.map(row => ({ ...row, amount_due: Number(row.netBalance) }))]) {
    const dueDate = agingDate(inv);
    const timestamp = dueDate ? new Date(dueDate).getTime() : Number.NaN;
    if (!Number.isFinite(timestamp)) continue;
    const days = Math.floor((Date.now() - timestamp) / 86400000);
    const amt = amountDue(inv);
    if (days<=30)      buckets.current += amt;
    else if (days<=60) buckets.d30_60 += amt;
    else if (days<=90) buckets.d61_90 += amt;
    else               buckets.over90 += amt;
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Accounts Receivable</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Invoice sources are shown separately and are not combined.</p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div>
            <label htmlFor="receivable-source" className="block text-xs text-muted-foreground mb-1">Invoice source</label>
            <select
              id="receivable-source"
              value={source}
              onChange={event => setSource(event.target.value as "back_office" | "legacy")}
              className="h-10 rounded-xl border bg-background px-3 text-sm"
            >
              <option value="back_office">Back-office invoices</option>
              <option value="legacy">Legacy invoices</option>
            </select>
          </div>
          <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
          <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customers…" className="pl-9 rounded-xl"/>
          </div>
        </div>
      </div>

      <Card className="rounded-2xl border overflow-hidden">
        <div className="flex flex-col gap-3 border-b bg-muted/20 px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 font-semibold"><CircleDollarSign className="h-4 w-4 text-primary" />Delivery Platform Payouts</h2>
            <p className="mt-1 text-xs text-muted-foreground">Record actual payouts from each platform statement. This operational register does not create journals or change ledger balances.</p>
          </div>
          <Button className="rounded-xl" onClick={openPayoutDialog} disabled={payoutsQuery.isLoading || payoutPlatforms.length === 0 || payoutBranches.length === 0}>
            <Plus className="mr-1.5 h-4 w-4" /> Record payout
          </Button>
        </div>
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><Label htmlFor="delivery-payout-from">From date</Label><Input id="delivery-payout-from" type="date" value={payoutFilters.from} onChange={e => setPayoutFilters(f => ({ ...f, from: e.target.value }))} /></div>
            <div><Label htmlFor="delivery-payout-to">To date</Label><Input id="delivery-payout-to" type="date" value={payoutFilters.to} onChange={e => setPayoutFilters(f => ({ ...f, to: e.target.value }))} /></div>
            <div>
              <Label htmlFor="delivery-payout-branch">Branch</Label>
              <select id="delivery-payout-branch" value={payoutFilters.branch} onChange={e => setPayoutFilters(f => ({ ...f, branch: e.target.value }))} className="h-10 w-full rounded-xl border bg-background px-3 text-sm">
                <option value="all">All available branches</option>
                {payoutBranches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="delivery-payout-platform">Platform</Label>
              <select id="delivery-payout-platform" value={payoutFilters.platform} onChange={e => setPayoutFilters(f => ({ ...f, platform: e.target.value }))} className="h-10 w-full rounded-xl border bg-background px-3 text-sm">
                <option value="all">All platforms</option>
                {payoutPlatforms.map(platform => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
              </select>
            </div>
          </div>
          {payoutFilters.from && payoutFilters.to && payoutFilters.from > payoutFilters.to && (
            <p role="alert" className="text-sm text-destructive">The start date must be on or before the end date.</p>
          )}
          {payoutsQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading delivery payout activity…</p>
          ) : payoutsQuery.isError ? (
            <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">
              Unable to load delivery payout activity. Please check the finance access and database schema.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Card className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Actual platform payouts recorded</p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">{fmtBHD(Number(payoutData?.payoutTotal ?? 0))}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{(payoutData?.payouts ?? []).length} payout records · filtered by payout date</p>
                </Card>
                <Card className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Delivered platform order totals</p>
                  <p className="mt-1 text-xl font-bold text-primary">{fmtBHD(Number(payoutData?.deliveredSalesTotal ?? 0))}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Filtered by order date; shown separately and not netted against payouts</p>
                </Card>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">Payout register</h3>
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40"><tr>
                      {["Payout date", "Platform", "Branch", "Sales period", "Amount received", "Platform fees", "Adjustments", "Platform reference", "Bank reference", "Recorded by"].map(label => (
                        <th key={label} className="whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">{label}</th>
                      ))}
                    </tr></thead>
                    <tbody className="divide-y">
                      {(payoutData?.payouts ?? []).length === 0 ? (
                        <tr><td colSpan={10} className="py-8 text-center text-muted-foreground">No actual platform payouts recorded for these filters.</td></tr>
                      ) : (payoutData.payouts as any[]).map(payout => (
                        <tr key={payout.id} className="hover:bg-muted/20">
                          <td className="whitespace-nowrap px-3 py-2.5">{String(payout.payoutDate).slice(0, 10)}</td>
                          <td className="px-3 py-2.5 font-medium">{payout.platformName}</td>
                          <td className="px-3 py-2.5">{payout.branch}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{String(payout.periodFrom).slice(0, 10)} – {String(payout.periodTo).slice(0, 10)}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-emerald-700">{fmtBHD(Number(payout.amountReceived))}</td>
                          <td className="whitespace-nowrap px-3 py-2.5">{fmtBHD(Number(payout.platformFees ?? 0))}</td>
                          <td className="whitespace-nowrap px-3 py-2.5">{fmtBHD(Number(payout.adjustments ?? 0))}</td>
                          <td className="px-3 py-2.5 font-mono text-xs">{payout.payoutReference}</td>
                          <td className="px-3 py-2.5 text-muted-foreground">{payout.bankReference || "—"}</td>
                          <td className="px-3 py-2.5 text-muted-foreground">{payout.createdByName || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">Delivered order totals</h3>
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40"><tr>
                      {["Platform", "Branch", "Delivered orders", "Order total"].map(label => (
                        <th key={label} className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">{label}</th>
                      ))}
                    </tr></thead>
                    <tbody className="divide-y">
                      {(payoutData?.deliveredSales ?? []).length === 0 ? (
                        <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">No delivered orders found for these filters.</td></tr>
                      ) : (payoutData.deliveredSales as any[]).map((sale, index) => (
                        <tr key={`${sale.platform}-${sale.branch}-${index}`}>
                          <td className="px-3 py-2.5 font-medium">{sale.platformName}</td>
                          <td className="px-3 py-2.5">{sale.branch}</td>
                          <td className="px-3 py-2.5">{sale.orderCount}</td>
                          <td className="px-3 py-2.5 font-semibold">{fmtBHD(Number(sale.grossSales))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Open Invoice Amount</p>
          <p className="text-xl font-bold text-primary mt-1">{fmtBHD(totalOutstanding)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{unpaid.length} open invoices · {openingDebts.length} opening positions · {source === "back_office" ? "back-office" : "legacy"} source</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Current (≤30 days)</p>
          <p className="text-xl font-bold text-emerald-700 mt-1">{fmtBHD(buckets.current)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">31–60 Days</p>
          <p className="text-xl font-bold text-amber-700 mt-1">{fmtBHD(buckets.d30_60)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">Over 60 Days</p>
          <p className="text-xl font-bold text-red-700 mt-1">{fmtBHD(buckets.d61_90+buckets.over90)}</p>
        </Card>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading accounts receivable…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load accounts receivable. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-muted/20">
            <h2 className="font-semibold">{source === "back_office" ? "Back-office Open Invoices" : "Legacy Open Invoices"}</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Invoice No","Customer","Date","Due Date","Amount Due","Paid","Status","Age",""].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                   <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No open invoices in this source</td></tr>
                ) : filtered.map((inv:any)=>{
                  const age = ageLabel(agingDate(inv));
                  const amt = amountDue(inv);
                  return (
                    <tr key={inv.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{inv.no||inv.invoice_number}</td>
                      <td className="px-4 py-3 font-medium">{inv.customer_name||inv.customer_name_full||"—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">{inv.date||inv.invoice_date}</td>
                      <td className="px-4 py-3 text-muted-foreground">{inv.due_date||"—"}</td>
                      <td className="px-4 py-3 font-semibold">{fmtBHD(amt)}</td>
                       <td className="px-4 py-3">{fmtBHD(Number(inv.paid_amount ?? inv.paidAmount ?? 0))}</td>
                      <td className="px-4 py-3"><Badge variant="outline" className="text-xs">{inv.status}</Badge></td>
                      <td className="px-4 py-3"><Badge variant="outline" className={`text-xs ${age.color}`}>{age.label}</Badge></td>
                       <td className="px-4 py-3"><Button size="sm" variant="outline" className="rounded-lg" data-testid={`button-record-receipt-${inv.id}`} onClick={() => openReceipt(inv)}><Receipt className="w-3.5 h-3.5 mr-1" />Receipt</Button></td>
                    </tr>
                  );
                })}
              </tbody>
              {filtered.length > 0 && (
                <tfoot className="bg-muted/20 border-t font-bold">
                  <tr>
                    <td colSpan={4} className="px-4 py-3 text-right">Filtered Open Amount</td>
                    <td className="px-4 py-3">{fmtBHD(filteredOutstanding)}</td>
                     <td colSpan={3}/>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}
      {!isLoading && data !== undefined && <OpeningBalanceSummary party="customer" search={search} lines={(data as any)?.opening_balances ?? (data as any)?.openingBalances} />}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh accounts receivable. Showing the last loaded data.</p>
      )}

      <div className="grid grid-cols-2 gap-4">
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Invoices Marked Paid</p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalMarkedPaid)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{paidInvoices.length} paid statuses; not a cash-receipt total</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Marked-Paid Share</p>
          <p className="text-2xl font-bold mt-1">
            {(totalMarkedPaid + invoiceOutstanding) > 0
              ? ((totalMarkedPaid/(totalMarkedPaid+invoiceOutstanding))*100).toFixed(1)
              : "0.0"}%
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">Based on invoice status and open amount</p>
        </Card>
      </div>
      <Dialog open={!!receiptInvoice} onOpenChange={open => !open && setReceiptInvoice(null)}>
        <DialogContent className="rounded-2xl sm:max-w-[480px]">
          <DialogHeader><DialogTitle>Record Receipt</DialogTitle><DialogDescription>Record a payment against {receiptInvoice?.no ?? receiptInvoice?.invoice_number ?? "this invoice"}.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            <div><Label htmlFor="receipt-date">Date</Label><Input id="receipt-date" data-testid="input-receipt-date" type="date" value={receiptForm.date} onChange={e => setReceiptForm(f => ({ ...f, date: e.target.value }))} /></div>
            <div><Label htmlFor="receipt-amount">Amount</Label><Input id="receipt-amount" data-testid="input-receipt-amount" type="number" min="0.001" step="0.001" value={receiptForm.amount} onChange={e => setReceiptForm(f => ({ ...f, amount: e.target.value }))} /></div>
            <div><Label htmlFor="receipt-method">Payment method</Label><select id="receipt-method" data-testid="select-receipt-payment-method" value={receiptForm.paymentMethodId} onChange={e => setReceiptForm(f => ({ ...f, paymentMethodId: e.target.value }))} className="w-full rounded-xl border bg-background px-3 py-2 text-sm"><option value="">Select method</option>{(paymentMethods as any[]).filter(m => m.enabled !== false).map(m => <option key={m.id} value={m.id}>{m.name ?? m.label ?? m.method}</option>)}</select></div>
            <div><Label htmlFor="receipt-reference">Reference (optional)</Label><Input id="receipt-reference" data-testid="input-receipt-reference" value={receiptForm.reference} onChange={e => setReceiptForm(f => ({ ...f, reference: e.target.value }))} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setReceiptInvoice(null)}>Cancel</Button><Button data-testid="button-save-receipt" onClick={saveReceipt} disabled={receiptMutation.isPending}>{receiptMutation.isPending ? "Saving…" : "Record Receipt"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={payoutDialogOpen} onOpenChange={setPayoutDialogOpen}>
        <DialogContent className="rounded-2xl sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>Record Delivery Platform Payout</DialogTitle>
            <DialogDescription>Enter the actual amount shown as received on the platform statement. This is not posted to the finance ledger.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4 py-3 sm:grid-cols-2">
            <div><Label htmlFor="delivery-payout-form-platform">Platform</Label><select id="delivery-payout-form-platform" value={payoutForm.platform} onChange={e => setPayoutForm(f => ({ ...f, platform: e.target.value }))} className="h-10 w-full rounded-xl border bg-background px-3 text-sm"><option value="">Select platform</option>{payoutPlatforms.map(platform => <option key={platform.id} value={platform.id}>{platform.name}</option>)}</select></div>
            <div><Label htmlFor="delivery-payout-form-branch">Branch</Label><select id="delivery-payout-form-branch" value={payoutForm.branch} onChange={e => setPayoutForm(f => ({ ...f, branch: e.target.value }))} className="h-10 w-full rounded-xl border bg-background px-3 text-sm"><option value="">Select branch</option>{payoutBranches.map(branch => <option key={branch} value={branch}>{branch}</option>)}</select></div>
            <div><Label htmlFor="delivery-payout-form-date">Payout date</Label><Input id="delivery-payout-form-date" type="date" value={payoutForm.payoutDate} onChange={e => setPayoutForm(f => ({ ...f, payoutDate: e.target.value }))} /></div>
            <div><Label htmlFor="delivery-payout-form-amount">Amount received (BHD)</Label><Input id="delivery-payout-form-amount" type="number" min="0.001" step="0.001" value={payoutForm.amountReceived} onChange={e => setPayoutForm(f => ({ ...f, amountReceived: e.target.value }))} placeholder="0.000" /></div>
            <div><Label htmlFor="delivery-payout-form-fees">Platform fees (BHD)</Label><Input id="delivery-payout-form-fees" type="number" min="0" step="0.001" value={payoutForm.platformFees} onChange={e => setPayoutForm(f => ({ ...f, platformFees: e.target.value }))} placeholder="0.000" /></div>
            <div><Label htmlFor="delivery-payout-form-adjustments">Adjustments (BHD)</Label><Input id="delivery-payout-form-adjustments" type="number" step="0.001" value={payoutForm.adjustments} onChange={e => setPayoutForm(f => ({ ...f, adjustments: e.target.value }))} placeholder="0.000" /><p className="mt-1 text-xs text-muted-foreground">Use a negative value for deductions and positive for additions.</p></div>
            <div><Label htmlFor="delivery-payout-form-period-from">Sales period from</Label><Input id="delivery-payout-form-period-from" type="date" value={payoutForm.periodFrom} onChange={e => setPayoutForm(f => ({ ...f, periodFrom: e.target.value }))} /></div>
            <div><Label htmlFor="delivery-payout-form-period-to">Sales period to</Label><Input id="delivery-payout-form-period-to" type="date" value={payoutForm.periodTo} onChange={e => setPayoutForm(f => ({ ...f, periodTo: e.target.value }))} /></div>
            <div><Label htmlFor="delivery-payout-form-reference">Platform payout reference</Label><Input id="delivery-payout-form-reference" value={payoutForm.payoutReference} onChange={e => setPayoutForm(f => ({ ...f, payoutReference: e.target.value }))} maxLength={120} /></div>
            <div><Label htmlFor="delivery-payout-form-bank-reference">Bank reference (optional)</Label><Input id="delivery-payout-form-bank-reference" value={payoutForm.bankReference} onChange={e => setPayoutForm(f => ({ ...f, bankReference: e.target.value }))} maxLength={120} /></div>
            <div className="sm:col-span-2"><Label htmlFor="delivery-payout-form-notes">Notes (optional)</Label><Input id="delivery-payout-form-notes" value={payoutForm.notes} onChange={e => setPayoutForm(f => ({ ...f, notes: e.target.value }))} maxLength={500} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayoutDialogOpen(false)}>Cancel</Button>
            <Button data-testid="button-save-delivery-payout" onClick={savePayout} disabled={payoutMutation.isPending}>{payoutMutation.isPending ? "Saving…" : "Record payout"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
