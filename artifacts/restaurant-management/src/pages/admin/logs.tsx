import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Activity, CheckCircle2, XCircle, Clock } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

const fetchLogs = (params: Record<string, string>) => {
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([,v]) => v && v !== "all"))).toString();
  return fetch(`${BASE}/api/admin/logs?${qs}`).then(r => r.json());
};

const ACTION_COLOR: Record<string, string> = {
  Login:    "bg-blue-100 text-blue-700",
  Logout:   "bg-gray-100 text-gray-600",
  Create:   "bg-green-100 text-green-700",
  Update:   "bg-yellow-100 text-yellow-700",
  Delete:   "bg-red-100 text-red-700",
  Approve:  "bg-teal-100 text-teal-700",
  Reject:   "bg-orange-100 text-orange-700",
  Export:   "bg-purple-100 text-purple-700",
  Refund:   "bg-pink-100 text-pink-700",
};
const MODULE_COLOR: Record<string, string> = {
  Auth: "text-blue-600", POS: "text-green-600", Finance: "text-yellow-600",
  HR: "text-pink-600", Admin: "text-purple-600", Settings: "text-gray-600",
  Analytics: "text-indigo-600", Inventory: "text-orange-600",
  Procurement: "text-teal-600", Menu: "text-cyan-600", Approvals: "text-emerald-600",
};

const MODULES = ["Auth","POS","Finance","HR","Admin","Settings","Analytics","Inventory","Procurement","Menu","Approvals","CRM","Delivery"];
const ACTIONS = ["Login","Logout","Create","Update","Delete","Approve","Reject","Export","Refund"];

export default function ActivityLogs() {
  const [filters, setFilters] = useState({ module:"all", action:"all", status:"all", user:"" });
  const setF = (k: string, v: string) => setFilters(p => ({ ...p, [k]: v }));

  const { data, isLoading } = useQuery({
    queryKey: ["admin-logs", filters],
    queryFn: () => fetchLogs({ ...filters }),
  });

  const logs: any[] = data?.logs ?? [];
  const stats = data?.stats;

  const logColumns = useMemo<DataTableColumn<any>[]>(() => [
    {
      field: "createdAt",
      headerName: "Timestamp",
      dataType: "date",
      filterable: true,
      minWidth: 155,
      cellRenderer: ({ data: log }: { data?: any }) =>
        log ? (
          <div className="flex items-center gap-1.5 text-xs text-gray-500">
            <Clock className="h-3 w-3 shrink-0" />
            {new Date(log.createdAt).toLocaleString("en-BH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </div>
        ) : null,
    },
    {
      field: "userName",
      headerName: "User",
      filterable: true,
      minWidth: 150,
      cellRenderer: ({ data: log }: { data?: any }) =>
        log ? (
          <div className="leading-tight py-0.5">
            <span className="font-medium text-gray-800">{log.userName}</span>
            {log.userRole && <span className="ml-1.5 text-[11px] text-gray-400">{log.userRole}</span>}
          </div>
        ) : null,
    },
    {
      field: "action",
      headerName: "Action",
      filterable: true,
      minWidth: 100,
      cellRenderer: ({ value }: { value?: string }) => (
        <span className={`px-2 py-0.5 rounded text-xs font-medium ${ACTION_COLOR[value ?? ""] ?? "bg-gray-100 text-gray-600"}`}>{value}</span>
      ),
    },
    {
      field: "module",
      headerName: "Module",
      filterable: true,
      minWidth: 110,
      cellRenderer: ({ value }: { value?: string }) => (
        <span className={`text-xs font-semibold ${MODULE_COLOR[value ?? ""] ?? "text-gray-500"}`}>{value}</span>
      ),
    },
    { field: "description", headerName: "Description", minWidth: 220, flex: 2, cellClass: "text-gray-600" },
    { field: "ipAddress", headerName: "IP Address", minWidth: 120, cellClass: "font-mono text-xs text-gray-400" },
    {
      field: "status",
      headerName: "Status",
      filterable: true,
      minWidth: 100,
      cellRenderer: ({ value }: { value?: string }) => (
        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${value === "Success" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}>{value}</span>
      ),
    },
  ], []);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Activity Logs</h1>
        <p className="text-sm text-gray-500">Complete audit trail of all user actions in the system</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label:"Total Events", value:Number(stats?.total ?? 0), icon:Activity, color:"text-blue-600", bg:"bg-blue-50" },
          { label:"Successful", value:Number(stats?.success ?? 0), icon:CheckCircle2, color:"text-green-600", bg:"bg-green-50" },
          { label:"Failed", value:Number(stats?.failed ?? 0), icon:XCircle, color:"text-red-500", bg:"bg-red-50" },
        ].map(kpi => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon className={`h-5 w-5 ${kpi.color}`} /></div>
              <div><p className="text-xs text-gray-500">{kpi.label}</p><p className="text-2xl font-bold text-gray-900">{kpi.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <Input placeholder="Search user..." value={filters.user} onChange={e => setF("user", e.target.value)} className="w-48 bg-white" />
        <Select value={filters.module} onValueChange={v => setF("module", v)}>
          <SelectTrigger className="w-36 bg-white"><SelectValue placeholder="Module" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Modules</SelectItem>{MODULES.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={filters.action} onValueChange={v => setF("action", v)}>
          <SelectTrigger className="w-36 bg-white"><SelectValue placeholder="Action" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Actions</SelectItem>{ACTIONS.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={filters.status} onValueChange={v => setF("status", v)}>
          <SelectTrigger className="w-32 bg-white"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All</SelectItem><SelectItem value="Success">Success</SelectItem><SelectItem value="Failed">Failed</SelectItem></SelectContent>
        </Select>
      </div>

      {/* Log Table */}
      <Card className="border-0 shadow-sm">
        <CardContent className="p-4">
          <DataTable
            data={logs}
            columns={logColumns}
            loading={isLoading}
            exportFilename="activity_logs"
            emptyMessage="No logs found for the selected filters."
            ariaLabel="Activity logs"
            getRowId={(row) => String(row.id)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
