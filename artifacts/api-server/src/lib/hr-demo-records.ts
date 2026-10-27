import { hasModulePermission, type StaffPrincipal } from "../middlewares/authorization";

const SYNTHETIC_LABEL = /(^|[^a-z0-9])(demo|synthetic)(?=$|[^a-z0-9])/i;

export function isSyntheticHrRecord(record: Record<string, unknown> | null | undefined): boolean {
  if (!record) return false;
  if (record.isDemo === true || record.is_demo === true || record.synthetic === true) return true;
  return [
    record.id,
    record.empId,
    record.emp_id,
    record.employeeId,
    record.employee_id,
    record.name,
    record.fullName,
    record.full_name,
    record.jobTitle,
    record.job_title,
    record.department,
    record.branch,
  ].some(value => typeof value === "string" && SYNTHETIC_LABEL.test(value));
}

export function canManageSyntheticHrRecords(staff: StaffPrincipal | undefined): boolean {
  return hasModulePermission(staff, "admin");
}

export function requireSyntheticPayrollOptIn(
  staff: StaffPrincipal | undefined,
  includeDemo: unknown,
  isDemo: boolean,
): void {
  if (!isDemo) return;
  if (!canManageSyntheticHrRecords(staff) || includeDemo !== true) {
    throw Object.assign(
      new Error("Synthetic demo payroll requires an administrator's explicit opt-in."),
      { statusCode: 403 },
    );
  }
}
