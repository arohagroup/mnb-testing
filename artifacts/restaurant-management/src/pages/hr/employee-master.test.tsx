import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { Employee } from "@/data/shared-data";
import { EmployeeMasterForm } from "./employee-master-form";
import {
  DEFAULT_SALARY_COMPONENTS,
  employeeDocumentsForForm,
  employeeSalaryComponents,
  monthlyGrossSalary,
  serializeEmployeeHrDetails,
  toDateInputValue,
} from "@/lib/employee-master";

describe("employee master details", () => {
  it("provides the visible salary rows and keeps Basic Salary tied to payroll salary", () => {
    const details = serializeEmployeeHrDetails(undefined, 400);
    expect(details.salaryComponents?.map(component => component.name)).toEqual([
      "Basic Salary", "Eid Bonus", "Bonus Allowance", "Hourly Salary", "Other Adjustments",
      "Other Allowance", "Accommodation Allowance", "Telephone Allowance",
      "Temporary Allowance", "Transport Allowance", "Penalty", "GOSI Salary",
    ]);
    expect(details.salaryComponents?.find(component => component.id === "basic-salary")?.currentAmount).toBe(400);
    expect(DEFAULT_SALARY_COMPONENTS.find(component => component.name === "Penalty")?.type).toBe("Deduction");
  });

  it("calculates monthly gross from monthly allowances only", () => {
    const components = employeeSalaryComponents({
      salaryComponents: [
        { id: "basic-salary", type: "Allowance", name: "Basic Salary", unit: "Monthly", openingAmount: 400, currentAmount: 500 },
        { id: "housing", type: "Allowance", name: "Housing", unit: "Monthly", openingAmount: 100, currentAmount: 125 },
        { id: "hourly", type: "Allowance", name: "Hourly Salary", unit: "Hourly", openingAmount: 30, currentAmount: 40 },
        { id: "deduction", type: "Deduction", name: "Penalty", unit: "Monthly", openingAmount: 5, currentAmount: 10 },
      ],
    }, 500);

    expect(monthlyGrossSalary(components, "openingAmount")).toBe(500);
    expect(monthlyGrossSalary(components, "currentAmount")).toBe(625);
  });

  it("accepts ISO and legacy display dates for date inputs", () => {
    expect(toDateInputValue("2025-01-24")).toBe("2025-01-24");
    expect(toDateInputValue("24 Jan 2025")).toBe("2025-01-24");
    expect(toDateInputValue("")).toBe("");
  });

  it("starts the document grid with CPR, passport, and visa numbers from employee master", () => {
    const documents = employeeDocumentsForForm(undefined, {
      cprNumber: "CPR-123",
      passportNumber: "P-456",
      visaNumber: "V-789",
    });
    expect(documents.map(document => document.documentType)).toEqual([
      "Employment Agreement", "CPR", "Passport", "Visa",
    ]);
    expect(documents.find(document => document.documentType === "CPR")?.currentNumber).toBe("CPR-123");
    expect(documents.find(document => document.documentType === "Passport")?.currentNumber).toBe("P-456");
  });

  it("shows the employee-master fields and links current Basic Salary to the payroll field", () => {
    function Harness() {
      const [form, setForm] = useState<Partial<Employee>>({
        name: "Test Employee",
        fullName: "Test Employee",
        position: "Chef",
        jobTitle: "Chef",
        basicSalary: 400,
        cprNumber: "CPR-123",
        department: "Kitchen",
        branch: "Hoora",
        status: "Active",
      });
      return (
        <>
          <EmployeeMasterForm form={form} setForm={setForm} />
          <output data-testid="employee-form-state">{JSON.stringify(form)}</output>
        </>
      );
    }

    render(<Harness />);
    expect(screen.getByText("Staff No.")).toBeTruthy();
    expect(screen.getByText("Division")).toBeTruthy();
    expect(screen.getByText("Date of Join")).toBeTruthy();
    expect(screen.getByText("Working Hours per Day")).toBeTruthy();
    expect(screen.getByText("Date of Birth")).toBeTruthy();
    expect(screen.getByText("Gender")).toBeTruthy();
    expect(screen.getByText("Marital Status")).toBeTruthy();
    expect(screen.getByText("Pay Type")).toBeTruthy();
    expect(screen.getByText("Bank Name")).toBeTruthy();
    expect(screen.getByText("Bank Account")).toBeTruthy();
    expect(screen.getByText("Account Name")).toBeTruthy();
    expect(screen.getByText("IBAN")).toBeTruthy();
    expect(screen.getByText("Registered in LMRA")).toBeTruthy();
    expect(screen.getByText("Temporary")).toBeTruthy();
    expect(screen.getByText("Left Employee")).toBeTruthy();
    expect(screen.getByText("Probation Confirmed")).toBeTruthy();
    expect(screen.getByText("Confirm Date")).toBeTruthy();
    expect(screen.getByText("Passport Ref #")).toBeTruthy();
    expect(screen.getByText("Documents")).toBeTruthy();
    const cprDocumentInput = screen.getByLabelText("CPR current document number") as HTMLInputElement;
    expect(cprDocumentInput.value).toBe("CPR-123");
    fireEvent.change(cprDocumentInput, { target: { value: "CPR-456" } });
    expect(JSON.parse(screen.getByTestId("employee-form-state").textContent ?? "{}").cprNumber).toBe("CPR-456");

    fireEvent.click(screen.getByRole("tab", { name: "Salary details" }));
    expect(screen.getByText("Email Payroll")).toBeTruthy();
    const basicSalaryInput = screen.getByLabelText("Basic Salary current amount") as HTMLInputElement;
    expect(basicSalaryInput.value).toBe("400");
    fireEvent.change(basicSalaryInput, { target: { value: "550" } });
    expect(JSON.parse(screen.getByTestId("employee-form-state").textContent ?? "{}").basicSalary).toBe(550);
  });
});
