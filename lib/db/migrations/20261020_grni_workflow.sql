-- Existing receipts/invoices remain legacy. Only new creates explicitly opt in.
ALTER TABLE goods_receiving
  ADD COLUMN IF NOT EXISTS grni_flow BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE purchase_entries
  ADD COLUMN IF NOT EXISTS grni_flow BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS goods_receipt_id INTEGER REFERENCES goods_receiving(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS matched_receipt_value NUMERIC(18,3),
  ADD COLUMN IF NOT EXISTS branch TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS purchase_entries_goods_receipt_unique
  ON purchase_entries(goods_receipt_id) WHERE goods_receipt_id IS NOT NULL;
