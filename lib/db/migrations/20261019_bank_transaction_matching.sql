-- Additive: lets a reconciled bank transaction record which recorded
-- transaction it actually corresponds to, instead of only flipping a flag.
ALTER TABLE bank_transactions
  ADD COLUMN IF NOT EXISTS matched_source_type TEXT,
  ADD COLUMN IF NOT EXISTS matched_source_id TEXT;
