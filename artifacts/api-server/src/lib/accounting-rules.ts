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
  return account.is_group_account === true || account.isGroupAccount === true ||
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
  const isTopLevelGroup = input.isGroupAccount === true && !input.parentId && !input.classification;
  if (!isTopLevelGroup && !ACCOUNT_CLASSIFICATIONS[input.type]?.includes(input.classification)) fail("Choose a classification belonging to the account type");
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
  if (parent && (!isGroup(parent, accounts) || parent.status !== "Active" ||
      canonicalType(parent.type) !== canonicalType(input.type) ||
      ![input.branch, "All Branches"].includes(parent.branch))) fail("Parent must be an active compatible group account in the same branch");
  const children = id ? accounts.filter(a => a.parent_id === id) : [];
  if (children.length && !input.isGroupAccount) fail("An account with children must remain a group account");
  if (children.some(a => canonicalType(a.type) !== canonicalType(input.type) ||
      ![a.branch, "All Branches"].includes(input.branch))) fail("Changes would make child accounts incompatible");
  return { ...input, code: input.code.trim(), name: input.name.trim(), parentId, newCode: newCode || null };
}

export const MAX_HIERARCHY_LEVEL = 3;
const NEW_CODE_PREFIX: Record<string, string> = {
  Assets: "1", Liabilities: "2", Equity: "3", Revenue: "4", "Other Income": "4",
  "Cost of Goods Sold": "5", Expenses: "6", "Other Expenses": "7",
};

/** Expected first digit of a six-digit main-account code. */
export function expectedNewCodePrefix(type: string, classification?: string | null) {
  return classification === "Cost of Sales" ? "5" : NEW_CODE_PREFIX[type];
}

/** True once the chart has been migrated to the stored three-level hierarchy. */
export function isHierarchicalChart(accounts: any[]) {
  return accounts.some(a => a.hierarchy_level != null);
}

/**
 * Three-level rules: Level 1 category group → Level 2 classification group →
 * Level 3 posting account. Returns the derived hierarchy level.
 */
export function validateHierarchy(input: any, accounts: any[], id?: string): number {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const parent = input.parentId ? accounts.find(a => a.id === input.parentId) : undefined;
  const parentLevel = parent ? Number(parent.hierarchy_level ?? 0) : 0;
  if (parent && !parentLevel) fail("The selected parent is not part of the account hierarchy");
  const level = parentLevel + 1;
  if (level > MAX_HIERARCHY_LEVEL) fail("Posting accounts must sit directly under a classification (level 2) group");
  if (input.isGroupAccount) {
    if (level === 3) fail("Group accounts can only be created as a category (level 1) or classification (level 2)");
    if (level === 2 && parent.type !== input.type) fail("A classification must have the same account type as its category");
    if (level === 1 && input.classification) fail("A category (level 1) group does not take a classification");
    if (level === 2 && !input.classification) fail("Choose the classification this group represents");
    const children = id ? accounts.filter(a => a.parent_id === id) : [];
    if (children.some(child => Number(child.hierarchy_level ?? 0) !== level + 1)) fail("Moving this group would break its child accounts' levels");
    if (level === 1 && children.some(child => child.type !== input.type)) fail("Changes would make child accounts incompatible");
    if (level === 2 && children.some(child => child.type !== input.type || child.classification !== input.classification)) {
      fail("Child accounts must keep this group's type and classification");
    }
  } else {
    if (level !== 3) fail("Posting accounts must be placed under a classification (level 2) group");
    if (parent.type !== input.type) fail(`Posting accounts under ${parent.name} must use type ${parent.type}`);
    if (parent.classification !== input.classification) fail(`Posting accounts under ${parent.name} must use classification ${parent.classification}`);
    const newCode = String(input.newCode ?? "").trim();
    if (!/^\d{6}$/.test(newCode)) fail("New code must be a 6-digit main account number");
    const prefix = expectedNewCodePrefix(input.type, input.classification);
    if (prefix && !newCode.startsWith(prefix)) fail(`New codes for ${input.type} / ${input.classification} must start with ${prefix}`);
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

export async function nextVoucherNumber(client: any, type: string, date: string) {
  return nextDocumentNumber(client, "journal_entries", type, date.slice(0, 4), 3);
}
