import { pgTable, text, numeric, integer, timestamp } from "drizzle-orm/pg-core";

export const vendors = pgTable("vendors", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  crNumber: text("cr_number"),
  vatNumber: text("vat_number"),
  contactPerson: text("contact_person").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  address: text("address"),
  bankName: text("bank_name"),
  iban: text("iban"),
  paymentTerms: text("payment_terms").notNull().default("Net 30"),
  creditLimit: numeric("credit_limit", { precision: 12, scale: 3 }).default("0"),
  status: text("status").notNull().default("Active"),
  category: text("category").notNull(),
  totalOrders: integer("total_orders").default(0),
  totalSpend: numeric("total_spend", { precision: 12, scale: 3 }).default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Vendor = typeof vendors.$inferSelect;
export type InsertVendor = typeof vendors.$inferInsert;
