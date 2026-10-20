-- Additive only. Do not rewrite historical purchases, payments, inventory or journals.
CREATE SEQUENCE IF NOT EXISTS purchase_return_numbers;
CREATE TABLE IF NOT EXISTS purchase_returns (
  id TEXT PRIMARY KEY,
  no TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  source_invoice_id INTEGER NOT NULL REFERENCES purchase_entries(id),
  source_invoice_no TEXT NOT NULL,
  purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id),
  purchase_order_no TEXT NOT NULL,
  receipt_return_id INTEGER REFERENCES goods_receiving_returns(id),
  vendor_id TEXT,
  vendor_name TEXT NOT NULL,
  branch TEXT NOT NULL,
  item TEXT NOT NULL,
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,3) NOT NULL CHECK (unit_price >= 0),
  vat_rate NUMERIC(12,3) NOT NULL CHECK (vat_rate >= 0),
  net_amount NUMERIC(12,3) NOT NULL CHECK (net_amount >= 0),
  vat_amount NUMERIC(12,3) NOT NULL CHECK (vat_amount >= 0),
  total NUMERIC(12,3) NOT NULL CHECK (total >= 0 AND total = net_amount + vat_amount),
  reason TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Confirmed','Cancelled')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_by TEXT NOT NULL DEFAULT '',
  confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS purchase_returns_invoice_idx ON purchase_returns(source_invoice_id);
CREATE INDEX IF NOT EXISTS purchase_returns_order_idx ON purchase_returns(purchase_order_id);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_returns_goods_note_once_idx
  ON purchase_returns(receipt_return_id)
  WHERE status='Confirmed' AND receipt_return_id IS NOT NULL;

-- Confirmed credits depend on immutable financial source facts. No existing row is changed.
CREATE OR REPLACE FUNCTION public.guard_purchase_credit_source() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='purchase_orders' THEN
    IF EXISTS (SELECT 1 FROM purchase_returns WHERE purchase_order_id=OLD.id AND status='Confirmed')
       AND ROW(NEW.no,NEW.date,NEW.vendor_id,NEW.vendor_name,NEW.branch,NEW.total,NEW.status)
           IS DISTINCT FROM ROW(OLD.no,OLD.date,OLD.vendor_id,OLD.vendor_name,OLD.branch,OLD.total,OLD.status) THEN
      RAISE EXCEPTION 'This LPO has confirmed supplier credits; its financial source fields are immutable.';
    END IF;
  ELSIF TG_TABLE_NAME='purchase_entries' THEN
    IF EXISTS (SELECT 1 FROM purchase_returns WHERE source_invoice_id=OLD.id AND status='Confirmed')
       AND (ROW(NEW.no,NEW.date,NEW.vendor,NEW.invoice_no,NEW.item,NEW.category,NEW.quantity,NEW.unit_price,NEW.vat,NEW.total)
            IS DISTINCT FROM ROW(OLD.no,OLD.date,OLD.vendor,OLD.invoice_no,OLD.item,OLD.category,OLD.quantity,OLD.unit_price,OLD.vat,OLD.total)
            OR NEW.status NOT IN ('Received','Paid')) THEN
      RAISE EXCEPTION 'This invoice has confirmed supplier credits; its financial source fields are immutable.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS purchase_credit_order_guard ON purchase_orders;
CREATE TRIGGER purchase_credit_order_guard BEFORE UPDATE ON purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_credit_source();
DROP TRIGGER IF EXISTS purchase_credit_invoice_guard ON purchase_entries;
CREATE TRIGGER purchase_credit_invoice_guard BEFORE UPDATE ON purchase_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_credit_source();

CREATE OR REPLACE FUNCTION public.guard_purchase_credit_order_line() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE old_parent TEXT; new_parent TEXT;
BEGIN
  IF TG_OP<>'INSERT' THEN old_parent := OLD.po_id; END IF;
  IF TG_OP<>'DELETE' THEN new_parent := NEW.po_id; END IF;
  PERFORM id FROM purchase_orders WHERE id IN (old_parent,new_parent) ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM purchase_returns WHERE purchase_order_id IN (old_parent,new_parent) AND status='Confirmed') THEN
    RAISE EXCEPTION 'This LPO has confirmed supplier credits; its lines are immutable.';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DROP TRIGGER IF EXISTS purchase_credit_line_guard ON purchase_order_lines;
CREATE TRIGGER purchase_credit_line_guard BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_lines
  FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_credit_order_line();
