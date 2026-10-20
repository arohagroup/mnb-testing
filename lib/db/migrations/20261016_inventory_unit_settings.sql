-- Additive migration only. Existing inventory item units are not modified.
CREATE TABLE IF NOT EXISTS inventory_unit_settings (
  unit_key TEXT PRIMARY KEY,
  unit_name TEXT NOT NULL,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
