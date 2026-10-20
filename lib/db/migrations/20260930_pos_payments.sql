-- External Neon production migration: record POS tenders and cash-closing snapshots.
-- Apply with scripts/apply-pos-payments-production.mjs after confirming the target.
CREATE TABLE IF NOT EXISTS order_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_method_id TEXT NOT NULL,
  method_type TEXT NOT NULL,
  method_name TEXT NOT NULL,
  amount NUMERIC(10,3) NOT NULL CHECK (amount > 0),
  tendered_amount NUMERIC(10,3) NOT NULL CHECK (tendered_amount >= 0),
  change_amount NUMERIC(10,3) NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
  reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS order_payments_order_id_idx
  ON order_payments(order_id);

ALTER TABLE cash_closings
  ADD COLUMN IF NOT EXISTS payment_totals_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE cash_closings
  ADD COLUMN IF NOT EXISTS declared_payment_totals JSONB NOT NULL DEFAULT '[]'::jsonb;