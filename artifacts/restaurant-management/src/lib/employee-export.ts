import type { Employee } from "@/data/shared-data";

const documentLabel = (available: boolean | undefined) =>
  available === undefined ? "" : available ? "Available" : "Missing";

export function buildEmployeeExportRows(employees: readonly Employee[]) {
  const headers = [
    "Employee ID", "Full Name", "CPR Number", "Passport Number", "Visa Number",
    "Nationality", "Department", "Branch", "Manager", "Position", "Date of Joining",
    "Employment Type", "Status", "Basic Salary (BHD)", "Phone", "Email",
    "Passport Document", "CPR Document", "Visa Document", "Contract Document", "Demo Record",
  ];
  const rows = employees.map(employee => [
    employee.employeeId ?? employee.empId,
    employee.fullName ?? employee.name,
    employee.cprNumber,
    employee.passportNumber ?? "",
    employee.visaNumber ?? "",
    employee.nationality,
    employee.department,
    employee.branch,
    employee.manager ?? "",
    employee.jobTitle ?? employee.position,
    employee.dateOfJoining ?? employee.joinDate,
    employee.employmentType ?? "",
    employee.status,
    Number(employee.basicSalary) || 0,
    employee.phone ?? "",
    employee.email ?? "",
    documentLabel(employee.documents?.passport),
    documentLabel(employee.documents?.cpr),
    documentLabel(employee.documents?.visa),
    documentLabel(employee.documents?.contract),
    employee.isDemo ? "Yes" : "No",
  ]);
  return [headers, ...rows];
}
