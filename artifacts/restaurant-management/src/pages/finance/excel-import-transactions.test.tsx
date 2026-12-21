import { describe, expect, it } from "vitest";
import { journalImportDefinition } from "@/lib/excel-import-transactions";

const accounts = [
  { id: "cash-hoora", code: "12000", new_code: "110101", name: "Petty Cash", type: "Assets", branch: "Hoora", status: "Active" },
  { id: "cash-budaiya", code: "12000", new_code: "110102", name: "Petty Cash", type: "Assets", branch: "Budaiya", status: "Active" },
  { id: "shared-capital", code: "3000", new_code: "310101", name: "Capital", type: "Equity", branch: "All Branches", status: "Active" },
];

function candidateFor(branch: string, accountCode = "110101", chart = accounts) {
  const definition = journalImportDefinition(chart, ["Hoora", "Budaiya"]);
  return definition.buildCandidates([
    {
      rowNumber: 2,
      values: {
        group: "JV-IMPORT-001",
        date: "2026-11-05",
        branch,
        description: "Branch code test",
        voucherType: "JV",
        referenceNo: "",
        accountCode,
        debit: "10",
        credit: "",
        lineDescription: "Cash",
      },
    },
    {
      rowNumber: 3,
      values: {
        group: "JV-IMPORT-001",
        date: "2026-11-05",
        branch,
        description: "Branch code test",
        voucherType: "JV",
        referenceNo: "",
        accountCode: "310101",
        debit: "",
        credit: "10",
        lineDescription: "Capital",
      },
    },
  ])[0];
}

describe("journal import account codes by branch", () => {
  it("selects the matching outlet account when codes repeat across branches", () => {
    const candidate = candidateFor("Hoora");

    expect(candidate.errors).toEqual([]);
    expect(candidate.data?.lines[0].accountId).toBe("cash-hoora");
  });

  it("uses an All Branches account when no outlet-specific code exists", () => {
    const candidate = candidateFor("Hoora", "310101");

    expect(candidate.errors).toEqual([]);
    expect(candidate.data?.lines[0].accountId).toBe("shared-capital");
  });

  it("rejects an account code assigned only to a different outlet", () => {
    const candidate = candidateFor("Hoora", "110102", [accounts[1], accounts[2]]);

    expect(candidate.errors).toContain("Excel row 2: Account Code is not available to branch Hoora.");
    expect(candidate.data).toBeUndefined();
  });

  it("continues to resolve historical code inputs without displaying them in the template", () => {
    const candidate = candidateFor("Hoora", "12000");

    expect(candidate.errors).toEqual([]);
    expect(candidate.data?.lines[0].accountId).toBe("cash-hoora");
    expect(journalImportDefinition(accounts, ["Hoora"]).exampleRows[0]?.accountCode).toBe("110101");
  });
});
