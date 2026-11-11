import { describe, expect, it } from "vitest";
import { financeSourceLabel, voucherTypeLabel } from "../../lib/finance-voucher-label";

describe("general-ledger voucher labels", () => {
  it("distinguishes auto-posted expense accruals from payments", () => {
    expect(voucherTypeLabel("JV")).toBe("JV — Journal Voucher");
    expect(voucherTypeLabel("PV")).toBe("PV — Payment Voucher");
    expect(financeSourceLabel("expense", "approved")).toBe("Expense accrual");
    expect(financeSourceLabel("expense", "payment")).toBe("Expense payment");
  });

  it("keeps the stored voucher type visible for other automatic finance sources", () => {
    expect(voucherTypeLabel("BRV")).toBe("BRV — Bank Receipt Voucher");
    expect(financeSourceLabel("goods_receiving", "posted")).toBe("Goods receipt / GRNI");
    expect(financeSourceLabel("pos_order_cost", "consumed")).toBe("POS ingredient cost");
  });

  it("leaves manual journal voucher labels unchanged", () => {
    expect(voucherTypeLabel("JV")).toBe("JV — Journal Voucher");
    expect(voucherTypeLabel("PV")).toBe("PV — Payment Voucher");
  });

  it("describes an unrecognized automatic source without exposing an identifier as a raw code", () => {
    expect(financeSourceLabel("some_source", "approved")).toBe("Some Source · Approved");
  });
});
