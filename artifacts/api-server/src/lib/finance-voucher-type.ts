const STANDARD_VOUCHER_TYPES = new Set(["JV", "PV", "RV", "BPV", "BRV", "CN", "DN"]);

const normalized = (value: unknown) => String(value ?? "").trim().toLowerCase();

function isCashMethod(payload: any) {
  const channel = normalized(payload?.methodType) ||
    normalized(payload?.paymentMethodType) ||
    normalized(payload?.method) ||
    normalized(payload?.paymentMethodName);
  return channel === "cash" || channel.startsWith("cash");
}

export function financeVoucherTypeForSource(sourceType: string, eventType: string, payload: any = {}) {
  const savedType = String(payload?.journalVoucherType ?? "").trim().toUpperCase();
  if (STANDARD_VOUCHER_TYPES.has(savedType)) return savedType;

  const key = `${sourceType}:${eventType}`;
  switch (key) {
    case "expense:approved":
    case "asset_purchase:approved":
    case "cash_closing:variance":
    case "cashier_adjustment:recorded":
    case "goods_receiving:posted":
    case "invoice:issued":
    case "invoice_dispatch:dispatched":
    case "purchase_entry:received":
    case "purchase_entry:received_stock":
    case "stock_adjustment:posted":
    case "stock_transfer:dispatched":
    case "stock_transfer:received":
    case "asset_purchase_correction:reversal":
    case "asset_purchase_correction:corrected":
    case "opening_balance:approved":
    case "opening_balance_settlement:settled":
    case "payroll:approved":
    case "pos_order:awaiting_service":
    case "pos_order_cost:consumed":
    case "production_entry:consumed":
    case "production_entry:produced":
    case "wastage:approved":
      return "JV";
    case "expense:payment":
    case "vendor_payment:completed":
    case "sales_refund:paid":
      return isCashMethod(payload) ? "PV" : "BPV";
    case "invoice_receipt:received":
      return isCashMethod(payload) ? "RV" : "BRV";
    case "petty_cash:paid":
      return "PV";
    case "payroll:paid":
      return "BPV";
    case "goods_receiving_return:recorded":
    case "purchase_return:confirmed":
    case "sales_return:approved":
      return "CN";
    case "pos_order:served": {
      const payments = Array.isArray(payload?.payments) ? payload.payments : [];
      const methods = payments.map((payment: any) => normalized(payment?.methodType));
      if (methods.length && methods.every((method: string) => method === "cash")) return "RV";
      if (methods.length && methods.every((method: string) => ["cash", "card", "bank"].includes(method)) &&
          methods.some((method: string) => method === "card" || method === "bank")) return "BRV";
      return "JV";
    }
    default:
      return "JV";
  }
}
