export const ACCOUNT_CLASSIFICATIONS: Record<string, string[]> = {
  Assets: ["Fixed Assets", "Current Assets", "Other Assets"],
  Liabilities: ["Current Liabilities", "Long Term Liabilities", "Non Current Liabilities", "Investments"],
  Equity: ["Equity / Capital"],
  Revenue: ["Income", "Other Income"],
  Expenses: ["Cost of Sales", "Expenses"],
  "Cost of Goods Sold": ["Cost of Sales"],
  "Other Income": ["Other Income"],
  "Other Expenses": ["Expenses"],
};

export const SUPPORTED_VOUCHER_TYPES = ["JV", "PV", "RV", "BPV", "BRV", "CN", "DN"];

export const canonicalType = (type: string) =>
  ({ "Cost of Goods Sold": "Expenses", "Other Expenses": "Expenses", "Other Income": "Revenue" }[type] || type);

export function isGroup(account: any, accounts: any[]) {
  const level = account.hierarchy_level ?? account.hierarchyLevel;
  return (level != null && Number(level) !== 4) || account.is_group_account === true || account.isGroupAccount === true ||
    accounts.some(a => (a.parent_id ?? a.parentId) === account.id);
}

export function isFixedAssetPostingAccount(account: any, accounts: any[], branch?: string) {
  return Boolean(
    account &&
    account.status === "Active" &&
    account.type === "Assets" &&
    account.classification === "Fixed Assets" &&
    !isGroup(account, accounts) &&
    (!branch || [branch, "All Branches"].includes(account.branch)),
  );
}

export function validateAccount(input: any, accounts: any[], branches: string[], id?: string) {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  if (!input.code?.trim() || !input.name?.trim()) fail("Account code and name are required");
  if (accounts.some(a =>
    a.id !== id && a.code === input.code.trim() && a.branch === input.branch,
  )) fail("Account code must be unique within a branch");
  const newCode = typeof input.newCode === "string" ? input.newCode.trim() : (input.new_code ?? null);
  if (newCode && !input.isGroupAccount && accounts.some(a =>
    a.id !== id && !isGroup(a, accounts) && (a.new_code ?? a.newCode) === newCode,
  )) fail(`New code ${newCode} is already used by another posting account`);
  // Summary groups may leave classification empty; posting accounts always carry one.
  const unclassifiedGroup = input.isGroupAccount === true && !input.classification;
  if (!unclassifiedGroup && !ACCOUNT_CLASSIFICATIONS[input.type]?.includes(input.classification)) fail("Choose a classification belonging to the account type");
  if (!branches.includes(input.branch)) fail("Choose a valid branch");
  if (!["Active", "Inactive"].includes(input.status)) fail("Status must be Active or Inactive");
  if (typeof input.isGroupAccount !== "boolean") fail("Choose Group or Posting account");
  const parentId = input.parentId || null;
  const seen = new Set(id ? [id] : []);
  let next = parentId;
  while (next) {
    if (seen.has(next)) fail("Circular parent relationships are not allowed");
    seen.add(next);
    const parent = accounts.find(a => a.id === next);
    if (!parent) fail("Parent account does not exist");
    next = parent.parent_id;
  }
  const parent = accounts.find(a => a.id === parentId);
  // A level-1 class (e.g. Liabilities holding Shareholder Equity) is presentation only and may mix types.
  const presentationParent = Number(parent?.hierarchy_level) === 1;
  if (parent && (!isGroup(parent, accounts) || parent.status !== "Active" ||
      (!presentationParent && canonicalType(parent.type) !== canonicalType(input.type)) ||
      ![input.branch, "All Branches"].includes(parent.branch))) fail("Parent must be an active compatible group account in the same branch");
  const children = id ? accounts.filter(a => a.parent_id === id) : [];
  const presentationGroup = Number(accounts.find(a => a.id === id)?.hierarchy_level) === 1 && !parentId;
  if (children.length && !input.isGroupAccount) fail("An account with children must remain a group account");
  if (children.some(a => (!presentationGroup && canonicalType(a.type) !== canonicalType(input.type)) ||
      ![a.branch, "All Branches"].includes(input.branch))) fail("Changes would make child accounts incompatible");
  return { ...input, code: input.code.trim(), name: input.name.trim(), parentId, newCode: newCode || null };
}

export const MAX_HIERARCHY_LEVEL = 4;
/** True once the chart has been migrated to the stored multi-level hierarchy. */
export function isHierarchicalChart(accounts: any[]) {
  return accounts.some(a => a.hierarchy_level != null);
}

/** Digits a code at each level shares with its parent (1xxxxx → 11xxxx → 1101xx → 110101). */
const LEVEL_PREFIX_LENGTH: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 6 };

/**
 * Six-digit code shape for a hierarchy level: trailing zeros mark summary levels.
 * An account head may also end in 50 (e.g. 230350), opening a second head inside
 * the same hundred block.
 */
export function codeMatchesLevel(code: string, level: number) {
  if (!/^\d{6}$/.test(code)) return false;
  const significant = LEVEL_PREFIX_LENGTH[level];
  if (!significant) return false;
  const own = code.slice(level === 1 ? 0 : LEVEL_PREFIX_LENGTH[level - 1], significant);
  const tail = level === 3 ? /^(00|50)$/ : /^0*$/;
  return /[1-9]/.test(own) && tail.test(code.slice(significant));
}

/**
 * Four-level rules: Level 1 account class → Level 2 account group →
 * Level 3 account head → Level 4 posting (detail) account.
 * Level 1 is a presentation group and may hold groups of different types;
 * from Level 2 down, children share the parent's account type.
 * Returns the derived hierarchy level.
 */
export function validateHierarchy(input: any, accounts: any[], id?: string): number {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const parent = input.parentId ? accounts.find(a => a.id === input.parentId) : undefined;
  const parentLevel = parent ? Number(parent.hierarchy_level ?? 0) : 0;
  if (parent && !parentLevel) fail("The selected parent is not part of the account hierarchy");
  const level = parentLevel + 1;
  if (level > MAX_HIERARCHY_LEVEL) fail("Posting accounts must sit directly under an account head (level 3)");
  const newCode = String(input.newCode ?? "").trim();
  if (!codeMatchesLevel(newCode, level)) {
    fail(`Level ${level} codes must have 6 digits${level === 3 ? " ending in 00 or 50" : level < 4 ? ` ending in ${"0".repeat(6 - LEVEL_PREFIX_LENGTH[level])}` : " and must not end in 00"}`);
  }
  if (parent) {
    const parentCode = String(parent.new_code ?? "");
    const prefix = parentCode.slice(0, LEVEL_PREFIX_LENGTH[parentLevel]);
    if (!newCode.startsWith(prefix)) fail(`Codes under ${parentCode} ${parent.name} must start with ${prefix}`);
    if (parentLevel >= 2 && canonicalType(parent.type) !== canonicalType(input.type)) {
      fail(`Accounts under ${parent.name} must use account type ${parent.type}`);
    }
  }
  if (accounts.some(a => a.id !== id && a.hierarchy_level != null && String(a.new_code ?? "") === newCode)) {
    fail(`Code ${newCode} is already used in the chart of accounts`);
  }
  const children = id ? accounts.filter(a => a.parent_id === id) : [];
  if (input.isGroupAccount) {
    if (level === MAX_HIERARCHY_LEVEL) fail("Level 4 accounts are posting accounts; groups can only be levels 1 to 3");
    if (children.some(child => Number(child.hierarchy_level ?? 0) !== level + 1)) fail("Moving this group would break its child accounts' levels");
    if (level >= 2 && children.some(child => canonicalType(child.type) !== canonicalType(input.type))) {
      fail("Child accounts must keep this group's account type");
    }
    const childPrefix = newCode.slice(0, LEVEL_PREFIX_LENGTH[level]);
    if (children.some(child => !String(child.new_code ?? "").startsWith(childPrefix))) {
      fail(`Child account codes must start with ${childPrefix}; renumber them before changing this group's code`);
    }
  } else if (level !== MAX_HIERARCHY_LEVEL) {
    fail("Posting accounts must be placed under an account head (level 3)");
  }
  return level;
}

export function canDecideJournal(staff: any) {
  return Boolean(staff && (staff.role === "Super Admin" || staff.permissions?.admin === true));
}

export function canApproveJournal(staff: any) {
  return Boolean(
    canDecideJournal(staff) ||
    staff?.permissions?.finance === true ||
    staff?.moduleAccess?.includes("/finance/journal-entries"),
  );
}

export function assertJournalScope(staff: any, journal: any) {
  if (!staff) throw Object.assign(new Error("Authenticated staff session required"), { statusCode: 401 });
  if (staff.role !== "Super Admin" && staff.branch !== "All Branches" && !staff.outlets?.includes(journal.branch)) {
    throw Object.assign(new Error("Journal is outside your assigned branches"), { statusCode: 403 });
  }
}

export async function validateJournalHeader(client: any, input: any, accounts: any[]) {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isFinite(Date.parse(input.date)) ||
      new Date(input.date).toISOString().slice(0,10) !== input.date) fail("Choose a valid journal date");
  if (!SUPPORTED_VOUCHER_TYPES.includes(input.voucherType || "JV")) fail("Invalid voucher type");
  const branches = await client.query("SELECT name FROM branches WHERE status='Active'");
  if (!branches.rows.some((branch: any) => branch.name === input.branch)) fail("Choose a valid journal branch");
  for (const line of input.lines) {
    const account = accounts.find(a => a.id === line.accountId);
    if (account && ![input.branch, "All Branches"].includes(account.branch)) fail(`Account ${account.code} is not available to the journal branch`);
  }
}

export async function nextDocumentNumber(
  client: any,
  table: "journal_entries" | "back_office_invoices",
  prefix: string,
  year: string,
  width = 3,
) {
  if (!["journal_entries", "back_office_invoices"].includes(table)) {
    throw new Error("Unsupported document-number table");
  }
  if (!/^[A-Z0-9]+$/.test(prefix) || !/^\d{4}$/.test(year) ||
      !Number.isInteger(width) || width < 1 || width > 8) {
    throw new Error("Invalid document-number format");
  }
  const seriesPrefix = `${prefix}-${year}-`;
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext($1))",
    [`document_number:${table}:${seriesPrefix}`],
  );
  const result = await client.query(
    `SELECT COALESCE(MAX(substring(no from length($1)+1)::bigint),0)+1 AS next
     FROM ${table}
     WHERE starts_with(no,$1) AND substring(no from length($1)+1) ~ '^[0-9]+$'`,
    [seriesPrefix],
  );
  return `${seriesPrefix}${String(result.rows[0].next).padStart(width, "0")}`;
}

import {
  convertLegacyVoucherNumber,
  extractYearMonth,
  formatVoucherNumber,
  isNewVoucherNumberFormat,
  nextMonthlyVoucherNumber,
  parseLegacyVoucherNumber,
} from "./voucher-numbering";

export {
  convertLegacyVoucherNumber,
  extractYearMonth,
  formatVoucherNumber,
  isNewVoucherNumberFormat,
  nextMonthlyVoucherNumber,
  parseLegacyVoucherNumber,
};

export async function nextVoucherNumber(client: any, type: string, date: string) {
  return nextMonthlyVoucherNumber(client, "journal_entries", type, date, 3);
}
