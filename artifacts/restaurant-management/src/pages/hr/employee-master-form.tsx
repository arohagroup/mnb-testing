import { useState, type Dispatch, type SetStateAction } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Employee, EmployeeDocumentDetails, EmployeeHrDetails } from "@/data/shared-data";
import { employeeDocumentsForForm, employeeSalaryComponents, monthlyGrossSalary, toDateInputValue } from "@/lib/employee-master";

const DEPARTMENTS = ["Store Operations", "Warehouse", "Office", "Kitchen", "Front of House", "Management", "Delivery", "Finance", "Procurement", "HR"];
const BRANCHES = ["Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"];
const POSITIONS = ["Chef", "Line Cook", "Dishwasher", "Waiter", "Cashier", "Delivery Driver", "Manager", "HR Manager", "Accountant", "Procurement Officer", "Purchasing Manager", "Procurement Manager", "Barista", "Warehouse Associate", "Inventory Clerk", "HR Coordinator", "Office Administrator"];
const NATIONALITIES = ["Bahraini", "Indian", "Pakistani", "Bangladeshi", "Filipino", "Egyptian", "Sri Lankan", "Nepalese", "Other"];
const selectClassName = "w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

type Props = {
  form: Partial<Employee>;
  setForm: Dispatch<SetStateAction<Partial<Employee>>>;
  errors?: Record<string, string>;
};

export function EmployeeMasterForm({ form, setForm, errors = {} }: Props) {
  const [tab, setTab] = useState<"general" | "salary">("general");
  const details = form.hrDetails ?? {};
  const components = employeeSalaryComponents(details, Number(form.basicSalary ?? 0));
  const documents = employeeDocumentsForForm(details, form);

  const setDetail = (key: keyof EmployeeHrDetails, value: unknown) => {
    setForm(current => ({
      ...current,
      hrDetails: { ...(current.hrDetails ?? {}), [key]: value },
    }));
  };
  const updateComponent = (id: string, patch: Record<string, unknown>) => {
    setDetail("salaryComponents", components.map(component =>
      component.id === id ? { ...component, ...patch } as typeof component : component,
    ));
  };
  const setBasicSalary = (value: number) => {
    setForm(current => ({ ...current, basicSalary: value }));
  };
  const updateDocument = (id: string, patch: Partial<EmployeeDocumentDetails>) => {
    const updatedDocuments = documents.map(document =>
      document.id === id ? { ...document, ...patch } : document,
    );
    const updated = updatedDocuments.find(document => document.id === id);
    if (!updated) return;
    const type = updated?.documentType.trim().toLowerCase();
    const coreDocumentFields = type === "cpr" ? { cprNumber: updated.currentNumber }
      : type === "passport" ? { passportNumber: updated.currentNumber }
      : type === "visa" ? { visaNumber: updated.currentNumber }
      : {};
    setForm(current => ({
      ...current,
      ...coreDocumentFields,
      hrDetails: { ...(current.hrDetails ?? {}), documents: updatedDocuments },
    }));
  };
  const updateCprNumber = (cprNumber: string) => {
    const updatedDocuments = documents.map(document =>
      document.documentType.trim().toLowerCase() === "cpr"
        ? { ...document, currentNumber: cprNumber }
        : document,
    );
    setForm(current => ({
      ...current,
      cprNumber,
      hrDetails: { ...(current.hrDetails ?? {}), documents: updatedDocuments },
    }));
  };
  const removeDocument = (id: string) => {
    const removed = documents.find(document => document.id === id);
    const updatedDocuments = documents.filter(document => document.id !== id);
    const type = removed?.documentType.trim().toLowerCase();
    const clearCoreField = type === "cpr" ? { cprNumber: "" }
      : type === "passport" ? { passportNumber: "" }
      : type === "visa" ? { visaNumber: "" }
      : {};
    setForm(current => ({
      ...current,
      ...clearCoreField,
      hrDetails: { ...(current.hrDetails ?? {}), documents: updatedDocuments },
    }));
  };
  const setEmployeeStatus = (status: Employee["status"]) => {
    setForm(current => ({
      ...current,
      status,
      hrDetails: {
        ...(current.hrDetails ?? {}),
        ...(status === "Inactive" ? {} : { leftEmployee: false }),
      },
    }));
  };
  const setLeftEmployee = (leftEmployee: boolean) => {
    setForm(current => ({
      ...current,
      status: leftEmployee ? "Inactive" : current.status,
      hrDetails: { ...(current.hrDetails ?? {}), leftEmployee },
    }));
  };
  const textField = (
    label: string,
    key: keyof EmployeeHrDetails,
    placeholder = "",
    options: { dir?: "rtl"; maxLength?: number } = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`employee-${String(key)}`}>{label}</Label>
      <Input
        id={`employee-${String(key)}`}
        dir={options.dir}
        maxLength={options.maxLength}
        value={String(details[key] ?? "")}
        onChange={event => setDetail(key, event.target.value)}
        placeholder={placeholder}
        className="rounded-xl"
      />
    </div>
  );
  return (
    <div className="space-y-4 py-2">
      {Object.keys(errors).length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {Object.values(errors).map((message, index) => <p key={`${message}-${index}`}>{message}</p>)}
        </div>
      )}
      <div role="tablist" aria-label="Employee details" className="flex gap-2 border-b">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "general"}
          onClick={() => setTab("general")}
          className={`px-3 py-2 text-sm font-medium border-b-2 ${tab === "general" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
        >
          General
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "salary"}
          onClick={() => setTab("salary")}
          className={`px-3 py-2 text-sm font-medium border-b-2 ${tab === "salary" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
        >
          Salary details
        </button>
      </div>

      {tab === "general" ? (
        <div role="tabpanel" aria-label="General" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="employee-number">Staff No.</Label>
            <Input id="employee-number" value={form.employeeId ?? form.empId ?? "Generated when saved"} disabled className="rounded-xl bg-muted/50" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-status">Status</Label>
            <select
              id="employee-status"
              aria-invalid={Boolean(errors.status)}
              value={form.status ?? "Active"}
              onChange={event => setEmployeeStatus(event.target.value as Employee["status"])}
              className={`${selectClassName} ${errors.status ? "border-destructive" : ""}`}
            >
              <option value="Active">Active</option><option value="On Leave">On Leave</option><option value="Inactive">Inactive</option>
            </select>
            {errors.status && <p className="text-xs text-destructive">{errors.status}</p>}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
             <Label htmlFor="employee-staff-name">Staff Name *</Label>
             <Input id="employee-staff-name" aria-invalid={Boolean(errors.name)} value={form.name ?? form.fullName ?? ""} onChange={event => setForm(current => ({ ...current, name: event.target.value, fullName: event.target.value }))} className={`rounded-xl ${errors.name ? "border-destructive" : ""}`} />
             {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
          </div>
          <div className="space-y-1.5">
             <Label htmlFor="employee-department">Department *</Label>
             <select id="employee-department" aria-invalid={Boolean(errors.department)} value={form.department ?? DEPARTMENTS[0]} onChange={event => setForm(current => ({ ...current, department: event.target.value }))} className={`${selectClassName} ${errors.department ? "border-destructive" : ""}`}>
              {DEPARTMENTS.map(department => <option key={department}>{department}</option>)}
            </select>
             {errors.department && <p className="text-xs text-destructive">{errors.department}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-division">Division</Label>
            <Input id="employee-division" value={details.division ?? ""} onChange={event => setDetail("division", event.target.value)} placeholder="e.g. Administration" className="rounded-xl" />
          </div>
          <div className="space-y-1.5">
               <Label htmlFor="employee-job-title">Job Title *</Label>
            <select
              id="employee-job-title"
              value={form.position ?? form.jobTitle ?? POSITIONS[0]}
              onChange={event => setForm(current => ({ ...current, position: event.target.value, jobTitle: event.target.value }))}
               aria-invalid={Boolean(errors.position)}
               className={`${selectClassName} ${errors.position ? "border-destructive" : ""}`}
            >
              {POSITIONS.map(position => <option key={position}>{position}</option>)}
            </select>
             {errors.position && <p className="text-xs text-destructive">{errors.position}</p>}
          </div>
          {textField("QPR Job Title", "qprJobTitle", "Optional organizational title")}
          <div className="space-y-1.5">
             <Label htmlFor="employee-date-of-join">Date of Join</Label>
            <Input
              id="employee-date-of-join"
              type="date"
               required
               aria-invalid={Boolean(errors.dateOfJoining)}
              value={toDateInputValue(form.dateOfJoining ?? form.joinDate)}
              onChange={event => setForm(current => ({ ...current, dateOfJoining: event.target.value, joinDate: event.target.value }))}
               className={`rounded-xl ${errors.dateOfJoining ? "border-destructive" : ""}`}
            />
             {errors.dateOfJoining && <p className="text-xs text-destructive">{errors.dateOfJoining}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-start-date">Start Date</Label>
            <Input id="employee-start-date" type="date" aria-invalid={Boolean(errors.startDate)} value={details.startDate ?? ""} onChange={event => setDetail("startDate", event.target.value)} className={`rounded-xl ${errors.startDate ? "border-destructive" : ""}`} />
            {errors.startDate && <p className="text-xs text-destructive">{errors.startDate}</p>}
          </div>
          {textField("Arabic Name", "arabicName", "اسم الموظف", { dir: "rtl", maxLength: 200 })}
          {textField("Grade", "grade", "Optional grade")}
          <div className="space-y-1.5">
            <Label htmlFor="employee-working-hours">Working Hours per Day</Label>
            <Input
              id="employee-working-hours"
              type="number" min="0" max="24" step="0.25"
              value={details.workingHoursPerDay ?? ""}
              onChange={event => setDetail("workingHoursPerDay", event.target.value === "" ? null : Number(event.target.value))}
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-probation">Probation Period (Months)</Label>
            <Input
              id="employee-probation"
              type="number" min="0" max="60" step="1"
              value={details.probationMonths ?? ""}
              onChange={event => setDetail("probationMonths", event.target.value === "" ? null : Number(event.target.value))}
              className="rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
             <Label htmlFor="employee-branch">Branch / Sponsor Location *</Label>
             <select id="employee-branch" aria-invalid={Boolean(errors.branch)} value={form.branch ?? "Hoora"} onChange={event => setForm(current => ({ ...current, branch: event.target.value }))} className={`${selectClassName} ${errors.branch ? "border-destructive" : ""}`}>
              {BRANCHES.map(branch => <option key={branch}>{branch}</option>)}
            </select>
             {errors.branch && <p className="text-xs text-destructive">{errors.branch}</p>}
          </div>
          {textField("Sponsor", "sponsor", "Optional sponsor")}
          <div className="space-y-1.5">
            <Label htmlFor="employee-work-location">Work Location</Label>
            <Input id="employee-work-location" value={details.workLocation ?? ""} onChange={event => setDetail("workLocation", event.target.value)} placeholder="Optional work location" className="rounded-xl" />
          </div>
          {textField("Login User", "loginUser", "Reference only; does not create a login")}
          <div className="space-y-1.5">
            <Label htmlFor="employee-employment-type">Employment Type</Label>
            <select id="employee-employment-type" value={form.employmentType ?? "Full-time"} onChange={event => setForm(current => ({ ...current, employmentType: event.target.value as Employee["employmentType"] }))} className={selectClassName}>
              <option>Full-time</option><option>Part-time</option><option>Contract</option>
            </select>
          </div>
          <div className="space-y-1.5">
             <Label htmlFor="employee-nationality">Nationality *</Label>
             <select id="employee-nationality" aria-invalid={Boolean(errors.nationality)} value={form.nationality ?? "Other"} onChange={event => setForm(current => ({ ...current, nationality: event.target.value }))} className={`${selectClassName} ${errors.nationality ? "border-destructive" : ""}`}>
              {NATIONALITIES.map(nationality => <option key={nationality}>{nationality}</option>)}
            </select>
             {errors.nationality && <p className="text-xs text-destructive">{errors.nationality}</p>}
          </div>
          <div className="space-y-1.5">
             <Label htmlFor="employee-cpr">CPR Number *</Label>
             <Input id="employee-cpr" aria-invalid={Boolean(errors.cprNumber)} value={form.cprNumber ?? ""} onChange={event => updateCprNumber(event.target.value)} className={`rounded-xl font-mono text-sm ${errors.cprNumber ? "border-destructive" : ""}`} />
             {errors.cprNumber && <p className="text-xs text-destructive">{errors.cprNumber}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-phone">Phone</Label>
            <Input id="employee-phone" value={form.phone ?? ""} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} className="rounded-xl" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="employee-email">Email</Label>
             <Input id="employee-email" type="email" aria-invalid={Boolean(errors.email)} value={form.email ?? ""} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} className={`rounded-xl ${errors.email ? "border-destructive" : ""}`} />
             {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-date-of-birth">Date of Birth</Label>
            <Input id="employee-date-of-birth" type="date" aria-invalid={Boolean(errors.dateOfBirth)} value={details.dateOfBirth ?? ""} onChange={event => setDetail("dateOfBirth", event.target.value)} className={`rounded-xl ${errors.dateOfBirth ? "border-destructive" : ""}`} />
            {errors.dateOfBirth && <p className="text-xs text-destructive">{errors.dateOfBirth}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-gender">Gender</Label>
            <select id="employee-gender" value={details.gender ?? ""} onChange={event => setDetail("gender", event.target.value)} className={selectClassName}>
              <option value="">Select gender</option><option>Male</option><option>Female</option><option>Other</option><option>Not specified</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-marital-status">Marital Status</Label>
            <select id="employee-marital-status" value={details.maritalStatus ?? ""} onChange={event => setDetail("maritalStatus", event.target.value)} className={selectClassName}>
              <option value="">Select status</option><option>Single</option><option>Married</option><option>Divorced</option><option>Widowed</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-pay-type">Pay Type</Label>
            <Input id="employee-pay-type" value={details.payType ?? ""} onChange={event => setDetail("payType", event.target.value)} placeholder="e.g. SAL / Bank Transfer" className="rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-bank-name">Bank Name</Label>
            <Input id="employee-bank-name" value={details.bankName ?? ""} onChange={event => setDetail("bankName", event.target.value)} className="rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-bank-account">Bank Account</Label>
            <Input id="employee-bank-account" value={details.bankAccount ?? ""} onChange={event => setDetail("bankAccount", event.target.value)} className="rounded-xl font-mono" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-account-name">Account Name</Label>
            <Input id="employee-account-name" value={details.accountName ?? ""} onChange={event => setDetail("accountName", event.target.value)} className="rounded-xl" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="employee-iban">IBAN</Label>
            <Input id="employee-iban" value={details.iban ?? ""} onChange={event => setDetail("iban", event.target.value)} className="rounded-xl font-mono" />
          </div>
          <label htmlFor="employee-registered-lmra" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
            <input id="employee-registered-lmra" type="checkbox" checked={Boolean(details.registeredInLmra)} onChange={event => setDetail("registeredInLmra", event.target.checked)} className="h-4 w-4 accent-primary" />
            Registered in LMRA
          </label>
          <label htmlFor="employee-temporary" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
            <input id="employee-temporary" type="checkbox" checked={Boolean(details.temporary)} onChange={event => setDetail("temporary", event.target.checked)} className="h-4 w-4 accent-primary" />
            Temporary
          </label>
          <label htmlFor="employee-left" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
            <input id="employee-left" type="checkbox" checked={Boolean(details.leftEmployee)} onChange={event => setLeftEmployee(event.target.checked)} className="h-4 w-4 accent-primary" />
            Left Employee
          </label>
          <label htmlFor="employee-probation-confirmed" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
            <input id="employee-probation-confirmed" type="checkbox" checked={Boolean(details.probationConfirmed)} onChange={event => setDetail("probationConfirmed", event.target.checked)} className="h-4 w-4 accent-primary" />
            Probation Confirmed
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="employee-probation-confirm-date">Confirm Date</Label>
            <Input id="employee-probation-confirm-date" type="date" aria-invalid={Boolean(errors.probationConfirmedDate)} value={details.probationConfirmedDate ?? ""} onChange={event => setDetail("probationConfirmedDate", event.target.value)} className={`rounded-xl ${errors.probationConfirmedDate ? "border-destructive" : ""}`} />
            {errors.probationConfirmedDate && <p className="text-xs text-destructive">{errors.probationConfirmedDate}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="employee-passport-reference">Passport Ref #</Label>
            <Input id="employee-passport-reference" value={details.passportReference ?? ""} onChange={event => setDetail("passportReference", event.target.value)} className="rounded-xl" />
          </div>
          <div className="space-y-3 sm:col-span-2 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Documents</h3>
                <p className="text-xs text-muted-foreground">Keep prior cut-off details and current document details together.</p>
              </div>
              <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5 rounded-lg" onClick={() => setDetail("documents", [
                ...documents,
                { id: `document-${crypto.randomUUID()}`, documentType: "Other", cutoffNumber: "", cutoffIssueDate: "", cutoffExpiryDate: "", currentNumber: "", currentIssueDate: "", currentExpiryDate: "", heldBy: "" },
              ])}>
                <Plus className="h-4 w-4" /> Add document
              </Button>
            </div>
            <div className="native-table-scroll overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[1060px] text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th rowSpan={2} className="px-2 py-2 text-left font-medium">Document Type</th>
                    <th colSpan={3} className="px-2 py-2 text-center font-medium">As on cut-off date</th>
                    <th colSpan={4} className="px-2 py-2 text-center font-medium">Current</th>
                    <th rowSpan={2} className="w-9 px-1 py-2"><span className="sr-only">Remove</span></th>
                  </tr>
                  <tr>
                    <th className="px-2 py-2 text-left font-medium">Document No.</th><th className="px-2 py-2 text-left font-medium">Issue Date</th><th className="px-2 py-2 text-left font-medium">Expiry Date</th>
                    <th className="px-2 py-2 text-left font-medium">Document No.</th><th className="px-2 py-2 text-left font-medium">Issue Date</th><th className="px-2 py-2 text-left font-medium">Expiry Date</th><th className="px-2 py-2 text-left font-medium">Held By</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {documents.map(document => (
                    <tr key={document.id}>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} document type`} value={document.documentType} onChange={event => updateDocument(document.id, { documentType: event.target.value })} className="h-8 min-w-32 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} cut-off document number`} value={document.cutoffNumber} onChange={event => updateDocument(document.id, { cutoffNumber: event.target.value })} className="h-8 min-w-28 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} cut-off issue date`} type="date" value={document.cutoffIssueDate} onChange={event => updateDocument(document.id, { cutoffIssueDate: event.target.value })} className="h-8 min-w-32 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} cut-off expiry date`} type="date" value={document.cutoffExpiryDate} onChange={event => updateDocument(document.id, { cutoffExpiryDate: event.target.value })} className="h-8 min-w-32 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} current document number`} value={document.currentNumber} onChange={event => updateDocument(document.id, { currentNumber: event.target.value })} className="h-8 min-w-28 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} current issue date`} type="date" value={document.currentIssueDate} onChange={event => updateDocument(document.id, { currentIssueDate: event.target.value })} className="h-8 min-w-32 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} current expiry date`} type="date" value={document.currentExpiryDate} onChange={event => updateDocument(document.id, { currentExpiryDate: event.target.value })} className="h-8 min-w-32 rounded-lg px-2 text-xs" /></td>
                      <td className="px-2 py-2"><Input aria-label={`${document.documentType} held by`} value={document.heldBy} onChange={event => updateDocument(document.id, { heldBy: event.target.value })} className="h-8 min-w-24 rounded-lg px-2 text-xs" /></td>
                      <td className="px-1 py-2 text-center"><Button type="button" variant="ghost" size="icon" aria-label={`Remove ${document.documentType} document`} className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => removeDocument(document.id)}><Trash2 className="h-3.5 w-3.5" /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div role="tabpanel" aria-label="Salary details" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label htmlFor="employee-email-payroll" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
              <input
                id="employee-email-payroll"
                type="checkbox"
                checked={Boolean(details.emailPayroll)}
                onChange={event => setDetail("emailPayroll", event.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Email Payroll
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="employee-on-cost">On Cost %</Label>
              <Input id="employee-on-cost" type="number" min="0" max="1000" step="0.001" value={details.onCostPercent ?? 0} onChange={event => setDetail("onCostPercent", Number(event.target.value || 0))} className="rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employee-internal-cost">Internal Cost (BHD)</Label>
              <Input id="employee-internal-cost" type="number" min="0" step="0.001" value={details.internalCost ?? 0} onChange={event => setDetail("internalCost", Number(event.target.value || 0))} className="rounded-xl" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Allowances and Deductions</h3>
              <p className="text-xs text-muted-foreground">Opening and current values are stored in the employee record.</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5 rounded-lg"
              onClick={() => setDetail("salaryComponents", [
                ...components,
                { id: `custom-${crypto.randomUUID()}`, type: "Allowance", name: "", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
              ])}
            >
              <Plus className="h-4 w-4" /> Add component
            </Button>
          </div>

          <div className="native-table-scroll overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[790px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-left font-medium">Type</th>
                  <th className="px-2 py-2 text-left font-medium">Name</th>
                  <th className="px-2 py-2 text-left font-medium">Unit</th>
                  <th className="px-2 py-2 text-right font-medium">Opening (BHD / %)</th>
                  <th className="px-2 py-2 text-right font-medium">Current (BHD / %)</th>
                  <th className="w-10 px-1 py-2"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {components.map(component => (
                  <tr key={component.id}>
                    <td className="px-2 py-2">
                      <select
                        aria-label={`${component.name || "Salary component"} type`}
                        disabled={component.id === "basic-salary"}
                        value={component.type}
                        onChange={event => updateComponent(component.id, { type: event.target.value })}
                        className="w-full rounded-lg border bg-background px-2 py-1.5 text-xs"
                      >
                        <option>Allowance</option><option>Deduction</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        aria-label={`${component.name || "Salary component"} name`}
                        value={component.name}
                        disabled={component.id === "basic-salary"}
                        onChange={event => updateComponent(component.id, { name: event.target.value })}
                        className="h-8 min-w-36 rounded-lg px-2 text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        aria-label={`${component.name || "Salary component"} unit`}
                        disabled={component.id === "basic-salary"}
                        value={component.unit}
                        onChange={event => updateComponent(component.id, { unit: event.target.value })}
                        className="w-full rounded-lg border bg-background px-2 py-1.5 text-xs"
                      >
                        <option>Monthly</option><option>Hourly</option><option>Percentage</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        aria-label={`${component.name || "Salary component"} opening amount`}
                        type="number" min="0" step="0.001"
                        value={component.openingAmount}
                        onChange={event => updateComponent(component.id, { openingAmount: Number(event.target.value || 0) })}
                        className="h-8 min-w-28 rounded-lg px-2 text-right text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      {component.id === "basic-salary" || component.name.toLowerCase() === "basic salary" ? (
                        <Input
                          aria-label="Basic Salary current amount"
                          aria-invalid={Boolean(errors.basicSalary)}
                          type="number" min="0" step="0.001"
                          value={form.basicSalary ?? 0}
                          onChange={event => setBasicSalary(Number(event.target.value || 0))}
                          className={`h-8 min-w-28 rounded-lg px-2 text-right text-xs ${errors.basicSalary ? "border-destructive" : ""}`}
                        />
                      ) : (
                        <Input
                          aria-label={`${component.name || "Salary component"} current amount`}
                          type="number" min="0" step="0.001"
                          value={component.currentAmount}
                          onChange={event => updateComponent(component.id, { currentAmount: Number(event.target.value || 0) })}
                          className="h-8 min-w-28 rounded-lg px-2 text-right text-xs"
                        />
                      )}
                    </td>
                    <td className="px-1 py-2 text-center">
                      {component.id !== "basic-salary" && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${component.name || "salary component"}`}
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => setDetail("salaryComponents", components.filter(row => row.id !== component.id))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {errors.basicSalary && <p className="text-xs text-destructive">{errors.basicSalary}</p>}

          <div className="flex flex-wrap justify-end gap-6 rounded-xl bg-muted/30 px-4 py-3 text-sm">
            <div><span className="text-muted-foreground">Opening Gross Salary</span><strong className="ml-2">BHD {monthlyGrossSalary(components, "openingAmount").toFixed(3)}</strong></div>
            <div><span className="text-muted-foreground">Current Gross Salary</span><strong className="ml-2">BHD {monthlyGrossSalary(components, "currentAmount").toFixed(3)}</strong></div>
          </div>
          <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
            Payroll continues to use the employee’s Basic Salary only. Other allowances, deductions, percentages, and costs are saved as employee-master details and are not automatically applied to payroll.
          </p>
        </div>
      )}
    </div>
  );
}
