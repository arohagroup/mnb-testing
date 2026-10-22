import { pgTable, text, numeric, timestamp, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const salesReturnRefunds = pgTable("sales_return_refunds", {
  id: text("id").primaryKey(),
  returnId: text("return_id").notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  paymentMethodId: text("payment_method_id").notNull(),
  reference: text("reference").notNull().default(""),
  date: date("date", { mode: "string" }).notNull(),
  journalId: text("journal_id").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertSalesReturnRefundSchema = createInsertSchema(salesReturnRefunds).omit({ createdAt: true });
export type InsertSalesReturnRefund = z.infer<typeof insertSalesReturnRefundSchema>;
export type SalesReturnRefund = typeof salesReturnRefunds.$inferSelect;
