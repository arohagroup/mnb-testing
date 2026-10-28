const CREDIT_NORMAL_TYPES = new Set(["Liabilities", "Equity", "Revenue", "Other Income"]);

const round3 = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Math.abs(rounded) < 0.0005 ? 0 : rounded;
};

export type BranchAccountMovement = {
  branch: string;
  movement: number;
};

/**
 * Calculate a location's share of a mapped account from posted, branch-tagged
 * journal activity. An opening balance is assigned only to the account's own
 * branch; an unallocated Head Office opening balance is never spread across
 * restaurants.
 */
export function branchScopedAccountBalance(input: {
  accountBalance: number | null;
  accountBranch: string | null | undefined;
  branch: string;
  accountType: string;
  movements: BranchAccountMovement[];
}): number | null {
  const { accountBalance, accountBranch, branch, accountType, movements } = input;
  if (accountBalance === null || !Number.isFinite(accountBalance)) return null;

  const normalSideSign = CREDIT_NORMAL_TYPES.has(accountType) ? -1 : 1;
  const totalNormalMovement = movements.reduce(
    (sum, row) => sum + row.movement * normalSideSign,
    0,
  );
  const branchNormalMovement = movements
    .filter(row => row.branch === branch)
    .reduce((sum, row) => sum + row.movement * normalSideSign, 0);
  const openingBalance = accountBalance - totalNormalMovement;

  if (String(accountBranch ?? "").trim() === branch) {
    return round3(openingBalance + branchNormalMovement);
  }

  if (Math.abs(openingBalance) >= 0.0005) return null;
  return round3(branchNormalMovement);
}
