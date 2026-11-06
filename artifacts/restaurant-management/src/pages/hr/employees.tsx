import { useEffect, useState } from "react";
import { Search, Plus, Edit2, Eye, Users, Download, CheckCircle2, XCircle, Undo2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { fmtBHD, type Employee } from "@/data/shared-data";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { employeeImportDefinition } from "@/lib/excel-import-master-data";
import { averageEmployeeSalary } from "@/lib/hr-metrics";
import { buildEmployeeExportRows } from "@/lib/employee-export";
import { EmployeeMasterForm } from "./employee-master-form";
import { employeeDocumentsForForm, employeeSalaryComponents, serializeEmployeeHrDetails } from "@/lib/employee-master";
import * as XLSX from "xlsx";

const STATUS_COLORS: Record<Employee["status"], string> = {
  Active:   "bg-emerald-100 text-emerald-700 border-emerald-200",
  Inactive: "bg-slate-100 text-slate-600 border-slate-200",
  "On Leave": "bg-amber-100 text-amber-700 border-amber-200",
};

type EmployeeChangeRequest = {
  id: string;
  employeeId: string;
  employeeNo: string;
  action: "Create" | "Edit";
  branch: string;
  name: string;
  status: "Pending" | "Approved" | "Rejected" | "Returned";
  submittedBy: string;
  submittedById: string;
  submittedAt: string;
  decidedBy?: string | null;
  comment?: string;
  currentData: Record<string, any>;
  proposedData: Record<string, any>;
  canReview: boolean;
  canResubmit: boolean;
};

const EMPLOYEE_REVIEW_FIELDS: [string, string][] = [
  ["Staff name", "fullName"], ["Staff number", "empId"], ["CPR number", "cprNumber"],
  ["Nationality", "nationality"], ["Department", "department"], ["Branch", "branch"],
  ["Manager", "manager"], ["Job title", "jobTitle"], ["Date of joining", "dateOfJoining"],
  ["Employment status", "status"], ["Basic salary (BHD)", "basicSalary"],
  ["Employment type", "employmentType"], ["Phone", "phone"], ["Email", "email"],
];

function reviewValue(value: unknown, key: string) {
  if (value == null || value === "") return "—";
  if (key === "basicSalary" && Number.isFinite(Number(value))) return fmtBHD(Number(value));
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function isIsoCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export default function Employees() {
  const { toast }   = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]           = useState("");
  const [deptFilter, setDeptFilter]   = useState<string | null>(null);
  const [createOpen, setCreateOpen]   = useState(false);
  const [editEmp, setEditEmp]         = useState<Employee | null>(null);
  const [viewEmp, setViewEmp]         = useState<Employee | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [showApprovals, setShowApprovals] = useState(false);
  const [reviewRequest, setReviewRequest] = useState<EmployeeChangeRequest | null>(null);
  const [reviewComment, setReviewComment] = useState("");
  const [resubmitChange, setResubmitChange] = useState<EmployeeChangeRequest | null>(null);
  const [form, setForm] = useState<Partial<Employee>>({
    department: "Store Operations", branch: "Hoora", position: "Chef",
    employmentType: "Full-time", status: "Active", nationality: "Indian",
  });

  const { data: employees = [], isLoading: employeesLoading } = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });
  const { data: changeRequests = [], isLoading: changesLoading } = useQuery<EmployeeChangeRequest[]>({
    queryKey: ["employee-changes"],
    queryFn: api.employeeChanges.list,
  });
  useEffect(() => {
    const reviewId = new URLSearchParams(window.location.search).get("review");
    if (!reviewId) return;
    const request = changeRequests.find(item => item.id === reviewId);
    if (!request) return;
    setShowApprovals(true);
    setReviewRequest(request);
    window.history.replaceState({}, "", window.location.pathname);
  }, [changeRequests]);

  const saveMutation = useMutation({
    mutationFn: (data: Partial<Employee>) => resubmitChange
      ? api.employeeChanges.resubmit(resubmitChange.id, data)
      : editEmp ? api.employees.update(editEmp.id, data) : api.employees.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["employee-changes"] });
      const employeeName = String(form.name ?? form.fullName ?? saved.name ?? "Employee");
      toast({
        title: resubmitChange ? "Employee change resubmitted" : "Submitted for approval",
        description: `${employeeName} will not become active or change in the employee master until a separate HR reviewer approves it.`,
      });
      setCreateOpen(false);
      setEditEmp(null);
      setResubmitChange(null);
      setFormErrors({});
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const decisionMutation = useMutation({
    mutationFn: ({ id, status, comment }: { id: string; status: "Approved" | "Returned" | "Rejected"; comment: string }) =>
      api.employeeChanges.decide(id, status, comment),
    onSuccess: (_result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["employee-changes"] });
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      toast({ title: `Employee change ${variables.status.toLowerCase()}` });
      setReviewRequest(null);
      setReviewComment("");
    },
    onError: (error: Error) => toast({ title: "Approval failed", description: error.message, variant: "destructive" }),
  });

  const filtered = (employees as Employee[]).filter(e => {
    const q = search.toLowerCase();
    const matchQ =
      (e.name ?? "").toLowerCase().includes(q) ||
      (e.employeeId ?? "").toLowerCase().includes(q) ||
      e.department.toLowerCase().includes(q) ||
      (e.position ?? "").toLowerCase().includes(q);
    return matchQ && (!deptFilter || e.department === deptFilter);
  });

  const departments = [...new Set((employees as Employee[]).map(e => e.department))];
  const avgSalary = averageEmployeeSalary(employees as Employee[]);
  const hasSavedHrDetails = Boolean(viewEmp && Object.keys(viewEmp.hrDetails ?? {}).length);
  const viewSalaryComponents = viewEmp && hasSavedHrDetails
    ? employeeSalaryComponents(viewEmp.hrDetails, Number(viewEmp.basicSalary ?? 0))
    : [];

  const openCreate = () => {
    setForm({ department: "Store Operations", branch: "Hoora", position: "Chef", employmentType: "Full-time", status: "Active", nationality: "Indian" });
    setFormErrors({});
    setEditEmp(null);
    setResubmitChange(null);
    setCreateOpen(true);
  };
  const openEdit = (emp: Employee, ev: React.MouseEvent) => {
    ev.stopPropagation();
    if (emp.approvalStatus === "Pending" || emp.approvalStatus === "Returned") return;
    setForm({ ...emp });
    setFormErrors({});
    setResubmitChange(null);
    setEditEmp(emp);
  };
  const openResubmit = (request: EmployeeChangeRequest) => {
    const employee = (employees as Employee[]).find(row => row.id === request.employeeId);
    if (!employee) {
      toast({ title: "Employee not available", description: "Reload the employee list and try again.", variant: "destructive" });
      return;
    }
    const proposed = request.proposedData;
    setEditEmp(employee);
    setResubmitChange(request);
    setForm({
      ...employee,
      ...proposed,
      name: proposed.fullName,
      fullName: proposed.fullName,
      employeeId: proposed.empId ?? employee.employeeId,
      empId: proposed.empId ?? employee.empId,
      position: proposed.jobTitle,
      jobTitle: proposed.jobTitle,
      joinDate: proposed.dateOfJoining,
      dateOfJoining: proposed.dateOfJoining,
      hrDetails: proposed.hrDetails ?? {},
    });
    setFormErrors({});
    setShowApprovals(false);
    setCreateOpen(true);
  };
  const handleSave = () => {
    const name = String(form.name ?? form.fullName ?? "").trim();
    const position = String(form.position ?? form.jobTitle ?? "").trim();
    const cprNumber = String(form.cprNumber ?? "").trim();
    const email = String(form.email ?? "").trim();
    const dateOfJoining = String(form.dateOfJoining ?? form.joinDate ?? "").trim();
    const basicSalaryInput = Number(form.basicSalary ?? 0);
    const documents = employeeDocumentsForForm(form.hrDetails, form);
    const nextErrors: Record<string, string> = {};
    if (name.length < 2 || name.length > 160) nextErrors.name = "Enter a staff name between 2 and 160 characters.";
    if (!position) nextErrors.position = "Select a job title.";
    if (!form.department) nextErrors.department = "Select a department.";
    if (!form.branch) nextErrors.branch = "Select an outlet.";
    if (String(form.nationality ?? "").trim().length < 2) nextErrors.nationality = "Select a nationality.";
    if (!cprNumber || cprNumber.length > 80) nextErrors.cprNumber = "Enter a CPR number (maximum 80 characters).";
    if (!isIsoCalendarDate(dateOfJoining)) {
      nextErrors.dateOfJoining = "Enter a valid date of joining.";
    }
    if (!Number.isFinite(basicSalaryInput) || basicSalaryInput < 0 || basicSalaryInput > 999_999_999.999 ||
        Math.round(basicSalaryInput * 1000) / 1000 !== basicSalaryInput) {
      nextErrors.basicSalary = "Enter a non-negative salary with at most three decimal places.";
    }
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      nextErrors.email = "Enter a valid email address.";
    }
    const birthDate = String(form.hrDetails?.dateOfBirth ?? "");
    const startDate = String(form.hrDetails?.startDate ?? "");
    const probationDate = String(form.hrDetails?.probationConfirmedDate ?? "");
    if (birthDate && birthDate > new Date().toISOString().slice(0, 10)) nextErrors.dateOfBirth = "Date of birth cannot be in the future.";
    if (birthDate && !isIsoCalendarDate(birthDate)) nextErrors.dateOfBirth = "Enter a valid date of birth.";
    if (startDate && !isIsoCalendarDate(startDate)) nextErrors.startDate = "Enter a valid start date.";
    if (probationDate && !isIsoCalendarDate(probationDate)) nextErrors.probationConfirmedDate = "Enter a valid confirmation date.";
    if (form.hrDetails?.probationConfirmed && !form.hrDetails?.probationConfirmedDate) {
      nextErrors.probationConfirmedDate = "Enter the confirmation date.";
    }
    if (form.hrDetails?.leftEmployee && form.status !== "Inactive") {
      nextErrors.status = "A former employee must have Inactive status.";
    }
    const salaryComponents = form.hrDetails?.salaryComponents ?? [];
    if (salaryComponents.some(row =>
      !row.name.trim() || !Number.isFinite(Number(row.openingAmount)) || Number(row.openingAmount) < 0 ||
      !Number.isFinite(Number(row.currentAmount)) || Number(row.currentAmount) < 0,
    )) {
      nextErrors.basicSalary = nextErrors.basicSalary ?? "Complete each salary row with a name and non-negative amounts.";
    }
    const detailValues = [
      ["workingHoursPerDay", form.hrDetails?.workingHoursPerDay, 24],
      ["probationMonths", form.hrDetails?.probationMonths, 60],
      ["onCostPercent", form.hrDetails?.onCostPercent, 1000],
      ["internalCost", form.hrDetails?.internalCost, 1_000_000_000_000],
    ] as const;
    if (detailValues.some(([, value, max]) => value != null && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > max))) {
      nextErrors.hrDetails = "HR hours, probation, and cost values must be within their allowed non-negative ranges.";
    }
    if (documents.some(document =>
      (document.cutoffIssueDate && !isIsoCalendarDate(document.cutoffIssueDate)) ||
      (document.cutoffExpiryDate && !isIsoCalendarDate(document.cutoffExpiryDate)) ||
      (document.currentIssueDate && !isIsoCalendarDate(document.currentIssueDate)) ||
      (document.currentExpiryDate && !isIsoCalendarDate(document.currentExpiryDate)) ||
      (document.cutoffIssueDate && document.cutoffExpiryDate && document.cutoffExpiryDate < document.cutoffIssueDate) ||
      (document.currentIssueDate && document.currentExpiryDate && document.currentExpiryDate < document.currentIssueDate)
    )) {
      nextErrors.documents = "Check document issue and expiry dates; each expiry must be on or after its issue date.";
    }
    if (Object.keys(nextErrors).length) {
      setFormErrors(nextErrors);
      const firstError = Object.values(nextErrors)[0];
      toast({ title: "Check employee details", description: firstError, variant: "destructive" });
      return;
    }
    setFormErrors({});
    const basicSalary = Math.round((Number(form.basicSalary ?? 0) + Number.EPSILON) * 1000) / 1000;
    const currentDocumentNumber = (type: string, fallback?: string | null) =>
      documents.find(document => document.documentType.trim().toLowerCase() === type.toLowerCase())?.currentNumber ?? fallback ?? "";
    saveMutation.mutate({
      ...form,
      name,
      fullName: name,
      position,
      jobTitle: position,
      basicSalary,
      dateOfJoining: form.dateOfJoining ?? form.joinDate ?? "",
       cprNumber: currentDocumentNumber("CPR", form.cprNumber),
      passportNumber: currentDocumentNumber("Passport", form.passportNumber),
      visaNumber: currentDocumentNumber("Visa", form.visaNumber),
      hrDetails: serializeEmployeeHrDetails({ ...form.hrDetails, documents }, basicSalary),
    });
  };
  const downloadEmployeesExcel = () => {
    try {
      const sheetRows = buildEmployeeExportRows(employees as Employee[]);
      const worksheet = XLSX.utils.aoa_to_sheet(sheetRows);
      worksheet["!cols"] = [
        { wch: 16 }, { wch: 28 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
        { wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 24 }, { wch: 24 },
        { wch: 18 }, { wch: 18 }, { wch: 14 }, { wch: 22 }, { wch: 18 },
        { wch: 32 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 14 },
      ];
      worksheet["!autofilter"] = { ref: `A1:U${sheetRows.length}` };
      for (let row = 2; row <= sheetRows.length; row += 1) {
        const salaryCell = worksheet[`N${row}`];
        if (salaryCell) salaryCell.z = "0.000";
      }
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Employees");
      XLSX.writeFile(workbook, "employees-all-branches.xlsx");
      toast({ title: "Employees exported", description: `${employees.length} employee records included.` });
    } catch (error) {
      toast({
        title: "Excel export failed",
        description: error instanceof Error ? error.message : "Employee records could not be downloaded.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Employees</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Staff records across all branches</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search employees…" className="pl-9 w-full rounded-xl" />
          </div>
          <Button
            type="button"
            variant="outline"
            className="rounded-xl gap-2"
            data-testid="button-download-employees"
            disabled={employeesLoading || employees.length === 0}
            onClick={downloadEmployeesExcel}
          >
            <Download className="h-4 w-4" />
            Download Excel
          </Button>
          <ExcelBulkImport
            {...employeeImportDefinition(employees as any[])}
            title="Import Employees"
            description="Upload employee details. The template includes the HR identity and employment fields required by the staff record."
            filename="employees-sample"
            onImport={data => api.employees.create(data)}
            onComplete={() => {
              queryClient.invalidateQueries({ queryKey: ["employees"] });
              queryClient.invalidateQueries({ queryKey: ["employee-changes"] });
            }}
          />
          <Button variant="outline" onClick={() => setShowApprovals(value => !value)} className="rounded-xl gap-2 flex-1 sm:flex-none">
            <CheckCircle2 className="h-4 w-4" />
            Employee Changes ({changeRequests.filter(request => request.status === "Pending").length})
          </Button>
          <Button onClick={openCreate} className="rounded-xl gap-2 flex-1 sm:flex-none"><Plus className="w-4 h-4" /> Add Employee</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30"><p className="text-sm text-muted-foreground">Total Staff</p><p className="text-2xl font-bold mt-1">{employees.length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60"><p className="text-sm text-muted-foreground">Active</p><p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{employees.filter(e => e.status === "Active").length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20 border-amber-200/60"><p className="text-sm text-muted-foreground">On Leave</p><p className="text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1">{employees.filter(e => e.status === "On Leave").length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60"><p className="text-sm text-muted-foreground">Avg. Salary (BHD)</p><p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{avgSalary === null ? "—" : fmtBHD(avgSalary)}</p></Card>
      </div>

      {showApprovals && (
        <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-5 py-4">
            <div>
              <h2 className="font-semibold">Employee change approvals</h2>
              <p className="text-xs text-muted-foreground mt-1">Changes stay out of the employee master and payroll until approved by another HR user with access to the affected outlet.</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setShowApprovals(false)}>Close</Button>
          </div>
          {changesLoading ? (
            <p className="p-5 text-sm text-muted-foreground">Loading employee changes…</p>
          ) : changeRequests.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No employee changes have been submitted.</p>
          ) : (
            <div className="divide-y">
              {changeRequests.map(request => (
                <div key={request.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{request.name}</p>
                      <Badge variant="outline">{request.action === "Create" ? "New employee" : "Edit"}</Badge>
                      <Badge variant="outline" className={request.status === "Pending" ? "border-amber-300 text-amber-700" : request.status === "Approved" ? "border-emerald-300 text-emerald-700" : request.status === "Returned" ? "border-blue-300 text-blue-700" : "border-red-300 text-red-700"}>{request.status}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{request.employeeNo} · {request.branch} · Submitted by {request.submittedBy} · {new Date(request.submittedAt).toLocaleDateString()}</p>
                    {request.comment && <p className="mt-1 text-xs text-muted-foreground">Reviewer note: {request.comment}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {request.status === "Pending" && (
                      <Button size="sm" variant="outline" onClick={() => { setReviewComment(""); setReviewRequest(request); }}>
                        {request.canReview ? "Review" : "View"}
                      </Button>
                    )}
                    {request.canResubmit && (
                      <Button size="sm" onClick={() => openResubmit(request)}>
                        <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Edit & resubmit
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Dept filter */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setDeptFilter(null)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${!deptFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All ({employees.length})</button>
        {departments.map(d => (
          <button key={d} onClick={() => setDeptFilter(d)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${deptFilter === d ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {d} ({employees.filter(e => e.department === d).length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[0.4fr_2fr_1.2fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 bg-muted/40 border-b border-border text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>#</span><span>Name</span><span>Position</span><span>Dept</span><span>Branch</span><span className="text-right">Salary</span><span>Status</span><span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground"><Users className="w-12 h-12 opacity-20" /><p className="text-sm">No employees found</p></div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(e => (
              <div key={e.id} onClick={() => setViewEmp(e)} className="hidden md:grid grid-cols-[0.4fr_2fr_1.2fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3.5 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="text-xs font-mono text-muted-foreground">{e.employeeId.replace("EMP-","")}</span>
                <div>
                  <p className="text-sm font-semibold text-primary">{e.name}</p>
                  <p className="text-xs text-muted-foreground">Joined {e.joinDate}</p>
                  {e.isDemo && <Badge variant="outline" className="mt-1 w-fit border-amber-300 bg-amber-50 text-[10px] text-amber-800">Synthetic demo</Badge>}
                  {e.approvalStatus && <Badge variant="outline" className="mt-1 w-fit text-[10px]">{e.approvalStatus === "Pending" ? "Change pending" : `Last change ${e.approvalStatus.toLowerCase()}`}</Badge>}
                </div>
                <span className="text-sm">{e.position}</span>
                <span className="text-sm text-muted-foreground">{e.department}</span>
                <span className="text-sm text-muted-foreground">{e.branch}</span>
                <span className="text-sm font-mono font-semibold text-right">{fmtBHD(e.basicSalary)}</span>
                <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
                <div className="flex justify-end gap-1 opacity-60 hover:opacity-100">
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={ev => { ev.stopPropagation(); setViewEmp(e); }}><Eye className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label="Edit employee" title={e.approvalStatus === "Pending" || e.approvalStatus === "Returned" ? "Use the Employee Changes review panel for pending or returned requests" : "Edit employee"} disabled={e.approvalStatus === "Pending" || e.approvalStatus === "Returned"} className="h-8 w-8 rounded-lg" onClick={ev => openEdit(e, ev)}><Edit2 className="w-4 h-4" /></Button>
                </div>
              </div>
            ))}
            {filtered.map(e => (
              <div key={`m-${e.id}`} onClick={() => setViewEmp(e)} className="md:hidden px-4 py-3 cursor-pointer active:bg-muted/30 space-y-1">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-semibold text-primary">{e.name} {e.isDemo && <Badge variant="outline" className="ml-1 border-amber-300 bg-amber-50 text-[9px] text-amber-800">Synthetic demo</Badge>}</p>
                    <p className="text-xs text-muted-foreground">{e.employeeId} · {e.position}</p>
                  </div>
                  <Badge variant="outline" className={`text-[9px] font-semibold border ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{e.department} · {e.branch}</span>
                  <span className="font-semibold text-foreground">{fmtBHD(e.basicSalary)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View */}
      <Dialog open={!!viewEmp} onOpenChange={v => !v && setViewEmp(null)}>
        <DialogContent className="sm:max-w-[560px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{viewEmp?.name}</DialogTitle><DialogDescription>{viewEmp?.employeeId} · {viewEmp?.position}</DialogDescription></DialogHeader>
          {viewEmp && (
            <>
            {viewEmp.isDemo && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Synthetic demo employee — excluded from payroll preparation unless an administrator opts in.</p>}
            <div className="grid grid-cols-2 gap-3 text-sm py-2">
              {[
                { label: "Department",    value: viewEmp.department },
                { label: "Branch",        value: viewEmp.branch },
                { label: "Employment",    value: viewEmp.employmentType },
                { label: "Nationality",   value: viewEmp.nationality },
                { label: "Join Date",     value: viewEmp.joinDate },
                { label: "Basic Salary",  value: fmtBHD(viewEmp.basicSalary) },
                { label: "Status",        value: viewEmp.status },
                ...(viewEmp.cprNumber ? [{ label: "CPR No.", value: viewEmp.cprNumber }] : []),
                ...(viewEmp.phone     ? [{ label: "Phone",   value: viewEmp.phone }]     : []),
                ...(viewEmp.email     ? [{ label: "Email",   value: viewEmp.email }]     : []),
                ...(viewEmp.hrDetails?.arabicName ? [{ label: "Arabic Name", value: viewEmp.hrDetails.arabicName }] : []),
                ...(viewEmp.hrDetails?.division ? [{ label: "Division", value: viewEmp.hrDetails.division }] : []),
                ...(viewEmp.hrDetails?.qprJobTitle ? [{ label: "QPR Job Title", value: viewEmp.hrDetails.qprJobTitle }] : []),
                ...(viewEmp.hrDetails?.startDate ? [{ label: "Start Date", value: viewEmp.hrDetails.startDate }] : []),
                ...(viewEmp.hrDetails?.grade ? [{ label: "Grade", value: viewEmp.hrDetails.grade }] : []),
                ...(viewEmp.hrDetails?.workingHoursPerDay != null ? [{ label: "Working Hours per Day", value: String(viewEmp.hrDetails.workingHoursPerDay) }] : []),
                ...(viewEmp.hrDetails?.probationMonths != null ? [{ label: "Probation Period", value: `${viewEmp.hrDetails.probationMonths} months` }] : []),
                ...(viewEmp.hrDetails?.sponsor ? [{ label: "Sponsor", value: viewEmp.hrDetails.sponsor }] : []),
                ...(viewEmp.hrDetails?.workLocation ? [{ label: "Work Location", value: viewEmp.hrDetails.workLocation }] : []),
                ...(viewEmp.hrDetails?.loginUser ? [{ label: "Login User", value: viewEmp.hrDetails.loginUser }] : []),
                ...(viewEmp.hrDetails?.dateOfBirth ? [{ label: "Date of Birth", value: viewEmp.hrDetails.dateOfBirth }] : []),
                ...(viewEmp.hrDetails?.gender ? [{ label: "Gender", value: viewEmp.hrDetails.gender }] : []),
                ...(viewEmp.hrDetails?.maritalStatus ? [{ label: "Marital Status", value: viewEmp.hrDetails.maritalStatus }] : []),
                ...(viewEmp.hrDetails?.payType ? [{ label: "Pay Type", value: viewEmp.hrDetails.payType }] : []),
                ...(viewEmp.hrDetails?.bankName ? [{ label: "Bank Name", value: viewEmp.hrDetails.bankName }] : []),
                ...(viewEmp.hrDetails?.bankAccount ? [{ label: "Bank Account", value: viewEmp.hrDetails.bankAccount }] : []),
                ...(viewEmp.hrDetails?.accountName ? [{ label: "Account Name", value: viewEmp.hrDetails.accountName }] : []),
                ...(viewEmp.hrDetails?.iban ? [{ label: "IBAN", value: viewEmp.hrDetails.iban }] : []),
                { label: "Registered in LMRA", value: viewEmp.hrDetails?.registeredInLmra ? "Yes" : "No" },
                { label: "Temporary", value: viewEmp.hrDetails?.temporary ? "Yes" : "No" },
                { label: "Left Employee", value: viewEmp.hrDetails?.leftEmployee ? "Yes" : "No" },
                { label: "Probation Confirmed", value: viewEmp.hrDetails?.probationConfirmed ? "Yes" : "No" },
                ...(viewEmp.hrDetails?.probationConfirmedDate ? [{ label: "Probation Confirm Date", value: viewEmp.hrDetails.probationConfirmedDate }] : []),
                ...(viewEmp.hrDetails?.passportReference ? [{ label: "Passport Ref #", value: viewEmp.hrDetails.passportReference }] : []),
              ].map(f => (
                <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                  <p className="text-xs text-muted-foreground">{f.label}</p>
                  <p className="font-semibold mt-0.5 text-sm">{f.value}</p>
                </div>
              ))}
            </div>
            {viewEmp.hrDetails?.documents?.length ? (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 text-muted-foreground"><tr><th className="px-3 py-2 text-left">Document</th><th className="px-3 py-2 text-left">Cut-off No.</th><th className="px-3 py-2 text-left">Cut-off Issue</th><th className="px-3 py-2 text-left">Cut-off Expiry</th><th className="px-3 py-2 text-left">Current No.</th><th className="px-3 py-2 text-left">Current Issue</th><th className="px-3 py-2 text-left">Current Expiry</th><th className="px-3 py-2 text-left">Held By</th></tr></thead>
                  <tbody className="divide-y">
                    {viewEmp.hrDetails.documents.map(document => (
                      <tr key={document.id}>
                        <td className="px-3 py-2">{document.documentType}</td>
                        <td className="px-3 py-2 font-mono">{document.cutoffNumber || "—"}</td>
                        <td className="px-3 py-2">{document.cutoffIssueDate || "—"}</td>
                        <td className="px-3 py-2">{document.cutoffExpiryDate || "—"}</td>
                        <td className="px-3 py-2 font-mono">{document.currentNumber || "—"}</td>
                        <td className="px-3 py-2">{document.currentIssueDate || "—"}</td>
                        <td className="px-3 py-2">{document.currentExpiryDate || "—"}</td>
                        <td className="px-3 py-2">{document.heldBy || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {hasSavedHrDetails && <div className="space-y-2 border-t pt-3">
              <div className="flex flex-wrap justify-between gap-2 text-sm">
                <span className="font-semibold">Salary details</span>
                <span className="text-muted-foreground">{viewEmp.hrDetails?.emailPayroll ? "Email Payroll enabled" : "Email Payroll disabled"}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-muted/30 px-3 py-2"><p className="text-xs text-muted-foreground">On Cost</p><p className="font-semibold">{Number(viewEmp.hrDetails?.onCostPercent ?? 0)}%</p></div>
                <div className="rounded-xl bg-muted/30 px-3 py-2"><p className="text-xs text-muted-foreground">Internal Cost</p><p className="font-semibold">{fmtBHD(Number(viewEmp.hrDetails?.internalCost ?? 0))}</p></div>
              </div>
              {viewSalaryComponents.length > 0 && (
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 text-muted-foreground"><tr><th className="px-3 py-2 text-left">Component</th><th className="px-3 py-2 text-left">Type / Unit</th><th className="px-3 py-2 text-right">Opening</th><th className="px-3 py-2 text-right">Current</th></tr></thead>
                    <tbody className="divide-y">
                      {viewSalaryComponents.map(component => (
                        <tr key={component.id}>
                          <td className="px-3 py-2">{component.name}</td>
                          <td className="px-3 py-2 text-muted-foreground">{component.type} · {component.unit}</td>
                          <td className="px-3 py-2 text-right">{component.unit === "Percentage" ? `${component.openingAmount}%` : fmtBHD(component.openingAmount)}</td>
                          <td className="px-3 py-2 text-right">{component.unit === "Percentage"
                            ? `${component.id === "basic-salary" ? viewEmp.basicSalary : component.currentAmount}%`
                            : fmtBHD(component.id === "basic-salary" ? viewEmp.basicSalary : component.currentAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-muted-foreground">Only Basic Salary is used by current payroll calculations.</p>
            </div>}
            </>
          )}
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setViewEmp(null)} className="rounded-xl">Close</Button>
            <Button
              disabled={viewEmp?.approvalStatus === "Pending" || viewEmp?.approvalStatus === "Returned"}
              onClick={() => { const emp = viewEmp; setViewEmp(null); if (emp) setTimeout(() => openEdit(emp, new MouseEvent("click") as any), 100); }}
              className="rounded-xl"
            >
              {viewEmp?.approvalStatus === "Pending" ? "Pending approval" : viewEmp?.approvalStatus === "Returned" ? "Use Employee Changes to resubmit" : "Edit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reviewRequest} onOpenChange={open => { if (!open) { setReviewRequest(null); setReviewComment(""); } }}>
        <DialogContent className="sm:max-w-[760px] max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>{reviewRequest?.action === "Create" ? "Review new employee" : "Review employee changes"}</DialogTitle>
            <DialogDescription>
              {reviewRequest?.name} · {reviewRequest?.employeeNo} · {reviewRequest?.branch} · submitted by {reviewRequest?.submittedBy}
            </DialogDescription>
          </DialogHeader>
          {reviewRequest && (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Field</th>
                      <th className="px-3 py-2 text-left">Current</th>
                      <th className="px-3 py-2 text-left">Proposed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {EMPLOYEE_REVIEW_FIELDS.map(([label, key]) => (
                      <tr key={key}>
                        <td className="px-3 py-2 font-medium">{label}</td>
                        <td className="px-3 py-2 text-muted-foreground">{reviewValue(reviewRequest.currentData?.[key], key)}</td>
                        <td className="px-3 py-2 font-medium">{reviewValue(reviewRequest.proposedData?.[key], key)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details className="rounded-xl border p-3">
                <summary className="cursor-pointer text-sm font-medium">HR, bank, salary component, and document details</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Current</p>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/30 p-3 text-[11px]">{JSON.stringify(reviewRequest.currentData?.hrDetails ?? {}, null, 2)}</pre>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Proposed</p>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/30 p-3 text-[11px]">{JSON.stringify(reviewRequest.proposedData?.hrDetails ?? {}, null, 2)}</pre>
                  </div>
                </div>
              </details>
              {reviewRequest.comment && (
                <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                  Previous reviewer comment: {reviewRequest.comment}
                </p>
              )}
              {reviewRequest.canReview && (
                <div className="space-y-2">
                  <Label htmlFor="employee-review-comment">Review comment</Label>
                  <Textarea id="employee-review-comment" value={reviewComment} onChange={event => setReviewComment(event.target.value)} maxLength={1000} placeholder="Required when returning or rejecting; optional when approving." className="min-h-24 rounded-xl" />
                </div>
              )}
              {!reviewRequest.canReview && reviewRequest.status === "Pending" && (
                <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                  You submitted this change. Another HR reviewer with access to the outlet must decide it.
                </p>
              )}
              <DialogFooter className="gap-2 border-t pt-4">
                {reviewRequest.canReview ? (
                  <>
                    <Button variant="outline" disabled={decisionMutation.isPending || !reviewComment.trim()} onClick={() => decisionMutation.mutate({ id: reviewRequest.id, status: "Returned", comment: reviewComment.trim() })}>
                      <Undo2 className="mr-1.5 h-4 w-4" /> Return for edits
                    </Button>
                    <Button variant="outline" className="border-red-200 text-red-700 hover:bg-red-50" disabled={decisionMutation.isPending || !reviewComment.trim()} onClick={() => decisionMutation.mutate({ id: reviewRequest.id, status: "Rejected", comment: reviewComment.trim() })}>
                      <XCircle className="mr-1.5 h-4 w-4" /> Reject
                    </Button>
                    <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: reviewRequest.id, status: "Approved", comment: reviewComment.trim() })}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Approve
                    </Button>
                  </>
                ) : reviewRequest.canResubmit ? (
                  <Button onClick={() => openResubmit(reviewRequest)}>Edit & resubmit</Button>
                ) : null}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Create / Edit */}
      <Dialog open={createOpen || !!editEmp} onOpenChange={v => { if (!v) { setCreateOpen(false); setEditEmp(null); } }}>
        <DialogContent className="sm:max-w-[960px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editEmp ? "Edit Employee" : "Add Employee"}</DialogTitle><DialogDescription>{editEmp ? "Changes are submitted for review; the current employee record stays unchanged until approved." : "Enter new employee details. New staff remain inactive until another HR reviewer approves them."}</DialogDescription></DialogHeader>
          <EmployeeMasterForm form={form} setForm={setForm} errors={formErrors} />
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditEmp(null); setResubmitChange(null); setFormErrors({}); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={saveMutation.isPending} className="rounded-xl bg-primary hover:bg-primary/90">{saveMutation.isPending ? "Submitting..." : resubmitChange ? "Resubmit for Approval" : editEmp ? "Submit Changes" : "Submit for Approval"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
