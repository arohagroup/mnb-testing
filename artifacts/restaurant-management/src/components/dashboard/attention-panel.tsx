import type { ExecutiveOverview } from "@workspace/api-client-react";
import { Link } from "wouter";
import { dateLabel } from "@/lib/dashboard-metrics";
import { EmptyState, Panel } from "./shared";

type Item = { key: string; severity: "High" | "Medium" | "Low"; text: string; branch: string; ref: string; href: string; link: string };
const tone = { High: "bg-rose-50 text-rose-700", Medium: "bg-amber-50 text-amber-800", Low: "bg-slate-100 text-slate-600" };

export function AttentionPanel({ data }: { data: ExecutiveOverview }) {
  const a = data.alerts;
  const items: Item[] = [
    ...a.accountingExceptions.map(e => ({ key: `ex-${e.id}`, severity: "High" as const, text: e.reason, branch: e.branch, ref: `${e.journalNo} · ${dateLabel(e.date)}`, href: "/finance/journal-register", link: "Journal register" })),
    ...a.pendingApprovalItems.map(p => ({ key: `ap-${p.id}`, severity: "Medium" as const, text: p.description, branch: p.branch, ref: p.reference, href: "/admin/approvals", link: "Approvals" })),
    ...a.financeReviews.map((r, i) => ({ key: `fr-${r.sourceType}-${r.sourceId}-${i}`, severity: "Medium" as const, text: r.reason, branch: r.branch, ref: `${r.sourceType} ${r.sourceId}`, href: "/finance/journal-register", link: "Journal register" })),
    ...a.inventoryAlerts.map((s, i) => ({ key: `inv-${s.item}-${i}`, severity: (s.status.toLowerCase().includes("critical") ? "High" : "Low") as Item["severity"], text: `${s.item}: ${s.currentStock} ${s.unit} (min ${s.minStock})`, branch: s.location, ref: s.status, href: "/inventory", link: "Inventory" })),
  ];
  const shown = items.slice(0, 8);
  const counts = [["Pending approvals", a.pendingApprovals, "/admin/approvals"], ["Posting reviews", a.financeReviewCount, "/finance/journal-register"], ["Ledger exceptions", a.accountingExceptionCount, "/finance/journal-register"], ["Inventory alerts", data.operations.inventoryAlertCount, "/inventory"]] as const;
  return <Panel title="Needs Attention" subtitle="Current open items. Not filtered by the selected period.">
    <div className="mb-3 flex flex-wrap gap-2">{counts.map(([l, n, href]) => <Link key={l} href={href} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs hover:border-indigo-300 hover:bg-indigo-50"><b className="tabular-nums text-slate-800">{n}</b><span className="text-slate-600">{l}</span></Link>)}</div>
    {shown.length ? <ul className="divide-y divide-slate-100" data-testid="list-attention">{shown.map(i => <li key={i.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-xs">
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${tone[i.severity]}`}>{i.severity}</span>
      <span className="min-w-0 flex-1 basis-48 truncate text-slate-700" title={i.text}>{i.text}</span>
      <span className="text-slate-500">{i.branch || "All branches"}</span><span className="font-mono text-[10px] text-slate-500">{i.ref}</span>
      <Link href={i.href} className="font-semibold text-indigo-600 hover:underline">{i.link}</Link></li>)}</ul>
      : <EmptyState title="Nothing needs attention" detail="No open approvals, ledger exceptions, posting reviews or stock alerts." height="h-28" />}
    {items.length > shown.length && <p className="mt-2 text-[11px] text-slate-500">Showing {shown.length} of {items.length} items. Use the links above for the full lists.</p>}
  </Panel>;
}
