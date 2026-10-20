import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { DatePresets, Field, ReportShell, Stat, selectCls, thCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { activeFor, day, downloadCsv, fmtBHD, fmtDate, fmtQty, round3 } from "@/lib/procurement-utils";

const init = { from: "", to: "", status: "", supplier: "", branch: "" };

export default function OrdersPoReport() {
  const ws = useWorkspace("orders");
  const [f, setF] = useState(init);
  const orders = ws.data?.orders ?? [];
  const payments = ws.data?.payments ?? [];
  const credits = ws.data?.credits ?? [];

  const opts = useMemo(() => ({
    status: [...new Set(orders.map(o => o.status))].sort(),
    supplier: [...new Set(orders.map(o => o.vendorName))].sort(),
    branch: [...new Set(orders.map(o => o.branch))].sort(),
  }), [orders]);

  const rows = useMemo(() => orders
    .filter(o => (!f.status || o.status === f.status) && (!f.supplier || o.vendorName === f.supplier) && (!f.branch || o.branch === f.branch)
      && (!f.from || day(o.date) >= f.from) && (!f.to || day(o.date) <= f.to))
    .map(o => {
      const { paid, credited } = activeFor(o, payments, credits, f.to);
      const charge = o.status === "Received" ? o.total : 0;
      return { o, paid, credited, charge, balance: round3(charge - paid - credited) };
    }), [orders, payments, credits, f]);

  const t = (k: "paid" | "credited" | "balance") => round3(rows.reduce((a, r) => a + r[k], 0));

  return (
    <ReportShell
      title="Purchase Order Report"
      notice="Current-status report: order status is live, while payments and credits are counted as of the To date (if set) using their current status, not their status on that date."
      description="Live LPO lines and totals with completed allocated BHD payments and confirmed purchase credits. Balance counts only Received LPOs."
      range={{ from: f.from, to: f.to }}
        context={ctx([["Status", f.status], ["Supplier", f.supplier], ["Branch", f.branch]])}
        loading={ws.isLoading} error={ws.isError} fetching={ws.isFetching} generatedAt={ws.data?.generatedAt}
      empty={rows.length === 0} onRefresh={() => void ws.refetch()} onReset={() => setF(init)}
      onExport={() => downloadCsv("purchase-order-report", [
        ["LPO", "Date", "Supplier", "Branch", "Status", "Lines", "Total", "Paid (BHD)", "Credits", "Balance", "Record ID", "Source path"],
        ...rows.map(r => [r.o.no, day(r.o.date), r.o.vendorName, r.o.branch, r.o.status,
          r.o.lines.map(l => `${l.item} x ${l.qty} ${l.unit} @ ${l.unitPrice}`).join("; "), r.o.total, r.paid, r.credited, r.balance, r.o.id, "/procurement/orders"]),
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
        <Stat label="Paid (BHD)" value={fmtBHD(t("paid"))} />
        <Stat label="Confirmed credits" value={fmtBHD(t("credited"))} tone="text-emerald-700" />
        <Stat label="Balance" value={fmtBHD(t("balance"))} />
      </div>}
    >
      <table className="w-full min-w-[1000px] text-sm">
        <caption className="sr-only">Purchase orders</caption>
        <thead className="bg-muted/40 text-left"><tr>
          {["LPO", "Date", "Supplier / Branch", "Status", "Lines"].map(h => <th key={h} scope="col" className={thCls}>{h}</th>)}
          {["Total", "Paid", "Credits", "Balance"].map(h => <th key={h} scope="col" className={`${thCls} text-right`}>{h}</th>)}
        </tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.o.id} className="border-t align-top">
              <td className="px-3 py-2.5 font-semibold text-primary">{r.o.no}</td>
              <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(r.o.date)}</td>
              <td className="px-3 py-2.5">{r.o.vendorName}<div className="text-xs text-muted-foreground">{r.o.branch}</div></td>
              <td className="px-3 py-2.5">{r.o.status}</td>
              <td className="px-3 py-2.5 text-xs">{r.o.lines.map((l, i) => <div key={i}>{l.item} - {fmtQty(l.qty)} {l.unit} @ {fmtBHD(l.unitPrice)}</div>)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtBHD(r.o.total)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtBHD(r.paid)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtBHD(r.credited)}</td>
              <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${r.balance < 0 ? "text-emerald-700" : ""}`}>{fmtBHD(r.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}
