const voucherTypeLabels: Record<string, string> = {
  JV: "Journal Voucher",
  RV: "Receipt Voucher",
  PV: "Payment Voucher",
  BPV: "Bank Payment Voucher",
  BRV: "Bank Receipt Voucher",
  CN: "Credit Note",
  DN: "Debit Note",
};

const financeSourceLabels: Record<string, string> = {
  "asset_purchase:approved": "Fixed-asset purchase",
  "cash_closing:variance": "Cash-closing variance",
  "cashier_adjustment:recorded": "Cashier adjustment",
  "expense:approved": "Expense accrual",
  "expense:payment": "Expense payment",
  "goods_receiving:posted": "Goods receipt / GRNI",
  "goods_receiving_return:recorded": "Goods-return / GRNI reversal",
  "invoice:issued": "Sales invoice",
  "invoice_dispatch:dispatched": "Invoice stock dispatch",
  "invoice_receipt:received": "Customer receipt",
  "opening_balance:approved": "Opening balance",
  "opening_balance_settlement:settled": "Opening-balance settlement",
  "payroll:approved": "Payroll accrual",
  "payroll:paid": "Payroll payment",
  "petty_cash:paid": "Petty-cash payment",
  "pos_order:served": "POS sale",
  "pos_order_cost:consumed": "POS ingredient cost",
  "purchase_entry:received": "Supplier invoice / GRNI clearing",
  "purchase_return:confirmed": "Purchase return",
  "sales_refund:paid": "Customer refund",
  "sales_return:approved": "Sales return",
  "vendor_payment:completed": "Supplier payment",
  "stock_adjustment:posted": "Stock adjustment",
  "stock_transfer:dispatched": "Stock transfer dispatched",
  "stock_transfer:received": "Stock transfer received",
  "asset_purchase_correction:reversal": "Fixed-asset correction reversal",
  "asset_purchase_correction:corrected": "Fixed-asset correction",
  "production_entry:consumed": "Production ingredient use",
  "production_entry:produced": "Production output",
  "wastage:approved": "Inventory write-off",
};

const titleCase = (value: string) =>
  value
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

export function financeSourceLabel(sourceType: string, eventType: string) {
  if (!sourceType) return "";
  const key = `${sourceType}:${eventType}`;
  return financeSourceLabels[key] ?? [titleCase(sourceType), eventType ? titleCase(eventType) : ""].filter(Boolean).join(" · ");
}

export function voucherTypeLabel(type: string) {
  if (!type) return "Unspecified / Legacy";
  return voucherTypeLabels[type]
    ? `${type} — ${voucherTypeLabels[type]}`
    : `${type} — Legacy / custom`;
}
