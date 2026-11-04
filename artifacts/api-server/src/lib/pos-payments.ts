import { pool } from "@workspace/db";

export interface PaymentMethodRecord {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
}

export interface PaymentAllocationInput {
  paymentMethodId: string;
  amount: number;
  tenderedAmount?: number;
  reference?: string;
}

export interface NormalizedPaymentAllocation {
  paymentMethodId: string;
  methodType: string;
  methodName: string;
  amount: number;
  tenderedAmount: number;
  changeAmount: number;
  reference: string | null;
}

export type PaymentAllocationResult =
  | { valid: true; payments: NormalizedPaymentAllocation[] }
  | { valid: false; error: string };

function toMilliBhd(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const milli = Math.round(parsed * 1000);
  return Math.abs(parsed * 1000 - milli) < 0.00001 ? milli : null;
}

export function validatePaymentAllocations(
  mode: "single" | "mixed",
  amountDue: number,
  inputs: PaymentAllocationInput[],
  configuredMethods: PaymentMethodRecord[],
): PaymentAllocationResult {
  const dueMilli = toMilliBhd(amountDue);
  if (dueMilli == null || dueMilli <= 0) {
    return { valid: false, error: "The order total must be greater than zero and use BHD precision." };
  }
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return { valid: false, error: "Add at least one payment method." };
  }
  if (mode === "single" && inputs.length !== 1) {
    return { valid: false, error: "Choose one method or use Mixed for multiple tenders." };
  }
  if (mode === "mixed" && inputs.length < 2) {
    return { valid: false, error: "Mixed payment requires at least two tender lines." };
  }

  const methodsById = new Map(configuredMethods.filter(method => method.enabled).map(method => [method.id, method]));
  const normalized: NormalizedPaymentAllocation[] = [];
  let allocatedTotal = 0;

  for (const input of inputs) {
    const method = methodsById.get(input.paymentMethodId);
    if (!method) return { valid: false, error: "One of the selected payment methods is unavailable." };

    const amountMilli = toMilliBhd(input.amount);
    if (amountMilli == null || amountMilli <= 0) {
      return { valid: false, error: "Each payment amount must be greater than zero and use BHD precision." };
    }
    allocatedTotal += amountMilli;

    const reference = input.reference?.trim() || null;
    if (reference && reference.length > 120) {
      return { valid: false, error: "Payment references must be 120 characters or fewer." };
    }
    if (method.type === "voucher" && !reference) {
      return { valid: false, error: `Enter a voucher reference for ${method.name}.` };
    }

    let tenderedMilli = amountMilli;
    let changeMilli = 0;
    if (method.type === "cash") {
      tenderedMilli = toMilliBhd(input.tenderedAmount) ?? -1;
      if (tenderedMilli < amountMilli) {
        return { valid: false, error: "Cash tendered must cover the cash payment amount." };
      }
      changeMilli = tenderedMilli - amountMilli;
    } else if (input.tenderedAmount !== undefined) {
      const suppliedTenderMilli = toMilliBhd(input.tenderedAmount);
      if (suppliedTenderMilli == null || suppliedTenderMilli !== amountMilli) {
        return { valid: false, error: `${method.name} tender must match its allocated amount.` };
      }
    }

    normalized.push({
      paymentMethodId: method.id,
      methodType: method.type,
      methodName: method.name,
      amount: amountMilli / 1000,
      tenderedAmount: tenderedMilli / 1000,
      changeAmount: changeMilli / 1000,
      reference,
    });
  }

  if (allocatedTotal !== dueMilli) {
    return { valid: false, error: "Payment amounts must add up exactly to the order total." };
  }

  return { valid: true, payments: normalized };
}

export async function ensurePosPaymentSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_payments (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      payment_method_id TEXT NOT NULL,
      method_type TEXT NOT NULL,
      method_name TEXT NOT NULL,
      amount NUMERIC(10,3) NOT NULL CHECK (amount > 0),
      tendered_amount NUMERIC(10,3) NOT NULL CHECK (tendered_amount >= 0),
      change_amount NUMERIC(10,3) NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
      reference TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS order_payments_order_id_idx ON order_payments(order_id)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_closings (
      id TEXT PRIMARY KEY,
      no TEXT NOT NULL UNIQUE,
      date TEXT NOT NULL,
      cashier TEXT NOT NULL,
      branch TEXT NOT NULL,
      shift TEXT NOT NULL,
      opening_cash NUMERIC(12,3) NOT NULL DEFAULT 0,
      cash_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
      card_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
      benefit_pay_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
      total_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
      expected_cash NUMERIC(12,3) NOT NULL DEFAULT 0,
      closing_cash NUMERIC(12,3) NOT NULL DEFAULT 0,
      difference NUMERIC(12,3) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Balanced',
      notes TEXT NOT NULL DEFAULT '',
      payment_totals_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      declared_payment_totals JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    ALTER TABLE cash_closings
    ADD COLUMN IF NOT EXISTS payment_totals_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  await pool.query(`
    ALTER TABLE cash_closings
    ADD COLUMN IF NOT EXISTS declared_payment_totals JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
}

export interface PosPaymentTotals {
  payment_totals: Array<{
    payment_method_id: string;
    method_type: string;
    method_name: string;
    amount: number;
    tendered_amount: number;
    change_amount: number;
    order_count: number;
  }>;
  total_amount: number;
  unrecorded_order_count: number;
  unrecorded_amount: number;
}

export async function getPosPaymentTotals(
  from: string,
  to: string,
  location: string | string[] | null,
): Promise<PosPaymentTotals> {
  const locationClause = Array.isArray(location)
    ? "AND o.location = ANY($3::text[])"
    : location ? "AND o.location = $3" : "";
  const params = location ? [from, to, location] : [from, to];
  const [paymentsResult, unrecordedResult, configuredResult] = await Promise.all([
    pool.query(
      `SELECT
         p.payment_method_id,
         p.method_type,
         MAX(p.method_name) AS method_name,
         COALESCE(SUM(p.amount), 0)::float AS amount,
         COALESCE(SUM(p.tendered_amount), 0)::float AS tendered_amount,
         COALESCE(SUM(p.change_amount), 0)::float AS change_amount,
         COUNT(DISTINCT p.order_id)::int AS order_count
       FROM order_payments p
       JOIN orders o ON o.id = p.order_id
       WHERE o.date BETWEEN $1 AND $2 ${locationClause}
       GROUP BY p.payment_method_id, p.method_type
        ORDER BY MAX(p.method_name)`,
      params,
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE p.order_id IS NULL)::int AS order_count,
         COALESCE(SUM(o.amount) FILTER (WHERE p.order_id IS NULL), 0)::float AS amount,
         COALESCE(SUM(o.amount), 0)::float AS total_amount
       FROM orders o
       LEFT JOIN (
         SELECT DISTINCT order_id FROM order_payments
       ) p ON p.order_id = o.id
       WHERE o.date BETWEEN $1 AND $2 ${locationClause}`,
      params,
    ),
    pool.query(`SELECT id, name, type FROM payment_methods ORDER BY sort_order`),
  ]);

  const byId = new Map<string, PosPaymentTotals["payment_totals"][number]>();
  for (const row of paymentsResult.rows) {
    byId.set(row.payment_method_id, {
      payment_method_id: row.payment_method_id,
      method_type: row.method_type,
      method_name: row.method_name,
      amount: Number(row.amount),
      tendered_amount: Number(row.tendered_amount),
      change_amount: Number(row.change_amount),
      order_count: Number(row.order_count),
    });
  }
  for (const method of configuredResult.rows) {
    if (byId.has(method.id)) {
      byId.get(method.id)!.method_name = method.name;
    } else {
      byId.set(method.id, {
        payment_method_id: method.id,
        method_type: method.type,
        method_name: method.name,
        amount: 0,
        tendered_amount: 0,
        change_amount: 0,
        order_count: 0,
      });
    }
  }

  const payments = [...byId.values()].sort((a, b) => a.method_name.localeCompare(b.method_name));
  const unrecorded = unrecordedResult.rows[0] ?? {};
  const totalAmount = Number(unrecorded.total_amount ?? 0);
  const unrecordedAmount = Number(unrecorded.amount ?? 0);

  return {
    payment_totals: payments,
    total_amount: totalAmount,
    unrecorded_order_count: Number(unrecorded.order_count ?? 0),
    unrecorded_amount: unrecordedAmount,
  };
}