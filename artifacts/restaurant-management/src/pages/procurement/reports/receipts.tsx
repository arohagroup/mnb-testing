import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { DatePresets, Field, ReportShell, Stat, selectCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { day, downloadCsv, fmtBHD, fmtDate, fmtQty, round3 } from "@/lib/procurement-utils";

const init = { from: "", to: "", status: "", supplier: "", branch: "" };

export default function ReceiptsReport() {
  const ws = useWorkspace("receipts");
  const [f, setF] = useState(init);
  const receipts = ws.data?.receipts ?? [];
  const returns = ws.data?.goodsReturns ?? [];

  const opts = useMemo(() => ({
    status: [...new Set(receipts.map(r => r.status))].sort(),
    supplier: [...new Set(receipts.map(r => r.vendor))].sort(),
    branch: [...new Set(receipts.map(r => r.branch))].sort(),
  }), [receipts]);

  const rows = useMemo(() => receipts
    .filter(r => (!f.status || r.status === f.status) && (!f.supplier || r.vendor === f.supplier) && (!f.branch || r.branch === f.branch)
      && (!f.from || day(r.date) >= f.from) && (!f.to || day(r.date) <= f.to))
    .flatMap(r => r.lines.map((l, i) => {
      const returned = returns
        .filter(g => g.sourceGrnId === r.id && (!f.to || day(g.date) <= f.to))
        .flatMap(g => g.lines)
        .filter(x => x.sourceLineIndex === i)
        .reduce((t, x) => t + x.returnedQty, 0);
      return { key: `${r.id}-${i}`, r, l, returned, value: round3(l.receivedQty * l.unitCost), diff: round3(l.receivedQty - l.orderedQty) };
    })), [receipts, returns, f]);

  const totalValue = round3(rows.reduce((t, x) => t + x.value, 0));

  return (
    <ReportShell
      title="Goods Receipt Note Report"
      description="Item-level receipt lines. Returned quantity is matched by receipt and exact line number, counted through the To date. Quantities are never summed across units; only value is totalled."
      range={{ from: f.from, to: f.to }}
        context={ctx([["Status", f.status], ["Supplier", f.supplier], ["Branch", f.branch]])}
        loading={ws.isLoading} error={ws.isError} fetching={ws.isFetching} generatedAt={ws.data?.generatedAt}
      empty={rows.length === 0} onRefresh={() => void ws.refetch()} onReset={() => setF(init)}
      onExport={() => downloadCsv("goods-receipt-report", [
        ["GRN", "Date", "Supplier", "Branch", "PO ref", "Status", "Item", "Unit", "Ordered", "Received", "Difference", "Goods return qty", "Unit cost", "Value", "Receipt ID", "Line no", "Source path"],
        ...rows.map(x => [x.r.no, day(x.r.date), x.r.vendor, x.r.branch, x.r.poRef, x.r.status, x.l.item, x.l.unit, x.l.orderedQty, x.l.receivedQty, x.diff, x.returned, x.l.unitCost, x.value, x.r.id, x.key.split("-")[1], "/procurement/receiving"]),
      ])}
      filters={<>
        <DatePresets from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} />
          <Field label="From" id="rc-from"><Input id="rc-from" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" id="rc-to"><Input id="rc-to" type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
        {(["status", "supplier", "branch"] as const).map(k => (
          <Field key={k} label={k[0].toUpperCase() + k.slice(1)} id={`rc-${k}`}>
            <select id={`rc-${k}`} className={selectCls} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}>
              <option value="">All</option>{opts[k].map(o => <option key={o}>{o}</option>)}
            </select>
          </Field>
        ))}
      </>}
      summary={<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Item lines" value={String(rows.length)} />
        <Stat label="Receipts" value={String(new Set(rows.map(x => x.r.id)).size)} />
        <Stat label="Received value" value={fmtBHD(totalValue)} />
      </div>}
    >
      <div className="p-3">
        <DataTable
          data={rows.map(x => ({
            key: x.key,
            no: x.r.no,
            poRef: x.r.poRef,
            date: x.r.date,
            vendor: x.r.vendor,
            branch: x.r.branch,
            status: x.r.status,
            item: x.l.item,
            unit: x.l.unit,
            orderedQty: x.l.orderedQty,
            receivedQty: x.l.receivedQty,
            diff: x.diff,
            returned: x.returned,
            unitCost: x.l.unitCost,
            value: x.value,
          }))}
          columns={[
            { field: "no", headerName: "GRN", filterable: true, minWidth: 115, cellClass: "font-semibold text-primary" },
            { field: "poRef", headerName: "PO Ref", minWidth: 105, cellClass: "text-xs text-muted-foreground" },
            { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
            { field: "vendor", headerName: "Supplier", filterable: true, minWidth: 145, flex: 1.2 },
            { field: "branch", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-xs text-muted-foreground" },
            { field: "status", headerName: "Status", filterable: true, minWidth: 100 },
            { field: "item", headerName: "Item", filterable: true, minWidth: 145, flex: 1.2, cellClass: "font-medium" },
            { field: "unit", headerName: "Unit", minWidth: 70 },
            { field: "orderedQty", headerName: "Ordered", dataType: "number", decimals: 3, minWidth: 95 },
            { field: "receivedQty", headerName: "Received", dataType: "number", decimals: 3, minWidth: 95 },
            { field: "diff", headerName: "Difference", dataType: "number", decimals: 3, minWidth: 95, cellClass: ({ value }) => (Number(value ?? 0) < 0 ? "text-red-700" : "") },
            { field: "returned", headerName: "Returned", dataType: "number", decimals: 3, minWidth: 95 },
            { field: "unitCost", headerName: "Unit cost", dataType: "currency", minWidth: 115 },
            { field: "value", headerName: "Value", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
          ]}
          pinnedBottomRowData={[{ no: "Total", value: totalValue }]}
          exportFilename="goods_receipt_report"
          ariaLabel="Goods receipt lines"
          getRowId={(row) => String(row.key)}
        />
      </div>
    </ReportShell>
  );
}
