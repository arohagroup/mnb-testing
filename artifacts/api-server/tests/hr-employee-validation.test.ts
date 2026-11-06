import { describe, expect, it } from "vitest";
import { validateEmployeeRecord } from "../src/lib/employee-validation";

const validEmployee = () => ({
  empId: "EMP-TEST-001",
  fullName: "Test Employee",
  cprNumber: "CPR-TEST-001",
  passportNumber: "P-TEST-001",
  visaNumber: "",
  nationality: "Indian",
  department: "Kitchen",
  branch: "Hoora",
  manager: "Kitchen Manager",
  jobTitle: "Chef",
  dateOfJoining: "2026-11-06",
  status: "Active",
  basicSalary: 400,
  employmentType: "Full-time",
  phone: "+973 30000000",
  email: "test@example.com",
  hrDetails: {
    dateOfBirth: "1995-03-10",
    probationMonths: 3,
    salaryComponents: [{
      id: "basic-salary",
      type: "Allowance",
      unit: "Monthly",
      name: "Basic Salary",
      openingAmount: 400,
      currentAmount: 400,
    }],
    documents: [{
      id: "document-cpr",
      documentType: "CPR",
      cutoffNumber: "",
      cutoffIssueDate: "",
      cutoffExpiryDate: "",
      currentNumber: "CPR-TEST-001",
      currentIssueDate: "2025-01-01",
      currentExpiryDate: "2027-01-01",
      heldBy: "",
    }],
  },
});

describe("employee record validation", () => {
  it("accepts a complete employee record", () => {
    const result = validateEmployeeRecord(validEmployee());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.branch).toBe("Hoora");
      expect(result.value.hrDetails.documents).toHaveLength(1);
    }
  });

  it("requires the core identity and employment fields", () => {
    const result = validateEmployeeRecord({ ...validEmployee(), cprNumber: " " });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("CPR number") });
  });

  it("rejects retired or unknown outlet names", () => {
    const result = validateEmployeeRecord({ ...validEmployee(), branch: "Head Office" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("active restaurant outlets") });
  });

  it("rejects impossible dates, invalid email, and unsupported salary precision", () => {
    for (const patch of [
      { dateOfJoining: "2026-02-31" },
      { email: "not-an-email" },
      { basicSalary: 400.1234 },
    ]) {
      expect(validateEmployeeRecord({ ...validEmployee(), ...patch }).ok).toBe(false);
    }
  });

  it("requires a confirmation date and consistent former-employee status", () => {
    expect(validateEmployeeRecord({
      ...validEmployee(),
      hrDetails: { probationConfirmed: true },
    })).toMatchObject({ ok: false, error: expect.stringContaining("confirmation date") });
    expect(validateEmployeeRecord({
      ...validEmployee(),
      hrDetails: { leftEmployee: true },
    })).toMatchObject({ ok: false, error: expect.stringContaining("Inactive status") });
  });

  it("rejects negative amounts and document expiry before issue", () => {
    expect(validateEmployeeRecord({
      ...validEmployee(),
      hrDetails: { internalCost: -1 },
    })).toMatchObject({ ok: false, error: expect.stringContaining("Internal Cost") });
    expect(validateEmployeeRecord({
      ...validEmployee(),
      hrDetails: {
        documents: [{
          id: "doc",
          documentType: "Passport",
          currentIssueDate: "2026-01-02",
          currentExpiryDate: "2026-01-01",
        }],
      },
    })).toMatchObject({ ok: false, error: expect.stringContaining("expiry date") });
  });
});
