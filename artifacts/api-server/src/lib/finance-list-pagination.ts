import { pool } from "@workspace/db";
import { SUPPORTED_VOUCHER_TYPES } from "./accounting-rules";

export const FINANCE_PAGE_SIZE = 50;

type JournalFilters = {
  search?: string;
  status?: string;
  voucherType?: string;
  branch?: string;
  dateFrom?: string;
  dateTo?: string;
};

type PageRequest = { page: number } & JournalFilters;

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const numeric = (value: unknown) => Number(value ?? 0);
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const debitNormalTypes = new Set(["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"]);

function journalWhere(filters: JournalFilters, includeBranchAndDate: boolean) {
  const params: unknown[] = [];
  const clauses: string[] = [];
  const bind = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const search = text(filters.search);
  if (search) {
    const parameter = bind(`%${search}%`);
    clauses.push(`(
      j.no ILIKE ${parameter}
      OR j.id::text ILIKE ${parameter}
      OR COALESCE(j.description, '') ILIKE ${parameter}
      OR COALESCE(j.reference_no, '') ILIKE ${parameter}
      OR EXISTS (
        SELECT 1
        FROM finance_posting_events f
        JOIN expenses expense_source ON expense_source.id = f.source_id
        WHERE f.journal_id = j.id
          AND f.source_type = 'expense'
          AND f.event_type = 'approved'
          AND expense_source.description ILIKE ${parameter}
      )
    )`);
  }
  if (text(filters.status)) clauses.push(`j.status = ${bind(text(filters.status))}`);
  if (text(filters.voucherType)) clauses.push(`j.voucher_type = ${bind(text(filters.voucherType))}`);
  if (includeBranchAndDate && text(filters.branch)) {
    clauses.push(`j.branch = ${bind(text(filters.branch))}`);
  }
  if (includeBranchAndDate && text(filters.dateFrom)) {
    clauses.push(`j.date::date >= ${bind(text(filters.dateFrom))}::date`);
  }
  if (includeBranchAndDate && text(filters.dateTo)) {
    clauses.push(`j.date::date <= ${bind(text(filters.dateTo))}::date`);
  }
  return { sql: clauses.length ? clauses.join(" AND ") : "TRUE", params };
}

async function fetchJournalPage(
  request: PageRequest,
  options: { includeBranchAndDate: boolean; includeVoucherTypes: boolean },
) {
  const { sql, params } = journalWhere(request, options.includeBranchAndDate);
  const [countResult, statusResult, typeResult] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total_count FROM journal_entries j WHERE ${sql}`, params),
    pool.query(`SELECT status, COUNT(*)::int AS count FROM journal_entries GROUP BY status`),
    options.includeVoucherTypes
      ? pool.query(`SELECT DISTINCT voucher_type FROM journal_entries WHERE voucher_type IS NOT NULL AND voucher_type <> '' ORDER BY voucher_type`)
      : Promise.resolve({ rows: [] as any[] }),
  ]);

  const totalCount = numeric(countResult.rows[0]?.total_count);
  const totalPages = Math.ceil(totalCount / FINANCE_PAGE_SIZE);
  const page = Math.min(request.page, Math.max(totalPages, 1));
  const listParams = [...params, FINANCE_PAGE_SIZE, (page - 1) * FINANCE_PAGE_SIZE];
  const rows = await pool.query(
    `SELECT j.*,
       (
         SELECT expense_source.description
         FROM finance_posting_events f
         JOIN expenses expense_source ON expense_source.id = f.source_id
         WHERE f.journal_id = j.id
           AND f.source_type = 'expense'
           AND f.event_type = 'approved'
         ORDER BY f.updated_at DESC, f.created_at DESC
         LIMIT 1
       ) AS source_description
     FROM journal_entries j
     WHERE ${sql}
     ORDER BY j.date DESC, j.no DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams,
  );
  const statusCounts = Object.fromEntries(
    statusResult.rows.map((row: any) => [String(row.status ?? "Unknown"), numeric(row.count)]),
  );
  const response: Record<string, unknown> = {
    entries: rows.rows,
    page,
    pageSize: FINANCE_PAGE_SIZE,
    totalCount,
    totalPages,
    statusCounts,
  };
  if (options.includeVoucherTypes) {
    response.voucherTypes = typeResult.rows.map((row: any) => String(row.voucher_type));
  }
  return response;
}

export function validDateFilter(value: unknown): string | undefined {
  let candidate = value;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined;
    candidate = value.toISOString().slice(0, 10);
  }
  if (typeof candidate !== "string" || candidate === "") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return undefined;
  const date = new Date(`${candidate}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== candidate ? undefined : candidate;
}

export async function listJournalEntriesPage(request: PageRequest) {
  return fetchJournalPage(request, { includeBranchAndDate: true, includeVoucherTypes: false });
}

export async function listJournalRegisterPage(request: PageRequest) {
  return fetchJournalPage(request, { includeBranchAndDate: false, includeVoucherTypes: true });
}

type LedgerPageRequest = {
  page: number;
  search?: string;
  accountId?: string;
  branch?: string;
  voucherType?: string;
  dateFrom?: string;
  dateTo?: string;
};

const ledgerFilters = (request: LedgerPageRequest) => [
  request.accountId || null,
  request.branch || null,
  request.voucherType || null,
  request.dateFrom || null,
  request.dateTo || null,
  request.search?.trim() || null,
];

const ledgerSql = `
WITH line_rows AS MATERIALIZED (
  SELECT
    j.id AS journal_id,
    j.date,
    j.no,
    COALESCE(
      NULLIF(BTRIM(auto_source.source_payload->>'journalVoucherType'), ''),
      CASE
        WHEN auto_source.source_type IN ('expense', 'vendor_payment') AND
             auto_source.event_type IN ('payment', 'completed')
          THEN CASE WHEN LOWER(COALESCE(auto_source.method_type, '')) = 'cash' THEN 'PV' ELSE 'BPV' END
        WHEN auto_source.source_type = 'sales_refund' AND auto_source.event_type = 'paid'
          THEN CASE WHEN LOWER(COALESCE(auto_source.method_type, '')) = 'cash' THEN 'PV' ELSE 'BPV' END
        WHEN auto_source.source_type = 'payroll' AND auto_source.event_type = 'paid'
          THEN 'BPV'
        WHEN auto_source.source_type = 'opening_balance_settlement' AND auto_source.event_type = 'settled'
          THEN CASE auto_source.source_payload->>'batchKind'
            WHEN 'vendor' THEN 'PV'
            WHEN 'customer' THEN 'RV'
            ELSE NULLIF(BTRIM(j.voucher_type), '')
          END
        WHEN auto_source.source_type = 'invoice_receipt' AND auto_source.event_type = 'received'
          THEN CASE WHEN LOWER(COALESCE(auto_source.method_type, '')) = 'cash'
                         OR LOWER(COALESCE(auto_source.method_type, '')) LIKE '%cash%'
                    THEN 'RV' ELSE 'BRV' END
        WHEN auto_source.source_type = 'petty_cash' AND auto_source.event_type = 'paid'
          THEN 'PV'
        WHEN (auto_source.source_type, auto_source.event_type) IN (
          ('goods_receiving_return', 'recorded'),
          ('purchase_return', 'confirmed'),
          ('sales_return', 'approved')
        ) THEN 'CN'
        WHEN auto_source.source_type = 'pos_order' AND auto_source.event_type = 'served' AND
             jsonb_typeof(auto_source.source_payload->'payments') = 'array' AND
             jsonb_array_length(CASE WHEN jsonb_typeof(auto_source.source_payload->'payments') = 'array'
               THEN auto_source.source_payload->'payments' ELSE '[]'::jsonb END) > 0 AND
             NOT EXISTS (
               SELECT 1
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(auto_source.source_payload->'payments') = 'array'
                   THEN auto_source.source_payload->'payments' ELSE '[]'::jsonb END
               ) tender(value)
               WHERE LOWER(COALESCE(tender.value->>'methodType', '')) NOT IN ('cash', 'card', 'bank')
             ) AND EXISTS (
               SELECT 1
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(auto_source.source_payload->'payments') = 'array'
                   THEN auto_source.source_payload->'payments' ELSE '[]'::jsonb END
               ) tender(value)
               WHERE LOWER(COALESCE(tender.value->>'methodType', '')) IN ('card', 'bank')
             ) THEN 'BRV'
        WHEN auto_source.source_type = 'pos_order' AND auto_source.event_type = 'served' AND
             jsonb_typeof(auto_source.source_payload->'payments') = 'array' AND
             jsonb_array_length(CASE WHEN jsonb_typeof(auto_source.source_payload->'payments') = 'array'
               THEN auto_source.source_payload->'payments' ELSE '[]'::jsonb END) > 0 AND
             NOT EXISTS (
               SELECT 1
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(auto_source.source_payload->'payments') = 'array'
                   THEN auto_source.source_payload->'payments' ELSE '[]'::jsonb END
               ) tender(value)
               WHERE LOWER(COALESCE(tender.value->>'methodType', '')) <> 'cash'
             ) THEN 'RV'
        ELSE NULLIF(BTRIM(j.voucher_type), '')
      END,
      ''
    ) AS voucher_type,
    COALESCE(NULLIF(BTRIM(j.voucher_type), ''), '') AS stored_voucher_type,
    COALESCE(auto_source.source_type, '') AS finance_source_type,
    COALESCE(auto_source.event_type, '') AS finance_event_type,
    COALESCE(auto_source.source_id, '') AS source_id,
    COALESCE(
      NULLIF(source_expense.no, ''),
      NULLIF(auto_source.source_payload->>'sourceNo', ''),
      NULLIF(auto_source.source_payload->>'invoiceNo', ''),
      ''
    ) AS source_reference,
    COALESCE(
      NULLIF(source_expense.reference, ''),
      NULLIF(auto_source.source_payload->>'paymentReference', ''),
      NULLIF(auto_source.source_payload->>'reference', ''),
      ''
    ) AS source_related_reference,
    COALESCE(source_expense.description, '') AS source_description,
    COALESCE(j.reference_no, '') AS reference_no,
    COALESCE(j.description, '') AS journal_description,
    COALESCE(j.branch, '') AS journal_branch,
    COALESCE(j.created_by, '') AS created_by,
    to_jsonb(j)->'created_at' AS created_at,
    to_jsonb(j)->'updated_at' AS updated_at,
    COALESCE(j.approval_history, '[]'::jsonb) AS approval_history,
    j.status,
    line.ordinality::int AS line_number,
    COALESCE(line.value->>'accountId', line.value->>'account_id', '') AS account_id,
    COALESCE(NULLIF(line.value->>'branch', ''), NULLIF(j.branch, ''), source_expense.branch, '') AS branch,
    COALESCE(NULLIF(line.value->>'description', ''), NULLIF(source_expense.description, ''), j.description, '') AS description,
    COALESCE(line.value->>'costCenter', line.value->>'cost_center', '') AS cost_center,
    COALESCE(NULLIF(line.value->>'debit', '')::numeric, 0)::numeric AS debit,
    COALESCE(NULLIF(line.value->>'credit', '')::numeric, 0)::numeric AS credit
  FROM journal_entries j
  LEFT JOIN LATERAL (
    SELECT source_type, event_type, source_payload, source_id, method_type
    FROM (
      SELECT
        f.source_type,
        f.event_type,
        f.source_payload,
        f.source_id,
        COALESCE(
          NULLIF(f.source_payload->>'methodType', ''),
          payment_method.type,
          NULLIF(f.source_payload->>'method', ''),
          NULLIF(f.source_payload->>'paymentMethodName', ''),
          ''
        ) AS method_type,
        1 AS priority,
        f.updated_at AS linked_at
      FROM finance_posting_events f
      LEFT JOIN payment_methods payment_method
        ON payment_method.id = COALESCE(f.source_payload->>'paymentMethodId', f.source_payload->>'payment_method_id')
      WHERE f.journal_id = j.id AND f.status = 'Posted'
      UNION ALL
      SELECT 'opening_balance', 'approved', '{}'::jsonb, NULL::text, NULL::text, 2, NULL::timestamptz
      FROM opening_balance_lines opening_line
      WHERE opening_line.journal_id = j.id
      UNION ALL
      SELECT
        'opening_balance_settlement',
        'settled',
        jsonb_build_object('batchKind', batch.kind),
         NULL::text,
        NULL::text,
        2,
        settlement.created_at
      FROM opening_balance_settlements settlement
      JOIN opening_balance_lines opening_line ON opening_line.id = settlement.line_id
      JOIN opening_balance_batches batch ON batch.id = opening_line.batch_id
      WHERE settlement.journal_id = j.id AND settlement.status = 'Posted'
    ) source_options
    ORDER BY priority, linked_at DESC NULLS LAST
    LIMIT 1
  ) auto_source ON TRUE
  LEFT JOIN expenses source_expense
    ON auto_source.source_type = 'expense'
   AND source_expense.id = auto_source.source_id
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(j.lines::jsonb) = 'array' THEN j.lines::jsonb ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS line(value, ordinality)
  WHERE j.status = 'Posted'
),
movements AS MATERIALIZED (
  SELECT account_id, SUM(debit) AS debit, SUM(credit) AS credit
  FROM line_rows
  GROUP BY account_id
),
account_openings AS (
  SELECT
    a.id,
    a.branch,
    CASE WHEN a.type = ANY(ARRAY['Assets','Cost of Goods Sold','Expenses','Other Expenses'])
      THEN COALESCE(a.balance, 0)::numeric
      ELSE -COALESCE(a.balance, 0)::numeric
    END - COALESCE(m.debit, 0) + COALESCE(m.credit, 0) AS opening_balance
  FROM accounts a
  LEFT JOIN movements m ON m.account_id = a.id
),
scoped_openings AS (
  SELECT
    o.id,
    CASE
      WHEN $2::text IS NULL OR o.branch = $2::text THEN o.opening_balance
      ELSE 0
    END + COALESCE(SUM(l.debit - l.credit) FILTER (
      WHERE $4::date IS NOT NULL
        AND l.date::date < $4::date
        AND ($2::text IS NULL OR l.branch = $2::text)
    ), 0) AS opening_balance,
    CASE
      WHEN $2::text IS NULL THEN 'consolidated'
      WHEN o.branch = $2::text THEN 'branch_account'
      ELSE 'branch_activity'
    END AS balance_scope
  FROM account_openings o
  LEFT JOIN line_rows l ON l.account_id = o.id
  GROUP BY o.id, o.branch, o.opening_balance
),
ledger_rows AS (
  SELECT
    l.*,
    COALESCE(NULLIF(to_jsonb(a)->>'new_code', ''), a.code, '') AS account_code,
    COALESCE(a.name, l.account_id) AS account_name,
    COALESCE(o.opening_balance, 0)::numeric AS opening_balance,
    o.balance_scope,
    COALESCE(o.opening_balance, 0)::numeric +
      SUM(CASE
        WHEN ($2::text IS NULL OR l.branch = $2::text)
          AND ($4::date IS NULL OR l.date::date >= $4::date)
          AND (
            $3::text IS NULL
            OR ($3::text = '__UNSPECIFIED__' AND l.voucher_type = '')
            OR ($3::text <> '__UNSPECIFIED__' AND l.voucher_type = $3::text)
          )
        THEN l.debit - l.credit
        ELSE 0
      END) OVER (
        PARTITION BY l.account_id
        ORDER BY l.date, l.no, l.line_number
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ) AS balance
  FROM line_rows l
  LEFT JOIN accounts a ON a.id = l.account_id
  LEFT JOIN scoped_openings o ON o.id = l.account_id
),
filtered AS MATERIALIZED (
  SELECT *
  FROM ledger_rows l
  WHERE ($1::text IS NULL OR l.account_id = $1)
    AND ($2::text IS NULL OR l.branch = $2)
    AND (
      $3::text IS NULL
      OR ($3::text = '__UNSPECIFIED__' AND l.voucher_type = '')
      OR ($3::text <> '__UNSPECIFIED__' AND l.voucher_type = $3::text)
    )
    AND ($4::date IS NULL OR l.date::date >= $4::date)
    AND ($5::date IS NULL OR l.date::date <= $5::date)
    AND ($6::text IS NULL OR (
      l.description ILIKE '%' || $6 || '%'
      OR l.no ILIKE '%' || $6 || '%'
      OR l.reference_no ILIKE '%' || $6 || '%'
      OR l.account_code ILIKE '%' || $6 || '%'
      OR l.account_name ILIKE '%' || $6 || '%'
    ))
),
summary AS (
  SELECT
    COUNT(*)::int AS total_count,
    COALESCE(SUM(debit), 0)::numeric AS total_debit,
    COALESCE(SUM(credit), 0)::numeric AS total_credit
  FROM filtered
),
page_rows AS (
  SELECT
    journal_id, date, no AS voucher, voucher_type, stored_voucher_type, reference_no,
    finance_source_type, finance_event_type,
    source_id, source_reference, source_related_reference, source_description,
    journal_description, journal_branch AS journal_branch, branch,
    account_id, account_code, account_name, description, cost_center,
    balance_scope,
    debit, credit, balance, opening_balance, created_by, created_at,
    updated_at, approval_history, status, line_number
  FROM filtered
  ORDER BY date, no, line_number
  LIMIT $7 OFFSET $8
),
selected_summary AS (
  SELECT
    o.opening_balance,
    o.balance_scope,
    COALESCE(SUM(l.debit) FILTER (
      WHERE ($2::text IS NULL OR l.branch = $2::text)
        AND ($4::date IS NULL OR l.date::date >= $4::date)
        AND ($5::date IS NULL OR l.date::date <= $5::date)
        AND (
          $3::text IS NULL
          OR ($3::text = '__UNSPECIFIED__' AND l.voucher_type = '')
          OR ($3::text <> '__UNSPECIFIED__' AND l.voucher_type = $3::text)
        )
    ), 0) AS period_debit,
    COALESCE(SUM(l.credit) FILTER (
      WHERE ($2::text IS NULL OR l.branch = $2::text)
        AND ($4::date IS NULL OR l.date::date >= $4::date)
        AND ($5::date IS NULL OR l.date::date <= $5::date)
        AND (
          $3::text IS NULL
          OR ($3::text = '__UNSPECIFIED__' AND l.voucher_type = '')
          OR ($3::text <> '__UNSPECIFIED__' AND l.voucher_type = $3::text)
        )
    ), 0) AS period_credit
  FROM scoped_openings o
  LEFT JOIN line_rows l ON l.account_id = o.id
  WHERE o.id = $1
  GROUP BY o.opening_balance, o.balance_scope
)
SELECT
  summary.total_count,
  summary.total_debit,
  summary.total_credit,
  COALESCE(
    (SELECT jsonb_agg(to_jsonb(page_rows) ORDER BY date, voucher, line_number) FROM page_rows),
    '[]'::jsonb
  ) AS lines,
  (
    SELECT jsonb_build_object(
      'openingBalance', opening_balance,
      'periodDebit', period_debit,
      'periodCredit', period_credit,
      'closingBalance', opening_balance + period_debit - period_credit,
      'balanceScope', balance_scope
    )
    FROM selected_summary
  ) AS selected_account_summary
FROM summary
`;

export async function listGeneralLedgerPage(request: LedgerPageRequest) {
  const [accountResult, voucherTypeResult, unspecifiedTypeResult] = await Promise.all([pool.query(`
    SELECT
      a.*,
      COALESCE(m.debit, 0) AS movement_debit,
      COALESCE(m.credit, 0) AS movement_credit
    FROM accounts a
    LEFT JOIN (
      SELECT
        COALESCE(line.value->>'accountId', line.value->>'account_id', '') AS account_id,
        SUM(COALESCE(NULLIF(line.value->>'debit', '')::numeric, 0)) AS debit,
        SUM(COALESCE(NULLIF(line.value->>'credit', '')::numeric, 0)) AS credit
      FROM journal_entries j
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(j.lines::jsonb) = 'array' THEN j.lines::jsonb ELSE '[]'::jsonb END
      ) AS line(value)
      WHERE j.status = 'Posted'
      GROUP BY 1
    ) m ON m.account_id = a.id
    ORDER BY a.code
  `), pool.query(`
    SELECT COALESCE(NULLIF(BTRIM(voucher_type), ''), '') AS voucher_type,
           COUNT(*)::int AS count
    FROM journal_entries
    WHERE status = 'Posted'
    GROUP BY 1
  `), pool.query(`
    SELECT COUNT(*)::int AS count
    FROM journal_entries j
    WHERE j.status = 'Posted'
      AND COALESCE(NULLIF(BTRIM(j.voucher_type), ''), '') = ''
      AND NOT EXISTS (
        SELECT 1 FROM finance_posting_events f
        WHERE f.journal_id = j.id AND f.status = 'Posted'
      )
      AND NOT EXISTS (
        SELECT 1 FROM opening_balance_lines opening_line
        WHERE opening_line.journal_id = j.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM opening_balance_settlements settlement
        WHERE settlement.journal_id = j.id AND settlement.status = 'Posted'
      )
  `)]);
  const accounts = accountResult.rows.map((account: any) => {
    const movementDebit = numeric(account.movement_debit);
    const movementCredit = numeric(account.movement_credit);
    const closingBalance = round3(
      debitNormalTypes.has(String(account.type))
        ? numeric(account.balance)
        : -numeric(account.balance),
    );
    const openingBalance = round3(closingBalance - movementDebit + movementCredit);
    return {
      ...account,
      opening_balance: openingBalance,
      opening_debit: Math.max(openingBalance, 0),
      opening_credit: Math.max(-openingBalance, 0),
      period_debit: round3(movementDebit),
      period_credit: round3(movementCredit),
      closing_balance: closingBalance,
      closing_debit: Math.max(closingBalance, 0),
      closing_credit: Math.max(-closingBalance, 0),
    };
  });
  const storedVoucherTypes = voucherTypeResult.rows
    .map((row: any) => String(row.voucher_type ?? "").trim())
    .filter(Boolean);
  const voucherTypes = [
    ...SUPPORTED_VOUCHER_TYPES,
    ...[...new Set(storedVoucherTypes)]
      .filter((voucherType) => !SUPPORTED_VOUCHER_TYPES.includes(voucherType))
      .sort((a, b) => a.localeCompare(b)),
  ];
  const unspecifiedVoucherTypeCount = numeric(unspecifiedTypeResult.rows[0]?.count);

  const pageSize = FINANCE_PAGE_SIZE;
  const page = request.page;
  const params = [...ledgerFilters(request), pageSize, (page - 1) * pageSize];
  const result = await pool.query(ledgerSql, params);
  const row = result.rows[0] ?? {};
  const totalCount = numeric(row.total_count);
  const totalPages = Math.ceil(totalCount / pageSize);
  const safePage = Math.min(page, Math.max(totalPages, 1));
  if (safePage !== page) {
    return listGeneralLedgerPage({ ...request, page: safePage });
  }

  const lines: any[] = Array.isArray(row.lines) ? row.lines : [];
  const journalIds = [...new Set(lines.map((line) => String(line.journal_id)).filter(Boolean))];
  const journalResult = journalIds.length
    ? await pool.query(`SELECT id, lines FROM journal_entries WHERE id = ANY($1)`, [journalIds])
    : { rows: [] as any[] };
  const journals = new Map(journalResult.rows.map((journal: any) => [String(journal.id), journal]));
  const accountById = new Map(accounts.map((account: any) => [String(account.id), account]));
  const details = (journal: any) => {
    const source: any[] = Array.isArray(journal?.lines)
      ? journal.lines
      : journal?.lines
        ? JSON.parse(journal.lines)
        : [];
    return source.map((line: any, index: number) => {
      const accountId = String(line.accountId ?? line.account_id ?? "");
      const account: any = accountById.get(accountId);
      return {
        lineNumber: index + 1,
        accountId,
        accountCode: account?.new_code || account?.code || "",
        accountName: account?.name ?? accountId,
        description: line.description || journal.description,
        branch: line.branch ?? journal.branch ?? "",
        costCenter: line.costCenter ?? line.cost_center ?? "",
        debit: numeric(line.debit),
        credit: numeric(line.credit),
      };
    });
  };

  const pageLines = lines.map((line: any) => {
    const journal: any = journals.get(String(line.journal_id));
    const account: any = accountById.get(String(line.account_id));
    return {
      ...line,
      id: `${line.journal_id}:${line.account_id}:${line.line_number}`,
      source_type: line.finance_source_type,
      source_event_type: line.finance_event_type,
      source_id: line.source_id,
      source_reference: line.source_reference,
      source_related_reference: line.source_related_reference,
      source_description: line.source_description,
      stored_voucher_type: line.stored_voucher_type,
      account_new_code: account?.new_code || null,
      account_name: account?.name ?? line.account_name ?? line.account_id,
      debit: numeric(line.debit),
      credit: numeric(line.credit),
      balance: round3(numeric(line.balance)),
      opening_balance: round3(numeric(line.opening_balance)),
      balance_scope: line.balance_scope,
      journal_lines: details(journal),
    };
  });
  const selectedSummary = row.selected_account_summary
    ? {
        openingBalance: round3(numeric(row.selected_account_summary.openingBalance)),
        periodDebit: round3(numeric(row.selected_account_summary.periodDebit)),
        periodCredit: round3(numeric(row.selected_account_summary.periodCredit)),
        closingBalance: round3(numeric(row.selected_account_summary.closingBalance)),
        balanceScope: String(row.selected_account_summary.balanceScope ?? "consolidated"),
      }
    : null;
  return {
    accounts,
    lines: pageLines,
    page,
    pageSize,
    totalCount,
    totalPages,
    totalDebit: round3(numeric(row.total_debit)),
    totalCredit: round3(numeric(row.total_credit)),
    selectedAccountSummary: selectedSummary,
    voucherTypes,
    unspecifiedVoucherTypeCount,
  };
}
