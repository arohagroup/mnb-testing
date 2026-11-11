import { describe, expect, it } from "vitest";
import { financeVoucherTypeForSource } from "../src/lib/finance-voucher-type";

describe("automatic finance voucher types", () => {
  it("uses payment voucher types based on cash versus bank payment method", () => {
    expect(financeVoucherTypeForSource("expense", "payment", { method: "Cash" })).toBe("PV");
    expect(financeVoucherTypeForSource("expense", "payment", { method: "Cheque" })).toBe("BPV");
    expect(financeVoucherTypeForSource("vendor_payment", "completed", { method: "Bank Transfer" })).toBe("BPV");
    expect(financeVoucherTypeForSource("sales_refund", "paid", { methodType: "card" })).toBe("BPV");
    expect(financeVoucherTypeForSource("payroll", "paid", { bankAccountId: "bank-1" })).toBe("BPV");
  });

  it("uses receipt voucher types for customer receipts and POS tender types", () => {
    expect(financeVoucherTypeForSource("invoice_receipt", "received", { paymentMethodType: "cash" })).toBe("RV");
    expect(financeVoucherTypeForSource("invoice_receipt", "received", { paymentMethodName: "BenefitPay" })).toBe("BRV");
    expect(financeVoucherTypeForSource("pos_order", "served", { payments: [{ methodType: "cash" }] })).toBe("RV");
    expect(financeVoucherTypeForSource("pos_order", "served", { payments: [{ methodType: "cash" }, { methodType: "card" }] })).toBe("BRV");
  });

  it("uses credit notes for returns and journal vouchers for accruals", () => {
    expect(financeVoucherTypeForSource("sales_return", "approved")).toBe("CN");
    expect(financeVoucherTypeForSource("goods_receiving_return", "recorded")).toBe("CN");
    expect(financeVoucherTypeForSource("expense", "approved")).toBe("JV");
    expect(financeVoucherTypeForSource("goods_receiving", "posted")).toBe("JV");
  });

  it("preserves a validated voucher type saved with an event", () => {
    expect(financeVoucherTypeForSource("expense", "payment", { journalVoucherType: "BPV", method: "Cash" })).toBe("BPV");
    expect(financeVoucherTypeForSource("expense", "payment", { journalVoucherType: "INVALID", method: "Cash" })).toBe("PV");
  });
});
