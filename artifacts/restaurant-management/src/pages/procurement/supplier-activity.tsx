import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DatePresets, Field, ReportShell, Stat, selectCls, thCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { buildLedger, day, downloadCsv, fmtBHD, fmtDate, statusClass, supplierKey, type LedgerRow } from "@/lib/procurement-utils";

const KINDS = ["PurchaseOrder", "Receipt", "GoodsReturn", "Invoice", "Payment", "PurchaseReturn"];
const init = { from: "", to: "", supplier: "", branch: "", kind: "", q: "" };

export default function SupplierActivity() {
  const ws = useWorkspace("supplier-activity");
  const [f, setF] = useState(init);
  const [sel, setSel] = useState<LedgerRow | null>(null);
  const set = (k: keyof typeof init) => (v: string) => setF(c => ({ ...c, [k]: v }));
  const activity = ws.data?.activity ?? [];

  const suppliers = useMemo(() => {
    const m = new Map<string, string>();
    activity.forEach(a => m.set(supplierKey(a.vendorId, a.vendorName), a.vendorName));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [activity]);
  const branches = useMemo(() => [...new Set(activity.map(a => a.branch).filter(Boolean))].sort(), [activity]);

  const ledger = useMemo(() => buildLedger(activity, f), [activity, f.from, f.to, f.supplier, f.branch]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = f.q.trim().toLowerCase();
  const rows = ledger.rows.filter(r =>
    (!f.kind || r.kind === f.kind) &&
    (!q || [r.reference, r.description, r.vendorName, r.status].join(" ").toLowerCase().includes(q)));
  const filtered = !!(f.kind || q);

  return (
    <>
      <ReportShell
        title="Supplier Activity"
        description="Supplier document ledger: finalized invoices increase payable; completed invoice-linked BHD payments and confirmed credits reduce it. LPOs, receipts and physical returns remain visible without creating duplicate supplier debt."
        range={{ from: f.from, to: f.to }}
        context={ctx([["Supplier", suppliers.find(([k]) => k === f.supplier)?.[1]], ["Branch", f.branch], ["Type", f.kind], ["Search", f.q]])}
        loading={ws.isLoading} error={ws.isError} fetching={ws.isFetching} generatedAt={ws.data?.generatedAt}
        empty={rows.length === 0 && ledger.opening === 0}
        onRefresh={() => void ws.refetch()} onReset={() => setF(init)}
        onExport={() => downloadCsv("supplier-activity", [
          ["Date", "Supplier", "Branch", "Type", "Reference", "Status", "Description", "Amount", "Currency", "Balance impact", "Running balance", "Record ID", "Source path"],
          ["", "", "", "", "Opening balance", "", "", "", "", "", ledger.opening, "", ""],
          ...rows.map(r => [day(r.date), r.vendorName, r.branch, r.kind, r.reference, r.status, r.description, r.amount, r.currency, r.balanceImpact, r.running, r.id, r.sourcePath]),
          ["", "", "", "", "Closing balance", "", "", "", "", "", ledger.closing, "", ""],
        ])}
        filters={<>
          <DatePresets from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} />
          <Field label="From" id="sa-from"><Input id="sa-from" type="date" value={f.from} onChange={e => set("from")(e.target.value)} /></Field>
          <Field label="To" id="sa-to"><Input id="sa-to" type="date" value={f.to} onChange={e => set("to")(e.target.value)} /></Field>
          <Field label="Supplier" id="sa-sup">
            <SearchableSelect
              id="sa-sup"
              value={f.supplier}
              onValueChange={set("supplier")}
              options={[
                { value: "", label: "All suppliers" },
                ...suppliers.map(([key, name]) => ({ value: String(key), label: String(name), searchText: `${name} ${key}` })),
              ]}
              placeholder="All suppliers"
              searchPlaceholder="Search suppliers…"
              className={selectCls}
            />
          </Field>
          <Field label="Branch" id="sa-br">
            <select id="sa-br" className={selectCls} value={f.branch} onChange={e => set("branch")(e.target.value)}>
              <option value="">All branches</option>{branches.map(b => <option key={b}>{b}</option>)}
            </select>
          </Field>
          <Field label="Type" id="sa-kind">
            <select id="sa-kind" className={selectCls} value={f.kind} onChange={e => set("kind")(e.target.value)}>
              <option value="">All types</option>{KINDS.map(k => <option key={k}>{k}</option>)}
            </select>
          </Field>
          <Field label="Search" id="sa-q"><Input id="sa-q" value={f.q} placeholder="Reference or description" onChange={e => set("q")(e.target.value)} /></Field>
        </>}
        summary={<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Opening balance" value={fmtBHD(ledger.opening)} note="All history before From date" />
          <Stat label="Closing balance" value={fmtBHD(ledger.closing)}
            tone={ledger.closing < 0 ? "text-emerald-700" : ""}
            note={ledger.closing < 0 ? "Negative: supplier credit owed to us" : "Payable to supplier"} />
          <Stat label="Rows shown" value={String(rows.length)} note={filtered ? "Type/search hide rows only; running balance unchanged" : "All in-range rows"} />
        </div>}
      >
        <table className="w-full min-w-[1000px] text-sm">
          <caption className="sr-only">Supplier ledger</caption>
          <thead className="bg-muted/40 text-left"><tr>
            {["Date", "Supplier / Branch", "Type", "Reference", "Status"].map(h => <th key={h} scope="col" className={thCls}>{h}</th>)}
            {["Amount", "Balance impact", "Running"].map(h => <th key={h} scope="col" className={`${thCls} text-right`}>{h}</th>)}
          </tr></thead>
          <tbody>
            <tr className="border-t bg-muted/20 font-medium"><td className="px-3 py-2" colSpan={7}>Opening balance</td><td className="px-3 py-2 text-right tabular-nums">{fmtBHD(ledger.opening)}</td></tr>
            {rows.map(r => (
              <tr key={r.id} className="border-t align-top">
                <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(r.date)}</td>
                <td className="px-3 py-2.5"><div>{r.vendorName}</div><div className="text-xs text-muted-foreground">{r.branch}</div></td>
                <td className="px-3 py-2.5">{r.kind}</td>
                <td className="px-3 py-2.5">
                  <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSel(r)}>{r.reference}</button>
                </td>
                <td className="px-3 py-2.5"><Badge variant="outline" className={statusClass(r.status)}>{r.status}</Badge></td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.currency && r.currency !== "BHD" ? `${r.currency} ${r.amount.toFixed(3)}` : fmtBHD(r.amount)}</td>
                <td className={`px-3 py-2.5 text-right tabular-nums ${r.balanceImpact < 0 ? "text-emerald-700" : ""}`}>{fmtBHD(r.balanceImpact)}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{fmtBHD(r.running)}</td>
              </tr>
            ))}
            <tr className="border-t bg-muted/20 font-semibold"><td className="px-3 py-2" colSpan={7}>Closing balance</td><td className="px-3 py-2 text-right tabular-nums">{fmtBHD(ledger.closing)}</td></tr>
          </tbody>
        </table>
      </ReportShell>
      <Dialog open={!!sel} onOpenChange={o => { if (!o) setSel(null); }}>
        <DialogContent className="rounded-2xl sm:max-w-lg">
          <DialogHeader><DialogTitle>{sel?.reference}</DialogTitle><DialogDescription>{sel?.kind} - {sel?.vendorName}</DialogDescription></DialogHeader>
          {sel && <dl className="grid grid-cols-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Date</dt><dd className="col-span-2">{fmtDate(sel.date)}</dd>
            <dt className="text-muted-foreground">Branch</dt><dd className="col-span-2">{sel.branch}</dd>
            <dt className="text-muted-foreground">Status</dt><dd className="col-span-2">{sel.status}</dd>
            <dt className="text-muted-foreground">Description</dt><dd className="col-span-2">{sel.description || "-"}</dd>
            <dt className="text-muted-foreground">Amount</dt><dd className="col-span-2">{sel.currency} {sel.amount.toFixed(3)}</dd>
            <dt className="text-muted-foreground">Balance impact</dt><dd className="col-span-2">{fmtBHD(sel.balanceImpact)}</dd>
            <dt className="text-muted-foreground">Running</dt><dd className="col-span-2">{fmtBHD(sel.running)}</dd>
            <dt className="text-muted-foreground">Source</dt>
            <dd className="col-span-2">{sel.sourcePath ? <Link href={sel.sourcePath} className="text-primary hover:underline">Open source document</Link> : "-"}</dd>
          </dl>}
        </DialogContent>
      </Dialog>
    </>
  );
}
