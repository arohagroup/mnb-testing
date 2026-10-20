-- Additive table for supplier returns linked to a posted goods receipt.
-- Return notes are records only; this table does not alter inventory balances.
CREATE TABLE IF NOT EXISTS goods_receiving_returns (
  id SERIAL PRIMARY KEY,
  no TEXT NOT NULL UNIQUE,
  source_grn_id INTEGER NOT NULL REFERENCES goods_receiving(id) ON DELETE RESTRICT,
  source_grn_no TEXT NOT NULL,
  date TEXT NOT NULL,
  vendor TEXT NOT NULL,
  branch TEXT NOT NULL,
  reason TEXT NOT NULL,
  remarks TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Recorded',
  lines JSONB NOT NULL,
  total_value NUMERIC(14, 3) NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS goods_receiving_returns_source_grn_id_idx
  ON goods_receiving_returns (source_grn_id);

CREATE INDEX IF NOT EXISTS goods_receiving_returns_date_idx
  ON goods_receiving_returns (date DESC, id DESC);
