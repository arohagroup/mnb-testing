import { accountDisplayLabel, newCodeLabel } from "@/lib/account-hierarchy";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Plus, Search, ExternalLink, AlertTriangle, RotateCcw } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { LOCATION_NAMES } from "@/context/location-context";
import { api } from "@/lib/api";
import { broadcastFinancePostingUpdate, refreshFinancePostingQueries } from "@/lib/finance-query-sync";

const fmtBHD = (value: number) => `BHD ${Number(value || 0).toFixed(3)}`;
const today = () => new Date().toISOString().slice(0, 10);
const amountDue = (invoice: any) => Number(invoice.amount_due ?? invoice.amountDue ?? 0);
const invoiceNumber = (invoice: any) => String(
  invoice.no ?? invoice.invoice_number ?? invoice.invoiceNumber ?? invoice.invoice_no ?? invoice.invoiceNo ?? invoice.id,
);
const invoiceCustomer = (invoice: any) => String(
  invoice.customer_name ?? invoice.customerName ?? invoice.customer_name_full ?? invoice.customerNameFull ?? "Customer",
);

type ReceiptForm = {
  sourceType: "back_office" | "legacy";
  invoiceId: string;
  date: string;
  amount: string;
  paymentMethodId: string;
  reference: string;
};

const blankForm = (): ReceiptForm => ({
  sourceType: "back_office",
  invoiceId: "",
  date: today(),
  amount: "",
  paymentMethodId: "",
  reference: "",
});

export default function ReceiptVoucher() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<ReceiptForm>(blankForm);
  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState("All Branches");
  const [statusFilter, setStatusFilter] = useState("All");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const receiptsQuery = useQuery({ queryKey: ["invoice-receipts"], queryFn: api.invoiceReceipts.list });
  const receivablesQuery = useQuery({ queryKey: ["accounts-receivable"], queryFn: api.finance.accountsReceivable });
  const paymentMethodsQuery = useQuery({ queryKey: ["payment-methods"], queryFn: api.paymentMethods.list });
  const accountsQuery = useQuery({ queryKey: ["accounts"], queryFn: api.accounts.list });
  const mappingsQuery = useQuery({ queryKey: ["finance-account-mappings"], queryFn: api.finance.accountMappings });

  const receipts: any[] = Array.isArray(receiptsQuery.data) ? receiptsQuery.data : [];
  const paymentMethods: any[] = Array.isArray(paymentMethodsQuery.data) ? paymentMethodsQuery.data : [];
  const accounts: any[] = Array.isArray(accountsQuery.data) ? accountsQuery.data : [];
  const mappings: any = mappingsQuery.data ?? {};
  const sourceData = (receivablesQuery.data as any)?.sources;
  const invoices = useMemo(() => {
    const backOfficeSource = sourceData?.backOffice ?? sourceData?.back_office;
    const backOffice = (backOfficeSource?.unpaid ?? []).map((invoice: any) => ({ ...invoice, sourceType: "back_office" as const }));
    const legacy = (sourceData?.legacy?.unpaid ?? []).map((invoice: any) => ({ ...invoice, sourceType: "legacy" as const }));
    return [...backOffice, ...legacy];
  }, [sourceData]);
  const selectedInvoice = invoices.find(invoice => invoice.sourceType === form.sourceType && String(invoice.id) === form.invoiceId);
  const selectedBranch = String(selectedInvoice?.branch ?? selectedInvoice?.location ?? "");
  const selectedBranchMappings = mappings.branchMappings?.[selectedBranch] ?? mappings;
  const selectedPaymentMethod = paymentMethods.find(method => String(method.id) === form.paymentMethodId);
  const depositAccountId = selectedBranchMappings.paymentMethodAccounts?.[form.paymentMethodId]
    ?? mappings.paymentMethodAccounts?.[form.paymentMethodId];
  const depositAccount = accounts.find(account => String(account.id) === String(depositAccountId));
  const receivableAccountId = selectedBranchMappings.accountsReceivable ?? mappings.accountsReceivable;
  const receivableAccount = accounts.find(account => String(account.id) === String(receivableAccountId));
  const accountName = (account: any) => account?.name ?? account?.account_name ?? "";
  const accountLabel = (account: any) => account
    ? accountDisplayLabel({ ...account, name: accountName(account) || "Account" })
    : "";
  const depositAccountLabel = accountLabel(depositAccount);
  const receiptAmount = Math.max(0, Number(form.amount || 0));
  const invoiceOutstanding = selectedInvoice ? amountDue(selectedInvoice) : 0;
  const validReceiptAmount = receiptAmount > 0 && receiptAmount <= invoiceOutstanding;
  const accountingPreviewReady = Boolean(
    selectedInvoice && selectedBranch && form.paymentMethodId && depositAccount && receivableAccount && validReceiptAmount,
  );
  const accountingPreviewMessage = !selectedInvoice
    ? "Select an open invoice to preview its accounting entry."
    : mappingsQuery.isLoading || accountsQuery.isLoading
      ? "Loading the selected branch's account mappings…"
      : mappingsQuery.isError || accountsQuery.isError
        ? "Account mappings could not be loaded. Reload before recording the receipt."
        : !selectedBranch
          ? "This invoice has no branch. Assign an active configured branch before recording a receipt."
        : !form.paymentMethodId
          ? "Select a payment type to identify the deposit account."
          : !depositAccount || !receivableAccount
            ? "A branch account mapping is missing. The receipt may be saved for finance review, but it will not post to the ledger."
            : !validReceiptAmount
              ? "Enter a positive amount no greater than the invoice balance."
              : `Balanced entry ready for ${selectedBranch}.`;

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.invoiceReceipts.create(payload),
    onSuccess: async (saved: any) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["invoice-receipts"], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["accounts-receivable"], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["invoices"], refetchType: "all" }),
        refreshFinancePostingQueries(queryClient),
      ]);
      broadcastFinancePostingUpdate();
      setCreateOpen(false);
      setForm(blankForm());
      toast({
        title: saved?.status === "NeedsReview" ? "Receipt saved for review" : "Receipt recorded and posted",
        description: saved?.status === "NeedsReview"
          ? saved?.reason ?? "The receipt was saved, but its finance entry needs review."
          : "The cash/bank and receivable accounts were updated. The invoice sale was not recorded again.",
      });
    },
    onError: (error: any) => toast({ title: "Could not record receipt", description: error.message, variant: "destructive" }),
  });
  const retryMutation = useMutation({
    mutationFn: (postingEventId: string) => api.finance.retryPostingEvent(postingEventId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["invoice-receipts"], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["accounts-receivable"], refetchType: "all" }),
        refreshFinancePostingQueries(queryClient),
      ]);
      broadcastFinancePostingUpdate();
      toast({ title: "Receipt posting updated", description: "The receipt is now reflected in its finance journal and ledger." });
    },
    onError: (error: any) => toast({ title: "Posting still needs review", description: error.message, variant: "destructive" }),
  });

  const openCreate = () => {
    const firstMethod = paymentMethods.find(method => method.enabled !== false);
    setForm({ ...blankForm(), paymentMethodId: String(firstMethod?.id ?? "") });
    setCreateOpen(true);
  };
  const updateInvoice = (value: string) => {
    const [sourceType, invoiceId] = value.split(":");
    const invoice = invoices.find(item => item.sourceType === sourceType && String(item.id) === invoiceId);
    setForm(current => ({
      ...current,
      sourceType: sourceType === "legacy" ? "legacy" : "back_office",
      invoiceId: invoiceId ?? "",
      amount: invoice ? amountDue(invoice).toFixed(3) : "",
    }));
  };
  const saveReceipt = () => {
    if (!selectedInvoice || !form.date || !form.paymentMethodId || !Number.isFinite(Number(form.amount)) || Number(form.amount) <= 0) {
      toast({ title: "Receipt details required", description: "Select an open invoice, receipt date, positive amount, and enabled payment method.", variant: "destructive" });
      return;
    }
    createMutation.mutate({
      sourceType: form.sourceType,
      invoiceId: form.invoiceId,
      date: form.date,
      amount: Number(form.amount),
      paymentMethodId: form.paymentMethodId,
      ...(form.reference.trim() ? { reference: form.reference.trim() } : {}),
    });
  };

  const filtered = receipts.filter(receipt => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [
      receipt.id, receipt.journalNo, receipt.invoiceNo, receipt.customerName, receipt.reference, receipt.paymentMethodName,
    ].some(value => String(value ?? "").toLowerCase().includes(query));
    return matchesSearch
      && (branchFilter === "All Branches" || receipt.branch === branchFilter)
      && (statusFilter === "All" || receipt.status === statusFilter)
      && (!dateFrom || receipt.date >= dateFrom)
      && (!dateTo || receipt.date <= dateTo);
  });
  const postedTotal = receipts.filter(receipt => receipt.status === "Posted").reduce((total, receipt) => total + Number(receipt.amount || 0), 0);
  const reviewCount = receipts.filter(receipt => receipt.status === "NeedsReview").length;
  const branchOptions = [...LOCATION_NAMES].sort();

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 p-4 pb-20 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="inline-flex h-7 min-w-9 items-center justify-center rounded-md bg-primary/10 px-1 text-[9px] font-bold tracking-tight text-primary">BHD</span>
            <h1 className="text-3xl font-bold tracking-tight">Receipt Voucher</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Record invoice collections and review their linked finance posting.</p>
        </div>
        <Button onClick={openCreate} disabled={receivablesQuery.isLoading || receivablesQuery.isError || paymentMethodsQuery.isLoading || paymentMethodsQuery.isError}>
          <Plus className="mr-2 h-4 w-4" /> New Receipt
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl p-5">
          <p className="text-sm text-muted-foreground">Posted receipts</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{fmtBHD(postedTotal)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{receipts.filter(receipt => receipt.status === "Posted").length} receipts · does not add revenue again</p>
        </Card>
        <Card className="rounded-2xl p-5">
          <p className="text-sm text-muted-foreground">Needs finance review</p>
          <p className={`mt-1 text-2xl font-bold ${reviewCount ? "text-amber-700" : ""}`}>{reviewCount}</p>
          <p className="mt-1 text-xs text-muted-foreground">Missing or invalid account mappings are not posted to the ledger.</p>
        </Card>
      </div>

      <Card className="rounded-2xl p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search receipts" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search receipt, invoice, customer or reference" className="pl-9" />
          </div>
          <select aria-label="Filter by branch" value={branchFilter} onChange={event => setBranchFilter(event.target.value)} className="h-10 min-w-0 rounded-md border bg-background px-3 text-sm">
            <option>All Branches</option>
            {branchOptions.map(branch => <option key={branch}>{branch}</option>)}
          </select>
          <select aria-label="Filter by posting status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="h-10 min-w-0 rounded-md border bg-background px-3 text-sm">
            {["All", "Posted", "NeedsReview"].map(status => <option key={status} value={status}>{status === "NeedsReview" ? "Needs Review" : status}</option>)}
          </select>
          <div className="relative min-w-0">
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">From</span>
            <Input aria-label="Date from" type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} className="min-w-0 pl-12" />
          </div>
          <div className="relative min-w-0">
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">To</span>
            <Input aria-label="Date to" type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} className="min-w-0 pl-8" />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>{filtered.length} receipt{filtered.length === 1 ? "" : "s"}</span>
          <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setBranchFilter("All Branches"); setStatusFilter("All"); setDateFrom(""); setDateTo(""); }}>Clear filters</Button>
        </div>
      </Card>

      <Card className="overflow-hidden rounded-2xl">
        {receiptsQuery.isLoading ? (
          <div className="p-12 text-center text-sm text-muted-foreground">Loading receipt vouchers…</div>
        ) : receiptsQuery.isError ? (
          <div role="alert" className="p-8 text-center text-sm text-destructive">Could not load receipt vouchers. Please retry.</div>
        ) : (
          <div className="p-4">
            <DataTable
              data={filtered.map(receipt => ({
                ...receipt,
                receiptCode: receipt.journalNo || `RV${String(receipt.date ?? "").slice(0, 4) || new Date().getFullYear()}-${String(receipt.date ?? "").slice(5, 7) || String(new Date().getMonth() + 1).padStart(2, "0")}-${String(receipt.id).slice(0, 6).toUpperCase()}`,
                journalVoucherNo: receipt.journalNo || "—",
                invoiceCustomerDisplay: `${receipt.invoiceNo} · ${receipt.customerName || "—"}`,
                payRefDisplay: [receipt.paymentMethodName || "—", receipt.reference].filter(Boolean).join(" · "),
                amountNum: Number(receipt.amount ?? 0),
                statusDisplay: receipt.status === "NeedsReview" ? "Needs Review" : receipt.status,
              }))}
              columns={[
                { field: "receiptCode", headerName: "Voucher No.", filterable: true, minWidth: 145, cellClass: "font-mono text-xs font-medium" },
                { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
                { field: "branch", headerName: "Branch", filterable: true, minWidth: 115 },
                { field: "invoiceCustomerDisplay", headerName: "Invoice / Customer", filterable: true, minWidth: 185, flex: 1.5, cellClass: "font-medium" },
                { field: "payRefDisplay", headerName: "Pay Type / Reference", minWidth: 155, flex: 1.2 },
                { field: "amountNum", headerName: "Amount", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
                {
                  field: "statusDisplay",
                  headerName: "Status",
                  filterable: true,
                  minWidth: 145,
                  cellRenderer: ({ data: receipt }: { data?: any }) =>
                    receipt ? (
                      <div className="flex items-center gap-1.5 h-full">
                        <Badge variant="outline" className={receipt.status === "Posted" ? "border-emerald-300 text-emerald-700" : "border-amber-300 text-amber-700"}>
                          {receipt.statusDisplay}
                        </Badge>
                        {receipt.status === "NeedsReview" && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            disabled={retryMutation.isPending}
                            onClick={() => retryMutation.mutate(receipt.postingEventId)}
                          >
                            <RotateCcw className="mr-1 h-3 w-3" /> Retry
                          </Button>
                        )}
                      </div>
                    ) : null,
                },
                {
                  field: "journalVoucherNo",
                  headerName: "Journal Voucher No.",
                  filterable: true,
                  minWidth: 155,
                  cellClass: "font-mono text-xs font-medium",
                  cellRenderer: ({ data: receipt }: { data?: any }) =>
                    receipt?.journalId && receipt?.journalNo ? (
                      <Link
                        href={`/finance/journal-entries?journal=${encodeURIComponent(String(receipt.journalId))}&from=receipt-voucher`}
                        className="text-primary hover:underline font-mono text-xs font-medium"
                      >
                        {receipt.journalNo}
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    ),
                },
                {
                  colId: "financeEntry",
                  headerName: "Finance Entry",
                  minWidth: 130,
                  excludeFromExport: true,
                  cellRenderer: ({ data: receipt }: { data?: any }) =>
                    receipt?.journalId ? (
                      <Link
                        href={`/finance/journal-entries?journal=${encodeURIComponent(String(receipt.journalId))}&from=receipt-voucher`}
                        className="inline-flex items-center gap-1 text-primary hover:underline text-xs"
                      >
                        Journal linked <ExternalLink className="h-3 w-3" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-3 w-3" /> Not posted</span>
                    ),
                },
              ]}
              exportFilename="receipt_vouchers"
              emptyMessage="No receipt vouchers match these filters."
              ariaLabel="Receipt vouchers"
              getRowId={(row) => String(row.id)}
            />
          </div>
        )}
      </Card>

      <Card className="border-indigo-200 bg-indigo-50/60 p-4 text-sm text-indigo-950 dark:bg-indigo-950/20 dark:text-indigo-100">
        <strong>Accounting behavior:</strong> a mapped receipt debits the payment-method account and credits Accounts Receivable. The invoice’s original sales and VAT are not posted again. Receipts with missing mappings remain in Needs Review; the current MnB receipt flow does not edit or delete saved receipts.
      </Card>

      <Dialog open={createOpen} onOpenChange={open => { if (!createMutation.isPending) setCreateOpen(open); }}>
      <DialogContent className="w-[calc(100vw-2rem)] max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-[1100px]">
          <DialogHeader>
            <DialogTitle>Receipt Voucher</DialogTitle>
            <DialogDescription>Enter a customer receipt and allocate it to one existing open invoice.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-sm font-semibold">Voucher details</h3>
                <span className="text-xs text-muted-foreground">Voucher ID generated when saved</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-voucher-no">Voucher No.</Label>
                  <Input id="receipt-voucher-no" value="Auto-generated on save (e.g. RV2026-12-001)" readOnly className="bg-muted/30" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-date">Date</Label>
                  <Input id="receipt-date" type="date" value={form.date} onChange={event => setForm(current => ({ ...current, date: event.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-branch">Division / Branch</Label>
                  <Input id="receipt-branch" value={selectedInvoice ? selectedBranch : "Select an invoice"} readOnly className="bg-muted/30" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-source">Invoice source</Label>
                  <select id="receipt-source" value={form.sourceType} onChange={event => setForm(current => ({ ...current, sourceType: event.target.value as ReceiptForm["sourceType"], invoiceId: "", amount: "" }))} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                    <option value="back_office">Back-office</option>
                    <option value="legacy">Legacy</option>
                  </select>
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="receipt-invoice">Invoice allocation</Label>
                  <select id="receipt-invoice" value={selectedInvoice ? `${form.sourceType}:${form.invoiceId}` : ""} onChange={event => updateInvoice(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                    <option value="">Select an open invoice</option>
                    {invoices.filter(invoice => invoice.sourceType === form.sourceType).map(invoice => (
                      <option key={`${invoice.sourceType}:${invoice.id}`} value={`${invoice.sourceType}:${invoice.id}`}>
                        {invoiceNumber(invoice)} · {invoiceCustomer(invoice)} · Due {fmtBHD(amountDue(invoice))}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-customer">Received From</Label>
                  <Input id="receipt-customer" value={selectedInvoice ? invoiceCustomer(selectedInvoice) : ""} placeholder="Derived from invoice" readOnly className="bg-muted/30" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt-payment-method">Pay Type</Label>
                  <select id="receipt-payment-method" value={form.paymentMethodId} onChange={event => setForm(current => ({ ...current, paymentMethodId: event.target.value }))} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                    <option value="">Select payment type</option>
                    {paymentMethods.filter(method => method.enabled !== false).map(method => <option key={method.id} value={method.id}>{method.name ?? method.label ?? method.method}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="receipt-deposit-account">Deposit To</Label>
                  <Input
                    id="receipt-deposit-account"
                    value={!selectedInvoice
                      ? "Select an invoice first"
                      : form.paymentMethodId
                        ? (depositAccountLabel || (mappingsQuery.isError ? "Mapping could not be loaded" : "No account mapped for this branch and pay type"))
                        : "Select a pay type"}
                    readOnly
                    className="bg-muted/30"
                  />
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="receipt-reference">Reference / Bank Details</Label>
                  <Input id="receipt-reference" value={form.reference} onChange={event => setForm(current => ({ ...current, reference: event.target.value }))} placeholder="Bank, cheque, or transaction reference (optional)" />
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-sm font-semibold">Details · Invoice allocation</h3>
                <span className="text-xs text-muted-foreground">One invoice per voucher in the current workflow</span>
              </div>
              <div className="native-table-scroll overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      {["Invoice / Reference", "Received From", "Outstanding", "Receipt Amount (BHD)", "Balance After"].map(label => (
                        <th key={label} className="px-3 py-2.5 font-medium">{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedInvoice ? (
                      <tr>
                        <td className="px-3 py-3 font-medium">{invoiceNumber(selectedInvoice)}<div className="text-xs font-normal text-muted-foreground">{form.sourceType === "back_office" ? "Back-office invoice" : "Legacy invoice"}</div></td>
                        <td className="px-3 py-3">{invoiceCustomer(selectedInvoice)}</td>
                        <td className="px-3 py-3">{fmtBHD(amountDue(selectedInvoice))}</td>
                        <td className="px-3 py-3">
                          <div className="flex h-9 max-w-48 items-center rounded-md border bg-background">
                            <span className="px-2 text-xs font-medium text-muted-foreground">BHD</span>
                            <Input aria-label="Receipt amount" type="number" min="0.001" max={amountDue(selectedInvoice)} step="0.001" value={form.amount} onChange={event => setForm(current => ({ ...current, amount: event.target.value }))} className="h-8 min-w-0 rounded-l-none border-0 text-right tabular-nums shadow-none focus-visible:ring-0" />
                          </div>
                        </td>
                        <td className="px-3 py-3 font-semibold tabular-nums">{fmtBHD(Math.max(0, amountDue(selectedInvoice) - Number(form.amount || 0)))}</td>
                      </tr>
                    ) : (
                      <tr><td colSpan={5} className="px-3 py-8 text-center text-sm text-muted-foreground">Select an open invoice to add its allocation line.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="text-sm font-semibold">Accounting Entry Preview</h3>
                  <span className="text-xs text-muted-foreground">Balanced double-entry · BHD</span>
                </div>
                <p
                  data-testid="receipt-accounting-preview-status"
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    accountingPreviewReady
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-100"
                      : "border-amber-200 bg-amber-50 text-amber-800 dark:bg-amber-950/20 dark:text-amber-100"
                  }`}
                >
                  {accountingPreviewMessage}
                </p>
                <div className="native-table-scroll overflow-x-auto rounded-lg border">
                  <table aria-label="Receipt accounting entry preview" className="w-full min-w-[760px] text-sm">
                    <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                      <tr>
                        {["Entry", "Account Code", "Account Name", "Description", "Debit (BHD)", "Credit (BHD)"].map(label => (
                          <th key={label} className="whitespace-nowrap px-3 py-2.5 font-medium">{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      <tr data-testid="receipt-accounting-deposit-row">
                        <td className="px-3 py-3 font-medium">Deposit</td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-xs">{selectedInvoice ? newCodeLabel(depositAccount) || "—" : "—"}</td>
                        <td data-testid="receipt-account-deposit-name" className="px-3 py-3">
                          {selectedInvoice
                            ? accountName(depositAccount) || (form.paymentMethodId ? "Mapping required" : "Select pay type")
                            : "Select invoice"}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {selectedPaymentMethod?.name ?? selectedPaymentMethod?.label ?? "Cash / bank received"}
                        </td>
                        <td data-testid="receipt-accounting-debit" className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">
                          {fmtBHD(receiptAmount)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">—</td>
                      </tr>
                      <tr data-testid="receipt-accounting-receivable-row">
                        <td className="px-3 py-3 font-medium">Receivable</td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-xs">{selectedInvoice ? newCodeLabel(receivableAccount) || "—" : "—"}</td>
                        <td data-testid="receipt-account-credit-name" className="px-3 py-3">
                          {selectedInvoice ? accountName(receivableAccount) || "Mapping required" : "Select invoice"}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {selectedInvoice ? `Settlement of ${invoiceNumber(selectedInvoice)}` : "Invoice settlement"}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">—</td>
                        <td data-testid="receipt-accounting-credit" className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">
                          {fmtBHD(receiptAmount)}
                        </td>
                      </tr>
                    </tbody>
                    <tfoot className="border-t bg-muted/30 font-semibold">
                      <tr>
                        <td colSpan={4} className="px-3 py-3">Total</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{fmtBHD(receiptAmount)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{fmtBHD(receiptAmount)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            </section>

            <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2.5 text-xs text-indigo-950 dark:bg-indigo-950/20 dark:text-indigo-100">
              A valid mapping posts automatically when saved. If a mapping is missing, it stays in Needs Review for retry after the mapping is corrected. The original invoice revenue and VAT are not posted again; this form does not create advances or separate approval steps.
            </div>
            {receivablesQuery.isError && <p role="alert" className="text-sm text-destructive">Open invoices could not be loaded. Reload before recording a receipt.</p>}
            {paymentMethodsQuery.isError && <p role="alert" className="text-sm text-destructive">Payment types could not be loaded. Reload before recording a receipt.</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={createMutation.isPending}>Cancel</Button>
            <Button onClick={saveReceipt} disabled={createMutation.isPending || !selectedInvoice}>
              {createMutation.isPending ? "Saving…" : "Record Receipt"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
