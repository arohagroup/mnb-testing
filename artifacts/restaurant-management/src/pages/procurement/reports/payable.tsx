import { ctx } from "@/lib/procurement-utils";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DatePresets, Field, ReportShell, Stat, selectCls } from "@/components/procurement/report-shell";
import { useWorkspace } from "@/hooks/use-procurement";
import { day, downloadCsv, fmtBHD, fmtDate, norm, round3, supplierKey } from "@/lib/procurement-utils";

const init = { from: "", to: "", supplier: "", branch: "" };

export default function PayableReport() {
  const ws = useWorkspace("payable");
  const [f, setF] = useState(init);
  const activity = ws.data?.activity ?? [];

  const suppliers = useMemo(() => {
    const m = new Map<string, string>();
    activity.forEach(a => m.set(supplierKey(a.vendorId, a.vendorName), a.vendorName));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [activity]);
  const branches = useMemo(() => [...new Set(activity.map(a => a.branch).filter(Boolean))].sort(), [activity]);

  const { rows, unalloc, totals } = useMemo(() => {
    const scoped = activity.filter(a => (!f.supplier || supplierKey(a.vendorId, a.vendorName) === f.supplier) && (!f.branch || a.branch === f.branch));
    const m = new Map<string, { name: string; branch: string; opening: number; purchases: number; payments: number; credits: number }>();
    const unalloc: typeof activity = [];
    for (const a of scoped) {
      const d = day(a.date);
      const pre = !!f.from && d < f.from;
      const inRange = !pre && (!f.to || d <= f.to);
      if (!pre && !inRange) continue;
      if (a.kind === "Payment" && a.balanceImpact === 0 && a.amount > 0 && inRange) unalloc.push(a);
      if (a.balanceImpact === 0) continue;
      const k = `${supplierKey(a.vendorId, a.vendorName)}|${norm(a.branch)}`;
      const r = m.get(k) ?? { name: a.vendorName, branch: a.branch, opening: 0, purchases: 0, payments: 0, credits: 0 };
      if (pre) r.opening += a.balanceImpact;
      else if (a.kind === "Invoice") r.purchases += a.balanceImpact;
      else if (a.kind === "Payment") r.payments += a.balanceImpact;
      else if (a.kind === "PurchaseReturn") r.credits += a.balanceImpact;
      else r.purchases += a.balanceImpact;
      m.set(k, r);
    }
    const rows = [...m.values()].map(r => ({ ...r, closing: round3(r.opening + r.purchases + r.payments + r.credits) }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.branch.localeCompare(b.branch));
    const gross = rows.filter(r => r.closing > 0).reduce((t, r) => t + r.closing, 0);
    const credit = rows.filter(r => r.closing < 0).reduce((t, r) => t + -r.closing, 0);
    return { rows, unalloc, totals: { gross: round3(gross), credit: round3(credit), net: round3(gross - credit) } };
  }, [activity, f]);

  const sum = (k: "opening" | "purchases" | "payments" | "credits" | "closing") => round3(rows.reduce((t, r) => t + r[k], 0));

  return (
    <ReportShell
      title="Payable Activity Report Summary"
      description="Invoice-based supplier and branch payable movement. LPO commitments and GRN accruals are not counted as additional supplier debt."
      range={{ from: f.from, to: f.to }}
        context={ctx([["Supplier", suppliers.find(([k]) => k === f.supplier)?.[1]], ["Branch", f.branch]])}
        loading={ws.isLoading} error={ws.isError} fetching={ws.isFetching} generatedAt={ws.data?.generatedAt}
      empty={rows.length === 0 && unalloc.length === 0}
      onRefresh={() => void ws.refetch()} onReset={() => setF(init)}
      notice="Figures use current document status and document dates, not historical status at the period end. Openings include recorded documents only; no verified legacy opening balance was imported. Legacy invoices without a verified outlet remain unassigned rather than being guessed into a branch. Accounts Payable shows the separate GL reconciliation."
      onExport={() => downloadCsv("payable-activity-summary", [
        ["Supplier", "Branch", "Opening", "Purchases", "Payments", "Credits", "Closing", "Position", "Basis"],
        ...rows.map(r => [r.name, r.branch, r.opening, r.purchases, r.payments, r.credits, r.closing, r.closing < 0 ? "Supplier credit" : "Payable", "Server activity ledger (current status, document dates)"]),
        ["Total", "", sum("opening"), sum("purchases"), sum("payments"), sum("credits"), sum("closing"), ""],
        [],
        ["Gross payable", totals.gross], ["Supplier credits", totals.credit],
        [],
        ["Unallocated or non-BHD payments (zero impact)"],
        ["Date", "Supplier", "Branch", "Reference", "Status", "Currency", "Amount", "Record ID", "Source path"],
        ...unalloc.map(u => [day(u.date), u.vendorName, u.branch, u.reference, u.status, u.currency, u.amount, u.id, u.sourcePath]),
      ])}
      filters={<>
        <DatePresets from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} />
          <Field label="From" id="pr-from"><Input id="pr-from" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" id="pr-to"><Input id="pr-to" type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
        <Field label="Supplier" id="pr-sup">
          <SearchableSelect
            id="pr-sup"
            value={f.supplier}
            onValueChange={value => setF({ ...f, supplier: value })}
            options={[
              { value: "", label: "All suppliers" },
              ...suppliers.map(([key, name]) => ({ value: String(key), label: String(name), searchText: `${name} ${key}` })),
            ]}
            placeholder="All suppliers"
            searchPlaceholder="Search suppliers…"
            className={selectCls}
          />
        </Field>
        <Field label="Branch" id="pr-br">
          <select id="pr-br" className={selectCls} value={f.branch} onChange={e => setF({ ...f, branch: e.target.value })}>
            <option value="">All branches</option>{branches.map(b => <option key={b}>{b}</option>)}
          </select>
        </Field>
      </>}
      summary={<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Gross payable" value={fmtBHD(totals.gross)} note="Suppliers with positive closing" />
        <Stat label="Supplier credits" value={fmtBHD(totals.credit)} tone="text-emerald-700" note="Suppliers with negative closing" />
        <Stat label="Net position" value={fmtBHD(totals.net)} />
      </div>}
    >
      <div className="p-3">
        <DataTable
          data={rows}
          columns={[
            { field: "name", headerName: "Supplier", filterable: true, minWidth: 165, flex: 1.4, cellClass: "font-medium" },
            { field: "branch", headerName: "Branch", filterable: true, minWidth: 125 },
            { field: "opening", headerName: "Opening", dataType: "currency", minWidth: 115 },
            { field: "purchases", headerName: "Purchases", dataType: "currency", filterable: true, minWidth: 115 },
            { field: "payments", headerName: "Payments", dataType: "currency", minWidth: 115 },
            { field: "credits", headerName: "Credits", dataType: "currency", minWidth: 115 },
            {
              field: "closing",
              headerName: "Closing",
              dataType: "currency",
              filterable: true,
              minWidth: 135,
              cellClass: ({ value }) => (Number(value ?? 0) < 0 ? "font-semibold text-emerald-700" : "font-semibold"),
              valueFormatter: ({ value }) => {
                const n = Number(value ?? 0);
                return n < 0 ? `${fmtBHD(n)} (credit)` : fmtBHD(n);
              },
            },
          ]}
          pinnedBottomRowData={[{
            name: "Total",
            branch: "",
            opening: sum("opening"),
            purchases: sum("purchases"),
            payments: sum("payments"),
            credits: sum("credits"),
            closing: sum("closing"),
          }]}
          exportFilename="payable_activity_summary"
          ariaLabel="Payable activity by supplier and branch"
          getRowId={(row) => `${row.name}|${row.branch}`}
        />
      </div>
      {unalloc.length > 0 && (
        <div className="border-t p-4">
          <h2 className="text-sm font-semibold">Unallocated or non-BHD payments - zero balance impact</h2>
          <p className="text-xs text-muted-foreground mb-2">Excluded until explicitly allocated to a finalized supplier invoice in BHD. Older PO-only payments remain unallocated for review.</p>
          <ul className="text-sm divide-y">
            {unalloc.map(u => (
              <li key={u.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>{fmtDate(u.date)} - {u.reference} - {u.vendorName} ({u.branch}) - {u.status}</span>
                <span className="tabular-nums">{u.currency} {u.amount.toFixed(3)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ReportShell>
  );
}
