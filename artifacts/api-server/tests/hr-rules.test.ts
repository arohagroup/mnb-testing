import { describe, expect, it } from "vitest";
import { shiftOverlapsHrLeave } from "../src/lib/hr-leave-rules";
import { isHrPayrollReviewConfirmed } from "../src/lib/hr-payroll-rules";

const leave = {
  employee: "Amina Hassan",
  employee_id: "EMP-44",
  employee_record_id: "employee-44",
  start_date: "2026-10-20",
  end_date: "2026-10-22",
};

function shift(workDate: string, startTime: string, endTime: string, employeeId = "employee-44") {
  return {
    start_time: startTime,
    end_time: endTime,
    assigned_employees: {
      __hrDate: workDate,
      employees: [{ id: employeeId, name: "Amina Hassan" }],
    },
  };
}

describe("HR approval rules", () => {
  it("detects a scheduled shift during approved leave", () => {
    expect(shiftOverlapsHrLeave(shift("2026-10-21", "08:00", "16:00"), leave)).toBe(true);
  });

  it("detects an overnight shift crossing into a leave date", () => {
    expect(shiftOverlapsHrLeave(shift("2026-10-19", "22:00", "06:00"), leave)).toBe(true);
  });

  it("does not flag another employee's shift", () => {
    expect(shiftOverlapsHrLeave(shift("2026-10-21", "08:00", "16:00", "employee-99"), leave)).toBe(false);
  });

  it("does not infer dates for legacy undated shift templates", () => {
    expect(shiftOverlapsHrLeave({
      start_time: "08:00",
      end_time: "16:00",
      assigned_employees: [{ id: "employee-44", name: "Amina Hassan" }],
    }, leave)).toBe(false);
  });

  it("accepts only an explicit payroll review confirmation", () => {
    expect(isHrPayrollReviewConfirmed(true)).toBe(true);
    expect(isHrPayrollReviewConfirmed(false)).toBe(false);
    expect(isHrPayrollReviewConfirmed("true")).toBe(false);
    expect(isHrPayrollReviewConfirmed(undefined)).toBe(false);
  });
});
