import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { TrendingUp, TrendingDown, DollarSign, FileText, Receipt, CreditCard } from "lucide-react";
import { bahrainToday } from "@/lib/dashboard-date-ranges";
import { LOCATION_NAMES, useLocationContext, type LocationName } from "@/context/location-context";
import { useStaffAuth } from "@/context/auth-context";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetch$ = async (from: string, to: string, location: string) => {
  const params = new URLSearchParams({ from, to, location });
  const response = await fetch(`${BASE}/api/reports/financial?${params.toString()}`, { cache: "no-store" });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? "The financial report could not be loaded.");
  }
  return response.json();
};

export default function FinancialReports() {
  const [from, setFrom] = useState(() => {
    const today = bahrainToday();
    return `${today.slice(0, 7)}-01`;
  });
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
  const reportLocation = selectedLocation === "all"
    || availableLocations.includes(selectedLocation as LocationName)
    ? selectedLocation
    : "all";

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["report-financial", from, to, reportLocation],
    queryFn: () => fetch$(from, to, reportLocation),
  });

  const pnl            = data?.pnl        ?? {};
  const journalSummary = data?.journals   ?? {};
  const recentJournals = data?.recentJournals ?? [];
  const inv            = data?.invoices   ?? {};
  const purchases      = data?.purchases  ?? {};
  const cash           = data?.cash       ?? {};

  const pnlChart = [
    { name:"Revenue",      value: Number(pnl.revenue   ?? 0), fill:"#22c55e" },
    { name:"Total Spend",  value: Number(pnl.totalSpend ?? 0), fill:"#ef4444" },
    { name:"Gross Profit", value: Number(pnl.grossProfit ?? 0), fill:"#3b82f6" },
  ];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Financial Reports</h1>
          <p className="text-sm text-gray-500">P&L, journal entries, VAT and cash summary</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="financial-report-location" className="text-gray-500">Location</label>
          <select
            id="financial-report-location"
            aria-label="Filter financial report by location"
            value={reportLocation}
            onChange={e => setSelectedLocation(e.target.value as typeof selectedLocation)}
            className="h-9 rounded-md border border-input bg-white px-3 text-sm"
          >
            <option value="all">{canSeeAllLocations ? "All Locations" : "All Assigned Locations"}</option>
            {availableLocations.map(location => (
              <option key={location} value={location}>{location}</option>
            ))}
          </select>
          <span className="text-gray-500">From</span>
          <Input aria-label="Financial report from date" type="date" value={from} onChange={e => setFrom(e.target.value)} className="w-36 bg-white" />
          <span className="text-gray-500">to</span>
          <Input aria-label="Financial report to date" type="date" value={to} onChange={e => setTo(e.target.value)} className="w-36 bg-white" />
        </div>
      </div>
      <p className="text-xs text-gray-500">
        P&amp;L totals use posted journal entries. Invoice, supplier bill, and cash-closing summaries use their respective source records.
      </p>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : isError ? (
        <Card role="alert" className="border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          Financial report could not be loaded: {error instanceof Error ? error.message : "Please check the date range and location, then try again."}
        </Card>
      ) : (
        <>
          {/* P&L KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label:"Total Revenue",   value:`BD ${Number(pnl.revenue ?? 0).toFixed(2)}`,      icon:TrendingUp,   color:"text-green-600",  bg:"bg-green-50"  },
              { label:"Total Spend",     value:`BD ${Number(pnl.totalSpend ?? 0).toFixed(2)}`,   icon:TrendingDown, color:"text-red-500",    bg:"bg-red-50"    },
              { label:"Gross Profit",    value:`BD ${Number(pnl.grossProfit ?? 0).toFixed(2)}`,  icon:DollarSign,   color:"text-blue-600",   bg:"bg-blue-50"   },
              { label:"Gross Margin",    value:`${pnl.grossMargin ?? 0}%`,                        icon:TrendingUp,   color:"text-purple-600", bg:"bg-purple-50" },
            ].map(k => (
              <Card key={k.label} className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${k.bg}`}><k.icon className={`h-5 w-5 ${k.color}`} /></div>
                  <div><p className="text-xs text-gray-500">{k.label}</p><p className="text-xl font-bold text-gray-900">{k.value}</p></div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* P&L Chart */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">P&L Overview</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={pnlChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                    <XAxis dataKey="name" tick={{ fontSize:12 }} />
                    <YAxis tick={{ fontSize:11 }} tickFormatter={v => `BD ${Number(v).toFixed(0)}`} />
                    <Tooltip formatter={(v: any) => [`BD ${Number(v).toFixed(3)}`,""]} />
                    <Bar dataKey="value" radius={[4,4,0,0]} fill="#3b82f6" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            {/* Summary cards column */}
            <div className="space-y-4">
              {/* Journal Summary */}
              <Card className="border-0 shadow-sm">
                <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><FileText className="h-4 w-4 text-gray-400" />Journal Entries</CardTitle></CardHeader>
                <CardContent className="grid grid-cols-2 gap-3 text-sm">
                  {[
                    { label:"Total Entries", value: journalSummary.totalEntries ?? 0 },
                    { label:"Posted",        value: journalSummary.posted ?? 0 },
                    { label:"Approved",      value: journalSummary.approved ?? 0 },
                    { label:"Draft",         value: journalSummary.draft ?? 0 },
                  ].map(r => (
                    <div key={r.label} className="bg-gray-50 rounded-lg p-2.5">
                      <p className="text-xs text-gray-400">{r.label}</p>
                      <p className="font-semibold text-gray-800">{r.value}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              {/* Invoices + Purchases row */}
              <div className="grid grid-cols-2 gap-4">
                <Card className="border-0 shadow-sm">
                  <CardHeader className="pb-1"><CardTitle className="text-sm flex items-center gap-1.5"><Receipt className="h-4 w-4 text-gray-400" />Invoices</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-gray-500">Total</span><span className="font-semibold text-gray-800">{inv.total ?? 0}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">VAT Collected</span><span className="font-semibold text-green-600">BD {Number(inv.vatCollected ?? 0).toFixed(3)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">Unpaid</span><span className="font-semibold text-yellow-600">BD {Number(inv.unpaidTotal ?? 0).toFixed(3)}</span></div>
                  </CardContent>
                </Card>
                <Card className="border-0 shadow-sm">
                  <CardHeader className="pb-1"><CardTitle className="text-sm flex items-center gap-1.5"><CreditCard className="h-4 w-4 text-gray-400" />Purchases</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-gray-500">Supplier Bills</span><span className="font-semibold text-red-500">BD {Number(purchases.totalSpend ?? 0).toFixed(3)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">VAT Paid</span><span className="font-semibold text-gray-700">BD {Number(purchases.vatPaid ?? 0).toFixed(3)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">Paid Bills</span><span className="font-semibold text-green-600">{purchases.paidPos ?? 0} / {purchases.totalPos ?? 0}</span></div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>

          {/* Cash Summary */}
          {(cash.closingCount ?? 0) > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label:"Total POS Sales",  value:`BD ${Number(cash.totalSales ?? 0).toFixed(3)}`,  color:"text-green-600"  },
                { label:"Cash Collected",   value:`BD ${Number(cash.cashSales  ?? 0).toFixed(3)}`,  color:"text-blue-600"   },
                { label:"Card Collected",   value:`BD ${Number(cash.cardSales  ?? 0).toFixed(3)}`,  color:"text-purple-600" },
                { label:"Cash Closings",    value: cash.closingCount ?? 0,                           color:"text-gray-700"   },
              ].map(k => (
                <Card key={k.label} className="border-0 shadow-sm">
                  <CardContent className="p-4">
                    <p className="text-xs text-gray-500 mb-1">{k.label}</p>
                    <p className={`text-xl font-bold ${k.color}`}>{k.value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {/* Recent Journal Entries */}
          <Card className="border-0 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Recent Journal Entries</CardTitle>
              <span className="text-xs text-gray-400">{recentJournals.length} entries shown</span>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-gray-400 border-b bg-gray-50">
                  <th className="text-left px-4 py-2 font-medium">Entry #</th>
                  <th className="text-left px-4 py-2 font-medium">Description</th>
                  <th className="text-left px-4 py-2 font-medium">Branch</th>
                  <th className="text-left px-4 py-2 font-medium">Account(s)</th>
                  <th className="text-right px-4 py-2 font-medium">Debit</th>
                  <th className="text-right px-4 py-2 font-medium">Credit</th>
                  <th className="text-left px-4 py-2 font-medium">Type</th>
                  <th className="text-left px-4 py-2 font-medium">Date</th>
                </tr></thead>
                <tbody>
                  {recentJournals.map((j: any) => (
                    <tr key={j.id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-4 py-2 font-mono text-blue-600 font-medium">{j.no}</td>
                      <td className="px-4 py-2 text-gray-700 truncate max-w-[200px]">{j.description}</td>
                      <td className="px-4 py-2 text-gray-500">{j.branch}</td>
                      <td className="px-4 py-2 text-gray-500 max-w-[240px] truncate" title={j.accountSummary}>{j.accountSummary}</td>
                      <td className="px-4 py-2 text-right font-semibold text-blue-700">BD {Number(j.debit ?? 0).toFixed(3)}</td>
                      <td className="px-4 py-2 text-right font-semibold text-emerald-700">BD {Number(j.credit ?? 0).toFixed(3)}</td>
                      <td className="px-4 py-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${j.status === "Posted" ? "bg-green-100 text-green-700" : j.status === "Approved" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-500"}`}>{j.status}</span>
                      </td>
                      <td className="px-4 py-2 text-gray-400 text-xs">{j.date}</td>
                    </tr>
                  ))}
                  {recentJournals.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">No journal entries in this date and location range</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
