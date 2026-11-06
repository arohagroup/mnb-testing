import { pgTable, text, numeric, timestamp, jsonb } from "drizzle-orm/pg-core";

export type EmployeeSalaryComponent = {
  id: string;
  type: "Allowance" | "Deduction";
  name: string;
  unit: "Monthly" | "Hourly" | "Percentage";
  openingAmount: number;
  currentAmount: number;
};

export type EmployeeDocumentDetails = {
  id: string;
  documentType: string;
  cutoffNumber: string;
  cutoffIssueDate: string;
  cutoffExpiryDate: string;
  currentNumber: string;
  currentIssueDate: string;
  currentExpiryDate: string;
  heldBy: string;
};

export type EmployeeHrDetails = {
  arabicName?: string;
  division?: string;
  qprJobTitle?: string;
  startDate?: string;
  workingHoursPerDay?: number | null;
  grade?: string;
  probationMonths?: number | null;
  loginUser?: string;
  sponsor?: string;
  workLocation?: string;
  emailPayroll?: boolean;
  onCostPercent?: number;
  internalCost?: number;
  salaryComponents?: EmployeeSalaryComponent[];
  dateOfBirth?: string;
  gender?: string;
  maritalStatus?: string;
  payType?: string;
  bankName?: string;
  bankAccount?: string;
  accountName?: string;
  iban?: string;
  registeredInLmra?: boolean;
  temporary?: boolean;
  leftEmployee?: boolean;
  probationConfirmed?: boolean;
  probationConfirmedDate?: string;
  passportReference?: string;
  documents?: EmployeeDocumentDetails[];
};

export const employees = pgTable("employees", {
  id: text("id").primaryKey(),
  empId: text("emp_id").notNull().unique(),
  fullName: text("full_name").notNull(),
  cprNumber: text("cpr_number").notNull(),
  passportNumber: text("passport_number"),
  visaNumber: text("visa_number"),
  nationality: text("nationality").notNull(),
  department: text("department").notNull(),
  branch: text("branch").notNull(),
  manager: text("manager"),
  jobTitle: text("job_title").notNull(),
  dateOfJoining: text("date_of_joining").notNull(),
  status: text("status").notNull().default("Active"),
  basicSalary: numeric("basic_salary", { precision: 12, scale: 3 }).notNull().default("0"),
  employmentType: text("employment_type").default("Full-time"),
  phone: text("phone"),
  email: text("email"),
  hrDetails: jsonb("hr_details").$type<EmployeeHrDetails>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Employee = typeof employees.$inferSelect;
export type InsertEmployee = typeof employees.$inferInsert;
