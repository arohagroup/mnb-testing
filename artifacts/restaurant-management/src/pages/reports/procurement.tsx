import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Package, TrendingUp, Clock, CheckCircle2 } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetch$ = (from: string, to: string) =>
  fetch(`${BASE}/api/reports/procurement?from=${from}&to=${to}`).then(r => r.json());

const STATUS_COLOR: Record<string, string> = {
  Approved:"bg-green-100 text-green-700", Pending:"bg-yellow-100 text-yellow-700",
  Rejected:"bg-red-100 text-red-700", Completed:"bg-blue-100 text-blue-700",
};

export default function ProcurementReports() {
  const [from, setFrom] = useState("2026-01-01");
  const [to,   setTo]   = useState("2026-08-11");

  const { data, isLoading } = useQuery({
    queryKey: ["report-procurement", from, to],
    queryFn: () => fetch$(from, to),
  });

  const summary  = data?.summary  ?? {};
  const byVendor = data?.byVendor ?? [];
  const entries  = data?.entries  ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Procurement Reports</h1>
          <p className="text-sm text-gray-500">Purchase orders, vendors and goods receiving summary</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-gray-500">From</span>
          <Input type="date" value={from} onChange={e => setFrom(e.target.value)} className="w-36 bg-white" />
          <span className="text-gray-500">to</span>
          <Input type="date" value={to}   onChange={e => setTo(e.target.value)}   className="w-36 bg-white" />
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label:"Total Purchase Orders", value: summary.totalEntries ?? 0,                            icon:Package,     color:"text-blue-600",   bg:"bg-blue-50"   },
              { label:"Total Spend",           value:`BD ${Number(summary.totalSpend ?? 0).toFixed(2)}`,    icon:TrendingUp,  color:"text-red-600",    bg:"bg-red-50"    },
              { label:"Pending Approval",      value: summary.pending ?? 0,                                 icon:Clock,       color:"text-yellow-600", bg:"bg-yellow-50" },
              { label:"Goods Receivings",      value: summary.totalGrn ?? 0,                                icon:CheckCircle2,color:"text-green-600",  bg:"bg-green-50"  },
            ].map(k => (
              <Card key={k.label} className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${k.bg}`}><k.icon className={`h-5 w-5 ${k.color}`} /></div>
                  <div><p className="text-xs text-gray-500">{k.label}</p><p className="text-xl font-bold text-gray-900">{k.value}</p></div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Secondary KPIs */}
          <div className="grid grid-cols-3 gap-4">
            {[
              { label:"Purchase Requests", value:`${summary.approvedRequests ?? 0} approved / ${summary.pendingRequests ?? 0} pending`, sub:`Total value: BD ${Number(summary.requestsValue ?? 0).toFixed(2)}` },
              { label:"GRN Value",         value:`BD ${Number(summary.grnValue ?? 0).toFixed(2)}`,    sub:`${summary.totalGrn ?? 0} goods receiving notes` },
              { label:"Avg PO Value",      value:`BD ${Number(summary.avgPoValue ?? 0).toFixed(2)}`,  sub:`${summary.approved ?? 0} approved POs` },
            ].map(k => (
              <Card key={k.label} className="border-0 shadow-sm">
                <CardContent className="p-4">
                  <p className="text-xs text-gray-500 mb-1">{k.label}</p>
                  <p className="text-lg font-bold text-gray-900">{k.value}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{k.sub}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Top Vendors Chart */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Top Vendors by Spend</CardTitle></CardHeader>
              <CardContent>
                {byVendor.length === 0 ? <p className="text-center text-gray-400 py-8">No data</p> : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={byVendor.slice(0,8)} layout="vertical" barSize={14}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize:10 }} tickFormatter={v => `BD ${v}`} />
                      <YAxis type="category" dataKey="vendor" tick={{ fontSize:10 }} width={110} />
                      <Tooltip formatter={(v: any) => [`BD ${Number(v).toFixed(2)}`, "Spend"]} />
                      <Bar dataKey="totalSpend" name="Spend" fill="#f59e0b" radius={[0,3,3,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Vendor Table */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Vendor Summary</CardTitle></CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <thead><tr className="text-xs text-gray-400 border-b bg-gray-50">
                    <th className="text-left px-4 py-2 font-medium">Vendor</th>
                    <th className="text-right px-4 py-2 font-medium">POs</th>
                    <th className="text-right px-4 py-2 font-medium">Spend</th>
                    <th className="text-right px-4 py-2 font-medium">Pending</th>
                  </tr></thead>
                  <tbody>
                    {byVendor.map((v: any) => (
                      <tr key={v.vendor} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-2 font-medium text-gray-800 truncate max-w-[140px]">{v.vendor}</td>
                        <td className="px-4 py-2 text-right text-gray-600">{v.poCount}</td>
                        <td className="px-4 py-2 text-right font-semibold text-gray-800">BD {Number(v.totalSpend).toFixed(2)}</td>
                        <td className="px-4 py-2 text-right">
                          {v.pending > 0 && <span className="px-1.5 py-0.5 rounded text-xs bg-yellow-100 text-yellow-700">{v.pending}</span>}
                          {v.pending === 0 && <span className="text-gray-300">—</span>}
                        </td>
                      </tr>
                    ))}
                    {byVendor.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-400">No data</td></tr>}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>

          {/* Recent POs */}
          <Card className="border-0 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Purchase Orders</CardTitle>
              <span className="text-xs text-gray-400">{entries.length} records</span>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-xs text-gray-400 border-b bg-gray-50">
                    <th className="text-left px-4 py-2 font-medium">PO Number</th>
                    <th className="text-left px-4 py-2 font-medium">Vendor</th>
                    <th className="text-left px-4 py-2 font-medium">Category</th>
                    <th className="text-right px-4 py-2 font-medium">Amount</th>
                    <th className="text-left px-4 py-2 font-medium">Date</th>
                    <th className="text-left px-4 py-2 font-medium">Status</th>
                  </tr></thead>
                  <tbody>
                    {entries.map((e: any) => (
                      <tr key={e.id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-2 font-mono text-blue-600 font-medium">{e.poNumber}</td>
                        <td className="px-4 py-2 text-gray-700 truncate max-w-[160px]">{e.vendor}</td>
                        <td className="px-4 py-2 text-gray-500">{e.category}</td>
                        <td className="px-4 py-2 text-right font-semibold text-gray-800">BD {Number(e.amount).toFixed(2)}</td>
                        <td className="px-4 py-2 text-gray-400 text-xs">{new Date(e.date).toLocaleDateString("en-BH",{day:"numeric",month:"short",year:"numeric"})}</td>
                        <td className="px-4 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[e.status] ?? "bg-gray-100 text-gray-600"}`}>{e.status}</span>
                        </td>
                      </tr>
                    ))}
                    {entries.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No purchase orders in selected range</td></tr>}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
