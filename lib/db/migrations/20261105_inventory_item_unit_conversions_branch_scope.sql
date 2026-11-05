BEGIN;

ALTER TABLE inventory_item_unit_conversions
  ADD COLUMN branch_key TEXT NOT NULL DEFAULT '',
  ADD COLUMN branch_name TEXT NOT NULL DEFAULT '';

ALTER TABLE inventory_item_unit_conversions
  ALTER COLUMN branch_key DROP DEFAULT,
  ALTER COLUMN branch_name DROP DEFAULT,
  DROP CONSTRAINT IF EXISTS inventory_item_unit_conversions_unique,
  ADD CONSTRAINT inventory_item_unit_conversions_branch_required
    CHECK (length(btrim(branch_key)) > 0),
  ADD CONSTRAINT inventory_item_unit_conversions_unique
    UNIQUE (item_key, inventory_unit_key, receiving_unit_key, branch_key);

COMMIT;
