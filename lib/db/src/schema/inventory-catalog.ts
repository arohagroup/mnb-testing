import { pgTable, text, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const inventoryCatalog = pgTable("inventory_catalog", {
  id: text("id").primaryKey(),
  nameKey: text("name_key").notNull().unique(),
  item: text("item").notNull(),
  category: text("category").notNull(),
  unit: text("unit").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertInventoryCatalogSchema = createInsertSchema(inventoryCatalog).omit({ id: true, createdAt: true });
export type InventoryCatalog = typeof inventoryCatalog.$inferSelect;
export type InsertInventoryCatalog = z.infer<typeof insertInventoryCatalogSchema>;
