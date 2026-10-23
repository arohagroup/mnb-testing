import { describe, expect, it } from "vitest";
import { posAccountingGaps } from "./pos-accounting-readiness";

const types: Record<string, string> = {
  salesRevenue: "Revenue", vatControl: "Liabilities", serviceChargeRevenue: "Revenue",
  inventoryAsset: "Assets", costOfSales: "Cost of Goods Sold", cash: "Assets",
};
const accounts = Object.entries(types).map(([id, type]) => ({
  id, type, status: "Active", branch: "Hoora", isGroupAccount: false,
}));
const mapping = { salesRevenue: "salesRevenue", vatControl: "vatControl",
  serviceChargeRevenue: "serviceChargeRevenue", inventoryAsset: "inventoryAsset", costOfSales: "costOfSales",
  paymentMethodAccounts: { cash: "cash" } };
const methods = [{ id: "cash", name: "Cash", enabled: true }, { id: "unused", name: "Disabled", enabled: false }];

describe("branch POS mapping readiness", () => {
  it("accepts active posting accounts and ignores disabled tenders", () => {
    expect(posAccountingGaps("Hoora", mapping, accounts, methods)).toEqual([]);
  });
  it("flags Head Office inheritance at another branch", () => {
    const gaps = posAccountingGaps("Isa Town", mapping, accounts, methods);
    expect(gaps).toContain("Sales revenue");
    expect(gaps).toContain("Tender: Cash");
    expect(gaps).toContain("Cost of Sales");
  });
  it("resolves nested branch tender overrides without modifying the base settings", () => {
    const configuration = { ...mapping, paymentMethodAccounts: { cash: "wrong" },
      branchMappings: { Hoora: { paymentMethodAccounts: { cash: "cash" } } } };
    expect(posAccountingGaps("Hoora", configuration, accounts, methods)).toEqual([]);
    expect(configuration.paymentMethodAccounts.cash).toBe("wrong");
  });
  it("rejects inactive, group, wrong-type and parent accounts", () => {
    const invalid = accounts.map(account => account.id === "cash"
      ? { ...account, status: "Inactive" } : account);
    expect(posAccountingGaps("Hoora", mapping, invalid, methods)).toContain("Tender: Cash");
    expect(posAccountingGaps("Hoora", mapping, [...accounts, { id: "child", parentId: "cash" }], methods))
      .toContain("Tender: Cash");
    expect(posAccountingGaps("Hoora", mapping, accounts.map(a => a.id === "cash" ? { ...a, type: "Revenue" } : a), methods))
      .toContain("Tender: Cash");
  });
});
