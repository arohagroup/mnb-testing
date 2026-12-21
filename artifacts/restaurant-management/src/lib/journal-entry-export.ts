import { accountPaths } from "./account-hierarchy";

function asArray(value: unknown): Record<string, any>[] {
  if (Array.isArray(value)) return value.filter(row => row && typeof row === "object");
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(row => row && typeof row === "object") : [];
  } catch {
    return [];
  }
}

function amount(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const text = (value: unknown) => value == null ? "" : String(value);

export function buildJournalEntryExportSheets(
  entries: readonly Record<string, any>[],
  accounts: readonly Record<string, any>[],
) {
  const paths = accountPaths(accounts);
  const accountById = new Map(accounts.map(account => [text(account.id), account]));
  const entryHeaders = [
    "Journal No", "Date", "Voucher Type", "Reference", "Description", "Branch",
    "Status", "Created By", "Debit Total (BHD)", "Credit Total (BHD)", "Line Count", "Created At",
  ];
  const lineHeaders = [
    "Journal No", "Journal Entry ID", "Date", "Voucher Type", "Branch", "Line #",
    "Account ID", "Account Code", "Account Name", "Description", "Cost Center",
    "Line Branch", "Debit (BHD)", "Credit (BHD)", "Class / Group / Head", "Current COA Code",
  ];
  const approvalHeaders = [
    "Journal No", "Journal Entry ID", "Action", "From Status", "To Status", "By", "Date", "Comment",
  ];
  const entryRows = entries.map(entry => {
    const lines = asArray(entry.lines);
    return [
      text(entry.no),
      text(entry.date),
      text(entry.voucher_type ?? entry.voucherType),
      text(entry.reference_no ?? entry.referenceNo),
      text(entry.description),
      text(entry.branch),
      text(entry.status),
      text(entry.created_by ?? entry.createdBy),
      lines.reduce((sum, line) => sum + amount(line.debit), 0),
      lines.reduce((sum, line) => sum + amount(line.credit), 0),
      lines.length,
      text(entry.created_at ?? entry.createdAt),
    ];
  });
  const lineRows = entries.flatMap(entry => asArray(entry.lines).map((line, index) => {
    const accountId = text(line.accountId ?? line.account_id);
    const account = accountById.get(accountId);
    return [
      text(entry.no),
      text(entry.id),
      text(entry.date),
      text(entry.voucher_type ?? entry.voucherType),
      text(entry.branch),
      index + 1,
      accountId,
      text(line.accountCode ?? line.account_code ?? account?.code),
      text(line.accountName ?? line.account_name ?? account?.name),
      text(line.description),
      text(line.costCenter ?? line.cost_center),
      text(line.branch ?? entry.branch),
      amount(line.debit),
      amount(line.credit),
      paths.get(accountId) ?? "",
      text(account?.new_code ?? account?.newCode ?? account?.code),
    ];
  }));
  const approvalRows = entries.flatMap(entry => asArray(entry.approval_history ?? entry.approvalHistory).map(history => [
    text(entry.no),
    text(entry.id),
    text(history.action ?? history.status),
    text(history.fromStatus ?? history.from_status),
    text(history.toStatus ?? history.to_status ?? history.status),
    text(history.actor ?? history.createdBy ?? history.created_by ?? history.by),
    text(history.timestamp ?? history.createdAt ?? history.created_at ?? history.date),
    text(history.comment),
  ]));

  return {
    entries: [entryHeaders, ...entryRows],
    lines: [lineHeaders, ...lineRows],
    approvals: [approvalHeaders, ...approvalRows],
  };
}
