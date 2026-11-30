import { useEffect, useRef, useState } from "react";
import { Search, Plus, Download, CreditCard } from "lucide-react";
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
import { fmtBHD, type VendorPayment, type PaymentMethod } from "@/data/shared-data";
import { api } from "@/lib/api";
import { NavigationContextBreadcrumb } from "@/components/navigation-context-breadcrumb";

const METHODS: PaymentMethod[] = ["Bank Transfer", "Cheque", "Cash"];

const STATUS_COLORS: Record<VendorPayment["status"], string> = {
  Pending:   "bg-amber-100 text-amber-700 border-amber-200",
  Processed: "bg-blue-100 text-blue-700 border-blue-200",
  Cleared:   "bg-teal-100 text-teal-700 border-teal-200",
  Completed: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Cancelled: "bg-red-100 text-red-600 border-red-200",
};

const METHOD_COLORS: Record<PaymentMethod, string> = {
  "Bank Transfer": "bg-blue-100 text-blue-700 border-blue-200",
  "Cheque":        "bg-indigo-100 text-indigo-700 border-indigo-200",
  "Cash":          "bg-emerald-100 text-emerald-700 border-emerald-200",
};

const OPAQUE_BANK_ID = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{24}|[0-9a-f]{32,})$/i;
const OPAQUE_DOCUMENT_ID = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{24}|[0-9a-f]{32,})$/i;

function readableDocumentNumber(value: unknown): string {
  const text = String(value ?? "").trim();
  return text && !OPAQUE_DOCUMENT_ID.test(text) ? text : "";
}

function paymentAccountLabel(payment: VendorPayment, banks: Record<string, any>[]): string {
  if (payment.method === "Cash") return "Cash";
  const savedBank = String(payment.bank ?? "").trim();
  if (!savedBank) return "Bank account not specified";

  const matchedBank = banks.find(bank =>
    [bank.id, bank.code, bank.name, bank.bankName, bank.bank_name]
      .some(value => value != null && String(value).trim() === savedBank),
  );
  if (matchedBank) {
    const name = [matchedBank.name, matchedBank.bank_name, matchedBank.bankName, matchedBank.code]
      .find(value => value != null && String(value).trim() && !OPAQUE_BANK_ID.test(String(value).trim()));
    return name ? String(name).trim() : "Bank account name unavailable";
  }

  return OPAQUE_BANK_ID.test(savedBank) ? "Bank account name unavailable" : savedBank;
}

export default function VendorPayments() {
  const { toast } = useToast();
  const [search, setSearch]       = useState("");
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<VendorPayment["status"] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewPayment, setViewPayment] = useState<VendorPayment | null>(null);
  const [completion, setCompletion] = useState<{ payment: VendorPayment; invoiceId: string; confirmed: boolean } | null>(null);

  const [form, setForm] = useState<Partial<VendorPayment> & { purchaseInvoiceId?: number; bank?: string }>({
    id: crypto.randomUUID(),
    vendorId: "",
    method:   "Bank Transfer",
    status:   "Pending",
    currency: "BHD",
  });

  const { data: payments = [], isLoading: paymentsLoading } = useQuery({ queryKey: ["vendor-payments"], queryFn: api.vendorPayments.list, refetchInterval: 30_000 });
  const sourceLinkHandled = useRef(false);
  useEffect(() => {
    if (sourceLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("paymentId");
    const requestedNo = params.get("paymentNo");
    if (!requestedId && !requestedNo) {
      sourceLinkHandled.current = true;
      return;
    }
    if (paymentsLoading) return;
    sourceLinkHandled.current = true;
    const requested = (payments as VendorPayment[]).find(payment =>
      (requestedId && String(payment.id) === requestedId)
      || (requestedNo && (payment.paymentNo === requestedNo || payment.no === requestedNo)),
    );
    if (requested) setViewPayment(requested);
    else setSearch(requestedNo || requestedId || "");
  }, [payments, paymentsLoading]);
  const { data: vendors = [] } = useQuery<any[]>({ queryKey: ["vendors"], queryFn: api.vendors.list });
  const { data: paymentOptions, isError: optionsError } = useQuery({ queryKey: ["supplier-payment-options"], queryFn: api.vendorPayments.options, refetchInterval: 30_000 });
  const invoices: any[] = paymentOptions?.invoices ?? [];
  const { data: purchaseOrders = [] } = useQuery<any[]>({
    queryKey: ["purchase-orders"],
    queryFn: api.purchaseOrders.list,
    enabled: Boolean(viewPayment),
    staleTime: 60_000,
  });
  const completionInvoices = completion
    ? invoices.filter(invoice =>
        invoice.postingStatus === "Posted"
        && Number(invoice.outstandingAmount) > 0
        && String(invoice.vendor ?? "").trim().toLowerCase() === String(completion.payment.vendorName ?? "").trim().toLowerCase())
    : [];
  const selectedCompletionInvoice = completionInvoices.find(invoice => String(invoice.id) === completion?.invoiceId);
  const completionAmount = Number(completion?.payment.amount ?? 0);
  const completionFitsBalance = Boolean(selectedCompletionInvoice)
    && completionAmount > 0
    && completionAmount <= Number(selectedCompletionInvoice?.outstandingAmount ?? 0) + 0.0005;
  const completionHasPaymentDetails = completion?.payment.method === "Cash"
    || Boolean(completion?.payment.bank && completion.payment.reference?.trim());

  const createMutation = useMutation({
    mutationFn: (data: Partial<VendorPayment>) => api.vendorPayments.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries();
      queryClient.invalidateQueries({ queryKey: ["vendor-payments"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-payable"] });
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/procurement/workspace"] });
      toast({ title: "Payment Recorded", description: `${saved.paymentNo ?? ""} added.` });
      setCreateOpen(false);
      setForm({ id: crypto.randomUUID(), vendorId: (vendors as any[])[0]?.id ?? "", method: "Bank Transfer", status: "Pending", currency: "BHD" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<VendorPayment> }) => api.vendorPayments.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries();
      toast({ title: "Payment Updated", description: "The saved payment and accounting balances have been refreshed." });
      queryClient.invalidateQueries({ queryKey: ["vendor-payments"] });
      queryClient.invalidateQueries({ queryKey: ["accounts-payable"] });
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/procurement/workspace"] });
      setCompletion(null);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = (payments as VendorPayment[]).filter(p => {
    const q = search.toLowerCase();
    const matchQ =
      (p.vendorName ?? "").toLowerCase().includes(q) ||
      (p.reference ?? "").toLowerCase().includes(q) ||
      (p.paymentNo ?? "").toLowerCase().includes(q);
    return matchQ && (!statusFilter || p.status === statusFilter);
  });

  const totalPaid      = (payments as VendorPayment[]).filter(p => p.status === "Completed").reduce((s, p) => s + Number(p.amount), 0);
  const totalPending   = (payments as VendorPayment[]).filter(p => p.status === "Pending").reduce((s, p) => s + Number(p.amount), 0);
  const totalProcessed = (payments as VendorPayment[]).filter(p => p.status === "Processed").reduce((s, p) => s + Number(p.amount), 0);
  const linkedPaymentInvoice = viewPayment
    ? invoices.find(invoice => String(invoice.id) === String(viewPayment.purchaseInvoiceId))
    : undefined;
  const supplierInvoiceNo = readableDocumentNumber(linkedPaymentInvoice?.no ?? linkedPaymentInvoice?.invoiceNo);
  const explicitPurchaseOrderRef = String(viewPayment?.poRef ?? viewPayment?.poNumber ?? "").trim();
  const invoicePurchaseOrderRef = String(linkedPaymentInvoice?.purchase_order_no ?? linkedPaymentInvoice?.purchaseOrderNo ?? "").trim();
  const matchedPurchaseOrder = (purchaseOrders as any[]).find(order =>
    [explicitPurchaseOrderRef, invoicePurchaseOrderRef].some(reference => reference && (
      String(order.id) === reference || String(order.no) === reference || String(order.poNumber) === reference
    )),
  );
  const supplierPurchaseOrderNo = readableDocumentNumber(
    matchedPurchaseOrder?.no
      ?? matchedPurchaseOrder?.poNumber
      ?? invoicePurchaseOrderRef
      ?? explicitPurchaseOrderRef,
  );
  const supplierPurchaseOrderId = matchedPurchaseOrder?.id
    ?? (!supplierPurchaseOrderNo && OPAQUE_DOCUMENT_ID.test(explicitPurchaseOrderRef) ? explicitPurchaseOrderRef : "");
  const supplierInvoiceHref = viewPayment?.purchaseInvoiceId != null
    ? `/procurement/purchase-entry?purchaseId=${encodeURIComponent(String(viewPayment.purchaseInvoiceId))}${supplierInvoiceNo ? `&purchaseNo=${encodeURIComponent(supplierInvoiceNo)}` : ""}&from=vendor-payment`
    : "";
  const supplierPurchaseOrderHref = supplierPurchaseOrderId || supplierPurchaseOrderNo
    ? `/procurement/orders?${supplierPurchaseOrderId ? `poId=${encodeURIComponent(String(supplierPurchaseOrderId))}&` : ""}${supplierPurchaseOrderNo ? `poNo=${encodeURIComponent(supplierPurchaseOrderNo)}` : ""}`
    : "";

  const handleSave = () => {
    if (!form.vendorId || !Number.isFinite(form.amount) || Number(form.amount) <= 0) {
      toast({ title: "Validation Error", description: "Vendor and Amount are required.", variant: "destructive" });
      return;
    }
    const vendor = (vendors as any[]).find(v => v.id === form.vendorId);
    if (form.status === "Completed" && !form.purchaseInvoiceId) {
      toast({ title: "Supplier invoice required", description: "Select a finalized invoice before completing payment.", variant: "destructive" });
      return;
    }
    if (form.status === "Completed" && form.method !== "Cash" && (!form.bank || !form.reference?.trim())) {
      toast({ title: "Bank details required", description: "Select the paying bank account and enter the payment reference.", variant: "destructive" });
      return;
    }
    const selectedOrder = invoices.find(i => i.id === form.purchaseInvoiceId);
    if (form.status === "Completed" && (form.currency ?? "BHD") === "BHD"
        && selectedOrder?.outstandingAmount != null
        && Number(form.amount) > Number(selectedOrder.outstandingAmount) + 0.0005) {
      toast({ title: "Amount exceeds the remaining payable", description: `Available after payments and confirmed supplier credits: ${fmtBHD(Number(selectedOrder.outstandingAmount))}.`, variant: "destructive" });
      return;
    }
    createMutation.mutate({
      ...form,
      vendorName: vendor?.name ?? "",
      currency: "BHD",
    });
  };

  const openCompletion = (payment: VendorPayment) => {
    setCompletion({
      payment,
      invoiceId: payment.purchaseInvoiceId == null ? "" : String(payment.purchaseInvoiceId),
      confirmed: false,
    });
  };

  const completePayment = () => {
    if (!completion || !selectedCompletionInvoice || !completionFitsBalance || !completionHasPaymentDetails) return;
    updateMutation.mutate({
      id: completion.payment.id,
      data: { status: "Completed", purchaseInvoiceId: Number(selectedCompletionInvoice.id) },
    });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <NavigationContextBreadcrumb destination="Vendor Payment" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payment</h1>
          <p className="text-muted-foreground text-sm mt-0.5">AP payment register — July 2026</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search payments…" className="pl-9 w-full rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 flex-1 sm:flex-none"><Plus className="w-4 h-4" /> Record Payment</Button>
          <Button variant="outline" className="rounded-xl gap-2"><Download className="w-4 h-4" /> Export</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30"><p className="text-sm text-muted-foreground">Total Payments</p><p className="text-2xl font-bold mt-1">{payments.length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60"><p className="text-sm text-muted-foreground">Paid (Completed)</p><p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalPaid)}</p></Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60"><p className="text-sm text-muted-foreground">Processed</p><p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalProcessed)}</p></Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20 border-amber-200/60"><p className="text-sm text-muted-foreground">Pending</p><p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{fmtBHD(totalPending)}</p></Card>
      </div>

      {/* Outstanding AP notice */}
      {invoices.some(i => i.outstandingAmount > 0) && (
        <Card className="rounded-2xl border border-red-200 bg-red-50 dark:bg-red-900/10 p-4 flex items-start gap-3">
          <CreditCard className="w-5 h-5 text-red-500 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-red-700">Unpaid supplier invoices</p>
            <p className="text-xs text-red-600 mt-0.5">
              {invoices.filter(i => i.outstandingAmount > 0).length} unpaid invoices totalling{" "}
              {fmtBHD(invoices.reduce((s, i) => s + i.outstandingAmount, 0))}.
              Visit Accounts Payable to review invoice balances and ledger reconciliation.
            </p>
          </div>
        </Card>
      )}

      {/* Status filter */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setStatusFilter(null)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${!statusFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All ({payments.length})</button>
        {(["Pending","Processed","Completed","Cancelled"] as VendorPayment["status"][]).map(s => (
          <button key={s} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s} ({payments.filter(p => p.status === s).length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Payment No.</span><span>Vendor</span><span>Date</span><span>Method</span><span>Reference</span><span className="text-right">Amount</span><span>Status</span><span className="text-right">Action</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground"><CreditCard className="w-12 h-12 opacity-20" /><p className="text-sm">No payments found</p></div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(p => (
              <div key={p.id} className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3.5 items-center hover:bg-muted/10 transition-colors">
                <button
                  type="button"
                  className="w-fit text-left text-sm font-mono font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`View details for payment ${p.paymentNo}`}
                  onClick={() => setViewPayment(p)}
                >
                  {p.paymentNo}
                </button>
                <span className="text-sm font-medium text-foreground">{p.vendorName}</span>
                <span className="text-sm text-muted-foreground">{p.paymentDate}</span>
                <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${METHOD_COLORS[p.method]}`}>{p.method}</Badge>
                <span className="text-xs font-mono text-muted-foreground">{p.reference || "—"}</span>
                <span className="text-sm font-semibold font-mono text-right">{fmtBHD(p.amount)}</span>
                <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${STATUS_COLORS[p.status]}`}>{p.status}</Badge>
                <div className="flex justify-end">
                  {["Pending", "Processed"].includes(p.status) && (
                    <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs px-2 text-emerald-600" onClick={() => openCompletion(p)}>Complete</Button>
                  )}
                </div>
              </div>
            ))}
            {filtered.map(p => (
              <div key={`m-${p.id}`} className="md:hidden px-4 py-3 space-y-1.5">
                <div className="flex items-start justify-between">
                  <div>
                    <button
                      type="button"
                      className="text-left text-sm font-mono font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`View details for payment ${p.paymentNo}`}
                      onClick={() => setViewPayment(p)}
                    >
                      {p.paymentNo}
                    </button>
                    <p className="text-xs text-muted-foreground">{p.vendorName}</p>
                  </div>
                  <Badge variant="outline" className={`text-[9px] font-semibold border ${STATUS_COLORS[p.status]}`}>{p.status}</Badge>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{p.paymentDate} · {p.method}</span>
                  <span className="font-semibold text-foreground">{fmtBHD(p.amount)}</span>
                </div>
                {["Pending", "Processed"].includes(p.status) && (
                  <Button variant="outline" size="sm" className="mt-1 h-8 text-xs text-emerald-700" onClick={() => openCompletion(p)}>Complete payment</Button>
                )}
              </div>
            ))}
          </div>
        )}
        {/* Totals */}
        <div className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/30 border-t-2 border-border font-bold text-sm">
          <span className="col-span-5 text-primary">TOTAL</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, p) => s + p.amount, 0))}</span>
          <span /><span />
        </div>
      </Card>

      {/* Record Payment dialog */}
      <Dialog open={createOpen} onOpenChange={v => !v && setCreateOpen(false)}>
        <DialogContent className="sm:max-w-[540px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Record Payment</DialogTitle><DialogDescription>Log a new payment made to a supplier.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2"><Label>Vendor *</Label>
                <select value={form.vendorId} onChange={e => setForm(p => ({ ...p, vendorId: e.target.value, purchaseInvoiceId: undefined }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">Select supplier</option>
                  {(vendors as any[]).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Amount (BHD) *</Label><Input type="number" min="0" step="0.001" value={form.amount ?? ""} onChange={e => setForm(p => ({ ...p, amount: Number(e.target.value) }))} placeholder="0.000" className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Payment Method</Label>
                <select value={form.method} onChange={e => setForm(p => ({ ...p, method: e.target.value as PaymentMethod }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {METHODS.map(m => <option key={m}>{m}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Payment Date</Label><Input type="date" value={form.paymentDate ?? ""} onChange={e => setForm(p => ({ ...p, paymentDate: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Status</Label>
                <select value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as VendorPayment["status"] }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="Pending">Pending</option><option value="Processed">Processed</option><option value="Completed">Completed</option>
                </select>
              </div>
              <div className="space-y-2 col-span-2"><Label>Reference</Label><Input value={form.reference ?? ""} onChange={e => setForm(p => ({ ...p, reference: e.target.value }))} placeholder="TRF / CHQ / PO reference" className="rounded-xl font-mono text-sm" /></div>
               <div className="space-y-2 col-span-2"><Label>Supplier Invoice{form.status === "Completed" ? " *" : ""}</Label>
                 <select value={form.purchaseInvoiceId ?? ""} onChange={e => setForm(p => ({ ...p, purchaseInvoiceId: e.target.value ? Number(e.target.value) : undefined }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                   <option value="">Select finalized invoice</option>
                   {invoices.filter(i => i.postingStatus === "Posted" && i.outstandingAmount > 0).filter(i => {
                     const vendor = (vendors as any[]).find(v => v.id === form.vendorId);
                     return vendor && String(i.vendor).trim().toLowerCase() === String(vendor.name).trim().toLowerCase();
                   }).map(i => <option key={i.id} value={i.id}>{i.no} — {i.branch || "Unassigned"} — Remaining {fmtBHD(i.outstandingAmount)}</option>)}
                 </select>
                 <p className="text-xs text-muted-foreground">Only finalized invoices with posted accounting and an unpaid balance are available. Approved is not finalized: move it to Received in Vendor Invoice Register first.</p>
                 {optionsError && <p role="alert" className="text-xs text-destructive">Unable to load invoice balances. Try again before recording payment.</p>}
               </div>
              {form.method !== "Cash" && <div className="space-y-2 col-span-2"><Label>Paying Bank Account *</Label>
                <select value={form.bank ?? ""} onChange={e => setForm(p => ({ ...p, bank: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select bank account</option>
                  {(paymentOptions?.banks ?? []).map((b: any) => <option key={b.id} value={b.id}>{b.name || b.bankName}</option>)}
                </select>
              </div>}
              <div className="space-y-2 col-span-2"><Label>Notes</Label><Input value={form.notes ?? ""} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional notes" className="rounded-xl" /></div>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending || optionsError} className="rounded-xl bg-primary hover:bg-primary/90">Record Payment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(completion)} onOpenChange={open => !open && setCompletion(null)}>
        <DialogContent className="sm:max-w-[540px] rounded-2xl">
          <DialogHeader>
            <DialogTitle>Complete vendor payment</DialogTitle>
            <DialogDescription>
              This will post a payment journal, debit Accounts Payable, credit the selected bank or cash account, and update the invoice balance.
            </DialogDescription>
          </DialogHeader>
          {completion && (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border bg-muted/20 p-4 text-sm">
                <p><span className="text-muted-foreground">Payment:</span> <strong className="font-mono">{completion.payment.paymentNo}</strong></p>
                <p className="mt-1"><span className="text-muted-foreground">Vendor:</span> {completion.payment.vendorName}</p>
                <p className="mt-1"><span className="text-muted-foreground">Amount:</span> <strong>{fmtBHD(completionAmount)}</strong></p>
                <p className="mt-1"><span className="text-muted-foreground">Method:</span> {completion.payment.method} · {paymentAccountLabel(completion.payment, paymentOptions?.banks ?? [])}</p>
                <p className="mt-1"><span className="text-muted-foreground">Reference:</span> {completion.payment.reference || "—"}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="completion-invoice">Finalized supplier invoice *</Label>
                <select
                  id="completion-invoice"
                  value={completion.invoiceId}
                  onChange={event => setCompletion(current => current ? { ...current, invoiceId: event.target.value, confirmed: false } : current)}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
                  disabled={optionsError || updateMutation.isPending}
                >
                  <option value="">Select posted invoice</option>
                  {completionInvoices.map(invoice => (
                    <option key={invoice.id} value={String(invoice.id)}>
                      {invoice.no} — {invoice.branch || "Unassigned"} — Remaining {fmtBHD(Number(invoice.outstandingAmount))}
                    </option>
                  ))}
                </select>
                {optionsError ? (
                  <p role="alert" className="text-xs text-destructive">Invoice balances could not be loaded. Refresh and try again.</p>
                ) : completionInvoices.length === 0 ? (
                  <p className="text-xs text-amber-700">No posted, unpaid invoice for this vendor is available. Finalize the invoice first; do not create a duplicate payment.</p>
                ) : selectedCompletionInvoice && !completionFitsBalance ? (
                  <p role="alert" className="text-xs text-destructive">The payment is greater than this invoice’s remaining balance.</p>
                ) : null}
                {!completionHasPaymentDetails && (
                  <p role="alert" className="text-xs text-destructive">A bank account and payment reference are required before this bank payment can be posted.</p>
                )}
              </div>
              <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
                <input
                  type="checkbox"
                  checked={completion.confirmed}
                  onChange={event => setCompletion(current => current ? { ...current, confirmed: event.target.checked } : current)}
                  disabled={updateMutation.isPending}
                  className="mt-0.5"
                />
                <span>I confirm this payment was actually sent and the details above are correct.</span>
              </label>
            </div>
          )}
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCompletion(null)} disabled={updateMutation.isPending} className="rounded-xl">Cancel</Button>
            <Button
              onClick={completePayment}
              disabled={!completion?.confirmed || !completionFitsBalance || !completionHasPaymentDetails || optionsError || updateMutation.isPending}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800"
            >
              {updateMutation.isPending ? "Posting…" : "Complete payment and post"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!viewPayment} onOpenChange={open => !open && setViewPayment(null)}>
        <DialogContent className="rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <NavigationContextBreadcrumb destination="Vendor Payment" />
            <DialogTitle>{viewPayment?.paymentNo}</DialogTitle>
            <DialogDescription>Vendor payment · {viewPayment?.vendorName}</DialogDescription>
          </DialogHeader>
          {viewPayment && (
            <dl className="grid grid-cols-3 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Date</dt><dd className="col-span-2">{viewPayment.paymentDate}</dd>
              <dt className="text-muted-foreground">Status</dt><dd className="col-span-2">{viewPayment.status}</dd>
              <dt className="text-muted-foreground">Amount</dt><dd className="col-span-2">{viewPayment.currency || "BHD"} {Number(viewPayment.amount).toFixed(3)}</dd>
              <dt className="text-muted-foreground">Method</dt><dd className="col-span-2">{viewPayment.method}</dd>
              <dt className="text-muted-foreground">Paid from</dt><dd className="col-span-2">{paymentAccountLabel(viewPayment, paymentOptions?.banks ?? [])}</dd>
              <dt className="text-muted-foreground">Payment reference</dt><dd className="col-span-2">{viewPayment.reference || "—"}</dd>
              <dt className="text-muted-foreground">Purchase order</dt>
              <dd className="col-span-2">
                {supplierPurchaseOrderHref
                  ? <a className="text-primary underline-offset-2 hover:underline" href={supplierPurchaseOrderHref}>{supplierPurchaseOrderNo || "Open purchase order"}</a>
                  : "Not linked"}
              </dd>
              <dt className="text-muted-foreground">Supplier invoice</dt>
              <dd className="col-span-2">
                {supplierInvoiceHref
                  ? <a className="text-primary underline-offset-2 hover:underline" href={supplierInvoiceHref}>{supplierInvoiceNo || "Open supplier invoice"}</a>
                  : "Not linked"}
              </dd>
              <dt className="text-muted-foreground">Notes</dt><dd className="col-span-2">{viewPayment.notes || "—"}</dd>
            </dl>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewPayment(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
