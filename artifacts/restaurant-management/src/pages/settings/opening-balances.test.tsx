import { describe, expect, it } from "vitest";
import { accountsForBranch, draftTotals, emptyLine, glEntityOptions, isExactIsoDate, lineErrors, parseBhd, toInput, validateDraft } from "@/lib/opening-balance-validation";

const acc = (id: string, branch: string, type = "Assets", isControl = false) => ({ id, code: id, name: id, type, branch, isControl });

describe("opening balance validation", () => {
  it("rejects calendar rollover dates such as 31 November", () => {
    expect(isExactIsoDate("2025-11-31")).toBe(false);
    expect(isExactIsoDate("2025-02-29")).toBe(false);
    expect(isExactIsoDate("2024-02-29")).toBe(true);
    expect(isExactIsoDate("2025-11-30")).toBe(true);
  });
  it("parses BHD with max 3 decimals", () => {
    expect(parseBhd("12.345")).toBe(12.345);
    expect(parseBhd("12.3456")).toBeNull();
    expect(parseBhd("-1")).toBeNull();
  });
  it("requires exactly one positive side and required fields", () => {
    const l = { ...emptyLine(), date: "2025-11-30", division: "Kitchen", entityId: "v1", transactionNo: "T1", debit: "1", credit: "2" };
    expect(lineErrors(l).join()).toMatch(/not both/);
    expect(lineErrors({ ...l, credit: "" })).toEqual([]);
    expect(lineErrors({ ...l, credit: "", transactionNo: "" }).join()).toMatch(/Trans#/);
  });
  it("never accepts All Branches or missing explicit accounts", () => {
    const v = validateDraft({ kind: "vendor", branch: "All Branches", controlAccountId: "", offsetAccountId: "", lines: [] });
    expect(v.header.length).toBe(4);
  });
  it("filters GL accounts by branch, excluding control and offset", () => {
    const list = [acc("a", "Hoora"), acc("b", "All Branches"), acc("c", "Riffa"), acc("d", "Hoora", "Assets", true), acc("e", "Hoora", "Equity")];
    expect(accountsForBranch(list, "Hoora").map(a => a.id)).toEqual(["a", "b", "d", "e"]);
    expect(glEntityOptions(list, "Hoora", "e").map(a => a.id)).toEqual(["a", "b"]);
  });
  it("builds input with separate division and no sample amounts", () => {
    const l = { ...emptyLine(), date: "2025-01-01", division: "Catering", entityId: "x", transactionNo: "OB1", debit: "5.5" };
    const input = toInput({ kind: "gl", branch: "Hoora", controlAccountId: "z", offsetAccountId: "e", lines: [l] });
    expect(input.controlAccountId).toBeNull();
    expect(input.lines[0]).toMatchObject({ division: "Catering", debit: 5.5, credit: 0 });
    expect(draftTotals([emptyLine()])).toEqual({ debit: 0, credit: 0, net: 0 });
  });
});
