import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

export const payrollEntries = pgTable("payroll_entries", {
  id: text("id").primaryKey(),
  employeeId: text("employee_id").notNull(),
  name: text("name").notNull(),
  department: text("department").notNull(),
  branch: text("branch").notNull(),
  period: text("period").notNull().default("July 2026"),
  basicSalary: numeric("basic_salary", { precision: 12, scale: 3 }).notNull().default("0"),
  allowances: numeric("allowances", { precision: 12, scale: 3 }).notNull().default("0"),
  overtime: numeric("overtime", { precision: 12, scale: 3 }).notNull().default("0"),
  deductions: numeric("deductions", { precision: 12, scale: 3 }).notNull().default("0"),
  socialInsurance: numeric("social_insurance", { precision: 12, scale: 3 }).notNull().default("0"),
  status: text("status").notNull().default("Draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PayrollEntry = typeof payrollEntries.$inferSelect;
export type InsertPayrollEntry = typeof payrollEntries.$inferInsert;
