import { describe, expect, it } from "vitest";
import { buildEmployeeExportRows } from "@/lib/employee-export";
import type { Employee } from "@/data/shared-data";

describe("buildEmployeeExportRows", () => {
  it("includes every employee and their HR fields", () => {
    const employees = [
      {
        id: "1",
        empId: "EMP-001",
        employeeId: "EMP-001",
        fullName: "Samira Ali",
        name: "Samira Ali",
        cprNumber: "123456789",
        passportNumber: "P00001",
        visaNumber: "V00001",
        nationality: "Bahraini",
        department: "Management",
        branch: "Hoora",
        manager: "Director",
        jobTitle: "Manager",
        position: "Manager",
        dateOfJoining: "2024-01-01",
        joinDate: "2024-01-01",
        status: "Active",
        basicSalary: 750,
        employmentType: "Full-time",
        phone: "17000000",
        email: "samira@example.com",
        documents: { passport: true, cpr: true, visa: false, contract: true },
      },
      {
        id: "2",
        empId: "EMP-002",
        employeeId: "EMP-002",
        fullName: "Amin Yusuf",
        name: "Amin Yusuf",
        cprNumber: "987654321",
        nationality: "Bahraini",
        department: "Kitchen",
        branch: "Riffa",
        jobTitle: "Chef",
        position: "Chef",
        dateOfJoining: "2025-01-01",
        joinDate: "2025-01-01",
        status: "On Leave",
        basicSalary: 400,
      },
    ] as Employee[];

    const sheet = buildEmployeeExportRows(employees);

    expect(sheet).toHaveLength(3);
    expect(sheet[1]).toContain("EMP-001");
    expect(sheet[1]).toContain("123456789");
    expect(sheet[1]).toContain(750);
    expect(sheet[2]).toContain("EMP-002");
    expect(sheet[2]).toContain("On Leave");
  });
});
