import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Clock, CheckCircle, XCircle, CalendarDays, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";

const STATUS_STYLE: Record<string, string> = {
  Pending:   "bg-amber-50 text-amber-700 border-amber-200",
  Approved:  "bg-emerald-50 text-emerald-700 border-emerald-200",
  Rejected:  "bg-red-50 text-red-700 border-red-200",
  Cancelled: "bg-slate-100 text-slate-500 border-slate-200",
};

const TYPE_COLOR: Record<string, string> = {
  "Annual Leave":    "#6366f1",
  "Sick Leave":      "#f59e0b",
  "Emergency Leave": "#ef4444",
  "Unpaid Leave":    "#6b7280",
  "Maternity Leave": "#ec4899",
  "Hajj Leave":      "#10b981",
};

export default function LeaveManagement() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState("All");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [shiftConflictDecision, setShiftConflictDecision] = useState<{
    id: string;
    conflicts: Array<{ id: string; name: string; date: string; startTime: string; endTime: string }>;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<"requests" | "balances">("requests");
  const [form, setForm] = useState({
    employeeId: "", leaveType: "Annual Leave",
    startDate: "", endDate: "", days: "1", reason: "",
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const response = await fetch("/api/employees");
      if (!response.ok) throw new Error("Unable to load employees.");
      return response.json();
    },
  });
  const { data: leaves = [], isLoading } = useQuery({
    queryKey: ["hr-leaves", "All"],
    queryFn: async () => {
      const response = await fetch("/api/hr/leaves");
      if (!response.ok) throw new Error("Unable to load leave requests.");
      return response.json();
    },
  });
  const visibleLeaves = leaves.filter((leave: any) => filter === "All" || leave.status === filter);

  const { data: balances = [], isLoading: balLoading } = useQuery({
    queryKey: ["hr-leaves-balances"],
    queryFn: async () => {
      const response = await fetch("/api/hr/leaves/balances");
      if (!response.ok) throw new Error("Unable to load leave balances.");
      return response.json();
    },
  });

  const approveMut = useMutation({
    mutationFn: async ({ id, status, confirmShiftConflict = false }: {
      id: string; status: string; confirmShiftConflict?: boolean;
    }) => {
      const response = await fetch(`/api/hr/leaves/${encodeURIComponent(id)}/decision`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, confirmShiftConflict }),
      });
      const result = await response.json();
      if (!response.ok) {
        const error: any = new Error(result.error || "Unable to update leave approval.");
        error.requiresShiftConflictConfirmation = result.requiresShiftConflictConfirmation === true;
        error.conflicts = result.conflicts ?? [];
        error.leaveId = id;
        throw error;
      }
      return result;
    },
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ["hr-leaves"] });
      qc.invalidateQueries({ queryKey: ["hr-leaves-balances"] });
      qc.invalidateQueries({ queryKey: ["hr-attendance"] });
      qc.invalidateQueries({ queryKey: ["payroll"] });
      setShiftConflictDecision(null);
      toast({ title: `Leave ${variables.status.toLowerCase()}` });
    },
    onError: (error: any) => {
      if (error.requiresShiftConflictConfirmation) {
        setShiftConflictDecision({ id: error.leaveId, conflicts: error.conflicts });
        return;
      }
      toast({ title: "Leave decision failed", description: error.message, variant: "destructive" });
    },
  });

  const createMut = useMutation({
    mutationFn: (body: any) => fetch("/api/hr/leaves", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to submit leave request.");
      return result;
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-leaves"] });
      setShowNew(false);
      setForm({ employeeId: "", leaveType: "Annual Leave", startDate: "", endDate: "", days: "1", reason: "" });
      toast({ title: "Leave request submitted" });
    },
    onError: (error: Error) => toast({ title: "Request not submitted", description: error.message, variant: "destructive" }),
  });

  const summaryCards = [
    { label: "Pending",   value: leaves.filter((l: any) => l.status === "Pending").length,   icon: <Clock className="w-4 h-4 text-amber-500"/>,   bg: "bg-amber-50" },
    { label: "Approved",  value: leaves.filter((l: any) => l.status === "Approved").length,  icon: <CheckCircle className="w-4 h-4 text-emerald-500"/>, bg: "bg-emerald-50" },
    { label: "Rejected",  value: leaves.filter((l: any) => l.status === "Rejected").length,  icon: <XCircle className="w-4 h-4 text-red-500"/>,    bg: "bg-red-50" },
    { label: "Total Days", value: leaves.filter((l: any) => l.status === "Approved").reduce((s: number, l: any) => s + l.days, 0), icon: <CalendarDays className="w-4 h-4 text-indigo-500"/>, bg: "bg-indigo-50" },
  ];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Leave Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Leave requests, approval workflow, and balance tracking</p>
        </div>
        <Button onClick={() => setShowNew(true)} className="gap-2 text-sm">
          <Plus className="w-4 h-4"/> New Request
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {summaryCards.map(k => (
          <Card key={k.label} className="p-4 flex items-center gap-3">
            <div className={`p-2 rounded-lg ${k.bg}`}>{k.icon}</div>
            <div>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="font-bold text-2xl">{k.value}</p>
            </div>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border/50">
        {(["requests", "balances"] as const).map(t => (
          <button key={t} onClick={() => setActiveTab(t)}
            className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors
              ${activeTab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t === "requests" ? "Leave Requests" : "Leave Balances"}
          </button>
        ))}
      </div>

      {activeTab === "requests" && (
        <>
          {/* Status Filter */}
          <div className="flex gap-2 flex-wrap">
            {["All","Pending","Approved","Rejected","Cancelled"].map(s => (
              <button key={s} onClick={() => setFilter(s)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold border transition-all
                  ${filter === s ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:border-primary hover:text-foreground"}`}>
                {s}
              </button>
            ))}
          </div>

          {isLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
          ) : (
            <div className="space-y-2">
              {visibleLeaves.map((l: any) => (
                <Card key={l.id} className="overflow-hidden">
                  <div className="flex items-center px-5 py-4 gap-4 cursor-pointer hover:bg-muted/20 transition-colors"
                    onClick={() => setExpanded(expanded === l.id ? null : l.id)}>
                    {/* Leave type dot */}
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: TYPE_COLOR[l.leaveType] ?? "#6366f1" }}/>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{l.employee}</span>
                        <span className="text-xs text-muted-foreground">{l.department}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="text-xs font-medium" style={{ color: TYPE_COLOR[l.leaveType] ?? "#6366f1" }}>{l.leaveType}</span>
                        <span className="text-xs text-muted-foreground">·</span>
                        <span className="text-xs text-muted-foreground">{l.startDate} → {l.endDate}</span>
                        <span className="text-xs font-bold text-indigo-600">({l.days} day{l.days !== 1 ? "s" : ""})</span>
                      </div>
                    </div>
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_STYLE[l.status] ?? ""}`}>{l.status}</span>
                    {l.status === "Pending" && (
                      <div className="flex items-center gap-2" onClick={event => event.stopPropagation()}>
                        <Button size="sm" variant="outline" disabled={approveMut.isPending}
                          onClick={() => approveMut.mutate({ id: l.id, status: "Approved" })}>Approve</Button>
                        <Button size="sm" variant="outline" disabled={approveMut.isPending}
                          onClick={() => approveMut.mutate({ id: l.id, status: "Rejected" })}>Reject</Button>
                      </div>
                    )}
                    {expanded === l.id ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0"/> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0"/>}
                  </div>
                  {expanded === l.id && (
                    <div className="border-t border-border/30 px-5 py-4 bg-muted/10 grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-0.5">Branch</p>
                        <p>{l.branch || "—"}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-0.5">Approved By</p>
                        <p>{l.approvedBy || "—"}</p>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-0.5">Reason</p>
                        <p className="text-muted-foreground">{l.reason || "—"}</p>
                      </div>
                    </div>
                  )}
                </Card>
              ))}
              {visibleLeaves.length === 0 && (
                <div className="text-center py-12 text-muted-foreground text-sm">No leave requests found</div>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === "balances" && (
        <>
          {balLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
          ) : (
            <div className="space-y-4">
              {balances.map((b: any) => (
                <Card key={`${b.employee}-${b.branch}`} className="p-5">
                  <h3 className="font-semibold mb-1">{b.employee}</h3>
                  <p className="text-xs text-muted-foreground mb-3">{b.branch}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {b.balances.filter((bl: any) => bl.entitlement > 0 && bl.type !== "Unpaid Leave").map((bl: any) => (
                      <div key={bl.type} className="rounded-lg border border-border/50 p-3">
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="text-xs font-semibold" style={{ color: TYPE_COLOR[bl.type] ?? "#6366f1" }}>{bl.type}</span>
                          <span className="text-xs text-muted-foreground">{bl.remaining}/{bl.entitlement} days</span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full">
                          <div className="h-full rounded-full transition-all"
                            style={{ width: `${bl.entitlement > 0 ? (bl.used / bl.entitlement * 100) : 0}%`, background: TYPE_COLOR[bl.type] ?? "#6366f1" }}/>
                        </div>
                        <p className="text-[10px] text-muted-foreground mt-1">{bl.used} used</p>
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {/* New Leave Request Modal */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowNew(false)}>
          <div className="bg-background rounded-2xl shadow-xl p-6 w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold mb-4">New Leave Request</h2>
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
                { label: "Start Date", key: "startDate", type: "date" },
                { label: "End Date", key: "endDate", type: "date" },
                { label: "Days", key: "days", type: "number" },
              ].map(f => (
                <div key={f.key}>
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{f.label}</label>
                  <input type={f.type} value={(form as any)[f.key]}
                    onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))}
                    className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary"/>
                </div>
              ))}
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Leave Type</label>
                <select value={form.leaveType} onChange={e => setForm(p => ({ ...p, leaveType: e.target.value }))}
                  className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary">
                  {["Annual Leave","Sick Leave","Emergency Leave","Unpaid Leave","Maternity Leave","Hajj Leave"].map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Reason</label>
                <textarea value={form.reason} onChange={e => setForm(p => ({ ...p, reason: e.target.value }))} rows={3}
                  className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary resize-none"/>
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <Button variant="outline" className="flex-1" onClick={() => setShowNew(false)}>Cancel</Button>
              <Button className="flex-1" disabled={!form.employeeId || !form.startDate || !form.endDate || createMut.isPending}
                onClick={() => createMut.mutate({ ...form, days: parseInt(form.days) || 1 })}>
                {createMut.isPending ? <Loader2 className="w-4 h-4 animate-spin"/> : "Submit Request"}
              </Button>
            </div>
          </div>
        </div>
      )}
      <Dialog open={!!shiftConflictDecision} onOpenChange={open => !open && setShiftConflictDecision(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Scheduled shifts overlap this leave
            </DialogTitle>
            <DialogDescription>
              Review the roster conflicts before approving. The employee remains assigned to these shifts unless the schedule is changed.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border p-3">
            {shiftConflictDecision?.conflicts.map(conflict => (
              <div key={conflict.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium">{conflict.name}</span>
                <span className="shrink-0 text-muted-foreground">{conflict.date} · {conflict.startTime}–{conflict.endTime}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShiftConflictDecision(null)}>Back to request</Button>
            <Button
              variant="destructive"
              disabled={approveMut.isPending}
              onClick={() => shiftConflictDecision && approveMut.mutate({
                id: shiftConflictDecision.id,
                status: "Approved",
                confirmShiftConflict: true,
              })}
            >
              Approve anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
