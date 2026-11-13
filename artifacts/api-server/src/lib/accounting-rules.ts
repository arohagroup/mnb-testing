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
  if (!ACCOUNT_CLASSIFICATIONS[input.type]?.includes(input.classification)) fail("Choose a classification belonging to the account type");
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
  return { ...input, code: input.code.trim(), name: input.name.trim(), parentId };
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
