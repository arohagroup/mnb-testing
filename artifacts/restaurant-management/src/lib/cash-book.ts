import type { FinanceMappingConfiguration } from '@workspace/api-client-react';

export function cashMapping(config: FinanceMappingConfiguration | undefined, branch: string) {
  const override = config?.branchMappings?.[branch];
  return { ...config, ...override, bankAccounts: { ...config?.bankAccounts, ...override?.bankAccounts } };
}

export function businessDay() {
  return new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Bahrain'}).format(new Date());
}

// The branch opening consists only of attributed postings, never a shared account balance.
export function cashDay(lines: any[], branch: string, id: string, day: string) {
  let opening = 0, receipts = 0, payments = 0, deposits = 0, handovers = 0;
  const movements = [];
  for (const line of lines) {
    if (line.branch !== branch || (line.accountId ?? line.account_id) !== id || line.date > day) continue;
    const debit = Math.round(Number(line.debit) * 1000), credit = Math.round(Number(line.credit) * 1000);
    if (line.date < day) { opening += debit - credit; continue; }
    const ref = String(line.referenceNo ?? line.reference_no ?? '').trim().toUpperCase();
    const kind = ref.startsWith('CASH-BANK:') ? 'Bank deposit' : ref.startsWith('CASH-OWNER:') ? 'Owner handover' : debit ? 'Receipt / funding' : 'Payment';
    receipts += debit;
    if (kind === 'Bank deposit') deposits += credit;
    else if (kind === 'Owner handover') handovers += credit;
    else payments += credit;
    movements.push({ voucher: line.voucher, kind, amount: (debit - credit) / 1000 });
  }
  const closing = opening + receipts - payments - deposits - handovers;
  return { opening: opening / 1000, receipts: receipts / 1000, payments: payments / 1000,
    deposits: deposits / 1000, handovers: handovers / 1000, closing: closing / 1000, movements };
}
