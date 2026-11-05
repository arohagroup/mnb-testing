-- Item-specific package-to-stock-unit factors. Existing stock and receipts remain unchanged.
CREATE TABLE IF NOT EXISTS inventory_item_unit_conversions (
  id TEXT PRIMARY KEY,
  item_key TEXT NOT NULL,
  item_name TEXT NOT NULL,
  inventory_unit_key TEXT NOT NULL,
  inventory_unit TEXT NOT NULL,
  receiving_unit_key TEXT NOT NULL,
  receiving_unit TEXT NOT NULL,
  factor NUMERIC(14, 6) NOT NULL CHECK (factor > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inventory_item_unit_conversions_unique
    UNIQUE (item_key, inventory_unit_key, receiving_unit_key)
);

CREATE INDEX IF NOT EXISTS inventory_item_unit_conversions_lookup
  ON inventory_item_unit_conversions (item_key, inventory_unit_key, receiving_unit_key)
  WHERE is_active = TRUE;
