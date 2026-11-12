import { date, check, index, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const deliveryPlatformPayouts = pgTable("delivery_platform_payouts", {
  id: text("id").primaryKey(),
  platform: text("platform").notNull(),
  branch: text("branch").notNull(),
  payoutDate: date("payout_date", { mode: "string" }).notNull(),
  periodFrom: date("period_from", { mode: "string" }).notNull(),
  periodTo: date("period_to", { mode: "string" }).notNull(),
  amountReceived: numeric("amount_received", { precision: 13, scale: 3 }).notNull(),
  platformFees: numeric("platform_fees", { precision: 13, scale: 3 }).notNull().default("0"),
  adjustments: numeric("adjustments", { precision: 13, scale: 3 }).notNull().default("0"),
  payoutReference: text("payout_reference").notNull(),
  bankReference: text("bank_reference").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdById: text("created_by_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("delivery_platform_payouts_amount_positive", sql`${table.amountReceived} > 0`),
  check("delivery_platform_payouts_fees_nonnegative", sql`${table.platformFees} >= 0`),
  uniqueIndex("delivery_platform_payouts_reference_uq").on(table.platform, table.branch, table.payoutReference),
  index("delivery_platform_payouts_branch_date_idx").on(table.branch, table.payoutDate),
]);

export type DeliveryPlatformPayout = typeof deliveryPlatformPayouts.$inferSelect;
export type InsertDeliveryPlatformPayout = typeof deliveryPlatformPayouts.$inferInsert;
