import { useState } from "react";
import { AlertTriangle, Banknote, ShoppingBag } from "lucide-react";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { count, dateLabel, money } from "@/lib/dashboard-metrics";
import { attentionTone, getAttentionItems } from "./attention-panel";

export function QuickSummary({ data, showPostingReviews }: { data: ExecutiveOverview; showPostingReviews: boolean }) {
  const [attentionOpen, setAttentionOpen] = useState(false);
  const scope = data.location === "all" ? "all locations" : data.location;
  const alerts = data.alerts;
  const visibleAlertCounts = [
    alerts.pendingApprovals,
    ...(showPostingReviews ? [alerts.financeReviewCount] : []),
    alerts.accountingExceptionCount,
    data.operations.inventoryAlertCount,
  ];
  const totalAttention = visibleAlertCounts.reduce((total, value) => total + value, 0);
  const attentionItems = getAttentionItems(data, showPostingReviews);
  const moduleLinks = [
    { label: `Approvals (${count(alerts.pendingApprovals)})`, total: alerts.pendingApprovals, href: "/admin/approvals" },
    ...(showPostingReviews ? [{ label: `Posting reviews (${count(alerts.financeReviewCount)})`, total: alerts.financeReviewCount, href: "/finance/journal-register" }] : []),
    { label: `Ledger exceptions (${count(alerts.accountingExceptionCount)})`, total: alerts.accountingExceptionCount, href: "/finance/journal-register" },
    { label: `Inventory alerts (${count(data.operations.inventoryAlertCount)})`, total: data.operations.inventoryAlertCount, href: "/inventory" },
  ].filter(item => item.total > 0);
  const todayLabel = `Today, ${dateLabel(data.businessDate)} · ${scope}`;

  const cards = [
    { className: "overview-kpi-purple", label: "Today's Revenue", value: money(data.today.revenue), detail: todayLabel, Icon: Banknote },
    { className: "overview-kpi-blue", label: "Today's Orders", value: count(data.today.orders), detail: todayLabel, Icon: ShoppingBag },
  ];

  return <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Today's revenue, orders, and attention summary">
    {cards.map(card => <article key={card.label} className={`overview-kpi overview-kpi-tall ${card.className}`}>
      <div className="w-full min-w-0"><p>{card.label}</p><strong>{card.value}</strong><span>{card.detail}</span></div>
      <card.Icon aria-hidden="true" />
    </article>)}
    <Dialog open={attentionOpen} onOpenChange={setAttentionOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          disabled={totalAttention === 0}
          aria-label={totalAttention === 0 ? "No open attention items" : `View ${totalAttention} attention items`}
          data-testid="button-attention-summary"
          className="overview-kpi overview-kpi-tall overview-kpi-light w-full border-l-4 border-l-amber-400 text-left transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-default"
        >
          <div className="w-full min-w-0"><p>Needs Attention</p><strong>{count(totalAttention)}</strong><span>{totalAttention ? "Select to view details" : "No open items"}</span></div>
          <AlertTriangle aria-hidden="true" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Needs Attention</DialogTitle>
          <DialogDescription>Current open items for {scope}. This list is not filtered by the dashboard date range.</DialogDescription>
        </DialogHeader>
        {attentionItems.length > 0 ? <ul className="divide-y rounded-lg border">
          {attentionItems.map(item => <li key={item.key} className="flex flex-wrap items-start gap-3 px-3 py-3 text-sm">
            <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${attentionTone[item.severity]}`}>{item.severity}</span>
            <div className="min-w-0 flex-1">
              <p className="break-words text-slate-800">{item.text}</p>
              <p className="mt-1 text-xs text-slate-500">{item.branch || "All branches"} · <span className="font-mono">{item.ref}</span></p>
            </div>
            <Link href={item.href} className="shrink-0 text-xs font-semibold text-indigo-600 hover:underline">{item.link}</Link>
          </li>)}
        </ul> : <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Open alert details are not available here. Use the relevant module pages to review them.</p>}
        {attentionItems.length < totalAttention && <p className="text-xs text-slate-500">Showing {attentionItems.length} of {totalAttention} open items. Use the module shortcuts below to see complete lists.</p>}
        {moduleLinks.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Full attention lists">
          {moduleLinks.map(item => <Link key={item.href + item.label} href={item.href} className="rounded-lg border px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50">{item.label}</Link>)}
        </div>}
      </DialogContent>
    </Dialog>
  </section>;
}
