import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { DatePresets, Field, ReportShell, Stat, selectCls, thCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { day, downloadCsv, fmtBHD, fmtDate } from "@/lib/procurement-utils";

const init = { q: "", category: "", status: "", terms: "", from: "", to: "" };

export default function SuppliersReport() {
  const ws = useWorkspace("suppliers");
  const [f, setF] = useState(init);
  const all = ws.data?.suppliers ?? [];
  const opts = useMemo(() => ({
    category: [...new Set(all.map(s => s.category).filter(Boolean))].sort(),
    status: [...new Set(all.map(s => s.status).filter(Boolean))].sort(),
    terms: [...new Set(all.map(s => s.paymentTerms).filter(Boolean))].sort(),
  }), [all]);
  const q = f.q.trim().toLowerCase();
  const rows = all.filter(s => (!f.category || s.category === f.category) && (!f.status || s.status === f.status) && (!f.terms || s.paymentTerms === f.terms)
    && (!f.from || day(s.createdAt) >= f.from) && (!f.to || day(s.createdAt) <= f.to)
    && (!q || [s.name, s.contactPerson, s.phone, s.email, s.vatNumber, s.crNumber, s.address].join(" ").toLowerCase().includes(q)));

  return (
    <ReportShell
      title="Supplier List Report"
      description="Live supplier master data. Spend is not shown here; see Supplier Activity for balances."
      range={{ from: f.from, to: f.to }}
        context={ctx([["Search", f.q], ["Category", f.category], ["Status", f.status], ["Terms", f.terms]])}
        loading={ws.isLoading} error={ws.isError} fetching={ws.isFetching} generatedAt={ws.data?.generatedAt}
      empty={rows.length === 0} onRefresh={() => void ws.refetch()} onReset={() => setF(init)}
      onExport={() => downloadCsv("supplier-list", [
        ["Supplier", "Category", "Status", "Contact", "Phone", "Email", "Address", "Payment terms", "VAT no", "CR no", "Credit limit", "Created", "Record ID", "Source path"],
        ...rows.map(s => [s.name, s.category, s.status, s.contactPerson, s.phone, s.email, s.address, s.paymentTerms, s.vatNumber, s.crNumber, s.creditLimit, day(s.createdAt), s.id, "/procurement/vendors"]),
      ])}
      filters={<>
        <Field label="Search" id="sl-q"><Input id="sl-q" value={f.q} placeholder="Name, contact, VAT, CR" onChange={e => setF({ ...f, q: e.target.value })} /></Field>
        {(["category", "status", "terms"] as const).map(k => (
          <Field key={k} label={k === "terms" ? "Payment terms" : k[0].toUpperCase() + k.slice(1)} id={`sl-${k}`}>
            <select id={`sl-${k}`} className={selectCls} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}>
              <option value="">All</option>{opts[k].map(o => <option key={o}>{o}</option>)}
            </select>
          </Field>
        ))}
        <DatePresets from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} />
          <Field label="Created from" id="sl-from"><Input id="sl-from" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="Created to" id="sl-to"><Input id="sl-to" type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
      </>}
      summary={<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Suppliers shown" value={`${rows.length} of ${all.length}`} />
        <Stat label="Missing VAT number" value={String(rows.filter(s => !s.vatNumber).length)} />
        <Stat label="Missing CR number" value={String(rows.filter(s => !s.crNumber).length)} />
      </div>}
    >
      <table className="w-full min-w-[1000px] text-sm">
        <caption className="sr-only">Suppliers</caption>
        <thead className="bg-muted/40 text-left"><tr>
          {["Supplier", "Category", "Status", "Contact", "Terms", "VAT / CR", "Created"].map(h => <th key={h} scope="col" className={thCls}>{h}</th>)}
          <th scope="col" className={`${thCls} text-right`}>Credit limit</th>
        </tr></thead>
        <tbody>
          {rows.map(s => (
            <tr key={s.id} className="border-t align-top">
              <td className="px-3 py-2.5 font-medium">{s.name}<div className="text-xs font-normal text-muted-foreground">{s.address}</div></td>
              <td className="px-3 py-2.5">{s.category || "-"}</td>
              <td className="px-3 py-2.5">{s.status}</td>
              <td className="px-3 py-2.5">{s.contactPerson}<div className="text-xs text-muted-foreground">{s.phone} {s.email}</div></td>
              <td className="px-3 py-2.5">{s.paymentTerms || "-"}</td>
              <td className="px-3 py-2.5 text-xs">VAT {s.vatNumber || "-"}<br />CR {s.crNumber || "-"}</td>
              <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(s.createdAt)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{fmtBHD(s.creditLimit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}
