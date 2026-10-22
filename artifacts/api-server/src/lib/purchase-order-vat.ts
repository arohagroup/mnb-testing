type Queryable = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export class PurchaseOrderVatError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function ensurePurchaseOrderVatSchema(client: Queryable) {
  // Nullable: existing orders retain their original totals and have no inferred tax.
  await client.query("ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS vat_rate numeric(7,3)");
}

export async function resolvePurchaseOrderVatRate(client: Queryable, requested?: unknown) {
  const { rows } = await client.query("SELECT data FROM tax_settings WHERE section=$1", ["vat"]);
  const data = typeof rows[0]?.data === "string" ? JSON.parse(rows[0].data) : rows[0]?.data;
  if (!data || typeof data.vatRegistered !== "boolean") {
    throw new PurchaseOrderVatError("Configure VAT registration settings before creating a purchase order.", 503);
  }
  const standard = data.vatRegistered ? Number(data.vatRate) : 0;
  const rate = requested === undefined ? standard : Number(requested);
  if ((requested !== undefined && typeof requested !== "number" && typeof requested !== "string") ||
      requested === null || requested === "" || !Number.isFinite(rate) || rate < 0 || rate > 1000 ||
      !Number.isFinite(standard) || standard < 0 || standard > 1000 ||
      (!data.vatRegistered && rate !== 0) || Math.abs(rate * 1000 - Math.round(rate * 1000)) > 0.000001) {
    throw new PurchaseOrderVatError("Choose a valid VAT estimate rate for the saved VAT registration settings.");
  }
  return rate;
}

export function purchaseOrderNet(lines: any[]) {
  if (!Array.isArray(lines) || lines.some(l => !l || !Number.isFinite(Number(l.qty)) || Number(l.qty) <= 0 ||
      !Number.isFinite(Number(l.unitPrice)) || Number(l.unitPrice) < 0)) {
    throw new PurchaseOrderVatError("Order lines need a positive quantity and a valid non-negative price.");
  }
  const net = Math.round(lines.reduce((sum, l) =>
    sum + Math.round(Number(l.qty) * Number(l.unitPrice) * 1000) / 1000, 0) * 1000) / 1000;
  if (!Number.isFinite(net) || net > 999999999.999) throw new PurchaseOrderVatError("Order value is too large.");
  return net;
}

export function purchaseOrderVatSummary(order: { total: unknown; vatRate?: unknown }) {
  if (order.vatRate === undefined || order.vatRate === null) {
    return { vatRate: null, estimatedVat: null, estimatedGrossTotal: null };
  }
  const vatRate = Number(order.vatRate);
  const net = Number(order.total);
  const estimatedVat = Math.round(net * vatRate / 100 * 1000) / 1000;
  return { vatRate, estimatedVat, estimatedGrossTotal: Math.round((net + estimatedVat) * 1000) / 1000 };
}
