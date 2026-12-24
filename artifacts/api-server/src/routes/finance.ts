import { Router } from "express";
import { supplierPayableReport } from "../lib/supplier-payables";
import { openingSubledger } from "../lib/opening-balances";
import { listAccountActivity } from "../lib/account-activity";
import { randomUUID } from "node:crypto";
import { journalError } from "../lib/journal-errors";
import { pool } from "@workspace/db";
import {
  ListAccountGoodsReceiptsParams,
  ListAccountGoodsReceiptsResponse,
  ListAccountActivityQueryParams,
  ListAccountActivityResponse,
  ListGeneralLedgerPageQueryParams,
  ListGeneralLedgerPageResponse,
  ListJournalEntriesPageQueryParams,
  ListJournalEntriesPageResponse,
  ListJournalRegisterPageQueryParams,
  ListJournalRegisterPageResponse,
  ListDeliveryPartnerSalesQueryParams,
  ListDeliveryPartnerSalesResponse,
} from "@workspace/api-zod";
import type { FinanceMappingConfiguration } from "@workspace/api-zod";
import { decideApproval, ensureApprovalLinkSchema, postJournalEntry, reverseJournalLines, submitForApproval, submitForApprovalInTransaction, validateJournalLines } from "../lib/approval-links";
import { ACCOUNT_CLASSIFICATIONS, assertJournalScope, canApproveJournal, canDecideJournal, isGroup, nextMonthlyVoucherNumber, nextVoucherNumber, validateJournalHeader } from "../lib/accounting-rules";
import { maintainAccount } from "../lib/account-maintenance";
import { getPosPaymentTotals } from "../lib/pos-payments";
import { orderBalances } from "../lib/purchase-credit-policy";
import { globalPurchaseScope, purchaseBranchAllowed } from "../lib/purchase-workspace";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { rejectTraining } from "../lib/cash-controls";
import { correctFixedAssetPosting } from "../lib/fixed-asset-correction";
import {
  allocateAssetNumber, assetPrefix, AssetNumberError, branchCodes, changeAssetNumber, validDate,
} from "../lib/asset-numbering";
import { buildGrniReceiptLines, GRNI_FLOW, receiptAccountingSnapshot } from "../lib/grni-accounting";
import { hasModulePermission } from "../middlewares/authorization";
import {
  listGeneralLedgerPage,
  listJournalEntriesPage,
  listJournalRegisterPage,
  validDateFilter,
} from "../lib/finance-list-pagination";
import {
  buildInvoiceReceiptLines,
  createFinancePostingEvent,
  isFinancePostingEventRetryable,
  retryFinancePostingEvent,
} from "../lib/finance-posting";
import {
  fromPettyCashMilli,
  isPettyCashExpenseAccountType,
  isPettyCashDate,
  normalizePettyCashLine,
  readPettyCashVatRate,
  toPettyCashMilli,
} from "../lib/petty-cash-vouchers";

const router = Router();
import { reportingStartDate } from "../lib/reporting-start-date";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";

// ─── helpers ────────────────────────────────────────────────────────────────
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const num = (v: any) => (v == null ? 0 : Number(v));
const reviewNumber = (value: unknown): number | null => {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const reviewObject = (value: unknown): Record<string, any> => {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
};
const reviewArray = (value: unknown): any[] => {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return []; }
  }
  return Array.isArray(value) ? value : [];
};
const formatReviewLines = (value: unknown) => reviewArray(value).map((line: any) => {
  const quantity = reviewNumber(line.receivedQty ?? line.received_qty ?? line.quantity ?? line.qty);
  const unitCost = reviewNumber(line.unitCost ?? line.unit_cost ?? line.unitPrice ?? line.unit_price);
  const computedValue = quantity != null && unitCost != null
    ? Math.round(quantity * unitCost * 1000) / 1000
    : reviewNumber(line.lineValue ?? line.line_value ?? line.total);
  return {
    name: String(line.itemName ?? line.item_name ?? line.item ?? line.description ?? line.name ?? "Unlabelled item"),
    quantity,
    unit: String(line.unit ?? line.unitName ?? line.unit_name ?? ""),
    unitCost,
    value: computedValue,
  };
});
const missingRecipeItems = (reason: unknown) => String(reason ?? "")
  .split(";")
  .map(part => part.match(/(?:Exactly one recipe is required for|Recipe ingredients and positive yield are required for)\s*(.+)/i)?.[1]?.trim())
  .filter((name): name is string => Boolean(name))
  .map(name => ({ name, note: "Recipe setup needs review" }));

function receiptAccountProblem(receipt: any): string | null {
  if (!receipt?.account_id) return "No receipt debit account is selected.";
  if (!receipt.account_name && !receipt.account_code) return "The selected receipt account no longer exists.";
  const account = receipt?.account_id ? {
    code: receipt.account_code,
    name: receipt.account_name,
    type: receipt.account_type,
    status: receipt.account_status,
    branch: receipt.account_branch,
    isGroup: Boolean(receipt.account_is_group) || Boolean(receipt.account_has_children),
  } : null;
  if (!account) return "No receipt debit account is selected or the selected account no longer exists.";
  if (account.status !== "Active") return `Receipt account ${account.name ?? account.code} is ${account.status ?? "inactive"}.`;
  if (account.isGroup) return `Receipt account ${account.name ?? account.code} is a group account; choose a posting-level account.`;
  if (!["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"].includes(String(account.type))) {
    return `Receipt account ${account.name ?? account.code} is classified as ${account.type ?? "unknown"}; use an asset, cost-of-sales, or expense account.`;
  }
  if (account.branch && receipt.branch && ![receipt.branch, "All Branches"].includes(account.branch)) {
    return `Receipt account ${account.name ?? account.code} belongs to ${account.branch}, not ${receipt.branch}.`;
  }
  return null;
}

function accountReviewSnapshot(account: any, accounts: any[] = []) {
  if (!account) return null;
  return {
    id: String(account.id),
    code: account.code ?? null,
    name: account.name ?? null,
    type: account.type ?? null,
    status: account.status ?? null,
    branch: account.branch ?? null,
    isGroup: Boolean(account.is_group_account ?? account.isGroupAccount) ||
      Boolean(account.has_children ?? account.account_has_children) || isGroup(account, accounts),
  };
}

function postingReviewDetails(event: any, receipt?: any, correctedAccounts = new Map<string, any>()) {
  const payload = reviewObject(event.source_payload);
  const sourceType = String(event.source_type ?? "");
  const isReceipt = sourceType === "goods_receiving";
  const isPosCost = sourceType === "pos_order_cost";
  const correction = payload.financeAccountCorrection ?? null;
  const sourceAccount = receipt?.account_id ? accountReviewSnapshot({
    id: receipt.account_id,
    code: receipt.account_code,
    name: receipt.account_name,
    type: receipt.account_type,
    status: receipt.account_status,
    branch: receipt.account_branch,
    is_group_account: receipt.account_is_group,
    has_children: receipt.account_has_children,
  }, []) : null;
  const correctedAccount = correction?.accountId
    ? correctedAccounts.get(String(correction.accountId))
    : null;
  const effectiveAccount = correction ? accountReviewSnapshot(correctedAccount, correctedAccount ? [correctedAccount] : []) : sourceAccount;
  const accountReceipt = isReceipt ? {
    ...receipt,
    account_id: correction?.accountId ?? receipt?.account_id,
    account_code: effectiveAccount?.code,
    account_name: effectiveAccount?.name,
    account_type: effectiveAccount?.type,
    account_status: effectiveAccount?.status,
    account_branch: effectiveAccount?.branch,
    account_is_group: effectiveAccount?.isGroup,
    account_has_children: false,
  } : receipt;
  const lines = isReceipt ? formatReviewLines(receipt?.lines ?? payload.receiptLines) : [];
  const lineTotal = lines.reduce((total, line) => total + (line.value ?? 0), 0);
  const capturedReceiptValue = reviewNumber(payload.receivedValue);
  const verifiedCost = payload.valuationVerified === true ? reviewNumber(payload.totalCost) : null;
  let amount: number | null = null;
  let amountLabel = "Source value";
  let amountState = "unavailable";
  let amountNote: string | null = null;

  if (isReceipt && (receipt?.grni_flow || payload.accountingFlow === "grni_v1")) {
    amount = capturedReceiptValue ?? (lines.length ? lineTotal : null);
    amountLabel = "Captured GRNI receipt value";
    amountState = amount == null ? "unavailable" : amount > 0 ? "known" : "zero";
    if (payload.valuationError) amountNote = String(payload.valuationError);
    else if (amountState === "zero") amountNote = "The saved receipt has no positive received value, so no journal can be posted.";
  } else if (isReceipt) {
    amount = lines.length ? lineTotal : null;
    amountLabel = "Saved source-line value — reference only";
    amountState = amount == null ? "unavailable" : "reference_only";
    amountNote = "This legacy GRN has no captured GRNI posting snapshot. The line total is shown for reference and is not posted or automatically backfilled.";
  } else if (isPosCost) {
    amount = verifiedCost;
    amountLabel = "Verified ingredient cost";
    amountState = amount == null ? "unavailable" : amount > 0 ? "known" : "zero";
    if (amount == null) amountNote = "Ingredient cost was not calculated or verified; no cost amount is available to post.";
  } else {
    const candidateKey = ["amount", "total", "totalValue", "receivedValue", "returnValue", "totalCost"]
      .find(key => reviewNumber(payload[key]) != null);
    if (candidateKey) amount = reviewNumber(payload[candidateKey]);
    amountLabel = isPosCost ? "Verified ingredient cost" : "Captured source value";
    amountState = amount == null ? "unavailable" : amount > 0 ? "known" : "zero";
  }

  const description = String(payload.description ?? "");
  const reference = receipt?.no ?? payload.sourceNo ??
    (isReceipt ? description.match(/\bGRN-\d{4}-\d+\b/i)?.[0] : null) ??
    event.source_id;
  const items = isReceipt ? lines : isPosCost ? missingRecipeItems(event.reason) : [];
  return {
    reference: String(reference ?? event.source_id ?? "Unknown source"),
    sourceId: String(event.source_id ?? ""),
    date: receipt?.date ?? payload.date ?? event.created_at ?? null,
    branch: receipt?.branch ?? payload.branch ?? null,
    counterparty: receipt?.vendor ?? payload.vendor ?? payload.vendorName ?? null,
    sourceStatus: receipt?.status ?? null,
    amount,
    amountLabel,
    amountState,
    amountNote,
    items,
    account: effectiveAccount,
    originalAccount: correction ? sourceAccount : null,
    accountCorrection: correction ? {
      reason: String(correction.reason ?? ""),
      correctedBy: String(correction.correctedBy?.name ?? correction.correctedBy ?? "Finance user"),
      correctedAt: correction.correctedAt ?? null,
      fromAccount: correction.fromAccount ?? null,
    } : null,
    accountProblem: isReceipt ? receiptAccountProblem(accountReceipt) : null,
  };
}

function postingRetryBlockReason(event: any, details: ReturnType<typeof postingReviewDetails>, receipt?: any): string | null {
  if (!isFinancePostingEventRetryable(event)) {
    if (event.source_type === "goods_receiving" && reviewObject(event.source_payload).accountingFlow !== "grni_v1") {
      return "Legacy GRN: no captured GRNI posting snapshot exists, so it cannot be retried or backfilled automatically.";
    }
    if (event.source_type === "goods_receiving" && details.accountProblem) return details.accountProblem;
    if (event.source_type === "goods_receiving" && reviewObject(event.source_payload).valuationError) {
      return String(reviewObject(event.source_payload).valuationError);
    }
    if (event.source_type === "goods_receiving" && details.amountState === "zero") {
      return details.amountNote ?? "A positive received value is required.";
    }
    return event.reason ?? details.amountNote ?? "Required source data is missing or not verified.";
  }
  if (event.source_type === "goods_receiving") {
    if (!receipt) return "The source GRN could not be found; review the source record before retrying.";
    return details.accountProblem;
  }
  return null;
}
const normalizeFinanceDateQuery = (query: Record<string, unknown>) => {
  const normalized = { ...query };
  for (const key of ["dateFrom", "dateTo"]) {
    const value = normalized[key];
    if (typeof value === "string" && validDateFilter(value)) {
      normalized[key] = new Date(`${value}T00:00:00.000Z`);
    }
  }
  return normalized;
};
const mapApproval = (r: any) => ({
  id: r.id, type: r.type, submittedBy: r.submitted_by, date: r.date,
  amount: r.amount == null ? null : Number(r.amount), description: r.description,
  status: r.status, comment: r.comment ?? "", sourceType: r.source_type ?? null,
  sourceId: r.source_id ?? null, sourceNo: r.source_no ?? null,
  sourcePath: r.source_path ?? null, decidedBy: r.decided_by ?? null, decidedAt: r.decided_at ?? null,
});

export const ACCOUNT_MAPPING_TYPES = {
  accountsReceivable: "Assets",
  accountsPayable: "Liabilities",
  cashOnHand: "Assets",
  pettyCash: "Assets",
  vatControl: "Liabilities",
  salesRevenue: "Revenue",
  serviceChargeRevenue: "Revenue",
  operatingExpense: "Expenses",
  payrollExpense: "Expenses",
  payrollPayable: "Liabilities",
  fixedAssets: "Assets",
  cashOverage: "Other Income",
  cashShortage: "Other Expenses",
  grniClearing: "Liabilities",
  inventoryAsset: "Assets",
  costOfSales: "Cost of Goods Sold",
  openingBalanceEquity: "Equity",
  inventoryAdjustmentGain: "Other Income",
  inventoryAdjustmentLoss: "Other Expenses",
  interbranchReceivable: "Assets",
  interbranchPayable: "Liabilities",
} as const;

// Older branch settings store these tender-clearing references as opaque values.
// Preserve them during reads and saves; the current posting flow uses
// paymentMethodAccounts and does not consume these legacy fields.
const LEGACY_TENDER_MAPPING_FIELDS = ["cardClearing", "benefitClearing", "onlineClearing"] as const;

export type FinanceAccountMappings = FinanceMappingConfiguration;

/**
 * Validate mappings against the current chart without applying defaults.
 * Kept independent of the database so the finance fake harness can exercise
 * the same rules as the HTTP endpoint.
 */
export function validateAccountMappings(
  value: unknown,
  accounts: any[],
  bankAccounts: any[],
  branch?: string,
): { ok: true; mappings: FinanceAccountMappings } | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Account mappings must be an object" };
  }
  const input = value as Record<string, unknown>;
  const allowed = new Set([
    ...Object.keys(ACCOUNT_MAPPING_TYPES), "bankAccounts", "paymentMethodAccounts",
    "expenseCategoryAccounts", "purchaseCategoryAccounts", "vatInputControl",
    ...LEGACY_TENDER_MAPPING_FIELDS,
    ...(!branch ? ["branchMappings"] : []),
  ]);
  const unknown = Object.keys(input).find((key) => !allowed.has(key));
  if (unknown) return { ok: false, error: `Unknown account mapping field: ${unknown}` };
  for (const field of LEGACY_TENDER_MAPPING_FIELDS) {
    if (input[field] !== undefined && (typeof input[field] !== "string" || !input[field])) {
      return { ok: false, error: `${field} must be a non-empty legacy reference` };
    }
  }
  const children = new Set(
    accounts.map((account: any) => account.parent_id ?? account.parentId).filter(Boolean).map(String),
  );
  const byId = new Map(accounts.map((account: any) => [String(account.id), account]));
  for (const [field, expectedType] of Object.entries(ACCOUNT_MAPPING_TYPES)) {
    if (input[field] === undefined) continue;
    const id = input[field];
    if (typeof id !== "string" || !id) return { ok: false, error: `${field} must be a non-empty account ID` };
    const account = byId.get(id);
    if (!account || account.status !== "Active" || isGroup(account, accounts)) {
      return { ok: false, error: `${field} must reference an active leaf account` };
    }
    if (account.type !== expectedType) {
      return { ok: false, error: `${field} must reference an account of type ${expectedType}` };
    }
    if (field === "fixedAssets" && account.classification !== "Fixed Assets") {
      return { ok: false, error: "fixedAssets must reference an account classified as Fixed Assets" };
    }
  }
  if (input.bankAccounts !== undefined) {
    if (!input.bankAccounts || typeof input.bankAccounts !== "object" || Array.isArray(input.bankAccounts)) {
      return { ok: false, error: "bankAccounts must be an object" };
    }
    const validBankIds = new Set(bankAccounts.map((bank: any) => String(bank.id)));
    for (const [bankId, accountId] of Object.entries(input.bankAccounts as Record<string, unknown>)) {
      if (!validBankIds.has(bankId)) return { ok: false, error: `Unknown bank account ID: ${bankId}` };
      if (typeof accountId !== "string" || !accountId) {
        return { ok: false, error: `bankAccounts.${bankId} must be a non-empty account ID` };
      }
      const account = byId.get(accountId);
      if (!account || account.status !== "Active" || isGroup(account, accounts) || account.type !== "Assets") {
        return { ok: false, error: `bankAccounts.${bankId} must reference an active leaf Assets account` };
      }
    }
  }
  const validateMap = (field: string, expectedTypes: string[]) => {
    if (input[field] === undefined) return null;
    if (!input[field] || typeof input[field] !== "object" || Array.isArray(input[field])) {
      return `${field} must be an object`;
    }
    for (const [key, accountId] of Object.entries(input[field] as Record<string, unknown>)) {
      if (!key || typeof accountId !== "string" || !accountId) return `${field}.${key} must be a non-empty account ID`;
      const account = byId.get(accountId);
      if (!account || account.status !== "Active" || isGroup(account, accounts) || !expectedTypes.includes(account.type)) {
        return `${field}.${key} must reference an active leaf account of type ${expectedTypes.join(" or ")}`;
      }
    }
    return null;
  };
  for (const [field, types] of [
    ["paymentMethodAccounts", ["Assets", "Liabilities"]],
    ["expenseCategoryAccounts", ["Expenses"]],
    ["purchaseCategoryAccounts", ["Assets", "Cost of Goods Sold", "Expenses"]],
  ] as const) {
    const error = validateMap(field, [...types]);
    if (error) return { ok: false, error };
  }
  if (input.vatInputControl !== undefined) {
    const id = input.vatInputControl;
    const account = typeof id === "string" ? byId.get(id) : undefined;
    if (!account || account.status !== "Active" || isGroup(account, accounts) || account.type !== "Assets") {
      return { ok: false, error: "vatInputControl must reference an active leaf Assets account" };
    }
  }
  if (branch) {
    const ids = Object.entries(input)
      .filter(([field]) => !LEGACY_TENDER_MAPPING_FIELDS.includes(field as typeof LEGACY_TENDER_MAPPING_FIELDS[number]))
      .flatMap(([, value]) =>
        typeof value === "string" ? [value] : Object.values(value as Record<string, string>));
    if (ids.some(id => ![branch, "All Branches"].includes(byId.get(id)?.branch))) {
      return { ok: false, error: `Branch mappings for ${branch} must use accounts belonging to that branch or All Branches` };
    }
  }
  if (input.branchMappings !== undefined) {
    if (!input.branchMappings || typeof input.branchMappings !== "object" || Array.isArray(input.branchMappings)) {
      return { ok: false, error: "branchMappings must be an object" };
    }
    for (const [name, mapping] of Object.entries(input.branchMappings)) {
      if (!name.trim() || name === "All Branches" || ["__proto__", "constructor", "prototype"].includes(name)) {
        return { ok: false, error: "Choose a specific branch for branch mappings" };
      }
      const validation = validateAccountMappings(mapping, accounts, bankAccounts, name);
      if (!validation.ok) return validation;
    }
  }
  return { ok: true, mappings: input as FinanceAccountMappings };
}

async function readAccountMappings(branch?: string) {
  const { rows } = await q(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  if (!rows[0]?.value) return {};
  try {
    const parsed = JSON.parse(rows[0].value);
    return branch ? resolveFinanceMappings(parsed, branch) : parsed;
  } catch {
    throw Object.assign(new Error("Stored finance account mappings are not valid JSON"), { statusCode: 500 });
  }
}

router.get("/finance/account-mappings", async (_req, res) => {
  try {
    const mappings = await readAccountMappings();
    // Reads must return saved values even when an account was later removed or
    // deactivated. The Chart of Accounts screen needs those references to let
    // an administrator review and repair them; writes and actual postings
    // continue to enforce account validity.
    res.json(mappings);
  } catch (e: any) { res.status(e.statusCode ?? 500).json({ error: e.message }); }
});

router.put("/finance/account-mappings", async (req, res) => {
  try {
    if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    const [accounts, bankAccounts] = await Promise.all([
      q(`SELECT * FROM accounts`),
      q(`SELECT * FROM bank_accounts`),
    ]);
    const validation = validateAccountMappings(req.body, accounts.rows, bankAccounts.rows);
    if (!validation.ok) { res.status(400).json({ error: validation.error }); return; }
    await q(
      `INSERT INTO company_settings (key,value) VALUES ($1,$2)
       ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
      ["finance_account_mappings", JSON.stringify(validation.mappings)],
    );
    res.json(validation.mappings);
  } catch (e: any) { res.status(e.statusCode ?? 500).json({ error: e.message }); }
});

router.get("/finance/posting-events", async (req, res) => {
  try {
    const values: any[] = [];
    const where: string[] = [];
    const status = String(req.query.status ?? "NeedsReview");
    if (status !== "all") {
      values.push(status);
      where.push(`status=$${values.length}`);
    }
    if (req.query.sourceType) {
      values.push(String(req.query.sourceType));
      where.push(`source_type=$${values.length}`);
    }
    // Awaiting-service POS snapshots are held for status transition handling,
    // not shown as finance review work until the order is finalized.
    where.push(`NOT (source_type='pos_order' AND event_type='awaiting_service')`);
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 500);
    values.push(limit);
    const { rows } = await q(
      `SELECT id,source_type,source_id,event_type,journal_id,status,reason,source_payload,created_at,updated_at
       FROM finance_posting_events ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY updated_at DESC LIMIT $${values.length}`,
      values,
    );
    const receiptIds = [...new Set(rows
      .filter((event: any) => event.source_type === "goods_receiving")
      .map((event: any) => String(event.source_id))
      .filter(Boolean))];
    const receiptRows = receiptIds.length ? (await q(
      `SELECT gr.id::text AS source_id, gr.no, gr.vendor, gr.branch, gr.date, gr.status,
              gr.grni_flow, gr.account_id, gr.lines,
              a.code AS account_code, a.name AS account_name, a.type AS account_type,
              a.status AS account_status, a.branch AS account_branch,
              a.is_group_account AS account_is_group,
              EXISTS (SELECT 1 FROM accounts child WHERE child.parent_id=a.id) AS account_has_children
       FROM goods_receiving gr
       LEFT JOIN accounts a ON a.id=gr.account_id
       WHERE gr.id::text=ANY($1::text[])`,
      [receiptIds],
    )).rows : [];
    const receiptsById = new Map(receiptRows.map((receipt: any) => [String(receipt.source_id), receipt]));
    const correctedAccountIds = [...new Set(rows
      .filter((event: any) => event.source_type === "goods_receiving")
      .map((event: any) => reviewObject(event.source_payload).financeAccountCorrection?.accountId)
      .map((id: unknown) => String(id ?? ""))
      .filter(Boolean))];
    const correctedAccountRows = correctedAccountIds.length ? (await q(
      `SELECT a.*, EXISTS (SELECT 1 FROM accounts child WHERE child.parent_id=a.id) AS has_children
       FROM accounts a WHERE a.id::text=ANY($1::text[])`,
      [correctedAccountIds],
    )).rows : [];
    const correctedAccountsById = new Map(correctedAccountRows.map((account: any) => [String(account.id), account]));
    res.json({ events: rows.map((event: any) => {
      const { source_payload: _sourcePayload, ...publicEvent } = event;
      const receipt = event.source_type === "goods_receiving" ? receiptsById.get(String(event.source_id)) : undefined;
      const reviewDetails = postingReviewDetails(event, receipt, correctedAccountsById);
      const retryReason = postingRetryBlockReason(event, reviewDetails, receipt);
      return {
        ...publicEvent,
        sourceNo: reviewDetails.reference,
        reviewDetails,
        retryable: isFinancePostingEventRetryable(event) && !retryReason,
        retryReason,
      };
    }) });
  } catch (e: any) {
    req.log?.error({ err: e }, "General Ledger request failed");
    res.status(500).json({ error: e.message });
  }
});

const normalizedReceiptLines = (lines: any) => Array.isArray(lines)
  ? lines.map((line: any) => ({
    item: String(line.itemName ?? line.item_name ?? line.item ?? line.description ?? line.name ?? "").trim(),
    receivedQty: Number(line.receivedQty ?? line.received_qty),
    unit: String(line.unit ?? line.unitName ?? line.unit_name ?? ""),
    unitCost: Number(line.unitCost ?? line.unit_cost),
  })).sort((a: any, b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  : null;

router.post("/finance/posting-events/:id/correct-grn-account", async (req, res) => {
  if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  if (!hasModulePermission(req.staff, "finance")) {
    res.status(403).json({ error: "Accounts & Finance permission is required to correct a receipt account" });
    return;
  }
  const accountId = String(req.body?.accountId ?? "").trim();
  const reason = String(req.body?.reason ?? "").trim();
  if (!accountId) { res.status(400).json({ error: "Choose the corrected finance account" }); return; }
  if (reason.length < 8 || reason.length > 1000) {
    res.status(400).json({ error: "Enter a correction reason between 8 and 1000 characters" });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const initial = (await client.query("SELECT * FROM finance_posting_events WHERE id=$1", [req.params.id])).rows[0];
    if (!initial) throw Object.assign(new Error("Posting event not found"), { statusCode: 404 });
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `finance_posting:${initial.source_type}:${initial.source_id}:${initial.event_type}`,
    ]);
    const event = (await client.query("SELECT * FROM finance_posting_events WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!event) throw Object.assign(new Error("Posting event not found"), { statusCode: 404 });
    if (event.status !== "NeedsReview") throw Object.assign(new Error("Only NeedsReview events can receive a finance-account correction"), { statusCode: 409 });
    if (event.source_type !== "goods_receiving" || event.event_type !== "posted") {
      throw Object.assign(new Error("Finance-account correction is available only for posted GRN review events"), { statusCode: 409 });
    }
    if (event.journal_id) throw Object.assign(new Error("This GRN already has a linked journal; use a separate accounting adjustment instead"), { statusCode: 409 });

    const receipt = (await client.query(
      `SELECT id::text AS source_id, no, vendor, branch, date, status, grni_flow, account_id, lines
       FROM goods_receiving WHERE id::text=$1 FOR UPDATE`,
      [String(event.source_id)],
    )).rows[0];
    if (!receipt) throw Object.assign(new Error("The source GRN no longer exists"), { statusCode: 404 });
    assertJournalScope(req.staff, { branch: receipt.branch });
    if (receipt.status !== "Posted" || !receipt.grni_flow) {
      throw Object.assign(new Error("Only a new-flow GRN already posted to inventory can receive a finance-only correction"), { statusCode: 409 });
    }

    const payload = reviewObject(event.source_payload);
    if (payload.accountingFlow !== GRNI_FLOW) throw Object.assign(new Error("Legacy GRNs cannot be corrected or backfilled through this workflow"), { statusCode: 409 });
    if (payload.valuationError) throw Object.assign(new Error(`The receipt valuation must be reviewed first: ${payload.valuationError}`), { statusCode: 409 });
    const sourceAccountId = String(payload.financeSourceAccountId ?? payload.accountId ?? "");
    if (!sourceAccountId || String(receipt.account_id ?? "") !== sourceAccountId) {
      throw Object.assign(new Error("The posted GRN account no longer matches the captured source snapshot; use a separately reviewed correction"), { statusCode: 409 });
    }
    if (String(payload.branch ?? "") !== String(receipt.branch ?? "")) {
      throw Object.assign(new Error("The posted GRN branch no longer matches the captured finance snapshot"), { statusCode: 409 });
    }
    const capturedValue = Number(payload.receivedValue);
    const currentSnapshot = receiptAccountingSnapshot(receipt);
    if (currentSnapshot.valuationError || !Number.isFinite(capturedValue) || capturedValue <= 0 ||
        Math.round(Number(currentSnapshot.receivedValue) * 1000) !== Math.round(capturedValue * 1000)) {
      throw Object.assign(new Error("The source receipt value differs from its captured finance snapshot; correct the source through an approved workflow first"), { statusCode: 409 });
    }
    const capturedLines = normalizedReceiptLines(payload.receiptLines);
    const currentLines = normalizedReceiptLines(receipt.lines);
    if (!capturedLines?.length || !currentLines?.length ||
        JSON.stringify(capturedLines) !== JSON.stringify(currentLines)) {
      throw Object.assign(new Error("The source receipt lines differ from the captured finance snapshot; this finance-only correction cannot change quantities or costs"), { statusCode: 409 });
    }

    const accountRows = (await client.query("SELECT * FROM accounts FOR SHARE")).rows;
    const effectiveAccount = accountRows.find((account: any) => String(account.id) === String(payload.accountId ?? ""));
    const currentAccountProblem = receiptAccountProblem({
      ...receipt,
      account_id: effectiveAccount?.id ?? payload.accountId,
      account_code: effectiveAccount?.code,
      account_name: effectiveAccount?.name,
      account_type: effectiveAccount?.type,
      account_status: effectiveAccount?.status,
      account_branch: effectiveAccount?.branch,
      account_is_group: effectiveAccount ? isGroup(effectiveAccount, accountRows) : false,
      account_has_children: false,
    });
    if (!currentAccountProblem) {
      throw Object.assign(new Error("The current receipt account is valid. Correct the actual remaining blocker instead of changing this account"), { statusCode: 409 });
    }
    if (String(payload.accountId ?? "") === accountId) {
      throw Object.assign(new Error("Choose an account different from the currently selected finance account"), { statusCode: 400 });
    }
    const targetAccount = accountRows.find((account: any) => String(account.id) === accountId);
    if (!targetAccount) throw Object.assign(new Error("The selected account was not found"), { statusCode: 404 });

    const proposal = await buildGrniReceiptLines(client, { ...payload, accountId });
    if (!proposal.lines) {
      throw Object.assign(new Error(`The selected account cannot be used: ${proposal.reason ?? "GRNI posting validation failed"}`), { statusCode: 409 });
    }
    const activeJournal = (await client.query(
      `SELECT id FROM journal_entries
       WHERE reference_no=$1 AND status NOT IN ('Rejected','Cancelled')
       LIMIT 1 FOR UPDATE`,
      [`${event.source_type}:${event.source_id}:${event.event_type}`],
    )).rows[0];
    if (activeJournal) {
      throw Object.assign(new Error("A journal already exists for this GRN event; no correction was saved"), { statusCode: 409 });
    }

    const actorName = String(req.staff.name ?? req.staff.username ?? "Finance user");
    const correctedAt = new Date().toISOString();
    const priorHistory = Array.isArray(payload.financeAccountCorrectionHistory)
      ? payload.financeAccountCorrectionHistory
      : [];
    const correction = {
      id: randomUUID(),
      sourceAccountId,
      previousAccount: accountReviewSnapshot(effectiveAccount, accountRows),
      accountId,
      account: accountReviewSnapshot(targetAccount, accountRows),
      reason,
      correctedBy: { id: String(req.staff.id), name: actorName, role: String(req.staff.role ?? "") },
      correctedAt,
      previousReviewReason: event.reason ?? null,
    };
    const nextPayload = {
      ...payload,
      financeSourceAccountId: sourceAccountId,
      accountId,
      financeAccountCorrection: correction,
      financeAccountCorrectionHistory: [...priorHistory, correction],
    };
    const saved = (await client.query(
      `UPDATE finance_posting_events
       SET source_payload=$2::jsonb, reason=$3, updated_at=NOW()
       WHERE id=$1 AND status='NeedsReview' AND journal_id IS NULL
       RETURNING id,status,reason,updated_at`,
      [event.id, JSON.stringify(nextPayload), "Finance account correction saved; awaiting explicit retry."],
    )).rows[0];
    if (!saved) throw Object.assign(new Error("The review event changed before the correction could be saved"), { statusCode: 409 });

    const fromLabel = correction.previousAccount
      ? `${correction.previousAccount.code ?? ""} ${correction.previousAccount.name ?? ""}`.trim()
      : "missing or invalid account";
    const toLabel = `${correction.account?.code ?? ""} ${correction.account?.name ?? ""}`.trim();
    await client.query(
      `INSERT INTO admin_activity_logs
         (id,user_name,user_role,action,module,description,ip_address,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        randomUUID(), actorName, String(req.staff.role ?? ""), "Finance-only GRN account correction",
        "Accounts & Finance",
        `${receipt.no}: ${fromLabel} → ${toLabel}. Reason: ${reason}`,
        String(req.ip ?? ""), "Success",
      ],
    );
    await client.query("COMMIT");
    res.json({
      eventId: saved.id,
      reference: receipt.no,
      status: saved.status,
      reason: saved.reason,
      correction: {
        fromAccount: correction.previousAccount,
        account: correction.account,
        reason: correction.reason,
        correctedBy: correction.correctedBy.name,
        correctedAt: correction.correctedAt,
      },
      message: "The finance account correction was saved. Inventory was not changed; review the event and use Retry posting when ready.",
    });
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.post("/finance/fixed-assets/:id/correct-posting", async (req, res) => {
  if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  if (!hasModulePermission(req.staff, "finance") || !canDecideJournal(req.staff)) {
    res.status(403).json({ error: "An administrator with Accounts & Finance approval access is required" });
    return;
  }
  const reason = String(req.body?.reason ?? "").trim();
  if (reason.length < 8 || reason.length > 1000) {
    res.status(400).json({ error: "Enter a correction reason between 8 and 1000 characters" });
    return;
  }
  const correctionDate = String(req.body?.date ?? new Date().toISOString().slice(0, 10)).trim();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const actor = {
      id: String(req.staff.id),
      name: String(req.staff.name ?? req.staff.username ?? "Finance administrator"),
    };
    const result = await correctFixedAssetPosting(
      client,
      String(req.params.id),
      actor,
      correctionDate,
      reason,
    );
    await client.query("COMMIT");
    res.status(result.alreadyCorrected ? 200 : 201).json(result);
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(error.statusCode ?? 500).json({ error: error.message ?? "Could not correct the fixed-asset posting" });
  } finally {
    client.release();
  }
});

router.post("/finance/posting-events/:id/retry", async (req, res) => {
  if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await retryFinancePostingEvent(client, req.params.id, {
      id: req.staff.id,
      name: req.staff.name,
    });
    await client.query("COMMIT");
    res.json(result);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 409).json({ error: e.message });
  } finally {
    client.release();
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// CHART OF ACCOUNTS
// ══════════════════════════════════════════════════════════════════════════════
router.get("/accounts", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM accounts ORDER BY code, branch, name`);
    const aggregate = (id: string, visited = new Set<string>()): number => {
      if (visited.has(id)) return 0;
      const next = new Set(visited).add(id);
      return num(rows.find(a => a.id === id)?.balance) + rows.filter(a => a.parent_id === id).reduce((sum,a) => sum + aggregate(a.id,next),0);
    };
    res.json(rows.map(a => ({ ...a, balance: aggregate(a.id), direct_balance: a.balance, is_group_account: isGroup(a,rows) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/accounts/:id/goods-receipts", async (req, res): Promise<void> => {
  const params = ListAccountGoodsReceiptsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid account identifier." });
    return;
  }
  try {
    const { rows } = await q(
      `WITH linked_receipts AS (
         SELECT gr.id, COALESCE(gr.no, '') AS no, COALESCE(gr.date::text, '') AS date,
                COALESCE(gr.po_ref, '') AS "poRef", COALESCE(gr.vendor, '') AS vendor,
                COALESCE(gr.branch, '') AS branch, COALESCE(gr.account_id, '') AS "accountId",
                COALESCE(gr.status, '') AS status, gr.lines, COALESCE(gr.remarks, '') AS remarks
         FROM goods_receiving gr
         WHERE gr.account_id = $1
         UNION
         SELECT gr.id, COALESCE(gr.no, '') AS no, COALESCE(gr.date::text, '') AS date,
                COALESCE(gr.po_ref, '') AS "poRef", COALESCE(gr.vendor, '') AS vendor,
                COALESCE(gr.branch, '') AS branch, COALESCE(gr.account_id, '') AS "accountId",
                COALESCE(gr.status, '') AS status, gr.lines, COALESCE(gr.remarks, '') AS remarks
         FROM goods_receiving gr
         JOIN finance_posting_events f
           ON f.source_type = 'goods_receiving'
          AND f.source_id = gr.id::text
          AND f.event_type = 'posted'
          AND f.status = 'Posted'
          AND f.journal_id IS NOT NULL
         JOIN journal_entries j ON j.id = f.journal_id AND j.status = 'Posted'
         CROSS JOIN LATERAL jsonb_array_elements(COALESCE(j.lines, '[]'::jsonb)) AS posting_line(line)
         WHERE posting_line.line->>'accountId' = $1
       )
       SELECT id::text AS id, no, date, "poRef", vendor, branch, "accountId", status, lines, remarks
       FROM linked_receipts
       ORDER BY date DESC, id DESC`,
      [params.data.id],
    );
    res.json(ListAccountGoodsReceiptsResponse.parse(rows.map(row => ({
      ...row,
      lines: typeof row.lines === "string" ? JSON.parse(row.lines) : row.lines ?? [],
    }))));
  } catch {
    res.status(500).json({ error: "Unable to load the account's goods receipt notes." });
  }
});

router.get("/accounts/activity", async (req, res): Promise<void> => {
  const params = ListAccountActivityQueryParams.safeParse({
    accountId: req.query.accountId,
    page: req.query.page,
    dateFrom: req.query.dateFrom,
    dateTo: req.query.dateTo,
    branch: req.query.branch,
    sourceType: req.query.sourceType,
    search: req.query.search,
  });
  if (!params.success) {
    res.status(400).json({ error: "Invalid account identifier or activity page." });
    return;
  }
  try {
    const isValidDate = (value?: string) => {
      if (!value) return true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!isValidDate(params.data.dateFrom) || !isValidDate(params.data.dateTo)) {
      res.status(400).json({ error: "Activity dates must be valid calendar dates." });
      return;
    }
    if (params.data.dateFrom && params.data.dateTo && params.data.dateFrom > params.data.dateTo) {
      res.status(400).json({ error: "The activity start date must be on or before its end date." });
      return;
    }
    const result = await listAccountActivity(pool, params.data.accountId, Number(params.data.page ?? 1), {
      dateFrom: params.data.dateFrom,
      dateTo: params.data.dateTo,
      branch: params.data.branch,
      sourceType: params.data.sourceType,
      search: params.data.search,
    });
    if (!result) {
      res.status(404).json({ error: "Chart account not found." });
      return;
    }
    const validated = ListAccountActivityResponse.safeParse(result);
    if (!validated.success) {
      req.log?.error({ error: validated.error }, "Invalid account activity response");
      res.status(500).json({ error: "Unable to validate the account activity response." });
      return;
    }
    res.json(validated.data);
  } catch (error: any) {
    req.log?.error({ error }, "Unable to load posted account activity");
    res.status(500).json({ error: "Unable to load posted account activity." });
  }
});

router.get("/finance/account-classifications", (_req, res) => {
  res.json(ACCOUNT_CLASSIFICATIONS);
});

router.post("/accounts", async (req, res) => {
  try {
    res.status(201).json(await maintainAccount(req.staff, req.body));
   } catch (e: any) { res.status(e.statusCode ?? (e.code === "23505" ? 409 : 500)).json({ error: e.code === "23505" ? "That account code or new code is already in use." : e.message }); }
 });

router.put("/accounts/:id", async (req, res) => {
  try {
    res.json(await maintainAccount(req.staff, req.body, req.params.id));
  } catch (e: any) { res.status(e.statusCode ?? (e.code === "23505" ? 409 : 500)).json({ error: e.code === "23505" ? "That account code or new code is already in use." : e.message }); }
});

router.patch("/accounts/:id/status", async (req, res) => {
  try {
    res.json(await maintainAccount(req.staff, {status:req.body.status}, req.params.id, req.body.status === "Inactive"));
  } catch (e: any) { res.status(e.statusCode ?? 500).json({ error: e.message }); }
});

router.delete("/accounts/:id", async (req, res) => {
  try {
    await maintainAccount(req.staff, {}, req.params.id, true);
    res.json({ ok: true, deactivated: true });
  } catch (e: any) { res.status(e.statusCode ?? 500).json({ error: e.message }); }
});

// ── Account audit history, import report and financial dimensions ──────────
router.get("/accounts/:id/audit", async (req, res) => {
  try {
    const { rows } = await q(
      `SELECT id, account_id, action, changes, actor_name, created_at
       FROM account_audit_log WHERE account_id=$1 ORDER BY created_at DESC, id DESC LIMIT 200`,
      [req.params.id],
    );
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/finance/coa-import-report", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT value FROM company_settings WHERE key='coa_import_report'`);
    if (!rows[0]?.value) { res.status(404).json({ error: "No Chart of Accounts import report is available." }); return; }
    res.json(JSON.parse(rows[0].value));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/finance/dimensions", async (_req, res) => {
  try {
    const [dimensions, values] = await Promise.all([
      q(`SELECT * FROM financial_dimensions ORDER BY display_order, name`),
      q(`SELECT * FROM financial_dimension_values ORDER BY code`),
    ]);
    res.json(dimensions.rows.map((dimension: any) => ({
      ...dimension,
      values: values.rows.filter((value: any) => value.dimension_id === dimension.id),
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/finance/dimensions/:id/values", async (req, res) => {
  try {
    if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    const code = String(req.body?.code ?? "").trim();
    const name = String(req.body?.name ?? "").trim();
    if (!code || !name) { res.status(400).json({ error: "Dimension value code and name are required." }); return; }
    const { rows: dims } = await q(`SELECT id FROM financial_dimensions WHERE id=$1`, [req.params.id]);
    if (!dims[0]) { res.status(404).json({ error: "Financial dimension not found." }); return; }
    const { rows } = await q(
      `INSERT INTO financial_dimension_values (id, dimension_id, code, name) VALUES ($1,$2,$3,$4)
       ON CONFLICT (dimension_id, code) DO NOTHING RETURNING *`,
      [randomUUID(), req.params.id, code, name],
    );
    if (!rows[0]) { res.status(409).json({ error: `Value code ${code} already exists for this dimension.` }); return; }
    res.status(201).json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/finance/dimension-values/:id", async (req, res) => {
  try {
    if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    const name = String(req.body?.name ?? "").trim();
    const status = String(req.body?.status ?? "Active");
    if (!name || !["Active", "Inactive"].includes(status)) { res.status(400).json({ error: "A name and Active/Inactive status are required." }); return; }
    const { rows } = await q(
      `UPDATE financial_dimension_values SET name=$1, status=$2, updated_at=NOW() WHERE id=$3 RETURNING *`,
      [name, status, req.params.id],
    );
    if (!rows[0]) { res.status(404).json({ error: "Dimension value not found." }); return; }
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/accounts/:id/dimension-rules", async (req, res) => {
  try {
    const { rows } = await q(
      `SELECT d.id AS dimension_id, d.name AS dimension_name,
              COALESCE(r.requirement, 'Allowed') AS requirement
       FROM financial_dimensions d
       LEFT JOIN account_dimension_rules r ON r.dimension_id=d.id AND r.account_id=$1
       WHERE d.status='Active' ORDER BY d.display_order, d.name`,
      [req.params.id],
    );
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/accounts/:id/dimension-rules", async (req, res) => {
  if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  const rules = Array.isArray(req.body?.rules) ? req.body.rules : null;
  if (!rules || rules.some((rule: any) => typeof rule?.dimensionId !== "string" ||
      !["Required", "Allowed", "Not allowed"].includes(rule?.requirement))) {
    res.status(400).json({ error: "Each rule needs a dimension and a Required, Allowed or Not allowed setting." });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [account] } = await client.query(`SELECT * FROM accounts WHERE id=$1 FOR UPDATE`, [req.params.id]);
    if (!account) { await client.query("ROLLBACK"); res.status(404).json({ error: "Account not found." }); return; }
    if (account.is_group_account) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Dimension rules apply to posting accounts, not groups." });
      return;
    }
    const { rows: before } = await client.query(`SELECT dimension_id, requirement FROM account_dimension_rules WHERE account_id=$1`, [req.params.id]);
    for (const rule of rules) {
      await client.query(
        `INSERT INTO account_dimension_rules (account_id, dimension_id, requirement) VALUES ($1,$2,$3)
         ON CONFLICT (account_id, dimension_id) DO UPDATE SET requirement=EXCLUDED.requirement, updated_at=NOW()`,
        [req.params.id, rule.dimensionId, rule.requirement],
      );
    }
    await client.query(
      `INSERT INTO account_audit_log (account_id,action,changes,actor_id,actor_name) VALUES ($1,'Dimension rules updated',$2,$3,$4)`,
      [req.params.id, JSON.stringify({ dimensionRules: { from: before, to: rules } }), req.staff.id ?? null, req.staff.name ?? null],
    );
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.code === "23503" ? 400 : 500).json({ error: e.code === "23503" ? "Unknown financial dimension." : e.message });
  } finally { client.release(); }
});

// ══════════════════════════════════════════════════════════════════════════════
// JOURNAL ENTRIES
// ══════════════════════════════════════════════════════════════════════════════
router.get("/journal-entries", async (req, res) => {
  try {
    if (req.query.page !== undefined) {
      const parsed = ListJournalEntriesPageQueryParams.safeParse(normalizeFinanceDateQuery(req.query));
      if (!parsed.success ||
          (parsed.data.dateFrom && !validDateFilter(parsed.data.dateFrom)) ||
          (parsed.data.dateTo && !validDateFilter(parsed.data.dateTo))) {
        res.status(400).json({ error: "Invalid pagination or date filter" });
        return;
      }
      const result = await listJournalEntriesPage({
        ...parsed.data,
        dateFrom: validDateFilter(parsed.data.dateFrom),
        dateTo: validDateFilter(parsed.data.dateTo),
      });
      const validated = ListJournalEntriesPageResponse.safeParse(result);
      if (!validated.success) {
        req.log?.error({ error: validated.error }, "Invalid paginated journal entries response");
        res.status(500).json({ error: "Unable to load journal entries" });
        return;
      }
      res.json(validated.data);
      return;
    }
    const { rows } = await q(`SELECT * FROM journal_entries ORDER BY date DESC, no DESC`);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/journal-entries", async (req, res) => {
  let client: any;
  try {
    const b = req.body;
    const actor = req.staff;
    if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    if (typeof b.date !== "string" || !b.date || typeof b.description !== "string" || !b.description.trim() || typeof b.branch !== "string" || !b.branch) {
      res.status(400).json({ error: "Date, branch, and description are required" }); return;
    }
    client = await pool.connect();
    await client.query("BEGIN");
    const id = `je-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const accounts = await client.query(`SELECT * FROM accounts`);
    const validation = validateJournalLines(b.lines, accounts.rows, true);
    if (!validation.ok) { const error = new Error(validation.error); (error as any).statusCode = 400; throw error; }
    assertJournalScope(actor, b);
    await validateJournalHeader(client, {...b, lines:validation.lines}, accounts.rows);
    const no = await nextVoucherNumber(client,b.voucherType || "JV",b.date);
    const history = [{ date: new Date().toISOString(), action: "Saved", by: actor.name, actorId: actor.id }];
    const { rows } = await client.query(
      `INSERT INTO journal_entries (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [id, no, b.date, b.branch, b.voucherType || "JV", b.referenceNo || "",
       b.description.trim(), "Draft", actor.name, JSON.stringify(validation.lines), JSON.stringify(history)]
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (e: any) { if (client) await client.query("ROLLBACK").catch(() => undefined); res.status(e.statusCode ?? 500).json({ error: e.message }); }
  finally { client?.release(); }
});

router.put("/journal-entries/:id", async (req, res) => {
  let client: any;
  try {
    const b = req.body;
    const actor = req.staff;
    if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    if (typeof b.date !== "string" || !b.date || typeof b.branch !== "string" || !b.branch ||
        typeof b.description !== "string" || !b.description.trim()) {
      res.status(400).json({ error: "Date, branch, and description are required" }); return;
    }
    client = await pool.connect();
    await client.query("BEGIN");
    const current = await client.query(`SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE`, [req.params.id]);
    if (!current.rows[0]) { await client.query("ROLLBACK"); res.status(404).json({ error: "Not found" }); return; }
    assertJournalScope(actor, current.rows[0]);
    if (!["Draft", "Returned"].includes(current.rows[0].status)) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Only draft or returned journal entries can be edited" }); return;
    }
    assertJournalScope(actor, b);
    if (String(current.rows[0].reference_no ?? "").startsWith("REVERSAL:")) {
      throw Object.assign(new Error("Linked reversal lines and references cannot be edited. Submit the original reversal for review."), { statusCode: 409 });
    }
    const accounts = await client.query(`SELECT * FROM accounts`);
    const validation = validateJournalLines(b.lines, accounts.rows, true);
    if (!validation.ok) { await client.query("ROLLBACK"); res.status(400).json({ error: validation.error }); return; }
    await validateJournalHeader(client, {...b,lines:validation.lines}, accounts.rows);
    if (b.voucherType !== current.rows[0].voucher_type) {
      throw Object.assign(new Error("Voucher type cannot change after its number is assigned; create a new draft"), {statusCode:400});
    }
    const { rows } = await client.query(
      `UPDATE journal_entries SET date=$1,branch=$2,voucher_type=$3,reference_no=$4,description=$5,
       status='Draft',lines=$6,updated_at=NOW(),
       approval_history=COALESCE(approval_history,'[]'::jsonb)||$8::jsonb WHERE id=$7 RETURNING *`,
      [b.date, b.branch, b.voucherType, b.referenceNo || "", b.description, JSON.stringify(validation.lines), req.params.id,
       JSON.stringify([{date:new Date().toISOString(),action:"Draft edited",by:actor.name,actorId:actor.id}])]
    );
    await client.query("COMMIT");
    res.json(rows[0]);
  } catch (e: any) { if (client) await client.query("ROLLBACK").catch(() => undefined); res.status(e.statusCode ?? 500).json({ error: e.message }); }
  finally { client?.release(); }
});

router.patch("/journal-entries/:id/status", async (req, res) => {
  try {
    const actor = req.staff;
    if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    const { rows } = await q(`SELECT * FROM journal_entries WHERE id=$1`, [req.params.id]);
    const journal = rows[0];
    if (!journal) { res.status(404).json({ error: "Not found" }); return; }
    assertJournalScope(actor, journal);
    const requested = req.body.status;
    if (requested === "Posted") {
      if (!canDecideJournal(actor)) { res.status(403).json({ error: "Posting requires an administrator with accounting access" }); return; }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const posted = await postJournalEntry(client, journal.id, actor);
        await client.query("COMMIT");
        res.json(posted);
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      return;
    }
    if (requested !== "Pending Approval") {
      res.status(409).json({ error: "Journal approval and posting decisions must be made in the Approval Workflow" }); return;
    }
    if (!["Draft", "Returned"].includes(journal.status)) {
      res.status(409).json({ error: "Only draft or returned journal entries can be submitted" }); return;
    }
    const accounts = await q(`SELECT * FROM accounts`);
    const validation = validateJournalLines(journal.lines, accounts.rows, true);
    if (!validation.ok) { res.status(400).json({ error: validation.error }); return; }
    await submitForApproval({
      type: "Journal Entry",
      sourceType: "journal_entry",
      sourceId: journal.id,
      sourceNo: journal.no,
      sourcePath: "/finance/journal-entries",
      submittedById: actor.id,
      submittedBy: actor.name,
      date: journal.date,
      amount: validation.debitTotal,
      description: journal.description,
    });
    const updated = await q(`SELECT * FROM journal_entries WHERE id=$1`, [journal.id]);
    res.json(updated.rows[0] || journal);
  } catch (e: any) { journalError(req, res, e); }
});

router.delete("/journal-entries/:id", async (req, res) => {
  try {
    const current = await q("SELECT * FROM journal_entries WHERE id=$1", [req.params.id]);
    if (!current.rows[0]) { res.status(404).json({ error: "Journal not found" }); return; }
    assertJournalScope(req.staff, current.rows[0]);
    const { rows } = await q(
      `DELETE FROM journal_entries WHERE id=$1 AND status IN ('Draft','Returned') RETURNING id`,
      [req.params.id],
    );
    if (!rows[0]) { res.status(409).json({ error: "Only draft or returned journal entries can be deleted; posted entries require a reversal" }); return; }
    res.json({ ok: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/journal-entries/:id/reverse", async (req, res) => {
  let client: any;
  try {
    const actor = req.staff;
    const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
    if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    if (!reason) { res.status(400).json({ error: "A non-empty reversal reason is required" }); return; }
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`journal_reversal:${req.params.id}`]);
    const originalResult = await client.query(`SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE`, [req.params.id]);
    const original = originalResult.rows[0];
    if (!original) { await client.query("ROLLBACK"); res.status(404).json({ error: "Journal entry not found" }); return; }
    assertJournalScope(actor, original);
    if (original.status !== "Posted") {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Only posted journal entries can be reversed" }); return;
    }
    const openingSource = await client.query(`SELECT 1 FROM opening_balance_lines WHERE journal_id=$1
      UNION ALL SELECT 1 FROM opening_balance_settlements WHERE journal_id=$1 LIMIT 1`, [original.id]);
    if (openingSource.rows.length) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "This journal is linked to approved opening balances. A standalone reversal would desynchronize the subledger; request a reviewed opening-balance correction instead." }); return;
    }
    const source = await client.query(`SELECT source_type FROM finance_posting_events WHERE journal_id=$1 AND status='Posted'
      UNION ALL SELECT 'cashier_adjustment' AS source_type FROM cashier_adjustments WHERE posted_journal_id=$1 LIMIT 1`, [original.id]);
    if (source.rows.length) {
      throw Object.assign(new Error("This voucher is linked to a source transaction. Use its source correction workflow or request Finance review to avoid changing only the ledger."), { statusCode: 409 });
    }
    const marker = `Reversal of journal ${original.id} (${original.no})`;
    const existing = await client.query(
      `SELECT * FROM journal_entries WHERE description LIKE $1 AND status NOT IN ('Rejected','Cancelled') ORDER BY date DESC,no DESC LIMIT 1`,
      [`${marker}%`],
    );
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "An active reversal already exists for this journal entry", reversal: existing.rows[0] }); return;
    }
    const accounts = await client.query(`SELECT * FROM accounts`);
    const validation = validateJournalLines(original.lines, accounts.rows, true);
    if (!validation.ok) { await client.query("ROLLBACK"); res.status(409).json({ error: `Original journal is not valid for reversal: ${validation.error}` }); return; }
    const reversalDate = new Date().toISOString().slice(0,10);
    const no = await nextVoucherNumber(client,original.voucher_type || "JV",reversalDate);
    const id = `je-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const reversalLines = reverseJournalLines(validation.lines);
    const history = [{
      date: new Date().toISOString().slice(0, 10),
      action: "Reversal Draft Created",
      by: actor.name,
      actorId: actor.id,
      originalJournalId: original.id,
      originalJournalNo: original.no,
      reason,
    }];
    const { rows } = await client.query(
      `INSERT INTO journal_entries (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'Draft',$8,$9,$10) RETURNING *`,
      [
        id, no, reversalDate, original.branch, original.voucher_type || "JV",
        `REVERSAL:${original.reference_no || original.no}`,
        `${marker} — ${reason}`,
        actor.name, JSON.stringify(reversalLines), JSON.stringify(history),
      ],
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally { client?.release(); }
});

// Finance-scoped maker/checker queue.  The central admin queue remains
// available for non-finance approvals, while this path is covered by the
// existing /finance module permission.
router.get("/finance/journal-approvals", async (_req, res) => {
  try {
    await ensureApprovalLinkSchema();
    const { rows } = await q(
      `SELECT * FROM approvals WHERE source_type='journal_entry' ORDER BY created_at DESC`,
    );
    res.json(rows.map(mapApproval));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/finance/journal-approvals/:id/status", async (req, res) => {
  try {
    const status = req.body.status;
    if (!["Approved", "Rejected", "Returned"].includes(status)) {
      res.status(400).json({ error: "Journal decisions must be Approved, Rejected, or Returned" }); return;
    }
    if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
    if (!canApproveJournal(req.staff)) { res.status(403).json({ error: "Journal decisions require Accounts & Finance access" }); return; }
    const approval = await q("SELECT source_id,source_type FROM approvals WHERE id=$1", [req.params.id]);
    if (approval.rows[0]?.source_type !== "journal_entry") { res.status(404).json({ error: "Journal approval not found" }); return; }
    const journal = await q("SELECT * FROM journal_entries WHERE id=$1", [approval.rows[0].source_id]);
    if (!journal.rows[0]) { res.status(404).json({ error: "Journal not found" }); return; }
    res.locals.journalId = journal.rows[0].id;
    assertJournalScope(req.staff, journal.rows[0]);
    const row = await decideApproval(
      req.params.id,
      status,
      typeof req.body.comment === "string" ? req.body.comment : "",
      { id: req.staff.id, name: req.staff.name, canApproveOwnJournal: canApproveJournal(req.staff) },
    );
    res.json(mapApproval(row));
  } catch (e: any) { journalError(req, res, e); }
});

// ══════════════════════════════════════════════════════════════════════════════
// JOURNAL REGISTER (read-only view of journal entries)
// ══════════════════════════════════════════════════════════════════════════════
router.get("/journal-register", async (req, res) => {
  try {
    if (req.query.page !== undefined) {
      const parsed = ListJournalRegisterPageQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid pagination" });
        return;
      }
      const result = await listJournalRegisterPage(parsed.data);
      const validated = ListJournalRegisterPageResponse.safeParse(result);
      if (!validated.success) {
        req.log?.error({ error: validated.error }, "Invalid paginated journal register response");
        res.status(500).json({ error: "Unable to load journal register" });
        return;
      }
      res.json(validated.data);
      return;
    }
    const { rows } = await q(`SELECT * FROM journal_entries ORDER BY date DESC, no DESC`);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// GENERAL LEDGER (account-based view)
// ══════════════════════════════════════════════════════════════════════════════
const debitNormalAccountTypes = new Set(["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"]);
const roundLedgerAmount = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const signedAccountBalance = (account: any) => {
  const balance = num(account.balance);
  return debitNormalAccountTypes.has(String(account.type)) ? balance : -balance;
};

/**
 * Attach the stored Class (level 1), Group (level 2) and Account Head (level 3)
 * to each account so reports can group, subtotal and drill down by hierarchy.
 */
function withHierarchy<T extends Record<string, any>>(rows: T[], accounts: any[]) {
  const byId = new Map(accounts.map((account: any) => [String(account.id), account]));
  return rows.map((row) => {
    const chain: any[] = [];
    const seen = new Set<string>();
    let parentId = row.parent_id ? String(row.parent_id) : "";
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      chain.unshift(parent);
      parentId = parent.parent_id ? String(parent.parent_id) : "";
    }
    const category = chain.find(node => Number(node.hierarchy_level) === 1) ?? chain[0];
    const classification = chain.find(node => Number(node.hierarchy_level) === 2) ?? chain[1];
    const accountHead = chain.find(node => Number(node.hierarchy_level) === 3);
    return {
      ...row,
      account_head_id: accountHead?.id ?? null,
      account_head_name: accountHead?.name ?? null,
      account_head_code: accountHead?.new_code ?? null,
      category_id: category?.id ?? null,
      category_name: category?.name ?? row.type ?? null,
      category_code: category?.new_code ?? null,
      category_order: category?.display_order ?? null,
      classification_group_id: classification?.id ?? null,
      classification_group_name: classification?.name ?? row.classification ?? null,
      classification_group_code: classification?.new_code ?? null,
      classification_order: classification?.display_order ?? null,
    };
  });
}

router.get("/general-ledger", async (req, res) => {
  try {
    if (req.query.page !== undefined) {
      const parsed = ListGeneralLedgerPageQueryParams.safeParse(normalizeFinanceDateQuery(req.query));
      if (!parsed.success ||
          (parsed.data.dateFrom && !validDateFilter(parsed.data.dateFrom)) ||
          (parsed.data.dateTo && !validDateFilter(parsed.data.dateTo))) {
        res.status(400).json({ error: "Invalid pagination or date filter" });
        return;
      }
      const result = await listGeneralLedgerPage({
        ...parsed.data,
        dateFrom: validDateFilter(parsed.data.dateFrom),
        dateTo: validDateFilter(parsed.data.dateTo),
      });
      const validated = ListGeneralLedgerPageResponse.safeParse(result);
      if (!validated.success) {
        req.log?.error({ error: validated.error }, "Invalid paginated general ledger response");
        res.status(500).json({ error: "Unable to load general ledger" });
        return;
      }
      res.json(validated.data);
      return;
    }
    const { rows: accs } = await q(`SELECT * FROM accounts ORDER BY code, branch, name`);
    const { rows: jes } = await q(`SELECT * FROM journal_entries WHERE status='Posted' ORDER BY date, no`);
    const movementTotals: Record<string, { debit: number; credit: number }> = {};
    for (const je of jes) {
      const jLines: any[] = Array.isArray(je.lines) ? je.lines : (je.lines ? JSON.parse(je.lines) : []);
      for (const line of jLines) {
        const accountId = String(line.accountId ?? line.account_id ?? "");
        if (!movementTotals[accountId]) movementTotals[accountId] = { debit: 0, credit: 0 };
        movementTotals[accountId].debit += num(line.debit);
        movementTotals[accountId].credit += num(line.credit);
      }
    }
    const accountById = new Map(accs.map((account: any) => [String(account.id), account]));
    const ledgerAccounts = accs.map((account: any) => {
      const movement = movementTotals[String(account.id)] ?? { debit: 0, credit: 0 };
      const closingBalance = roundLedgerAmount(signedAccountBalance(account));
      const openingBalance = roundLedgerAmount(closingBalance - movement.debit + movement.credit);
      return {
        ...account,
        opening_balance: openingBalance,
        opening_debit: Math.max(openingBalance, 0),
        opening_credit: Math.max(-openingBalance, 0),
        period_debit: roundLedgerAmount(movement.debit),
        period_credit: roundLedgerAmount(movement.credit),
        closing_balance: closingBalance,
        closing_debit: Math.max(closingBalance, 0),
        closing_credit: Math.max(-closingBalance, 0),
      };
    });
    const ledgerAccountById = new Map(ledgerAccounts.map((account: any) => [String(account.id), account]));
    const lines: any[] = [];
    const runningBal: Record<string, number> = Object.fromEntries(
      ledgerAccounts.map((account: any) => [String(account.id), account.opening_balance]),
    );
    for (const je of jes) {
      const jLines: any[] = Array.isArray(je.lines) ? je.lines : (je.lines ? JSON.parse(je.lines) : []);
      const detailLines = jLines.map((line: any, index: number) => {
        const accountId = String(line.accountId ?? line.account_id ?? "");
        const account = accountById.get(accountId);
        return {
          lineNumber: index + 1,
          accountId,
          accountCode: account?.new_code || account?.code || "",
          accountName: account?.name ?? accountId,
          description: line.description || je.description,
          branch: line.branch ?? je.branch ?? "",
          costCenter: line.costCenter ?? line.cost_center ?? "",
          debit: num(line.debit),
          credit: num(line.credit),
        };
      });
      for (const l of jLines) {
        const accountId = String(l.accountId ?? l.account_id ?? "");
        const acc = accountById.get(accountId);
        const debit = num(l.debit);
        const credit = num(l.credit);
        runningBal[accountId] = roundLedgerAmount((runningBal[accountId] ?? 0) + debit - credit);
        lines.push({
          id: `${je.id ?? je.no}:${accountId}:${lines.length}`,
          journal_id: je.id,
          date: je.date,
          voucher: je.no,
          voucher_type: je.voucher_type,
          reference_no: je.reference_no ?? "",
          journal_description: je.description ?? "",
          branch: l.branch || je.branch || "",
          account_id: accountId,
          account_code: acc?.code ?? "",
          account_new_code: acc?.new_code ?? "",
          account_name: acc?.name ?? accountId,
          description: l.description || je.description,
          debit, credit, balance: runningBal[accountId],
          opening_balance: ledgerAccountById.get(accountId)?.opening_balance ?? 0,
          created_by: je.created_by ?? "",
          created_at: je.created_at ?? null,
          updated_at: je.updated_at ?? null,
          approval_history: je.approval_history ?? [],
          status: je.status,
          journal_lines: detailLines,
        });
      }
    }
    res.json({ accounts: withHierarchy(ledgerAccounts, accs), lines });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// TRIAL BALANCE
// ══════════════════════════════════════════════════════════════════════════════
router.get("/trial-balance", async (req, res) => {
  try {
    const currentMonthParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bahrain",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const defaultMonth = `${currentMonthParts.find(part => part.type === "year")?.value}-${currentMonthParts.find(part => part.type === "month")?.value}`;
    const requestedMonth = typeof req.query.month === "string" ? req.query.month : defaultMonth;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) {
      res.status(400).json({ error: "month must use YYYY-MM format" });
      return;
    }
    const [year, month] = requestedMonth.split("-").map(Number);
    const monthStart = `${requestedMonth}-01`;
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const fiscalYearStart = month >= 4 ? year : year - 1;
    const ytdStart = `${fiscalYearStart}-04-01`;
    const from = validDateFilter(req.query.dateFrom);
    const to = validDateFilter(req.query.dateTo);
    if ((req.query.dateFrom !== undefined && !from) || (req.query.dateTo !== undefined && !to) ||
        (from && to && from > to) || (req.query.branch !== undefined && typeof req.query.branch !== "string")) {
      res.status(400).json({ error: "Invalid Trial Balance date range or branch" });
      return;
    }
    const branch = typeof req.query.branch === "string" && req.query.branch !== "All Branches" ? req.query.branch.trim() : "";
    if (branch) assertJournalScope(req.staff, { branch });

    const { rows: accs } = await q(`SELECT * FROM accounts ORDER BY code`);
    const { rows: jes }  = await q(`SELECT * FROM journal_entries WHERE status='Posted'`);
    const totals = new Map<string, { all: number; prior: number; debit: number; credit: number; ptd: number; ytd: number }>();
    for (const je of jes) {
      const lines = Array.isArray(je.lines) ? je.lines : JSON.parse(je.lines || "[]");
      const date = String(je.date ?? "").slice(0, 10);
      for (const line of lines) {
        const id = String(line.accountId ?? line.account_id ?? "");
        const t = totals.get(id) ?? { all: 0, prior: 0, debit: 0, credit: 0, ptd: 0, ytd: 0 };
        totals.set(id, t);
        const debit = num(line.debit), credit = num(line.credit);
        const net = debit - credit;
        // Back out ALL posted movements before applying branch or date filters.
        t.all += net;
        if (branch && (line.branch || je.branch) !== branch) continue;
        if (from && date < from) t.prior += net;
        else if (!to || date <= to) {
          t.debit += debit;
          t.credit += credit;
        }
        if (date >= monthStart && date <= monthEnd) t.ptd += net;
        if (date >= ytdStart && date <= monthEnd) t.ytd += net;
      }
    }
    const rows = accs.map((a: any) => {
      const t = totals.get(String(a.id)) ?? { all: 0, prior: 0, debit: 0, credit: 0, ptd: 0, ytd: 0 };
      const base = !branch || a.branch === branch ? signedAccountBalance(a) - t.all : 0;
      const openingNet = roundLedgerAmount(base + t.prior);
      const closingNet = roundLedgerAmount(openingNet + t.debit - t.credit);
      return {
        ...a,
        opening_balance: openingNet,
        opening_debit: Math.max(openingNet, 0),
        opening_credit: Math.max(-openingNet, 0),
        period_debit: roundLedgerAmount(t.debit),
        period_credit: roundLedgerAmount(t.credit),
        closing_balance: closingNet,
        closing_debit: Math.max(closingNet, 0),
        closing_credit: Math.max(-closingNet, 0),
        ptd_net: roundLedgerAmount(t.ptd),
        ytd_net: roundLedgerAmount(t.ytd),
      };
    }).filter((r: any) => {
      const hasActivityOrBalance =
        r.period_debit > 0 || r.period_credit > 0 ||
        r.opening_debit > 0 || r.opening_credit > 0 ||
        r.closing_debit > 0 || r.closing_credit > 0;
      return !isGroup(r, accs) && (hasActivityOrBalance || (r.status === "Active" && (!branch || [branch, "All Branches"].includes(r.branch))));
    });
    res.json(withHierarchy(rows, accs));
  } catch (e: any) { res.status(e.statusCode ?? 500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// PROFIT & LOSS
// ══════════════════════════════════════════════════════════════════════════════
router.get("/pnl", async (req, res) => {
  try {
    const todayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bahrain",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const today = `${todayParts.find(part => part.type === "year")?.value}-${todayParts.find(part => part.type === "month")?.value}-${todayParts.find(part => part.type === "day")?.value}`;
    const defaultFrom = `${today.slice(0, 7)}-01`;
    const from = typeof req.query.from === "string" ? req.query.from : defaultFrom;
    const to = typeof req.query.to === "string" ? req.query.to : today;
    const reportBranch = typeof req.query.branch === "string" ? req.query.branch : "";
    const isValidDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00.000Z`);
      return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!isValidDate(from) || !isValidDate(to) || from > to) {
      res.status(400).json({ error: "A valid P&L date range is required (YYYY-MM-DD, from must not be after to)." });
      return;
    }
    if (reportBranch && reportBranch !== "All Branches") assertJournalScope(req.staff, { branch: reportBranch });
    const { rows: accs } = await q(
      `SELECT * FROM accounts WHERE type IN ('Revenue','Cost of Goods Sold','Expenses','Other Income','Other Expenses') ORDER BY code`
    );
    const journalParams: any[] = [from, to];
    const branchFilter = reportBranch && reportBranch !== "All Branches";
    const { rows: jes } = await q(
      `SELECT * FROM journal_entries
       WHERE status='Posted' AND date >= $1 AND date <= $2
         AND COALESCE(reference_no, '') NOT LIKE 'YE-CLOSE:%'
         AND COALESCE(reference_no, '') NOT LIKE 'REVERSAL:YE-CLOSE:%'`,
      journalParams,
    );
    const totals: Record<string, number> = {};
    for (const je of jes) {
      const jLines: any[] = Array.isArray(je.lines) ? je.lines : (je.lines ? JSON.parse(je.lines) : []);
      for (const l of jLines) {
        if (branchFilter && (l.branch || je.branch) !== reportBranch) continue;
        const id = String(l.accountId ?? l.account_id ?? "");
        totals[id] = (totals[id] || 0) + (Number(l.debit) || 0) - (Number(l.credit) || 0);
      }
    }
    const creditNormalTypes = new Set(["Revenue", "Other Income"]);
    const rows = accs.map((a: any) => ({
      ...a,
      // Journal movements are debit minus credit. Income accounts have a
      // credit-normal balance; expenses and costs have a debit-normal balance.
      // Do not substitute stored account balances for period activity.
      period_amount: (creditNormalTypes.has(a.type) ? -1 : 1) * (totals[a.id] ?? 0),
    })).filter((a: any) => !isGroup(a, accs));
    res.json(withHierarchy(rows, accs));
  } catch (e: any) { res.status(e.statusCode ?? 500).json({ error: e.message }); }
});

router.post("/year-end-close/draft", async (req, res) => {
  let client: any;
  try {
    const actor = req.staff;
    if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }

    const yearStart = Number(req.body?.financialYearStart);
    const branch = typeof req.body?.branch === "string" ? req.body.branch.trim() : "";
    const retainedEarningsAccountId = typeof req.body?.retainedEarningsAccountId === "string"
      ? req.body.retainedEarningsAccountId
      : "";
    if (!Number.isInteger(yearStart) || yearStart < 1900 || yearStart > 9998 || !branch || !retainedEarningsAccountId) {
      res.status(400).json({ error: "Choose a completed financial year, branch, and equity account." });
      return;
    }

    const todayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bahrain",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const today = `${todayParts.find(part => part.type === "year")?.value}-${todayParts.find(part => part.type === "month")?.value}-${todayParts.find(part => part.type === "day")?.value}`;
    const periodStart = `${yearStart}-04-01`;
    const periodEnd = `${yearStart + 1}-03-31`;
    if (periodEnd >= today) {
      res.status(400).json({ error: "Only a completed April–March financial year can be closed." });
      return;
    }

    assertJournalScope(actor, { branch });
    const referenceNo = `YE-CLOSE:${yearStart}-${yearStart + 1}:${branch}`;
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`year_end_close:${referenceNo}`]);

    const existing = await client.query(
      `SELECT id, no, status FROM journal_entries
       WHERE reference_no=$1 AND status NOT IN ('Rejected','Cancelled') LIMIT 1`,
      [referenceNo],
    );
    if (existing.rows[0]) {
      throw Object.assign(
        new Error(`A year-end closing journal already exists for this branch and year (${existing.rows[0].no}, ${existing.rows[0].status}).`),
        { statusCode: 409 },
      );
    }

    const accountResult = await client.query(`SELECT * FROM accounts`);
    const accounts: any[] = accountResult.rows;
    const equityAccount = accounts.find(account => String(account.id) === retainedEarningsAccountId);
    if (!equityAccount || equityAccount.type !== "Equity" || equityAccount.status !== "Active" || isGroup(equityAccount, accounts)) {
      throw Object.assign(new Error("Choose an active posting (leaf) account of type Equity."), { statusCode: 400 });
    }
    if (![branch, "All Branches"].includes(equityAccount.branch)) {
      throw Object.assign(new Error("The selected equity account is not available to this branch."), { statusCode: 400 });
    }

    const { rows: journals } = await client.query(
      `SELECT * FROM journal_entries
       WHERE status='Posted' AND branch=$1 AND date >= $2 AND date <= $3
         AND COALESCE(reference_no, '') NOT LIKE 'YE-CLOSE:%'
         AND COALESCE(reference_no, '') NOT LIKE 'REVERSAL:YE-CLOSE:%'`,
      [branch, periodStart, periodEnd],
    );
    const pnlTypes = new Set(["Revenue", "Cost of Goods Sold", "Expenses", "Other Income", "Other Expenses"]);
    const pnlAccounts = accounts.filter(account => pnlTypes.has(account.type));
    const pnlAccountIds = new Set(pnlAccounts.map(account => String(account.id)));
    const { rows: earlierJournals } = await client.query(
      `SELECT * FROM journal_entries
       WHERE status='Posted' AND branch=$1 AND date < $2`,
      [branch, periodStart],
    );
    const earlierPeriodActivity = new Map<number, Map<string, number>>();
    const closedEarlierPeriods = new Set<string>();
    for (const journal of earlierJournals) {
      const reference = String(journal.reference_no ?? "");
      if (reference.startsWith("YE-CLOSE:")) {
        if (journal.status === "Posted") closedEarlierPeriods.add(reference);
        continue;
      }
      const date = String(journal.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const year = Number(date.slice(0, 4));
      const month = Number(date.slice(5, 7));
      const fiscalYearStart = month >= 4 ? year : year - 1;
      const lines: any[] = Array.isArray(journal.lines) ? journal.lines : (journal.lines ? JSON.parse(journal.lines) : []);
      const periodAmounts = earlierPeriodActivity.get(fiscalYearStart) ?? new Map<string, number>();
      for (const line of lines) {
        const accountId = String(line.accountId ?? line.account_id ?? "");
        if (!pnlAccountIds.has(accountId)) continue;
        periodAmounts.set(
          accountId,
          (periodAmounts.get(accountId) ?? 0) + (Number(line.debit) || 0) - (Number(line.credit) || 0),
        );
      }
      earlierPeriodActivity.set(fiscalYearStart, periodAmounts);
    }
    const unclosedEarlierYear = [...earlierPeriodActivity.entries()]
      .sort(([a], [b]) => a - b)
      .find(([year, amounts]) => {
        const hasUnclosedMovement = [...amounts.values()].some(amount => Math.abs(amount) >= 0.001);
        const earlierReference = `YE-CLOSE:${year}-${year + 1}:${branch}`;
        return hasUnclosedMovement && !closedEarlierPeriods.has(earlierReference);
      });
    if (unclosedEarlierYear) {
      throw Object.assign(
        new Error(`Close the earlier FY ${unclosedEarlierYear[0]}–${unclosedEarlierYear[0] + 1} for ${branch} first. Create and post its closing journal before closing a later year.`),
        { statusCode: 409 },
      );
    }

    const movementByAccount = new Map<string, number>();
    for (const journal of journals) {
      const lines: any[] = Array.isArray(journal.lines) ? journal.lines : (journal.lines ? JSON.parse(journal.lines) : []);
      for (const line of lines) {
        const accountId = String(line.accountId ?? line.account_id ?? "");
        if (!pnlAccountIds.has(accountId)) continue;
        movementByAccount.set(
          accountId,
          (movementByAccount.get(accountId) ?? 0) + (Number(line.debit) || 0) - (Number(line.credit) || 0),
        );
      }
    }

    const roundBhd = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
    const lines: any[] = [];
    for (const account of pnlAccounts) {
      const movement = roundBhd(movementByAccount.get(String(account.id)) ?? 0);
      if (Math.abs(movement) < 0.001) continue;
      lines.push({
        accountId: account.id,
        debit: movement < 0 ? Math.abs(movement) : 0,
        credit: movement > 0 ? movement : 0,
        description: `Close ${account.name} for FY ${yearStart}–${yearStart + 1}`,
      });
    }
    if (!lines.length) {
      throw Object.assign(new Error("No posted income or expense activity was found for this branch and financial year."), { statusCode: 409 });
    }

    const pnlClosingNet = roundBhd(lines.reduce((sum, line) => sum + line.debit - line.credit, 0));
    if (Math.abs(pnlClosingNet) >= 0.001) {
      lines.push({
        accountId: equityAccount.id,
        debit: pnlClosingNet < 0 ? Math.abs(pnlClosingNet) : 0,
        credit: pnlClosingNet > 0 ? pnlClosingNet : 0,
        description: `Transfer FY ${yearStart}–${yearStart + 1} profit or loss to equity`,
      });
    }

    const validation = validateJournalLines(lines, accounts, true);
    if (!validation.ok) throw Object.assign(new Error(validation.error), { statusCode: 400 });
    const journalInput = { date: periodEnd, branch, voucherType: "JV", lines: validation.lines };
    await validateJournalHeader(client, journalInput, accounts);

    const id = randomUUID();
    const no = await nextVoucherNumber(client, "JV", periodEnd);
    const description = `Year-end closing entry — FY ${yearStart}–${yearStart + 1}`;
    const history = [{ date: new Date().toISOString(), action: "Saved", by: actor.name, actorId: actor.id }];
    const { rows } = await client.query(
      `INSERT INTO journal_entries (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'Draft',$8,$9,$10) RETURNING *`,
      [
        id, no, periodEnd, branch, "JV", referenceNo, description, actor.name,
        JSON.stringify(validation.lines), JSON.stringify(history),
      ],
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client?.release();
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// BALANCE SHEET
// ══════════════════════════════════════════════════════════════════════════════
router.get("/balance-sheet", async (req, res): Promise<void> => {
  try {
    const todayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bahrain",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const today = `${todayParts.find(part => part.type === "year")?.value}-${todayParts.find(part => part.type === "month")?.value}-${todayParts.find(part => part.type === "day")?.value}`;
    const asOfParam = req.query.asOf;
    const asOf = asOfParam === undefined ? today : typeof asOfParam === "string" ? asOfParam : "";
    const parsedAsOf = /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? new Date(`${asOf}T00:00:00.000Z`) : null;
    if (!parsedAsOf || !Number.isFinite(parsedAsOf.getTime()) || parsedAsOf.toISOString().slice(0, 10) !== asOf) {
      res.status(400).json({ error: "asOf must be a valid date in YYYY-MM-DD format." });
      return;
    }

    const { rows: accounts } = await q(`SELECT * FROM accounts ORDER BY code`);
    const { rows: laterJournals } = await q(
      `SELECT date,lines FROM journal_entries WHERE status='Posted' AND date > $1`,
      [asOf],
    );
    const laterMovements = new Map<string, number>();
    for (const journal of laterJournals) {
      const lines: any[] = Array.isArray(journal.lines)
        ? journal.lines
        : journal.lines ? JSON.parse(journal.lines) : [];
      for (const line of lines) {
        const accountId = String(line.accountId ?? line.account_id ?? "");
        if (!accountId) continue;
        laterMovements.set(
          accountId,
          (laterMovements.get(accountId) ?? 0) + num(line.debit) - num(line.credit),
        );
      }
    }
    const signedBalanceAsOf = (account: any) =>
      signedAccountBalance(account) - (laterMovements.get(String(account.id)) ?? 0);
    const balanceSheetTypes = new Set(["Assets", "Liabilities", "Equity"]);
    const profitLossTypes = new Set(["Revenue", "Cost of Goods Sold", "Expenses", "Other Income", "Other Expenses"]);
    const rows: any[] = withHierarchy(accounts
      .filter((account: any) => balanceSheetTypes.has(String(account.type)) && !isGroup(account, accounts)), accounts)
      .map((account: any) => {
        const signedBalance = signedBalanceAsOf(account);
        return {
          ...account,
          balance: roundLedgerAmount(
            debitNormalAccountTypes.has(String(account.type)) ? signedBalance : -signedBalance,
          ),
          statement_balance: roundLedgerAmount(
            account.type === "Assets" ? signedBalance : -signedBalance,
          ),
        };
      });
    const unclosedPnlBalance = roundLedgerAmount(
      -accounts
        .filter((account: any) => profitLossTypes.has(String(account.type)) && !isGroup(account, accounts))
        .reduce((sum: number, account: any) => sum + signedBalanceAsOf(account), 0),
    );
    rows.push({
      id: "calculated-unclosed-pnl",
      code: "",
      name: "Unclosed Profit & Loss balance",
      type: "Equity",
      balance: unclosedPnlBalance,
      statement_balance: unclosedPnlBalance,
      category_name: "Equity",
      classification_group_name: "Current period result",
      is_calculated: true,
    });
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ACCOUNTS PAYABLE
// ══════════════════════════════════════════════════════════════════════════════
router.get("/accounts-payable", async (req, res) => {
  try {
    const report = await supplierPayableReport({ query: q },
      branch => Boolean(req.staff && purchaseBranchAllowed(req.staff, branch)),
      Boolean(req.staff && globalPurchaseScope(req.staff)));
    res.json(report);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// ACCOUNTS RECEIVABLE
// ══════════════════════════════════════════════════════════════════════════════
router.get("/accounts-receivable", async (req, res) => {
  try {
    const { rows: legacyAll } = await q(
      `SELECT i.*, c.name as customer_name_full
       FROM invoices i LEFT JOIN customers c ON i.customer_id=c.id ORDER BY i.date DESC`
    );
    const { rows: backOfficeAll } = await q(
      `SELECT * FROM back_office_invoices ORDER BY due_date DESC, date DESC`
    );
    const { rows: receiptEvents } = await q(
      `SELECT source_payload FROM finance_posting_events
       WHERE source_type=$1 AND event_type=$2`,
      ["invoice_receipt", "received"],
    );
    const receiptTotals = new Map<string, number>();
    for (const event of receiptEvents) {
      let payload: any;
      try {
        payload = typeof event.source_payload === "string" ? JSON.parse(event.source_payload) : event.source_payload;
      } catch {
        continue;
      }
      const sourceType = String(payload?.sourceType ?? "");
      const invoiceId = String(payload?.invoiceId ?? "");
      if (!["legacy", "back_office"].includes(sourceType) || !invoiceId) continue;
      const key = `${sourceType}:${invoiceId}`;
      receiptTotals.set(key, (receiptTotals.get(key) ?? 0) + num(payload.amount));
    }
    const addReceiptBalances = (rows: any[], sourceType: "legacy" | "back_office") =>
      rows.map((invoice: any) => {
        const total = num(invoice.total ?? invoice.grand_total);
        const storedDue = invoice.amount_due === undefined ? total : num(invoice.amount_due);
        const receiptPaidAmount = receiptTotals.get(`${sourceType}:${invoice.id}`) ?? 0;
        const paidAmount = sourceType === "back_office"
          ? Math.max(0, total - storedDue)
          : receiptPaidAmount;
        const amountDue = sourceType === "back_office"
          ? Math.max(0, storedDue)
          : String(invoice.status) === "Paid" && paidAmount === 0
            ? 0
            : Math.max(0, total - paidAmount);
        return {
          ...invoice,
          paid_amount: paidAmount,
          amount_due: amountDue,
          status: paidAmount > 0 && amountDue === 0 ? "Paid" : paidAmount > 0 ? "Partially Paid" : invoice.status,
        };
      });
    const legacyWithBalances = addReceiptBalances(legacyAll, "legacy");
    const backOfficeWithBalances = addReceiptBalances(backOfficeAll, "back_office");
    const legacyUnpaid = legacyWithBalances.filter((invoice: any) =>
      !["Cancelled", "Paid", "Draft"].includes(String(invoice.status)) && num(invoice.amount_due) > 0,
    );
    const backOfficeUnpaid = backOfficeWithBalances.filter((invoice: any) =>
      !["Cancelled", "Paid", "Draft"].includes(String(invoice.status)) && num(invoice.amount_due) > 0,
    );
    const { rows: needsReview } = await q(
      `SELECT id, source_type, source_id, reason, updated_at FROM finance_posting_events
       WHERE status='NeedsReview' AND source_type IN ('invoice','invoice_receipt','sales_return')
       ORDER BY updated_at DESC`,
    );
    res.json({
      // Keep both invoice stores source-tagged: there is no reliable cross-store
      // invoice identity, so callers must not silently combine their balances.
      sources: {
        legacy: { unpaid: legacyUnpaid, all: legacyWithBalances },
        back_office: { unpaid: backOfficeUnpaid, all: backOfficeWithBalances },
      },
      unpaid: legacyUnpaid,
      all: legacyWithBalances,
      // These haven't reached the GL yet, so this report and the GL's AR control
      // account can disagree until each row is resolved.
      needs_review: needsReview,
      opening_balances: await openingSubledger({ query: q }, "customer", branch =>
        Boolean(req.staff && (req.staff.role === "Super Admin" || req.staff.branch === "All Branches" || req.staff.outlets.includes(branch)))),
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

const deliverySalesBranchScope = (staff: any) => {
  if (staff?.role === "Super Admin" || staff?.branch === "All Branches") {
    return { global: true, branches: [...RESTAURANT_OUTLETS] as string[] };
  }
  const assigned = recordBranchesForOutlets(staff?.outlets?.length ? staff.outlets : [staff?.branch ?? ""]);
  return {
    global: false,
    branches: assigned.filter((branch) => (RESTAURANT_OUTLETS as readonly string[]).includes(branch)),
  };
};

router.get("/accounts-receivable/delivery-sales", async (req, res) => {
  try {
    const rawFrom = typeof req.query.from === "string" ? req.query.from : undefined;
    const rawTo = typeof req.query.to === "string" ? req.query.to : undefined;
    if ((rawFrom && !validDateFilter(rawFrom)) || (rawTo && !validDateFilter(rawTo))) {
      res.status(400).json({ error: "Use valid calendar dates for the date range." });
      return;
    }
    const parsed = ListDeliveryPartnerSalesQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const from = validDateFilter(parsed.data.from);
    const to = validDateFilter(parsed.data.to);
    if (from && to && from > to) {
      res.status(400).json({ error: "The start date must be on or before the end date." });
      return;
    }

    const scope = deliverySalesBranchScope(req.staff);
    const requestedBranch = parsed.data.branch && parsed.data.branch !== "all" ? parsed.data.branch : undefined;
    if (requestedBranch && (
      !(RESTAURANT_OUTLETS as readonly string[]).includes(requestedBranch)
      || (!scope.global && !scope.branches.includes(requestedBranch))
    )) {
      res.status(403).json({ error: "You do not have access to this branch." });
      return;
    }
    const platform = parsed.data.platform && parsed.data.platform !== "all" ? parsed.data.platform : undefined;

    const salesWhere = [`status = 'Delivered'`];
    const salesParams: any[] = [];
    let salesIndex = 1;
    if (!scope.global) {
      salesWhere.push(`branch = ANY($${salesIndex++}::text[])`);
      salesParams.push(scope.branches);
    }
    if (requestedBranch) {
      salesWhere.push(`branch = $${salesIndex++}`);
      salesParams.push(requestedBranch);
    }
    if (from) {
      salesWhere.push(`DATE(created_at AT TIME ZONE 'Asia/Bahrain') >= $${salesIndex++}::date`);
      salesParams.push(from);
    }
    if (to) {
      salesWhere.push(`DATE(created_at AT TIME ZONE 'Asia/Bahrain') <= $${salesIndex++}::date`);
      salesParams.push(to);
    }
    if (platform) {
      salesWhere.push(`platform = $${salesIndex++}`);
      salesParams.push(platform);
    }
    const salesResult = await q(
      `SELECT platform, branch, COUNT(*)::int AS order_count, COALESCE(SUM(total), 0) AS gross_sales
       FROM delivery_orders WHERE ${salesWhere.join(" AND ")}
       GROUP BY platform, branch ORDER BY platform, branch`,
      salesParams,
    );
    const [platformRows, orderPlatformRows] = await Promise.all([
      q(`SELECT id, name FROM delivery_platforms ORDER BY name`),
      q(`SELECT DISTINCT platform FROM delivery_orders WHERE platform <> '' ORDER BY platform`),
    ]);
    const platformNames = new Map<string, string>();
    for (const row of platformRows.rows) platformNames.set(String(row.id), String(row.name));
    for (const row of orderPlatformRows.rows) {
      const id = String(row.platform);
      if (!platformNames.has(id)) platformNames.set(id, id);
    }
    const platformOptions = [...platformNames.entries()]
      .map(([id, name]) => ({ id, name }));
    const deliveredSales = salesResult.rows.map((row: any) => ({
      platform: String(row.platform),
      platformName: platformNames.get(String(row.platform)) ?? String(row.platform),
      branch: String(row.branch),
      orderCount: Number(row.order_count),
      grossSales: num(row.gross_sales),
    }));
    const response = {
      deliveredSales,
      deliveredSalesTotal: deliveredSales.reduce((sum: number, sale: any) => sum + sale.grossSales, 0),
      deliveredOrderCount: deliveredSales.reduce((sum: number, sale: any) => sum + sale.orderCount, 0),
      platforms: platformOptions,
      branches: scope.branches,
    };
    res.json(ListDeliveryPartnerSalesResponse.parse(response));
  } catch (e: any) {
    const missingSchema = e?.code === "42P01";
    res.status(e?.statusCode ?? (missingSchema ? 503 : 500)).json({
      error: missingSchema
        ? "Delivery order records are unavailable."
        : e?.message ?? "Unable to load delivery partner sales.",
    });
  }
});

router.get("/invoice-receipts", async (req, res) => {
  try {
    const [{ rows: events }, { rows: legacyInvoices }, { rows: backOfficeInvoices }] = await Promise.all([
      q(
        `SELECT f.id, f.source_id, f.journal_id, j.no AS journal_no, f.status, f.reason, f.source_payload, f.created_at, f.updated_at
         FROM finance_posting_events f
         LEFT JOIN journal_entries j ON j.id = f.journal_id
         WHERE f.source_type=$1 AND f.event_type=$2
         ORDER BY f.created_at DESC, f.id DESC`,
        ["invoice_receipt", "received"],
      ),
      q(
        `SELECT i.*, c.name AS customer_name_full
         FROM invoices i LEFT JOIN customers c ON i.customer_id=c.id`,
      ),
      q(`SELECT * FROM back_office_invoices`),
    ]);
    const invoiceBySource = new Map<string, any>();
    for (const invoice of legacyInvoices) invoiceBySource.set(`legacy:${invoice.id}`, invoice);
    for (const invoice of backOfficeInvoices) invoiceBySource.set(`back_office:${invoice.id}`, invoice);

    const receipts = events.map((event: any) => {
      const payload = reviewObject(event.source_payload);
      const sourceType = String(payload.sourceType ?? "");
      const invoiceId = String(payload.invoiceId ?? "");
      const invoice = invoiceBySource.get(`${sourceType}:${invoiceId}`);
      return {
        id: String(event.source_id ?? event.id),
        postingEventId: String(event.id),
        journalId: event.journal_id == null ? null : String(event.journal_id),
        journalNo: event.journal_no == null ? null : String(event.journal_no),
        invoiceId,
        invoiceSource: sourceType,
        invoiceNo: invoice?.no ?? invoice?.invoice_number ?? invoiceId,
        customerName: invoice?.customer_name ?? invoice?.customer_name_full ?? "—",
        branch: String(payload.branch ?? invoice?.branch ?? invoice?.location ?? ""),
        date: String(payload.date ?? event.created_at ?? "").slice(0, 10),
        amount: num(payload.amount),
        paymentMethodId: String(payload.paymentMethodId ?? ""),
        paymentMethodName: String(payload.paymentMethodName ?? "—"),
        reference: String(payload.reference ?? ""),
        status: String(event.status ?? "NeedsReview"),
        reason: event.reason == null ? null : String(event.reason),
        createdAt: event.created_at ?? null,
        updatedAt: event.updated_at ?? null,
      };
    });
    res.json(receipts);
  } catch (e: any) {
    req.log.error({ err: e }, "Unable to list invoice receipts");
    res.status(500).json({ error: "Invoice receipts could not be loaded." });
  }
});

router.post("/invoice-receipts", async (req, res) => {
  const sourceType = String(req.body?.sourceType ?? "");
  const invoiceId = String(req.body?.invoiceId ?? "").trim();
  const amount = Number(req.body?.amount);
  const paymentMethodId = String(req.body?.paymentMethodId ?? "").trim();
  const date = String(req.body?.date ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
  const reference = String(req.body?.reference ?? "").trim();
  if (!["legacy", "back_office"].includes(sourceType) || !invoiceId ||
      !Number.isFinite(amount) || amount <= 0 || !paymentMethodId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) {
    res.status(400).json({ error: "Invoice source, invoice, positive amount, payment method, and valid receipt date are required." });
    return;
  }

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const paymentMethods = await client.query(
      `SELECT id, name FROM payment_methods WHERE id=$1 AND enabled=TRUE`,
      [paymentMethodId],
    );
    if (!paymentMethods.rows[0]) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(400).json({ error: "Select an enabled payment method." });
      return;
    }

    const tableName = sourceType === "back_office" ? "back_office_invoices" : "invoices";
    const invoiceResult = await client.query(
      `SELECT * FROM ${tableName} WHERE id=$1 FOR UPDATE`,
      [invoiceId],
    );
    const invoice = invoiceResult.rows[0];
    if (!invoice) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(404).json({ error: "Invoice not found in the selected source." });
      return;
    }
    if (["Draft", "Cancelled"].includes(String(invoice.status))) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "Draft or cancelled invoices cannot receive payments." });
      return;
    }
    const total = num(invoice.total ?? invoice.grand_total);
    const receiptRows = await client.query(
      `SELECT source_payload FROM finance_posting_events
       WHERE source_type=$1 AND event_type=$2`,
      ["invoice_receipt", "received"],
    );
    const alreadyReceived = receiptRows.rows.reduce((sum: number, row: any) => {
      let payload: any;
      try {
        payload = typeof row.source_payload === "string" ? JSON.parse(row.source_payload) : row.source_payload;
      } catch {
        return sum;
      }
      return payload?.sourceType === sourceType && String(payload?.invoiceId) === invoiceId
        ? sum + num(payload.amount)
        : sum;
    }, 0);
    const storedDue = sourceType === "back_office" && invoice.amount_due !== undefined
      ? num(invoice.amount_due)
      : total;
    const outstanding = sourceType === "back_office"
      ? Math.max(0, storedDue)
      : String(invoice.status) === "Paid"
        ? 0
        : Math.max(0, storedDue - alreadyReceived);
    if (amount > outstanding + 0.0005) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "Receipt exceeds the invoice balance.", amountDue: outstanding });
      return;
    }

    const receiptId = randomUUID();
    const branch = String(invoice.branch ?? invoice.location ?? "").trim();
    const configuredBranch = branch
      ? await client.query(`SELECT 1 FROM branches WHERE name=$1 AND status='Active'`, [branch])
      : { rows: [] };
    if (!configuredBranch.rows.length) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "The invoice must have an active configured branch before a receipt can be recorded." });
      return;
    }
    const payload = {
      sourceType,
      branch,
      invoiceId,
      amount: Math.round(amount * 1000) / 1000,
      paymentMethodId,
      paymentMethodName: paymentMethods.rows[0].name,
      paymentMethodType: paymentMethods.rows[0].type,
      reference,
    };
    const posting = await buildInvoiceReceiptLines(client, payload);
    const event = await createFinancePostingEvent(client, {
      sourceType: "invoice_receipt",
      sourceId: receiptId,
      eventType: "received",
      sourcePayload: payload,
      lines: posting.lines,
      reason: posting.reason,
      description: `Receipt for invoice ${invoice.no ?? invoice.id}`,
      date,
      branch,
    });
    const newDue = Math.max(0, outstanding - amount);
    if (sourceType === "back_office") {
      await client.query(
        `UPDATE back_office_invoices
         SET amount_due=$1, status=$2, updated_at=NOW()
         WHERE id=$3`,
        [newDue.toFixed(3), newDue === 0 ? "Paid" : "Unpaid", invoiceId],
      );
    }
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json({
      id: receiptId,
      invoice_id: invoiceId,
      source_type: sourceType,
      date,
      amount: Math.round(amount * 1000) / 1000,
      amount_due: newDue,
      status: event.status,
      reason: event.reason,
    });
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    req.log.error({ err: e }, "Unable to record invoice receipt");
    res.status(500).json({ error: "The invoice receipt could not be recorded." });
  } finally {
    client.release();
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// CASH & BANK LEDGER
// ══════════════════════════════════════════════════════════════════════════════
router.get("/bank-transactions", async (req, res) => {
  try {
    const { account } = req.query;
    const { rows } = account
      ? await q(`SELECT * FROM bank_transactions WHERE bank_account_id=$1 ORDER BY date,id`, [account])
      : await q(`SELECT * FROM bank_transactions ORDER BY date,id`);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// CASHIER ADJUSTMENTS
// ══════════════════════════════════════════════════════════════════════════════
type CashierAdjustmentInput = {
  date: string;
  branch: string;
  cashier: string;
  shift: string;
  expectedCash: number;
  actualCash: number;
  debitAccountId: string;
  creditAccountId: string;
  remarks: string;
};

function parseCashierAdjustmentInput(body: any): CashierAdjustmentInput {
  const date = typeof body?.date === "string" ? body.date.trim() : "";
  const branch = typeof body?.branch === "string" ? body.branch.trim() : "";
  const cashier = typeof body?.cashier === "string" ? body.cashier.trim() : "";
  const debitAccountId = typeof body?.debitAccountId === "string" ? body.debitAccountId.trim() : "";
  const creditAccountId = typeof body?.creditAccountId === "string" ? body.creditAccountId.trim() : "";
  const expectedCash = reviewNumber(body?.expectedCash);
  const actualCash = reviewNumber(body?.actualCash);
  const validAmount = (value: number | null) =>
    value !== null && value >= 0 && value <= 999999999.999 &&
    Math.abs(value * 1000 - Math.round(value * 1000)) <= 1e-8;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      !branch || !cashier || !debitAccountId || !creditAccountId ||
      !validAmount(expectedCash) || !validAmount(actualCash)) {
    throw Object.assign(
      new Error("Date, branch, cashier, debit and credit accounts, and valid cash amounts are required."),
      { statusCode: 400 },
    );
  }
  if (debitAccountId === creditAccountId) {
    throw Object.assign(new Error("Debit and credit accounts must be different."), { statusCode: 400 });
  }
  return {
    date, branch, cashier, shift: typeof body?.shift === "string" ? body.shift : "",
    expectedCash: expectedCash!, actualCash: actualCash!,
    debitAccountId, creditAccountId,
    remarks: typeof body?.remarks === "string" ? body.remarks.trim() : "",
  };
}

async function validateCashierAdjustmentAccounts(client: any, input: CashierAdjustmentInput) {
  const { rows } = await client.query(
    `SELECT a.id, a.branch, a.status, a.is_group_account,
            EXISTS (SELECT 1 FROM accounts child WHERE child.parent_id = a.id) AS has_children
     FROM accounts a
     WHERE a.id = ANY($1::text[])
     FOR SHARE`,
    [[input.debitAccountId, input.creditAccountId]],
  );
  const accountsById = new Map(rows.map((account: any) => [account.id, account]));
  for (const accountId of [input.debitAccountId, input.creditAccountId]) {
    const account: any = accountsById.get(accountId);
    if (!account) throw Object.assign(new Error("Choose accounts that exist in Chart of Accounts."), { statusCode: 400 });
    if (![input.branch, "All Branches"].includes(account.branch)) {
      throw Object.assign(new Error("Both accounts must belong to the selected branch or All Branches."), { statusCode: 400 });
    }
    if (account.status !== "Active") {
      throw Object.assign(new Error("Both accounts must be active."), { statusCode: 400 });
    }
    if (account.is_group_account || account.has_children) {
      throw Object.assign(new Error("Choose posting accounts, not group accounts."), { statusCode: 400 });
    }
  }
}

router.get("/cashier-adjustments", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM cashier_adjustments ORDER BY date DESC, no DESC`);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/cashier-adjustments", async (req, res): Promise<void> => {
  const actor = req.staff;
  if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  const client = await pool.connect();
  try {
    const input = parseCashierAdjustmentInput(req.body);
    assertJournalScope(actor, { branch: input.branch });
    await client.query("BEGIN");
    await validateCashierAdjustmentAccounts(client, input);
    await client.query("SELECT pg_advisory_xact_lock(hashtext('cashier_adjustment_number'))");
    const { rows: cnt } = await client.query(`SELECT COUNT(*) FROM cashier_adjustments`);
    const no = `CA-${new Date().getFullYear()}-${String(Number(cnt[0].count) + 1).padStart(3, "0")}`;
    const id = randomUUID();
    const history = [{ date: new Date().toISOString(), action: "Draft created", by: actor.name, actorId: actor.id }];
    const { rows } = await client.query(
      `INSERT INTO cashier_adjustments
         (id,no,date,branch,cashier,shift,expected_cash,actual_cash,type,
          debit_account_id,credit_account_id,status,submitted_by_id,approval_history,remarks)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Draft',$12,$13,$14) RETURNING *`,
      [
        id, no, input.date, input.branch, input.cashier, input.shift,
        input.expectedCash, input.actualCash,
        input.actualCash >= input.expectedCash ? "Excess" : "Short",
        input.debitAccountId, input.creditAccountId, actor.id, JSON.stringify(history), input.remarks,
      ],
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.put("/cashier-adjustments/:id", async (req, res): Promise<void> => {
  const actor = req.staff;
  if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  const client = await pool.connect();
  try {
    const input = parseCashierAdjustmentInput(req.body);
    assertJournalScope(actor, { branch: input.branch });
    await client.query("BEGIN");
    const { rows: currentRows } = await client.query(
      `SELECT * FROM cashier_adjustments WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    const current = currentRows[0];
    if (!current) throw Object.assign(new Error("Cashier adjustment not found."), { statusCode: 404 });
    assertJournalScope(actor, current);
    if (!["Draft", "Returned"].includes(current.status)) {
      throw Object.assign(new Error("Only Draft or Returned adjustments can be edited."), { statusCode: 409 });
    }
    await validateCashierAdjustmentAccounts(client, input);
    const history = [{ date: new Date().toISOString(), action: "Draft edited", by: actor.name, actorId: actor.id }];
    const { rows } = await client.query(
      `UPDATE cashier_adjustments
       SET date=$1,branch=$2,cashier=$3,shift=$4,expected_cash=$5,actual_cash=$6,type=$7,
           debit_account_id=$8,credit_account_id=$9,status='Draft',submitted_by_id=$10,
           approval_history=COALESCE(approval_history,'[]'::jsonb) || $11::jsonb,
           remarks=$12,updated_at=NOW()
       WHERE id=$13 RETURNING *`,
      [
        input.date, input.branch, input.cashier, input.shift, input.expectedCash, input.actualCash,
        input.actualCash >= input.expectedCash ? "Excess" : "Short",
        input.debitAccountId, input.creditAccountId, actor.id, JSON.stringify(history), input.remarks, req.params.id,
      ],
    );
    await client.query("COMMIT");
    res.json(rows[0]);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.post("/cashier-adjustments/:id/submit", async (req, res): Promise<void> => {
  const actor = req.staff;
  if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  const client = await pool.connect();
  try {
    await ensureApprovalLinkSchema();
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT * FROM cashier_adjustments WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    const adjustment = rows[0];
    if (!adjustment) throw Object.assign(new Error("Cashier adjustment not found."), { statusCode: 404 });
    assertJournalScope(actor, adjustment);
    if (!["Draft", "Returned"].includes(adjustment.status)) {
      throw Object.assign(new Error("Only Draft or Returned adjustments can be submitted for review."), { statusCode: 409 });
    }
    const variance = Math.abs(Number(adjustment.actual_cash) - Number(adjustment.expected_cash));
    if (variance < 0.0005) {
      throw Object.assign(new Error("There is no cash variance to review or post."), { statusCode: 400 });
    }
    await validateCashierAdjustmentAccounts(client, {
      date: adjustment.date,
      branch: adjustment.branch,
      cashier: adjustment.cashier,
      shift: adjustment.shift,
      expectedCash: Number(adjustment.expected_cash),
      actualCash: Number(adjustment.actual_cash),
      debitAccountId: adjustment.debit_account_id,
      creditAccountId: adjustment.credit_account_id,
      remarks: adjustment.remarks ?? "",
    });
    const approval = await submitForApprovalInTransaction(client, {
      type: "Cashier Adjustment",
      sourceType: "cashier_adjustment",
      sourceId: adjustment.id,
      sourceNo: adjustment.no,
      sourcePath: "/finance/cashier-adjustment",
      submittedById: actor.id,
      submittedBy: actor.name,
      date: adjustment.date,
      amount: variance,
      description: `${adjustment.type} cash variance for ${adjustment.cashier} at ${adjustment.branch}`,
    });
    await client.query(
      `UPDATE cashier_adjustments
       SET approval_history=COALESCE(approval_history,'[]'::jsonb) || jsonb_build_array(
         jsonb_build_object('date',NOW(),'action','Submitted for Review','by',$1::text,'actorId',$2::text)
       ), updated_at=NOW()
       WHERE id=$3`,
      [actor.name, actor.id, adjustment.id],
    );
    await client.query("COMMIT");
    res.json(approval);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.post("/cashier-adjustments/:id/post", async (req, res): Promise<void> => {
  const actor = req.staff;
  if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  if (!canDecideJournal(actor)) {
    res.status(403).json({ error: "Posting cashier adjustments requires administrator Accounts & Finance access." });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT * FROM cashier_adjustments WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    const adjustment = rows[0];
    if (!adjustment) throw Object.assign(new Error("Cashier adjustment not found."), { statusCode: 404 });
    assertJournalScope(actor, adjustment);
    if (adjustment.status !== "Approved") {
      throw Object.assign(new Error("Only an approved cashier adjustment can be posted."), { statusCode: 409 });
    }
    const expected = Number(adjustment.expected_cash);
    const actual = Number(adjustment.actual_cash);
    const variance = Math.abs(actual - expected);
    let journalId: string | null = null;
    let finalStatus = "No Variance";
    if (variance >= 0.0005) {
      const event = await createFinancePostingEvent(client, {
        sourceType: "cashier_adjustment",
        sourceId: adjustment.id,
        eventType: "recorded",
        sourcePayload: {
          expected_cash: expected, actual_cash: actual,
          debit_account_id: adjustment.debit_account_id,
          credit_account_id: adjustment.credit_account_id,
        },
        lines: [
          { accountId: adjustment.debit_account_id, debit: variance, credit: 0 },
          { accountId: adjustment.credit_account_id, debit: 0, credit: variance },
        ],
        date: adjustment.date,
        branch: adjustment.branch,
        description: `Cashier adjustment ${adjustment.no} (${adjustment.cashier})`,
        createdBy: actor.name,
      }, { id: actor.id, name: actor.name });
      if (event.status !== "Posted" || !event.journal_id) {
        throw Object.assign(new Error(event.reason || "The variance journal could not be posted."), { statusCode: 422 });
      }
      journalId = event.journal_id;
      finalStatus = "Posted";
    }
    await client.query(
      `UPDATE cashier_adjustments
       SET status=$1,posted_journal_id=$2,
           approval_history=COALESCE(approval_history,'[]'::jsonb) || jsonb_build_array(
             jsonb_build_object('date',NOW(),'action',$1::text,'by',$3::text,'actorId',$4::text)
           ),
           updated_at=NOW()
       WHERE id=$5`,
      [finalStatus, journalId, actor.name, actor.id, adjustment.id],
    );
    await client.query("COMMIT");
    const { rows: updated } = await q(`SELECT * FROM cashier_adjustments WHERE id=$1`, [adjustment.id]);
    res.json(updated[0]);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

router.post("/cashier-adjustments/:id/reverse", async (req, res): Promise<void> => {
  const actor = req.staff;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!actor) { res.status(401).json({ error: "Authenticated staff session required" }); return; }
  if (!reason) { res.status(400).json({ error: "A reason is required to reverse a cashier adjustment." }); return; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`cashier_adjustment_reversal:${req.params.id}`]);
    const { rows } = await client.query(
      `SELECT * FROM cashier_adjustments WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    const adjustment = rows[0];
    if (!adjustment) throw Object.assign(new Error("Cashier adjustment not found."), { statusCode: 404 });
    assertJournalScope(actor, adjustment);
    if (adjustment.status !== "Posted") {
      throw Object.assign(new Error("Only posted cashier adjustments can be reversed."), { statusCode: 409 });
    }
    const { rows: eventRows } = await client.query(
      `SELECT journal_id FROM finance_posting_events
       WHERE source_type='cashier_adjustment' AND source_id=$1 AND event_type='recorded' AND status='Posted'`,
      [adjustment.id],
    );
    const originalJournalId = adjustment.posted_journal_id ?? eventRows[0]?.journal_id;
    if (!originalJournalId) {
      throw Object.assign(new Error("This adjustment has no posted journal to reverse."), { statusCode: 409 });
    }
    if (adjustment.reversal_journal_id) {
      const { rows: existingRows } = await client.query(
        `SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE`,
        [adjustment.reversal_journal_id],
      );
      const existingReversal = existingRows[0];
      if (existingReversal && !["Rejected", "Cancelled"].includes(existingReversal.status)) {
        throw Object.assign(new Error(`A reversal draft already exists: ${existingReversal.no} (${existingReversal.status}).`), { statusCode: 409 });
      }
    }
    const { rows: originalRows } = await client.query(
      `SELECT * FROM journal_entries WHERE id=$1 FOR UPDATE`,
      [originalJournalId],
    );
    const original = originalRows[0];
    if (!original || original.status !== "Posted") {
      throw Object.assign(new Error("The linked original journal is not available for reversal."), { statusCode: 409 });
    }
    const accounts = await client.query(`SELECT * FROM accounts`);
    const validation = validateJournalLines(original.lines, accounts.rows, true);
    if (!validation.ok) {
      throw Object.assign(new Error(`Original journal cannot be reversed: ${validation.error}`), { statusCode: 409 });
    }
    const reversalDate = new Date().toISOString().slice(0, 10);
    const no = await nextVoucherNumber(client, original.voucher_type || "JV", reversalDate);
    const reversalId = randomUUID();
    const reference = `REVERSAL:cashier_adjustment:${adjustment.id}`;
    const reversalDescription = `Reversal of cashier adjustment ${adjustment.no} — ${reason}`;
    const history = [{
      date: new Date().toISOString(),
      action: "Cashier adjustment reversal draft created",
      by: actor.name,
      actorId: actor.id,
      originalJournalId: original.id,
      originalJournalNo: original.no,
      sourceAdjustmentId: adjustment.id,
      sourceAdjustmentNo: adjustment.no,
      reason,
    }];
    const { rows: reversalRows } = await client.query(
      `INSERT INTO journal_entries
         (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'Draft',$8,$9,$10)
       RETURNING *`,
      [
        reversalId, no, reversalDate, adjustment.branch, original.voucher_type || "JV",
        reference, reversalDescription, actor.name,
        JSON.stringify(reverseJournalLines(validation.lines)), JSON.stringify(history),
      ],
    );
    await client.query(
      `UPDATE cashier_adjustments
       SET status='Reversal Draft',reversal_journal_id=$1,reversal_reason=$2,
           approval_history=COALESCE(approval_history,'[]'::jsonb) || jsonb_build_array(
             jsonb_build_object('date',NOW(),'action','Reversal Draft Created','by',$3::text,'actorId',$4::text,'comment',$2::text)
           ),updated_at=NOW()
       WHERE id=$5`,
      [reversalId, reason, actor.name, actor.id, adjustment.id],
    );
    await client.query("COMMIT");
    res.status(201).json(reversalRows[0]);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// REVENUE MANAGEMENT
// ══════════════════════════════════════════════════════════════════════════════
router.get("/revenue-management", async (_req, res) => {
  try {
    const REVENUE_REPORT_START_DATE = await reportingStartDate(pool);
    const { rows: invs } = await q(
      `SELECT * FROM invoices
       WHERE status NOT IN ('Cancelled','Draft') AND date >= $1
       ORDER BY date`,
      [REVENUE_REPORT_START_DATE],
    );
    const { rows: backOfficeRows } = await q(
      `SELECT * FROM back_office_invoices
       WHERE status NOT IN ('Cancelled','Draft') AND date >= $1
       ORDER BY date`,
      [REVENUE_REPORT_START_DATE],
    );
    const { rows: posOrders } = await q(
      `SELECT id, order_no, date, location, amount, status
       FROM orders WHERE status='Served' AND date >= $1 ORDER BY date, id`,
      [REVENUE_REPORT_START_DATE],
    );
    // Keep source records separate in the response while including both live
    // invoices and served POS orders in the revenue totals.
    const byBranch: Record<string, number> = {};
    const byMonth:  Record<string, number> = {};
    const byChannel: Record<string, number> = {};
    let total = 0;
    const addRevenue = (amount: number, branch: string, date: string, channel: string) => {
      const amt = amount;
      total += amt;
      byBranch[branch] = (byBranch[branch] || 0) + amt;
      const month = (date || "").slice(0, 7);
      byMonth[month] = (byMonth[month] || 0) + amt;
      byChannel[channel] = (byChannel[channel] || 0) + amt;
    };
    for (const inv of invs) {
      addRevenue(num(inv.total), inv.location || "Unknown", inv.date || "", inv.order_type || inv.channel || "Dine-in");
    }
    const { rows: posPostingEvents } = await q(
      `SELECT source_id,status,reason FROM finance_posting_events
       WHERE source_type=$1 AND event_type=$2`,
      ["pos_order", "served"],
    );
    const posPostingById = new Map(posPostingEvents.map((event: any) => [String(event.source_id), event]));
    const normalizedPosOrders = posOrders.map((order: any) => ({
      ...order,
      no: order.order_no || order.id,
      total: num(order.amount),
      source: "POS",
      finance_status: posPostingById.get(String(order.id))?.status ?? "Not linked",
      finance_reason: posPostingById.get(String(order.id))?.reason ?? null,
    }));
    const unpostedPosOrders = normalizedPosOrders.filter((order: any) => order.finance_status !== "Posted");
    const normalizedBackOfficeInvoices = backOfficeRows.map((invoice: any) => ({
      ...invoice,
      total: num(invoice.total),
      location: invoice.branch || "Unknown",
      source: "Back-office invoice",
    }));
    for (const order of normalizedPosOrders) {
      addRevenue(num(order.amount), order.location || "Unknown", order.date || "", "POS");
    }
    for (const invoice of normalizedBackOfficeInvoices) {
      addRevenue(num(invoice.total), invoice.location, invoice.date || "", "Back-office invoice");
    }
    res.json({
      total,
      legacy_invoice_revenue: invs.reduce((sum: number, invoice: any) => sum + num(invoice.total), 0),
      pos_revenue: normalizedPosOrders.reduce((sum: number, order: any) => sum + num(order.amount), 0),
      back_office_invoice_revenue: normalizedBackOfficeInvoices.reduce((sum: number, invoice: any) => sum + num(invoice.total), 0),
      pos_orders: normalizedPosOrders,
      pos_posting_summary: {
        posted_count: normalizedPosOrders.length - unpostedPosOrders.length,
        unposted_count: unpostedPosOrders.length,
        unposted_gross: roundLedgerAmount(unpostedPosOrders.reduce((sum: number, order: any) => sum + num(order.amount), 0)),
      },
      back_office_invoices: normalizedBackOfficeInvoices,
      source_integrity_note: "POS, legacy invoices, and back-office invoices are kept source-tagged. Cross-source overlap is not inferred or removed from combined totals.",
      by_branch:  Object.entries(byBranch).map(([name, value]) => ({ name, value })),
      by_month:   Object.entries(byMonth).map(([name, value])  => ({ name, value })),
      by_channel: Object.entries(byChannel).map(([name, value])=> ({ name, value })),
      invoices: invs,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// VAT REPORTS
// ══════════════════════════════════════════════════════════════════════════════
router.get("/vat-reports", async (_req, res) => {
  try {
    let vatSettings: any = null;
    try {
      const { rows } = await q(`SELECT data FROM tax_settings WHERE section=$1`, ["vat"]);
      const raw = rows[0]?.data;
      vatSettings = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      // Transaction VAT amounts below come from stored source values. Settings
      // are only used to display the configured standard rate.
    }
    const vatRegistered = typeof vatSettings?.vatRegistered === "boolean" ? vatSettings.vatRegistered : null;
    const configuredRate = Number(vatSettings?.vatRate);
    const VAT_RATE = vatRegistered === false || !Number.isFinite(configuredRate) || configuredRate < 0
      ? null
      : configuredRate / 100;
    // Output VAT from invoices
    const { rows: invs } = await q(
      `SELECT i.*, c.name as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id=c.id
       WHERE i.status NOT IN ('Cancelled','Draft') ORDER BY i.date`
    );
    const invoiceOutputLines = invs.map((inv: any) => ({
      date: inv.date, reference: inv.no, party: inv.customer_name || inv.customer_name_full || "Customer",
      description: `Invoice sale — ${inv.no}`, net_amount: num(inv.subtotal), vat_amount: num(inv.vat),
      type: "output", source: "Legacy invoice",
    }));
    const { rows: backOfficeInvoices } = await q(
      `SELECT * FROM back_office_invoices
       WHERE status NOT IN ('Cancelled','Draft') ORDER BY date`,
    );
    const backOfficeOutputLines = backOfficeInvoices.map((invoice: any) => ({
      date: invoice.date,
      reference: invoice.no,
      party: invoice.customer_name || "Customer",
      description: `Back-office invoice — ${invoice.no}`,
      net_amount: num(invoice.subtotal),
      vat_amount: num(invoice.vat),
      type: "output",
      source: "Back-office invoice",
    }));
    const { rows: posEvents } = await q(
      `SELECT id, source_id, status, source_payload FROM finance_posting_events
       WHERE source_type=$1 AND event_type=$2 ORDER BY created_at`,
      ["pos_order", "served"],
    );
    const posOutputLines: any[] = [];
    // Dates of excluded sales, so the report can warn for the selected period only.
    const unclassifiedPosDates: (string | null)[] = [];
    for (const event of posEvents) {
      let payload: any;
      try {
        payload = typeof event.source_payload === "string"
          ? JSON.parse(event.source_payload)
          : event.source_payload;
      } catch {
        payload = null;
      }
      const subtotal = Number(payload?.subtotal);
      const discount = Number(payload?.discount ?? 0);
      const vat = Number(payload?.vat);
      if (!Array.isArray(payload?.items) || payload.items.length === 0 ||
          !Number.isFinite(subtotal) || !Number.isFinite(discount) || !Number.isFinite(vat) ||
          subtotal - discount < 0) {
        unclassifiedPosDates.push(typeof payload?.date === "string" ? payload.date : null);
        continue;
      }
      posOutputLines.push({
        date: payload.date,
        reference: event.source_id,
        party: "POS customer",
        description: `POS sale — ${event.source_id}`,
        net_amount: Number.isFinite(Number(payload.netItems))
          ? Number(payload.netItems)
          : subtotal - discount - (payload.vatInclusive === true ? Number(payload.itemVat ?? vat) : 0),
        vat_amount: vat,
        type: "output",
        source: "POS",
        posting_status: event.status,
        service_charge_amount: num(payload.serviceCharge),
      });
    }
    const outputLines = [...invoiceOutputLines, ...backOfficeOutputLines, ...posOutputLines];
    // Input VAT from purchase entries
    const { rows: pes } = await q(
      `SELECT pe.*, pe.vendor AS vendor_name FROM purchase_entries pe
       WHERE (
         (COALESCE(pe.grni_flow, false)=false AND pe.status NOT IN ('Draft','Cancelled'))
         OR (pe.grni_flow=true AND pe.status IN ('Received','Paid') AND EXISTS (
           SELECT 1 FROM finance_posting_events f
           WHERE f.source_type='purchase_entry' AND f.source_id=pe.id::text
             AND f.event_type='received' AND f.status='Posted'
         ))
       ) ORDER BY pe.date`
    );
    const inputLines = pes.map((pe: any) => ({
      date: pe.date, reference: pe.no, party: pe.vendor_name || "Vendor",
      description: `Purchase — ${pe.item || pe.no}`, net_amount: num(pe.unit_price) * num(pe.quantity),
      vat_amount: num(pe.unit_price) * num(pe.quantity) * num(pe.vat) / 100,
      vat_rate: num(pe.vat), type: "input", source: "Purchase entry",
    }));
    // Petty-cash VAT belongs in the input-VAT report only after its journal
    // actually posted. Drafts and unresolved finance events must not be claimed.
    const { rows: pettyCashVatRows } = await q(
      `SELECT v.date, v.no, v.branch, v.description AS voucher_description,
              l.description AS line_description, l.reference,
              l.amount, l.vat_amount, l.vat_rate
       FROM petty_cash_voucher_lines l
       JOIN petty_cash_vouchers v ON v.id=l.voucher_id
       JOIN finance_posting_events f
         ON f.source_type='petty_cash'
        AND f.source_id=v.id
        AND f.event_type='paid'
        AND f.status='Posted'
       WHERE l.vat_amount > 0
       ORDER BY v.date, v.no, l.line_no`,
    );
    const pettyCashInputLines = pettyCashVatRows.map((line: any) => ({
      date: line.date,
      reference: line.reference ? `${line.no} / ${line.reference}` : line.no,
      party: line.branch,
      description: `Petty cash — ${line.line_description || line.voucher_description}`,
      net_amount: num(line.amount),
      vat_amount: num(line.vat_amount),
      vat_rate: num(line.vat_rate),
      type: "input",
      source: "Petty cash",
    }));
    inputLines.push(...pettyCashInputLines);
    const totalOutput = outputLines.reduce((s: number, l: any) => s + l.vat_amount, 0);
    const totalInput  = inputLines.reduce((s: number, l: any)  => s + l.vat_amount, 0);
    const company: Record<string, string> = {};
    try {
      const { rows } = await q(
        `SELECT key, value FROM company_settings WHERE key IN ('name','vatNumber','fiscalYear')`,
      );
      for (const row of rows) company[row.key] = row.value;
    } catch {
      // Header details only; the report falls back to a calendar fiscal year.
    }
    res.json({
      company,
      unclassified_pos_dates: unclassifiedPosDates,
      vat_rate: VAT_RATE,
      vat_registered: vatRegistered,
      unclassified_pos_count: posEvents.length - posOutputLines.length,
      source_integrity_note: "POS, legacy invoices, and back-office invoices are kept source-tagged. Cross-source overlap is not inferred or removed from combined totals.",
      output_lines: outputLines,
      input_lines:  inputLines,
      total_output: totalOutput,
      total_input:  totalInput,
      net_payable:  totalOutput - totalInput,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// CASH CLOSINGS
// ══════════════════════════════════════════════════════════════════════════════
router.get("/cash-closings", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM cash_closings ORDER BY date DESC, no DESC`);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/cash-closings", async (req, res) => {
  let client: any;
  try {
    const b = req.body;
    const validDate = (value: unknown) => {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00.000Z`);
      return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!validDate(b.date) || !String(b.cashier ?? "").trim() || !String(b.branch ?? "").trim()) {
      res.status(400).json({ error: "A valid date, cashier, and branch are required." });
      return;
    }
    if (req.staff) assertJournalScope(req.staff, b);
    if ([b.openingCash ?? 0, b.closingCash].some(v => v == null || String(v).trim() === '' || !Number.isFinite(Number(v)) || Number(v) < 0 || Math.abs(Number(v)*1000 - Math.round(Number(v)*1000)) > 1e-7)) {
      res.status(400).json({ error: "Enter non-negative opening and counted cash with up to three decimal places." }); return;
    }
    if (b.openingCash == null || String(b.openingCash).trim() === "") {
      res.status(400).json({ error: "Enter the opening till count. Do not assume an unverified opening balance." }); return;
    }
    rejectTraining(b.notes, b.reference);
    const posTotals = await getPosPaymentTotals(b.date, b.date, b.branch);
    let declaredPaymentTotals: Array<{
      payment_method_id: string;
      method_type: string;
      method_name: string;
      amount: number;
    }>;
    if (Array.isArray(b.paymentSales)) {
      const methodsById = new Map(posTotals.payment_totals.map(method => [method.payment_method_id, method]));
      const seen = new Set<string>();
      declaredPaymentTotals = [];
      for (const line of b.paymentSales) {
        const methodId = String(line.paymentMethodId ?? "");
        const method = methodsById.get(methodId);
        const amount = Number(line.amount);
        if (!method || seen.has(methodId) || !Number.isFinite(amount) || amount < 0 ||
          Math.abs(amount * 1000 - Math.round(amount * 1000)) > 0.00001) {
          res.status(400).json({ error: "Closing amounts must use unique configured methods and valid BHD amounts." });
          return;
        }
        seen.add(methodId);
        declaredPaymentTotals.push({
          payment_method_id: method.payment_method_id,
          method_type: method.method_type,
          method_name: method.method_name,
          amount: Math.round(amount * 1000) / 1000,
        });
      }
    } else {
      declaredPaymentTotals = [
        { payment_method_id: "legacy-cash", method_type: "cash", method_name: "Cash", amount: num(b.cashSales) },
        { payment_method_id: "legacy-card", method_type: "card", method_name: "Card", amount: num(b.cardSales) },
        { payment_method_id: "legacy-benefit", method_type: "benefit", method_name: "BenefitPay", amount: num(b.benefitPaySales) },
      ];
    }
    const salesByType = (type: string) =>
      declaredPaymentTotals.filter(method => method.method_type === type).reduce((sum, method) => sum + method.amount, 0);
    const cashSales = salesByType("cash");
    const cardSales = salesByType("card");
    const benefitPaySales = salesByType("benefit");
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('cash-closing-number'))");
    const { rows: cnt } = await client.query(`SELECT COUNT(*) FROM cash_closings`);
    const no = `CC-${new Date().getFullYear()}-${String(Number(cnt[0].count)+1).padStart(3,"0")}`;
    const id = `cc-${Date.now()}`;
    const total = declaredPaymentTotals.reduce((sum, method) => sum + method.amount, 0);
    const expected = num(b.openingCash) + cashSales;
    const diff = num(b.closingCash) - expected;
    const status = Math.abs(diff) < 0.0005 ? "Balanced" : diff > 0 ? "Over" : "Short";
    const paymentTotalsSnapshot = {
      payment_totals: posTotals.payment_totals,
      total_amount: posTotals.total_amount,
      unrecorded_order_count: posTotals.unrecorded_order_count,
      unrecorded_amount: posTotals.unrecorded_amount,
    };
    const { rows } = await client.query(
      `INSERT INTO cash_closings (
         id,no,date,cashier,branch,shift,opening_cash,cash_sales,card_sales,benefit_pay_sales,
         total_sales,expected_cash,closing_cash,difference,status,notes,payment_totals_snapshot,declared_payment_totals
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb) RETURNING *`,
       [id, no, b.date, b.cashier, b.branch, b.shift,
        num(b.openingCash), cashSales, cardSales, benefitPaySales,
        total, expected, num(b.closingCash), diff, status, b.notes || "",
        JSON.stringify(paymentTotalsSnapshot), JSON.stringify(declaredPaymentTotals)]
     );
     if (Math.abs(diff) >= 0.0005) {
       const mappings = await readAccountMappings(b.branch);
       const amount = Math.abs(diff);
       const lines = diff > 0 && mappings.cashOnHand && mappings.cashOverage
         ? [{ accountId: mappings.cashOnHand, debit: amount, credit: 0 }, { accountId: mappings.cashOverage, debit: 0, credit: amount }]
         : diff < 0 && mappings.cashShortage && mappings.cashOnHand
           ? [{ accountId: mappings.cashShortage, debit: amount, credit: 0 }, { accountId: mappings.cashOnHand, debit: 0, credit: amount }]
           : undefined;
       await createFinancePostingEvent(client, {
         sourceType: "cash_closing", sourceId: id, eventType: "variance",
         sourcePayload: { difference: rows[0].difference }, lines, date: b.date, branch: b.branch,
         description: `Cash closing variance ${no}`,
         reason: lines ? undefined : "Cash variance overage/shortage mappings are required",
       });
     }
     await client.query("COMMIT");
     res.status(201).json(rows[0]);
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally { client?.release(); }
});

router.delete("/cash-closings/:id", async (_req, res) => {
  res.status(409).json({ error: "Cash counts are audit records. Record a reviewed cashier adjustment instead of deleting a closing." });
});

// ══════════════════════════════════════════════════════════════════════════════
// PETTY CASH
// ══════════════════════════════════════════════════════════════════════════════
router.get("/petty-cash/config", async (_req, res) => {
  try {
    const vat = await readPettyCashVatRate(pool);
    res.json(vat);
  } catch (e: any) {
    res.status(e.statusCode ?? 500).json({ error: e.message });
  }
});

router.get("/petty-cash", async (_req, res) => {
  try {
    const { rows } = await q(`
      SELECT v.*,
        (SELECT COUNT(*)::int FROM petty_cash_voucher_lines l WHERE l.voucher_id=v.id) AS line_count,
        COALESCE((
          SELECT json_agg(json_build_object(
            'id', l.id,
            'lineNo', l.line_no,
            'date', l.date,
            'expenseAccountId', l.expense_account_id,
            'description', l.description,
            'reference', l.reference,
            'outlet', l.outlet,
            'vatCode', CASE WHEN l.vat_code='NO_VAT' THEN 'NO_VAT' ELSE 'STANDARD' END,
            'vatRate', l.vat_rate,
            'amount', l.amount,
            'vatAmount', l.vat_amount,
            'total', l.total
          ) ORDER BY l.line_no)
          FROM petty_cash_voucher_lines l
          WHERE l.voucher_id=v.id
        ), '[]'::json) AS lines
      FROM petty_cash_vouchers v
      ORDER BY v.date DESC, v.no DESC
    `);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/petty-cash", async (req, res) => {
  const b = req.body ?? {};
  if (!Array.isArray(b.lines)) {
    res.status(409).json({
      error: "This older single-line petty-cash form can post without approval. Refresh and use the current voucher form to save a draft or submit for approval.",
    });
    return;
  }

  let client: any;
  try {
    const action = b.action === "submit" ? "submit" : b.action === "draft" ? "draft" : null;
    const branch = typeof b.branch === "string" ? b.branch.trim() : "";
    const description = typeof b.description === "string" ? b.description.trim() : "";
    const reference = typeof b.reference === "string" ? b.reference.trim() : "";
    const narration = typeof b.narration === "string" ? b.narration.trim() : "";
    const pettyCashAccountId = typeof b.pettyCashAccountId === "string" ? b.pettyCashAccountId.trim() : "";
    if (!action) throw Object.assign(new Error("Choose Save Draft or Submit for Approval. Direct posting is not allowed."), { statusCode: 400 });
    if (action === "submit" && !req.staff?.id) {
      throw Object.assign(new Error("Sign in before submitting a petty-cash voucher for approval."), { statusCode: 401 });
    }
    if (!isPettyCashDate(b.date)) throw Object.assign(new Error("Choose a valid voucher date."), { statusCode: 400 });
    if (!branch) throw Object.assign(new Error("Choose a branch/outlet."), { statusCode: 400 });
    assertJournalScope(req.staff, { branch });
    if (!description || description.length > 240) throw Object.assign(new Error("Enter a voucher description (maximum 240 characters)."), { statusCode: 400 });
    if (reference.length > 100 || narration.length > 2000) throw Object.assign(new Error("Reference or narration is too long."), { statusCode: 400 });
    if ((b.currency ?? "BHD") !== "BHD") throw Object.assign(new Error("Petty cash vouchers currently support BHD only."), { statusCode: 400 });
    if (!pettyCashAccountId) throw Object.assign(new Error("Choose the petty-cash account."), { statusCode: 400 });
    if (!Array.isArray(b.lines) || b.lines.length === 0 || b.lines.length > 50) {
      throw Object.assign(new Error("Add between 1 and 50 expense lines."), { statusCode: 400 });
    }

    if (action === "submit") await ensureApprovalLinkSchema();
    client = await pool.connect();
    await client.query("BEGIN");
    const vatSettings = await readPettyCashVatRate(client);
    const lines = b.lines.map((line: any, index: number) =>
      normalizePettyCashLine(line, index, vatSettings.vatRate));
    const totalNetMilli = lines.reduce((sum: number, line: any) => sum + line.amountMilli, 0);
    const totalVatMilli = lines.reduce((sum: number, line: any) => sum + line.vatMilli, 0);
    const totalMilli = lines.reduce((sum: number, line: any) => sum + line.totalMilli, 0);
    if (!Number.isSafeInteger(totalMilli) || totalMilli > 999999999999) {
      throw Object.assign(new Error("Voucher total exceeds the BHD limit."), { statusCode: 400 });
    }

    const accountResult = await client.query("SELECT * FROM accounts FOR SHARE");
    const allAccounts = accountResult.rows;
    const accountsById = new Map<string, any>(
      allAccounts.map((account: any) => [String(account.id), account] as [string, any]),
    );
    const canUseAccount = (account: any) => account &&
      account.status === "Active" && !isGroup(account, allAccounts) &&
      [branch, "All Branches"].includes(String(account.branch));
    const pettyCashAccount = accountsById.get(pettyCashAccountId);
    if (!canUseAccount(pettyCashAccount) || pettyCashAccount.type !== "Assets" ||
        !/petty\s*cash/i.test(String(pettyCashAccount.name ?? ""))) {
      throw Object.assign(new Error("Choose an active, branch-compatible petty-cash asset account."), { statusCode: 400 });
    }
    for (const [index, line] of lines.entries()) {
      const account = accountsById.get(line.expenseAccountId);
      if (!canUseAccount(account) || !isPettyCashExpenseAccountType(account.type)) {
        throw Object.assign(new Error(`Line ${index + 1}: choose an active expense account available to ${branch}.`), { statusCode: 400 });
      }
    }

    const expenseNames = [...new Set<string>(lines.map((line: any) =>
      String(accountsById.get(line.expenseAccountId)?.name ?? "")))];
    const category = expenseNames.length === 1 ? expenseNames[0] : "Multiple";
    const no = await nextMonthlyVoucherNumber(client, "petty_cash_vouchers", "PCV", b.date, 3);
    const id = randomUUID();
    const initialStatus = "Draft";
    const { rows: voucherRows } = await client.query(
      `INSERT INTO petty_cash_vouchers
        (id,no,date,category,amount,description,branch,payee,status,currency,reference,
         petty_cash_account_id,narration,net_amount,vat_amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'',$8,'BHD',$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        id, no, b.date, category, fromPettyCashMilli(totalMilli), description, branch,
        initialStatus, reference, pettyCashAccountId, narration,
        fromPettyCashMilli(totalNetMilli), fromPettyCashMilli(totalVatMilli),
      ],
    );
    for (const [index, line] of lines.entries()) {
      await client.query(
        `INSERT INTO petty_cash_voucher_lines
          (id,voucher_id,line_no,date,expense_account_id,description,reference,outlet,vat_code,vat_rate,amount,vat_amount,total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          randomUUID(), id, index + 1, line.date, line.expenseAccountId, line.description,
          line.reference, line.outlet, line.vatCode, line.vatRate,
          fromPettyCashMilli(line.amountMilli), fromPettyCashMilli(line.vatMilli), fromPettyCashMilli(line.totalMilli),
        ],
      );
    }

    await client.query("COMMIT");
    if (action === "submit") {
      await submitForApproval({
        type: "Petty Cash Voucher",
        sourceType: "petty_cash_voucher",
        sourceId: id,
        sourceNo: no,
        sourcePath: "/finance/petty-cash",
        submittedById: req.staff!.id,
        submittedBy: req.staff!.name,
        date: b.date,
        amount: fromPettyCashMilli(totalMilli),
        description,
      });
      voucherRows[0].status = "Pending Approval";
    }
    res.status(201).json({
      ...voucherRows[0],
      lines: lines.map((line: any, index: number) => ({
        lineNo: index + 1,
        date: line.date,
        expenseAccountId: line.expenseAccountId,
        description: line.description,
        reference: line.reference,
        outlet: line.outlet,
        vatCode: line.vatCode,
        vatRate: line.vatRate,
        amount: fromPettyCashMilli(line.amountMilli),
        vatAmount: fromPettyCashMilli(line.vatMilli),
        total: fromPettyCashMilli(line.totalMilli),
      })),
    });
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client?.release();
  }
});

router.put("/petty-cash/:id", async (req, res): Promise<void> => {
  const b = req.body ?? {};
  let client: any;
  try {
    if (!req.staff?.id) throw Object.assign(new Error("Sign in before editing a petty-cash draft."), { statusCode: 401 });
    if (b.action && b.action !== "draft") {
      throw Object.assign(new Error("Save the edited voucher as a draft before submitting it."), { statusCode: 400 });
    }

    const branch = typeof b.branch === "string" ? b.branch.trim() : "";
    const description = typeof b.description === "string" ? b.description.trim() : "";
    const reference = typeof b.reference === "string" ? b.reference.trim() : "";
    const narration = typeof b.narration === "string" ? b.narration.trim() : "";
    const pettyCashAccountId = typeof b.pettyCashAccountId === "string" ? b.pettyCashAccountId.trim() : "";
    if (!isPettyCashDate(b.date)) throw Object.assign(new Error("Choose a valid voucher date."), { statusCode: 400 });
    if (!branch) throw Object.assign(new Error("Choose a branch/outlet."), { statusCode: 400 });
    if (!description || description.length > 240) throw Object.assign(new Error("Enter a voucher description (maximum 240 characters)."), { statusCode: 400 });
    if (reference.length > 100 || narration.length > 2000) throw Object.assign(new Error("Reference or narration is too long."), { statusCode: 400 });
    if ((b.currency ?? "BHD") !== "BHD") throw Object.assign(new Error("Petty cash vouchers currently support BHD only."), { statusCode: 400 });
    if (!pettyCashAccountId) throw Object.assign(new Error("Choose the petty-cash account."), { statusCode: 400 });
    if (!Array.isArray(b.lines) || b.lines.length === 0 || b.lines.length > 50) {
      throw Object.assign(new Error("Add between 1 and 50 expense lines."), { statusCode: 400 });
    }
    assertJournalScope(req.staff, { branch });

    client = await pool.connect();
    await client.query("BEGIN");
    const currentResult = await client.query(
      "SELECT * FROM petty_cash_vouchers WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const current = currentResult.rows[0];
    if (!current) throw Object.assign(new Error("Petty-cash voucher not found."), { statusCode: 404 });
    assertJournalScope(req.staff, current);
    if (current.status !== "Draft") {
      throw Object.assign(new Error("Only an unsubmitted draft can be edited."), { statusCode: 409 });
    }

    const vatSettings = await readPettyCashVatRate(client);
    const lines = b.lines.map((line: any, index: number) =>
      normalizePettyCashLine(line, index, vatSettings.vatRate));
    const totalNetMilli = lines.reduce((sum: number, line: any) => sum + line.amountMilli, 0);
    const totalVatMilli = lines.reduce((sum: number, line: any) => sum + line.vatMilli, 0);
    const totalMilli = lines.reduce((sum: number, line: any) => sum + line.totalMilli, 0);
    if (!Number.isSafeInteger(totalMilli) || totalMilli > 999999999999) {
      throw Object.assign(new Error("Voucher total exceeds the BHD limit."), { statusCode: 400 });
    }

    const accountResult = await client.query("SELECT * FROM accounts FOR SHARE");
    const allAccounts = accountResult.rows;
    const accountsById = new Map<string, any>(
      allAccounts.map((account: any) => [String(account.id), account] as [string, any]),
    );
    const canUseAccount = (account: any) => account &&
      account.status === "Active" && !isGroup(account, allAccounts) &&
      [branch, "All Branches"].includes(String(account.branch));
    const pettyCashAccount = accountsById.get(pettyCashAccountId);
    if (!canUseAccount(pettyCashAccount) || pettyCashAccount.type !== "Assets" ||
        !/petty\s*cash/i.test(String(pettyCashAccount.name ?? ""))) {
      throw Object.assign(new Error("Choose an active, branch-compatible petty-cash asset account."), { statusCode: 400 });
    }
    for (const [index, line] of lines.entries()) {
      const account = accountsById.get(line.expenseAccountId);
      if (!canUseAccount(account) || !isPettyCashExpenseAccountType(account.type)) {
        throw Object.assign(new Error(`Line ${index + 1}: choose an active expense account available to ${branch}.`), { statusCode: 400 });
      }
    }

    const expenseNames = [...new Set<string>(lines.map((line: any) =>
      String(accountsById.get(line.expenseAccountId)?.name ?? "")))];
    const category = expenseNames.length === 1 ? expenseNames[0] : "Multiple";
    const updatedResult = await client.query(
      `UPDATE petty_cash_vouchers
       SET date=$1, category=$2, amount=$3, description=$4, branch=$5, currency='BHD',
           reference=$6, petty_cash_account_id=$7, narration=$8, net_amount=$9,
           vat_amount=$10, updated_at=NOW()
       WHERE id=$11 AND status='Draft'
       RETURNING *`,
      [
        b.date, category, fromPettyCashMilli(totalMilli), description, branch,
        reference, pettyCashAccountId, narration, fromPettyCashMilli(totalNetMilli),
        fromPettyCashMilli(totalVatMilli), current.id,
      ],
    );
    if (!updatedResult.rows[0]) {
      throw Object.assign(new Error("This voucher is no longer an editable draft."), { statusCode: 409 });
    }

    await client.query("DELETE FROM petty_cash_voucher_lines WHERE voucher_id=$1", [current.id]);
    for (const [index, line] of lines.entries()) {
      await client.query(
        `INSERT INTO petty_cash_voucher_lines
          (id,voucher_id,line_no,date,expense_account_id,description,reference,outlet,vat_code,vat_rate,amount,vat_amount,total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          randomUUID(), current.id, index + 1, line.date, line.expenseAccountId,
          line.description, line.reference, line.outlet, line.vatCode, line.vatRate,
          fromPettyCashMilli(line.amountMilli), fromPettyCashMilli(line.vatMilli),
          fromPettyCashMilli(line.totalMilli),
        ],
      );
    }

    await client.query("COMMIT");
    res.json({
      ...updatedResult.rows[0],
      lines: lines.map((line: any, index: number) => ({
        lineNo: index + 1,
        date: line.date,
        expenseAccountId: line.expenseAccountId,
        description: line.description,
        reference: line.reference,
        outlet: line.outlet,
        vatCode: line.vatCode === "NO_VAT" ? "NO_VAT" : "STANDARD",
        vatRate: line.vatRate,
        amount: fromPettyCashMilli(line.amountMilli),
        vatAmount: fromPettyCashMilli(line.vatMilli),
        total: fromPettyCashMilli(line.totalMilli),
      })),
    });
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    const statusCode = e.statusCode ?? 500;
    if (statusCode === 500) req.log.error({ err: e }, "Could not update petty-cash draft");
    res.status(statusCode).json({ error: e.message });
    return;
  } finally {
    client?.release();
  }
});

router.post("/petty-cash/:id/submit", async (req, res) => {
  try {
    if (!req.staff?.id) throw Object.assign(new Error("Sign in before submitting a petty-cash voucher for approval."), { statusCode: 401 });
    const { rows } = await q("SELECT * FROM petty_cash_vouchers WHERE id=$1", [req.params.id]);
    const voucher = rows[0];
    if (!voucher) throw Object.assign(new Error("Petty-cash voucher not found."), { statusCode: 404 });
    if (voucher.status !== "Draft") {
      throw Object.assign(new Error("Only a draft petty-cash voucher can be submitted for approval."), { statusCode: 409 });
    }
    assertJournalScope(req.staff, voucher);
    const { rows: lineRows } = await q(
      "SELECT id FROM petty_cash_voucher_lines WHERE voucher_id=$1",
      [voucher.id],
    );
    if (!lineRows.length || !voucher.petty_cash_account_id) {
      throw Object.assign(new Error("This draft is missing its petty-cash account or expense lines."), { statusCode: 409 });
    }
    await submitForApproval({
      type: "Petty Cash Voucher",
      sourceType: "petty_cash_voucher",
      sourceId: String(voucher.id),
      sourceNo: String(voucher.no),
      sourcePath: "/finance/petty-cash",
      submittedById: req.staff!.id,
      submittedBy: req.staff!.name,
      date: voucher.date,
      amount: Number(voucher.amount),
      description: String(voucher.description ?? ""),
    });
    const { rows: updated } = await q("SELECT * FROM petty_cash_vouchers WHERE id=$1", [voucher.id]);
    res.json(updated[0] ?? { ...voucher, status: "Pending Approval" });
  } catch (e: any) {
    res.status(e.statusCode ?? 500).json({ error: e.message });
  }
});

router.post("/petty-cash/:id/post", async (req, res) => {
  let client: any;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const { rows: voucherRows } = await client.query(
      "SELECT * FROM petty_cash_vouchers WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const voucher = voucherRows[0];
    if (!voucher) throw Object.assign(new Error("Petty-cash voucher not found."), { statusCode: 404 });
    if (!canApproveJournal(req.staff)) {
      throw Object.assign(new Error("Posting petty-cash vouchers requires Accounts & Finance access."), { statusCode: 403 });
    }
    assertJournalScope(req.staff, voucher);
    if (voucher.status !== "Approved") {
      throw Object.assign(new Error("Finance can post a petty-cash voucher only after it is approved."), { statusCode: 409 });
    }
    const { rows: approvalRows } = await client.query(
      `SELECT id FROM approvals
       WHERE source_type='petty_cash_voucher' AND source_id=$1 AND status='Approved'
       LIMIT 1`,
      [voucher.id],
    );
    if (!approvalRows.length) {
      throw Object.assign(new Error("No approved workflow record was found for this voucher."), { statusCode: 409 });
    }
    const { rows: savedLines } = await client.query(
      "SELECT * FROM petty_cash_voucher_lines WHERE voucher_id=$1 ORDER BY line_no",
      [voucher.id],
    );
    if (!savedLines.length || !voucher.petty_cash_account_id) {
      throw Object.assign(new Error("This draft is missing its petty-cash account or expense lines."), { statusCode: 409 });
    }
    const accountResult = await client.query("SELECT * FROM accounts FOR SHARE");
    const allAccounts = accountResult.rows;
    const accountsById = new Map<string, any>(
      allAccounts.map((account: any) => [String(account.id), account] as [string, any]),
    );
    const canUseAccount = (account: any) => account &&
      account.status === "Active" && !isGroup(account, allAccounts) &&
      [String(voucher.branch), "All Branches"].includes(String(account.branch));
    const pettyCashAccount = accountsById.get(String(voucher.petty_cash_account_id));
    if (!canUseAccount(pettyCashAccount) || pettyCashAccount.type !== "Assets" ||
        !/petty\s*cash/i.test(String(pettyCashAccount.name ?? ""))) {
      throw Object.assign(new Error("The selected petty-cash account is no longer active or available to this branch."), { statusCode: 409 });
    }
    let netMilli = 0;
    let vatMilli = 0;
    const postingLines: any[] = [];
    const sourceLines: any[] = [];
    for (const [index, line] of savedLines.entries()) {
      const account = accountsById.get(String(line.expense_account_id));
      if (!canUseAccount(account) || !isPettyCashExpenseAccountType(account.type)) {
        throw Object.assign(new Error(`Line ${index + 1}: its expense account is no longer active or available to this branch.`), { statusCode: 409 });
      }
      const amountMilli = Math.round(Number(line.amount) * 1000);
      const lineVatMilli = Math.round(Number(line.vat_amount) * 1000);
      const lineTotalMilli = Math.round(Number(line.total) * 1000);
      if (![amountMilli, lineVatMilli, lineTotalMilli].every(Number.isSafeInteger) ||
          amountMilli <= 0 || lineVatMilli < 0 || lineTotalMilli !== amountMilli + lineVatMilli) {
        throw Object.assign(new Error(`Line ${index + 1}: saved amounts do not reconcile.`), { statusCode: 409 });
      }
      netMilli += amountMilli;
      vatMilli += lineVatMilli;
      postingLines.push({ accountId: String(line.expense_account_id), debit: amountMilli / 1000, credit: 0 });
      sourceLines.push({
        expenseAccountId: String(line.expense_account_id),
        amount: amountMilli / 1000,
        vatAmount: lineVatMilli / 1000,
        total: lineTotalMilli / 1000,
      });
    }
    const totalMilli = netMilli + vatMilli;
    if (Math.round(Number(voucher.net_amount) * 1000) !== netMilli ||
        Math.round(Number(voucher.vat_amount) * 1000) !== vatMilli ||
        Math.round(Number(voucher.amount) * 1000) !== totalMilli) {
      throw Object.assign(new Error("Voucher totals do not match its saved expense lines."), { statusCode: 409 });
    }

    const { rows: mappingRows } = await client.query(
      "SELECT value FROM company_settings WHERE key=$1",
      ["finance_account_mappings"],
    );
    const rawMappings = typeof mappingRows[0]?.value === "string"
      ? JSON.parse(mappingRows[0].value)
      : (mappingRows[0]?.value ?? {});
    const mappings = resolveFinanceMappings(rawMappings, String(voucher.branch));
    const vatInputAccount = vatMilli > 0
      ? accountsById.get(String(mappings.vatInputControl ?? ""))
      : undefined;
    const reason = vatMilli > 0 &&
      (!canUseAccount(vatInputAccount) || vatInputAccount.type !== "Assets")
      ? "Configure a valid, branch-compatible Input VAT control account before posting this voucher."
      : undefined;
    const event = await createFinancePostingEvent(client, {
      sourceType: "petty_cash",
      sourceId: String(voucher.id),
      eventType: "paid",
      sourcePayload: {
        category: voucher.category,
        amount: totalMilli / 1000,
        netAmount: netMilli / 1000,
        vatAmount: vatMilli / 1000,
        pettyCashAccountId: String(voucher.petty_cash_account_id),
        pettyCashLines: sourceLines,
      },
      lines: reason ? undefined : [
        ...postingLines,
        ...(vatMilli > 0 ? [{ accountId: String(mappings.vatInputControl), debit: vatMilli / 1000, credit: 0 }] : []),
        { accountId: String(voucher.petty_cash_account_id), debit: 0, credit: totalMilli / 1000 },
      ],
      reason,
      description: `Petty cash voucher ${voucher.no}: ${voucher.description}`,
      date: voucher.date,
      branch: voucher.branch,
      createdBy: "Petty Cash",
    });
    const nextStatus = event.status === "Posted" ? "Posted" : "NeedsReview";
    await client.query(
      "UPDATE petty_cash_vouchers SET status=$1, updated_at=NOW() WHERE id=$2",
      [nextStatus, voucher.id],
    );
    await client.query("COMMIT");
    res.json({
      ...voucher,
      status: nextStatus,
      postingStatus: event.status,
      postingReason: event.reason ?? null,
      journalId: event.journal_id ?? null,
    });
  } catch (e: any) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client?.release();
  }
});

router.delete("/petty-cash/:id", async (req, res) => {
  try {
    const { rows } = await q("DELETE FROM petty_cash_vouchers WHERE id=$1 AND status='Draft' RETURNING id", [req.params.id]);
    if (!rows.length) {
      res.status(409).json({ error: "Only unposted draft vouchers can be deleted." });
      return;
    }
    res.json({ ok: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// FIXED ASSETS
// ══════════════════════════════════════════════════════════════════════════════
router.get("/fixed-assets", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM fixed_assets ORDER BY code`);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── Asset numbering ──────────────────────────────────────────────────────────
const sendAssetError = (res: any, error: any) => {
  // 42P01 / 42703: numbering tables or columns have not been migrated yet.
  if (error?.code === "42P01" || error?.code === "42703") {
    res.status(503).json({ error: "Asset numbering is not set up on this database yet. The migration must be applied first." });
  } else if (error?.code === "23505") {
    res.status(409).json({ error: "That code or asset number is already in use." });
  } else {
    res.status(error?.statusCode ?? 500).json({ error: error?.message ?? "Asset request failed" });
  }
};
const isAssetAdmin = (req: any) => req.staff?.role === "Super Admin" || req.staff?.permissions?.admin === true;

router.get("/fixed-assets/numbering", async (req, res) => {
  try {
    const { rows } = await q(`SELECT kind, name, code, active FROM asset_segment_codes ORDER BY kind, name`);
    res.json({ codes: rows, branches: await branchCodes(pool), canAdmin: isAssetAdmin(req) });
  } catch (e: any) { sendAssetError(res, e); }
});

router.put("/fixed-assets/numbering/codes", async (req, res) => {
  try {
    if (!isAssetAdmin(req)) { res.status(403).json({ error: "Only an administrator can edit asset codes." }); return; }
    const kind = String(req.body?.kind ?? "");
    const name = kind === "company" ? "company" : String(req.body?.name ?? "").trim();
    const code = String(req.body?.code ?? "").trim().toUpperCase();
    if (!["company", "department", "category"].includes(kind) || !name || !/^[A-Z0-9]{2,5}$/.test(code)) {
      res.status(400).json({ error: "Enter a name and a 2–5 character code using letters and numbers." }); return;
    }
    const { rows } = await q(
      `INSERT INTO asset_segment_codes (kind,name,code,active,updated_by) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (kind,name) DO UPDATE SET code=$3, active=$4, updated_by=$5, updated_at=NOW()
       RETURNING kind,name,code,active`,
      [kind, name, code, req.body?.active !== false, req.staff!.name],
    );
    res.json(rows[0]);
  } catch (e: any) { sendAssetError(res, e); }
});

// Controlled correction of a wrong classification. The branch is excluded because it drives accounting.
router.post("/fixed-assets/:id/renumber", async (req, res) => {
  if (!isAssetAdmin(req)) { res.status(403).json({ error: "Only an administrator can re-number an asset." }); return; }
  const reason = String(req.body?.reason ?? "").trim();
  if (reason.length < 5) { res.status(400).json({ error: "Give a reason for the re-number." }); return; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [asset] } = await client.query(`SELECT * FROM fixed_assets WHERE id=$1 FOR UPDATE`, [req.params.id]);
    if (!asset) throw new AssetNumberError("Asset not found.", 404);
    const next = {
      branch: String(asset.branch),
      department: String(req.body.department ?? asset.department ?? ""),
      category: String(req.body.category ?? asset.category),
      capitalisationDate: String(req.body.capitalisationDate ?? asset.capitalisation_date ?? ""),
    };
    if (validDate(next.capitalisationDate) && next.capitalisationDate < String(asset.purchase_date)) {
      throw new AssetNumberError("Capitalisation date cannot be before the purchase date.");
    }
    const prefix = await assetPrefix(client, next);
    if (String(asset.code).startsWith(`${prefix}-`)) {
      throw new AssetNumberError("Nothing in the asset number would change.", 409);
    }
    const code = await allocateAssetNumber(client, next);
    const history = [{
      id: `h-${Date.now()}`, date: new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}),
      description: `Re-numbered ${asset.code} to ${code}: ${reason}`, user: req.staff!.name,
    }];
    const { rows } = await client.query(
      `UPDATE fixed_assets SET department=$1, category=$2, capitalisation_date=$3,
         legacy_code=COALESCE(legacy_code, $4), history=COALESCE(history,'[]'::jsonb) || $5::jsonb
       WHERE id=$6 RETURNING id`,
      [next.department, next.category, next.capitalisationDate, asset.code, JSON.stringify(history), asset.id],
    );
    await changeAssetNumber(client, {
      assetId: rows[0].id, from: asset.code, to: code, action: "renumber", reason, actor: req.staff!.name,
    });
    await client.query("COMMIT");
    res.json({ id: asset.id, code });
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    sendAssetError(res, e);
  } finally {
    client.release();
  }
});

router.post("/fixed-assets", async (req, res) => {
  try {
    await ensureApprovalLinkSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const b = req.body;
      const capitalisationDate = String(b.capitalisationDate || b.purchaseDate || "");
      if (validDate(b.purchaseDate) && validDate(capitalisationDate) && capitalisationDate < b.purchaseDate) {
        throw new AssetNumberError("Capitalisation date cannot be before the purchase date.");
      }
      // Any asset number sent by the client is ignored: it is always system-generated.
      const code = await allocateAssetNumber(client, {
        branch: String(b.branch ?? ""), department: String(b.department ?? ""),
        category: String(b.category ?? ""), capitalisationDate,
      });
      const id = `fa-${Date.now()}`;
      const history = [{ id: `h-${Date.now()}`, date: new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}), description: "Asset purchased and registered", user: b.createdBy || "Admin" }];
      const { rows } = await client.query(
        `INSERT INTO fixed_assets (id,code,name,category,purchase_date,purchase_value,vendor,warranty_expiry,branch,assigned_to,status,history,department,capitalisation_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [id, code, b.name, b.category, b.purchaseDate, num(b.purchaseValue),
         b.vendor, b.warrantyExpiry || "", b.branch, b.assignedTo || "", "Active", JSON.stringify(history), b.department, capitalisationDate]
      );
      await submitForApprovalInTransaction(client, {
        type: "Asset Purchase",
        sourceType: "asset_purchase",
        sourceId: id,
        sourceNo: code,
        sourcePath: "/finance/fixed-assets",
        submittedById: req.staff!.id,
        submittedBy: req.staff!.name,
        date: b.purchaseDate,
        amount: num(b.purchaseValue),
        description: `${b.name} from ${b.vendor} for ${b.branch}`,
      });
      await client.query("COMMIT");
      res.status(201).json(rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (e: any) { sendAssetError(res, e); }
});

router.patch("/fixed-assets/:id/status", async (req, res) => {
  try {
    const { rows: [asset] } = await q(`SELECT * FROM fixed_assets WHERE id=$1`, [req.params.id]);
    if (!asset) { res.status(404).json({ error: "Not found" }); return; }
    const history: any[] = Array.isArray(asset.history) ? asset.history : JSON.parse(asset.history || "[]");
    history.push({ id: `h-${Date.now()}`, date: new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}), description: req.body.note || `Status changed to ${req.body.status}`, user: req.body.changedBy || "Admin" });
    const { rows } = await q(
      `UPDATE fixed_assets SET status=$1,history=$2,updated_at=NOW() WHERE id=$3 RETURNING *`,
      [req.body.status, JSON.stringify(history), req.params.id]
    );
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/fixed-assets/:id", async (req, res) => {
  try {
    const b = req.body;
    const { rows } = await q(
      `UPDATE fixed_assets SET name=$1,purchase_date=$2,purchase_value=$3,vendor=$4,
       warranty_expiry=$5,branch=$6,assigned_to=$7,updated_at=NOW() WHERE id=$8 RETURNING *`,
      [b.name, b.purchaseDate, num(b.purchaseValue), b.vendor, b.warrantyExpiry, b.branch, b.assignedTo, req.params.id]
    );
    if (!rows[0]) { res.status(404).json({ error: "Not found" }); return; }
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
