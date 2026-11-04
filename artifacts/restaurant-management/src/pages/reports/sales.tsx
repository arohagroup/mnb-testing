import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from "recharts";
import { TrendingUp, ShoppingBag, CheckCircle2, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { bahrainToday } from "@/lib/dashboard-date-ranges";
import { LOCATION_NAMES, useLocationContext, type LocationName } from "@/context/location-context";
import { useStaffAuth } from "@/context/auth-context";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const SALES_REPORT_START_DATE = "2026-11-03";
const fetch$ = (from: string, to: string, location: string) => {
  const params = new URLSearchParams({ from, to, location });
  return fetch(`${BASE}/api/reports/sales?${params}`).then(r => r.json());
};

const STATUS_COLOR: Record<string, string> = {
  completed: "bg-green-100 text-green-700", cancelled: "bg-red-100 text-red-700",
  pending: "bg-yellow-100 text-yellow-700", active: "bg-blue-100 text-blue-700",
};

export default function SalesReports() {
  const [from, setFrom] = useState(SALES_REPORT_START_DATE);
  const [to, setTo] = useState(bahrainToday);
  const { selectedLocation, setSelectedLocation } = useLocationContext();
  const { staff } = useStaffAuth();
  const canSeeAllLocations = !staff
    || staff.role === "Super Admin"
    || staff.branch === "All Branches"
    || staff.outlets.length === LOCATION_NAMES.length;
  const availableLocations: LocationName[] = canSeeAllLocations
    ? [...LOCATION_NAMES]
    : staff.outlets.filter((outlet): outlet is LocationName =>
        (LOCATION_NAMES as readonly string[]).includes(outlet),
      );

  const { data, isLoading } = useQuery({
    queryKey: ["report-sales", from, to, selectedLocation],
    queryFn: () => fetch$(from, to, selectedLocation),
  });
  const {
    data: paymentReport,
    isLoading: paymentReportLoading,
    isError: paymentReportError,
  } = useQuery({
    queryKey: ["report-payment-totals", from, to, selectedLocation],
    queryFn: () => api.paymentReports.salesTotals(from, to, selectedLocation),
  });

  const summary   = data?.summary   ?? {};
  const daily     = data?.daily     ?? [];
  const topItems  = data?.topItems  ?? [];
  const byBranch  = data?.byBranch  ?? [];
  const byStatus  = data?.byStatus  ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Sales Reports</h1>
          <p className="text-sm text-gray-500">Revenue, order volume and item performance</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="sales-report-location" className="text-gray-500">Location</label>
          <select
            id="sales-report-location"
            aria-label="Filter sales report by location"
            value={selectedLocation}
            onChange={e => setSelectedLocation(e.target.value as typeof selectedLocation)}
            className="h-9 rounded-md border border-input bg-white px-3 text-sm"
          >
            <option value="all">{canSeeAllLocations ? "All Locations" : "All Assigned Locations"}</option>
            {availableLocations.map(location => (
              <option key={location} value={location}>{location}</option>
            ))}
          </select>
          <span className="text-gray-500">From</span>
          <Input aria-label="From date" type="date" min={SALES_REPORT_START_DATE} value={from} onChange={e => setFrom(e.target.value)} className="w-36 bg-white" />
          <span className="text-gray-500">to</span>
          <Input aria-label="To date" type="date" min={SALES_REPORT_START_DATE} value={to} onChange={e => setTo(e.target.value)} className="w-36 bg-white" />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        This report includes POS sales from 03 Nov 2026 onward. Older transactions remain in POS, inventory, and finance history.
      </p>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : (
        <>
          {/* KPI row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label:"Total Orders",    value: summary.totalOrders ?? 0,                          icon:ShoppingBag,  color:"text-blue-600",   bg:"bg-blue-50"   },
              { label:"Total Revenue",   value:`BD ${Number(summary.totalRevenue ?? 0).toFixed(2)}`,  icon:TrendingUp,   color:"text-green-600",  bg:"bg-green-50"  },
              { label:"Avg Order Value", value:`BD ${Number(summary.avgOrderValue ?? 0).toFixed(2)}`,  icon:TrendingUp,   color:"text-purple-600", bg:"bg-purple-50" },
              { label:"Completed",       value: summary.completed ?? 0,                             icon:CheckCircle2, color:"text-teal-600",   bg:"bg-teal-50"   },
            ].map(k => (
              <Card key={k.label} className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${k.bg}`}><k.icon className={`h-5 w-5 ${k.color}`} /></div>
                  <div><p className="text-xs text-gray-500">{k.label}</p><p className="text-xl font-bold text-gray-900">{k.value}</p></div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">POS Tender Reconciliation</CardTitle>
              <p className="text-xs text-gray-500">Recorded allocations by configured payment method. These records do not represent gateway settlements.</p>
            </CardHeader>
            <CardContent>
              {paymentReportLoading ? (
                <p className="py-4 text-sm text-gray-500">Loading tender totals…</p>
              ) : paymentReportError ? (
                <p className="py-4 text-sm text-red-600">Tender totals could not be loaded.</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {(paymentReport?.paymentTotals ?? []).map((method: any) => (
                      <div key={method.paymentMethodId} className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-gray-800 truncate">{method.methodName}</span>
                          <span className="text-[11px] text-gray-500">{method.orderCount} orders</span>
                        </div>
                        <p className="mt-2 text-lg font-bold text-gray-900">BHD {Number(method.amount).toFixed(3)}</p>
                        {Number(method.changeAmount) > 0 && (
                          <p className="text-[11px] text-gray-500">Cash change returned: BHD {Number(method.changeAmount).toFixed(3)}</p>
                        )}
                      </div>
                    ))}
                    {paymentReport?.paymentTotals?.length === 0 && (
                      <p className="py-3 text-sm text-gray-400">No configured payment methods found.</p>
                    )}
                  </div>
                  {Number(paymentReport?.unrecordedOrderCount ?? 0) > 0 && (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      {paymentReport.unrecordedOrderCount} historical order(s), totaling BHD {Number(paymentReport.unrecordedAmount).toFixed(3)}, have no saved tender details.
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Daily Revenue Chart */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Daily Revenue</CardTitle></CardHeader>
              <CardContent>
                {daily.length === 0 ? <p className="text-center text-gray-400 py-8">No data</p> : (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={daily.map((d: any) => ({ ...d, day: new Date(d.day).toLocaleDateString("en-BH",{day:"numeric",month:"short"}) }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="day" tick={{ fontSize:11 }} />
                      <YAxis tick={{ fontSize:11 }} tickFormatter={v => `BD ${v}`} />
                      <Tooltip formatter={(v: any) => [`BD ${Number(v).toFixed(2)}`,""]} />
                      <Bar dataKey="revenue" name="Revenue" fill="#3b82f6" radius={[3,3,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Daily Orders Chart */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Daily Order Volume</CardTitle></CardHeader>
              <CardContent>
                {daily.length === 0 ? <p className="text-center text-gray-400 py-8">No data</p> : (
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={daily.map((d: any) => ({ ...d, day: new Date(d.day).toLocaleDateString("en-BH",{day:"numeric",month:"short"}) }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="day" tick={{ fontSize:11 }} />
                      <YAxis tick={{ fontSize:11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="orders" name="Orders" stroke="#8b5cf6" strokeWidth={2} dot={{ r:3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Top Items */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Top 10 Items by Revenue</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {topItems.length === 0 && <p className="text-center text-gray-400 py-4">No data</p>}
                {topItems.map((item: any, i: number) => (
                  <div key={item.name} className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-400 w-5">{i+1}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-sm mb-0.5">
                        <span className="text-gray-700 truncate">{item.name}</span>
                        <span className="text-gray-500 ml-2 whitespace-nowrap">BD {Number(item.revenue).toFixed(2)}</span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded-full">
                        <div className="h-1.5 bg-blue-400 rounded-full" style={{ width:`${Math.min(100,(item.revenue/(topItems[0]?.revenue||1))*100)}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* By Branch */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Revenue by Branch</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {byBranch.length === 0 && <p className="text-center text-gray-400 py-4">No data</p>}
                {byBranch.map((b: any) => (
                  <div key={b.location}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-gray-700 font-medium">{b.location || "Unknown"}</span>
                      <span className="text-gray-500">BD {Number(b.revenue).toFixed(2)} · {b.orders} orders</span>
                    </div>
                    <div className="h-2 bg-gray-100 rounded-full">
                      <div className="h-2 bg-green-400 rounded-full" style={{ width:`${Math.min(100,(b.revenue/(byBranch[0]?.revenue||1))*100)}%` }} />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* By Status */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Order Status Breakdown</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {byStatus.length === 0 && <p className="text-center text-gray-400 py-4">No data</p>}
                {byStatus.map((s: any) => (
                  <div key={s.status} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_COLOR[s.status] ?? "bg-gray-100 text-gray-600"}`}>{s.status}</span>
                    <div className="text-right">
                      <p className="font-semibold text-gray-800 text-sm">{s.count} orders</p>
                      <p className="text-xs text-gray-400">BD {Number(s.total).toFixed(2)}</p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Daily Table */}
          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2"><CardTitle className="text-base">Daily Breakdown</CardTitle></CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-gray-400 border-b bg-gray-50">
                  <th className="text-left px-4 py-2 font-medium">Date</th>
                  <th className="text-right px-4 py-2 font-medium">Orders</th>
                  <th className="text-right px-4 py-2 font-medium">Completed</th>
                  <th className="text-right px-4 py-2 font-medium">Revenue</th>
                  <th className="text-right px-4 py-2 font-medium">Avg Value</th>
                </tr></thead>
                <tbody>
                  {daily.map((d: any) => (
                    <tr key={d.day} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-4 py-2 font-medium text-gray-700">{new Date(d.day).toLocaleDateString("en-BH",{weekday:"short",day:"numeric",month:"short",year:"numeric"})}</td>
                      <td className="px-4 py-2 text-right text-gray-600">{d.orders}</td>
                      <td className="px-4 py-2 text-right text-green-600">{d.completed}</td>
                      <td className="px-4 py-2 text-right font-semibold text-gray-800">BD {Number(d.revenue).toFixed(2)}</td>
                      <td className="px-4 py-2 text-right text-gray-500">BD {Number(d.avgValue).toFixed(2)}</td>
                    </tr>
                  ))}
                  {daily.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No data for selected range</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
