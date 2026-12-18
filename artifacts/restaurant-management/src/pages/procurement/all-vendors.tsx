import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ExternalLink, Eye, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { PopupDetailRow } from "@/components/ui/popup-detail-row";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Field, ReportShell, Stat, selectCls, thCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { buildLedger, buildP2PPositions, compareActivity, ctx, day, downloadCsv, fmtBHD, fmtDate, statusClass, supplierKey, type LedgerRow } from "@/lib/procurement-utils";

const ACTIVITY_KINDS = ["PurchaseOrder", "Receipt", "GoodsReturn", "Invoice", "Payment", "PurchaseReturn"];
const ACTIVITY_LABELS: Record<string, string> = {
  PurchaseOrder: "Purchase order",
  Receipt: "Goods receipt (GRN)",
  GoodsReturn: "Goods return",
  Invoice: "Supplier invoice",
  Payment: "Vendor payment",
  PurchaseReturn: "Purchase return / credit",
};
const initialFilters = {
  supplier: "",
  branch: "",
};
const initialDetailFilters = {
  from: "",
  to: "",
  branch: "",
  kind: "",
  reference: "",
};

type VendorLedger = {
  key: string;
  vendorName: string;
  opening: number;
  debitTotal: number;
  creditTotal: number;
  closing: number;
  rows: LedgerRow[];
};

type VendorFlow = {
  key: string;
  label: string;
  type: "Purchase flow" | "Receipt flow" | "Invoice flow" | "Standalone activity";
  branch: string;
  rows: LedgerRow[];
};

export default function AllVendors() {
  const ws = useWorkspace("supplier-activity");
  const [filters, setFilters] = useState(initialFilters);
  const [detailFilters, setDetailFilters] = useState(initialDetailFilters);
  const [selected, setSelected] = useState<LedgerRow | null>(null);
  const [selectedVendorKey, setSelectedVendorKey] = useState("");
  const set = (key: keyof typeof initialFilters) => (value: string) => {
    setSelectedVendorKey("");
    setFilters(current => ({ ...current, [key]: value }));
  };
  const setDetail = (key: keyof typeof initialDetailFilters) => (value: string) =>
    setDetailFilters(current => ({ ...current, [key]: value }));
  const activity = ws.data?.activity ?? [];
  const p2pPositions = useMemo(() => buildP2PPositions(activity), [activity]);
  const readable = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? "Not available" : value;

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
    const result: VendorLedger[] = [];
    for (const [key, vendorName] of vendorOptions) {
      if (filters.supplier && key !== filters.supplier) continue;
      const vendorRows = activity.filter(row => supplierKey(row.vendorId, row.vendorName) === key);
      const ledger = buildLedger(vendorRows, {
        from: "",
        to: "",
        supplier: key,
        branch: filters.branch,
      });
      if (!filters.branch || ledger.rows.length || ledger.opening !== 0 || ledger.closing !== 0) {
        result.push({
          key,
          vendorName,
          opening: ledger.opening,
          debitTotal: ledger.rows.reduce((sum, row) => sum + (row.balanceImpact < 0 ? Math.abs(row.balanceImpact) : 0), 0),
          creditTotal: ledger.rows.reduce((sum, row) => sum + (row.balanceImpact > 0 ? row.balanceImpact : 0), 0),
          closing: ledger.closing,
          rows: ledger.rows,
        });
      }
    }
    return result.sort((a, b) => a.vendorName.localeCompare(b.vendorName));
  }, [activity, filters.branch, filters.supplier, vendorOptions]);
  const vendorTotals = useMemo(() => vendorLedgers.reduce(
    (totals, vendor) => ({
      debit: totals.debit + vendor.debitTotal,
      credit: totals.credit + vendor.creditTotal,
      balance: totals.balance + vendor.closing,
    }),
    { debit: 0, credit: 0, balance: 0 },
  ), [vendorLedgers]);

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
  const orderByActivityId = useMemo(
    () => new Map((ws.data?.orders ?? []).map(order => [`PurchaseOrder:${order.id}`, order])),
    [ws.data?.orders],
  );

  const linkedReferences = (row: LedgerRow) => {
    const refs: string[] = [];
    if (row.kind === "PurchaseOrder") refs.push(`PO ${row.reference}`);
    if (row.kind === "Invoice") {
      const invoice = invoiceByActivityId.get(row.id);
      refs.push(`Invoice ${invoice?.invoiceNo || invoice?.no || row.reference}`);
      if (invoice?.goodsReceiptNo) refs.push(`GRN ${invoice.goodsReceiptNo}`);
      if (invoice?.purchaseOrderNo) refs.push(`PO ${invoice.purchaseOrderNo}`);
    }
    if (row.kind === "Receipt") {
      const receipt = receiptByActivityId.get(row.id);
      if (receipt?.poRef) refs.push(`PO ${receipt.poRef}`);
    }
    if (row.kind === "Payment") {
      const payment = paymentByActivityId.get(row.id);
      if (payment?.purchaseOrderNo) refs.push(`PO ${payment.purchaseOrderNo}`);
      else if (payment?.poRef) refs.push(`PO ${payment.poRef}`);
      if (payment?.purchaseInvoiceNo) refs.push(`Invoice ${payment.purchaseInvoiceNo}`);
      else if (row.description.startsWith("Allocated to invoice ")) {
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
      const sourceReceipt = goodsReturn
        ? receiptByActivityId.get(`Receipt:${goodsReturn.sourceGrnId}`)
        : undefined;
      if (sourceReceipt?.poRef) refs.push(`PO ${sourceReceipt.poRef}`);
    }
    return [...new Set(refs)].filter(ref => ref !== row.reference).join(" · ") || "—";
  };

  const selectedVendor = vendorLedgers.find(ledger => ledger.key === selectedVendorKey);
  const detailLedger = selectedVendor
    ? buildLedger(activity, {
      from: detailFilters.from,
      to: detailFilters.to,
      supplier: selectedVendor.key,
      branch: detailFilters.branch,
    })
    : { opening: 0, closing: 0, rows: [] as LedgerRow[] };
  const postedSourceAp = selectedVendor ? activity.filter(row =>
    supplierKey(row.vendorId, row.vendorName) === selectedVendor.key
    && (!detailFilters.branch || row.branch === detailFilters.branch)
    && (!detailFilters.to || day(row.date) <= detailFilters.to))
    .reduce((sum, row) => sum + (row.postedApImpact ?? 0), 0) : 0;
  const sourceApDifference = Math.round((postedSourceAp - detailLedger.closing) * 1000) / 1000;
  const query = detailFilters.reference.trim().toLowerCase();
  const selectedVendorRows = detailLedger.rows.filter(row => {
    const payment = paymentByActivityId.get(row.id);
    return (!detailFilters.kind || row.kind === detailFilters.kind)
      && (!query || [
        row.reference,
        linkedReferences(row),
        row.description,
        row.vendorName,
        payment?.reference,
        payment?.method,
      ].join(" ").toLowerCase().includes(query));
  });
  const flowGroups = useMemo<VendorFlow[]>(() => {
    const groups = new Map<string, VendorFlow>();
    const flowFor = (row: LedgerRow): Omit<VendorFlow, "rows"> => {
      if (row.flowReference) return {
        key: `flow:${row.branch}:${row.flowReference}`, label: readable(row.flowReference),
        type: "Purchase flow", branch: row.branch,
      };
      const invoice = invoiceByActivityId.get(row.id);
      const receipt = receiptByActivityId.get(row.id);
      const payment = paymentByActivityId.get(row.id);
      const credit = creditByActivityId.get(row.id);
      const goodsReturn = goodsReturnByActivityId.get(row.id);
      const returnReceipt = goodsReturn
        ? receiptByActivityId.get(`Receipt:${goodsReturn.sourceGrnId}`)
        : undefined;
      const order = row.kind === "PurchaseOrder" ? orderByActivityId.get(row.id) : undefined;
      const purchaseOrderNo = order?.no
        || receipt?.poRef
        || invoice?.purchaseOrderNo
        || payment?.purchaseOrderNo
        || credit?.purchaseOrderNo
        || returnReceipt?.poRef
        || "";
      if (purchaseOrderNo) {
        return {
          key: `po:${purchaseOrderNo}`,
          label: purchaseOrderNo,
          type: "Purchase flow",
          branch: row.branch,
        };
      }

      const goodsReceiptNo = receipt?.no
        || invoice?.goodsReceiptNo
        || goodsReturn?.sourceGrnNo
        || "";
      if (goodsReceiptNo) {
        return {
          key: `grn:${goodsReceiptNo}`,
          label: goodsReceiptNo,
          type: "Receipt flow",
          branch: row.branch,
        };
      }

      const invoiceNo = invoice?.invoiceNo
        || invoice?.no
        || payment?.purchaseInvoiceNo
        || credit?.sourceInvoiceNo
        || "";
      if (invoiceNo) {
        return {
          key: `invoice:${invoiceNo}`,
          label: invoiceNo,
          type: "Invoice flow",
          branch: row.branch,
        };
      }
      return {
        key: `activity:${row.id}`,
        label: row.reference || ACTIVITY_LABELS[row.kind] || row.kind,
        type: "Standalone activity",
        branch: row.branch,
      };
    };

    for (const row of selectedVendorRows) {
      const meta = flowFor(row);
      const current = groups.get(meta.key);
      if (current) current.rows.push(row);
      else groups.set(meta.key, { ...meta, rows: [row] });
    }

    return [...groups.values()]
      .map(group => ({
        ...group,
        rows: group.rows.slice().sort(compareActivity),
      }))
      .sort((a, b) =>
        day(a.rows[0]?.date ?? "").localeCompare(day(b.rows[0]?.date ?? ""))
        || a.label.localeCompare(b.label),
      );
  }, [
    creditByActivityId,
    goodsReturnByActivityId,
    invoiceByActivityId,
    orderByActivityId,
    paymentByActivityId,
    receiptByActivityId,
    selectedVendorRows,
  ]);

  const dataEmpty = vendorLedgers.length === 0;
  const selectedVendorName = selectedVendor?.vendorName ?? "All vendors";
  const selectedVendorId = selectedVendor?.key.startsWith("id:") ? readable(selectedVendor.key.slice(3)) : "—";
  const printPeriod = `${detailFilters.from ? fmtDate(detailFilters.from) : "Beginning"} until ${detailFilters.to ? fmtDate(detailFilters.to) : "Current"}`;
  const openVendor = (key: string) => {
    setDetailFilters({ ...initialDetailFilters, branch: filters.branch });
    setSelectedVendorKey(key);
  };
  const sourceHref = (row: LedgerRow) => {
    const sourceId = row.sourceId || (row.id.startsWith(`${row.kind}:`) ? row.id.slice(row.kind.length + 1) : row.id);
    const source = {
      PurchaseOrder: ["/procurement/orders", "poId", "poNo"],
      Invoice: ["/procurement/purchase-entry", "purchaseId", "purchaseNo"],
      Receipt: ["/procurement/receiving", "grnId", "grnNo"],
      GoodsReturn: ["/procurement/receiving-return", "returnId", "returnNo"],
      Payment: ["/procurement/vendor-payments", "paymentId", "paymentNo"],
      PurchaseReturn: ["/procurement/purchase-returns", "creditId", "creditNo"],
    }[row.kind];
    if (!source) {
      if (!row.sourcePath) return row.sourcePath;
      const [path, search = ""] = row.sourcePath.split("?");
      const params = new URLSearchParams(search);
      params.set("from", "all-vendors");
      return `${path}?${params.toString()}`;
    }
    const [path, idKey, numberKey] = source;
    const params = new URLSearchParams({ [idKey]: sourceId, [numberKey]: row.reference, from: "all-vendors" });
    return `${path}?${params.toString()}`;
  };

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
        description="Select a vendor to review its invoices, payments, purchase orders, receipts, and other activity."
        context={ctx([
          ["Vendor", vendorOptions.find(([key]) => key === filters.supplier)?.[1]],
          ["Branch / Division", filters.branch],
        ])}
        loading={ws.isLoading}
        error={ws.isError}
        fetching={ws.isFetching}
        generatedAt={ws.data?.generatedAt}
        empty={dataEmpty}
        emptyText="No vendor activity matches the selected filters."
        onRefresh={() => void ws.refetch()}
        onReset={() => { setFilters(initialFilters); setDetailFilters(initialDetailFilters); setSelectedVendorKey(""); }}
        showPrint={false}
        showExport={false}
        onExport={() => downloadCsv("all-vendors", [
          ["Date", "Vendor", "Branch / Division", "Type", "Reference", "Linked PO / Invoice", "Status", "Description", "Amount", "Debit", "Credit", "Running balance", "Payment method", "Payment reference", "Source path"],
          ...vendorLedgers.flatMap(ledger => [
            ["", ledger.vendorName, "", "Opening balance", "", "", "", "", "", "", "", ledger.opening, "", "", ""],
            ...ledger.rows.map(row => {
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
        </>}
      >
        <div className="print-hide p-3">
          <DataTable
            data={vendorLedgers.map(ledger => ({
              ...ledger,
              vendorCode: ledger.key.startsWith("id:") ? readable(ledger.key.slice(3)) : "—",
            }))}
            columns={[
              { field: "vendorCode", headerName: "Vendor ID", filterable: true, minWidth: 115, cellClass: "font-mono text-xs text-muted-foreground" },
              {
                field: "vendorName",
                headerName: "Vendor",
                filterable: true,
                minWidth: 180,
                flex: 1.6,
                cellRenderer: ({ data: ledger }: { data?: any }) =>
                  ledger ? (
                    <button
                      type="button"
                      className="w-full text-left font-semibold text-primary hover:underline"
                      onClick={() => openVendor(ledger.key)}
                      aria-label={`View activity for ${ledger.vendorName}`}
                    >
                      {ledger.vendorName}
                    </button>
                  ) : null,
              },
              { field: "debitTotal", headerName: "Total debit", dataType: "currency", filterable: true, minWidth: 130 },
              { field: "creditTotal", headerName: "Total credit", dataType: "currency", filterable: true, minWidth: 130 },
              { field: "closing", headerName: "Outstanding balance", dataType: "currency", filterable: true, minWidth: 150, cellClass: "font-semibold" },
            ]}
            pinnedBottomRowData={!dataEmpty ? [{
              vendorCode: "",
              vendorName: "Overall total",
              debitTotal: vendorTotals.debit,
              creditTotal: vendorTotals.credit,
              closing: vendorTotals.balance,
            }] : undefined}
            exportFilename="all_vendors_overview"
            ariaLabel="Vendor overview"
            getRowId={(row) => String(row.key)}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Totals include all available dates and follow the selected branch. Debit reduces the payable; credit increases it.
          </p>
        </div>
        {selectedVendor && <div className="all-vendors-print-only" aria-hidden="true">
          <header className="all-vendors-print-header">
            <h1>MOHAMMED NOOR BUKHARI RESTAURANT W.L.L.</h1>
            <p><strong>Account Activity</strong> from {printPeriod}</p>
            <p>Account ID: {selectedVendorId}</p>
            <p>Account Name: {selectedVendorName}</p>
            <p>Branch / Division: {detailFilters.branch || "All branches"}</p>
          </header>
          <table className="all-vendors-print-table">
            <thead><tr>
              {["Branch", "Activity", "Transaction", "Reference", "Invoice Number", "Date", "Description", "Status", "Amount", "Debit", "Credit", "Balance", "Payment method / reference"].map((label, i) =>
                <th key={label} className={i >= 8 && i <= 11 ? "print-number" : ""}>{label}</th>)}
            </tr></thead>
            <tbody>
              <tr className="print-summary-row"><td>{detailFilters.branch || "—"}</td><td colSpan={7}>Opening balance</td><td className="print-number">—</td><td className="print-number">—</td><td className="print-number">—</td><td className="print-number">{detailLedger.opening.toFixed(3)}</td><td>—</td></tr>
              {selectedVendorRows.map(row => {
                const payment = paymentByActivityId.get(row.id);
                return <tr key={row.id}>
                  <td>{row.branch || "—"}</td><td>{ACTIVITY_LABELS[row.kind] ?? row.kind}</td><td>{row.reference || "—"}</td><td>{row.reference || "—"}</td>
                  <td>{linkedReferences(row)}</td><td>{fmtDate(row.date)}</td><td>{row.description || "—"}</td><td>{row.status}</td>
                  <td className="print-number">{row.amount.toFixed(3)}</td>
                  <td className="print-number">{row.balanceImpact < 0 ? Math.abs(row.balanceImpact).toFixed(3) : "—"}</td>
                  <td className="print-number">{row.balanceImpact > 0 ? row.balanceImpact.toFixed(3) : "—"}</td>
                  <td className="print-number">{row.running.toFixed(3)}</td>
                  <td>{payment ? [payment.method, payment.reference].filter(Boolean).join(" · ") || "—" : "—"}</td>
                </tr>;
              })}
              <tr className="print-summary-row"><td>{detailFilters.branch || "—"}</td><td colSpan={7}>Closing balance</td><td className="print-number">—</td><td className="print-number">—</td><td className="print-number">—</td><td className="print-number">{detailLedger.closing.toFixed(3)}</td><td>—</td></tr>
            </tbody>
          </table>
        </div>}
      </ReportShell>
      <Dialog open={!!selectedVendor} onOpenChange={open => { if (!open) setSelectedVendorKey(""); }}>
        <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-7xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-14 sm:px-7">
            <div className="flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:justify-between">
              <div className="min-w-0 flex-1">
                <DialogTitle>{selectedVendor?.vendorName} — Activity</DialogTitle>
                <DialogDescription className="mt-1">
                  Vendor ID: {selectedVendorId} · balances recalculate for the selected date and branch filters.
                </DialogDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="print-hide max-w-full shrink-0 gap-2"
                onClick={() => window.print()}
                disabled={!selectedVendor}
                data-testid="button-print-vendor-activity"
              >
                <Printer className="h-4 w-4" />Print activity
              </Button>
            </div>
          </DialogHeader>
          <div className="print-hide grid shrink-0 grid-cols-1 gap-3 border-b bg-muted/10 px-5 py-4 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="From date" id="av-detail-from">
              <Input id="av-detail-from" type="date" value={detailFilters.from} onChange={event => setDetail("from")(event.target.value)} />
            </Field>
            <Field label="To date" id="av-detail-to">
              <Input id="av-detail-to" type="date" value={detailFilters.to} onChange={event => setDetail("to")(event.target.value)} />
            </Field>
            <Field label="Branch / Division" id="av-detail-branch">
              <select id="av-detail-branch" className={selectCls} value={detailFilters.branch} onChange={event => setDetail("branch")(event.target.value)}>
                <option value="">All branches</option>{branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
              </select>
            </Field>
            <Field label="Activity type" id="av-detail-kind">
              <select id="av-detail-kind" className={selectCls} value={detailFilters.kind} onChange={event => setDetail("kind")(event.target.value)}>
                <option value="">All activity</option>{ACTIVITY_KINDS.map(kind => <option key={kind} value={kind}>{ACTIVITY_LABELS[kind]}</option>)}
              </select>
            </Field>
            <Field label="Invoice / PO / reference" id="av-detail-reference">
              <Input id="av-detail-reference" value={detailFilters.reference} placeholder="Search a document number" onChange={event => setDetail("reference")(event.target.value)} />
            </Field>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4 sm:px-7">
            {selectedVendor && (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Stat label="Opening balance" value={fmtBHD(detailLedger.opening)} note="Supplier documents before the start date" />
                  <Stat label="Debit" value={fmtBHD(detailLedger.rows.reduce((sum, row) => sum + (row.balanceImpact < 0 ? Math.abs(row.balanceImpact) : 0), 0))} note="Payments / credits reducing document AP" />
                  <Stat label="Credit" value={fmtBHD(detailLedger.rows.reduce((sum, row) => sum + (row.balanceImpact > 0 ? row.balanceImpact : 0), 0))} note="Finalized invoices increasing document AP" />
                  <Stat label="Closing balance" value={fmtBHD(detailLedger.closing)} note="Supplier document balance, not GRNI or PO" />
                </div>
                <div className="rounded-lg border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                  Summary above: supplier document payable. Tables below: actual posted journal debits/credits and separate balances for each purchase flow.
                  PO open is the unreceived commitment at PO prices, excluding VAT. GRNI and AP are separate liabilities.
                  Cash / bank paid is the posted payment total, not the bank account balance.
                  Balances include earlier steps outside the date filter; a dash means no verified posting. Reversals are shown separately.
                </div>
                {sourceApDifference !== 0 && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Reconciliation needs review: supplier documents show {fmtBHD(detailLedger.closing)}, but linked posted AP movements total {fmtBHD(postedSourceAp)}.
                  Difference: {fmtBHD(sourceApDifference)}. Check missing postings, unallocated payments and reversals. This comparison excludes unrelated manual journals and opening balances.
                </p>}
                <section
                  aria-label={`${selectedVendor.vendorName} transactions`}
                  className="space-y-3"
                  data-testid="vendor-transaction-flows"
                >
                  {selectedVendorRows.length === 0 ? (
                    <div className="rounded-xl border px-4 py-10 text-center text-sm text-muted-foreground">
                      No transactions match these filters.
                    </div>
                  ) : flowGroups.map(flow => {
                    const flowImpact = flow.rows.reduce((sum, row) => sum + row.balanceImpact, 0);
                    const safeFlowKey = flow.key.replace(/[^a-zA-Z0-9_-]/g, "-");
                    return (
                      <section key={flow.key} className="overflow-hidden rounded-xl border bg-card" data-testid={`vendor-flow-${safeFlowKey}`}>
                        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3 sm:px-5">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{flow.type}</p>
                            <h3 className="mt-0.5 break-words text-base font-semibold">{flow.label}</h3>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {flow.branch || "Branch not assigned"} · {flow.rows.length} {flow.rows.length === 1 ? "transaction" : "transactions"}
                            </p>
                          </div>
                          <div className="rounded-lg border bg-background px-3 py-2 text-right">
                            <p className="text-[10px] text-muted-foreground">Document AP impact</p>
                            <p className={`text-sm font-semibold tabular-nums ${flowImpact < 0 ? "text-emerald-700" : flowImpact > 0 ? "text-amber-700" : ""}`}>
                              {flowImpact > 0 ? "+" : flowImpact < 0 ? "−" : ""}{fmtBHD(Math.abs(flowImpact))}
                            </p>
                          </div>
                        </header>
                        <div className="p-3">
                          <DataTable
                            data={flow.rows.map((row, index) => {
                              const position = p2pPositions.get(row.id);
                              const posted = row.postingStatus === "Posted";
                              return {
                                ...row,
                                stepLabel: `Step ${index + 1} · ${ACTIVITY_LABELS[row.kind] ?? row.kind}`,
                                refDisplay: readable(row.reference),
                                statusDisplay: row.displayStatus || row.status,
                                journalDebitVal: posted ? (row.journalDebit ?? 0) : null,
                                journalCreditVal: posted ? (row.journalCredit ?? 0) : null,
                                poOpen: position?.commitment ?? null,
                                grniVal: position ? position.grni : null,
                                apVal: position ? position.ap : null,
                                paidVal: position ? position.paid : null,
                              };
                            })}
                            columns={[
                              { field: "stepLabel", headerName: "Step", minWidth: 150, cellClass: "font-medium" },
                              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
                              {
                                field: "refDisplay",
                                headerName: "Reference / description",
                                filterable: true,
                                minWidth: 200,
                                flex: 1.5,
                                cellRenderer: ({ data: row }: { data?: any }) =>
                                  row ? (
                                    <button
                                      type="button"
                                      className="text-left font-semibold text-primary hover:underline"
                                      onClick={() => setSelected(row)}
                                      data-testid={`button-transaction-details-${row.id}`}
                                    >
                                      {row.refDisplay}
                                    </button>
                                  ) : null,
                              },
                              {
                                field: "statusDisplay",
                                headerName: "Status / posting",
                                filterable: true,
                                minWidth: 120,
                                cellRenderer: ({ data: row }: { data?: any }) =>
                                  row ? <Badge variant="outline" className={statusClass(row.statusDisplay)}>{row.statusDisplay}</Badge> : null,
                              },
                              {
                                field: "amount",
                                headerName: "Amount",
                                dataType: "currency",
                                minWidth: 115,
                                valueFormatter: ({ data: row, value }) =>
                                  row?.currency && row.currency !== "BHD" ? `${row.currency} ${Number(value ?? 0).toFixed(3)}` : fmtBHD(Number(value ?? 0)),
                              },
                              { field: "journalDebitVal", headerName: "Journal debit", dataType: "currency", minWidth: 115, valueFormatter: ({ value }) => (value == null ? "—" : fmtBHD(Number(value))) },
                              { field: "journalCreditVal", headerName: "Journal credit", dataType: "currency", minWidth: 115, valueFormatter: ({ value }) => (value == null ? "—" : fmtBHD(Number(value))) },
                              { field: "poOpen", headerName: "PO open", dataType: "currency", minWidth: 110, valueFormatter: ({ value }) => (value == null ? "Review" : fmtBHD(Number(value))) },
                              { field: "grniVal", headerName: "GRNI balance", dataType: "currency", minWidth: 115, valueFormatter: ({ value }) => (value == null ? "—" : fmtBHD(Number(value))) },
                              { field: "apVal", headerName: "AP balance", dataType: "currency", minWidth: 115, cellClass: "font-semibold", valueFormatter: ({ value }) => (value == null ? "—" : fmtBHD(Number(value))) },
                              { field: "paidVal", headerName: "Cash / bank paid", dataType: "currency", minWidth: 120, valueFormatter: ({ value }) => (value == null ? "—" : fmtBHD(Number(value))) },
                              {
                                colId: "journal",
                                headerName: "Journal",
                                minWidth: 110,
                                excludeFromExport: true,
                                cellRenderer: ({ data: row }: { data?: any }) =>
                                  row?.journalId && row?.journalNo ? (
                                    <a href={`/finance/journal-entries?journal=${encodeURIComponent(row.journalId)}&from=all-vendors`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                                      {readable(row.journalNo)}
                                    </a>
                                  ) : (
                                    <span className="text-muted-foreground">{row?.kind === "PurchaseOrder" ? "No GL entry" : "—"}</span>
                                  ),
                              },
                              {
                                colId: "actions",
                                headerName: "Actions",
                                sortable: false,
                                excludeFromExport: true,
                                maxWidth: 95,
                                cellRenderer: ({ data: row }: { data?: any }) =>
                                  row ? (
                                    <div className="flex items-center gap-1 h-full">
                                      <Button type="button" size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-primary" onClick={() => setSelected(row)} aria-label={`Details for ${row.reference}`}>
                                        <Eye className="h-3.5 w-3.5" /><span className="sr-only">Details</span>
                                      </Button>
                                      {row.sourcePath && (
                                        <a href={sourceHref(row)} target="_blank" rel="noopener noreferrer" aria-label={`Source for ${row.reference}`} title="Open source" className="inline-flex h-6 items-center rounded-md px-1.5 text-primary hover:bg-primary/5 hover:underline">
                                          <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  ) : null,
                              },
                            ]}
                            exportFilename={`vendor_flow_${flow.label.replace(/[^a-zA-Z0-9_-]/g, "_")}`}
                            ariaLabel={`${flow.label} transactions`}
                            getRowId={(row) => String(row.id)}
                          />
                        </div>
                      </section>
                    );
                  })}
                  <div className="flex flex-wrap justify-between gap-2 rounded-xl border bg-muted/20 px-4 py-3 text-sm">
                    <span className="text-muted-foreground">Opening balance: <strong className="text-foreground">{fmtBHD(detailLedger.opening)}</strong></span>
                    <span className="font-semibold">Closing balance: {fmtBHD(detailLedger.closing)}</span>
                  </div>
                </section>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!selected} onOpenChange={open => { if (!open) setSelected(null); }}>
        <DialogContent className="popup-detail-dialog min-w-0 flex max-h-[90dvh] w-fit max-w-[calc(100vw-2rem)] sm:max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          {selected && (() => {
            const payment = paymentByActivityId.get(selected.id);
            const invoice = invoiceByActivityId.get(selected.id);
            const receipt = receiptByActivityId.get(selected.id);
            const credit = creditByActivityId.get(selected.id);
            const goodsReturn = goodsReturnByActivityId.get(selected.id);
            const order = orderByActivityId.get(selected.id);
            const currency = selected.currency || "BHD";
            const money = (value: number) => currency === "BHD" ? fmtBHD(value) : `${currency} ${value.toFixed(3)}`;
            const sectionTitle = "mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground";
            const field = (label: string, value: string | number | null | undefined) =>
              value !== undefined && value !== null && value !== "" ? { label, value: String(value) } : null;
            const fields = (items: Array<ReturnType<typeof field>>) => items.filter((item): item is NonNullable<typeof item> => item !== null);
            const itemRows = order?.lines.map(line => ({
              item: line.item, quantity: `${line.qty} ${line.unit}`, unitPrice: money(line.unitPrice), total: money(line.total),
            })) ?? receipt?.lines.map(line => ({
              item: line.item, quantity: `${line.receivedQty} ${line.unit}`, unitPrice: money(line.unitCost), total: money(line.receivedQty * line.unitCost),
            })) ?? goodsReturn?.lines.map(line => ({
              item: line.item, quantity: `${line.returnedQty} ${line.unit}`, unitPrice: "—", total: "—",
            })) ?? [];
            return <>
              <DialogHeader className="shrink-0 border-b bg-muted/20 px-6 py-5 pr-14 sm:px-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{ACTIVITY_LABELS[selected.kind] ?? selected.kind}</p>
                    <DialogTitle className="mt-1 break-words text-2xl">{selected.reference}</DialogTitle>
                    <DialogDescription className="mt-1">{selected.vendorName} · {fmtDate(selected.date)}</DialogDescription>
                  </div>
                  <Badge variant="outline" className={`${statusClass(selected.status)} mt-1`}>{selected.status}</Badge>
                </div>
              </DialogHeader>
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5 sm:px-8">
                <section aria-labelledby="transaction-summary-heading" className="rounded-xl border bg-card p-4 sm:p-5">
                  <h3 id="transaction-summary-heading" className={sectionTitle}>Transaction summary</h3>
                  <PopupDetailRow
                    ariaLabel="Vendor transaction summary"
                    fields={fields([
                      field("Reference", selected.reference),
                      field("Vendor", selected.vendorName),
                      field("Vendor ID", selected.vendorId),
                      field("Date", fmtDate(selected.date)),
                      field("Branch / Division", selected.branch || undefined),
                      field("Activity", ACTIVITY_LABELS[selected.kind] ?? selected.kind),
                      field("Status", selected.status),
                      field("Linked documents", linkedReferences(selected) === "—" ? undefined : linkedReferences(selected)),
                      field("Description", selected.description),
                    ])}
                  />
                </section>

                <section aria-labelledby="financial-impact-heading" className="rounded-xl border bg-muted/20 p-4 sm:p-5">
                  <h3 id="financial-impact-heading" className={sectionTitle}>Financial impact</h3>
                  <PopupDetailRow
                    ariaLabel="Transaction financial impact"
                    fields={fields([
                      field("Document amount", money(selected.amount)),
                      field("Currency", currency),
                      field("Debit impact", selected.balanceImpact < 0 ? money(Math.abs(selected.balanceImpact)) : "—"),
                      field("Credit impact", selected.balanceImpact > 0 ? money(selected.balanceImpact) : "—"),
                      field("Running balance", fmtBHD(selected.running)),
                    ])}
                  />
                </section>

                {(payment || invoice || receipt || credit || goodsReturn || order) && <section aria-labelledby="linked-record-heading" className="rounded-xl border p-4 sm:p-5">
                  <h3 id="linked-record-heading" className={sectionTitle}>Linked record details</h3>
                  <PopupDetailRow
                    ariaLabel="Linked transaction details"
                    fields={fields([
                      ...(order ? [
                        field("Purchase order", order.no),
                        field("Order date", fmtDate(order.date)),
                        field("Delivery date", order.deliveryDate ? fmtDate(order.deliveryDate) : undefined),
                        field("Order status", order.status),
                        field("Order total", money(order.total)),
                        field("Order notes", order.notes),
                      ] : []),
                      ...(invoice ? [
                        field("Invoice number", invoice.invoiceNo || invoice.no),
                        field("Invoice status", invoice.status),
                        field("Category", invoice.category),
                        field("Quantity", invoice.quantity),
                        field("Unit price", money(invoice.unitPrice)),
                        field("VAT rate", `${invoice.vat}%`),
                        field("Invoice total", money(invoice.total)),
                      ] : []),
                      ...(receipt ? [
                        field("Goods receipt note", receipt.no),
                        field("PO reference", receipt.poRef),
                        field("Receipt status", receipt.status),
                        field("Remarks", receipt.remarks),
                      ] : []),
                      ...(goodsReturn ? [
                        field("Goods return", goodsReturn.no),
                        field("Source GRN", goodsReturn.sourceGrnNo),
                        field("Return reason", goodsReturn.reason),
                        field("Return value", money(goodsReturn.totalValue)),
                      ] : []),
                      ...(payment ? [
                        field("Payment number", payment.no),
                        field("Payment method", payment.method),
                        field("Payment reference", payment.reference),
                        field("Payment status", payment.status),
                        field("PO reference", payment.poRef),
                        field("Payment amount", money(payment.amount)),
                      ] : []),
                      ...(credit ? [
                        field("Credit note", credit.no),
                        field("Source invoice", credit.sourceInvoiceNo),
                        field("Purchase order", credit.purchaseOrderNo),
                        field("Credit status", credit.status),
                        field("Finance status", credit.financeStatus),
                        field("Quantity", credit.quantity),
                        field("Unit price", money(credit.unitPrice)),
                        field("VAT rate", `${credit.vatRate}%`),
                        field("Net amount", money(credit.netAmount)),
                        field("VAT amount", money(credit.vatAmount)),
                        field("Credit total", money(credit.total)),
                        field("Reason", credit.reason),
                        field("Notes", credit.notes),
                        field("Finance reason", credit.financeReason),
                      ] : []),
                    ])}
                  />
                </section>}

                {(itemRows.length > 0 || (credit?.item || invoice?.item)) && <section aria-labelledby="line-items-heading" className="overflow-hidden rounded-xl border">
                  <div className="border-b bg-muted/20 px-4 py-3 sm:px-5">
                    <h3 id="line-items-heading" className={sectionTitle + " mb-0"}>Line items</h3>
                  </div>
                  <div className="p-3">
                    <DataTable
                      data={
                        itemRows.length > 0
                          ? itemRows.map((line, index) => ({ id: `${line.item}-${index}`, ...line }))
                          : (invoice || credit) && !order
                            ? [{
                              id: "single",
                              item: credit?.item || invoice?.item || "",
                              quantity: String(credit?.quantity ?? invoice?.quantity ?? ""),
                              unitPrice: money(credit?.unitPrice ?? invoice?.unitPrice ?? 0),
                              total: money(credit?.total ?? invoice?.total ?? 0),
                            }]
                            : []
                      }
                      columns={[
                        { field: "item", headerName: "Item", filterable: true, minWidth: 160, flex: 1.5, cellClass: "font-medium" },
                        { field: "quantity", headerName: "Quantity", minWidth: 100 },
                        { field: "unitPrice", headerName: "Unit price / cost", minWidth: 125, headerClass: "ag-right-aligned-header", cellClass: "text-right font-mono tabular-nums" },
                        { field: "total", headerName: "Line total", minWidth: 125, headerClass: "ag-right-aligned-header", cellClass: "text-right font-mono tabular-nums font-semibold" },
                      ]}
                      enableExport={false}
                      showToolbar={false}
                      ariaLabel="Transaction line items"
                      getRowId={(row) => String(row.id)}
                    />
                  </div>
                </section>}

                <section aria-labelledby="source-heading" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 sm:px-5">
                  <div>
                    <h3 id="source-heading" className="text-sm font-semibold">Source document</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Open the original procurement record for its full audit trail.</p>
                  </div>
                  {selected.sourcePath
                    ? <a href={sourceHref(selected)} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Open source document</a>
                    : <span className="text-sm text-muted-foreground">Not available</span>}
                </section>
              </div>
            </>;
          })()}
        </DialogContent>
      </Dialog>
    </>
  );
}
