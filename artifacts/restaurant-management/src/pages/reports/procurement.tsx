import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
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

  const vendorColumns = useMemo<DataTableColumn<any>[]>(() => [
    { field: "vendor", headerName: "Vendor", filterable: true, minWidth: 140, flex: 1.5, cellClass: "font-medium text-gray-800" },
    { field: "poCount", headerName: "POs", dataType: "number", filterable: true, minWidth: 75 },
    { field: "totalSpend", headerName: "Spend", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
    {
      field: "pending",
      headerName: "Pending",
      dataType: "number",
      minWidth: 85,
      cellRenderer: ({ value }: { value?: number }) =>
        Number(value ?? 0) > 0 ? <span className="px-1.5 py-0.5 rounded text-xs bg-yellow-100 text-yellow-700">{value}</span> : <span className="text-gray-300">—</span>,
    },
  ], []);

  const entryColumns = useMemo<DataTableColumn<any>[]>(() => [
    { field: "poNumber", headerName: "PO Number", filterable: true, minWidth: 120, cellClass: "font-mono text-blue-600 font-medium" },
    { field: "vendor", headerName: "Vendor", filterable: true, minWidth: 150, flex: 1.4, cellClass: "text-gray-700" },
    { field: "category", headerName: "Category", filterable: true, minWidth: 120, cellClass: "text-gray-500" },
    { field: "amount", headerName: "Amount", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
    { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 115 },
    {
      field: "status",
      headerName: "Status",
      filterable: true,
      minWidth: 105,
      cellRenderer: ({ value }: { value?: string }) => (
        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[value ?? ""] ?? "bg-gray-100 text-gray-600"}`}>{value}</span>
      ),
    },
  ], []);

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
              <CardContent className="p-4 pt-2">
                <DataTable
                  data={byVendor}
                  columns={vendorColumns}
                  exportFilename="procurement_vendor_summary"
                  emptyMessage="No data"
                  ariaLabel="Vendor summary"
                  getRowId={(row) => String(row.vendor)}
                />
              </CardContent>
            </Card>
          </div>

          {/* Recent POs */}
          <Card className="border-0 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Purchase Orders</CardTitle>
              <span className="text-xs text-gray-400">{entries.length} records</span>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              <DataTable
                data={entries}
                columns={entryColumns}
                exportFilename="procurement_purchase_orders"
                emptyMessage="No purchase orders in selected range"
                ariaLabel="Purchase orders"
                getRowId={(row) => String(row.id)}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
