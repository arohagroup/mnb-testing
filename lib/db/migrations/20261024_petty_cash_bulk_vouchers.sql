-- Add bulk petty-cash details without rewriting or inferring legacy vouchers.
ALTER TABLE petty_cash_vouchers
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'BHD',
  ADD COLUMN IF NOT EXISTS reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS petty_cash_account_id text,
  ADD COLUMN IF NOT EXISTS narration text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS net_amount numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_amount numeric(14,3) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS petty_cash_voucher_lines (
  id text PRIMARY KEY,
  voucher_id text NOT NULL REFERENCES petty_cash_vouchers(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  date text NOT NULL,
  expense_account_id text NOT NULL,
  description text NOT NULL,
  reference text NOT NULL DEFAULT '',
  outlet text NOT NULL DEFAULT '',
  vat_code text NOT NULL,
  vat_rate numeric(7,3) NOT NULL DEFAULT 0,
  amount numeric(14,3) NOT NULL,
  vat_amount numeric(14,3) NOT NULL DEFAULT 0,
  total numeric(14,3) NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (voucher_id, line_no)
);

CREATE INDEX IF NOT EXISTS petty_cash_voucher_lines_voucher_idx
  ON petty_cash_voucher_lines (voucher_id, line_no);
