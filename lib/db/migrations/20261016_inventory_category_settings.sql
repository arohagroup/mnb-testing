-- Additive migration only. Existing inventory item categories are not modified.
CREATE TABLE IF NOT EXISTS inventory_category_settings (
  category_key TEXT PRIMARY KEY,
  category_name TEXT NOT NULL,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
