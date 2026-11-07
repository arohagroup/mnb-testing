-- Menu VAT treatment is selected per menu item.
-- Existing items remain unclassified so staff can choose the correct treatment
-- before selling them; no historical order or tax snapshot is changed.
ALTER TABLE menu_items
  ADD COLUMN IF NOT EXISTS vat_treatment text;

-- Remove the retired category-level overrides (including the legacy excise
-- override). New POS sales use the menu item's selected VAT treatment.
UPDATE tax_settings
SET data = '{}'::jsonb
WHERE section = 'categories';
