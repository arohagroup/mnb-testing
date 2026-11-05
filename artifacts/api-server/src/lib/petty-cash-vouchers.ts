type Queryable = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export const PETTY_CASH_EXPENSE_ACCOUNT_TYPES = ["Expenses", "Cost of Goods Sold", "Other Expenses"] as const;

export function isPettyCashExpenseAccountType(value: unknown) {
  return PETTY_CASH_EXPENSE_ACCOUNT_TYPES.includes(String(value ?? "") as typeof PETTY_CASH_EXPENSE_ACCOUNT_TYPES[number]);
}

export class PettyCashVoucherError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
  }
}

/**
 * Additive only: legacy vouchers keep their original values and do not receive
 * inferred lines or tax. The line table is only populated for new bulk vouchers.
 */
export async function ensurePettyCashVoucherSchema(client: Queryable) {
  await client.query(`
    ALTER TABLE petty_cash_vouchers
      ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'BHD',
      ADD COLUMN IF NOT EXISTS reference text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS petty_cash_account_id text,
      ADD COLUMN IF NOT EXISTS narration text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS net_amount numeric(14,3) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS vat_amount numeric(14,3) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT NOW()
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS petty_cash_voucher_lines (
      id text PRIMARY KEY,
      voucher_id text NOT NULL REFERENCES petty_cash_vouchers(id) ON DELETE CASCADE,
      line_no integer NOT NULL,
      date text NOT NULL,
      expense_account_id text NOT NULL,
      description text NOT NULL,
      reference text NOT NULL DEFAULT '',
      outlet text NOT NULL DEFAULT '',
      vat_code text NOT NULL,
      vat_rate numeric(7,3) NOT NULL DEFAULT 0,
      amount numeric(14,3) NOT NULL,
      vat_amount numeric(14,3) NOT NULL DEFAULT 0,
      total numeric(14,3) NOT NULL,
      created_at timestamp with time zone NOT NULL DEFAULT now(),
      UNIQUE (voucher_id, line_no)
    )
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS petty_cash_voucher_lines_voucher_idx
      ON petty_cash_voucher_lines (voucher_id, line_no)
  `);
}

export async function readPettyCashVatRate(client: Queryable) {
  const { rows } = await client.query("SELECT data FROM tax_settings WHERE section=$1", ["vat"]);
  const data = typeof rows[0]?.data === "string"
    ? (() => {
        try { return JSON.parse(rows[0].data); } catch { return null; }
      })()
    : rows[0]?.data;
  if (!data || typeof data.vatRegistered !== "boolean") {
    throw new PettyCashVoucherError("Configure VAT registration settings before creating a petty-cash voucher.", 503);
  }
  const rate = data.vatRegistered ? Number(data.vatRate) : 0;
  if (!Number.isFinite(rate) || rate < 0 || rate > 1000) {
    throw new PettyCashVoucherError("The saved VAT rate is invalid. Review VAT settings before posting.", 503);
  }
  return { vatRegistered: data.vatRegistered, vatRate: rate };
}

export function isPettyCashDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function toPettyCashMilli(value: unknown, field: string) {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 999999999.999) {
    throw new PettyCashVoucherError(`${field} must be greater than zero and within the BHD limit.`);
  }
  const milli = Math.round((parsed + Number.EPSILON) * 1000);
  if (Math.abs(parsed * 1000 - milli) > 0.000001) {
    throw new PettyCashVoucherError(`${field} can have at most three decimal places.`);
  }
  return milli;
}

export function roundPettyCashMilli(value: number) {
  return Math.round((value + Number.EPSILON) * 1000);
}

export function fromPettyCashMilli(value: number) {
  return value / 1000;
}

export function normalizePettyCashLine(input: any, index: number, standardVatRate: number) {
  const lineNumber = index + 1;
  const date = input?.date;
  if (!isPettyCashDate(date)) throw new PettyCashVoucherError(`Line ${lineNumber}: choose a valid date.`);

  const expenseAccountId = String(input?.expenseAccountId ?? "").trim();
  const description = String(input?.description ?? "").trim();
  const reference = String(input?.reference ?? "").trim();
  const outlet = String(input?.outlet ?? "").trim();
  const vatCode = input?.vatCode;
  if (!expenseAccountId) throw new PettyCashVoucherError(`Line ${lineNumber}: choose an expense account.`);
  if (!description) throw new PettyCashVoucherError(`Line ${lineNumber}: enter a description.`);
  if (description.length > 240 || reference.length > 100 || outlet.length > 120) {
    throw new PettyCashVoucherError(`Line ${lineNumber}: text is too long.`);
  }
  if (vatCode !== "STANDARD" && vatCode !== "NO_VAT") {
    throw new PettyCashVoucherError(`Line ${lineNumber}: choose a valid VAT code.`);
  }
  if (vatCode === "STANDARD" && (!Number.isFinite(standardVatRate) || standardVatRate <= 0)) {
    throw new PettyCashVoucherError(`Line ${lineNumber}: standard VAT is not configured.`);
  }

  const amountMilli = toPettyCashMilli(input?.amount, `Line ${lineNumber} amount`);
  const vatRate = vatCode === "STANDARD" ? standardVatRate : 0;
  const vatMilli = Math.round(amountMilli * vatRate / 100);
  return {
    date,
    expenseAccountId,
    description,
    reference,
    outlet,
    vatCode: vatCode === "STANDARD" ? `VAT${String(vatRate).replace(/\.0+$/, "")}` : "NO_VAT",
    vatRate,
    amountMilli,
    vatMilli,
    totalMilli: amountMilli + vatMilli,
  };
}
