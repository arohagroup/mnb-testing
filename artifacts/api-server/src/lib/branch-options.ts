export const BRANCH_LOCATION_NAMES_SQL = `
  SELECT DISTINCT location AS name FROM restaurant_tables
  UNION
  SELECT name FROM branches WHERE status='Active'
  UNION
  SELECT 'Central Kitchen' AS name
  ORDER BY name
`;

export function accountBranchOptions(locationNames: string[]) {
  return [...new Set(["Head Office", "All Branches", ...locationNames])];
}
