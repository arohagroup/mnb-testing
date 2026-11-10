import { useState, useEffect, useMemo } from "react";
import { Search, Plus, Clock, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import api from "@/lib/api";

type TimesheetStatus = "Draft" | "Submitted" | "Approved" | "Rejected";

interface Timesheet {
  id: string;
  employeeId?: string;
  employee: string;
  role: string;
  department: string;
  branch?: string;
  date: string;
  project: string;
  description: string;
  startTime: string;
  endTime: string;
  totalHours: number;
  status: TimesheetStatus;
}

const STATUS_COLORS: Record<TimesheetStatus, string> = {
  Approved: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
  Submitted: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400",
  Rejected: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
  Draft: "bg-muted text-muted-foreground border-border",
};

export default function Timesheets() {
  const { toast } = useToast();
  const [entries, setEntries] = useState<Timesheet[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<Timesheet | null>(null);
  const [statusFilter, setStatusFilter] = useState<TimesheetStatus | null>(null);

  const [form, setForm] = useState({
    employeeId: "", date: "", project: "", description: "", startTime: "09:00", endTime: "17:00"
  });

  useEffect(() => {
    Promise.all([api.timesheets.list(), api.employees.list()])
      .then(([data, employeeRows]) => {
        setEntries(data);
        setEmployees(employeeRows.filter((employee: any) => employee.status === "Active"));
      })
      .catch(err => toast({ title: "Error loading timesheets", description: err.message, variant: "destructive" }))
      .finally(() => setLoading(false));
  }, []);

  const filtered = entries.filter(t => {
    const matchSearch =
      t.employee.toLowerCase().includes(search.toLowerCase()) ||
      t.department.toLowerCase().includes(search.toLowerCase()) ||
      t.role.toLowerCase().includes(search.toLowerCase()) ||
      t.project.toLowerCase().includes(search.toLowerCase());
    const matchFilter = !statusFilter || t.status === statusFilter;
    return matchSearch && matchFilter;
  });

  const calcHours = (start: string, end: string) => {
    if (!start || !end) return 0;
    const [h1, m1] = start.split(":").map(Number);
    const [h2, m2] = end.split(":").map(Number);
    let total = (h2 + m2 / 60) - (h1 + m1 / 60);
    if (total < 0) total += 24;
    return Math.round(total * 100) / 100;
  };

  // Compute chart data from actual entries
  const deptChartData = useMemo(() => {
    const deptTotals: Record<string, number> = {};
    entries.forEach(e => {
      deptTotals[e.department] = (deptTotals[e.department] ?? 0) + e.totalHours;
    });
    return Object.entries(deptTotals).map(([name, hours]) => ({ name: name.replace("Front of House", "FOH").replace("Management", "Mgmt"), hours: Math.round(hours) }));
  }, [entries]);

  const weeklyChartData = useMemo(() => {
    const monday = new Date();
    monday.setHours(12, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const totals = Array(7).fill(0);
    entries.forEach(entry => {
      const date = new Date(entry.date);
      if (Number.isNaN(date.getTime())) return;
      const dayIndex = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() -
        new Date(monday.getFullYear(), monday.getMonth(), monday.getDate()).getTime()) / 86400000);
      if (dayIndex >= 0 && dayIndex < 7) totals[dayIndex] += Number(entry.totalHours || 0);
    });
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, index) => ({
      name, hours: Math.round(totals[index] * 100) / 100,
    }));
  }, [entries]);

  const handleCreate = async () => {
    if (!form.employeeId || !form.date || !form.startTime || !form.endTime) return;
    const totalHours = calcHours(form.startTime, form.endTime);
    try {
      const created = await api.timesheets.create({
        ...form, totalHours,
      });
      setEntries(prev => [created, ...prev]);
      setForm({ employeeId: "", date: "", project: "", description: "", startTime: "09:00", endTime: "17:00" });
      setCreateOpen(false);
      toast({ title: "Timesheet Submitted", description: `Entry for ${created.employee} has been saved.` });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleStatusChange = async (entry: Timesheet, status: TimesheetStatus) => {
    try {
      const updated = await api.timesheets.updateStatus(entry.id, status);
      setEntries(prev => prev.map(e => e.id === updated.id ? updated : e));
      if (selected?.id === updated.id) setSelected(updated);
      toast({ title: "Status Updated", description: `Timesheet marked as ${status}.` });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  if (loading) {
    return <div className="p-8 flex items-center justify-center"><div className="text-muted-foreground text-sm">Loading timesheets…</div></div>;
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Timesheets</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Manage employee hours and shifts</p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 bg-primary hover:bg-primary/90 w-full sm:w-auto">
          <Plus className="w-4 h-4" /> Log Hours
        </Button>
      </div>

      <Tabs defaultValue="list" className="space-y-6">
        <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
          <TabsList className="bg-muted/50 rounded-xl p-1">
            <TabsTrigger value="list" className="rounded-lg">All Entries</TabsTrigger>
            <TabsTrigger value="reports" className="rounded-lg">Reports & Summaries</TabsTrigger>
          </TabsList>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search timesheets..." className="pl-9 w-full rounded-xl" />
          </div>
        </div>

        <TabsContent value="list" className="m-0 space-y-6 focus-visible:outline-none">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <Card onClick={() => setStatusFilter(null)} className={`rounded-2xl border p-4 cursor-pointer transition-all select-none bg-muted/30 border-border/60 ${!statusFilter ? "ring-2 ring-primary scale-[1.02]" : "hover:scale-[1.01] hover:shadow-md"}`}>
              <p className="text-xs font-medium text-muted-foreground mb-1">All</p>
              <p className="text-xl font-bold text-foreground">{entries.length}</p>
            </Card>
            {([
              { label: "Submitted" as TimesheetStatus, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-900/20 border-blue-200/60 dark:border-blue-800/40", ring: "ring-2 ring-blue-400" },
              { label: "Approved" as TimesheetStatus, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60 dark:border-emerald-800/40", ring: "ring-2 ring-emerald-400" },
              { label: "Rejected" as TimesheetStatus, color: "text-red-600", bg: "bg-red-50 dark:bg-red-900/20 border-red-200/60 dark:border-red-800/40", ring: "ring-2 ring-red-400" },
              { label: "Draft" as TimesheetStatus, color: "text-slate-600 dark:text-slate-400", bg: "bg-slate-50 dark:bg-slate-800/40 border-slate-200/60 dark:border-slate-700/40", ring: "ring-2 ring-slate-400" },
            ] as const).map(s => (
              <Card key={s.label} onClick={() => setStatusFilter(f => f === s.label ? null : s.label)} className={`rounded-2xl border p-4 cursor-pointer transition-all select-none ${s.bg} ${statusFilter === s.label ? s.ring + " scale-[1.02]" : "hover:scale-[1.01] hover:shadow-md"}`}>
                <p className="text-xs font-medium text-muted-foreground mb-1">{s.label}</p>
                <p className={`text-xl font-bold ${s.color}`}>{entries.filter(e => e.status === s.label).length}</p>
              </Card>
            ))}
          </div>

          <Card className="hidden md:block rounded-2xl border-border/50 shadow-sm overflow-hidden">
            <div className="grid grid-cols-[2fr_1.5fr_1fr_1.5fr_1fr_1fr] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
              <span>Employee / Role</span><span>Department</span><span>Date</span><span>Time</span><span>Status</span><span className="text-right">Total Hrs</span>
            </div>
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
                <Clock className="w-12 h-12 opacity-20" />
                <p className="text-sm">{search ? "No timesheets match your search" : "No timesheets logged"}</p>
              </div>
            ) : (
              <div className="divide-y divide-border/50">
                {filtered.map(entry => (
                  <div key={entry.id} onClick={() => setSelected(entry)} className="grid grid-cols-[2fr_1.5fr_1fr_1.5fr_1fr_1fr] gap-4 px-6 py-4 items-center hover:bg-muted/30 transition-colors cursor-pointer">
                    <div className="flex flex-col min-w-0">
                      <span className="font-semibold text-foreground text-sm">{entry.employee}</span>
                      <span className="text-xs text-muted-foreground truncate">{entry.role}</span>
                    </div>
                    <span className="text-sm font-medium">{entry.department}</span>
                    <span className="text-sm text-muted-foreground">{entry.date}</span>
                    <span className="text-sm font-medium tabular-nums">{entry.startTime} - {entry.endTime}</span>
                    <span><Badge variant="outline" className={`text-xs font-semibold border ${STATUS_COLORS[entry.status]}`}>{entry.status}</Badge></span>
                    <span className="text-sm font-bold text-foreground text-right tabular-nums">{entry.totalHours}h</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="md:hidden space-y-3">
            {filtered.map(entry => (
              <Card key={entry.id} onClick={() => setSelected(entry)} className="rounded-2xl border-border/50 shadow-sm px-4 py-3 cursor-pointer active:bg-muted/40 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground text-sm">{entry.employee}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{entry.role} · {entry.department}</p>
                    <p className="text-xs font-medium mt-1">{entry.date} ({entry.startTime} - {entry.endTime})</p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <Badge variant="outline" className={`text-xs font-semibold border ${STATUS_COLORS[entry.status]}`}>{entry.status}</Badge>
                    <span className="text-sm font-bold text-foreground whitespace-nowrap">{entry.totalHours}h</span>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="reports" className="m-0 space-y-4 focus-visible:outline-none">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="rounded-2xl p-6 border-border/50">
              <h3 className="font-bold mb-6 text-lg">Logged Hours — Current Week</h3>
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyChartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dy={10} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dx={-10} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted)/0.5)" }} contentStyle={{ borderRadius: "8px", border: "1px solid hsl(var(--border))" }} />
                    <Bar dataKey="hours" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="rounded-2xl p-6 border-border/50">
              <h3 className="font-bold mb-6 text-lg">Hours by Department</h3>
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={deptChartData} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                    <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                    <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} dx={-10} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted)/0.5)" }} contentStyle={{ borderRadius: "8px", border: "1px solid hsl(var(--border))" }} />
                    <Bar dataKey="hours" fill="hsl(var(--chart-2))" radius={[0, 4, 4, 0]} maxBarSize={30} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Review Dialog */}
      <Dialog open={!!selected} onOpenChange={v => !v && setSelected(null)}>
        <DialogContent className="sm:max-w-[460px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span>Timesheet Review</span>
              <Badge variant="outline" className={`text-xs font-semibold border ${selected ? STATUS_COLORS[selected.status] : ""}`}>{selected?.status}</Badge>
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-5 py-2">
              <div className="flex items-center gap-4 border-b border-border pb-4">
                <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center text-lg font-bold">
                  {selected.employee.split(" ").map(n => n[0]).join("")}
                </div>
                <div>
                  <p className="font-bold text-lg">{selected.employee}</p>
                  <p className="text-sm text-muted-foreground">{selected.role} · {selected.department}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-y-4 gap-x-3 text-sm">
                <div><p className="text-xs text-muted-foreground mb-0.5">Date</p><p className="font-medium">{selected.date}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Project/Task</p><p className="font-medium">{selected.project}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Shift</p><p className="font-medium">{selected.startTime} - {selected.endTime}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Total Hours</p><p className="font-bold text-primary text-base">{selected.totalHours}h</p></div>
                {selected.description && (
                  <div className="col-span-2">
                    <p className="text-xs text-muted-foreground mb-0.5">Description</p>
                    <p className="text-sm bg-muted/30 p-3 rounded-lg border">{selected.description}</p>
                  </div>
                )}
              </div>
              <div className="border-t border-border pt-4 space-y-2">
                <Label className="text-sm font-semibold">Change Status</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(selected.status === "Draft" ? ["Submitted"] :
                    selected.status === "Submitted" ? ["Approved", "Rejected"] :
                    selected.status === "Rejected" ? ["Submitted"] : []).map(s => (
                    <button
                      key={s}
                      onClick={() => handleStatusChange(selected, s as TimesheetStatus)}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all border-border text-muted-foreground hover:border-primary/40 hover:text-foreground`}
                    >
                      {s}
                    </button>
                  ))}
                  {selected.status === "Approved" && (
                    <p className="col-span-2 text-xs text-muted-foreground">Approved timesheets are locked to preserve the payroll audit trail.</p>
                  )}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)} className="rounded-xl">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Log Hours Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[460px] rounded-2xl">
          <DialogHeader><DialogTitle>Log Hours</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Employee</Label>
              <SearchableSelect
                value={form.employeeId}
                onValueChange={value => setForm(p => ({ ...p, employeeId: value }))}
                options={[
                  { value: "", label: "Select an active employee" },
                  ...employees.map((employee: any) => {
                    const name = employee.fullName || employee.name || "Unnamed employee";
                    return {
                      value: String(employee.empId || employee.employeeId || employee.id),
                      label: `${name} · ${employee.branch ?? ""}`,
                      searchText: `${name} ${employee.branch ?? ""} ${employee.empId ?? employee.employeeId ?? ""}`,
                    };
                  }),
                ]}
                placeholder="Select an active employee"
                searchPlaceholder="Search employee name, ID, or branch…"
                className="h-10 rounded-xl text-left"
                aria-label="Employee"
              />
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Start Time</Label>
                <Input type="time" value={form.startTime} onChange={e => setForm(p => ({ ...p, startTime: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>End Time</Label>
                <Input type="time" value={form.endTime} onChange={e => setForm(p => ({ ...p, endTime: e.target.value }))} className="rounded-xl" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Project / Task</Label>
              <Input placeholder="e.g. Dinner Service" value={form.project} onChange={e => setForm(p => ({ ...p, project: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label>Description (Optional)</Label>
              <Input placeholder="Notes about the shift..." value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="bg-muted/50 p-3 rounded-xl mt-2 flex items-center justify-between">
              <span className="font-medium text-sm text-muted-foreground">Total Hours</span>
              <span className="font-bold text-primary text-lg tabular-nums">{calcHours(form.startTime, form.endTime)}h</span>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={!form.employeeId || !form.date} className="rounded-xl bg-primary hover:bg-primary/90">Submit Timesheet</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
