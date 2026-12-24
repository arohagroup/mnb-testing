import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Card } from "@/components/ui/card";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Monthly totals for the latest six months present in the supplied rows. */
export function MonthlyTrendChart({ title, rows }: { title: string; rows: Array<{ date?: string | null; amount?: unknown }> }) {
  const monthlyMap: Record<string, number> = {};
  rows.forEach(row => {
    const month = String(row.date || "").slice(0, 7);
    if (month) monthlyMap[month] = (monthlyMap[month] || 0) + Number(row.amount || 0);
  });
  const months = Object.entries(monthlyMap).sort().slice(-6);
  // Across a year end, "Jan" alone would not say which year's books it belongs to.
  const spansYears = new Set(months.map(([key]) => key.slice(0, 4))).size > 1;
  const chartData = months.map(([key, amount]) => {
    const monthName = MONTHS[Number(key.slice(5)) - 1] ?? key;
    return {
      name: spansYears ? `${monthName} ${key.slice(0, 4)}` : monthName,
      period: `${monthName} ${key.slice(0, 4)}`,
      amount: Number(amount.toFixed(3)),
    };
  });

  if (chartData.length === 0) return null;

  return (
    <Card className="rounded-2xl border p-6">
      <h2 className="text-lg font-semibold mb-4">{title}</h2>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-border"/>
          <XAxis dataKey="name" className="text-xs"/>
          <YAxis className="text-xs"/>
          <Tooltip
            formatter={(v: any) => [fmtBHD(Number(v)), "Amount"]}
            labelFormatter={(label, payload) => payload?.[0]?.payload?.period ?? label}
          />
          <Bar dataKey="amount" fill="#6366f1" radius={[4, 4, 0, 0]}/>
        </BarChart>
      </ResponsiveContainer>
    </Card>
  );
}
