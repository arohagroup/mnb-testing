-- Bank statements are reconciled against posted ledger lines; matching never
-- creates or changes a journal entry. Currency is intentionally BHD-only.

CREATE UNIQUE INDEX IF NOT EXISTS bank_accounts_code_lower_unique
  ON bank_accounts (lower(code));

CREATE TABLE IF NOT EXISTS bank_reconciliation_sessions (
  id text PRIMARY KEY,
  no text NOT NULL UNIQUE,
  bank_account_id text NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
  ledger_account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  ledger_account_code_snapshot text NOT NULL,
  ledger_account_name_snapshot text NOT NULL,
  branch text NOT NULL,
  period_from date NOT NULL,
  period_to date NOT NULL,
  statement_opening_balance numeric(14,3) NOT NULL,
  statement_closing_balance numeric(14,3) NOT NULL,
  status text NOT NULL DEFAULT 'In Progress'
    CHECK (status IN ('In Progress', 'Reconciled')),
  created_by_id text NOT NULL,
  created_by text NOT NULL,
  completed_by_id text,
  completed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (period_from <= period_to)
);

CREATE INDEX IF NOT EXISTS bank_reconciliation_sessions_account_period_idx
  ON bank_reconciliation_sessions (bank_account_id, period_from, period_to);
CREATE INDEX IF NOT EXISTS bank_reconciliation_sessions_branch_status_idx
  ON bank_reconciliation_sessions (branch, status);

CREATE TABLE IF NOT EXISTS bank_reconciliation_statement_lines (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES bank_reconciliation_sessions(id) ON DELETE RESTRICT,
  line_no integer NOT NULL,
  transaction_number text NOT NULL DEFAULT '',
  reference text NOT NULL DEFAULT '',
  date date NOT NULL,
  description text NOT NULL,
  payee text NOT NULL DEFAULT '',
  debit numeric(14,3) NOT NULL DEFAULT 0,
  credit numeric(14,3) NOT NULL DEFAULT 0,
  cheque_number text NOT NULL DEFAULT '',
  cheque_bank text NOT NULL DEFAULT '',
  created_by_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, line_no),
  CHECK (debit >= 0 AND credit >= 0 AND NOT (debit > 0 AND credit > 0)),
  CHECK (debit > 0 OR credit > 0)
);

CREATE INDEX IF NOT EXISTS bank_reconciliation_statement_lines_date_idx
  ON bank_reconciliation_statement_lines (session_id, date);

CREATE TABLE IF NOT EXISTS bank_reconciliation_matches (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES bank_reconciliation_sessions(id) ON DELETE RESTRICT,
  statement_line_id text NOT NULL REFERENCES bank_reconciliation_statement_lines(id) ON DELETE RESTRICT,
  journal_entry_id text NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
  journal_line_index integer NOT NULL CHECK (journal_line_index >= 0),
  matched_by_id text NOT NULL,
  matched_by text NOT NULL,
  matched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, statement_line_id),
  UNIQUE (journal_entry_id, journal_line_index)
);

CREATE INDEX IF NOT EXISTS bank_reconciliation_matches_session_idx
  ON bank_reconciliation_matches (session_id);
