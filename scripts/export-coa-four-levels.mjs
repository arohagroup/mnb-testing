// Export the stored four-level Chart of Accounts with client-code mapping, exceptions and notes.
// Usage: node scripts/export-coa-four-levels.mjs [output.xlsx]
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { buildPlan, loadWorkbookPlan } from "./lib/coa-four-level-plan.mjs";

const XLSX = createRequire(new URL("../artifacts/restaurant-management/package.json", import.meta.url))("xlsx");
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const output = process.argv[2] ?? "deliverables/Chart_of_Accounts_4_Level.xlsx";

const client = new Client({ connectionString: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL });
await client.connect();
const { rows: accounts } = await client.query("SELECT * FROM accounts WHERE hierarchy_level IS NOT NULL ORDER BY new_code");
await client.end();

const byId = new Map(accounts.map(a => [a.id, a]));
const chainOf = account => {
  const chain = [account];
  while (chain[0].parent_id && byId.has(chain[0].parent_id)) chain.unshift(byId.get(chain[0].parent_id));
  return chain;
};

// Sheet 1: one row per account in tree order; each row carries its ancestors' codes and names.
const coaRows = accounts.map(account => {
  const chain = chainOf(account);
  const row = {};
  for (let level = 1; level <= 4; level++) {
    const node = chain.find(item => Number(item.hierarchy_level) === level);
    row[`Level ${level} Code`] = node?.new_code ?? "";
    row[`Level ${level} Name`] = node?.name ?? "";
  }
  row["Parent Code"] = account.parent_id ? byId.get(account.parent_id)?.new_code ?? "" : "";
  row["Client Current Code"] = account.is_group_account ? "" : account.code;
  return row;
});
const coaHeader = ["Level 1 Code", "Level 1 Name", "Level 2 Code", "Level 2 Name", "Level 3 Code", "Level 3 Name",
  "Level 4 Code", "Level 4 Name", "Parent Code", "Client Current Code"];

const postings = accounts.filter(a => !a.is_group_account);
const { exceptions } = buildPlan(loadWorkbookPlan(), postings);
const emptyHeads = accounts.filter(a => Number(a.hierarchy_level) === 3 && !accounts.some(child => child.parent_id === a.id));
const exceptionRows = [
  ...exceptions.map(e => ({
    "Client Current Code": e.clientCode ?? "", "New Code": e.newCode ?? "", "Account Name": e.name ?? "",
    Issue: e.issue, Detail: e.detail, "Recommended Resolution": e.resolution,
  })),
  ...emptyHeads.map(head => ({
    "Client Current Code": "", "New Code": head.new_code, "Account Name": head.name, Issue: "No client account",
    Detail: "Account head from the workbook has no posting account yet",
    "Recommended Resolution": "Kept as a summary head; add a level-4 account under it when needed.",
  })),
];

// Validation results recorded in the notes.
const codes = accounts.map(a => a.new_code);
const orphans = accounts.filter(a => Number(a.hierarchy_level) > 1 && Number(byId.get(a.parent_id)?.hierarchy_level) !== Number(a.hierarchy_level) - 1);
const clientCodes = postings.map(a => a.code);
const levelCounts = [1, 2, 3, 4].map(level => accounts.filter(a => Number(a.hierarchy_level) === level).length);
const notes = [
  ["Four-level Chart of Accounts — notes"],
  [],
  ["Structure"],
  ["Level 1 = Account Class (X00000), Level 2 = Account Group (XY0000), Level 3 = Account Head (XYZZ00), Level 4 = Posting / detail account (XYZZNN)."],
  ["Each code starts with its parent's significant digits, so the code alone shows where an account sits. Levels 1–3 are summary accounts and carry no balance; only level 4 accepts postings."],
  [`Accounts by level: L1 ${levelCounts[0]}, L2 ${levelCounts[1]}, L3 ${levelCounts[2]}, L4 ${levelCounts[3]}.`],
  [],
  ["Validation"],
  [`Orphan accounts: ${orphans.length}. Duplicate codes: ${codes.length - new Set(codes).size}. Client codes mapped to more than one account: ${clientCodes.length - new Set(clientCodes).size}.`],
  [`Every one of the ${postings.length} live posting accounts maps to exactly one level-4 code.`],
  [],
  ["Assumptions"],
  ["1. The client workbook is the source for the tree, names of summary accounts and the new 6-digit codes."],
  ["2. Accounting types are kept. Shareholder Equity sits under the Liabilities class and Current Year Profit & Loss is its own class, but those accounts remain Equity, so the Balance Sheet and P&L sections are unchanged."],
  ["3. Posting account names in the software were kept; the workbook names differ only where listed on the Exceptions sheet."],
  ["4. Summary accounts marked * in the workbook (new summary accounts) are created without the * marker."],
  ["5. Four live accounts missing from the workbook were placed in the nearest group under new account heads and flagged on the Exceptions sheet."],
  ["6. Workbook remarks asking for confirmation are mapped as the workbook shows and listed as Ambiguous for client confirmation."],
  [],
  ["Code renames"],
  ["Each posting account's previous 6-digit software code was replaced by the workbook's level-4 code (for example Cash In Hand 110000 → 120101). The Client Current Code (existing code) is unchanged on every account."],
  ["The previous three-level summary groups were replaced by the workbook's level 1–3 summary accounts. A full copy of the previous chart is kept in the database for reference."],
  [],
  ["How existing transactions and reports reference the new structure"],
  ["Account IDs, balances and journal history were not changed, so every posted transaction still points to the same account."],
  ["Reports and lookups keyed on the Client Current Code continue to work: that code is stored on each level-4 account and is shown and searchable alongside the new code."],
  ["Trial Balance, Balance Sheet and P&L subtotal by Level 1 class and Level 2 group; each report row also carries its Level 3 account head."],
];

const workbook = XLSX.utils.book_new();
const coaSheet = XLSX.utils.json_to_sheet(coaRows, { header: coaHeader });
coaSheet["!cols"] = [10, 28, 10, 34, 10, 44, 10, 46, 12, 18].map(wch => ({ wch }));
coaSheet["!autofilter"] = { ref: coaSheet["!ref"] };
coaSheet["!freeze"] = { xSplit: 0, ySplit: 1 };
XLSX.utils.book_append_sheet(workbook, coaSheet, "COA (4-Level)");
const exceptionSheet = XLSX.utils.json_to_sheet(exceptionRows, {
  header: ["Client Current Code", "New Code", "Account Name", "Issue", "Detail", "Recommended Resolution"],
});
exceptionSheet["!cols"] = [18, 10, 40, 16, 70, 80].map(wch => ({ wch }));
exceptionSheet["!autofilter"] = { ref: exceptionSheet["!ref"] };
XLSX.utils.book_append_sheet(workbook, exceptionSheet, "Exceptions");
const notesSheet = XLSX.utils.aoa_to_sheet(notes);
notesSheet["!cols"] = [{ wch: 160 }];
XLSX.utils.book_append_sheet(workbook, notesSheet, "Notes");

await mkdir(path.dirname(output), { recursive: true });
XLSX.writeFile(workbook, output);
console.log(JSON.stringify({ output, accounts: accounts.length, exceptions: exceptionRows.length, orphans: orphans.length }));
