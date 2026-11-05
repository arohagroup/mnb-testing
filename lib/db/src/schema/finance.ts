import { pgTable, text, numeric, timestamp, jsonb, unique, boolean, primaryKey, integer, uniqueIndex } from "drizzle-orm/pg-core";

export const accountClassifications = pgTable("account_classifications", {
  accountType: text("account_type").notNull(),
  name: text("name").notNull(),
}, table => [primaryKey({ columns: [table.accountType, table.name] })]);

export const accounts = pgTable("accounts", {
  id:          text("id").primaryKey(),
  code:        text("code").notNull(),
  name:        text("name").notNull(),
  type:        text("type").notNull(),
  classification: text("classification"),
  isGroupAccount: boolean("is_group_account").notNull().default(false),
  parentId:    text("parent_id"),
  branch:      text("branch").notNull().default("Head Office"),
  status:      text("status").notNull().default("Active"),
  createdBy:   text("created_by").notNull().default("Admin"),
  createdDate: text("created_date").notNull(),
  balance:     numeric("balance", { precision: 14, scale: 3 }).notNull().default("0"),
  createdAt:   timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:   timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [uniqueIndex("accounts_code_branch_unique").on(table.code, table.branch)]);

export const journalEntries = pgTable("journal_entries", {
  id:             text("id").primaryKey(),
  no:             text("no").notNull().unique(),
  date:           text("date").notNull(),
  branch:         text("branch").notNull(),
  voucherType:    text("voucher_type").notNull().default("JV"),
  referenceNo:    text("reference_no").notNull().default(""),
  description:    text("description").notNull(),
  status:         text("status").notNull().default("Draft"),
  createdBy:      text("created_by").notNull(),
  lines:          jsonb("lines").notNull().default("[]"),
  approvalHistory: jsonb("approval_history").notNull().default("[]"),
  createdAt:      timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:      timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const financePostingEvents = pgTable("finance_posting_events", {
  id: text("id").primaryKey(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  eventType: text("event_type").notNull(),
  journalId: text("journal_id"),
  status: text("status").notNull().default("NeedsReview"),
  reason: text("reason"),
  sourcePayload: jsonb("source_payload").notNull().default("{}"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  sourceEventUnique: unique("finance_posting_events_source_event_unique").on(table.sourceType, table.sourceId, table.eventType),
}));

export const cashierAdjustments = pgTable("cashier_adjustments", {
  id:           text("id").primaryKey(),
  no:           text("no").notNull().unique(),
  date:         text("date").notNull(),
  branch:       text("branch").notNull(),
  cashier:      text("cashier").notNull(),
  shift:        text("shift").notNull(),
  expectedCash: numeric("expected_cash", { precision: 12, scale: 3 }).notNull(),
  actualCash:   numeric("actual_cash",   { precision: 12, scale: 3 }).notNull(),
  type:         text("type").notNull(),
  debitAccountId: text("debit_account_id").references(() => accounts.id, { onDelete: "restrict" }),
  creditAccountId: text("credit_account_id").references(() => accounts.id, { onDelete: "restrict" }),
  status:       text("status").notNull().default("Legacy"),
  submittedById: text("submitted_by_id"),
  postedJournalId: text("posted_journal_id").references(() => journalEntries.id, { onDelete: "restrict" }),
  reversalJournalId: text("reversal_journal_id").references(() => journalEntries.id, { onDelete: "set null" }),
  reversalReason: text("reversal_reason"),
  approvalHistory: jsonb("approval_history").notNull().default("[]"),
  approvedBy:   text("approved_by").notNull().default(""),
  remarks:      text("remarks").notNull().default(""),
  createdAt:    timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:    timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cashClosings = pgTable("cash_closings", {
  id:               text("id").primaryKey(),
  no:               text("no").notNull().unique(),
  date:             text("date").notNull(),
  cashier:          text("cashier").notNull(),
  branch:           text("branch").notNull(),
  shift:            text("shift").notNull(),
  openingCash:      numeric("opening_cash",       { precision: 12, scale: 3 }).notNull().default("0"),
  cashSales:        numeric("cash_sales",         { precision: 12, scale: 3 }).notNull().default("0"),
  cardSales:        numeric("card_sales",         { precision: 12, scale: 3 }).notNull().default("0"),
  benefitPaySales:  numeric("benefit_pay_sales",  { precision: 12, scale: 3 }).notNull().default("0"),
  totalSales:       numeric("total_sales",        { precision: 12, scale: 3 }).notNull().default("0"),
  expectedCash:     numeric("expected_cash",      { precision: 12, scale: 3 }).notNull().default("0"),
  closingCash:      numeric("closing_cash",       { precision: 12, scale: 3 }).notNull().default("0"),
  difference:       numeric("difference",         { precision: 12, scale: 3 }).notNull().default("0"),
  status:           text("status").notNull().default("Balanced"),
  notes:            text("notes").notNull().default(""),
  createdAt:        timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:        timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pettyCashVouchers = pgTable("petty_cash_vouchers", {
  id:          text("id").primaryKey(),
  no:          text("no").notNull().unique(),
  date:        text("date").notNull(),
  category:    text("category").notNull(),
  amount:      numeric("amount", { precision: 12, scale: 3 }).notNull(),
  description: text("description").notNull(),
  branch:      text("branch").notNull(),
  payee:       text("payee").notNull().default(""),
  status:      text("status").notNull().default("Paid"),
  currency:    text("currency").notNull().default("BHD"),
  reference:   text("reference").notNull().default(""),
  pettyCashAccountId: text("petty_cash_account_id"),
  narration:   text("narration").notNull().default(""),
  netAmount:   numeric("net_amount", { precision: 14, scale: 3 }).notNull().default("0"),
  vatAmount:   numeric("vat_amount", { precision: 14, scale: 3 }).notNull().default("0"),
  createdAt:   timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:   timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pettyCashVoucherLines = pgTable("petty_cash_voucher_lines", {
  id: text("id").primaryKey(),
  voucherId: text("voucher_id").notNull().references(() => pettyCashVouchers.id, { onDelete: "cascade" }),
  lineNo: integer("line_no").notNull(),
  date: text("date").notNull(),
  expenseAccountId: text("expense_account_id").notNull(),
  description: text("description").notNull(),
  reference: text("reference").notNull().default(""),
  outlet: text("outlet").notNull().default(""),
  vatCode: text("vat_code").notNull(),
  vatRate: numeric("vat_rate", { precision: 7, scale: 3 }).notNull().default("0"),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  vatAmount: numeric("vat_amount", { precision: 14, scale: 3 }).notNull().default("0"),
  total: numeric("total", { precision: 14, scale: 3 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  voucherLineUnique: unique("petty_cash_voucher_lines_voucher_line_unique").on(table.voucherId, table.lineNo),
}));

export const fixedAssets = pgTable("fixed_assets", {
  id:             text("id").primaryKey(),
  code:           text("code").notNull().unique(),
  name:           text("name").notNull(),
  category:       text("category").notNull(),
  purchaseDate:   text("purchase_date").notNull(),
  purchaseValue:  numeric("purchase_value",  { precision: 12, scale: 3 }).notNull(),
  vendor:         text("vendor").notNull(),
  warrantyExpiry: text("warranty_expiry").notNull().default(""),
  branch:         text("branch").notNull(),
  assignedTo:     text("assigned_to").notNull().default(""),
  status:         text("status").notNull().default("Active"),
  approvalStatus: text("approval_status").notNull().default("Approved"),
  history:        jsonb("history").notNull().default("[]"),
  createdAt:      timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt:      timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bankAccounts = pgTable("bank_accounts", {
  id:        text("id").primaryKey(),
  code:      text("code").notNull().unique(),
  name:      text("name").notNull(),
  bankName:  text("bank_name").notNull(),
  accountNo: text("account_no").notNull(),
  type:      text("type").notNull().default("Current"),
  balance:   numeric("balance", { precision: 14, scale: 3 }).notNull().default("0"),
  branch:    text("branch").notNull().default("Head Office"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bankTransactions = pgTable("bank_transactions", {
  id:            text("id").primaryKey(),
  date:          text("date").notNull(),
  reference:     text("reference").notNull().default(""),
  description:   text("description").notNull(),
  debit:         numeric("debit",   { precision: 12, scale: 3 }).notNull().default("0"),
  credit:        numeric("credit",  { precision: 12, scale: 3 }).notNull().default("0"),
  balance:       numeric("balance", { precision: 14, scale: 3 }).notNull().default("0"),
  bankAccountId: text("bank_account_id").notNull(),
  type:          text("type").notNull().default("Other"),
  reconciled:    text("reconciled").notNull().default("No"),
  createdAt:     timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Account             = typeof accounts.$inferSelect;
export type JournalEntry        = typeof journalEntries.$inferSelect;
export type FinancePostingEvent = typeof financePostingEvents.$inferSelect;
export type CashierAdjustment   = typeof cashierAdjustments.$inferSelect;
export type CashClosing         = typeof cashClosings.$inferSelect;
export type PettyCashVoucher    = typeof pettyCashVouchers.$inferSelect;
export type FixedAsset          = typeof fixedAssets.$inferSelect;
export type BankAccount         = typeof bankAccounts.$inferSelect;
export type BankTransaction     = typeof bankTransactions.$inferSelect;
