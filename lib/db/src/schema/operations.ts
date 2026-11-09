import { sql } from "drizzle-orm";
import { pgTable, text, numeric, integer, timestamp, boolean, unique, uniqueIndex, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { inventoryCatalog } from "./inventory-catalog";

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  orderNo: text("order_no").notNull(),
  date: text("date").notNull(),         // YYYY-MM-DD
  dayOfWeek: text("day_of_week").notNull(), // Mon, Tue, …, Sun
  location: text("location").notNull(),
  tableNo: text("table_no").notNull(),
  amount: numeric("amount", { precision: 10, scale: 3 }).notNull(),
  status: text("status").notNull(),     // Served | Preparing | Ready
  createdAt: timestamp("created_at").defaultNow(),
});

export const orderPayments = pgTable("order_payments", {
  id: text("id").primaryKey(),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  paymentMethodId: text("payment_method_id").notNull(),
  methodType: text("method_type").notNull(),
  methodName: text("method_name").notNull(),
  amount: numeric("amount", { precision: 10, scale: 3 }).notNull(),
  tenderedAmount: numeric("tendered_amount", { precision: 10, scale: 3 }).notNull(),
  changeAmount: numeric("change_amount", { precision: 10, scale: 3 }).notNull().default("0"),
  reference: text("reference"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertOrderPaymentSchema = createInsertSchema(orderPayments).omit({ id: true, createdAt: true });
export type InsertOrderPayment = z.infer<typeof insertOrderPaymentSchema>;
export type OrderPayment = typeof orderPayments.$inferSelect;

export const restaurantTables = pgTable("restaurant_tables", {
  id: text("id").primaryKey(),
  number: text("number").notNull(),
  zone: text("zone").notNull(),
  location: text("location").notNull(),
  capacity: integer("capacity").notNull(),
  status: text("status").notNull(),     // Available | Occupied | Reserved
  bill: numeric("bill", { precision: 10, scale: 3 }),
  seated: text("seated"),
  reservationName: text("reservation_name"),
  reservationTime: text("reservation_time"),
});

export const inventoryItems = pgTable("inventory_items", {
  id: text("id").primaryKey(),
  catalogId: text("catalog_id").references(() => inventoryCatalog.id, { onDelete: "restrict" }),
  item: text("item").notNull(),
  category: text("category").notNull(),
  currentStock: text("current_stock").notNull(),
  minStock: text("min_stock").notNull(),
  unit: text("unit").notNull(),
  location: text("location").notNull(),
  status: text("status").notNull(),     // Critical | Low | OK
  unitCost: numeric("unit_cost").default("0"),
}, table => [
  uniqueIndex("inventory_catalog_branch_unique")
    .on(table.catalogId, sql`lower(btrim(${table.location}))`)
    .where(sql`${table.catalogId} IS NOT NULL`),
]);

export const inventoryTransactions = pgTable("inventory_transactions", {
  id: text("id").primaryKey(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  eventType: text("event_type").notNull(),
  lineNo: integer("line_no").notNull().default(0),
  itemName: text("item_name").notNull(),
  branch: text("branch").notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
  unit: text("unit"),
  unitCost: numeric("unit_cost", { precision: 14, scale: 3 }),
  inventoryItemId: text("inventory_item_id"),
  status: text("status").notNull().default("NeedsReview"),
  reason: text("reason"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type InventoryTransaction = typeof inventoryTransactions.$inferSelect;

export const inventoryUnitSettings = pgTable("inventory_unit_settings", {
  unitKey: text("unit_key").primaryKey(),
  unitName: text("unit_name").notNull(),
  isVisible: boolean("is_visible").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryItemUnitConversions = pgTable("inventory_item_unit_conversions", {
  id: text("id").primaryKey(),
  branchKey: text("branch_key").notNull(),
  branchName: text("branch_name").notNull(),
  itemKey: text("item_key").notNull(),
  itemName: text("item_name").notNull(),
  inventoryUnitKey: text("inventory_unit_key").notNull(),
  inventoryUnit: text("inventory_unit").notNull(),
  receivingUnitKey: text("receiving_unit_key").notNull(),
  receivingUnit: text("receiving_unit").notNull(),
  factor: numeric("factor", { precision: 14, scale: 6 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by"),
  updatedBy: text("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("inventory_item_unit_conversions_unique")
    .on(table.itemKey, table.inventoryUnitKey, table.receivingUnitKey, table.branchKey),
  check("inventory_item_unit_conversions_branch_required", sql`length(btrim(${table.branchKey})) > 0`),
  check("inventory_item_unit_conversions_factor_positive", sql`${table.factor} > 0`),
]);

export const insertInventoryUnitSettingsSchema = createInsertSchema(inventoryUnitSettings).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertInventoryUnitSettings = z.infer<typeof insertInventoryUnitSettingsSchema>;
export type InventoryUnitSettings = typeof inventoryUnitSettings.$inferSelect;

export const inventoryCategorySettings = pgTable("inventory_category_settings", {
  categoryKey: text("category_key").primaryKey(),
  categoryName: text("category_name").notNull(),
  isVisible: boolean("is_visible").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertInventoryCategorySettingsSchema = createInsertSchema(inventoryCategorySettings).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertInventoryCategorySettings = z.infer<typeof insertInventoryCategorySettingsSchema>;
export type InventoryCategorySettings = typeof inventoryCategorySettings.$inferSelect;
