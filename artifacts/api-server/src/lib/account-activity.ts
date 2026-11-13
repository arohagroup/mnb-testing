import { financeVoucherTypeForSource } from "./finance-voucher-type";

const ACCOUNT_TREE_SQL = `
  WITH RECURSIVE account_tree(id, path) AS (
    SELECT a.id, ARRAY[a.id::text]::text[]
    FROM accounts a
    WHERE a.id::text = $1
    UNION ALL
    SELECT child.id, tree.path || child.id::text
    FROM accounts child
    JOIN account_tree tree ON child.parent_id::text = tree.id::text
    WHERE NOT child.id::text = ANY(tree.path)
  )
  SELECT
    a.id::text AS id,
    COALESCE(a.code, '') AS code,
    COALESCE(a.name, '') AS name,
    COALESCE(a.type, '') AS type,
    COALESCE(a.classification, '') AS classification,
    COALESCE(a.branch, '') AS branch,
    COALESCE(a.balance, 0)::numeric AS balance,
    COALESCE(a.is_group_account, false) AS is_group_account
  FROM account_tree tree
  JOIN accounts a ON a.id = tree.id
  ORDER BY a.code, a.id
`;

const ACTIVITY_SQL = `
  WITH posted_lines AS MATERIALIZED (
    SELECT
      j.id::text AS journal_id,
      COALESCE(j.date::text, '') AS date,
      COALESCE(j.no, '') AS voucher,
      COALESCE(j.voucher_type, '') AS stored_voucher_type,
      COALESCE(j.reference_no, '') AS reference_no,
      COALESCE(j.description, '') AS journal_description,
      COALESCE(j.branch, '') AS journal_branch,
      line.ordinality::int AS line_number,
      COALESCE(line.value->>'accountId', line.value->>'account_id', '') AS account_id,
      COALESCE(a.code, '') AS account_code,
      COALESCE(a.name, '') AS account_name,
      COALESCE(NULLIF(line.value->>'description', ''), j.description, '') AS description,
      COALESCE(NULLIF(line.value->>'branch', ''), j.branch, '') AS branch,
      COALESCE(line.value->>'division', '') AS division,
      COALESCE(line.value->>'costCenter', line.value->>'cost_center', '') AS cost_center,
      COALESCE(NULLIF(line.value->>'debit', '')::numeric, 0)::numeric AS debit,
      COALESCE(NULLIF(line.value->>'credit', '')::numeric, 0)::numeric AS credit,
      COALESCE(auto_source.source_type, '') AS source_type,
      COALESCE(auto_source.event_type, '') AS source_event_type,
      auto_source.source_id,
      auto_source.posting_event_id,
      COALESCE(auto_source.source_payload, '{}'::jsonb) AS source_payload,
      COALESCE(auto_source.method_type, '') AS method_type
    FROM journal_entries j
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(j.lines::jsonb) = 'array' THEN j.lines::jsonb
        ELSE '[]'::jsonb
      END
    ) WITH ORDINALITY AS line(value, ordinality)
    JOIN accounts a
      ON a.id::text = COALESCE(line.value->>'accountId', line.value->>'account_id', '')
    LEFT JOIN LATERAL (
      SELECT source_type, event_type, source_payload, method_type, source_id, posting_event_id
      FROM (
        SELECT
          f.source_type,
          f.event_type,
          f.source_payload,
          COALESCE(
            NULLIF(f.source_payload->>'methodType', ''),
            payment_method.type,
            NULLIF(f.source_payload->>'method', ''),
            NULLIF(f.source_payload->>'paymentMethodName', ''),
            ''
          ) AS method_type,
          f.source_id::text AS source_id,
          f.id::text AS posting_event_id,
          1 AS priority,
          f.updated_at AS linked_at
        FROM finance_posting_events f
        LEFT JOIN payment_methods payment_method
          ON payment_method.id = COALESCE(f.source_payload->>'paymentMethodId', f.source_payload->>'payment_method_id')
        WHERE f.journal_id = j.id AND f.status = 'Posted'
        UNION ALL
        SELECT
          'opening_balance', 'approved', '{}'::jsonb, NULL::text,
          opening_line.id::text, NULL::text, 2, NULL::timestamptz
        FROM opening_balance_lines opening_line
        WHERE opening_line.journal_id = j.id
        UNION ALL
        SELECT
          'opening_balance_settlement',
          'settled',
          jsonb_build_object('batchKind', batch.kind),
          NULL::text,
          settlement.id::text,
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
    WHERE j.status = 'Posted'
      AND COALESCE(line.value->>'accountId', line.value->>'account_id', '') = ANY($1::text[])
  ),
  running_lines AS (
    SELECT
      posted_lines.*,
      SUM(debit - credit) OVER (
        ORDER BY date, voucher, journal_id, line_number
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      )::numeric AS cumulative_movement
    FROM posted_lines
  ),
  filtered_lines AS (
    SELECT *
    FROM running_lines
    WHERE ($4::date IS NULL OR date::date >= $4::date)
      AND ($5::date IS NULL OR date::date <= $5::date)
      AND (NULLIF($6::text, '') IS NULL OR branch = $6::text)
      AND (NULLIF($7::text, '') IS NULL OR source_type || ':' || source_event_type = $7::text)
      AND (
        NULLIF($8::text, '') IS NULL
        OR CONCAT_WS(
          ' ', voucher, journal_id, line_number::text, reference_no,
          journal_description, description, branch, account_code, account_name,
          source_id, posting_event_id, source_type, source_event_type
        ) ILIKE '%' || $8::text || '%'
      )
  ),
  totals AS (
    SELECT
      COUNT(*)::int AS total_count,
      COALESCE(SUM(debit), 0)::numeric AS total_debit,
      COALESCE(SUM(credit), 0)::numeric AS total_credit
    FROM posted_lines
  ),
  filtered_totals AS (
    SELECT COUNT(*)::int AS total_count FROM filtered_lines
  ),
  filter_options AS (
    SELECT
      COALESCE(
        jsonb_agg(DISTINCT branch ORDER BY branch) FILTER (WHERE branch <> ''),
        '[]'::jsonb
      ) AS available_branches,
      COALESCE(
        jsonb_agg(DISTINCT source_type || ':' || source_event_type ORDER BY source_type || ':' || source_event_type)
          FILTER (WHERE source_type <> '' AND source_event_type <> ''),
        '[]'::jsonb
      ) AS available_sources
    FROM posted_lines
  ),
  page_rows AS (
    SELECT * FROM filtered_lines
    ORDER BY date, voucher, journal_id, line_number
    LIMIT $2 OFFSET $3
  )
  SELECT
    filtered_totals.total_count,
    totals.total_debit,
    totals.total_credit,
    filter_options.available_branches,
    filter_options.available_sources,
    COALESCE(
      (
        SELECT jsonb_agg(
          to_jsonb(page_rows)
          ORDER BY page_rows.date, page_rows.voucher, page_rows.journal_id, page_rows.line_number
        )
        FROM page_rows
      ),
      '[]'::jsonb
    ) AS lines
  FROM totals
  CROSS JOIN filtered_totals
  CROSS JOIN filter_options
`;

export const ACCOUNT_ACTIVITY_PAGE_SIZE = 25;

type Queryable = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
};

const numeric = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const debitNormalTypes = new Set(["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"]);

function normalizedPayload(value: unknown) {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" ? value : {};
}

function pageLines(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export interface AccountActivityFilters {
  dateFrom?: string;
  dateTo?: string;
  branch?: string;
  sourceType?: string;
  search?: string;
}

export async function listAccountActivity(
  client: Queryable,
  accountId: string,
  requestedPage: number,
  filters: AccountActivityFilters = {},
) {
  const accountResult = await client.query(ACCOUNT_TREE_SQL, [accountId]);
  const accountRows = accountResult.rows;
  const root = accountRows.find((account) => String(account.id) === accountId);
  if (!root) return null;

  const accountIds = accountRows.map((account) => String(account.id));
  const closingBalance = round3(accountRows.reduce((sum, account) => sum + numeric(account.balance), 0));
  const normalSideSign = debitNormalTypes.has(String(root.type)) ? 1 : -1;
  const offsetFor = (page: number) => Math.max(0, page - 1) * ACCOUNT_ACTIVITY_PAGE_SIZE;

  const readPage = (page: number) => client.query(ACTIVITY_SQL, [
    accountIds,
    ACCOUNT_ACTIVITY_PAGE_SIZE,
    offsetFor(page),
    filters.dateFrom || null,
    filters.dateTo || null,
    filters.branch || null,
    filters.sourceType || null,
    filters.search?.trim() || null,
  ]);
  let page = Math.max(1, requestedPage);
  let result = await readPage(page);
  let summary = result.rows[0] ?? {};
  const totalCount = Math.max(0, Math.trunc(numeric(summary.total_count)));
  const totalPages = Math.ceil(totalCount / ACCOUNT_ACTIVITY_PAGE_SIZE);
  const safePage = Math.min(page, Math.max(totalPages, 1));
  if (safePage !== page) {
    page = safePage;
    result = await readPage(page);
    summary = result.rows[0] ?? {};
  }

  const totalDebit = round3(numeric(summary.total_debit));
  const totalCredit = round3(numeric(summary.total_credit));
  const openingBalance = round3(closingBalance - normalSideSign * (totalDebit - totalCredit));
  const lines = pageLines(summary.lines).map((line) => {
    const sourceType = String(line.source_type ?? "");
    const sourceEventType = String(line.source_event_type ?? "");
    const payload = normalizedPayload(line.source_payload) as Record<string, unknown>;
    let voucherType = String(line.stored_voucher_type ?? "");
    if (sourceType === "opening_balance_settlement") {
      const batchKind = String(payload.batchKind ?? "");
      voucherType = batchKind === "vendor" ? "PV" : batchKind === "customer" ? "RV" : voucherType;
    } else if (sourceType && sourceEventType) {
      voucherType = financeVoucherTypeForSource(sourceType, sourceEventType, {
        ...payload,
        methodType: line.method_type || payload.methodType || payload.paymentMethodType,
      });
    }
    return {
      id: `${line.journal_id}:${line.line_number}`,
      journalId: String(line.journal_id ?? ""),
      date: String(line.date ?? ""),
      voucher: String(line.voucher ?? ""),
      voucherType: voucherType || "JV",
      sourceType,
      sourceEventType,
      sourceId: line.source_id == null ? null : String(line.source_id),
      postingEventId: line.posting_event_id == null ? null : String(line.posting_event_id),
      referenceNo: String(line.reference_no ?? ""),
      journalDescription: String(line.journal_description ?? ""),
      description: String(line.description ?? ""),
      branch: String(line.branch ?? line.journal_branch ?? ""),
      accountId: String(line.account_id ?? ""),
      accountCode: String(line.account_code ?? ""),
      accountName: String(line.account_name ?? ""),
      division: String(line.division ?? ""),
      costCenter: String(line.cost_center ?? ""),
      debit: round3(numeric(line.debit)),
      credit: round3(numeric(line.credit)),
      balance: round3(openingBalance + normalSideSign * numeric(line.cumulative_movement)),
    };
  });

  return {
    account: {
      id: String(root.id),
      code: String(root.code ?? ""),
      name: String(root.name ?? ""),
      type: String(root.type ?? ""),
      classification: String(root.classification ?? ""),
      branch: String(root.branch ?? ""),
      isGroupAccount: Boolean(root.is_group_account) || accountRows.length > 1,
    },
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance,
    page,
    pageSize: ACCOUNT_ACTIVITY_PAGE_SIZE,
    totalCount,
    totalPages,
    availableBranches: pageLines(summary.available_branches).map(String),
    availableSources: pageLines(summary.available_sources).map(String),
    lines,
  };
}
