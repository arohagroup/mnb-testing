import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { Users, Clock, Star, DollarSign, CheckCircle2, AlertTriangle } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetch$ = (month: string) => fetch(`${BASE}/api/reports/hr?month=${month}`).then(r => r.json());

const DEPT_COLORS = ["#3b82f6","#22c55e","#f59e0b","#ef4444","#8b5cf6","#06b6d4","#f97316","#ec4899"];
const ATT_COLORS = { Present:"#22c55e", Late:"#f59e0b", Absent:"#ef4444", Holiday:"#3b82f6" };

const MONTHS = [
  ["2026-08","August 2026"],["2026-07","July 2026"],["2026-06","June 2026"],
  ["2026-05","May 2026"],["2026-04","April 2026"],["2026-03","March 2026"],
  ["2026-02","February 2026"],["2026-01","January 2026"],
];

export default function HRReports() {
  const [month, setMonth] = useState("2026-08");

  const { data, isLoading } = useQuery({
    queryKey: ["report-hr", month],
    queryFn: () => fetch$(month),
  });

  const employees   = data?.employees   ?? {};
  const byDept      = data?.byDepartment ?? [];
  const attendance  = data?.attendance  ?? {};
  const leaves      = data?.leaves      ?? {};
  const performance = data?.performance ?? {};
  const payroll     = data?.payroll     ?? {};

  const attPieData = [
    { name:"Present", value: attendance.present ?? 0 },
    { name:"Late",    value: attendance.late    ?? 0 },
    { name:"Absent",  value: attendance.absent  ?? 0 },
    { name:"Holiday", value: attendance.holiday ?? 0 },
  ].filter(d => d.value > 0);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">HR Reports</h1>
          <p className="text-sm text-gray-500">Attendance, leaves, performance and payroll summary</p>
        </div>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-44 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>{MONTHS.map(([v,l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : (
        <>
          {/* Headcount KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label:"Total Employees",  value: employees.total       ?? 0, icon:Users,       color:"text-blue-600",   bg:"bg-blue-50"   },
              { label:"Active",           value: employees.active      ?? 0, icon:CheckCircle2,color:"text-green-600",  bg:"bg-green-50"  },
              { label:"Attendance Rate",  value:`${attendance.attendanceRate ?? 0}%`, icon:Clock, color:"text-yellow-600",bg:"bg-yellow-50" },
              { label:"Avg Performance",  value:`${performance.avgRating ?? "—"} ★`, icon:Star,  color:"text-purple-600",bg:"bg-purple-50" },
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
            {/* Dept breakdown */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Headcount by Department</CardTitle></CardHeader>
              <CardContent>
                {byDept.length === 0 ? <p className="text-center text-gray-400 py-8">No data</p> : (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={byDept}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="dept" tick={{ fontSize:10 }} />
                      <YAxis tick={{ fontSize:11 }} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="active" name="Active" stackId="a" fill="#22c55e" radius={[0,0,0,0]} />
                      <Bar dataKey="count"  name="Total"  stackId="b" fill="#e5e7eb" radius={[3,3,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Attendance Pie */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Attendance Distribution — {MONTHS.find(m => m[0] === month)?.[1]}</CardTitle></CardHeader>
              <CardContent className="flex items-center gap-4">
                {attPieData.length === 0 ? <p className="text-center text-gray-400 py-8 flex-1">No data</p> : (
                  <>
                    <ResponsiveContainer width="60%" height={180}>
                      <PieChart>
                        <Pie data={attPieData} dataKey="value" cx="50%" cy="50%" outerRadius={70} innerRadius={40}>
                          {attPieData.map(entry => <Cell key={entry.name} fill={(ATT_COLORS as any)[entry.name] ?? "#9ca3af"} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="space-y-2 flex-1">
                      {attPieData.map(d => (
                        <div key={d.name} className="flex items-center gap-2 text-sm">
                          <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: (ATT_COLORS as any)[d.name] }} />
                          <span className="text-gray-600 flex-1">{d.name}</span>
                          <span className="font-semibold text-gray-800">{d.value}</span>
                        </div>
                      ))}
                      <div className="pt-1 border-t border-gray-100 text-xs text-gray-400">
                        Rate: <span className="font-semibold text-gray-600">{attendance.attendanceRate}%</span>
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Leaves / Performance / Payroll */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Leave Summary</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {[
                  { label:"Total Requests", value: leaves.total     ?? 0, color:"text-gray-800" },
                  { label:"Approved",       value: leaves.approved  ?? 0, color:"text-green-600" },
                  { label:"Pending",        value: leaves.pending   ?? 0, color:"text-yellow-600" },
                  { label:"Rejected",       value: leaves.rejected  ?? 0, color:"text-red-500" },
                  { label:"Total Days Off",  value: `${leaves.totalDays ?? 0} days`, color:"text-blue-600" },
                ].map(row => (
                  <div key={row.label} className="flex justify-between border-b border-gray-50 pb-2 last:border-0">
                    <span className="text-gray-500">{row.label}</span>
                    <span className={`font-semibold ${row.color}`}>{row.value}</span>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base">Performance Overview</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {[
                  { label:"Reviews Conducted", value: performance.totalReviews    ?? 0,    color:"text-gray-800" },
                  { label:"Avg Rating",         value:`${performance.avgRating ?? "—"} / 5`, color:"text-yellow-600" },
                  { label:"Avg KPI Score",      value:`${performance.avgKpi ?? "—"}%`,        color:"text-blue-600" },
                  { label:"High Performers",    value: performance.highPerformers ?? 0,    color:"text-green-600" },
                  { label:"Need Improvement",   value: performance.lowPerformers  ?? 0,    color:"text-red-500" },
                ].map(row => (
                  <div key={row.label} className="flex justify-between border-b border-gray-50 pb-2 last:border-0">
                    <span className="text-gray-500">{row.label}</span>
                    <span className={`font-semibold ${row.color}`}>{row.value}</span>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><DollarSign className="h-4 w-4 text-gray-400" />Payroll Summary</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {payroll.totalEmployees > 0 ? (
                  <>
                    {[
                      { label:"Employees on Payroll", value: payroll.totalEmployees,                                         color:"text-gray-800" },
                      { label:"Total Basic",           value:`BD ${Number(payroll.totalBasic ?? 0).toFixed(2)}`,              color:"text-gray-700" },
                      { label:"Total Gross Pay",       value:`BD ${Number(payroll.totalGross ?? 0).toFixed(2)}`,              color:"text-blue-600" },
                      { label:"Total Deductions",      value:`BD ${Number(payroll.totalDeductions ?? 0).toFixed(2)}`,         color:"text-red-500"  },
                      { label:"Total Net Pay",         value:`BD ${Number(payroll.totalNet ?? 0).toFixed(2)}`,                color:"text-green-600" },
                    ].map(row => (
                      <div key={row.label} className="flex justify-between border-b border-gray-50 pb-2 last:border-0">
                        <span className="text-gray-500">{row.label}</span>
                        <span className={`font-semibold ${row.color}`}>{row.value}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="text-center py-6 text-gray-400">
                    <AlertTriangle className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">No payroll processed for this month</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
