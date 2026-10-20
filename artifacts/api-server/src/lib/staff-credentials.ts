export interface DefaultStaffCredential {
  id: string;
  username: string;
  password: string;
}

/**
 * These are initial demo credentials for the seeded staff records. Passwords
 * are hashed before they are written to PostgreSQL and should be changed in
 * the production rollout.
 */
export const DEFAULT_STAFF_CREDENTIALS: DefaultStaffCredential[] = [
  { id: "usr-001", username: "admin_mnb", password: "MnbAdmin@2026!" },
  { id: "usr-002", username: "elena.manager", password: "MnbManager@2026!" },
  { id: "usr-003", username: "mohammed.branch1", password: "MnbBranch1@2026!" },
  { id: "usr-004", username: "fatima.branch2", password: "MnbBranch2@2026!" },
  { id: "usr-005", username: "khalid.branch3", password: "MnbBranch3@2026!" },
  { id: "usr-006", username: "layla.accountant", password: "MnbFinance@2026!" },
  { id: "usr-007", username: "omar.hr", password: "MnbHR@2026!" },
  { id: "usr-008", username: "sarah.cashier", password: "MnbCashier1@2026!" },
  { id: "usr-009", username: "yusuf.cashier", password: "MnbCashier2@2026!" },
  { id: "usr-010", username: "noura.kitchen", password: "MnbKitchen@2026!" },
  { id: "usr-011", username: "tariq.delivery", password: "MnbDelivery@2026!" },
  { id: "usr-012", username: "hessa.cashier", password: "MnbCashier3@2026!" },
];