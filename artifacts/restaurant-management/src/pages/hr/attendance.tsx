import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserCheck, UserX, Clock, CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/api";

const STATUS_STYLE: Record<string, string> = {
  Present: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  Late:    "bg-amber-50 text-amber-700 border border-amber-200",
  Absent:  "bg-red-50 text-red-700 border border-red-200",
  Holiday: "bg-blue-50 text-blue-700 border border-blue-200",
};

function localIsoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function AttendanceManagement() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const datesInRange = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - 13 + i);
    return localIsoDate(date);
  }), []);
  const [selectedDate, setSelectedDate] = useState(() => localIsoDate(new Date()));
  const [activeTab, setActiveTab] = useState<"daily" | "summary">("daily");
  const [showMark, setShowMark] = useState(false);
  const [form, setForm] = useState({ employeeId: "", checkIn: "08:00", checkOut: "17:00", status: "Present", notes: "" });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const response = await fetch("/api/employees");
      if (!response.ok) throw new Error("Unable to load employees.");
      return response.json();
    },
  });

  const { data: summary, isLoading: sumLoading } = useQuery({
    queryKey: ["hr-attendance-summary"],
    queryFn: async () => {
      const response = await fetch("/api/hr/attendance/summary");
      if (!response.ok) throw new Error("Unable to load attendance summary.");
      return response.json();
    },
  });

  const { data: daily = [], isLoading: dailyLoading } = useQuery({
    queryKey: ["hr-attendance", selectedDate],
    queryFn: async () => {
      const response = await fetch(`/api/hr/attendance?date=${selectedDate}`);
      if (!response.ok) throw new Error("Unable to load attendance.");
      return response.json();
    },
  });

  const approvedLeavesQuery = useQuery({
    queryKey: ["hr-leaves", "Approved"],
    queryFn: () => api.hrLeaves.list("Approved"),
  });
  const approvedLeavesForDate = (approvedLeavesQuery.data ?? []).filter((leave: any) =>
    leave.status === "Approved" && leave.startDate <= selectedDate && selectedDate <= leave.endDate,
  );

  const { data: byEmployee = [], isLoading: empLoading } = useQuery({
    queryKey: ["hr-attendance-by-employee"],
    queryFn: async () => {
      const response = await fetch("/api/hr/attendance/by-employee");
      if (!response.ok) throw new Error("Unable to load employee attendance summary.");
      return response.json();
    },
  });

  const markMut = useMutation({
    mutationFn: async (body: any) => {
      const response = await fetch("/api/hr/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to mark attendance.");
      return result;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-attendance"] });
      qc.invalidateQueries({ queryKey: ["hr-attendance-summary"] });
      setShowMark(false);
       setForm({ employeeId: "", checkIn: "08:00", checkOut: "17:00", status: "Present", notes: "" });
      toast({ title: "Attendance marked" });
    },
    onError: (error: Error) => toast({ title: "Attendance not saved", description: error.message, variant: "destructive" }),
  });

  const totalEmployees = byEmployee.length;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Attendance Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Daily attendance tracking across all branches</p>
        </div>
        <Button onClick={() => setShowMark(true)} className="gap-2 text-sm">
          <Plus className="w-4 h-4"/> Mark Attendance
        </Button>
      </div>

      {/* KPI Cards */}
      {sumLoading ? (
        <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Total Records",    value: summary?.total ?? 0,            icon: <CalendarDays className="w-4 h-4 text-indigo-500"/>,  bg: "bg-indigo-50",  text: "text-indigo-700" },
            { label: "Present",          value: summary?.present ?? 0,          icon: <UserCheck className="w-4 h-4 text-emerald-500"/>,     bg: "bg-emerald-50", text: "text-emerald-700" },
            { label: "Late",             value: summary?.late ?? 0,             icon: <Clock className="w-4 h-4 text-amber-500"/>,           bg: "bg-amber-50",   text: "text-amber-700" },
            { label: "Absent",           value: summary?.absent ?? 0,           icon: <UserX className="w-4 h-4 text-red-500"/>,             bg: "bg-red-50",     text: "text-red-700" },
            { label: "Attendance Rate",  value: `${summary?.attendanceRate ?? 0}%`, icon: <UserCheck className="w-4 h-4 text-blue-500"/>,   bg: "bg-blue-50",    text: "text-blue-700" },
          ].map(k => (
            <Card key={k.label} className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${k.bg}`}>{k.icon}</div>
              <div>
                <p className="text-xs text-muted-foreground">{k.label}</p>
                <p className={`font-bold text-xl ${k.text}`}>{k.value}</p>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-border/50 gap-0">
        {(["daily", "summary"] as const).map(t => (
          <button key={t} onClick={() => setActiveTab(t)}
            className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors capitalize
              ${activeTab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t === "daily" ? "Daily View" : "Employee Summary"}
          </button>
        ))}
      </div>

      {activeTab === "daily" && (
        <>
          {/* Date selector */}
          <div className="flex items-center gap-2 flex-wrap">
            {datesInRange.map(d => {
              const dow = new Date(d).toLocaleDateString("en-US", { weekday: "short" });
              const dom = new Date(d).getDate();
              const isFri = new Date(d).getDay() === 5;
              return (
                <button key={d} onClick={() => setSelectedDate(d)}
                  className={`flex flex-col items-center px-3 py-1.5 rounded-lg border text-xs font-medium transition-all
                    ${selectedDate === d ? "bg-primary text-primary-foreground border-primary" :
                      isFri ? "bg-blue-50 text-blue-600 border-blue-200" : "border-border hover:bg-muted"}`}>
                  <span className="text-[10px] uppercase">{dow}</span>
                  <span className="text-base font-bold">{dom}</span>
                </button>
              );
            })}
          </div>

          {approvedLeavesQuery.isError ? (
            <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Approved leave could not be loaded. Check the Leave Management module before finalizing attendance for this date.
            </div>
          ) : approvedLeavesForDate.length > 0 && (
            <Card className="border-indigo-200 bg-indigo-50/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-indigo-950">Approved leave · {approvedLeavesForDate.length} employee(s)</p>
                  <p className="mt-1 text-xs text-indigo-800">Shown separately; approval does not create an attendance record.</p>
                </div>
                <Badge variant="outline" className="border-indigo-300 bg-white text-indigo-800">{selectedDate}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {approvedLeavesForDate.map((leave: any) => (
                  <span key={leave.id} className="rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs text-indigo-900">
                    {leave.employee} · {leave.leaveType} · {leave.branch}
                  </span>
                ))}
              </div>
            </Card>
          )}

          {dailyLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/30">
                    <tr>
                      {["Employee","Department","Branch","Check In","Check Out","Hours","Status"].map(h => (
                        <th key={h} className="text-left text-[10px] font-bold uppercase tracking-widest text-muted-foreground px-4 py-3">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {daily.length === 0 ? (
                      <tr><td colSpan={7} className="text-center py-10 text-muted-foreground text-sm">No records for this date</td></tr>
                    ) : daily.map((r: any) => (
                      <tr key={r.id} className="border-t border-border/30 hover:bg-muted/20">
                        <td className="px-4 py-3 font-medium">{r.employee}</td>
                        <td className="px-4 py-3 text-muted-foreground">{r.department}</td>
                        <td className="px-4 py-3 text-muted-foreground text-xs">{r.branch}</td>
                        <td className="px-4 py-3 font-mono text-sm">{r.checkIn ?? "—"}</td>
                        <td className="px-4 py-3 font-mono text-sm">{r.checkOut ?? "—"}</td>
                        <td className="px-4 py-3">{r.totalHours > 0 ? `${r.totalHours}h` : "—"}</td>
                        <td className="px-4 py-3">
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {activeTab === "summary" && (
        <>
          {empLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/30">
                    <tr>
                      {["Employee","Department","Branch","Present","Late","Absent","Avg Hours","Rate"].map(h => (
                        <th key={h} className="text-left text-[10px] font-bold uppercase tracking-widest text-muted-foreground px-4 py-3">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {byEmployee.map((r: any) => {
                      const rate = r.total_days > 0 ? Math.round((r.present + r.late) / r.total_days * 100) : 0;
                      const rateColor = rate >= 90 ? "text-emerald-600" : rate >= 75 ? "text-amber-600" : "text-red-600";
                      return (
                    <tr key={`${r.employee}-${r.branch}`} className="border-t border-border/30 hover:bg-muted/20">
                          <td className="px-4 py-3 font-medium">{r.employee}</td>
                          <td className="px-4 py-3 text-muted-foreground">{r.department}</td>
                          <td className="px-4 py-3 text-muted-foreground text-xs">{r.branch}</td>
                          <td className="px-4 py-3"><span className="text-emerald-600 font-semibold">{r.present}</span></td>
                          <td className="px-4 py-3"><span className="text-amber-600 font-semibold">{r.late}</span></td>
                          <td className="px-4 py-3"><span className="text-red-600 font-semibold">{r.absent}</span></td>
                          <td className="px-4 py-3 text-muted-foreground">{r.avg_hours ? `${r.avg_hours}h` : "—"}</td>
                          <td className="px-4 py-3 font-bold">
                            <span className={rateColor}>{rate}%</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {/* Mark Attendance Modal */}
      {showMark && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowMark(false)}>
          <div className="bg-background rounded-2xl shadow-xl p-6 w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold mb-4">Mark Attendance</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Employee</label>
                <SearchableSelect
                  value={form.employeeId}
                  onValueChange={value => setForm(p => ({ ...p, employeeId: value }))}
                  options={[
                    { value: "", label: "Select an active employee" },
                    ...employees.filter((employee: any) => employee.status === "Active").map((employee: any) => ({
                      value: String(employee.empId || employee.id),
                      label: `${employee.fullName} · ${employee.branch ?? ""}`,
                      searchText: `${employee.fullName ?? ""} ${employee.branch ?? ""} ${employee.empId ?? ""}`,
                    })),
                  ]}
                  placeholder="Select an active employee"
                  searchPlaceholder="Search employee name, ID, or branch…"
                  className="mt-1 h-10 rounded-lg text-left"
                  aria-label="Employee"
                />
              </div>
              {[
                { label: "Check In", key: "checkIn", type: "time" },
                { label: "Check Out", key: "checkOut", type: "time" },
              ].map(f => (
                <div key={f.key}>
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{f.label}</label>
                  <input type={f.type} value={(form as any)[f.key]}
                    onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))}
                    className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary"/>
                </div>
              ))}
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Status</label>
                <select value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value }))}
                  className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary">
                  {["Present","Late","Absent","Holiday"].map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <Button variant="outline" className="flex-1" onClick={() => setShowMark(false)}>Cancel</Button>
              <Button className="flex-1" disabled={!form.employeeId || markMut.isPending}
                onClick={() => markMut.mutate({ ...form, date: selectedDate })}>
                {markMut.isPending ? <Loader2 className="w-4 h-4 animate-spin"/> : "Save"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
