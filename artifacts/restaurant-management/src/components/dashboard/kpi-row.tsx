import { Activity, Banknote, ShoppingBag, Table2, Wallet } from "lucide-react";
import type { ExecutiveOverview } from "@workspace/api-client-react";
import { count, dateLabel, money } from "@/lib/dashboard-metrics";
import { ChangeChip } from "./shared";

export function KpiRow({ data, compareLabel }: { data: ExecutiveOverview; compareLabel: string }) {
  const scope = data.location === "all" ? "all locations" : data.location;
  const cards = [
    { cls: "overview-kpi-purple", label: "Today's Revenue", value: money(data.today.revenue), foot: <>Today, {dateLabel(data.businessDate)} · {scope}</>, chip: <ChangeChip current={data.today.revenue} previous={data.today.previousRevenue} />, sub: `vs yesterday ${money(data.today.previousRevenue)}`, Icon: Banknote, light: false },
    { cls: "overview-kpi-blue", label: "Today's Orders", value: count(data.today.orders), foot: <>Today, {dateLabel(data.businessDate)} · {scope}</>, chip: <ChangeChip current={data.today.orders} previous={data.today.previousOrders} />, sub: `vs yesterday ${count(data.today.previousOrders)}`, Icon: ShoppingBag, light: false },
    { cls: "overview-kpi-light", label: "Active Tables", value: count(data.operations.activeTables), foot: <>Live now · {scope}</>, chip: null, sub: `${data.operations.occupiedTables} occupied, ${data.operations.reservedTables} reserved of ${data.operations.totalTables}`, Icon: Table2, light: true },
    { cls: "overview-kpi-light", label: "Gross Profit", value: money(data.summary.grossProfit), foot: <>Selected period · {scope}</>, chip: <ChangeChip current={data.summary.grossProfit} previous={data.comparison.summary.grossProfit} />, sub: `${compareLabel} ${money(data.comparison.summary.grossProfit)}`, Icon: Activity, light: true },
    { cls: "overview-kpi-light", label: "Net Profit", value: money(data.summary.netProfit), foot: <>Selected period · {scope}</>, chip: <ChangeChip current={data.summary.netProfit} previous={data.comparison.summary.netProfit} />, sub: `${compareLabel} ${money(data.comparison.summary.netProfit)}`, Icon: Wallet, light: true },
  ];
  return <section className="overview-kpi-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" aria-label="Business overview KPIs">
    {cards.map(c => <article key={c.label} className={`overview-kpi overview-kpi-tall ${c.cls}`}>
      <div className="w-full"><p>{c.label}</p><strong>{c.value}</strong>
        <span className="kpi-foot">{c.foot}</span>
        <span className="kpi-compare"><em>{c.sub}</em>{c.chip && <b className="kpi-chip">{c.chip}</b>}</span>
      </div><c.Icon aria-hidden="true" />
    </article>)}
  </section>;
}
