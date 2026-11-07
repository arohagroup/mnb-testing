import type { OpeningBalanceAccountOption, OpeningBalanceInput, OpeningBalanceKind } from "@workspace/api-client-react";

export const OPENING_KIND_LABELS: Record<OpeningBalanceKind, string> = {
  vendor: "Vendor Opening Balance",
  customer: "Customer Opening Balance",
  gl: "GL Account Opening Balance",
};

export const MAX_OPENING_LINES = 200;
export const ALL_BRANCHES = "All Branches";

export type DraftLine = {
  key: string;
  date: string;
  division: string;
  entityId: string;
  transactionNo: string;
  reference: string;
  description: string;
  debit: string;
  credit: string;
};

export type DraftHeader = {
  kind: OpeningBalanceKind;
  branch: string;
  controlAccountId: string;
  offsetAccountId: string;
  lines: DraftLine[];
};

let lineSeq = 0;
export function emptyLine(): DraftLine {
  lineSeq += 1;
  return { key: `l${Date.now()}-${lineSeq}`, date: "", division: "", entityId: "", transactionNo: "", reference: "", description: "", debit: "", credit: "" };
}

/** Exact ISO calendar date: rejects 2025-11-31, 2025-02-29 and similar rollovers. */
export function isExactIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** BHD amount: empty or nonnegative with max 3 decimals. */
export function parseBhd(value: string): number | null {
  const v = value.trim();
  if (v === "") return 0;
  if (!/^\d+(\.\d{1,3})?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) && n <= 99999999999.999 ? n : null;
}

export function accountsForBranch(accounts: OpeningBalanceAccountOption[], branch: string) {
  if (!branch) return [];
  return accounts.filter(a => a.branch === branch || a.branch === ALL_BRANCHES);
}

export function controlTypeFor(kind: OpeningBalanceKind): "Liabilities" | "Assets" | null {
  return kind === "vendor" ? "Liabilities" : kind === "customer" ? "Assets" : null;
}

export function glEntityOptions(accounts: OpeningBalanceAccountOption[], branch: string, offsetAccountId: string) {
  return accountsForBranch(accounts, branch).filter(a => !a.isControl && a.id !== offsetAccountId);
}

export function lineErrors(line: DraftLine): string[] {
  const errors: string[] = [];
  if (!isExactIsoDate(line.date)) errors.push("Valid calendar date required");
  if (!line.division.trim()) errors.push("Division required");
  else if (line.division.trim().length > 100) errors.push("Division max 100 characters");
  if (!line.entityId) errors.push("Account required");
  if (!line.transactionNo.trim()) errors.push("Trans# required");
  else if (line.transactionNo.trim().length > 100) errors.push("Trans# max 100 characters");
  if (line.reference.length > 200) errors.push("Ref max 200 characters");
  if (line.description.length > 1000) errors.push("Description max 1000 characters");
  const d = parseBhd(line.debit), c = parseBhd(line.credit);
  if (d === null || c === null) errors.push("Amounts must be nonnegative BHD with max 3 decimals");
  else if ((d > 0) === (c > 0)) errors.push("Enter a positive Forward Debit or Forward Credit, not both");
  return errors;
}

export function validateDraft(draft: DraftHeader): { header: string[]; lines: Record<string, string[]> } {
  const header: string[] = [];
  if (!draft.branch || draft.branch === ALL_BRANCHES) header.push("Select an actual batch branch");
  if (!draft.offsetAccountId) header.push("Select the equity offset account");
  if (draft.kind !== "gl" && !draft.controlAccountId) header.push(`Select the ${controlTypeFor(draft.kind)} control account`);
  if (draft.lines.length < 1) header.push("At least one row is required");
  if (draft.lines.length > MAX_OPENING_LINES) header.push(`Maximum ${MAX_OPENING_LINES} rows`);
  const lines: Record<string, string[]> = {};
  for (const l of draft.lines) {
    const e = lineErrors(l);
    if (e.length) lines[l.key] = e;
  }
  return { header, lines };
}

export function draftTotals(lines: DraftLine[]) {
  let debit = 0, credit = 0;
  for (const l of lines) {
    debit += parseBhd(l.debit) ?? 0;
    credit += parseBhd(l.credit) ?? 0;
  }
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { debit: r(debit), credit: r(credit), net: r(debit - credit) };
}

export function toInput(draft: DraftHeader): OpeningBalanceInput {
  return {
    kind: draft.kind,
    branch: draft.branch,
    controlAccountId: draft.kind === "gl" ? null : draft.controlAccountId,
    offsetAccountId: draft.offsetAccountId,
    lines: draft.lines.map(l => ({
      date: l.date,
      division: l.division.trim(),
      entityId: l.entityId,
      transactionNo: l.transactionNo.trim(),
      ...(l.reference.trim() ? { reference: l.reference.trim() } : {}),
      ...(l.description.trim() ? { description: l.description.trim() } : {}),
      debit: parseBhd(l.debit) ?? 0,
      credit: parseBhd(l.credit) ?? 0,
    })),
  };
}

export const fmtBHD = (v: number) => `BHD ${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;

export const canEditBatch = (status: string) => status === "Draft" || status === "Returned";
export const canDeleteBatch = (status: string) => status === "Draft" || status === "Returned" || status === "Rejected";

export function settlementLabel(kind: OpeningBalanceKind, line: { debit: number; credit: number }) {
  if (kind === "vendor") return line.credit > 0 ? "Payment to vendor" : "Refund from vendor";
  return line.debit > 0 ? "Receipt from customer" : "Refund to customer";
}
