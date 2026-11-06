import { RESTAURANT_OUTLETS } from "./outlets";

export type EmployeeSalaryComponent = {
  id: string;
  type: "Allowance" | "Deduction";
  unit: "Monthly" | "Hourly" | "Percentage";
  name: string;
  openingAmount: number;
  currentAmount: number;
};

export type EmployeeHrDetails = {
  [key: string]: unknown;
  salaryComponents?: EmployeeSalaryComponent[];
  documents?: {
    id: string;
    documentType: string;
    cutoffNumber: string;
    cutoffIssueDate: string;
    cutoffExpiryDate: string;
    currentNumber: string;
    currentIssueDate: string;
    currentExpiryDate: string;
    heldBy: string;
  }[];
};

export type EmployeeRecordInput = {
  empId?: string;
  fullName: string;
  cprNumber: string;
  passportNumber: string | null;
  visaNumber: string | null;
  nationality: string;
  department: string;
  branch: string;
  manager: string | null;
  jobTitle: string;
  dateOfJoining: string;
  status: "Active" | "On Leave" | "Inactive";
  basicSalary: number;
  employmentType: "Full-time" | "Part-time" | "Contract";
  phone: string | null;
  email: string | null;
  hrDetails: EmployeeHrDetails;
};

const isFiniteNonNegative = (value: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;

function isoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function optionalText(value: unknown, label: string, max: number): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) throw new Error(`${label} must be at most ${max} characters.`);
  return value.trim();
}

function requiredText(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || value.trim().length < 2 || value.trim().length > max) {
    throw new Error(`${label} is required and must be at most ${max} characters.`);
  }
  return value.trim();
}

function parseHrDetails(value: unknown): EmployeeHrDetails {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Employee HR details are invalid.");
  const details = value as Record<string, unknown>;
  const textFields = [
    ["arabicName", 200], ["division", 100], ["qprJobTitle", 120], ["startDate", 10],
    ["grade", 80], ["loginUser", 120], ["sponsor", 160], ["workLocation", 160],
    ["dateOfBirth", 10], ["gender", 40], ["maritalStatus", 40], ["payType", 60],
    ["bankName", 120], ["bankAccount", 80], ["accountName", 120], ["iban", 80],
    ["probationConfirmedDate", 10], ["passportReference", 120],
  ] as const;
  for (const [field, maxLength] of textFields) {
    const text = details[field];
    if (text != null && (typeof text !== "string" || text.length > maxLength)) {
      throw new Error(`${field} must be at most ${maxLength} characters.`);
    }
  }
  for (const field of ["startDate", "dateOfBirth", "probationConfirmedDate"] as const) {
    const date = details[field];
    if (date != null && date !== "" && !isoDate(date)) throw new Error(`${field} must be a valid date.`);
  }
  if (details.dateOfBirth && isoDate(details.dateOfBirth) && details.dateOfBirth > new Date().toISOString().slice(0, 10)) {
    throw new Error("Date of birth cannot be in the future.");
  }
  if (details.workingHoursPerDay != null && !isFiniteNonNegative(details.workingHoursPerDay, 24)) {
    throw new Error("Working hours per day must be between 0 and 24.");
  }
  if (details.probationMonths != null && !isFiniteNonNegative(details.probationMonths, 60)) {
    throw new Error("Probation period must be between 0 and 60 months.");
  }
  if (details.onCostPercent != null && !isFiniteNonNegative(details.onCostPercent, 1000)) {
    throw new Error("On Cost must be between 0 and 1000 percent.");
  }
  if (details.internalCost != null && !isFiniteNonNegative(details.internalCost, 1_000_000_000_000)) {
    throw new Error("Internal Cost must be a non-negative amount.");
  }
  for (const field of ["emailPayroll", "registeredInLmra", "temporary", "leftEmployee", "probationConfirmed"] as const) {
    if (details[field] != null && typeof details[field] !== "boolean") throw new Error(`${field} must be true or false.`);
  }
  if (details.probationConfirmed && !details.probationConfirmedDate) {
    throw new Error("Enter the probation confirmation date when probation is confirmed.");
  }

  let salaryComponents: EmployeeSalaryComponent[] | undefined;
  if (details.salaryComponents != null) {
    if (!Array.isArray(details.salaryComponents) || details.salaryComponents.length > 100) {
      throw new Error("Salary components must contain no more than 100 rows.");
    }
    salaryComponents = [];
    const ids = new Set<string>();
    for (const raw of details.salaryComponents) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("A salary component is invalid.");
      const component = raw as Record<string, unknown>;
      if (typeof component.id !== "string" || !component.id.trim() || component.id.length > 80 ||
          ids.has(component.id) ||
          (component.type !== "Allowance" && component.type !== "Deduction") ||
          (component.unit !== "Monthly" && component.unit !== "Hourly" && component.unit !== "Percentage") ||
          typeof component.name !== "string" || !component.name.trim() || component.name.length > 100 ||
          !isFiniteNonNegative(component.openingAmount, 1_000_000_000_000) ||
          !isFiniteNonNegative(component.currentAmount, 1_000_000_000_000)) {
        throw new Error("Each salary component needs a unique ID, name, valid type/unit, and non-negative amounts.");
      }
      ids.add(component.id);
      salaryComponents.push({
        id: component.id,
        type: component.type,
        unit: component.unit,
        name: component.name.trim(),
        openingAmount: Number(component.openingAmount),
        currentAmount: Number(component.currentAmount),
      });
    }
    const basicSalaryRows = salaryComponents.filter(component =>
      component.id === "basic-salary" || component.name.toLowerCase() === "basic salary",
    );
    if (basicSalaryRows.length > 1 ||
        (basicSalaryRows.length === 1 &&
          (basicSalaryRows[0].type !== "Allowance" || basicSalaryRows[0].unit !== "Monthly"))) {
      throw new Error("Basic Salary must be one monthly allowance.");
    }
  }

  let documents: EmployeeHrDetails["documents"];
  if (details.documents != null) {
    if (!Array.isArray(details.documents) || details.documents.length > 50) {
      throw new Error("Documents must contain no more than 50 rows.");
    }
    documents = [];
    const ids = new Set<string>();
    for (const raw of details.documents) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("A document row is invalid.");
      const document = raw as Record<string, unknown>;
      if (typeof document.id !== "string" || !document.id.trim() || document.id.length > 80 ||
          ids.has(document.id) ||
          typeof document.documentType !== "string" || !document.documentType.trim() || document.documentType.length > 100) {
        throw new Error("Each document needs a unique row ID and document type.");
      }
      ids.add(document.id);
      for (const field of ["cutoffNumber", "currentNumber", "heldBy"] as const) {
        if (document[field] != null && (typeof document[field] !== "string" || document[field].length > 120)) {
          throw new Error(`${field} must be at most 120 characters.`);
        }
      }
      const dateFields = ["cutoffIssueDate", "cutoffExpiryDate", "currentIssueDate", "currentExpiryDate"] as const;
      for (const field of dateFields) {
        if (document[field] != null && document[field] !== "" && !isoDate(document[field])) {
          throw new Error(`${document.documentType} ${field} must be a valid date.`);
        }
      }
      for (const [issue, expiry] of [
        ["cutoffIssueDate", "cutoffExpiryDate"],
        ["currentIssueDate", "currentExpiryDate"],
      ] as const) {
        const issueDate = String(document[issue] ?? "");
        const expiryDate = String(document[expiry] ?? "");
        if (issueDate && expiryDate && expiryDate < issueDate) {
          throw new Error(`${document.documentType} expiry date cannot be before its issue date.`);
        }
      }
      documents.push({
        id: document.id,
        documentType: document.documentType.trim(),
        cutoffNumber: String(document.cutoffNumber ?? ""),
        cutoffIssueDate: String(document.cutoffIssueDate ?? ""),
        cutoffExpiryDate: String(document.cutoffExpiryDate ?? ""),
        currentNumber: String(document.currentNumber ?? ""),
        currentIssueDate: String(document.currentIssueDate ?? ""),
        currentExpiryDate: String(document.currentExpiryDate ?? ""),
        heldBy: String(document.heldBy ?? ""),
      });
    }
  }

  return {
    arabicName: details.arabicName as string | undefined,
    division: details.division as string | undefined,
    qprJobTitle: details.qprJobTitle as string | undefined,
    startDate: details.startDate as string | undefined,
    workingHoursPerDay: details.workingHoursPerDay as number | null | undefined,
    grade: details.grade as string | undefined,
    probationMonths: details.probationMonths as number | null | undefined,
    loginUser: details.loginUser as string | undefined,
    sponsor: details.sponsor as string | undefined,
    workLocation: details.workLocation as string | undefined,
    emailPayroll: details.emailPayroll as boolean | undefined,
    onCostPercent: details.onCostPercent as number | undefined,
    internalCost: details.internalCost as number | undefined,
    salaryComponents,
    dateOfBirth: details.dateOfBirth as string | undefined,
    gender: details.gender as string | undefined,
    maritalStatus: details.maritalStatus as string | undefined,
    payType: details.payType as string | undefined,
    bankName: details.bankName as string | undefined,
    bankAccount: details.bankAccount as string | undefined,
    accountName: details.accountName as string | undefined,
    iban: details.iban as string | undefined,
    registeredInLmra: details.registeredInLmra as boolean | undefined,
    temporary: details.temporary as boolean | undefined,
    leftEmployee: details.leftEmployee as boolean | undefined,
    probationConfirmed: details.probationConfirmed as boolean | undefined,
    probationConfirmedDate: details.probationConfirmedDate as string | undefined,
    passportReference: details.passportReference as string | undefined,
    documents,
  };
}

export function validateEmployeeRecord(value: unknown):
  | { ok: true; value: EmployeeRecordInput }
  | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "Employee details are invalid." };
  const body = value as Record<string, unknown>;
  try {
    const fullName = requiredText(body.fullName ?? body.name, "Staff name", 160);
    const cprNumber = requiredText(body.cprNumber, "CPR number", 80);
    const nationality = requiredText(body.nationality, "Nationality", 80);
    const department = requiredText(body.department, "Department", 100);
    const branch = requiredText(body.branch, "Branch", 80);
    if (!RESTAURANT_OUTLETS.includes(branch as (typeof RESTAURANT_OUTLETS)[number])) {
      throw new Error("Choose one of the active restaurant outlets.");
    }
    const jobTitle = requiredText(body.jobTitle ?? body.position, "Job title", 120);
    const dateOfJoining = body.dateOfJoining ?? body.joinDate;
    if (!isoDate(dateOfJoining)) throw new Error("Date of joining is required and must be a valid date.");
    const status = body.status ?? "Active";
    if (status !== "Active" && status !== "On Leave" && status !== "Inactive") {
      throw new Error("Choose Active, On Leave, or Inactive status.");
    }
    const rawSalary = body.basicSalary == null || body.basicSalary === "" ? 0 : Number(body.basicSalary);
    if (!isFiniteNonNegative(rawSalary, 999_999_999.999)) throw new Error("Basic Salary must be a non-negative amount with at most three decimal places.");
    if (Math.round(rawSalary * 1000) / 1000 !== rawSalary) throw new Error("Basic Salary can have at most three decimal places.");
    const employmentType = body.employmentType ?? "Full-time";
    if (employmentType !== "Full-time" && employmentType !== "Part-time" && employmentType !== "Contract") {
      throw new Error("Choose Full-time, Part-time, or Contract employment.");
    }
    const email = optionalText(body.email, "Email", 254);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
    const phone = optionalText(body.phone, "Phone", 50);
    const manager = optionalText(body.manager, "Manager", 160);
    const empId = optionalText(body.empId ?? body.employeeId, "Staff number", 80) ?? undefined;
    const passportNumber = optionalText(body.passportNumber, "Passport number", 80);
    const visaNumber = optionalText(body.visaNumber, "Visa number", 80);
    const hrDetails = parseHrDetails(body.hrDetails);
    if (hrDetails.leftEmployee && status !== "Inactive") {
      throw new Error("A former employee must have Inactive status.");
    }
    return {
      ok: true,
      value: {
        empId, fullName, cprNumber, passportNumber, visaNumber, nationality, department, branch,
        manager, jobTitle, dateOfJoining, status, basicSalary: rawSalary, employmentType, phone, email, hrDetails,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Employee details are invalid." };
  }
}
