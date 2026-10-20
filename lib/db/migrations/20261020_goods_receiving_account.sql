-- Store an optional chart-of-accounts reference on each goods receipt.
-- Existing GRNs remain unchanged and have a NULL account_id.
ALTER TABLE goods_receiving
  ADD COLUMN IF NOT EXISTS account_id TEXT
  REFERENCES accounts(id) ON DELETE SET NULL;
