import { pgTable, text, jsonb, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { restaurantTables, orders } from "./operations";

export const qrOrderRequests = pgTable("qr_order_requests", {
  id: text("id").primaryKey(),
  tableId: text("table_id").notNull().references(() => restaurantTables.id),
  tableNumber: text("table_number").notNull(),
  branch: text("branch").notNull(),
  items: jsonb("items").notNull(),
  total: numeric("total", { precision: 12, scale: 3 }).notNull(),
  status: text("status").notNull().default("Pending"),
  orderId: text("order_id").references(() => orders.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertQrOrderRequestSchema = createInsertSchema(qrOrderRequests).omit({ createdAt: true, updatedAt: true });
export type InsertQrOrderRequest = z.infer<typeof insertQrOrderRequestSchema>;
export type QrOrderRequest = typeof qrOrderRequests.$inferSelect;
