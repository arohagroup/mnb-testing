export type JournalIntegrityAggregate = {
  id: unknown;
  no: unknown;
  date: unknown;
  branch: unknown;
  description: unknown;
  line_count: unknown;
  invalid_line_count: unknown;
  missing_account_count: unknown;
  debit_total: unknown;
  credit_total: unknown;
};

const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;

export function toJournalAccountingException(row: JournalIntegrityAggregate) {
  const debitTotal = round3(Number(row.debit_total) || 0);
  const creditTotal = round3(Number(row.credit_total) || 0);
  const difference = round3(Math.abs(debitTotal - creditTotal));
  const lineCount = Number(row.line_count) || 0;
  const invalidLineCount = Number(row.invalid_line_count) || 0;
  const missingAccountCount = Number(row.missing_account_count) || 0;
  const reasons: string[] = [];

  if (lineCount < 2) reasons.push("Posted journal has fewer than two lines");
  if (invalidLineCount > 0) reasons.push(`${invalidLineCount} journal line(s) have invalid debit/credit amounts`);
  if (missingAccountCount > 0) reasons.push(`${missingAccountCount} journal line(s) reference a missing account`);
  if (difference >= 0.001) reasons.push(`Debits and credits differ by BHD ${difference.toFixed(3)}`);

  if (!reasons.length) return null;

  return {
    id: String(row.id ?? ""),
    journalNo: String(row.no ?? ""),
    date: String(row.date ?? ""),
    branch: String(row.branch ?? ""),
    description: String(row.description ?? ""),
    debitTotal,
    creditTotal,
    difference,
    reason: reasons.join("; "),
  };
}
