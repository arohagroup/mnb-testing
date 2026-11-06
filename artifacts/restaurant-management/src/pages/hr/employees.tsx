import { useState } from "react";
import { Search, Plus, Edit2, Eye, Users, Download } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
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

export default function Employees() {
  const { toast }   = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]           = useState("");
  const [deptFilter, setDeptFilter]   = useState<string | null>(null);
  const [createOpen, setCreateOpen]   = useState(false);
  const [editEmp, setEditEmp]         = useState<Employee | null>(null);
  const [viewEmp, setViewEmp]         = useState<Employee | null>(null);
  const [form, setForm] = useState<Partial<Employee>>({
    department: "Store Operations", branch: "Hoora", position: "Chef",
    employmentType: "Full-time", status: "Active", nationality: "Indian",
  });

  const { data: employees = [], isLoading: employeesLoading } = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });

  const saveMutation = useMutation({
    mutationFn: (data: Partial<Employee>) =>
      editEmp ? api.employees.update(editEmp.id, data) : api.employees.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast({ title: editEmp ? "Employee Updated" : "Employee Added", description: `${saved.name} saved.` });
      setCreateOpen(false);
      setEditEmp(null);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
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
    setCreateOpen(true);
  };
  const openEdit = (emp: Employee, ev: React.MouseEvent) => {
    ev.stopPropagation();
    setForm({ ...emp });
    setEditEmp(emp);
  };
  const handleSave = () => {
    const name = String(form.name ?? form.fullName ?? "").trim();
    const position = String(form.position ?? form.jobTitle ?? "").trim();
    if (!name || !position) {
      toast({ title: "Validation Error", description: "Name and Position are required.", variant: "destructive" });
      return;
    }
    const basicSalary = Math.round((Number(form.basicSalary ?? 0) + Number.EPSILON) * 1000) / 1000;
    const documents = employeeDocumentsForForm(form.hrDetails, form);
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
            onComplete={() => queryClient.invalidateQueries({ queryKey: ["employees"] })}
          />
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
                </div>
                <span className="text-sm">{e.position}</span>
                <span className="text-sm text-muted-foreground">{e.department}</span>
                <span className="text-sm text-muted-foreground">{e.branch}</span>
                <span className="text-sm font-mono font-semibold text-right">{fmtBHD(e.basicSalary)}</span>
                <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
                <div className="flex justify-end gap-1 opacity-60 hover:opacity-100">
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={ev => { ev.stopPropagation(); setViewEmp(e); }}><Eye className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={ev => openEdit(e, ev)}><Edit2 className="w-4 h-4" /></Button>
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
            <Button onClick={() => { const emp = viewEmp; setViewEmp(null); if (emp) setTimeout(() => openEdit(emp, new MouseEvent("click") as any), 100); }} className="rounded-xl">Edit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit */}
      <Dialog open={createOpen || !!editEmp} onOpenChange={v => { if (!v) { setCreateOpen(false); setEditEmp(null); } }}>
        <DialogContent className="sm:max-w-[960px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editEmp ? "Edit Employee" : "Add Employee"}</DialogTitle><DialogDescription>{editEmp ? "Update employee record." : "Enter new employee details."}</DialogDescription></DialogHeader>
          <EmployeeMasterForm form={form} setForm={setForm} />
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditEmp(null); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={saveMutation.isPending} className="rounded-xl bg-primary hover:bg-primary/90">{saveMutation.isPending ? "Saving..." : editEmp ? "Save Changes" : "Add Employee"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
