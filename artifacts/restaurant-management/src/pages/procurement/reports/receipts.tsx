import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { DatePresets, Field, ReportShell, Stat, selectCls, thCls } from "@/components/procurement/report-shell";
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
      <table className="w-full min-w-[1100px] text-sm">
        <caption className="sr-only">Goods receipt lines</caption>
        <thead className="bg-muted/40 text-left"><tr>
          {["GRN", "Date", "Supplier / Branch", "Status", "Item", "Unit"].map(h => <th key={h} scope="col" className={thCls}>{h}</th>)}
          {["Ordered", "Received", "Difference", "Returned", "Unit cost", "Value"].map(h => <th key={h} scope="col" className={`${thCls} text-right`}>{h}</th>)}
        </tr></thead>
        <tbody>
          {rows.map(x => (
            <tr key={x.key} className="border-t">
              <td className="px-3 py-2.5 font-semibold text-primary">{x.r.no}<div className="text-[10px] font-normal text-muted-foreground">{x.r.poRef}</div></td>
              <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(x.r.date)}</td>
              <td className="px-3 py-2.5">{x.r.vendor}<div className="text-xs text-muted-foreground">{x.r.branch}</div></td>
              <td className="px-3 py-2.5">{x.r.status}</td>
              <td className="px-3 py-2.5 font-medium">{x.l.item}</td>
              <td className="px-3 py-2.5">{x.l.unit}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(x.l.orderedQty)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(x.l.receivedQty)}</td>
              <td className={`px-3 py-2.5 text-right tabular-nums ${x.diff < 0 ? "text-red-700" : ""}`}>{fmtQty(x.diff)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtQty(x.returned)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtBHD(x.l.unitCost)}</td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{fmtBHD(x.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}
