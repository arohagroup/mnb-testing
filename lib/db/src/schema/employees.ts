import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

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
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Employee = typeof employees.$inferSelect;
export type InsertEmployee = typeof employees.$inferInsert;
