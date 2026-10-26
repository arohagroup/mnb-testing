import { useState, useEffect } from "react";
import { Search, Plus, Clock, Users, Trash2, CalendarDays, AlertTriangle } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import { Checkbox } from "@/components/ui/checkbox";
import api from "@/lib/api";

interface EmployeeRef {
  id: string;
  name: string;
  role: string;
  branch: string;
  status?: string;
}

interface Shift {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  workDate?: string | null;
  branch?: string;
  canEdit?: boolean;
  assignedEmployees: EmployeeRef[];
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export default function Shifts() {
  const { toast } = useToast();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedDate, setSelectedDate] = useState(todayIso);

  const [createOpen, setCreateOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState<Shift | null>(null);
  const [shiftForm, setShiftForm] = useState({ name: "", startTime: "09:00", endTime: "17:00", branch: "", workDate: todayIso() });
  const [selectedEmployees, setSelectedEmployees] = useState<string[]>([]);
  const [assignBranch, setAssignBranch] = useState("");
  const [assignWorkDate, setAssignWorkDate] = useState(todayIso());

  useEffect(() => {
    Promise.all([api.shifts.list(), api.employees.list()])
      .then(([s, e]) => {
        setShifts(s);
        const mapped = e.map((emp: any) => ({
          id: emp.id,
          name: emp.fullName ?? emp.name,
          role: emp.jobTitle ?? emp.position ?? "",
          branch: emp.branch ?? "",
          status: emp.status ?? "Active",
        }));
        setEmployees(mapped);
        const branchOptions = [...new Set(mapped.filter((employee: EmployeeRef) => employee.status === "Active").map((employee: EmployeeRef) => employee.branch).filter(Boolean))];
        if (branchOptions.length === 1) {
          setShiftForm(current => ({ ...current, branch: branchOptions[0] }));
          setAssignBranch(branchOptions[0]);
        }
      })
      .catch(err => toast({ title: "Error loading data", description: err.message, variant: "destructive" }))
      .finally(() => setLoading(false));
  }, []);

  const filtered = shifts
    .filter(s => (s.workDate === selectedDate || !s.workDate) && s.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => Number(Boolean(a.workDate)) - Number(Boolean(b.workDate)) || a.name.localeCompare(b.name));

  const handleCreateShift = async () => {
    if (!shiftForm.name.trim() || !shiftForm.startTime || !shiftForm.endTime || !shiftForm.workDate || !shiftForm.branch) return;
    try {
      const created = await api.shifts.create(shiftForm);
      setShifts(prev => [...prev, created]);
      setShiftForm({ name: "", startTime: "09:00", endTime: "17:00", branch: shiftForm.branch, workDate: selectedDate });
      setCreateOpen(false);
      toast({ title: "Shift scheduled", description: `${created.name} added for ${created.workDate}. Assign staff to complete it.` });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleDeleteShift = async (id: string) => {
    try {
      await api.shifts.delete(id);
      setShifts(prev => prev.filter(s => s.id !== id));
      toast({ title: "Shift Deleted" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const openAssign = (shift: Shift) => {
    setSelectedEmployees(shift.assignedEmployees.map(e => e.id));
    setAssignBranch(shift.branch ?? "");
    setAssignWorkDate(shift.workDate ?? selectedDate);
    setAssignOpen(shift);
  };

  const handleAssignSubmit = async () => {
    if (!assignOpen) return;
    const assigned = employees.filter(e => selectedEmployees.includes(e.id));
    try {
      const updated = await api.shifts.update(assignOpen.id, {
        ...assignOpen,
        branch: assignBranch,
        workDate: assignWorkDate,
        assignedEmployees: assigned,
      });
      setShifts(prev => prev.map(s => s.id === updated.id ? updated : s));
      setSelectedDate(updated.workDate ?? assignWorkDate);
      toast({ title: "Shift schedule saved", description: `Staff and date updated for ${updated.name}.` });
      setAssignOpen(null);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const toggleEmployee = (id: string) => {
    setSelectedEmployees(prev =>
      prev.includes(id) ? prev.filter(eId => eId !== id) : [...prev, id]
    );
  };
  const activeBranches = [...new Set(employees.filter(employee => employee.status === "Active").map(employee => employee.branch).filter(Boolean))].sort();
  const inactiveSelected = employees.filter(employee => selectedEmployees.includes(employee.id) && employee.status !== "Active");

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="text-muted-foreground text-sm">Loading shifts…</div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Shift Management</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Schedule dated shifts by outlet and assign active staff</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays className="h-4 w-4" />
            <span className="sr-only">Schedule date</span>
            <Input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} className="w-full sm:w-[160px] rounded-xl" />
          </label>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search shifts..."
              className="pl-9 w-full rounded-xl"
            />
          </div>
          <Button onClick={() => {
            setShiftForm(current => ({ ...current, workDate: selectedDate, branch: current.branch || (activeBranches.length === 1 ? activeBranches[0] : "") }));
            setCreateOpen(true);
          }} className="rounded-xl gap-2 bg-primary hover:bg-primary/90 flex-1 sm:flex-none">
            <Plus className="w-4 h-4" />
            Add Shift
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Showing shifts scheduled for {selectedDate} and older undated templates. A dated shift is checked against attendance and approved leave during payroll review.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {filtered.map(shift => (
          <Card key={shift.id} className="rounded-2xl border-border/50 shadow-sm overflow-hidden flex flex-col">
            <div className="p-5 border-b border-border/50 bg-muted/20">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-bold text-lg">{shift.name}</h3>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground mt-1.5 font-medium">
                    <Clock className="w-4 h-4 text-primary" />
                    {shift.startTime} – {shift.endTime}
                  </div>
                  <div className="mt-2">
                    {shift.workDate ? (
                      <Badge variant="outline" className="gap-1.5"><CalendarDays className="h-3 w-3" />{shift.workDate}</Badge>
                    ) : (
                      <Badge variant="secondary">Undated legacy template</Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="bg-primary/10 text-primary hover:bg-primary/20">
                    {shift.assignedEmployees.length} Staff
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    disabled={!shift.canEdit}
                    onClick={() => handleDeleteShift(shift.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            <div className="p-5 flex-1 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <span className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Assigned Staff{shift.branch ? ` · ${shift.branch}` : ""}
                </span>
                <Button variant="ghost" size="sm" disabled={!shift.canEdit} className="h-8 px-2 text-xs rounded-lg text-primary hover:bg-primary/10" onClick={() => openAssign(shift)}>
                  <Users className="w-3.5 h-3.5 mr-1.5" /> Manage
                </Button>
              </div>

              <div className="space-y-3 flex-1">
                {shift.assignedEmployees.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-6 text-muted-foreground bg-muted/10 rounded-xl border border-dashed">
                    <p className="text-sm">No staff assigned</p>
                  </div>
                ) : (
                  shift.assignedEmployees.map(emp => (
                    <div key={emp.id} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                        {emp.name.split(' ').map(n => n[0]).join('').substring(0, 2)}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium text-foreground truncate">{emp.name}</span>
                        <span className="text-[10px] text-muted-foreground truncate uppercase tracking-wider">{emp.role}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
            <Clock className="w-12 h-12 opacity-20" />
            <p className="text-sm">No shifts found</p>
          </div>
        )}
      </div>

      {/* Add Shift Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[400px] rounded-2xl">
          <DialogHeader>
            <DialogTitle>Add New Shift</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Work Date</Label>
              <Input type="date" value={shiftForm.workDate} onChange={e => setShiftForm(p => ({ ...p, workDate: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label>Shift Name</Label>
              <Input placeholder="e.g. Weekend Morning" value={shiftForm.name} onChange={e => setShiftForm(p => ({ ...p, name: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Start Time</Label>
                <Input type="time" value={shiftForm.startTime} onChange={e => setShiftForm(p => ({ ...p, startTime: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>End Time</Label>
                <Input type="time" value={shiftForm.endTime} onChange={e => setShiftForm(p => ({ ...p, endTime: e.target.value }))} className="rounded-xl" />
              </div>
            </div>
            <div className="space-y-2">
                <Label>Outlet</Label>
              <select value={shiftForm.branch} onChange={e => setShiftForm(p => ({ ...p, branch: e.target.value }))}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select outlet</option>
                {activeBranches.map(branch => (
                  <option key={branch} value={branch}>{branch}</option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreateShift} disabled={!shiftForm.name.trim() || !shiftForm.workDate || !shiftForm.branch} className="rounded-xl bg-primary hover:bg-primary/90">Create Shift</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign Employees Dialog */}
      <Dialog open={!!assignOpen} onOpenChange={v => !v && setAssignOpen(null)}>
        <DialogContent className="sm:max-w-[460px] rounded-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
          <div className="p-6 pb-4 border-b shrink-0">
            <DialogHeader>
              <DialogTitle>Assign Staff to Shift</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground mt-1 font-medium">{assignOpen?.name} ({assignOpen?.startTime} – {assignOpen?.endTime})</p>
          </div>

          <div className="p-4 overflow-y-auto flex-1 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Work Date</Label>
                <Input type="date" value={assignWorkDate} onChange={e => setAssignWorkDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Outlet</Label>
                <select value={assignBranch} onChange={e => {
                  setAssignBranch(e.target.value);
                  setSelectedEmployees(current => current.filter(id => employees.some(employee => employee.id === id && employee.branch === e.target.value)));
                }} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select outlet</option>
                  {activeBranches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </div>
            </div>
            {employees.filter(emp => emp.branch === assignBranch && (emp.status === "Active" || selectedEmployees.includes(emp.id))).map(emp => {
              const isChecked = selectedEmployees.includes(emp.id);
              return (
                <div
                  key={emp.id}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${isChecked ? 'bg-primary/5 border-primary/20' : 'bg-card hover:bg-muted/50 border-border/50'}`}
                  onClick={() => {
                    if (emp.status === "Active" || isChecked) toggleEmployee(emp.id);
                  }}
                >
                  <Checkbox checked={isChecked} disabled={!isChecked && emp.status !== "Active"} onCheckedChange={() => toggleEmployee(emp.id)} className="rounded-md" />
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${isChecked ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'}`}>
                      {emp.name.split(' ').map(n => n[0]).join('').substring(0, 2)}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-medium text-foreground truncate">{emp.name}</span>
                        <span className="text-[10px] text-muted-foreground truncate uppercase tracking-wider">{emp.role}{emp.status !== "Active" ? " · INACTIVE — remove before saving" : ""}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-4 border-t bg-muted/10 flex justify-between items-center shrink-0">
            <span className={`text-sm font-medium ${inactiveSelected.length ? "text-amber-700" : "text-muted-foreground"}`}>
              {inactiveSelected.length ? <><AlertTriangle className="inline h-3.5 w-3.5 mr-1" />Remove inactive staff before saving</> : `${selectedEmployees.length} staff selected`}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setAssignOpen(null)} className="rounded-xl">Cancel</Button>
              <Button onClick={handleAssignSubmit} disabled={!assignBranch || !assignWorkDate || inactiveSelected.length > 0} className="rounded-xl bg-primary hover:bg-primary/90">Save Schedule</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
