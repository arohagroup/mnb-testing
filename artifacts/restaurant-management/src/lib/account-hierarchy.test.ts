import { describe, expect, it } from "vitest";
import { accountDisplayLabel, ledgerOptions } from "./account-hierarchy";

describe("account labels", () => {
  it("shows the current COA code and never falls back to the stored legacy code", () => {
    expect(accountDisplayLabel({ code: "1000", name: "Cash" })).toBe("Cash");
    expect(accountDisplayLabel({ code: "1000", new_code: "110101", name: "Cash" })).toBe("110101 — Cash");
  });

  it("keeps legacy account codes out of picker labels and search text", () => {
    const options = ledgerOptions([{
      id: "cash",
      code: "1000",
      new_code: "110101",
      name: "Cash",
      is_group_account: false,
      status: "Active",
      branch: "All Branches",
    }]);

    expect(options).toEqual([expect.objectContaining({
      label: "110101 — Cash",
      searchText: "110101 ",
    })]);
    expect(JSON.stringify(options)).not.toContain("1000");
  });
});
