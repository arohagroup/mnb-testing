import { useMemo, useState } from "react";
import { Search, Users, Download, CreditCard, Plus, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { netPay, fmtBHD, type PayrollEntry, type PayrollStatus } from "@/data/shared-data";
import { api } from "@/lib/api";
import { useStaffAuth } from "@/context/auth-context";

function monthKey(period: string) {
  const trimmed = period.trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) return trimmed.slice(0, 7);
  const parsed = new Date(`${trimmed} 1`);
  return Number.isNaN(parsed.getTime())
    ? trimmed.toLowerCase()
    : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}`;
}

function payrollMonthBounds(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const [year, monthNumber] = month.split("-").map(Number);
  if (monthNumber < 1 || monthNumber > 12) return null;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
  return { start: `${month}-01`, end: lastDay };
}

function addIsoDays(value: string, count: number) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime()) &&
    new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

const STATUS_COLORS: Record<PayrollStatus, string> = {
  Draft:    "bg-slate-100 text-slate-600 border-slate-200",
  Approved: "bg-blue-100 text-blue-700 border-blue-200",
  Paid:     "bg-emerald-100 text-emerald-700 border-emerald-200",
};

type PayrollHrSummary = {
  attendanceRecords: number;
  presentDays: number;
  lateDays: number;
  absentDays: number;
  holidayDays: number;
  attendanceHours: number;
  timesheetRecords: number;
  approvedTimesheets: number;
  approvedTimesheetHours: number;
  pendingTimesheets: number;
  rejectedTimesheets: number;
  approvedLeaveDays: number;
  scheduledDays: number;
  leaveExcusedDays: number;
  missingAttendanceDays: number;
  leaveAttendanceConflicts: number;
};

function emptyPayrollHrSummary(): PayrollHrSummary {
  return {
    attendanceRecords: 0,
    presentDays: 0,
    lateDays: 0,
    absentDays: 0,
    holidayDays: 0,
    attendanceHours: 0,
    timesheetRecords: 0,
    approvedTimesheets: 0,
    approvedTimesheetHours: 0,
    pendingTimesheets: 0,
    rejectedTimesheets: 0,
    approvedLeaveDays: 0,
    scheduledDays: 0,
    leaveExcusedDays: 0,
    missingAttendanceDays: 0,
    leaveAttendanceConflicts: 0,
  };
}

function payrollHrWarnings(summary: PayrollHrSummary) {
  const warnings: string[] = [];
  if (!summary.scheduledDays) warnings.push("No dated shifts scheduled; schedule-to-attendance checks are unavailable");
  else if (summary.missingAttendanceDays) {
    warnings.push(`${summary.missingAttendanceDays} scheduled day(s) lack Present/Late attendance and are not covered by approved leave`);
  }
  if (summary.absentDays) warnings.push(`${summary.absentDays} absent attendance record(s)`);
  if (summary.lateDays) warnings.push(`${summary.lateDays} late attendance record(s)`);
  if (summary.leaveAttendanceConflicts) warnings.push(`${summary.leaveAttendanceConflicts} attendance record(s) overlap approved leave`);
  if (!summary.timesheetRecords) warnings.push("No timesheets recorded");
  if (summary.pendingTimesheets) warnings.push(`${summary.pendingTimesheets} timesheet(s) not approved`);
  if (summary.rejectedTimesheets) warnings.push(`${summary.rejectedTimesheets} rejected timesheet(s)`);
  return warnings;
}

function payrollEmployeeKey(employee: any) {
  return String(employee?.employeeId ?? employee?.empId ?? employee?.employee_id ?? employee?.id ?? "").trim();
}

function payrollBasicSalary(employee: any) {
  const salary = Number(employee?.basicSalary ?? employee?.basic_salary ?? 0);
  return Number.isFinite(salary) ? salary : 0;
}

export default function Payroll() {
  const { toast } = useToast();
  const { can } = useStaffAuth();
  const canOptIntoDemoPayroll = can("admin");
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [monthSelection, setMonthSelection] = useState("");
  const [viewEntry, setViewEntry] = useState<PayrollEntry | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [statusFilter, setStatusFilter] = useState<PayrollStatus | null>(null);
  const [paymentEntry, setPaymentEntry] = useState<PayrollEntry | null>(null);
  const [paymentDate, setPaymentDate] = useState(todayIso);
  const [bankAccountId, setBankAccountId] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateBranch, setGenerateBranch] = useState("all");
  const [includeSyntheticDemo, setIncludeSyntheticDemo] = useState(false);
  const [generationPending, setGenerationPending] = useState(false);
  const [generationProgress, setGenerationProgress] = useState("");

  const payrollQuery = useQuery({ queryKey: ["payroll"], queryFn: api.payroll.list });
  const employeesQuery = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });
  const attendanceQuery = useQuery({ queryKey: ["hr-attendance"], queryFn: api.attendance.list });
  const timesheetsQuery = useQuery({ queryKey: ["timesheets"], queryFn: api.timesheets.list });
  const shiftsQuery = useQuery({ queryKey: ["shifts"], queryFn: api.shifts.list });
  const approvedLeavesQuery = useQuery({
    queryKey: ["hr-leaves", "Approved"],
    queryFn: () => api.hrLeaves.list("Approved"),
  });
  const payroll = payrollQuery.data ?? [];
  const employees = employeesQuery.data ?? [];
  const attendanceRecords = attendanceQuery.data ?? [];
  const timesheetRecords = timesheetsQuery.data ?? [];
  const shifts = shiftsQuery.data ?? [];
  const approvedLeaves = approvedLeavesQuery.data ?? [];
  const hrChecksReady = employeesQuery.isSuccess && attendanceQuery.isSuccess && timesheetsQuery.isSuccess
    && shiftsQuery.isSuccess && approvedLeavesQuery.isSuccess
    && !employeesQuery.isError && !attendanceQuery.isError && !timesheetsQuery.isError
    && !shiftsQuery.isError && !approvedLeavesQuery.isError;
  const monthOptions = useMemo(() => {
    const current = todayIso().slice(0, 7);
    return [...new Set([current, ...(payroll as PayrollEntry[]).map(e => monthKey(e.period ?? ""))])]
      .sort((a, b) => b.localeCompare(a));
  }, [payroll]);
  const month = monthSelection || monthOptions[0] || todayIso().slice(0, 7);
  const allMonthRows = (payroll as PayrollEntry[]).filter(e => monthKey(e.period ?? "") === month);
  const monthRows = allMonthRows.filter(entry => includeSyntheticDemo || !entry.isDemo);

  const employeeIdentityIndex = useMemo(() => {
    const byId = new Map<string, string>();
    const byNameAndBranch = new Map<string, string>();
    for (const employee of employees as any[]) {
      const canonical = payrollEmployeeKey(employee);
      if (!canonical) continue;
      for (const key of [employee.id, employee.employeeId, employee.empId, employee.employee_id]) {
        if (key != null && String(key).trim()) byId.set(String(key).trim().toLowerCase(), canonical);
      }
      const nameKey = `${String(employee.name ?? employee.fullName ?? "").trim().toLowerCase()}|${String(employee.branch ?? "").trim().toLowerCase()}`;
      if (nameKey !== "|") byNameAndBranch.set(nameKey, canonical);
    }
    return { byId, byNameAndBranch };
  }, [employees]);

  const hrSummaryByEmployee = useMemo(() => {
    const summaries = new Map<string, PayrollHrSummary>();
    const bounds = payrollMonthBounds(month);
    if (!bounds) return summaries;
    const getSummary = (key: string) => {
      let summary = summaries.get(key);
      if (!summary) {
        summary = emptyPayrollHrSummary();
        summaries.set(key, summary);
      }
      return summary;
    };
    const recordEmployeeKey = (record: any) => {
      const rawId = String(record.employeeId ?? record.employee_id ?? "").trim().toLowerCase();
      if (rawId && employeeIdentityIndex.byId.has(rawId)) return employeeIdentityIndex.byId.get(rawId)!;
      const nameKey = `${String(record.employee ?? record.name ?? "").trim().toLowerCase()}|${String(record.branch ?? "").trim().toLowerCase()}`;
      return employeeIdentityIndex.byNameAndBranch.get(nameKey);
    };

    const leaveRecordsByEmployee = new Map<string, any[]>();
    const approvedLeaveDaysByEmployee = new Map<string, Set<string>>();
    for (const leave of approvedLeaves as any[]) {
      if (String(leave.status ?? "").toLowerCase() !== "approved") continue;
      const employeeKey = recordEmployeeKey(leave);
      const startDate = String(leave.startDate ?? leave.start_date ?? "");
      const endDate = String(leave.endDate ?? leave.end_date ?? "");
      if (!employeeKey || !isValidIsoDate(startDate) || !isValidIsoDate(endDate) ||
          endDate < bounds.start || startDate > bounds.end) continue;
      const leaveRows = leaveRecordsByEmployee.get(employeeKey) ?? [];
      leaveRows.push({ startDate, endDate });
      leaveRecordsByEmployee.set(employeeKey, leaveRows);

      const days = approvedLeaveDaysByEmployee.get(employeeKey) ?? new Set<string>();
      const clippedStart = startDate < bounds.start ? bounds.start : startDate;
      const clippedEnd = endDate > bounds.end ? bounds.end : endDate;
      for (let day = clippedStart; day <= clippedEnd; day = addIsoDays(day, 1)) days.add(day);
      approvedLeaveDaysByEmployee.set(employeeKey, days);
    }
    for (const [employeeKey, days] of approvedLeaveDaysByEmployee) {
      getSummary(employeeKey).approvedLeaveDays = days.size;
    }
    const isOnApprovedLeave = (employeeKey: string, date: string) =>
      (leaveRecordsByEmployee.get(employeeKey) ?? []).some(leave =>
        leave.startDate <= date && date <= leave.endDate,
      );

    const attendanceStatusesByEmployeeDate = new Map<string, Set<string>>();
    const leaveConflictKeys = new Set<string>();
    for (const record of attendanceRecords as any[]) {
      const date = String(record.date ?? "");
      if (monthKey(date) !== month || !isValidIsoDate(date)) continue;
      const employeeKey = recordEmployeeKey(record);
      if (!employeeKey) continue;
      const summary = getSummary(employeeKey);
      summary.attendanceRecords += 1;
      summary.attendanceHours += Number(record.totalHours ?? record.total_hours ?? 0) || 0;
      const status = String(record.status ?? "").toLowerCase();
      const dateKey = `${employeeKey}|${date}`;
      const statuses = attendanceStatusesByEmployeeDate.get(dateKey) ?? new Set<string>();
      statuses.add(status);
      attendanceStatusesByEmployeeDate.set(dateKey, statuses);
      const onApprovedLeave = isOnApprovedLeave(employeeKey, date);
      if (onApprovedLeave && (status === "present" || status === "late")) {
        leaveConflictKeys.add(dateKey);
      }
      if (onApprovedLeave && status === "absent") continue;
      if (status === "present") summary.presentDays += 1;
      else if (status === "late") summary.lateDays += 1;
      else if (status === "absent") summary.absentDays += 1;
      else if (status === "holiday") summary.holidayDays += 1;
    }
    for (const dateKey of leaveConflictKeys) {
      const employeeKey = dateKey.slice(0, dateKey.indexOf("|"));
      getSummary(employeeKey).leaveAttendanceConflicts += 1;
    }

    for (const record of timesheetRecords as any[]) {
      if (monthKey(String(record.date ?? "")) !== month) continue;
      const employeeKey = recordEmployeeKey(record);
      if (!employeeKey) continue;
      const summary = getSummary(employeeKey);
      summary.timesheetRecords += 1;
      const status = String(record.status ?? "").toLowerCase();
      if (status === "approved") {
        summary.approvedTimesheets += 1;
        summary.approvedTimesheetHours += Number(record.totalHours ?? record.total_hours ?? 0) || 0;
      } else if (status === "rejected") {
        summary.rejectedTimesheets += 1;
      } else {
        summary.pendingTimesheets += 1;
      }
    }

    const scheduledDatesByEmployee = new Map<string, Set<string>>();
    for (const shift of shifts as any[]) {
      const date = String(shift.workDate ?? shift.work_date ?? "");
      if (!isValidIsoDate(date) || monthKey(date) !== month) continue;
      for (const assignedEmployee of Array.isArray(shift.assignedEmployees) ? shift.assignedEmployees : []) {
        const employeeKey = recordEmployeeKey({
          employeeId: assignedEmployee.id,
          employee: assignedEmployee.name,
          branch: assignedEmployee.branch ?? shift.branch,
        });
        if (!employeeKey) continue;
        const dates = scheduledDatesByEmployee.get(employeeKey) ?? new Set<string>();
        dates.add(date);
        scheduledDatesByEmployee.set(employeeKey, dates);
      }
    }
    for (const [employeeKey, dates] of scheduledDatesByEmployee) {
      const summary = getSummary(employeeKey);
      summary.scheduledDays = dates.size;
      for (const date of dates) {
        if (isOnApprovedLeave(employeeKey, date)) {
          summary.leaveExcusedDays += 1;
          continue;
        }
        const statuses = attendanceStatusesByEmployeeDate.get(`${employeeKey}|${date}`);
        if (!statuses || ![...statuses].some(status => status === "present" || status === "late")) {
          summary.missingAttendanceDays += 1;
        }
      }
    }
    return summaries;
  }, [attendanceRecords, approvedLeaves, employeeIdentityIndex, month, shifts, timesheetRecords]);

  const canonicalEmployeeKey = (value: unknown) => {
    const key = String(value ?? "").trim();
    return employeeIdentityIndex.byId.get(key.toLowerCase()) ?? key;
  };
  const getHrSummary = (employeeId: unknown) =>
    hrSummaryByEmployee.get(canonicalEmployeeKey(employeeId)) ?? emptyPayrollHrSummary();
  const getHrWarnings = (employeeId: unknown) => payrollHrWarnings(getHrSummary(employeeId));

  const activeEmployees = (employees as any[]).filter(employee =>
    String(employee.status ?? "").toLowerCase() === "active" &&
    payrollEmployeeKey(employee) &&
    (includeSyntheticDemo || !employee.isDemo),
  );
  const generationBranches = [...new Set(activeEmployees.map(employee => String(employee.branch ?? "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const selectedBranchEmployees = activeEmployees.filter(employee =>
    generateBranch === "all" || String(employee.branch ?? "") === generateBranch,
  );
  const existingPayrollEmployeeKeys = new Set(monthRows.map(entry => canonicalEmployeeKey(entry.employeeId)));
  const alreadyGeneratedCount = selectedBranchEmployees.filter(employee =>
    existingPayrollEmployeeKeys.has(canonicalEmployeeKey(payrollEmployeeKey(employee))),
  ).length;
  const missingSalaryCount = selectedBranchEmployees.filter(employee =>
    !existingPayrollEmployeeKeys.has(canonicalEmployeeKey(payrollEmployeeKey(employee))) && payrollBasicSalary(employee) <= 0,
  ).length;
  const generationCandidates = selectedBranchEmployees.filter(employee =>
    !existingPayrollEmployeeKeys.has(canonicalEmployeeKey(payrollEmployeeKey(employee))) && payrollBasicSalary(employee) > 0,
  );
  const generationReviewCount = generationCandidates.filter(employee =>
    getHrWarnings(payrollEmployeeKey(employee)).length > 0,
  ).length;

  const statusMutation = useMutation({
    mutationFn: ({ id, status, hrReviewConfirmed, includeDemo }: { id: string; status: string; hrReviewConfirmed: boolean; includeDemo: boolean }) =>
      api.payroll.updateStatus(id, status, hrReviewConfirmed, includeDemo),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payroll"] }),
    onError: (e: any) => toast({
      title: String(e.message ?? "").toLowerCase().includes("mapping")
        ? "Payroll approval blocked"
        : "Payroll approval failed",
      description: e.message,
      variant: "destructive",
    }),
  });
  const paymentOptionsQuery = useQuery({
    queryKey: ["payroll-payment-options", paymentEntry?.id],
    queryFn: () => api.payroll.paymentOptions(paymentEntry!.id, includeSyntheticDemo),
    enabled: !!paymentEntry,
  });
  const paymentMutation = useMutation({
    mutationFn: () => api.payroll.recordPayment(paymentEntry!.id, {
      bankAccountId, paymentDate, reference: paymentReference, includeDemo: includeSyntheticDemo,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["payroll"] });
      queryClient.invalidateQueries({ queryKey: ["general-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["finance-account-mappings"] });
      setPaymentEntry(null);
      setBankAccountId("");
      setPaymentReference("");
      toast({ title: "Payment journal posted", description: "Payroll is marked paid and the mapped bank account is credited. No bank transfer was sent." });
    },
    onError: (e: any) => toast({ title: "Payment not recorded", description: e.message, variant: "destructive" }),
  });

  const filtered = monthRows.filter(e => {
    const q = search.toLowerCase();
    const matchQ = e.name.toLowerCase().includes(q) || (e.employeeId ?? "").toLowerCase().includes(q) || e.department.toLowerCase().includes(q);
    return matchQ && (!statusFilter || e.status === statusFilter);
  });

  const totalGross = monthRows.reduce((s, e) => s + Number(e.basicSalary) + Number(e.allowances) + Number(e.overtime), 0);
  const totalDeductions = monthRows.reduce((s, e) => s + Number(e.deductions) + Number(e.socialInsurance), 0);
  const totalNet   = monthRows.reduce((s, e) => s + netPay(e), 0);

  const approveAll = async () => {
    const drafts = monthRows.filter(e => e.status === "Draft");
    const readyDrafts = drafts.filter(entry => getHrWarnings(entry.employeeId).length === 0);
    const hrReviewCount = drafts.length - readyDrafts.length;
    if (!readyDrafts.length) {
      toast({
        title: "HR review required",
        description: hrReviewCount
          ? `${hrReviewCount} draft(s) have schedule, attendance, approved-leave, or timesheet exceptions. Open each draft, review the checks, then approve it individually.`
          : "There are no draft payroll entries to approve.",
      });
      return;
    }
    const settled = await Promise.allSettled(readyDrafts.map(entry =>
      statusMutation.mutateAsync({ id: entry.id, status: "Approved", hrReviewConfirmed: true, includeDemo: includeSyntheticDemo }),
    ));
    const results = settled.flatMap(result => result.status === "fulfilled" ? [result.value as any] : []);
    const failures = settled.length - results.length;
    const needsReview = results.filter((entry: any) => entry.financePostingStatus !== "Posted").length;
    toast({
      title: "Ready payroll drafts processed",
      description: needsReview
        ? `${results.length - needsReview} posted to Finance; ${needsReview} need account-mapping review${hrReviewCount ? `; ${hrReviewCount} HR-check draft(s) were left for individual review` : ""}${failures ? `; ${failures} failed` : ""}.`
        : `${results.length} entries approved${hrReviewCount ? `; ${hrReviewCount} HR-check draft(s) were left for individual review` : ""}${failures ? `; ${failures} failed` : ""}.`,
    });
  };

  const generateDraftPayroll = async () => {
    if (!hrChecksReady || !generationCandidates.length || generationPending) return;
    setGenerationPending(true);
    let created = 0;
    let skipped = 0;
    const failures: string[] = [];
    for (let index = 0; index < generationCandidates.length; index += 1) {
      const employee = generationCandidates[index];
      setGenerationProgress(`Creating draft ${index + 1} of ${generationCandidates.length}…`);
      try {
        await api.payroll.create({
          employeeId: payrollEmployeeKey(employee),
          period: month,
          allowances: 0,
          overtime: 0,
          deductions: 0,
          socialInsurance: 0,
          includeDemo: includeSyntheticDemo,
        });
        created += 1;
      } catch (error) {
        const message = (error as Error).message || "Could not create payroll draft.";
        if (message.toLowerCase().includes("already exists")) skipped += 1;
        else failures.push(`${employee.name ?? employee.fullName}: ${message}`);
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["payroll"] });
    setGenerationPending(false);
    setGenerationProgress("");
    toast({
      title: failures.length ? "Payroll drafts partly created" : "Payroll drafts created",
      description: `${created} created${skipped ? `, ${skipped} already existed` : ""}${failures.length ? `, ${failures.length} failed. ${failures[0]}` : ""}. All use the employee's fixed monthly basic salary; no attendance or timesheet hours were added or deducted.`,
      variant: failures.length ? "destructive" : "default",
    });
    if (!failures.length) setGenerateOpen(false);
  };

  const approveViewedEntry = async () => {
    if (!viewEntry || !reviewConfirmed || !hrChecksReady) return;
    try {
      const result: any = await statusMutation.mutateAsync({
        id: viewEntry.id,
        status: "Approved",
        hrReviewConfirmed: true,
        includeDemo: includeSyntheticDemo,
      });
      toast({
        title: result.financePostingStatus === "Posted" ? "Payroll approved and posted" : "Payroll approved; Finance needs review",
        description: result.financePostingStatus === "Posted"
          ? "The fixed monthly salary was posted to the mapped payroll expense and payroll payable."
          : result.financePostingReason || "Configure the branch's payroll expense and payroll payable mappings before approval.",
      });
      setViewEntry(null);
      setReviewConfirmed(false);
    } catch {
      // The mutation displays its error toast.
    }
  };

  const exportPayrollCsv = () => {
    const rows = [
      ["Employee ID", "Employee", "Department", "Branch", "Period", "Basic Salary (BHD)", "Allowances (BHD)", "Overtime (BHD)", "Deductions (BHD)", "Social Insurance (BHD)", "Net Pay (BHD)", "Status"],
      ...monthRows.map(e => [
        e.employeeId, e.name, e.department, e.branch, e.period,
        e.basicSalary, e.allowances, e.overtime, e.deductions, e.socialInsurance, netPay(e), e.status,
      ]),
    ];
    const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `payroll-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payroll</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Review payroll, post approved amounts, and record payments against mapped bank accounts.</p>
        </div>
        <div className="flex gap-2 items-center">
          <Input aria-label="Payroll period" type="month" value={month} onChange={e => setMonthSelection(e.target.value)} className="w-auto min-w-[155px] rounded-xl" />
          <Button className="rounded-xl gap-2" onClick={() => setGenerateOpen(true)} disabled={!hrChecksReady}>
            <Plus className="w-4 h-4" /> Generate Drafts
          </Button>
          <Button variant="outline" className="rounded-xl gap-2" onClick={approveAll} disabled={!monthRows.some(e => e.status === "Draft") || statusMutation.isPending || !hrChecksReady}>
            <Users className="w-4 h-4" /> Approve Ready Drafts
          </Button>
          <Button variant="outline" className="rounded-xl gap-2" onClick={exportPayrollCsv} disabled={!monthRows.length}>
            <Download className="w-4 h-4" /> Export Payroll CSV
          </Button>
        </div>
      </div>
      {canOptIntoDemoPayroll && (
        <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <input
            type="checkbox"
            checked={includeSyntheticDemo}
            onChange={event => setIncludeSyntheticDemo(event.target.checked)}
            className="mt-1"
          />
          <span>
            <strong>Include synthetic demo records</strong>
            <span className="block text-xs text-amber-800">Demo payroll will appear in totals and exports, and can be generated or processed. Leave unchecked for real payroll.</span>
          </span>
        </label>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Employees</p>
          <p className="text-2xl font-bold mt-1">{monthRows.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60">
          <p className="text-sm text-muted-foreground">Gross Payroll</p>
          <p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalGross)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20 border-red-200/60">
          <p className="text-sm text-muted-foreground">Deductions (incl. SIO)</p>
          <p className="text-xl font-bold text-red-700 dark:text-red-400 mt-1">{fmtBHD(totalDeductions)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60">
          <p className="text-sm text-muted-foreground">Net Payable</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalNet)}</p>
        </Card>
      </div>

      {!hrChecksReady && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {employeesQuery.isError || attendanceQuery.isError || timesheetsQuery.isError || shiftsQuery.isError || approvedLeavesQuery.isError
            ? "Employee, shift, attendance, approved-leave, or timesheet checks could not be loaded. Payroll generation and approval are paused until all checks are available."
            : "Loading employee, shift, attendance, approved-leave, and timesheet checks…"}
        </div>
      )}

      {/* Search + filter */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search employees…" className="pl-9 rounded-xl" />
        </div>
        {([null, "Draft", "Approved", "Paid"] as (PayrollStatus | null)[]).map(s => (
          <button
            key={s ?? "all"}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}
          >
            {s ?? "All"} ({s ? monthRows.filter(e => e.status === s).length : monthRows.length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 bg-muted/40 border-b border-border text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Employee</span><span>Dept</span><span className="text-right">Basic</span>
          <span className="text-right">Allow.</span><span className="text-right">OT</span>
          <span className="text-right text-red-700">Deduct.</span><span className="text-right text-amber-700">SIO</span>
          <span className="text-right text-emerald-700">Net Pay</span><span>Status</span>
        </div>
        <div className="divide-y divide-border/50">
          {filtered.map(e => (
            <div
              key={e.id}
              onClick={() => { setReviewConfirmed(false); setViewEntry(e); }}
              className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 items-center hover:bg-muted/10 transition-colors cursor-pointer"
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{e.name} {e.isDemo && <Badge variant="outline" className="ml-1 border-amber-300 bg-amber-50 text-[9px] text-amber-800">Synthetic demo</Badge>}</p>
                <p className="text-xs text-muted-foreground">{e.employeeId} · {e.branch}</p>
                {hrChecksReady && (() => {
                  const summary = getHrSummary(e.employeeId);
                  const warnings = payrollHrWarnings(summary);
                  return (
                    <p className={`mt-1 text-[10px] ${warnings.length ? "text-amber-700" : "text-emerald-700"}`}>
                      {warnings.length ? "Review HR checks" : "HR checks recorded"} · Sched {summary.scheduledDays}d · Att {summary.attendanceRecords} · TS {summary.approvedTimesheetHours.toFixed(1)}h
                    </p>
                  );
                })()}
              </div>
              <span className="text-xs text-muted-foreground">{e.department}</span>
              <span className="text-sm font-mono text-right">{fmtBHD(e.basicSalary)}</span>
              <span className="text-sm font-mono text-right">{fmtBHD(e.allowances)}</span>
              <span className="text-sm font-mono text-right">{e.overtime > 0 ? fmtBHD(e.overtime) : "—"}</span>
              <span className="text-sm font-mono text-right text-red-600">{e.deductions > 0 ? `(${fmtBHD(e.deductions)})` : "—"}</span>
              <span className="text-sm font-mono text-right text-amber-600">{fmtBHD(e.socialInsurance)}</span>
              <span className="text-sm font-mono text-right font-bold text-emerald-700">{fmtBHD(netPay(e))}</span>
              <div className="space-y-1">
                <Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
                {e.status !== "Draft" && (e as any).financePostingStatus !== "Posted" && (
                  <p className="max-w-[120px] text-[10px] leading-tight text-amber-700">Finance review required</p>
                )}
              </div>
            </div>
          ))}
          {/* Mobile */}
          {filtered.map(e => (
            <div key={`m-${e.id}`} onClick={() => { setReviewConfirmed(false); setViewEntry(e); }} className="md:hidden px-4 py-3 space-y-1.5 cursor-pointer active:bg-muted/30">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-semibold">{e.name} {e.isDemo && <Badge variant="outline" className="ml-1 border-amber-300 bg-amber-50 text-[9px] text-amber-800">Synthetic demo</Badge>}</p>
                  <p className="text-xs text-muted-foreground">{e.employeeId} · {e.department}</p>
                  {hrChecksReady && (() => {
                    const summary = getHrSummary(e.employeeId);
                    const warnings = payrollHrWarnings(summary);
                    return (
                      <p className={`mt-1 text-[10px] ${warnings.length ? "text-amber-700" : "text-emerald-700"}`}>
                      {warnings.length ? "Review HR checks" : "HR checks recorded"} · Sched {summary.scheduledDays}d · Leave {summary.leaveExcusedDays}d excused · TS {summary.approvedTimesheetHours.toFixed(1)}h
                      </p>
                    );
                  })()}
                </div>
                <div className="text-right">
                  <Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
                  {e.status !== "Draft" && (e as any).financePostingStatus !== "Posted" && (
                    <p className="mt-1 text-[10px] leading-tight text-amber-700">Finance review</p>
                  )}
                </div>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Net Pay</span>
                <span className="font-bold text-emerald-700">{fmtBHD(netPay(e))}</span>
              </div>
            </div>
          ))}
        </div>
        {/* Totals */}
        <div className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 bg-muted/30 border-t-2 border-border font-bold text-sm">
          <span className="col-span-2 text-primary">TOTAL</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, e) => s + e.basicSalary, 0))}</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, e) => s + e.allowances, 0))}</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, e) => s + e.overtime, 0))}</span>
          <span className="text-right font-mono text-red-600">{fmtBHD(filtered.reduce((s, e) => s + e.deductions, 0))}</span>
          <span className="text-right font-mono text-amber-600">{fmtBHD(filtered.reduce((s, e) => s + e.socialInsurance, 0))}</span>
          <span className="text-right font-mono text-emerald-700">{fmtBHD(filtered.reduce((s, e) => s + netPay(e), 0))}</span>
          <span />
        </div>
      </Card>

      <Dialog open={generateOpen} onOpenChange={open => !generationPending && setGenerateOpen(open)}>
        <DialogContent className="sm:max-w-[760px] rounded-2xl">
          <DialogHeader>
            <DialogTitle>Generate monthly payroll drafts</DialogTitle>
            <DialogDescription>
              Drafts use each active employee’s current basic salary from Employee Management. Scheduled shifts, approved leave, attendance, and timesheets are review checks only.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium">
              Payroll month
              <Input type="month" value={month} onChange={event => setMonthSelection(event.target.value)} />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Branch / outlet
              <select
                value={generateBranch}
                onChange={event => setGenerateBranch(event.target.value)}
                className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm"
              >
                <option value="all">All accessible branches</option>
                {generationBranches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "New drafts", value: generationCandidates.length },
              { label: "Already generated", value: alreadyGeneratedCount },
              { label: "Missing salary", value: missingSalaryCount },
              { label: "Need HR review", value: generationReviewCount },
            ].map(item => (
              <div key={item.label} className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2">
                <p className="text-[11px] text-muted-foreground">{item.label}</p>
                <p className="text-lg font-semibold">{item.value}</p>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
            Salary is not reduced for absences and attendance hours are not converted into overtime. Review any flagged HR records before approving the payroll draft.
          </div>
          {!hrChecksReady ? (
            <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              {employeesQuery.isError || attendanceQuery.isError || timesheetsQuery.isError || shiftsQuery.isError || approvedLeavesQuery.isError
                ? "Employee, shift, attendance, approved-leave, or timesheet data failed to load. Draft generation is paused."
                : "Loading employee, shift, attendance, approved-leave, and timesheet checks…"}
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-xl border border-border/70">
              {generationCandidates.length ? (
                <div className="divide-y divide-border/60">
                  {generationCandidates.map(employee => {
                    const key = payrollEmployeeKey(employee);
                    const summary = getHrSummary(key);
                    const warnings = payrollHrWarnings(summary);
                    return (
                      <div key={key} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{employee.name ?? employee.fullName} {employee.isDemo && <Badge variant="outline" className="ml-1 border-amber-300 bg-amber-50 text-[9px] text-amber-800">Synthetic demo</Badge>}</p>
                          <p className="truncate text-xs text-muted-foreground">{key} · {employee.branch} · {employee.department ?? employee.jobTitle ?? "—"}</p>
                          <p className={`mt-0.5 text-[11px] ${warnings.length ? "text-amber-700" : "text-emerald-700"}`}>
                            {warnings.length ? `${warnings.length} HR check warning(s)` : "HR checks recorded"} · Scheduled {summary.scheduledDays}d · Leave {summary.leaveExcusedDays}d excused · Attendance {summary.attendanceRecords}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold">{fmtBHD(payrollBasicSalary(employee))}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                  No employees need a new payroll draft for this branch and month. Existing drafts are not duplicated; employees without a basic salary are excluded.
                </p>
              )}
            </div>
          )}
          {generationPending && <p role="status" className="text-sm text-muted-foreground">{generationProgress}</p>}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setGenerateOpen(false)} disabled={generationPending}>Cancel</Button>
            <Button onClick={generateDraftPayroll} disabled={!hrChecksReady || !generationCandidates.length || generationPending}>
              {generationPending ? "Creating drafts…" : `Create ${generationCandidates.length} Draft${generationCandidates.length === 1 ? "" : "s"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={!!viewEntry} onOpenChange={open => {
        if (!open) {
          setViewEntry(null);
          setReviewConfirmed(false);
        }
      }}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl">
          {viewEntry && (
            <>
              <DialogHeader>
                <DialogTitle>{viewEntry.name} {viewEntry.isDemo && <Badge variant="outline" className="ml-1 align-middle border-amber-300 bg-amber-50 text-[10px] text-amber-800">Synthetic demo</Badge>}</DialogTitle>
                <DialogDescription>{viewEntry.employeeId} · {viewEntry.department} · {viewEntry.branch} · {viewEntry.period}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-3 text-sm py-2">
                {[
                  { label: "Basic Salary",    value: fmtBHD(viewEntry.basicSalary)    },
                  { label: "Allowances",      value: fmtBHD(viewEntry.allowances)     },
                  { label: "Overtime",        value: fmtBHD(viewEntry.overtime)       },
                  { label: "Deductions",      value: `(${fmtBHD(viewEntry.deductions)})` },
                  { label: "Social Insurance",value: `(${fmtBHD(viewEntry.socialInsurance)})` },
                  { label: "Net Pay",         value: fmtBHD(netPay(viewEntry))        },
                ].map(f => (
                  <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                    <p className="text-xs text-muted-foreground">{f.label}</p>
                    <p className={`font-bold mt-0.5 ${f.label === "Net Pay" ? "text-emerald-700 text-base" : ""}`}>{f.value}</p>
                  </div>
                ))}
              </div>
              <section className="rounded-xl border border-border/70 bg-muted/20 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">Schedule, leave, attendance & timesheet checks</h3>
                  {hrChecksReady ? (
                    <Badge variant="outline" className={payrollHrWarnings(getHrSummary(viewEntry.employeeId)).length
                      ? "border-amber-300 bg-amber-50 text-amber-800"
                      : "border-emerald-300 bg-emerald-50 text-emerald-800"}>
                      {payrollHrWarnings(getHrSummary(viewEntry.employeeId)).length ? "Review" : "Recorded"}
                    </Badge>
                  ) : <Badge variant="outline">Unavailable</Badge>}
                </div>
                {hrChecksReady ? (() => {
                  const summary = getHrSummary(viewEntry.employeeId);
                  const warnings = payrollHrWarnings(summary);
                  return (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-background px-3 py-2">
                          <p className="text-muted-foreground">Attendance this month</p>
                          <p className="mt-1 font-semibold">{summary.attendanceRecords} records · {summary.attendanceHours.toFixed(1)}h</p>
                          <p className="text-muted-foreground">Present {summary.presentDays} · Late {summary.lateDays} · Absent {summary.absentDays} · Holiday {summary.holidayDays}</p>
                        </div>
                        <div className="rounded-lg bg-background px-3 py-2">
                          <p className="text-muted-foreground">Shift and approved-leave review</p>
                          <p className="mt-1 font-semibold">{summary.scheduledDays} scheduled · {summary.leaveExcusedDays} leave-excused</p>
                          <p className="text-muted-foreground">{summary.approvedLeaveDays} approved leave day(s) · {summary.missingAttendanceDays} scheduled day(s) needing attendance review</p>
                          {summary.leaveAttendanceConflicts > 0 && (
                            <p className="mt-1 text-amber-700">{summary.leaveAttendanceConflicts} attendance/leave overlap(s)</p>
                          )}
                        </div>
                        <div className="rounded-lg bg-background px-3 py-2">
                          <p className="text-muted-foreground">Timesheets this month</p>
                          <p className="mt-1 font-semibold">{summary.approvedTimesheets} approved · {summary.approvedTimesheetHours.toFixed(1)}h</p>
                          <p className="text-muted-foreground">Not approved {summary.pendingTimesheets} · Rejected {summary.rejectedTimesheets}</p>
                        </div>
                      </div>
                      {warnings.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          <p className="font-semibold flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5" /> Review before approving</p>
                          <ul className="mt-1 list-disc pl-5">{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
                        </div>
                      )}
                      {warnings.length === 0 && (
                        <p className="flex items-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> No schedule, attendance, approved-leave, or timesheet exceptions were found in the loaded records.</p>
                      )}
                    </>
                  );
                })() : (
                  <p className="text-xs text-amber-800">The HR check data could not be loaded. Approval is paused until it is available.</p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Approved leave excuses a scheduled day in this review; it does not create an attendance record. Monthly basic salary stays fixed. Attendance and timesheets do not create automatic deductions or overtime.
                </p>
              </section>
              {viewEntry.status === "Draft" && (
                <label className="flex items-start gap-2 rounded-xl border border-border px-3 py-3 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reviewConfirmed}
                    onChange={event => setReviewConfirmed(event.target.checked)}
                    disabled={!hrChecksReady}
                    className="mt-1"
                  />
                  <span>I reviewed this employee’s shift, leave, attendance, and timesheet checks and confirm the fixed monthly salary is correct.</span>
                </label>
              )}
              {viewEntry.status === "Approved" && (viewEntry as any).financePostingStatus !== "Posted" && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Approved, but Finance posting needs review: {(viewEntry as any).financePostingReason || "Check this branch’s payroll expense and payroll payable mappings."}
                </p>
              )}
              <DialogFooter className="gap-2 border-t pt-4">
                <Button variant="outline" onClick={() => setViewEntry(null)} className="rounded-xl">Close</Button>
                {viewEntry.status === "Draft" && (
                  <Button
                    onClick={approveViewedEntry}
                    disabled={!reviewConfirmed || !hrChecksReady || statusMutation.isPending}
                    className="rounded-xl"
                  >
                    {statusMutation.isPending ? "Approving…" : "Approve Payroll"}
                  </Button>
                )}
                {viewEntry.status === "Approved" && (
                  <Button onClick={() => {
                    setPaymentDate(todayIso());
                    setPaymentEntry(viewEntry);
                    setViewEntry(null);
                  }} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white">
                    <CreditCard className="w-4 h-4 mr-2" /> Record Bank Payment
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!paymentEntry} onOpenChange={open => !open && setPaymentEntry(null)}>
        <DialogContent className="sm:max-w-[520px] rounded-2xl">
          {paymentEntry && (
            <>
              <DialogHeader>
                <DialogTitle>Record payroll payment</DialogTitle>
                <DialogDescription>
                  {paymentEntry.name} · {paymentEntry.branch} · {paymentEntry.period}
                  <br />This posts a journal entry; it does not send money or initiate a bank/WPS transfer.
                </DialogDescription>
              </DialogHeader>
              {paymentOptionsQuery.isLoading ? (
                <p className="py-4 text-sm text-muted-foreground">Loading mapped bank accounts…</p>
              ) : paymentOptionsQuery.isError ? (
                <p role="alert" className="py-4 text-sm text-destructive">
                  {(paymentOptionsQuery.error as Error).message}
                </p>
              ) : (
                <div className="space-y-4 py-2">
                  <div className="rounded-xl bg-muted/30 p-3 text-sm">
                    <span className="text-muted-foreground">Net payment</span>
                    <strong className="float-right">{fmtBHD(paymentOptionsQuery.data?.amount ?? netPay(paymentEntry))}</strong>
                  </div>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Bank account
                    <SearchableSelect
                      value={bankAccountId}
                      onValueChange={setBankAccountId}
                      options={[
                        { value: "", label: "Select a mapped bank account" },
                        ...(paymentOptionsQuery.data?.banks ?? []).map((bank: any) => ({
                          value: String(bank.id),
                          label: `${bank.code} — ${bank.name}${bank.bankName ? ` (${bank.bankName})` : ""}`,
                          searchText: `${bank.code} ${bank.name} ${bank.bankName ?? ""}`,
                        })),
                      ]}
                      placeholder="Select a mapped bank account"
                      searchPlaceholder="Search bank account code or name…"
                      className="h-10 rounded-xl text-left"
                      aria-label="Bank account"
                    />
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Payment date
                    <Input type="date" value={paymentDate} onChange={event => setPaymentDate(event.target.value)} />
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Reference (optional)
                    <Input value={paymentReference} onChange={event => setPaymentReference(event.target.value)} maxLength={120} placeholder="Bank or internal reference" />
                  </label>
                  {!paymentOptionsQuery.data?.banks.length && (
                    <p className="text-sm text-amber-700">No bank account is mapped for this outlet. Configure the branch mapping in Chart of Accounts first.</p>
                  )}
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setPaymentEntry(null)}>Cancel</Button>
                <Button
                  onClick={() => paymentMutation.mutate()}
                  disabled={!bankAccountId || !paymentDate || !paymentOptionsQuery.data?.banks.length || paymentMutation.isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {paymentMutation.isPending ? "Posting…" : "Post Payment Journal"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
