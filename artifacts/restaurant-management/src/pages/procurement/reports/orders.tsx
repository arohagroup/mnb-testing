import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { DatePresets, Field, ReportShell, Stat, selectCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { day, downloadCsv, fmtBHD, fmtDate, fmtQty, round3 } from "@/lib/procurement-utils";

const init = { from: "", to: "", status: "", supplier: "", branch: "" };

export default function OrdersPoReport() {
  const ws = useWorkspace("orders");
  const [f, setF] = useState(init);
  const orders = ws.data?.orders ?? [];

  const opts = useMemo(() => ({
    status: [...new Set(orders.map(o => o.status))].sort(),
    supplier: [...new Set(orders.map(o => o.vendorName))].sort(),
    branch: [...new Set(orders.map(o => o.branch))].sort(),
  }), [orders]);

  const rows = useMemo(() => orders
    .filter(o => (!f.status || o.status === f.status) && (!f.supplier || o.vendorName === f.supplier) && (!f.branch || o.branch === f.branch)
      && (!f.from || day(o.date) >= f.from) && (!f.to || day(o.date) <= f.to))
    .map(o => ({ o, received: o.receivedAmount, remaining: o.remainingCommitment })), [orders, f]);

  const t = (k: "received" | "remaining") => rows.some(r => r[k] == null) ? "Needs review"
    : fmtBHD(round3(rows.reduce((a, r) => a + (r[k] ?? 0), 0)));

  return (
    <ReportShell
      title="Purchase Order Report"
      notice="Current receipt position. Date filters select order dates, not historical receipt balances. Physical returns do not reopen a PO automatically."
      description="Order commitments at PO prices, excluding VAT. Posted receipts reduce the unreceived commitment; supplier invoices and payments do not."
      range={{ from: f.from, to: f.to }}
        context={ctx([["Status", f.status], ["Supplier", f.supplier], ["Branch", f.branch]])}
        loading={ws.isLoading} error={ws.isError} fetching={ws.isFetching} generatedAt={ws.data?.generatedAt}
      empty={rows.length === 0} onRefresh={() => void ws.refetch()} onReset={() => setF(init)}
      onExport={() => downloadCsv("purchase-order-report", [
        ["LPO", "Date", "Supplier", "Branch", "Status", "Lines", "Ordered net", "Received at PO prices", "Unreceived commitment", "Receipt status"],
        ...rows.map(r => [r.o.no, day(r.o.date), r.o.vendorName, r.o.branch, r.o.status,
          r.o.lines.map(l => `${l.item} x ${l.qty} ${l.unit} @ ${l.unitPrice}`).join("; "), r.o.total,
          r.received ?? "Needs review", r.remaining ?? "Needs review", r.o.receiptStatus]),
      ])}
      filters={<>
        <DatePresets from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} />
          <Field label="From" id="po-from"><Input id="po-from" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" id="po-to"><Input id="po-to" type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
        {(["status", "supplier", "branch"] as const).map(k => (
          <Field key={k} label={k[0].toUpperCase() + k.slice(1)} id={`po-${k}`}>
            <select id={`po-${k}`} className={selectCls} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}>
              <option value="">All</option>{opts[k].map(o => <option key={o}>{o}</option>)}
            </select>
          </Field>
        ))}
      </>}
      summary={<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Orders" value={String(rows.length)} />
        <Stat label="Ordered net" value={fmtBHD(round3(rows.reduce((sum, r) => sum + r.o.total, 0)))} />
        <Stat label="Received at PO prices" value={t("received")} />
        <Stat label="Unreceived commitment" value={t("remaining")} />
      </div>}
    >
      <div className="p-3">
        <DataTable
          data={rows.map(r => ({
            id: r.o.id,
            no: r.o.no,
            date: r.o.date,
            vendorName: r.o.vendorName,
            branch: r.o.branch,
            status: r.o.status,
            receiptStatus: r.o.receiptStatus,
            linesSummary: r.o.lines.map(l => `${l.item} - ${fmtQty(l.qty)} ${l.unit} @ ${fmtBHD(l.unitPrice)}`).join("; "),
            total: r.o.total,
            received: r.received,
            remaining: r.remaining,
          }))}
          columns={[
            { field: "no", headerName: "LPO", filterable: true, minWidth: 115, cellClass: "font-semibold text-primary" },
            { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
            { field: "vendorName", headerName: "Supplier", filterable: true, minWidth: 150, flex: 1.3 },
            { field: "branch", headerName: "Branch", filterable: true, minWidth: 120, cellClass: "text-xs text-muted-foreground" },
            { field: "status", headerName: "Status", filterable: true, minWidth: 110 },
            { field: "receiptStatus", headerName: "Receipt Status", minWidth: 120, cellClass: "text-xs text-muted-foreground" },
            { field: "linesSummary", headerName: "Lines", minWidth: 180, flex: 1.5, cellClass: "text-xs" },
            { field: "total", headerName: "Ordered net", dataType: "currency", filterable: true, minWidth: 120 },
            { field: "received", headerName: "Received at PO prices", dataType: "currency", minWidth: 135, valueFormatter: ({ value }) => (value == null ? "Needs review" : fmtBHD(Number(value))) },
            { field: "remaining", headerName: "Unreceived commitment", dataType: "currency", filterable: true, minWidth: 145, cellClass: "font-semibold", valueFormatter: ({ value }) => (value == null ? "Needs review" : fmtBHD(Number(value))) },
          ]}
          exportFilename="purchase_order_report"
          ariaLabel="Purchase orders"
          getRowId={(row) => String(row.id)}
        />
      </div>
    </ReportShell>
  );
}
