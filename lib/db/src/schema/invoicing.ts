import { createInsertSchema } from "drizzle-zod";
import { date, index, integer, numeric, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { inventoryItems } from "./operations";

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
  inventoryItemId: text("inventory_item_id").references(() => inventoryItems.id),
});

export const invoiceDispatches = pgTable("invoice_dispatches", {
  id: text("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  invoiceId: text("invoice_id").notNull().references(() => backOfficeInvoices.id),
  branch: text("branch").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  totalCost: numeric("total_cost", { precision: 12, scale: 3 }).notNull(),
  status: text("status").notNull().default("Posted"),
  createdBy: text("created_by").notNull().default("system"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("invoice_dispatches_invoice_idx").on(table.invoiceId, table.date),
]);

export const invoiceDispatchLines = pgTable("invoice_dispatch_lines", {
  id: text("id").primaryKey(),
  dispatchId: text("dispatch_id").notNull().references(() => invoiceDispatches.id, { onDelete: "cascade" }),
  invoiceLineId: integer("invoice_line_id").notNull().references(() => invoiceLines.id),
  inventoryItemId: text("inventory_item_id").notNull().references(() => inventoryItems.id),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
  unit: text("unit").notNull(),
  unitCost: numeric("unit_cost", { precision: 12, scale: 3 }).notNull(),
  totalCost: numeric("total_cost", { precision: 12, scale: 3 }).notNull(),
}, table => [
  uniqueIndex("invoice_dispatch_line_unique").on(table.dispatchId, table.invoiceLineId),
  index("invoice_dispatch_lines_invoice_line_idx").on(table.invoiceLineId),
]);

export const insertInvoiceDispatchSchema = createInsertSchema(invoiceDispatches).omit({
  createdAt: true,
});
export const insertInvoiceDispatchLineSchema = createInsertSchema(invoiceDispatchLines);
export type InsertInvoiceDispatch = z.infer<typeof insertInvoiceDispatchSchema>;
export type InvoiceDispatch = typeof invoiceDispatches.$inferSelect;
export type InsertInvoiceDispatchLine = z.infer<typeof insertInvoiceDispatchLineSchema>;
export type InvoiceDispatchLine = typeof invoiceDispatchLines.$inferSelect;

export type BackOfficeInvoice = typeof backOfficeInvoices.$inferSelect;
export type InsertBackOfficeInvoice = typeof backOfficeInvoices.$inferInsert;
export type InvoiceLine = typeof invoiceLines.$inferSelect;
