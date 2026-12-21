import { resolveFinanceMappings } from './finance-account-mappings';

type Client = { query(sql: string, values?: any[]): Promise<{ rows: any[] }> };
type Line = { accountId: string; branch?: string; debit: number; credit: number; description?: string };
const block = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 409 }); };
const fils = (value: number) => Math.round(value * 1000);

// Explicit markers only. A supplier name or a word in ordinary prose is not a test flag.
export function rejectTraining(...values: unknown[]) {
  if (values.some(v => /^\s*(?:\[(?:TEST|DEMO|QA)\]|QA\s+TEST\b|(?:TEST|DEMO)(?:\s+\S|[:\-]\S))/i.test(String(v ?? '')))) {
    block('Test or demo records cannot enter live accounting. Keep training entries as drafts.');
  }
}

export function checkJournalPurpose(journal: any, lines: Line[]) {
  rejectTraining(journal.description, journal.reference_no, ...lines.map(l => l.description));
}

// Include later commitments: a backdated payment must not overdraw a later day.
export function cashFloor(
  days: { day: string; movement: number; createdAt?: number }[],
  date: string,
  beforeCreatedAt = Number.POSITIVE_INFINITY,
) {
  let balance = 0;
  for (const row of days) if (row.day < date) balance += Number(row.movement);
  let minimum = balance;
  for (const row of days) {
    if (row.day < date) continue;
    if (row.day === date && Number(row.createdAt ?? 0) >= beforeCreatedAt) continue;
    balance += Number(row.movement);
    minimum = Math.min(minimum, balance);
  }
  return minimum;
}

// Called inside the posting transaction, AFTER accounts are locked, BEFORE balances change.
export async function protectCash(client: Client, journal: any, lines: Line[], accounts: any[]) {
  checkJournalPurpose(journal, lines);
  // Legacy, non-hierarchical finance fixtures retain their existing behaviour;
  // the control is enforced against the stored four-level COA.
  if (!accounts.some(account => account.hierarchy_level != null)) return;
  const reference = String(journal.reference_no ?? '').trim();
  const transfer = /^CASH-(BANK|OWNER):/i.exec(reference)?.[1].toUpperCase();
  const assets = new Set(accounts.filter(a => a.type === 'Assets').map(a => a.id));
  // Documented inflows with no cross-outlet allocations do not spend cash.
  if (!transfer && !lines.some(l => assets.has(l.accountId) &&
    (l.credit > 0 || !reference || journal.branch === 'All Branches' || (l.branch && l.branch !== journal.branch)))) return;
  const saved = await client.query('SELECT value FROM company_settings WHERE key=$1', ['finance_account_mappings']);
  const raw = saved.rows[0]?.value;
  const config = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const mapping = resolveFinanceMappings(config, journal.branch);
  const physical = new Set([config, ...Object.values(config?.branchMappings ?? {})]
    .flatMap((m: any) => [m?.cashOnHand, m?.pettyCash]).filter(Boolean));
  if (transfer) {
    const duplicates = await client.query(`SELECT 1 FROM journal_entries WHERE branch=$1 AND status='Posted'
      AND LOWER(BTRIM(reference_no))=LOWER($2) LIMIT 1`, [journal.branch, reference]);
    if (duplicates.rows.length) block('This handover reference has already been posted for this branch.');
    const dr = lines.find(l => l.debit > 0), cr = lines.find(l => l.credit > 0);
    const target = accounts.find(a => a.id === dr?.accountId);
    const bankIds = Object.values(mapping.bankAccounts ?? {}).flat();
    if (transfer === 'BANK') {
      const linked = Object.entries(mapping.bankAccounts ?? {}).filter(([, id]) => id === dr?.accountId).map(([id]) => id);
      const bank = await client.query(`SELECT id FROM bank_accounts WHERE id::text = ANY($1::text[])
        AND status='Active' AND branch IN ($2,'All Branches') AND currency='BHD'`, [linked, journal.branch]);
      if (bank.rows.length !== 1) block('Select a uniquely mapped active BHD bank account for this outlet.');
    }
    if (!reference.split(':').slice(1).join(':').trim() || lines.length !== 2 || !dr || !cr ||
        cr.accountId !== mapping.cashOnHand || physical.has(dr.accountId) || !target ||
        (transfer === 'BANK' ? !bankIds.includes(dr.accountId) || target.type !== 'Assets' : target.type !== 'Equity')) {
      block('A handover needs a reference, a credit to branch cash and a debit to a mapped bank or selected owner equity account.');
    }
  }
  const spending = new Map<string, number>();
  for (const line of lines) {
    if (!physical.has(line.accountId)) continue;
    if (!journal.branch || journal.branch === 'All Branches' || (line.branch && line.branch !== journal.branch)) {
      block('Cash must be recorded against the journal outlet. Use separate vouchers for different outlets.');
    }
    if (![mapping.cashOnHand, mapping.pettyCash].includes(line.accountId)) block('This cash account is not configured for the selected outlet.');
    if (line.debit && !/^(?:pos_order:|invoice_receipt:|cash_closing:|cashier_adjustment:|petty_cash(?:_voucher)?:|sales_refund:|REVERSAL:)/i.test(reference)) {
      const opening = await client.query('SELECT 1 FROM opening_balance_lines WHERE journal_id=$1 LIMIT 1', [journal.id]);
      if (!opening.rows.length) block('Cash receipts must come from a posted receipt, approved opening, cashier adjustment or documented transfer. Do not use a balancing journal.');
    }
    if (line.credit && !/^(?:vendor_payment:|expense:|petty_cash(?:_voucher)?:|payroll:|cash_closing:|cashier_adjustment:|REVERSAL:|CASH-)/i.test(reference)) {
      block('Cash payments must use the approved source payment workflow. Do not use a direct balancing journal.');
    }
    if (line.credit) spending.set(line.accountId, (spending.get(line.accountId) ?? 0) + fils(line.credit));
  }
  if (!spending.size) return;
  const date = String(journal.date).slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) block('Cash payments require a valid posting date.');
  // Shared accounts have no attributable opening except approved posted entries.
  // A credit cannot be financed by a debit in the same voucher.
  const { rows } = await client.query(`SELECT COALESCE(l->>'accountId',l->>'account_id') AS account_id,
      j.date::date::text AS day,
      EXTRACT(EPOCH FROM j.created_at)*1000 AS created_at,
      SUM(ROUND(1000*(COALESCE(NULLIF(l->>'debit','')::numeric,0)-COALESCE(NULLIF(l->>'credit','')::numeric,0)))) AS movement
    FROM journal_entries j CROSS JOIN LATERAL jsonb_array_elements(j.lines::jsonb) l
    WHERE j.status='Posted' AND COALESCE(NULLIF(l->>'branch',''),j.branch)=$1
      AND COALESCE(l->>'accountId',l->>'account_id')=ANY($2::text[])
    GROUP BY 1,2,3 ORDER BY 2,3`, [journal.branch, [...spending.keys()]]);
  const beforeCreatedAt = new Date(journal.created_at ?? Date.now()).getTime();
  for (const [id, amount] of spending) {
    const available = cashFloor(rows.filter(row => row.account_id === id).map(row => ({
      day: String(row.day).slice(0, 10),
      createdAt: Number(row.created_at),
      movement: Number(row.movement),
    })), date, beforeCreatedAt);
    if (!Number.isSafeInteger(available) || !Number.isSafeInteger(amount) || amount > available) {
      const name = accounts.find(a => a.id === id)?.name ?? 'Cash';
      block(`${journal.branch} · ${name}: payment BHD ${(amount / 1000).toFixed(3)} exceeds available funds BHD ${(Math.max(0, available) / 1000).toFixed(3)} on ${date} after later commitments. Post an approved opening or documented funding first.`);
    }
  }
}
