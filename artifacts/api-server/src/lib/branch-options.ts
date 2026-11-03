import { RESTAURANT_OUTLETS } from "./outlets";

export const BRANCH_LOCATION_NAMES_SQL = `
  SELECT DISTINCT name FROM branches
  WHERE status='Active' AND name IN (${RESTAURANT_OUTLETS.map(name => `'${name}'`).join(", ")})
  ORDER BY name
`;

export function accountBranchOptions(retainedBranch?: string) {
  return [...new Set(["All Branches", ...RESTAURANT_OUTLETS, ...(retainedBranch ? [retainedBranch] : [])])];
}
