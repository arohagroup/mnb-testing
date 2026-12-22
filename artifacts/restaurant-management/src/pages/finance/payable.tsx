import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { api } from "@/lib/api";
import { OpeningBalanceSummary } from "@/components/finance/opening-balance-summary";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

export type PayableStatusFilter =
  | "all"
  | "open"
  | "partially_paid"
  | "overdue_60"
  | "settled"
  | "supplier_credit"
  | "needs_review";

const PAYABLE_FILTER_OPTIONS: Array<{ value: PayableStatusFilter; label: string }> = [
  { value: "all", label: "All supplier bills" },
  { value: "open", label: "Open / unpaid bills" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "overdue_60", label: "Overdue (>60 days)" },
  { value: "settled", label: "Paid / settled bills" },
  { value: "supplier_credit", label: "Supplier credits" },
  { value: "needs_review", label: "Needs accounting review" },
];

const PAYABLE_FILTER_VALUES = new Set<string>(PAYABLE_FILTER_OPTIONS.map((o) => o.value));
const PAYABLE_FILTER_STORAGE_KEY = "ap_payable_status_filter";

function readInitialPayableFilter(): PayableStatusFilter {
  if (typeof window === "undefined") return "all";
  try {
    const param = new URLSearchParams(window.location.search).get("status");
    if (param && PAYABLE_FILTER_VALUES.has(param)) return param as PayableStatusFilter;
  } catch {
    // ignore malformed URL
  }
  try {
    const stored = window.sessionStorage.getItem(PAYABLE_FILTER_STORAGE_KEY);
    if (stored && PAYABLE_FILTER_VALUES.has(stored)) return stored as PayableStatusFilter;
  } catch {
    // ignore storage access errors
  }
  return "all";
}

function invoiceAgeDays(dateStr: unknown): number | null {
  if (!dateStr) return null;
  const timestamp = new Date(String(dateStr)).getTime();
  if (!Number.isFinite(timestamp)) return null;
  return Math.floor((Date.now() - timestamp) / 86400000);
}

function matchesPayableInvoiceFilter(invoice: any, filter: PayableStatusFilter): boolean {
  if (filter === "all") return true;
  const outstanding = Number(invoice.outstanding_amount ?? invoice.outstandingAmount ?? invoice.total ?? 0);
  const paid = Number(invoice.paid_amount ?? invoice.paidAmount ?? 0);
  const credit = Number(invoice.credit_amount ?? invoice.creditAmount ?? 0);
  const supplierCredit = Number(invoice.supplier_credit ?? invoice.supplierCredit ?? 0);
  const postingStatus = String(invoice.postingStatus ?? "");
  const days = invoiceAgeDays(invoice.date ?? invoice.issueDate);

  switch (filter) {
    case "open":
      return outstanding > 0.0005;
    case "partially_paid":
      return outstanding > 0.0005 && (paid > 0.0005 || credit > 0.0005);
    case "overdue_60":
      return outstanding > 0.0005 && days !== null && days > 60;
    case "settled":
      return outstanding <= 0.0005 && supplierCredit <= 0.0005;
    case "supplier_credit":
      return supplierCredit > 0.0005;
    case "needs_review":
      return postingStatus !== "Posted";
    default:
      return true;
  }
}

function matchesPayableOpeningFilter(row: any, filter: PayableStatusFilter): boolean {
  const net = Number(row.netBalance ?? 0);
  const days = invoiceAgeDays(row.date);
  switch (filter) {
    case "all":
      return true;
    case "open":
      return net > 0.0005;
    case "overdue_60":
      return net > 0.0005 && days !== null && days > 60;
    case "supplier_credit":
      return net < -0.0005;
    case "settled":
      return Math.abs(net) <= 0.0005;
    case "partially_paid":
    case "needs_review":
      return false;
    default:
      return true;
  }
}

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

export default function Payable() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PayableStatusFilter>(readInitialPayableFilter);
  const { data, isLoading, isError } = useQuery({ queryKey: ["accounts-payable"], queryFn: api.finance.accountsPayable, refetchInterval: 30_000 });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(PAYABLE_FILTER_STORAGE_KEY, statusFilter);
    } catch {
      // ignore storage errors
    }
    try {
      const url = new URL(window.location.href);
      if (statusFilter === "all") {
        url.searchParams.delete("status");
      } else {
        url.searchParams.set("status", statusFilter);
      }
      const next = `${url.pathname}${url.search}${url.hash}`;
      if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
        window.history.replaceState(window.history.state, "", next);
      }
    } catch {
      // ignore history errors in non-browser environments
    }
  }, [statusFilter]);

  const pos: any[] = (data as any)?.invoices ?? [];
  const payments: any[] = (data as any)?.payments ?? [];
  const openingRows: any[] = (data as any)?.openingBalances ?? (data as any)?.opening_balances ?? [];
  const q = search.trim().toLowerCase();
  const containsSearch = (...values: unknown[]) => !q || values.some(value => String(value ?? "").toLowerCase().includes(q));
  const filteredOpenings = openingRows.filter(row =>
    matchesPayableOpeningFilter(row, statusFilter)
    && containsSearch(row.name, row.transactionNo, row.journalNo, row.reference, row.branch));
  const filtered = pos.filter(p =>
    matchesPayableInvoiceFilter(p, statusFilter)
    && containsSearch(
      p.no, p.id, p.invoiceNo, p.invoice_no, p.vendor, p.branch,
      p.purchaseOrderNo, p.poRef, p.goodsReceiptNo, p.goods_receipt_no,
    ));
  const invoiceById = new Map(pos.map(invoice => [String(invoice.id), invoice]));
  const filteredInvoiceIds = new Set(filtered.map(invoice => String(invoice.id)));
  const filteredPayments = payments.filter(payment => {
    const invoiceId = String(payment.purchaseInvoiceId ?? payment.purchase_invoice_id ?? "");
    if (statusFilter !== "all" && (!invoiceId || !filteredInvoiceIds.has(invoiceId))) {
      return false;
    }
    const invoice = invoiceById.get(invoiceId);
    return containsSearch(
      payment.no, payment.paymentNo, payment.vendorName, payment.vendor_name, payment.vendor,
      payment.date, payment.paymentDate, payment.method, payment.bank, payment.reference,
      payment.bankName, payment.bank_name,
      payment.status, payment.poRef, payment.po_ref, invoice?.no, invoice?.purchaseOrderNo,
      invoice?.goodsReceiptNo,
    );
  });
  const activeFilterLabel = PAYABLE_FILTER_OPTIONS.find((o) => o.value === statusFilter)?.label ?? "All supplier bills";

  const openPoValue = filtered.reduce((s,p)=>s+Number(p.outstanding_amount ?? p.outstandingAmount ?? p.total ?? 0),0)
    + filteredOpenings.reduce((sum, row) => sum + Math.max(0, Number(row.netBalance)), 0);
  const supplierCredit = filtered.reduce((sum, p) => sum + Number(p.supplier_credit ?? p.supplierCredit ?? 0), 0)
    + filteredOpenings.reduce((sum, row) => sum + Math.max(0, -Number(row.netBalance)), 0);
  const totalPaid = filteredPayments
    .filter((p) => p.status === "Completed" && p.currency === "BHD")
    .reduce((s,p)=>s+Number(p.amount),0);
  const unallocatedCompleted: any[] = (data?.unallocatedPayments ?? []).filter((payment: any) =>
    containsSearch(payment.no, payment.paymentNo, payment.vendorName, payment.vendor_name, payment.poRef, payment.reference));
  const reconciliation = data?.reconciliation;

  const vendorBalances = new Map<string, {
    vendor: string; branch: string; invoiceCount: number; invoiced: number;
    paid: number; credits: number; opening: number; invoicePosition: number;
  }>();
  const vendorRow = (vendor: unknown, branch: unknown) => {
    const name = String(vendor ?? "").trim() || "Unassigned vendor";
    const location = String(branch ?? "").trim() || "Unassigned";
    const key = `${name.toLowerCase()}|${location.toLowerCase()}`;
    let row = vendorBalances.get(key);
    if (!row) {
      row = { vendor: name, branch: location, invoiceCount: 0, invoiced: 0, paid: 0, credits: 0, opening: 0, invoicePosition: 0 };
      vendorBalances.set(key, row);
    }
    return row;
  };
  for (const invoice of filtered) {
    const row = vendorRow(invoice.vendor, invoice.branch);
    row.invoiceCount += 1;
    row.invoiced += Number(invoice.total ?? 0);
    row.paid += Number(invoice.paid_amount ?? invoice.paidAmount ?? 0);
    row.credits += Number(invoice.credit_amount ?? invoice.creditAmount ?? 0);
    row.invoicePosition += Number(invoice.netBalance ?? invoice.net_balance ?? invoice.outstandingAmount ?? invoice.outstanding_amount ?? 0);
  }
  for (const opening of filteredOpenings) {
    vendorRow(opening.name, opening.branch).opening += Number(opening.netBalance ?? 0);
  }
  const vendorRows = [...vendorBalances.values()]
    .sort((a, b) => a.vendor.localeCompare(b.vendor) || a.branch.localeCompare(b.branch));

  // These buckets are measured from invoice date, not payment due date.
  const buckets = { current:0, d30_60:0, d61_90:0, over90:0 };
  for (const p of [...filtered, ...filteredOpenings.filter(row => Number(row.netBalance) > 0).map(row => ({ ...row, outstandingAmount: Number(row.netBalance) }))]) {
    const timestamp = new Date(p.date).getTime();
    if (!Number.isFinite(timestamp)) continue;
    const days = Math.floor((Date.now() - timestamp) / 86400000);
     const amt = Number(p.outstanding_amount ?? p.outstandingAmount ?? p.total ?? 0);
    if (days<=30)     buckets.current += amt;
    else if (days<=60) buckets.d30_60 += amt;
    else if (days<=90) buckets.d61_90 += amt;
    else               buckets.over90 += amt;
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Accounts Payable</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Finalized supplier invoices and approved opening balances, less completed payments and credits. Purchase orders and GRNs are not counted as a second debt.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div>
            <label htmlFor="payable-status" className="block text-xs text-muted-foreground mb-1">Payable view</label>
            <select
              id="payable-status"
              data-testid="select-payable-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as PayableStatusFilter)}
              className="h-10 rounded-xl border bg-background px-3 text-sm"
            >
              {PAYABLE_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search vendors, invoices, payments…" className="pl-9 rounded-xl"/>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Outstanding Payables</p>
          <p className="text-xl font-bold text-primary mt-1">{fmtBHD(openPoValue)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Invoices dated ≤30 days ago</p>
          <p className="text-xl font-bold text-emerald-700 mt-1">{fmtBHD(buckets.current)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Invoices dated 31–60 days ago</p>
          <p className="text-xl font-bold text-amber-700 mt-1">{fmtBHD(buckets.d30_60)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">Invoices dated over 60 days ago</p>
          <p className="text-xl font-bold text-red-700 mt-1">{fmtBHD(buckets.d61_90 + buckets.over90)}</p>
        </Card>
      </div>

      {reconciliation && <Card className="rounded-2xl border p-4 space-y-2 text-sm">
        <h2 className="font-semibold">Ledger Reconciliation — {reconciliation.reconciled ? "Reconciled" : "Review needed"}</h2>
        <p>Invoices + opening net balance: <strong>{fmtBHD(reconciliation.documentBalance)}</strong> · AP ledger balance: <strong>{reconciliation.ledgerBalance == null ? "Unavailable—check mapping and branch scope" : fmtBHD(reconciliation.ledgerBalance)}</strong> · Difference: <strong>{reconciliation.difference == null ? "—" : fmtBHD(reconciliation.difference)}</strong></p>
        {!reconciliation.reconciled && <p className="text-amber-700">Older unallocated payments, missing or reversed postings, manual journals, or opening balances may explain differences. No historical balances have been changed automatically.</p>}
        <p className="text-muted-foreground">Age below is measured from the invoice date, not the payment due date. Stock usage does not reduce supplier debt.</p>
        {(data?.needsReview ?? []).map((r: any) => <p key={r.id} className="text-amber-700">{r.sourceType} {r.sourceId}: {r.reason}</p>)}
      </Card>}
      {supplierCredit > 0 && (
        <Card className="rounded-2xl border border-emerald-200 p-4 text-sm">
          Supplier credit available: <strong>{fmtBHD(supplierCredit)}</strong>. This is an overpaid/credited supplier position, not a cash refund.
        </Card>
      )}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading accounts payable…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load accounts payable. Please try again.
        </Card>
      ) : (
        <>
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-muted/20">
            <h2 className="font-semibold">Vendor Balances</h2>
            <p className="text-xs text-muted-foreground mt-1">Invoice and opening-balance position by vendor and branch. Completed payments and confirmed credits reduce the linked invoice balance.</p>
          </div>
          <div className="p-4">
            <DataTable
              data={vendorRows.map(row => ({
                ...row,
                rowKey: `${row.vendor}|${row.branch}`,
                netPosition: row.opening + row.invoicePosition,
              }))}
              columns={[
                { field: "vendor", headerName: "Vendor", filterable: true, minWidth: 160, flex: 1.5, cellClass: "font-medium" },
                { field: "branch", headerName: "Branch", filterable: true, minWidth: 120, cellClass: "text-muted-foreground" },
                { field: "invoiceCount", headerName: "Invoices", dataType: "number", minWidth: 90 },
                { field: "invoiced", headerName: "Invoice total", dataType: "currency", filterable: true, minWidth: 120 },
                { field: "paid", headerName: "Paid", dataType: "currency", minWidth: 115 },
                { field: "credits", headerName: "Credits", dataType: "currency", minWidth: 115 },
                { field: "opening", headerName: "Opening balance", dataType: "currency", minWidth: 130 },
                {
                  field: "netPosition",
                  headerName: "Net position",
                  dataType: "currency",
                  filterable: true,
                  minWidth: 150,
                  cellClass: ({ value }) => (Number(value ?? 0) < 0 ? "font-semibold text-emerald-700" : "font-semibold"),
                  valueFormatter: ({ value }) => {
                    const n = Number(value ?? 0);
                    return n < 0 ? `Supplier credit ${fmtBHD(Math.abs(n))}` : fmtBHD(n);
                  },
                },
              ]}
              exportFilename="vendor_balances"
              emptyMessage="No vendor balances match this search."
              ariaLabel="Vendor balances"
              getRowId={(row) => String(row.rowKey)}
            />
          </div>
        </Card>

        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-muted/20">
            <h2 className="font-semibold">Supplier Invoice Details — {activeFilterLabel}</h2>
            <p className="text-xs text-muted-foreground mt-1">Invoice references are linked to their source PO and GRN when recorded.</p>
          </div>
          <div className="p-4">
            <DataTable
              pagination
              paginationPageSize={20}
              data={filtered.map((p: any) => {
                const age = ageLabel(p.date ?? p.issueDate);
                return {
                  ...p,
                  invoiceNo: p.no || p.invoiceNo || p.invoice_no || "—",
                  vendorDisplay: p.vendor || "—",
                  branchDisplay: p.branch || "Unassigned",
                  poRefDisplay: p.purchaseOrderNo || p.poRef || "—",
                  grnRefDisplay: p.goodsReceiptNo || p.goods_receipt_no || "—",
                  totalNum: Number(p.total ?? 0),
                  paidNum: Number(p.paid_amount ?? p.paidAmount ?? 0),
                  creditNum: Number(p.credit_amount ?? p.creditAmount ?? 0),
                  outstandingNum: Number(p.outstanding_amount ?? p.outstandingAmount ?? p.total ?? 0),
                  accountingDisplay: p.postingStatus === "Posted" ? "Posted" : "Needs review",
                  ageLabelText: age.label,
                  ageColor: age.color,
                };
              })}
              columns={[
                { field: "invoiceNo", headerName: "Invoice No", filterable: true, minWidth: 120, cellClass: "font-mono text-xs font-medium text-primary" },
                { field: "vendorDisplay", headerName: "Vendor", filterable: true, minWidth: 155, flex: 1.4, cellClass: "font-medium" },
                { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
                { field: "branchDisplay", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-muted-foreground" },
                { field: "poRefDisplay", headerName: "PO Ref", minWidth: 110, cellClass: "font-mono text-xs" },
                { field: "grnRefDisplay", headerName: "GRN Ref", minWidth: 110, cellClass: "font-mono text-xs" },
                { field: "totalNum", headerName: "Invoice Total", dataType: "currency", filterable: true, minWidth: 120 },
                { field: "paidNum", headerName: "Paid", dataType: "currency", minWidth: 110 },
                { field: "creditNum", headerName: "Credits", dataType: "currency", minWidth: 110 },
                { field: "outstandingNum", headerName: "Remaining", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
                { field: "accountingDisplay", headerName: "Accounting", filterable: true, minWidth: 115, cellRenderer: ({ value }: { value?: string }) => <Badge variant="outline" className="text-xs">{value}</Badge> },
                {
                  field: "ageLabelText",
                  headerName: "Age",
                  filterable: true,
                  minWidth: 105,
                  cellRenderer: ({ data }: { data?: any }) => data ? <Badge variant="outline" className={`text-xs ${data.ageColor}`}>{data.ageLabelText}</Badge> : null,
                },
              ]}
              pinnedBottomRowData={filtered.length > 0 ? [{
                creditNum: undefined,
                grnRefDisplay: "Outstanding invoice total",
                outstandingNum: filtered.reduce((sum, invoice) => sum + Number(invoice.outstanding_amount ?? invoice.outstandingAmount ?? invoice.total ?? 0), 0),
              }] : undefined}
              exportFilename={`supplier_invoice_details_${statusFilter}`}
              emptyMessage="No supplier invoices match this filter."
              ariaLabel="Supplier invoice details"
              getRowId={(row) => String(row.id)}
            />
          </div>
        </Card>
      {!isLoading && data !== undefined && <OpeningBalanceSummary party="vendor" search={search} lines={filteredOpenings} />}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh accounts payable. Showing the last loaded data.</p>
      )}
      {unallocatedCompleted.length > 0 && (
        <Card role="alert" className="rounded-2xl border border-red-300 bg-red-50 dark:bg-red-900/20 p-4 text-sm text-red-800 dark:text-red-200">
          {unallocatedCompleted.length} completed vendor payment{unallocatedCompleted.length === 1 ? "" : "s"} are not reliably linked to a finalized invoice and are excluded from invoice settlements. Review the original documents; these payments have not been deleted.
          <ul className="mt-2">{unallocatedCompleted.map((p: any) => <li key={p.id}>{p.no} · {p.vendorName} · {fmtBHD(Number(p.amount))} · PO {p.poRef || "—"}</li>)}</ul>
        </Card>
      )}

      {/* Payments are shown separately from invoice balances; only Completed linked BHD payments settle AP. */}
      {filteredPayments.length > 0 && (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-emerald-50 dark:bg-emerald-900/20">
            <h2 className="font-semibold text-emerald-700 dark:text-emerald-400">
              Vendor Payment Details — Completed BHD Payments: {fmtBHD(totalPaid)}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">Pending or processed payments are visible for tracking but do not reduce the payable until completed and linked to an invoice.</p>
          </div>
          <div className="p-4">
            <DataTable
              data={filteredPayments.map((p: any) => {
                const invoice = invoiceById.get(String(p.purchaseInvoiceId ?? p.purchase_invoice_id ?? ""));
                const invoiceNo = invoice?.no || invoice?.invoiceNo || invoice?.invoice_no;
                const poRef = p.poRef || p.po_ref || invoice?.purchaseOrderNo || invoice?.poRef;
                const grnRef = invoice?.goodsReceiptNo || invoice?.goods_receipt_no;
                return {
                  ...p,
                  paymentNo: p.no || p.paymentNo || p.payment_no || "—",
                  vendorDisplay: p.vendorName || p.vendor_name || p.vendor || "—",
                  invoiceDisplay: invoiceNo || "Unallocated",
                  poGrnDisplay: [poRef, grnRef].filter(Boolean).join(" · ") || "—",
                  branchDisplay: invoice?.branch || p.branch || "—",
                  dateDisplay: p.date || p.paymentDate || p.payment_date || "",
                  methodBankDisplay: [p.method, p.bankName || p.bank_name || p.bank].filter(Boolean).join(" · ") || "—",
                  refDisplay: p.reference || "—",
                  amountNum: Number(p.amount ?? 0),
                };
              })}
              columns={[
                { field: "paymentNo", headerName: "Payment No", filterable: true, minWidth: 115, cellClass: "font-mono text-xs text-primary" },
                { field: "vendorDisplay", headerName: "Vendor", filterable: true, minWidth: 150, flex: 1.3 },
                { field: "invoiceDisplay", headerName: "Invoice", filterable: true, minWidth: 120, cellClass: "font-mono text-xs" },
                { field: "poGrnDisplay", headerName: "PO / GRN Ref", minWidth: 130, cellClass: "font-mono text-xs" },
                { field: "branchDisplay", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-muted-foreground" },
                { field: "dateDisplay", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
                { field: "methodBankDisplay", headerName: "Method / Bank", minWidth: 140 },
                { field: "refDisplay", headerName: "Payment Reference", minWidth: 130, cellClass: "text-xs text-muted-foreground" },
                { field: "amountNum", headerName: "Amount", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
                { field: "status", headerName: "Status", filterable: true, minWidth: 110, cellRenderer: ({ value }: { value?: string }) => <Badge variant="outline" className="text-xs">{value}</Badge> },
              ]}
              exportFilename="vendor_payment_details"
              ariaLabel="Vendor payment details"
              getRowId={(row) => String(row.id)}
            />
          </div>
        </Card>
      )}
        </>
      )}
    </div>
  );
}
