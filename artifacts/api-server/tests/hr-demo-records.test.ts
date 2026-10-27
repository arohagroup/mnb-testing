import { describe, expect, it } from "vitest";
import {
  canManageSyntheticHrRecords,
  isSyntheticHrRecord,
  requireSyntheticPayrollOptIn,
} from "../src/lib/hr-demo-records";
import type { StaffPrincipal } from "../src/middlewares/authorization";

const staff = (overrides: Partial<StaffPrincipal> = {}): StaffPrincipal => ({
  id: "staff-1",
  name: "HR Admin",
  username: "hradmin",
  email: "",
  role: "HR Manager",
  department: "HR",
  branch: "All Branches",
  outlets: [],
  permissions: { pos: false, menu: false, inventory: false, finance: false, hr: true, crm: false, delivery: false, reports: false, analytics: false, procurement: false, admin: false, settings: false },
  moduleAccess: null,
  ...overrides,
});

describe("synthetic HR records", () => {
  it("recognizes explicit demo and synthetic labels without classifying ordinary records", () => {
    expect(isSyntheticHrRecord({ emp_id: "DEMO-EMP-042", full_name: "Sample Employee" })).toBe(true);
    expect(isSyntheticHrRecord({ id: "PR-1", name: "[Synthetic] Test Staff" })).toBe(true);
    expect(isSyntheticHrRecord({ emp_id: "EMP-042", full_name: "Demonstration User" })).toBe(false);
    expect(isSyntheticHrRecord({ emp_id: "EMP-042", full_name: "Ravi Patel" })).toBe(false);
  });

  it("requires explicit synthetic payroll opt-in from an administrator", () => {
    const admin = staff({ role: "Super Admin" });
    const delegatedAdmin = staff({ permissions: { ...staff().permissions, admin: true } });
    expect(canManageSyntheticHrRecords(admin)).toBe(true);
    expect(canManageSyntheticHrRecords(delegatedAdmin)).toBe(true);
    expect(canManageSyntheticHrRecords(staff({ permissions: { ...staff().permissions, admin: true }, moduleAccess: [] }))).toBe(false);
    expect(canManageSyntheticHrRecords(staff())).toBe(false);
    expect(() => requireSyntheticPayrollOptIn(admin, true, true)).not.toThrow();
    expect(() => requireSyntheticPayrollOptIn(admin, false, true)).toThrow(/explicit opt-in/);
    expect(() => requireSyntheticPayrollOptIn(staff(), true, true)).toThrow(/explicit opt-in/);
    expect(() => requireSyntheticPayrollOptIn(staff(), false, false)).not.toThrow();
  });
});
