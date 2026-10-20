-- Additive append-only inventory stock ledger, mirroring the finance_posting_events
-- idempotency/review-queue pattern. There is no item master yet (items are matched
-- by normalized name+branch), so unmatched or ambiguous lines land in NeedsReview
-- instead of silently guessing a stock change.
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  line_no INTEGER NOT NULL DEFAULT 0,
  item_name TEXT NOT NULL,
  branch TEXT NOT NULL,
  quantity NUMERIC(14,3) NOT NULL,
  unit TEXT,
  unit_cost NUMERIC(14,3),
  inventory_item_id TEXT REFERENCES inventory_items(id),
  status TEXT NOT NULL DEFAULT 'NeedsReview'
    CHECK (status IN ('Posted', 'NeedsReview')),
  reason TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inventory_transactions_source_line_unique
    UNIQUE (source_type, source_id, event_type, line_no)
);
CREATE INDEX IF NOT EXISTS inventory_transactions_status_idx
  ON inventory_transactions(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS inventory_transactions_item_idx
  ON inventory_transactions(inventory_item_id);
