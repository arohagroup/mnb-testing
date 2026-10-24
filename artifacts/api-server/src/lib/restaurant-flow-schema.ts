import type { FinancePostingClient } from "./finance-posting";

export async function ensureRestaurantFlowSchema(client: FinancePostingClient) {
  await client.query(`ALTER TABLE vendor_payments ADD COLUMN IF NOT EXISTS purchase_invoice_id integer REFERENCES purchase_entries(id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS vendor_payments_invoice_idx ON vendor_payments(purchase_invoice_id)`);
  await client.query(`CREATE TABLE IF NOT EXISTS qr_order_requests (
    id text PRIMARY KEY, table_id text NOT NULL REFERENCES restaurant_tables(id),
    table_number text NOT NULL, branch text NOT NULL, items jsonb NOT NULL,
    total numeric(12,3) NOT NULL CHECK(total>=0),
    status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','CheckedOut','Rejected')),
    order_id text REFERENCES orders(id), created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  await client.query(`CREATE INDEX IF NOT EXISTS qr_order_requests_branch_status ON qr_order_requests(branch,status,created_at)`);
  await client.query(`ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS credited_amount numeric(12,3);
    ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS refundable_amount numeric(12,3);
    ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS credit_account_id text`);
  await client.query(`CREATE TABLE IF NOT EXISTS sales_return_refunds (
    id text PRIMARY KEY, return_id text NOT NULL REFERENCES sales_returns(id),
    amount numeric(12,3) NOT NULL CHECK(amount>0), payment_method_id text NOT NULL,
    reference text NOT NULL DEFAULT '', date date NOT NULL, journal_id text NOT NULL,
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  )`);
  // Additive only: existing invoice lines remain unlinked and no stock/ledger
  // movement is created until a user dispatches a newly linked invoice line.
  await client.query(`ALTER TABLE invoice_lines
    ADD COLUMN IF NOT EXISTS inventory_item_id text REFERENCES inventory_items(id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS invoice_lines_inventory_item_idx
    ON invoice_lines(inventory_item_id)`);
  await client.query(`CREATE TABLE IF NOT EXISTS invoice_dispatches (
    id text PRIMARY KEY,
    idempotency_key text NOT NULL UNIQUE,
    invoice_id text NOT NULL REFERENCES back_office_invoices(id),
    branch text NOT NULL,
    date date NOT NULL,
    total_cost numeric(12,3) NOT NULL CHECK(total_cost > 0),
    status text NOT NULL DEFAULT 'Posted' CHECK(status = 'Posted'),
    created_by text NOT NULL DEFAULT 'system',
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
  await client.query(`CREATE INDEX IF NOT EXISTS invoice_dispatches_invoice_idx
    ON invoice_dispatches(invoice_id,date,created_at)`);
  await client.query(`CREATE TABLE IF NOT EXISTS invoice_dispatch_lines (
    id text PRIMARY KEY,
    dispatch_id text NOT NULL REFERENCES invoice_dispatches(id) ON DELETE CASCADE,
    invoice_line_id integer NOT NULL REFERENCES invoice_lines(id),
    inventory_item_id text NOT NULL REFERENCES inventory_items(id),
    quantity numeric(12,3) NOT NULL CHECK(quantity > 0),
    unit text NOT NULL,
    unit_cost numeric(12,3) NOT NULL CHECK(unit_cost > 0),
    total_cost numeric(12,3) NOT NULL CHECK(total_cost > 0),
    UNIQUE(dispatch_id,invoice_line_id)
  )`);
  await client.query(`CREATE INDEX IF NOT EXISTS invoice_dispatch_lines_invoice_line_idx
    ON invoice_dispatch_lines(invoice_line_id)`);
}
