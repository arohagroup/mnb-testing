import { pgTable, text, numeric, serial, timestamp } from "drizzle-orm/pg-core";

export const backOfficeInvoices = pgTable("back_office_invoices", {
  id: text("id").primaryKey(),
  no: text("no").notNull().unique(),
  date: text("date").notNull(),
  dueDate: text("due_date").notNull(),
  customerId: text("customer_id"),
  customerName: text("customer_name").notNull(),
  branch: text("branch").notNull(),
  status: text("status").notNull().default("Draft"),
  notes: text("notes").default(""),
  subtotal: numeric("subtotal", { precision: 12, scale: 3 }).notNull().default("0"),
  vat: numeric("vat", { precision: 12, scale: 3 }).notNull().default("0"),
  total: numeric("total", { precision: 12, scale: 3 }).notNull().default("0"),
  amountDue: numeric("amount_due", { precision: 12, scale: 3 }).notNull().default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const invoiceLines = pgTable("invoice_lines", {
  id: serial("id").primaryKey(),
  invoiceId: text("invoice_id").notNull().references(() => backOfficeInvoices.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
  unit: text("unit").default("svc"),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
  total: numeric("total", { precision: 12, scale: 3 }).notNull(),
});

export type BackOfficeInvoice = typeof backOfficeInvoices.$inferSelect;
export type InsertBackOfficeInvoice = typeof backOfficeInvoices.$inferInsert;
export type InvoiceLine = typeof invoiceLines.$inferSelect;
