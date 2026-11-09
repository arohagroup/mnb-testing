import { pgTable, text, numeric, integer, serial, timestamp } from "drizzle-orm/pg-core";
import { inventoryCatalog } from "./inventory-catalog";

export const purchaseOrders = pgTable("purchase_orders", {
  id: text("id").primaryKey(),
  no: text("no").notNull().unique(),
  date: text("date").notNull(),
  vendorId: text("vendor_id"),
  vendorName: text("vendor_name").notNull(),
  branch: text("branch").notNull(),
  status: text("status").notNull().default("Draft"),
  notes: text("notes").default(""),
  deliveryDate: text("delivery_date").default(""),
  total: numeric("total", { precision: 12, scale: 3 }).notNull().default("0"),
  vatRate: numeric("vat_rate", { precision: 7, scale: 3 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrderLines = pgTable("purchase_order_lines", {
  id: serial("id").primaryKey(),
  catalogId: text("catalog_id").references(() => inventoryCatalog.id, { onDelete: "restrict" }),
  poId: text("po_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  item: text("item").notNull(),
  qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
  unit: text("unit").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
  total: numeric("total", { precision: 12, scale: 3 }).notNull(),
});

export const vendorPayments = pgTable("vendor_payments", {
  id: text("id").primaryKey(),
  no: text("no").notNull().unique(),
  date: text("date").notNull(),
  vendorId: text("vendor_id"),
  vendorName: text("vendor_name").notNull(),
  poRef: text("po_ref"),
  purchaseInvoiceId: integer("purchase_invoice_id"),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  method: text("method").notNull(),
  bank: text("bank"),
  reference: text("reference").notNull(),
  status: text("status").notNull().default("Pending"),
  currency: text("currency").default("BHD"),
  notes: text("notes").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PurchaseOrder = typeof purchaseOrders.$inferSelect;
export type InsertPurchaseOrder = typeof purchaseOrders.$inferInsert;
export type PurchaseOrderLine = typeof purchaseOrderLines.$inferSelect;
export type VendorPayment = typeof vendorPayments.$inferSelect;
export type InsertVendorPayment = typeof vendorPayments.$inferInsert;
