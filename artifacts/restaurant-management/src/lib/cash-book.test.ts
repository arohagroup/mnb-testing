import { describe, expect, it } from "vitest";
import { businessDay, cashDay, cashMapping } from "./cash-book";

describe("branch cash book", () => {
  it("keeps branch overrides explicit and preserves shared bank mappings", () => {
    const config: any = {
      cashOnHand: "shared-cash",
      bankAccounts: { "bank-shared": "shared-bank" },
      branchMappings: { Hoora: { cashOnHand: "hoora-cash", bankAccounts: { "bank-hoora": "hoora-bank" } } },
    };
    expect(cashMapping(config, "Hoora")).toMatchObject({
      cashOnHand: "hoora-cash",
      bankAccounts: { "bank-shared": "shared-bank", "bank-hoora": "hoora-bank" },
    });
    expect(cashMapping(config, "Juffair")).toMatchObject({
      cashOnHand: "shared-cash",
      bankAccounts: { "bank-shared": "shared-bank" },
    });
  });

  it("reconciles only the selected branch, mapped account and cutoff date", () => {
    const lines = [
      { branch: "Hoora", accountId: "cash", date: "2026-12-19", debit: 50, credit: 0, voucher: "RV-1" },
      { branch: "Hoora", accountId: "cash", date: "2026-12-20", debit: 5, credit: 0, voucher: "RV-2" },
      { branch: "Hoora", accountId: "cash", date: "2026-12-20", debit: 0, credit: 10, reference_no: "CASH-BANK:SLIP-42", voucher: "JV-1" },
      { branch: "Juffair", accountId: "cash", date: "2026-12-20", debit: 200, credit: 0, voucher: "RV-3" },
      { branch: "Hoora", accountId: "bank", date: "2026-12-20", debit: 10, credit: 0, voucher: "JV-1" },
      { branch: "Hoora", accountId: "cash", date: "2026-12-21", debit: 200, credit: 0, voucher: "RV-4" },
    ];
    expect(cashDay(lines, "Hoora", "cash", "2026-12-20")).toMatchObject({
      opening: 50, receipts: 5, payments: 0, deposits: 10, handovers: 0, closing: 45,
    });
  });

  it("formats the operational day in Bahrain time", () => {
    expect(businessDay()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
