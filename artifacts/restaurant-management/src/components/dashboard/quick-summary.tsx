import { AlertTriangle, Banknote, ShoppingBag } from "lucide-react";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { count, dateLabel, money } from "@/lib/dashboard-metrics";

export function QuickSummary({ data, showPostingReviews }: { data: ExecutiveOverview; showPostingReviews: boolean }) {
  const scope = data.location === "all" ? "all locations" : data.location;
  const alerts = data.alerts;
  const visibleAlertCounts = [
    alerts.pendingApprovals,
    ...(showPostingReviews ? [alerts.financeReviewCount] : []),
    alerts.accountingExceptionCount,
    data.operations.inventoryAlertCount,
  ];
  const totalAttention = visibleAlertCounts.reduce((total, value) => total + value, 0);
  const breakdown = [
    `${count(alerts.pendingApprovals)} approvals`,
    ...(showPostingReviews ? [`${count(alerts.financeReviewCount)} posting reviews`] : []),
    `${count(alerts.accountingExceptionCount)} ledger exceptions`,
    `${count(data.operations.inventoryAlertCount)} inventory alerts`,
  ].join(" · ");
  const todayLabel = `Today, ${dateLabel(data.businessDate)} · ${scope}`;

  const cards = [
    { className: "overview-kpi-purple", label: "Today's Revenue", value: money(data.today.revenue), detail: todayLabel, Icon: Banknote },
    { className: "overview-kpi-blue", label: "Today's Orders", value: count(data.today.orders), detail: todayLabel, Icon: ShoppingBag },
    { className: "overview-kpi-light border-l-4 border-l-amber-400", label: "Needs Attention", value: count(totalAttention), detail: breakdown, Icon: AlertTriangle },
  ];

  return <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Today's revenue, orders, and attention summary">
    {cards.map(card => <article key={card.label} className={`overview-kpi overview-kpi-tall ${card.className}`}>
      <div className="w-full min-w-0">
        <p>{card.label}</p>
        <strong>{card.value}</strong>
        <span>{card.detail}</span>
      </div>
      <card.Icon aria-hidden="true" />
    </article>)}
  </section>;
}
