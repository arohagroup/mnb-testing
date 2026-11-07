import { pgTable, text, date, numeric, timestamp, jsonb, boolean, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { accounts, journalEntries } from "./finance";

export const openingBalanceBatches = pgTable("opening_balance_batches", {
  id: text("id").primaryKey(),
  no: text("no").notNull().unique(),
  kind: text("kind").notNull(),
  branch: text("branch").notNull(),
  controlAccountId: text("control_account_id").references(() => accounts.id, { onDelete: "restrict" }),
  offsetAccountId: text("offset_account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("Draft"),
  createdById: text("created_by_id").notNull(),
  createdBy: text("created_by").notNull(),
  comment: text("comment").notNull().default(""),
  history: jsonb("history").notNull().default("[]"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const openingBalanceLines = pgTable("opening_balance_lines", {
  id: text("id").primaryKey(),
  batchId: text("batch_id").notNull().references(() => openingBalanceBatches.id, { onDelete: "cascade" }),
  date: date("date", { mode: "string" }).notNull(),
  division: text("division").notNull(),
  entityId: text("entity_id").notNull(),
  accountCode: text("account_code").notNull(),
  accountName: text("account_name").notNull(),
  ledgerAccountId: text("ledger_account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
  transactionNo: text("transaction_no").notNull(),
  reference: text("reference").notNull().default(""),
  description: text("description").notNull().default(""),
  debit: numeric("debit", { precision: 14, scale: 3 }).notNull(),
  credit: numeric("credit", { precision: 14, scale: 3 }).notNull(),
  dedupKey: text("dedup_key").notNull(),
  posted: boolean("posted").notNull().default(false),
  journalId: text("journal_id").references(() => journalEntries.id, { onDelete: "restrict" }),
}, table => [
  index("opening_balance_lines_batch_idx").on(table.batchId),
  uniqueIndex("opening_balance_lines_posted_key_unique").on(table.dedupKey).where(sql`${table.posted}=true`),
]);

export const openingBalanceSettlements = pgTable("opening_balance_settlements", {
  id: text("id").primaryKey(),
  lineId: text("line_id").notNull().references(() => openingBalanceLines.id, { onDelete: "restrict" }),
  date: date("date", { mode: "string" }).notNull(),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  cashAccountId: text("cash_account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
  reference: text("reference").notNull(),
  status: text("status").notNull().default("Pending"),
  createdById: text("created_by_id").notNull(),
  createdBy: text("created_by").notNull(),
  comment: text("comment").notNull().default(""),
  journalId: text("journal_id").references(() => journalEntries.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [index("opening_balance_settlements_line_idx").on(table.lineId)]);

export const insertOpeningBalanceBatchSchema = createInsertSchema(openingBalanceBatches);
export const insertOpeningBalanceLineSchema = createInsertSchema(openingBalanceLines);
export const insertOpeningBalanceSettlementSchema = createInsertSchema(openingBalanceSettlements);
export type OpeningBalanceBatch = typeof openingBalanceBatches.$inferSelect;
export type OpeningBalanceLine = typeof openingBalanceLines.$inferSelect;
export type OpeningBalanceSettlement = typeof openingBalanceSettlements.$inferSelect;
