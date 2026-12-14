// Four-level Chart of Accounts plan built from the client's level-based workbook.
// Level 1 class → Level 2 group → Level 3 account head → Level 4 posting account.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const XLSX = createRequire(new URL("../../artifacts/restaurant-management/package.json", import.meta.url))("xlsx");
export const SOURCE_WORKBOOK = fileURLToPath(new URL("../data/coa-four-level-source.xlsx", import.meta.url));

/** Workbook "Group" column → stored account type for summary groups. */
const WORKBOOK_TYPE = { Assets: "Assets", Liability: "Liabilities", Revenue: "Revenue", Expenses: "Expenses" };

/**
 * Accounting types are preserved (user decision, Dec 2026): Shareholder Equity sits
 * under the Liabilities class and Current Year P&L is its own class, but both stay Equity.
 */
const GROUP_TYPE_OVERRIDES = [
  { prefix: "21", type: "Equity" },
  { prefix: "5", type: "Equity" },
];

/** Live posting accounts missing from the workbook, placed in the nearest group and flagged. */
export const EXTRA_PLACEMENTS = [
  {
    clientCode: "16601", headCode: "240200", headName: "Goods Received Not Invoiced (GRNI)", parentCode: "240000",
    postingCode: "240201",
    reason: "Live GRNI control account used by purchase receipts; not in the workbook.",
    resolution: "Placed under Account Payables as a new account head. Confirm the placement or move under Accrued Expenses.",
  },
  {
    clientCode: "16598", headCode: "410300", headName: "Cost of Goods Sold - POS", parentCode: "410000",
    postingCode: "410301",
    reason: "Live POS cost-of-sales account (type Cost of Goods Sold); not in the workbook. Workbook 15500 is a separate account.",
    resolution: "Placed under Direct / Indirect Operation Expenses as its own account head so its type is preserved. Confirm whether POS COGS should merge with 15500 for future postings.",
  },
  {
    clientCode: "16599", headCode: "310300", headName: "Other Income - System", parentCode: "310000",
    postingCode: "310301",
    reason: "Live system Other Income account (type Other Income); duplicates the name of client code 15200.",
    resolution: "Placed under Direct / Indirect Operation Revenue as its own account head. Confirm whether to retire it in favour of 15200 (310203).",
  },
  {
    clientCode: "16600", headCode: "420900", headName: "Other Expenses - System", parentCode: "420000",
    postingCode: "420901",
    reason: "Live system Other Expenses account (type Other Expenses); not in the workbook.",
    resolution: "Placed under General and Administration Expenses as its own account head. Confirm or retire if unused.",
  },
];

const cleanName = name => String(name ?? "").replace(/\*\s*$/, "").replace(/\s+/g, " ").trim();

export function loadWorkbookPlan(file = SOURCE_WORKBOOK) {
  const wb = XLSX.readFile(file);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
  const headerIndex = rows.findIndex(row => String(row[0]).trim() === "Account Code");
  if (headerIndex < 0) throw new Error("Workbook header row 'Account Code' not found");
  const entries = rows.slice(headerIndex + 1).filter(row => String(row[0]).trim()).map((row, index) => ({
    row: headerIndex + index + 2,
    code: String(row[0]).trim(),
    rawName: String(row[1]).trim(),
    name: cleanName(row[1]),
    level: Number(row[2]),
    role: String(row[3]).trim(),
    workbookGroup: String(row[4]).trim(),
    parentCode: String(row[5]).trim(),
    clientCode: String(row[7]).trim(),
    remark: String(row[8]).trim(),
    addedSummary: /\*\s*$/.test(String(row[1])),
  }));
  return entries;
}

const groupTypeFor = (code, workbookGroup) =>
  GROUP_TYPE_OVERRIDES.find(rule => code.startsWith(rule.prefix))?.type ?? WORKBOOK_TYPE[workbookGroup];

/**
 * Build the full four-level plan against the live posting accounts.
 * Returns groups (levels 1–3), postings (level 4) and exceptions for review.
 */
export function buildPlan(entries, livePostings) {
  const exceptions = [];
  const liveByCode = new Map();
  for (const account of livePostings) {
    const list = liveByCode.get(account.code) ?? [];
    list.push(account);
    liveByCode.set(account.code, list);
  }
  for (const [code, list] of liveByCode) {
    if (list.length > 1) exceptions.push({ clientCode: code, issue: "Duplicated", detail: `${list.length} live accounts share this client code`, resolution: "Keep one posting account per client code; merge or recode the others." });
  }
  const groups = [];
  const postings = [];
  const seenClient = new Map();
  for (const entry of entries) {
    if (entry.level >= 1 && entry.level <= 3) {
      groups.push({ ...entry, type: groupTypeFor(entry.code, entry.workbookGroup) });
      continue;
    }
    if (entry.level !== 4) {
      exceptions.push({ clientCode: entry.clientCode, newCode: entry.code, issue: "Ambiguous", detail: `Workbook row ${entry.row} has level ${entry.level}`, resolution: "Assign level 1–4." });
      continue;
    }
    if (!entry.clientCode) {
      exceptions.push({ newCode: entry.code, name: entry.name, issue: "Missing", detail: "Detail account has no Client Current Code", resolution: "Add the client code or create it as a new account." });
      continue;
    }
    if (seenClient.has(entry.clientCode)) {
      exceptions.push({ clientCode: entry.clientCode, newCode: entry.code, name: entry.name, issue: "Duplicated", detail: `Also mapped to ${seenClient.get(entry.clientCode)}`, resolution: "Map each client code to exactly one level-4 account." });
      continue;
    }
    seenClient.set(entry.clientCode, entry.code);
    const live = liveByCode.get(entry.clientCode)?.[0];
    if (!live) {
      exceptions.push({ clientCode: entry.clientCode, newCode: entry.code, name: entry.name, issue: "Missing", detail: "Client code is in the workbook but not in the live chart", resolution: "Create the posting account or correct the client code." });
      continue;
    }
    postings.push({ ...entry, accountId: live.id, liveName: live.name, type: live.type, classification: live.classification, source: "Workbook" });
  }
  for (const extra of EXTRA_PLACEMENTS) {
    const live = liveByCode.get(extra.clientCode)?.[0];
    if (!live || seenClient.has(extra.clientCode)) continue;
    groups.push({ code: extra.headCode, name: extra.headName, level: 3, parentCode: extra.parentCode, type: live.type, remark: "New account head for a live account not in the workbook", addedSummary: true });
    postings.push({ code: extra.postingCode, name: live.name, liveName: live.name, level: 4, parentCode: extra.headCode, clientCode: extra.clientCode, accountId: live.id, type: live.type, classification: live.classification, remark: "", source: "Placed (not in workbook)" });
    seenClient.set(extra.clientCode, extra.postingCode);
    exceptions.push({ clientCode: extra.clientCode, newCode: extra.postingCode, name: live.name, issue: "Unmapped", detail: extra.reason, resolution: extra.resolution });
  }
  for (const account of livePostings) {
    if (!seenClient.has(account.code)) {
      exceptions.push({ clientCode: account.code, name: account.name, issue: "Unmapped", detail: "Live posting account has no place in the workbook", resolution: "Add it to the workbook under the correct account head." });
    }
  }
  // Workbook remarks the client asked to confirm, plus name differences against the live chart.
  for (const posting of postings) {
    if (/please confirm|clear the balance/i.test(posting.remark ?? "")) {
      exceptions.push({ clientCode: posting.clientCode, newCode: posting.code, name: posting.liveName, issue: "Ambiguous", detail: posting.remark, resolution: "Mapped as shown in the workbook; confirm with the client before relying on it." });
    }
    if (posting.source === "Workbook" && cleanName(posting.liveName).toLowerCase() !== cleanName(posting.name).toLowerCase()) {
      exceptions.push({ clientCode: posting.clientCode, newCode: posting.code, name: posting.liveName, issue: "Name difference", detail: `Workbook name: ${posting.name}`, resolution: "Kept the live account name; rename if the workbook name is preferred." });
    }
  }
  return { groups, postings, exceptions };
}

/** Structural checks: no orphans, unique codes, code prefixes and one mapping per client code. */
export function validatePlan({ groups, postings }) {
  const problems = [];
  const all = [...groups, ...postings];
  const byCode = new Map();
  for (const node of all) {
    if (byCode.has(node.code)) problems.push(`Duplicate code ${node.code}`);
    byCode.set(node.code, node);
  }
  const prefixLength = { 1: 1, 2: 2, 3: 4 };
  for (const node of all) {
    if (!/^\d{6}$/.test(node.code)) problems.push(`Code ${node.code} is not 6 digits`);
    if (node.level === 1) {
      if (node.parentCode) problems.push(`Level 1 ${node.code} has a parent`);
      continue;
    }
    const parent = byCode.get(node.parentCode);
    if (!parent) { problems.push(`Orphan: ${node.code} parent ${node.parentCode} missing`); continue; }
    if (parent.level !== node.level - 1) problems.push(`${node.code} (level ${node.level}) sits under level ${parent.level}`);
    if (!node.code.startsWith(parent.code.slice(0, prefixLength[parent.level]))) problems.push(`${node.code} does not start with its parent prefix ${parent.code.slice(0, prefixLength[parent.level])}`);
  }
  const clientCodes = postings.map(p => p.clientCode);
  if (new Set(clientCodes).size !== clientCodes.length) problems.push("A client code maps to more than one level-4 account");
  return problems;
}
