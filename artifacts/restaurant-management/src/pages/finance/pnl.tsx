import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const INCOME_TYPES = ["Revenue","Other Income"];
const EXPENSE_TYPES = ["Cost of Goods Sold","Expenses","Other Expenses"];

function bahrainToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

export default function PnL() {
  const [toDate, setToDate] = useState(bahrainToday);
  const [fromDate, setFromDate] = useState(() => `${bahrainToday().slice(0, 7)}-01`);
  const { data: rows, isLoading, isError } = useQuery({
    queryKey: ["pnl", fromDate, toDate],
    queryFn: () => api.finance.pnl(fromDate, toDate),
  });
  const items: any[] = Array.isArray(rows) ? rows : [];

  const income   = items.filter(r => INCOME_TYPES.includes(r.type));
  const expenses = items.filter(r => EXPENSE_TYPES.includes(r.type));

  const amt = (r: any) => Number(r.periodAmount ?? r.period_amount) || 0;
  const totalRevenue  = income.filter(r=>r.type==="Revenue").reduce((s,r)=>s+amt(r),0);
  const totalCOGS     = expenses.filter(r=>r.type==="Cost of Goods Sold").reduce((s,r)=>s+amt(r),0);
  const grossProfit   = totalRevenue - totalCOGS;
  const totalOpex     = expenses.filter(r=>r.type==="Expenses").reduce((s,r)=>s+amt(r),0);
  const totalOtherInc = income.filter(r=>r.type==="Other Income").reduce((s,r)=>s+amt(r),0);
  const totalOtherExp = expenses.filter(r=>r.type==="Other Expenses").reduce((s,r)=>s+amt(r),0);
  const netProfit     = grossProfit - totalOpex + totalOtherInc - totalOtherExp;

  const chartData = [
    { name: "Revenue", value: totalRevenue, fill: "#10b981" },
    { name: "COGS",    value: totalCOGS,    fill: "#f59e0b" },
    { name: "OpEx",    value: totalOpex,    fill: "#ef4444" },
    { name: "Net Profit", value: netProfit, fill: netProfit >= 0 ? "#6366f1" : "#ef4444" },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Profit & Loss</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Income and expenses from posted journal entries for the selected dates.</p>
      </div>

      <Card className="flex flex-wrap items-end gap-4 rounded-2xl border p-4">
        <div className="space-y-1.5">
          <label htmlFor="pnl-from-date" className="text-sm font-medium">From</label>
          <input
            id="pnl-from-date"
            aria-label="P&L from date"
            type="date"
            value={fromDate}
            max={toDate}
            onChange={event => {
              if (!event.target.value) return;
              setFromDate(event.target.value);
              if (event.target.value > toDate) setToDate(event.target.value);
            }}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="pnl-to-date" className="text-sm font-medium">To</label>
          <input
            id="pnl-to-date"
            aria-label="P&L to date"
            type="date"
            value={toDate}
            min={fromDate}
            max={bahrainToday()}
            onChange={event => {
              if (event.target.value && event.target.value >= fromDate) setToDate(event.target.value);
            }}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
        </div>
        <p className="pb-2 text-xs text-muted-foreground">Only posted entries dated in this range are included.</p>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Total Revenue</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalRevenue)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Gross Profit</p>
          <p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{fmtBHD(grossProfit)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{totalRevenue > 0 ? ((grossProfit/totalRevenue)*100).toFixed(1) : 0}% margin</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">Operating Expenses</p>
          <p className="text-xl font-bold text-red-700 dark:text-red-400 mt-1">{fmtBHD(totalOpex)}</p>
        </Card>
        <Card className={`rounded-2xl border p-5 ${netProfit>=0?"bg-indigo-50 dark:bg-indigo-900/20":"bg-red-50 dark:bg-red-900/20"}`}>
          <p className="text-sm text-muted-foreground">Net Profit</p>
          <p className={`text-xl font-bold mt-1 ${netProfit>=0?"text-indigo-700 dark:text-indigo-400":"text-red-700 dark:text-red-400"}`}>{fmtBHD(netProfit)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{totalRevenue > 0 ? ((netProfit/totalRevenue)*100).toFixed(1) : 0}% net margin</p>
        </Card>
      </div>

      {!isLoading && items.length > 0 && (
        <Card className="rounded-2xl border p-6">
          <h2 className="text-lg font-semibold mb-4">P&L Overview</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border"/>
              <XAxis dataKey="name" className="text-xs"/>
              <YAxis className="text-xs" tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
              <Tooltip formatter={(v:any)=>[fmtBHD(Number(v)),"Amount"]}/>
              <Bar dataKey="value" fill="#6366f1" radius={[4,4,0,0]}>
                {chartData.map((d,i) => (
                  <rect key={i} fill={d.fill}/>
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading P&L…</div>
      ) : isError && rows === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the Profit &amp; Loss report. Please try again.
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Income */}
          <Card className="rounded-2xl border overflow-hidden">
            <div className="px-6 py-4 border-b bg-emerald-50 dark:bg-emerald-900/20">
              <h2 className="font-semibold text-emerald-700 dark:text-emerald-400">Income</h2>
            </div>
            <div className="divide-y">
              {income.map((r:any) => (
                <div key={r.id} className="flex justify-between px-6 py-3 text-sm hover:bg-muted/20">
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.code} · {r.type}</p>
                  </div>
                  <p className="font-semibold text-emerald-700">{fmtBHD(amt(r))}</p>
                </div>
              ))}
              <div className="flex justify-between px-6 py-3 bg-emerald-50/50 font-bold text-sm">
                <span>Total Income</span>
                <span className="text-emerald-700">{fmtBHD(totalRevenue + totalOtherInc)}</span>
              </div>
            </div>
          </Card>

          {/* Expenses */}
          <Card className="rounded-2xl border overflow-hidden">
            <div className="px-6 py-4 border-b bg-red-50 dark:bg-red-900/20">
              <h2 className="font-semibold text-red-700 dark:text-red-400">Expenses</h2>
            </div>
            <div className="divide-y">
              {expenses.map((r:any) => (
                <div key={r.id} className="flex justify-between px-6 py-3 text-sm hover:bg-muted/20">
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.code} · {r.type}</p>
                  </div>
                  <p className="font-semibold text-red-700">{fmtBHD(amt(r))}</p>
                </div>
              ))}
              <div className="flex justify-between px-6 py-3 bg-red-50/50 font-bold text-sm">
                <span>Total Expenses</span>
                <span className="text-red-700">{fmtBHD(totalCOGS + totalOpex + totalOtherExp)}</span>
              </div>
            </div>
          </Card>
        </div>
      )}
      {isError && rows !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the Profit &amp; Loss report. Showing the last loaded data.</p>
      )}

      {/* Net profit summary */}
      {!isLoading && items.length > 0 && (
        <Card className={`rounded-2xl border p-6 ${netProfit>=0?"bg-indigo-50 dark:bg-indigo-900/20":"bg-red-50 dark:bg-red-900/20"}`}>
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold">Net Profit / (Loss)</h2>
              <p className="text-sm text-muted-foreground">Revenue − COGS − Operating Expenses + Other Income − Other Expenses</p>
            </div>
            <p className={`text-3xl font-bold ${netProfit>=0?"text-indigo-700 dark:text-indigo-400":"text-red-700 dark:text-red-400"}`}>{fmtBHD(netProfit)}</p>
          </div>
        </Card>
      )}
    </div>
  );
}
