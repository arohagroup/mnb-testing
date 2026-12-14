import { useState } from "react";
import { Search, Receipt } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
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
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<"back_office" | "legacy">("back_office");
  const [receiptInvoice, setReceiptInvoice] = useState<any | null>(null);
  const [receiptForm, setReceiptForm] = useState({ date: new Date().toISOString().slice(0, 10), amount: "", paymentMethodId: "", reference: "" });
  const [deliverySalesFilters, setDeliverySalesFilters] = useState({ from: "", to: "", branch: "all", platform: "all" });
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ["accounts-receivable"], queryFn: api.finance.accountsReceivable });
  const deliverySalesQuery = useQuery({
    queryKey: ["delivery-partner-sales", deliverySalesFilters],
    queryFn: () => api.finance.deliveryPartnerSales(deliverySalesFilters),
    enabled: !deliverySalesFilters.from || !deliverySalesFilters.to || deliverySalesFilters.from <= deliverySalesFilters.to,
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
  const deliverySalesData = deliverySalesQuery.data as any;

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
        <div className="border-b bg-muted/20 px-5 py-4">
          <h2 className="font-semibold">Delivery Partner Sales</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Sums partner orders already stored in the app and marked Delivered. This is order sales, not confirmation that a partner has paid or settled.
          </p>
        </div>
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><Label htmlFor="delivery-sales-from">From date</Label><Input id="delivery-sales-from" type="date" value={deliverySalesFilters.from} onChange={e => setDeliverySalesFilters(f => ({ ...f, from: e.target.value }))} /></div>
            <div><Label htmlFor="delivery-sales-to">To date</Label><Input id="delivery-sales-to" type="date" value={deliverySalesFilters.to} onChange={e => setDeliverySalesFilters(f => ({ ...f, to: e.target.value }))} /></div>
            <div>
              <Label htmlFor="delivery-sales-branch">Branch</Label>
              <select id="delivery-sales-branch" value={deliverySalesFilters.branch} onChange={e => setDeliverySalesFilters(f => ({ ...f, branch: e.target.value }))} className="h-10 w-full rounded-xl border bg-background px-3 text-sm">
                <option value="all">All available branches</option>
                {(deliverySalesData?.branches ?? []).map((branch: string) => <option key={branch} value={branch}>{branch}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="delivery-sales-platform">Platform</Label>
              <select id="delivery-sales-platform" value={deliverySalesFilters.platform} onChange={e => setDeliverySalesFilters(f => ({ ...f, platform: e.target.value }))} className="h-10 w-full rounded-xl border bg-background px-3 text-sm">
                <option value="all">All partners</option>
                {(deliverySalesData?.platforms ?? []).map((platform: any) => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
              </select>
            </div>
          </div>
          {deliverySalesFilters.from && deliverySalesFilters.to && deliverySalesFilters.from > deliverySalesFilters.to && (
            <p role="alert" className="text-sm text-destructive">The start date must be on or before the end date.</p>
          )}
          <p className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
            Live delivery-partner order feeds are not connected yet. This report will update from partner sales only after a real partner feed is connected.
          </p>
          {deliverySalesQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading delivery partner sales…</p>
          ) : deliverySalesQuery.isError ? (
            <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">
              Unable to load delivery partner sales. Please check finance access and delivery-order data.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Card className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Delivered partner-order sales</p>
                  <p className="mt-1 text-xl font-bold text-primary">{fmtBHD(Number(deliverySalesData?.deliveredSalesTotal ?? 0))}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{Number(deliverySalesData?.deliveredOrderCount ?? 0)} delivered orders in this filter</p>
                </Card>
                <Card className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Settlement status</p>
                  <p className="mt-1 text-sm font-semibold">Not shown in this report</p>
                  <p className="mt-1 text-xs text-muted-foreground">A delivered order does not confirm a partner payout.</p>
                </Card>
              </div>
              <DataTable
                data={(deliverySalesData?.deliveredSales ?? []).map((sale: any, index: number) => ({
                  id: `${sale.platform}-${sale.branch}-${index}`,
                  platformName: sale.platformName,
                  branch: sale.branch,
                  orderCount: Number(sale.orderCount ?? 0),
                  grossSales: Number(sale.grossSales ?? 0),
                })) as any[]}
                columns={[
                  { field: "platformName", headerName: "Delivery partner", filterable: true, minWidth: 150, flex: 1.3, cellClass: "font-medium" },
                  { field: "branch", headerName: "Branch", filterable: true, minWidth: 120 },
                  { field: "orderCount", headerName: "Delivered orders", dataType: "number", filterable: true, minWidth: 130 },
                  { field: "grossSales", headerName: "Order sales", dataType: "currency", filterable: true, minWidth: 130, cellClass: "font-semibold" },
                ]}
                exportFilename="delivery_partner_sales"
                emptyMessage="No delivered partner orders found for these filters."
                ariaLabel="Delivered partner order sales"
                getRowId={(row) => String(row.id)}
              />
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
          <div className="p-4">
            <DataTable
              data={filtered.map((inv: any) => {
                const age = ageLabel(agingDate(inv));
                return {
                  ...inv,
                  invoiceNo: inv.no || inv.invoice_number || "",
                  customerDisplay: inv.customer_name || inv.customer_name_full || "—",
                  dateDisplay: inv.date || inv.invoice_date || "",
                  dueDateDisplay: inv.due_date || "",
                  amountDueNum: amountDue(inv),
                  paidAmountNum: Number(inv.paid_amount ?? inv.paidAmount ?? 0),
                  ageLabelText: age.label,
                  ageColor: age.color,
                };
              })}
              columns={[
                { field: "invoiceNo", headerName: "Invoice No", filterable: true, minWidth: 120, cellClass: "font-mono text-xs font-medium text-primary" },
                { field: "customerDisplay", headerName: "Customer", filterable: true, minWidth: 160, flex: 1.5, cellClass: "font-medium" },
                { field: "dateDisplay", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
                { field: "dueDateDisplay", headerName: "Due Date", dataType: "date", minWidth: 110 },
                { field: "amountDueNum", headerName: "Amount Due", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
                { field: "paidAmountNum", headerName: "Paid", dataType: "currency", minWidth: 115 },
                { field: "status", headerName: "Status", filterable: true, minWidth: 105, cellRenderer: ({ value }: { value?: string }) => <Badge variant="outline" className="text-xs">{value}</Badge> },
                {
                  field: "ageLabelText",
                  headerName: "Age",
                  filterable: true,
                  minWidth: 105,
                  cellRenderer: ({ data: inv }: { data?: any }) =>
                    inv ? <Badge variant="outline" className={`text-xs ${inv.ageColor}`}>{inv.ageLabelText}</Badge> : null,
                },
                {
                  colId: "actions",
                  headerName: "",
                  sortable: false,
                  excludeFromExport: true,
                  minWidth: 110,
                  cellRenderer: ({ data: inv }: { data?: any }) =>
                    inv ? (
                      <div className="flex items-center h-full">
                        <Button size="sm" variant="outline" className="h-6 rounded-lg text-xs" data-testid={`button-record-receipt-${inv.id}`} onClick={() => openReceipt(inv)}>
                          <Receipt className="w-3 h-3 mr-1" />Receipt
                        </Button>
                      </div>
                    ) : null,
                },
              ]}
              pinnedBottomRowData={filtered.length > 0 ? [{ dueDateDisplay: "Filtered Open Amount", amountDueNum: filteredOutstanding }] : undefined}
              exportFilename={`accounts_receivable_${source}`}
              emptyMessage="No open invoices in this source"
              ariaLabel="Accounts receivable open invoices"
              getRowId={(row) => String(row.id)}
            />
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
    </div>
  );
}
