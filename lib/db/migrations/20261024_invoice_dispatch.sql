-- Additive invoice-to-stock support. Existing invoice lines stay unlinked and
-- no existing stock or finance records are changed or backfilled.
ALTER TABLE invoice_lines
  ADD COLUMN IF NOT EXISTS inventory_item_id text REFERENCES inventory_items(id);

CREATE INDEX IF NOT EXISTS invoice_lines_inventory_item_idx
  ON invoice_lines(inventory_item_id);

CREATE TABLE IF NOT EXISTS invoice_dispatches (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  invoice_id text NOT NULL REFERENCES back_office_invoices(id),
  branch text NOT NULL,
  date date NOT NULL,
  total_cost numeric(12,3) NOT NULL CHECK(total_cost > 0),
  status text NOT NULL DEFAULT 'Posted' CHECK(status = 'Posted'),
  created_by text NOT NULL DEFAULT 'system',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS invoice_dispatches_invoice_idx
  ON invoice_dispatches(invoice_id,date,created_at);

CREATE TABLE IF NOT EXISTS invoice_dispatch_lines (
  id text PRIMARY KEY,
  dispatch_id text NOT NULL REFERENCES invoice_dispatches(id) ON DELETE CASCADE,
  invoice_line_id integer NOT NULL REFERENCES invoice_lines(id),
  inventory_item_id text NOT NULL REFERENCES inventory_items(id),
  quantity numeric(12,3) NOT NULL CHECK(quantity > 0),
  unit text NOT NULL,
  unit_cost numeric(12,3) NOT NULL CHECK(unit_cost > 0),
  total_cost numeric(12,3) NOT NULL CHECK(total_cost > 0),
  UNIQUE(dispatch_id,invoice_line_id)
);

CREATE INDEX IF NOT EXISTS invoice_dispatch_lines_invoice_line_idx
  ON invoice_dispatch_lines(invoice_line_id);
