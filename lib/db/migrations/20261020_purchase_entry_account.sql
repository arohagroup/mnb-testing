-- Store an optional Chart of Accounts reference on supplier invoice entries.
-- Existing invoices remain unchanged and have a NULL account_id.
ALTER TABLE purchase_entries
  ADD COLUMN IF NOT EXISTS account_id TEXT
  REFERENCES accounts(id) ON DELETE SET NULL;
