export type AccountType =
  | "Assets"
  | "Liabilities"
  | "Equity"
  | "Revenue"
  | "Cost of Goods Sold"
  | "Expenses"
  | "Other Income"
  | "Other Expenses";

export type AccountStatus = "Active" | "Inactive";

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  parentId?: string | null;
  branch: string;
  status: AccountStatus;
  createdBy: string;
  createdDate: string;
}

export const MOCK_ACCOUNTS: Account[] = [
  // ── 1000 ASSETS ──────────────────────────────────────────────
  { id: "1",  code: "1000", name: "Assets",                   type: "Assets",            parentId: null,  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "2",  code: "1010", name: "Cash on Hand",             type: "Assets",            parentId: "1",   branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "3",  code: "1020", name: "Bank Accounts",            type: "Assets",            parentId: "1",   branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "4",  code: "1030", name: "Accounts Receivable",      type: "Assets",            parentId: "1",   branch: "Head Office",  status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "5",  code: "1040", name: "Inventory",                type: "Assets",            parentId: "1",   branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "6",  code: "1050", name: "Petty Cash",               type: "Assets",            parentId: "1",   branch: "All Branches", status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-01-03" },
  { id: "7",  code: "1100", name: "Fixed Assets",             type: "Assets",            parentId: "1",   branch: "Head Office",  status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-01-03" },
  { id: "8",  code: "1110", name: "Accumulated Depreciation", type: "Assets",            parentId: "1",   branch: "Head Office",  status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-01-03" },

  // ── 2000 LIABILITIES ─────────────────────────────────────────
  { id: "10", code: "2000", name: "Liabilities",              type: "Liabilities",       parentId: null,  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "11", code: "2010", name: "Accounts Payable",         type: "Liabilities",       parentId: "10",  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "12", code: "2020", name: "VAT Payable",              type: "Liabilities",       parentId: "10",  branch: "Head Office",  status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "13", code: "2030", name: "Salaries Payable",         type: "Liabilities",       parentId: "10",  branch: "Head Office",  status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "14", code: "2040", name: "Accrued Expenses",         type: "Liabilities",       parentId: "10",  branch: "Head Office",  status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-02-01" },

  // ── 3000 EQUITY ──────────────────────────────────────────────
  { id: "20", code: "3000", name: "Equity",                   type: "Equity",            parentId: null,  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "21", code: "3010", name: "Owner Capital",            type: "Equity",            parentId: "20",  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "22", code: "3020", name: "Retained Earnings",        type: "Equity",            parentId: "20",  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },

  // ── 4000 REVENUE ─────────────────────────────────────────────
  { id: "30", code: "4000", name: "Revenue",                  type: "Revenue",           parentId: null,  branch: "All Branches", status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "31", code: "4010", name: "Dine In Sales",            type: "Revenue",           parentId: "30",  branch: "All Branches", status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "32", code: "4020", name: "Takeaway Sales",           type: "Revenue",           parentId: "30",  branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "33", code: "4030", name: "Delivery Sales",           type: "Revenue",           parentId: "30",  branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "34", code: "4040", name: "Beverage Sales",           type: "Revenue",           parentId: "30",  branch: "All Branches", status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-01-03" },
  { id: "35", code: "4050", name: "Other Income",             type: "Revenue",           parentId: "30",  branch: "Head Office",  status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-01-03" },

  // ── 5000 COST OF GOODS SOLD ──────────────────────────────────
  { id: "40", code: "5000", name: "Cost of Goods Sold",       type: "Cost of Goods Sold", parentId: null,  branch: "All Branches", status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "41", code: "5010", name: "Food Cost",                type: "Cost of Goods Sold", parentId: "40",  branch: "All Branches", status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "42", code: "5020", name: "Beverage Cost",            type: "Cost of Goods Sold", parentId: "40",  branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "43", code: "5030", name: "Packaging Cost",           type: "Cost of Goods Sold", parentId: "40",  branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },

  // ── 6000 OPERATING EXPENSES ──────────────────────────────────
  { id: "50", code: "6000", name: "Operating Expenses",       type: "Expenses",          parentId: null,  branch: "All Branches", status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "51", code: "6010", name: "Salaries",                 type: "Expenses",          parentId: "50",  branch: "All Branches", status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
  { id: "52", code: "6020", name: "Rent",                     type: "Expenses",          parentId: "50",  branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "53", code: "6030", name: "Utilities",                type: "Expenses",          parentId: "50",  branch: "All Branches", status: "Active",   createdBy: "Fatima Hassan",     createdDate: "2025-01-02" },
  { id: "54", code: "6040", name: "Repairs & Maintenance",    type: "Expenses",          parentId: "50",  branch: "All Branches", status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-02-01" },
  { id: "55", code: "6050", name: "Cleaning Supplies",        type: "Expenses",          parentId: "50",  branch: "All Branches", status: "Active",   createdBy: "Yousuf Al-Mannai",  createdDate: "2025-02-01" },
  { id: "56", code: "6060", name: "Marketing",                type: "Expenses",          parentId: "50",  branch: "Head Office",  status: "Active",   createdBy: "Noor Al-Khalifa",   createdDate: "2025-02-15" },
  { id: "57", code: "6070", name: "Office Expenses",          type: "Expenses",          parentId: "50",  branch: "Head Office",  status: "Active",   createdBy: "Noor Al-Khalifa",   createdDate: "2025-02-15" },
  { id: "58", code: "6080", name: "Fuel & Transportation",    type: "Expenses",          parentId: "50",  branch: "All Branches", status: "Active",   createdBy: "Noor Al-Khalifa",   createdDate: "2025-03-01" },

  // ── 7000 OTHER INCOME ────────────────────────────────────────
  { id: "60", code: "7000", name: "Other Income",             type: "Other Income",      parentId: null,  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },

  // ── 8000 OTHER EXPENSES ──────────────────────────────────────
  { id: "70", code: "8000", name: "Other Expenses",           type: "Other Expenses",    parentId: null,  branch: "Head Office",  status: "Active",   createdBy: "Ahmed Al-Rashid",   createdDate: "2025-01-01" },
];

export const ACCOUNT_TYPE_COLORS: Record<AccountType, string> = {
  "Assets":              "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800",
  "Liabilities":         "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-400 dark:border-rose-800",
  "Equity":              "bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-400 dark:border-purple-800",
  "Revenue":             "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  "Cost of Goods Sold":  "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  "Expenses":            "bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800",
  "Other Income":        "bg-teal-100 text-teal-700 border-teal-200 dark:bg-teal-900/30 dark:text-teal-400 dark:border-teal-800",
  "Other Expenses":      "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
};

MOCK_ACCOUNTS.length = 0;
