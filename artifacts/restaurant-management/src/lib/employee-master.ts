import type { EmployeeDocumentDetails, EmployeeHrDetails, EmployeeSalaryComponent } from "@/data/shared-data";

export const DEFAULT_SALARY_COMPONENTS: EmployeeSalaryComponent[] = [
  { id: "basic-salary", type: "Allowance", name: "Basic Salary", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "eid-bonus", type: "Allowance", name: "Eid Bonus", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "bonus-allowance", type: "Allowance", name: "Bonus Allowance", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "hourly-salary", type: "Allowance", name: "Hourly Salary", unit: "Hourly", openingAmount: 0, currentAmount: 0 },
  { id: "other-adjustments", type: "Allowance", name: "Other Adjustments", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "other-allowance", type: "Allowance", name: "Other Allowance", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "accommodation-allowance", type: "Allowance", name: "Accommodation Allowance", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "telephone-allowance", type: "Allowance", name: "Telephone Allowance", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "temporary-allowance", type: "Allowance", name: "Temporary Allowance", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "transport-allowance", type: "Allowance", name: "Transport Allowance", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "penalty", type: "Deduction", name: "Penalty", unit: "Monthly", openingAmount: 0, currentAmount: 0 },
  { id: "gosi-salary", type: "Deduction", name: "GOSI Salary", unit: "Percentage", openingAmount: 0, currentAmount: 0 },
];

export const DEFAULT_EMPLOYEE_DOCUMENT_TYPES = ["Employment Agreement", "CPR", "Passport", "Visa"];

export function employeeDocumentsForForm(
  hrDetails: EmployeeHrDetails | undefined,
  core: { cprNumber?: string; passportNumber?: string | null; visaNumber?: string | null } = {},
): EmployeeDocumentDetails[] {
  if (Array.isArray(hrDetails?.documents)) {
    return hrDetails.documents.map(document => ({ ...document }));
  }
  return DEFAULT_EMPLOYEE_DOCUMENT_TYPES.map((documentType, index) => ({
    id: `document-${index + 1}`,
    documentType,
    cutoffNumber: "",
    cutoffIssueDate: "",
    cutoffExpiryDate: "",
    currentNumber: documentType === "CPR" ? core.cprNumber ?? ""
      : documentType === "Passport" ? core.passportNumber ?? ""
      : documentType === "Visa" ? core.visaNumber ?? ""
      : "",
    currentIssueDate: "",
    currentExpiryDate: "",
    heldBy: "",
  }));
}

function roundToThree(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 1000) / 1000;
}

export function employeeSalaryComponents(
  hrDetails: EmployeeHrDetails | undefined,
  basicSalary: number,
): EmployeeSalaryComponent[] {
  const saved = hrDetails?.salaryComponents;
  const components = Array.isArray(saved) && saved.length
    ? saved.map(component => ({
        ...component,
        openingAmount: Number(component.openingAmount ?? 0),
        currentAmount: Number(component.currentAmount ?? 0),
      }))
    : DEFAULT_SALARY_COMPONENTS.map(component => ({ ...component }));
  const basic = components.find(component => component.id === "basic-salary" || component.name.toLowerCase() === "basic salary");
  if (basic) basic.currentAmount = Number(basicSalary || 0);
  else components.unshift({
    id: "basic-salary",
    type: "Allowance",
    name: "Basic Salary",
    unit: "Monthly",
    openingAmount: 0,
    currentAmount: Number(basicSalary || 0),
  });
  return components;
}

export function serializeEmployeeHrDetails(
  hrDetails: EmployeeHrDetails | undefined,
  basicSalary: number,
): EmployeeHrDetails {
  const details = hrDetails ?? {};
  return {
    ...details,
    workingHoursPerDay: details.workingHoursPerDay == null ? null : Number(details.workingHoursPerDay),
    probationMonths: details.probationMonths == null ? null : Number(details.probationMonths),
    onCostPercent: roundToThree(Number(details.onCostPercent ?? 0)),
    internalCost: roundToThree(Number(details.internalCost ?? 0)),
    emailPayroll: Boolean(details.emailPayroll),
    salaryComponents: employeeSalaryComponents(details, basicSalary).map(component => ({
      ...component,
      openingAmount: roundToThree(Number(component.openingAmount || 0)),
      currentAmount: component.id === "basic-salary" || component.name.toLowerCase() === "basic salary"
        ? roundToThree(basicSalary)
        : roundToThree(Number(component.currentAmount || 0)),
    })),
  };
}

export function monthlyGrossSalary(
  components: EmployeeSalaryComponent[],
  amount: "openingAmount" | "currentAmount",
): number {
  return components
    .filter(component => component.type === "Allowance" && component.unit === "Monthly")
    .reduce((total, component) => total + Number(component[amount] || 0), 0);
}

export function toDateInputValue(value: string | undefined): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}
