import { describe, expect, it } from "vitest";
import { buildWorkforceOverview } from "../src/lib/hr-workforce-overview";

describe("executive workforce summary", () => {
  it("counts headcount, work areas, leave, and inactive staff without exposing identities", () => {
    const summary = buildWorkforceOverview([
      { id: "DEMO-EMP-1", emp_id: "DEMO-EMP-1", branch: "Hoora", department: "Store Operations", status: "Active", nationality: "Bahraini", approved_leave_today: false },
      { id: "DEMO-EMP-2", emp_id: "DEMO-EMP-2", branch: "Hoora", department: "Warehouse", status: "Active", nationality: "Indian", approved_leave_today: false },
      { id: "DEMO-EMP-3", emp_id: "DEMO-EMP-3", branch: "Juffair", department: "Office", status: "Active", nationality: "Bahraini", approved_leave_today: true },
      { id: "DEMO-EMP-4", emp_id: "DEMO-EMP-4", branch: "Isa Town", department: "Kitchen", status: "Inactive", nationality: "Filipino", approved_leave_today: false },
      { id: "DEMO-EMP-5", emp_id: "DEMO-EMP-5", branch: "Isa Town", department: "Management", status: "Active", nationality: "Indian", approved_leave_today: false },
    ], "2026-10-28");

    expect(summary).toMatchObject({
      asOf: "2026-10-28",
      totalStaff: 5,
      activeStaff: 3,
      onVacationStaff: 1,
      inactiveStaff: 1,
      syntheticStaff: 5,
      storeStaff: 2,
      warehouseStaff: 1,
      officeStaff: 2,
    });
    expect(summary.branches).toEqual([
      { name: "Hoora", totalStaff: 2, storeStaff: 1, warehouseStaff: 1, officeStaff: 0, activeStaff: 2, onVacationStaff: 0, inactiveStaff: 0 },
      { name: "Juffair", totalStaff: 1, storeStaff: 0, warehouseStaff: 0, officeStaff: 1, activeStaff: 0, onVacationStaff: 1, inactiveStaff: 0 },
      { name: "Isa Town", totalStaff: 2, storeStaff: 1, warehouseStaff: 0, officeStaff: 1, activeStaff: 1, onVacationStaff: 0, inactiveStaff: 1 },
    ]);
    expect(summary.nationalities).toEqual([
      { nationality: "Bahraini", count: 2 },
      { nationality: "Indian", count: 2 },
      { nationality: "Filipino", count: 1 },
    ]);
    expect(JSON.stringify(summary)).not.toContain("DEMO-EMP");
  });

  it("classifies real employees without marking them synthetic", () => {
    const summary = buildWorkforceOverview([
      { id: "EMP-1", emp_id: "EMP-1", branch: "Hoora", department: "Front of House", status: "Active", nationality: "Bahraini", approved_leave_today: false },
    ], "2026-10-28");
    expect(summary.syntheticStaff).toBe(0);
    expect(summary.totalStaff).toBe(1);
  });
});
