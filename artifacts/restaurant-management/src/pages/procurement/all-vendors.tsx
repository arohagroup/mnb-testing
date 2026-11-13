import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, ExternalLink, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DatePresets, Field, ReportShell, Stat, selectCls, thCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { buildLedger, ctx, day, downloadCsv, fmtBHD, fmtDate, statusClass, supplierKey, type LedgerRow } from "@/lib/procurement-utils";

const ACTIVITY_KINDS = ["PurchaseOrder", "Receipt", "GoodsReturn", "Invoice", "Payment", "PurchaseReturn"];
const initialFilters = {
  from: "",
  to: "",
  supplier: "",
  branch: "",
  kind: "",
  reference: "",
  showBalance: true,
  outstandingOnly: false,
  showPayments: true,
  showUnappliedPayments: true,
  showPaymentDetails: false,
};

type VendorLedger = {
  key: string;
  vendorName: string;
  opening: number;
  closing: number;
  rows: LedgerRow[];
};

export default function AllVendors() {
  const ws = useWorkspace("supplier-activity");
  const [filters, setFilters] = useState(initialFilters);
  const [selected, setSelected] = useState<LedgerRow | null>(null);
  const [selectedVendorKey, setSelectedVendorKey] = useState("");
  const set = (key: keyof typeof initialFilters) => (value: string | boolean) => {
    if (key === "supplier") setSelectedVendorKey("");
    setFilters(current => ({ ...current, [key]: value }));
  };
  const activity = ws.data?.activity ?? [];

  const vendorOptions = useMemo(() => {
    const vendors = new Map<string, string>();
    (ws.data?.suppliers ?? []).forEach(vendor => {
      vendors.set(supplierKey(vendor.id, vendor.name), vendor.name);
    });
    activity.forEach(row => {
      const key = supplierKey(row.vendorId, row.vendorName);
      if (!vendors.has(key)) vendors.set(key, row.vendorName);
    });
    return [...vendors.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [activity, ws.data?.suppliers]);

  const branches = useMemo(
    () => [...new Set(activity.map(row => row.branch).filter(Boolean))].sort(),
    [activity],
  );

  const vendorLedgers = useMemo<VendorLedger[]>(() => {
    const vendorKeys = new Set(activity.map(row => supplierKey(row.vendorId, row.vendorName)));
    const result: VendorLedger[] = [];
    for (const key of vendorKeys) {
      if (filters.supplier && key !== filters.supplier) continue;
      const vendorRows = activity.filter(row => supplierKey(row.vendorId, row.vendorName) === key);
      const ledger = buildLedger(vendorRows, {
        from: filters.from,
        to: filters.to,
        supplier: key,
        branch: filters.branch,
      });
      if (ledger.rows.length || ledger.opening !== 0 || ledger.closing !== 0) {
        result.push({
          key,
          vendorName: vendorRows[0]?.vendorName ?? "",
          opening: ledger.opening,
          closing: ledger.closing,
          rows: ledger.rows,
        });
      }
    }
    return result.sort((a, b) => a.vendorName.localeCompare(b.vendorName));
  }, [activity, filters.branch, filters.from, filters.supplier, filters.to]);

  const displayedLedgers = filters.outstandingOnly
    ? vendorLedgers.filter(ledger => ledger.closing > 0)
    : vendorLedgers;
  const allRows = displayedLedgers.flatMap(ledger => ledger.rows);
  const paymentByActivityId = useMemo(
    () => new Map((ws.data?.payments ?? []).map(payment => [`Payment:${payment.id}`, payment])),
    [ws.data?.payments],
  );
  const invoiceByActivityId = useMemo(
    () => new Map((ws.data?.invoices ?? []).map(invoice => [`Invoice:${invoice.id}`, invoice])),
    [ws.data?.invoices],
  );
  const receiptByActivityId = useMemo(
    () => new Map((ws.data?.receipts ?? []).map(receipt => [`Receipt:${receipt.id}`, receipt])),
    [ws.data?.receipts],
  );
  const creditByActivityId = useMemo(
    () => new Map((ws.data?.credits ?? []).map(credit => [`PurchaseReturn:${credit.id}`, credit])),
    [ws.data?.credits],
  );
  const goodsReturnByActivityId = useMemo(
    () => new Map((ws.data?.goodsReturns ?? []).map(goodsReturn => [`GoodsReturn:${goodsReturn.id}`, goodsReturn])),
    [ws.data?.goodsReturns],
  );

  const linkedReferences = (row: LedgerRow) => {
    const refs: string[] = [];
    if (row.kind === "PurchaseOrder") refs.push(`PO ${row.reference}`);
    if (row.kind === "Invoice") {
      const invoice = invoiceByActivityId.get(row.id);
      refs.push(`Invoice ${invoice?.invoiceNo || invoice?.no || row.reference}`);
    }
    if (row.kind === "Receipt") {
      const receipt = receiptByActivityId.get(row.id);
      if (receipt?.poRef) refs.push(`PO ${receipt.poRef}`);
    }
    if (row.kind === "Payment") {
      const payment = paymentByActivityId.get(row.id);
      if (payment?.poRef) refs.push(`PO ${payment.poRef}`);
      if (row.description.startsWith("Allocated to invoice ")) {
        refs.push(`Invoice ${row.description.slice("Allocated to invoice ".length)}`);
      }
    }
    if (row.kind === "PurchaseReturn") {
      const credit = creditByActivityId.get(row.id);
      if (credit?.sourceInvoiceNo) refs.push(`Invoice ${credit.sourceInvoiceNo}`);
      if (credit?.purchaseOrderNo) refs.push(`PO ${credit.purchaseOrderNo}`);
    }
    if (row.kind === "GoodsReturn") {
      const goodsReturn = goodsReturnByActivityId.get(row.id);
      if (goodsReturn?.sourceGrnNo) refs.push(`GRN ${goodsReturn.sourceGrnNo}`);
    }
    return [...new Set(refs)].filter(ref => ref !== row.reference).join(" · ") || "—";
  };

  const query = filters.reference.trim().toLowerCase();
  const visibleRows = allRows.filter(row => {
    const payment = paymentByActivityId.get(row.id);
    const unappliedPayment = row.kind === "Payment" && row.description.startsWith("Not applied:");
    return (!filters.kind || row.kind === filters.kind)
      && (filters.showPayments || row.kind !== "Payment")
      && (filters.showUnappliedPayments || !unappliedPayment)
      && (!query || [
        row.reference,
        linkedReferences(row),
        row.description,
        row.vendorName,
        payment?.reference,
        payment?.method,
      ].join(" ").toLowerCase().includes(query));
  });

  const hasRowFilters = Boolean(filters.kind || query || !filters.showPayments || !filters.showUnappliedPayments);
  const visibleLedgers = displayedLedgers.filter(ledger =>
    visibleRows.some(row => supplierKey(row.vendorId, row.vendorName) === ledger.key));
  const selectedVendor = displayedLedgers.find(ledger => ledger.key === selectedVendorKey);
  const selectedVendorRows = selectedVendor
    ? visibleRows.filter(row => supplierKey(row.vendorId, row.vendorName) === selectedVendor.key)
    : [];
  const summaryLedgers = selectedVendor ? [selectedVendor] : displayedLedgers;
  const summaryRows = summaryLedgers.flatMap(ledger => ledger.rows);
  const totalOpening = summaryLedgers.reduce((sum, ledger) => sum + ledger.opening, 0);
  const totalClosing = summaryLedgers.reduce((sum, ledger) => sum + ledger.closing, 0);
  const totalDebit = summaryRows.reduce((sum, row) => sum + (row.balanceImpact < 0 ? Math.abs(row.balanceImpact) : 0), 0);
  const totalCredit = summaryRows.reduce((sum, row) => sum + (row.balanceImpact > 0 ? row.balanceImpact : 0), 0);
  const months = useMemo(() => {
    const byMonth = new Map<string, { debit: number; credit: number }>();
    summaryRows.forEach(row => {
      const month = day(row.date).slice(0, 7);
      if (!month) return;
      const totals = byMonth.get(month) ?? { debit: 0, credit: 0 };
      if (row.balanceImpact < 0) totals.debit += Math.abs(row.balanceImpact);
      if (row.balanceImpact > 0) totals.credit += row.balanceImpact;
      byMonth.set(month, totals);
    });
    return [...byMonth.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, totals]) => ({ month, ...totals, net: totals.credit - totals.debit }));
  }, [summaryRows]);

  const dataEmpty = !selectedVendor && visibleLedgers.length === 0;
  const selectedVendorName = selectedVendor?.vendorName
    ?? vendorOptions.find(([key]) => key === filters.supplier)?.[1]
    ?? "All vendors";
  const selectedVendorIdentity = selectedVendor?.key ?? filters.supplier;
  const selectedVendorId = selectedVendorIdentity.startsWith("id:")
    ? selectedVendorIdentity.slice(3)
    : "—";
  const printableLedgers = selectedVendor ? [selectedVendor] : visibleLedgers;
  const printPeriod = `${filters.from ? fmtDate(filters.from) : "Beginning"} until ${filters.to ? fmtDate(filters.to) : "Current"}`;

  return (
    <>
      <style>{`
        .all-vendors-print-only { display: none; }
        @media print {
          @page { size: landscape; margin: 8mm; }
          .print-root[data-testid="page-all-vendors"] {
            width: 100% !important; max-width: none !important; margin: 0 !important;
            padding: 0 !important; color: #111 !important; font: 8pt Arial, sans-serif !important;
          }
          .print-root[data-testid="page-all-vendors"] > header,
          .print-root[data-testid="page-all-vendors"] > [data-testid="print-context"],
          .print-root[data-testid="page-all-vendors"] .all-vendors-screen-summary { display: none !important; }
          .print-root[data-testid="page-all-vendors"] .all-vendors-print-only { display: block !important; }
          .print-root[data-testid="page-all-vendors"] .print-area {
            overflow: visible !important; border: 0 !important; border-radius: 0 !important;
            box-shadow: none !important; padding: 0 !important;
          }
          .all-vendors-print-header { margin: 0 0 8px; }
          .all-vendors-print-header h1 { margin: 0 0 3px; font-size: 11pt; font-weight: 700; }
          .all-vendors-print-header p { margin: 1px 0; font-size: 7.5pt; }
          .all-vendors-print-table {
            width: 100% !important; table-layout: fixed; border-collapse: collapse;
            font-size: 6.5pt; line-height: 1.15;
          }
          .all-vendors-print-table thead { display: table-header-group; }
          .all-vendors-print-table th, .all-vendors-print-table td {
            border: 0.5pt solid #444; padding: 2pt 3pt; vertical-align: top;
            overflow-wrap: anywhere; color: #111 !important;
          }
          .all-vendors-print-table th { background: #eee !important; text-align: left; font-weight: 700; }
          .all-vendors-print-table .print-number { text-align: right; white-space: nowrap; }
          .all-vendors-print-table .print-summary-row { font-weight: 700; background: #f3f3f3 !important; }
          .all-vendors-print-table tr { break-inside: avoid; page-break-inside: avoid; }
          .all-vendors-print-table a { color: #111 !important; text-decoration: none !important; }
        }
      `}</style>
      <ReportShell
        title="All Vendors"
        description="Review vendor activity by date, branch, and document reference. Branch is the Division shown in the source report; linked PO and invoice references are included when available."
        range={{ from: filters.from, to: filters.to }}
        context={ctx([
          ["Vendor", vendorOptions.find(([key]) => key === filters.supplier)?.[1]],
          ["Branch / Division", filters.branch],
          ["Activity type", filters.kind],
          ["Reference", filters.reference],
          ["Outstanding only", filters.outstandingOnly ? "Yes" : undefined],
        ])}
        loading={ws.isLoading}
        error={ws.isError}
        fetching={ws.isFetching}
        generatedAt={ws.data?.generatedAt}
        empty={dataEmpty}
        emptyText="No vendor activity matches the selected filters."
        onRefresh={() => void ws.refetch()}
        onReset={() => { setFilters(initialFilters); setSelectedVendorKey(""); }}
        onExport={() => downloadCsv("all-vendors", [
          ["Date", "Vendor", "Branch / Division", "Type", "Reference", "Linked PO / Invoice", "Status", "Description", "Amount", "Debit impact", "Credit impact", "Running balance", "Payment method", "Payment reference", "Source path"],
          ...displayedLedgers.flatMap(ledger => [
            ["", ledger.vendorName, "", "Opening balance", "", "", "", "", "", "", "", ledger.opening, "", "", ""],
            ...ledger.rows
              .filter(row => visibleRows.some(visible => visible.id === row.id))
              .map(row => {
                const payment = paymentByActivityId.get(row.id);
                return [
                  day(row.date), row.vendorName, row.branch, row.kind, row.reference, linkedReferences(row),
                  row.status, row.description, row.amount,
                  row.balanceImpact < 0 ? Math.abs(row.balanceImpact) : 0,
                  row.balanceImpact > 0 ? row.balanceImpact : 0,
                  row.running, payment?.method ?? "", payment?.reference ?? "", row.sourcePath,
                ];
              }),
            ["", ledger.vendorName, "", "Closing balance", "", "", "", "", "", "", "", ledger.closing, "", "", ""],
          ]),
        ])}
        filters={<>
          <DatePresets
            from={filters.from}
            to={filters.to}
            onChange={(from, to) => setFilters(current => ({ ...current, from, to }))}
          />
          <Field label="From" id="av-from"><Input id="av-from" type="date" value={filters.from} onChange={event => set("from")(event.target.value)} /></Field>
          <Field label="To" id="av-to"><Input id="av-to" type="date" value={filters.to} onChange={event => set("to")(event.target.value)} /></Field>
          <Field label="Vendor" id="av-vendor">
            <SearchableSelect
              id="av-vendor"
              value={filters.supplier}
              onValueChange={set("supplier")}
              options={[
                { value: "", label: "All vendors" },
                ...vendorOptions.map(([key, name]) => ({ value: key, label: name, searchText: key })),
              ]}
              placeholder="All vendors"
              searchPlaceholder="Search vendors…"
              className={selectCls}
            />
          </Field>
          <Field label="Branch / Division" id="av-branch">
            <select id="av-branch" className={selectCls} value={filters.branch} onChange={event => set("branch")(event.target.value)}>
              <option value="">All branches</option>{branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
            </select>
          </Field>
          <Field label="Activity type" id="av-kind">
            <select id="av-kind" className={selectCls} value={filters.kind} onChange={event => set("kind")(event.target.value)}>
              <option value="">All activity</option>{ACTIVITY_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}
            </select>
          </Field>
          <Field label="PO / invoice reference" id="av-reference">
            <Input id="av-reference" value={filters.reference} placeholder="Search PO or invoice ID" onChange={event => set("reference")(event.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={filters.showBalance} onChange={event => set("showBalance")(event.target.checked)} />Show balance</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={filters.outstandingOnly} onChange={event => set("outstandingOnly")(event.target.checked)} />Show outstanding only</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={filters.showPayments} onChange={event => set("showPayments")(event.target.checked)} />Show payment info</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={filters.showUnappliedPayments} onChange={event => set("showUnappliedPayments")(event.target.checked)} />Show unapplied payments</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={filters.showPaymentDetails} onChange={event => set("showPaymentDetails")(event.target.checked)} />Show payment method / reference</label>
          </div>
        </>}
        notice={<div className="print-hide">Payment and activity filters hide rows only; opening, closing, and running balances still include all recorded payable activity. Unapplied payments are shown separately and do not reduce the payable balance.</div>}
        summary={<div className="all-vendors-screen-summary space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label={selectedVendor ? "Selected vendor" : "Vendors"} value={selectedVendor ? "1" : String(visibleLedgers.length)} note={selectedVendor ? selectedVendor.vendorName : "With activity matching the filters"} />
            <Stat label="Activity rows" value={String(selectedVendor ? selectedVendorRows.length : visibleRows.length)} note={hasRowFilters ? "After display filters" : "All in-range rows"} />
            {filters.showBalance && <>
              <Stat label="Opening balance" value={fmtBHD(totalOpening)} note="Before From date" />
              <Stat label="Debit impact" value={fmtBHD(totalDebit)} note="Reduces payable" />
              <Stat label="Credit impact" value={fmtBHD(totalCredit)} note="Increases payable" />
              <Stat label="Closing balance" value={fmtBHD(totalClosing)} note="Positive is payable" />
            </>}
          </div>
          {months.length > 0 && (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[520px] text-sm">
              <caption className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">
                Monthly payable movement{selectedVendor ? ` — ${selectedVendor.vendorName}` : ""}
              </caption>
                <thead className="bg-muted/40 text-left"><tr>
                  {["Month", "Debit", "Credit", "Net change"].map(label => <th key={label} scope="col" className={thCls}>{label}</th>)}
                </tr></thead>
                <tbody>{months.map(month => (
                  <tr key={month.month} className="border-t">
                    <td className="px-3 py-2">{month.month}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtBHD(month.debit)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtBHD(month.credit)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{fmtBHD(month.net)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>}
      >
        <div className="print-hide space-y-4">
          {selectedVendor ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-ml-2 mb-2 gap-2"
                    onClick={() => setSelectedVendorKey("")}
                    data-testid="button-back-to-vendors"
                  >
                    <ArrowLeft className="h-4 w-4" />All vendors
                  </Button>
                  <h2 className="text-xl font-semibold" data-testid="text-selected-vendor">{selectedVendor.vendorName}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Vendor ID: {selectedVendor.key.startsWith("id:") ? selectedVendor.key.slice(3) : "—"}
                    {" · "}Branch / Division: {[...new Set(selectedVendor.rows.map(row => row.branch).filter(Boolean))].join(", ") || "—"}
                  </p>
                </div>
                <Badge variant="outline">{selectedVendorRows.length} transactions shown</Badge>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Opening balance" value={fmtBHD(selectedVendor.opening)} note="Before the selected start date" />
                <Stat label="Debit impact" value={fmtBHD(selectedVendor.rows.reduce((sum, row) => sum + (row.balanceImpact < 0 ? Math.abs(row.balanceImpact) : 0), 0))} note="Reduces amount payable" />
                <Stat label="Credit impact" value={fmtBHD(selectedVendor.rows.reduce((sum, row) => sum + (row.balanceImpact > 0 ? row.balanceImpact : 0), 0))} note="Increases amount payable" />
                <Stat label="Closing balance" value={fmtBHD(selectedVendor.closing)} note="Positive means payable to vendor" />
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                Document amount is the source document value. Debit impact reduces what is payable; credit impact increases it. Running balance is the payable after each transaction. Activity and reference filters hide rows but do not recalculate balances.
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1300px] text-sm" aria-label={`${selectedVendor.vendorName} transactions`}>
                  <thead className="bg-muted/40 text-left"><tr>
                    {["Date", "Type", "Reference / document", "Branch / Division", "Related documents", "Status", "Description"].map(label =>
                      <th key={label} scope="col" className={thCls}>{label}</th>)}
                    {["Amount", "Debit impact", "Credit impact"].map(label => <th key={label} scope="col" className={`${thCls} text-right`}>{label}</th>)}
                    {filters.showBalance && <th scope="col" className={`${thCls} text-right`}>Running balance</th>}
                    {filters.showPaymentDetails && <th scope="col" className={thCls}>Payment method / reference</th>}
                    <th scope="col" className={thCls}>Open</th>
                  </tr></thead>
                  <tbody>
                    {selectedVendorRows.length === 0 ? (
                      <tr><td colSpan={11 + Number(filters.showBalance) + Number(filters.showPaymentDetails)} className="px-3 py-8 text-center text-muted-foreground">No transactions match the current filters for this vendor.</td></tr>
                    ) : selectedVendorRows.map(row => {
                      const payment = paymentByActivityId.get(row.id);
                      return (
                        <tr key={row.id} className="border-t align-top" data-testid={`row-vendor-transaction-${row.id}`}>
                          <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(row.date)}</td>
                          <td className="px-3 py-2.5">{row.kind}</td>
                          <td className="px-3 py-2.5">
                            <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSelected(row)} data-testid={`button-transaction-details-${row.id}`}>{row.reference}</button>
                          </td>
                          <td className="px-3 py-2.5">{row.branch || "—"}</td>
                          <td className="px-3 py-2.5">{linkedReferences(row)}</td>
                          <td className="px-3 py-2.5"><Badge variant="outline" className={statusClass(row.status)}>{row.status}</Badge></td>
                          <td className="px-3 py-2.5 max-w-[280px]">{row.description || "—"}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {row.currency && row.currency !== "BHD" ? `${row.currency} ${row.amount.toFixed(3)}` : fmtBHD(row.amount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{row.balanceImpact < 0 ? fmtBHD(Math.abs(row.balanceImpact)) : "—"}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{row.balanceImpact > 0 ? fmtBHD(row.balanceImpact) : "—"}</td>
                          {filters.showBalance && <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{fmtBHD(row.running)}</td>}
                          {filters.showPaymentDetails && <td className="px-3 py-2.5">{payment ? [payment.method, payment.reference].filter(Boolean).join(" · ") || "—" : "—"}</td>}
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setSelected(row)}>
                                <Eye className="h-3.5 w-3.5" />Details
                              </Button>
                              {row.sourcePath && <Link href={row.sourcePath} className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-primary hover:underline">
                                Source<ExternalLink className="h-3 w-3" />
                              </Link>}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm" aria-label="Vendor list">
                <caption className="sr-only">One summary row per vendor. Select a vendor to see its transactions.</caption>
                <thead className="bg-muted/40 text-left"><tr>
                  {["Vendor", "Branch / Division", "Transactions", "Opening balance", "Debit impact", "Credit impact", "Closing payable", "View"].map((label, index) =>
                    <th key={label} scope="col" className={`${thCls} ${index > 2 ? "text-right" : ""}`}>{label}</th>)}
                </tr></thead>
                <tbody>
                  {visibleLedgers.map(ledger => {
                    const branchesForVendor = [...new Set(ledger.rows.map(row => row.branch).filter(Boolean))];
                    const debit = ledger.rows.reduce((sum, row) => sum + (row.balanceImpact < 0 ? Math.abs(row.balanceImpact) : 0), 0);
                    const credit = ledger.rows.reduce((sum, row) => sum + (row.balanceImpact > 0 ? row.balanceImpact : 0), 0);
                    const count = visibleRows.filter(row => supplierKey(row.vendorId, row.vendorName) === ledger.key).length;
                    const openVendor = () => setSelectedVendorKey(ledger.key);
                    return (
                      <tr
                        key={ledger.key}
                        className="border-t align-middle hover:bg-muted/20"
                        data-testid={`row-vendor-${ledger.key.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                      >
                        <td className="px-3 py-3 font-medium">
                          <button type="button" className="text-left font-semibold text-primary hover:underline" onClick={openVendor} aria-label={`View activity for ${ledger.vendorName}`}>
                            {ledger.vendorName}
                          </button>
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">{branchesForVendor.join(", ") || "—"}</td>
                        <td className="px-3 py-3">{count}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{fmtBHD(ledger.opening)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{fmtBHD(debit)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{fmtBHD(credit)}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">{fmtBHD(ledger.closing)}</td>
                        <td className="px-3 py-3">
                          <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={openVendor}>
                            <Eye className="h-3.5 w-3.5" />View activity
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="all-vendors-print-only" aria-hidden="true">
          <header className="all-vendors-print-header">
            <h1>MOHAMMED NOOR BUKHARI RESTAURANT W.L.L.</h1>
            <p><strong>Account Activity</strong> from {printPeriod}</p>
            <p>Account ID: {selectedVendorId}</p>
            <p>Account Name: {selectedVendorName}</p>
          </header>
          <table className="all-vendors-print-table">
            <thead><tr>
              <th style={{ width: "5%" }}>Div</th>
              {!selectedVendor && <th style={{ width: "13%" }}>Vendor</th>}
              <th style={{ width: "7%" }}>Type</th>
              <th style={{ width: "8%" }}>Trans#</th>
              <th style={{ width: "12%" }}>Ref / Doc</th>
              <th style={{ width: "7%" }}>Date</th>
              <th style={{ width: "22%" }}>Description</th>
              <th className="print-number" style={{ width: "7%" }}>Debit</th>
              <th className="print-number" style={{ width: "7%" }}>Credit</th>
              {filters.showBalance && <th className="print-number" style={{ width: "6%" }}>Balance</th>}
              {filters.showPaymentDetails && <th style={{ width: "8%" }}>Payment / Ref</th>}
            </tr></thead>
            <tbody>
              {printableLedgers.flatMap(ledger => {
                const rows = visibleRows.filter(row => supplierKey(row.vendorId, row.vendorName) === ledger.key);
                return [
                  <tr key={`${ledger.key}-opening`} className="print-summary-row">
                    <td>{filters.branch || "—"}</td>{!selectedVendor && <td>{ledger.vendorName}</td>}<td colSpan={5}>Opening balance</td>
                    <td className="print-number">—</td><td className="print-number">—</td>
                    {filters.showBalance && <td className="print-number">{ledger.opening.toFixed(3)}</td>}
                    {filters.showPaymentDetails && <td>—</td>}
                  </tr>,
                  ...rows.map(row => {
                    const payment = paymentByActivityId.get(row.id);
                    const kindLabel = row.kind === "PurchaseOrder" ? "PO"
                      : row.kind === "Receipt" ? "GRN"
                        : row.kind === "GoodsReturn" ? "GRN Return"
                          : row.kind === "PurchaseReturn" ? "Purchase Return" : row.kind;
                    const description = row.currency && row.currency !== "BHD"
                      ? `${row.description} (${row.currency} ${row.amount.toFixed(3)})`
                      : row.description;
                    return (
                      <tr key={row.id}>
                        <td>{row.branch || "—"}</td>
                        {!selectedVendor && <td>{row.vendorName}</td>}
                        <td>{kindLabel}</td>
                        <td>{row.reference || "—"}</td>
                        <td>{linkedReferences(row)}</td>
                        <td>{fmtDate(row.date)}</td>
                        <td>{description || "—"}</td>
                        <td className="print-number">{row.balanceImpact < 0 ? Math.abs(row.balanceImpact).toFixed(3) : "—"}</td>
                        <td className="print-number">{row.balanceImpact > 0 ? row.balanceImpact.toFixed(3) : "—"}</td>
                        {filters.showBalance && <td className="print-number">{row.running.toFixed(3)}</td>}
                        {filters.showPaymentDetails && <td>{payment ? [payment.method, payment.reference].filter(Boolean).join(" · ") || "—" : "—"}</td>}
                      </tr>
                    );
                  }),
                  <tr key={`${ledger.key}-closing`} className="print-summary-row">
                    <td>{filters.branch || "—"}</td>{!selectedVendor && <td>{ledger.vendorName}</td>}<td colSpan={5}>Closing balance</td>
                    <td className="print-number">—</td><td className="print-number">—</td>
                    {filters.showBalance && <td className="print-number">{ledger.closing.toFixed(3)}</td>}
                    {filters.showPaymentDetails && <td>—</td>}
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      </ReportShell>

      <Dialog open={!!selected} onOpenChange={open => { if (!open) setSelected(null); }}>
        <DialogContent className="rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{selected?.reference}</DialogTitle>
            <DialogDescription>{selected?.kind} - {selected?.vendorName}</DialogDescription>
          </DialogHeader>
          {selected && <dl className="grid grid-cols-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Date</dt><dd className="col-span-2">{fmtDate(selected.date)}</dd>
            <dt className="text-muted-foreground">Branch / Division</dt><dd className="col-span-2">{selected.branch || "—"}</dd>
            <dt className="text-muted-foreground">Status</dt><dd className="col-span-2">{selected.status}</dd>
            <dt className="text-muted-foreground">Linked PO / Invoice</dt><dd className="col-span-2">{linkedReferences(selected)}</dd>
            <dt className="text-muted-foreground">Description</dt><dd className="col-span-2">{selected.description || "—"}</dd>
            <dt className="text-muted-foreground">Amount</dt><dd className="col-span-2">{selected.currency} {selected.amount.toFixed(3)}</dd>
            <dt className="text-muted-foreground">Balance impact</dt><dd className="col-span-2">{fmtBHD(selected.balanceImpact)}</dd>
            <dt className="text-muted-foreground">Running balance</dt><dd className="col-span-2">{fmtBHD(selected.running)}</dd>
            {paymentByActivityId.get(selected.id) && <>
              <dt className="text-muted-foreground">Payment method / reference</dt>
              <dd className="col-span-2">{[paymentByActivityId.get(selected.id)?.method, paymentByActivityId.get(selected.id)?.reference].filter(Boolean).join(" · ") || "—"}</dd>
            </>}
            <dt className="text-muted-foreground">Source</dt>
            <dd className="col-span-2">{selected.sourcePath ? <Link href={selected.sourcePath} className="text-primary hover:underline">Open source document</Link> : "—"}</dd>
          </dl>}
        </DialogContent>
      </Dialog>
    </>
  );
}
