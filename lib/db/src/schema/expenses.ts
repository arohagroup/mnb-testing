import { pgTable, text, numeric, timestamp } from "drizzle-orm/pg-core";

export const expenses = pgTable("expenses", {
  id: text("id").primaryKey(),
  no: text("no").notNull().unique(),
  date: text("date").notNull(),
  branch: text("branch").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  method: text("method").notNull().default("Bank Transfer"),
  supplier: text("supplier").notNull(),
  reference: text("reference"),
  paymentStatus: text("payment_status").default("Unpaid"),
  paymentAccountId: text("payment_account_id"),
  paymentBankAccountId: text("payment_bank_account_id"),
  paymentDate: text("payment_date"),
  paymentReference: text("payment_reference"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  paidById: text("paid_by_id"),
  paidBy: text("paid_by"),
  approvalStatus: text("approval_status").notNull().default("Approved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Expense = typeof expenses.$inferSelect;
export type InsertExpense = typeof expenses.$inferInsert;
