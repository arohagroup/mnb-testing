import { pgTable, text, numeric, integer, timestamp } from "drizzle-orm/pg-core";

export const customers = pgTable("customers", {
  id: text("id").primaryKey(),
  type: text("type").notNull().default("Individual"),
  name: text("name").notNull(),
  crNumber: text("cr_number"),
  vatNumber: text("vat_number"),
  billingAddress: text("billing_address"),
  contactPerson: text("contact_person"),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  totalOrders: integer("total_orders").default(0),
  totalSpend: numeric("total_spend", { precision: 12, scale: 3 }).default("0"),
  status: text("status").notNull().default("Active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Customer = typeof customers.$inferSelect;
export type InsertCustomer = typeof customers.$inferInsert;
