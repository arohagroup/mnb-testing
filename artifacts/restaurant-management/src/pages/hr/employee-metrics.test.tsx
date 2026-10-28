import { describe, expect, it } from "vitest";
import { averageEmployeeSalary } from "@/lib/hr-metrics";

describe("averageEmployeeSalary", () => {
  it("averages decimal-string and numeric salaries", () => {
    expect(averageEmployeeSalary([{ basicSalary: "780.000" }, { basicSalary: 390 }])).toBe(585);
  });

  it("ignores missing or invalid salaries and handles an empty list", () => {
    expect(averageEmployeeSalary([
      { basicSalary: "600.000" },
      { basicSalary: undefined },
      { basicSalary: "not-a-number" },
    ])).toBe(600);
    expect(averageEmployeeSalary([])).toBeNull();
  });
});
