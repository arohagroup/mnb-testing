import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "./outlets";

export function assertProcurementBranch(staff: any, branch: string | null | undefined) {
  if (!staff) throw Object.assign(new Error("Authenticated staff session required"), { statusCode: 401 });
  const global = staff.role === "Super Admin" || staff.branch === "All Branches"
    || staff.outlets?.length === RESTAURANT_OUTLETS.length;
  if (!global && !new Set(recordBranchesForOutlets(staff.outlets ?? [])).has(branch ?? "Head Office")) {
    throw Object.assign(new Error("Record not found for your branch"), { statusCode: 404 });
  }
}
