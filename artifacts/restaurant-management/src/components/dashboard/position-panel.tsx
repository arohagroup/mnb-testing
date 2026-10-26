import type { ExecutiveOverview } from "@workspace/api-client-react";
import { Link } from "wouter";
import { dateLabel, money } from "@/lib/dashboard-metrics";
import { Panel } from "./shared";

export function PositionPanel({ data }: { data: ExecutiveOverview }) {
  const fp = data.financialPosition;
  const asOf = dateLabel(fp.asOf.slice(0, 10));
  const rows = [["Cash & Bank", fp.cashBank], ["Accounts Receivable", fp.accountsReceivable], ["Accounts Payable", fp.accountsPayable], ["Inventory Value", fp.inventoryValue]] as const;
  const missing = rows.some(r => r[1] == null);
  return <Panel title="Financial Position" subtitle={`Current snapshot as of ${asOf}. Not filtered by the selected period.`}>
    <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
      {rows.map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 px-3 py-2.5"><p className="text-[10px] font-semibold text-slate-500">{l}</p><p className={`mt-1 text-sm font-bold tabular-nums ${v == null ? "text-amber-700" : "text-slate-800"}`}>{money(v)}</p></div>)}
    </div>
    <p className="mt-2 text-[11px] text-slate-500">Balance snapshot as of {asOf}; period comparison is not available for balances.{missing && <> Unavailable values are not estimated. <Link href="/finance/chart-of-accounts" className="font-semibold text-indigo-600 underline">Review account mappings</Link>.</>}</p>
    {fp.inventoryReviewCount > 0 && <p className="mt-1 text-[11px] text-slate-500">{fp.inventoryReviewCount} inventory item{fp.inventoryReviewCount === 1 ? " is" : "s are"} awaiting valuation review and excluded from inventory value. <Link href="/inventory" className="font-semibold text-indigo-600 underline">Open inventory</Link></p>}
    {fp.mappingWarnings.length > 0 && <p className="mt-1 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">{fp.mappingWarnings.join(" · ")}</p>}
  </Panel>;
}
