/** Pure business rules shared by credits, payment limits and payable reports. */
export const normalizedName = (value: unknown) => String(value ?? "").trim().toLowerCase();
export const money = (value: unknown) => Math.round(Number(value) * 1000) / 1000;
export function sameSupplier(a: { vendor_id?: unknown; vendor_name?: unknown }, b: { vendor_id?: unknown; vendor_name?: unknown }) {
  if (a.vendor_id && b.vendor_id) return String(a.vendor_id) === String(b.vendor_id);
  return Boolean(normalizedName(a.vendor_name)) && normalizedName(a.vendor_name) === normalizedName(b.vendor_name);
}
export function allocatedPayment(payment: any, order: any) {
  return payment.status === "Completed" && String(payment.currency ?? "BHD") === "BHD"
    && [String(order.id), String(order.no)].includes(String(payment.po_ref ?? ""))
    && sameSupplier(payment, order);
}
export function orderBalances(order: any, payments: any[], credits: any[]) {
  const paid = money(payments.filter(p => allocatedPayment(p, order)).reduce((sum, p) => sum + Number(p.amount), 0));
  const credit = money(credits.filter(c => c.status === "Confirmed" && String(c.purchase_order_id) === String(order.id))
    .reduce((sum, c) => sum + Number(c.total), 0));
  const balance = money(Number(order.total) - paid - credit);
  return { paid, credit, balance, outstanding: Math.max(0, balance), supplierCredit: Math.max(0, -balance) };
}
export function creditAmounts(invoice: any, quantity: number, confirmed: any[]) {
  const usedQty = money(confirmed.reduce((sum, r) => sum + Number(r.quantity), 0));
  const remainingQty = money(Number(invoice.quantity) - usedQty);
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > remainingQty + 0.0000001) {
    throw Object.assign(new Error(`Return quantity exceeds the remaining invoice quantity (${remainingQty.toFixed(3)}).`), { statusCode: 409 });
  }
  const sourceNet = money(Number(invoice.quantity) * Number(invoice.unit_price));
  const expectedTotal = money(sourceNet + sourceNet * Number(invoice.vat) / 100);
  if (![sourceNet, expectedTotal, Number(invoice.total)].every(Number.isFinite)
    || sourceNet < 0 || Number(invoice.vat) < 0 || Math.abs(expectedTotal - Number(invoice.total)) > 0.0011) {
    throw Object.assign(new Error("Source invoice quantity, price, VAT and total need reconciliation before a credit can be saved."), { statusCode: 409 });
  }
  const finalReturn = Math.abs(quantity - remainingQty) < 0.0000001;
  const net = finalReturn
    ? money(sourceNet - confirmed.reduce((sum, r) => sum + Number(r.net_amount), 0))
    : money(quantity * Number(invoice.unit_price));
  const vat = finalReturn
    ? money(Number(invoice.total) - sourceNet - confirmed.reduce((sum, r) => sum + Number(r.vat_amount), 0))
    : money(net * Number(invoice.vat) / 100);
  if (net < 0 || vat < 0) throw Object.assign(new Error("Prior credits require reconciliation."), { statusCode: 409 });
  return { net, vat, total: money(net + vat), remainingQty };
}

/** Reverse only a verified, posted source journal. Never invent accounts for old invoices. */
export function reverseInvoiceJournal(lines: any[], sourceTotal: number, creditTotal: number) {
  if (!Array.isArray(lines) || !lines.length || sourceTotal <= 0 || creditTotal <= 0) return undefined;
  const sum = (field: string) => money(lines.reduce((n, l) => n + Number(l[field] ?? 0), 0));
  if (Math.abs(sum("debit") - sourceTotal) > 0.0001 || Math.abs(sum("credit") - sourceTotal) > 0.0001
    || lines.some(l => !l.accountId || !Number.isFinite(Number(l.debit)) || !Number.isFinite(Number(l.credit))
      || Number(l.debit) < 0 || Number(l.credit) < 0 || (Number(l.debit) > 0 && Number(l.credit) > 0))) return undefined;
  const result = lines.map(l => ({ accountId: String(l.accountId), debit: 0, credit: 0 }));
  for (const [source, target] of [["debit", "credit"], ["credit", "debit"]] as const) {
    const parts = lines.map((l, i) => ({ i, raw: Number(l[source]) / sourceTotal * creditTotal * 1000 }))
      .filter(p => p.raw > 0);
    for (const p of parts) result[p.i][target] = Math.floor(p.raw);
    let remainder = Math.round(creditTotal * 1000) - parts.reduce((s, p) => s + Math.floor(p.raw), 0);
    parts.sort((a, b) => (b.raw % 1) - (a.raw % 1));
    for (const p of parts) if (remainder > 0) { result[p.i][target] += 1; remainder--; }
    if (remainder !== 0) return undefined;
    for (const row of result) row[target] /= 1000;
  }
  return result.filter(l => l.debit > 0 || l.credit > 0);
}
