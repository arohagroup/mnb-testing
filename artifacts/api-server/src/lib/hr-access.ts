import { isGlobalStaff, type StaffPrincipal } from "../middlewares/authorization";
import { recordBranchesForOutlets } from "./outlets";

export function hrBranchScope(staff: StaffPrincipal, requestedBranch?: string | null): string[] | null {
  const requested = requestedBranch?.trim();
  const assigned = isGlobalStaff(staff) ? null : recordBranchesForOutlets(staff.outlets);

  if (!requested || requested.toLowerCase() === "all") return assigned;
  if (assigned && !assigned.includes(requested) && !staff.outlets.includes(requested)) {
    throw Object.assign(new Error("You can only access HR records for your assigned outlets."), { statusCode: 403 });
  }
  return recordBranchesForOutlets([requested]);
}

export function assertHrBranchAccess(staff: StaffPrincipal, branch: unknown): asserts branch is string {
  if (typeof branch !== "string" || !branch.trim()) {
    if (!isGlobalStaff(staff)) {
      throw Object.assign(new Error("This HR record has no outlet assigned and is restricted to global HR access."), { statusCode: 403 });
    }
    return;
  }

  if (!isGlobalStaff(staff) && !recordBranchesForOutlets(staff.outlets).includes(branch)) {
    throw Object.assign(new Error("You can only access HR records for your assigned outlets."), { statusCode: 403 });
  }
}

export function httpStatus(error: unknown, fallback = 500): number {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" && status >= 400 && status < 600 ? status : fallback;
}
