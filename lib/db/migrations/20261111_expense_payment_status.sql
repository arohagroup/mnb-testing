-- Keep payment state separate from the expense approval state and retain the
-- exact payment destination and audit details for future finance review.
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS payment_status TEXT,
  ADD COLUMN IF NOT EXISTS payment_account_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_bank_account_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_date TEXT,
  ADD COLUMN IF NOT EXISTS payment_reference TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_by_id TEXT,
  ADD COLUMN IF NOT EXISTS paid_by TEXT;

ALTER TABLE expenses ALTER COLUMN payment_status SET DEFAULT 'Unpaid';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'expenses_payment_status_check'
      AND conrelid = 'expenses'::regclass
  ) THEN
    ALTER TABLE expenses
      ADD CONSTRAINT expenses_payment_status_check
      CHECK (payment_status IS NULL OR payment_status IN ('Paid', 'Unpaid'));
  END IF;
END $$;
