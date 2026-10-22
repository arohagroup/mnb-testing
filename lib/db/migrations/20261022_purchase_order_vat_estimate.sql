-- Estimates only: do not change legacy goods values or create ledger entries.
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS vat_rate numeric(7,3);
