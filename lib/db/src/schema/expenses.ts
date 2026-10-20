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
  approvalStatus: text("approval_status").notNull().default("Approved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Expense = typeof expenses.$inferSelect;
export type InsertExpense = typeof expenses.$inferInsert;
