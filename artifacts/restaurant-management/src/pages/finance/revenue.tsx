import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from "recharts";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const COLORS = ["#6366f1","#10b981","#f59e0b","#ef4444","#3b82f6","#8b5cf6","#ec4899","#14b8a6"];
const REVENUE_REPORT_START_DATE = "2026-10-02";

export default function RevenueManagement() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["revenue-management", REVENUE_REPORT_START_DATE],
    queryFn: api.finance.revenueManagement,
    refetchInterval: 30000,
  });

  const total: number      = (data as any)?.total       ?? 0;
  const byBranch: any[]    = (data as any)?.byBranch  ?? (data as any)?.by_branch  ?? [];
  const byMonth: any[]     = (data as any)?.byMonth   ?? (data as any)?.by_month   ?? [];
  const byChannel: any[]   = (data as any)?.byChannel ?? (data as any)?.by_channel ?? [];
  const invoices: any[]    = (data as any)?.invoices    ?? [];
  const posOrders: any[]   = (data as any)?.posOrders ?? (data as any)?.pos_orders ?? [];
  const backOffice: any = (data as any)?.sources?.back_office ?? (data as any)?.backOffice ?? (data as any)?.back_office ?? {};
  const backOfficeInvoices: any[] = (data as any)?.back_office_invoices ?? backOffice.invoices ?? backOffice.items ?? [];
  const backOfficeTotal = Number(
    (data as any)?.back_office_invoice_revenue ?? backOffice.total ?? backOffice.totalRevenue ?? 0,
  );
  const backOfficeCount = Number(backOffice.count ?? backOffice.invoiceCount ?? backOfficeInvoices.length);
  const hasRevenueActivity = total > 0 || invoices.length > 0 || posOrders.length > 0 || backOfficeCount > 0;
  const postingSummary = (data as any)?.posPostingSummary ?? (data as any)?.pos_posting_summary;
  const unpostedCount = Number(postingSummary?.unpostedCount ?? postingSummary?.unposted_count ?? 0);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Revenue Management</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Gross billed sales from confirmed invoices and served POS orders, including VAT and before subsequent credits or refunds. Profit &amp; Loss shows net posted income, not this gross total.</p>
        <p className="text-xs text-muted-foreground mt-2">Source integrity: Back-office invoices are shown as a distinct source; combined totals retain the existing source behavior and do not deduplicate records.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-indigo-50 dark:bg-indigo-900/20">
          <p className="text-sm text-muted-foreground">Gross Billed Sales (incl. VAT)</p>
          <p className="text-2xl font-bold text-indigo-700 dark:text-indigo-400 mt-1">{hasRevenueActivity ? fmtBHD(total) : "—"}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {hasRevenueActivity ? `${invoices.length} invoices · ${posOrders.length} POS orders` : "No revenue activity yet"}
          </p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Top Branch</p>
          <p className="text-lg font-bold text-emerald-700 mt-1 truncate">{byBranch[0]?.name ?? "—"}</p>
          <p className="text-sm font-semibold mt-0.5">{byBranch[0] ? fmtBHD(byBranch[0].value) : ""}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Branches Contributing</p>
          <p className="text-2xl font-bold text-amber-700 mt-1">{hasRevenueActivity ? byBranch.length : "—"}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Revenue Channels</p>
          <p className="text-2xl font-bold mt-1">{hasRevenueActivity ? byChannel.length : "—"}</p>
        </Card>
      </div>
      {unpostedCount > 0 && <Card role="alert" className="p-5 border-amber-300 bg-amber-50 dark:bg-amber-950/30">
        <p className="font-semibold">{unpostedCount} POS sales are not linked to a successful accounting posting</p>
        <p className="text-sm mt-1">Their gross value is {fmtBHD(postingSummary?.unpostedGross ?? postingSummary?.unposted_gross)}.
          They are operational sales, not proof of entries in Trial Balance, Balance Sheet or Profit &amp; Loss.
          Check Chart of Accounts → Posting review. Older sales without complete snapshots must be reviewed manually, not automatically backfilled.</p>
        <ul className="mt-2 text-sm space-y-1">{posOrders.filter(order =>
          (order.financeStatus ?? order.finance_status) !== "Posted").map(order =>
          <li key={order.id}>{order.no ?? order.orderNo} — {order.location} — {order.financeStatus ?? order.finance_status ?? "Not linked"}
            {(order.financeReason ?? order.finance_reason) ? `: ${order.financeReason ?? order.finance_reason}` : ""}</li>)}</ul>
      </Card>}
      <Card className="rounded-2xl border border-indigo-200 bg-indigo-50/60 dark:bg-indigo-900/20 p-5">
        <div className="flex items-center justify-between gap-4">
          <div><p className="text-sm font-semibold">Back-office invoice source</p><p className="text-xs text-muted-foreground mt-1">{backOfficeCount ? `${backOfficeCount} invoice records reported by the back-office source` : "No invoice records yet"}</p></div>
          <p className="text-lg font-bold text-indigo-700 dark:text-indigo-300">{backOfficeCount ? fmtBHD(backOfficeTotal) : "—"}</p>
        </div>
      </Card>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading revenue data…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load revenue data. Please try again.
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Monthly trend */}
            {byMonth.length > 0 && (
              <Card className="rounded-2xl border p-6">
                <h2 className="text-lg font-semibold mb-4">Monthly Revenue Trend</h2>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={byMonth.slice(-8)}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border"/>
                    <XAxis dataKey="name" className="text-xs"/>
                    <YAxis className="text-xs" tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
                    <Tooltip formatter={(v:any)=>[fmtBHD(Number(v)),"Revenue"]}/>
                    <Bar dataKey="value" fill="#6366f1" radius={[4,4,0,0]}/>
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            )}

            {/* Channel mix */}
            {byChannel.length > 0 && (
              <Card className="rounded-2xl border p-6">
                <h2 className="text-lg font-semibold mb-4">Revenue by Channel</h2>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={byChannel} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={({name,percent}:any)=>`${name} ${(percent*100).toFixed(0)}%`}>
                      {byChannel.map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]}/>)}
                    </Pie>
                    <Tooltip formatter={(v:any)=>[fmtBHD(Number(v)),"Revenue"]}/>
                  </PieChart>
                </ResponsiveContainer>
              </Card>
            )}
          </div>

          {/* Branch breakdown */}
          {byBranch.length > 0 && (
            <Card className="rounded-2xl border overflow-hidden">
              <div className="px-6 py-4 border-b bg-muted/20">
                <h2 className="font-semibold">Revenue by Branch</h2>
              </div>
              <div className="divide-y">
                {byBranch.sort((a,b)=>b.value-a.value).map((b:any, i:number) => (
                  <div key={b.name} className="flex items-center px-6 py-3 gap-4">
                    <span className="text-xs font-mono text-muted-foreground w-4">{i+1}</span>
                    <span className="font-medium flex-1">{b.name}</span>
                    <div className="flex-1 bg-muted rounded-full h-2 max-w-[200px]">
                      <div className="bg-indigo-500 h-2 rounded-full" style={{width:`${total>0?(b.value/total*100):0}%`}}/>
                    </div>
                    <span className="text-xs text-muted-foreground w-12 text-right">{total>0?((b.value/total)*100).toFixed(1):0}%</span>
                    <span className="font-bold w-32 text-right">{fmtBHD(b.value)}</span>
                  </div>
                ))}
                <div className="flex items-center px-6 py-3 gap-4 bg-muted/20 font-bold">
                  <span className="w-4"/>
                  <span className="flex-1">Total</span>
                  <div className="flex-1 max-w-[200px]"/>
                  <span className="w-12"/>
                  <span className="w-32 text-right">{fmtBHD(total)}</span>
                </div>
              </div>
            </Card>
          )}

          {invoices.length === 0 && posOrders.length === 0 && backOfficeCount === 0 && (
            <Card className="rounded-2xl border p-12 text-center text-muted-foreground">
              No revenue activity since October 2, 2026.
            </Card>
          )}
        </>
      )}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh revenue data. Showing the last loaded data.</p>
      )}
    </div>
  );
}
