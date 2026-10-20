export const BRANCHES = [
  "Head Office",
  "Restaurant 1",
  "Restaurant 2",
  "Restaurant 3",
  "Restaurant 4",
  "Restaurant 5",
  "Restaurant 6",
  "Restaurant 7",
  "Restaurant 8",
];

export const VOUCHER_TYPES = [
  { code: "JV", label: "Journal Voucher" },
  { code: "PV", label: "Payment Voucher" },
  { code: "RV", label: "Receipt Voucher" },
  { code: "BP", label: "Bank Payment" },
  { code: "BR", label: "Bank Receipt" },
  { code: "CP", label: "Cash Payment" },
  { code: "CR", label: "Cash Receipt" },
  { code: "SI", label: "Sales Invoice" },
  { code: "PI", label: "Purchase Invoice" },
];

export const COST_CENTERS = [
  "Operations",
  "Administration",
  "Marketing",
  "Procurement",
  "Human Resources",
  "Kitchen",
  "Finance",
];

export type JournalStatus = "Draft" | "Pending Approval" | "Approved" | "Posted" | "Cancelled";

export interface ApprovalHistory {
  user: string;
  date: string;
  action: string;
  remarks: string;
}

export interface JournalLine {
  id: string;
  accountId: string;
  description: string;
  debit: string;
  credit: string;
  costCenter: string;
  branch: string;
}

export interface JournalEntry {
  id: string;
  no: string;
  date: string;
  branch: string;
  voucherType: string;
  referenceNo: string;
  description: string;
  status: JournalStatus;
  total: number;
  createdBy: string;
  createdDate: string;
  modifiedBy: string;
  modifiedDate: string;
  approvedBy: string;
  postedBy: string;
  postingDate: string;
  lines: JournalLine[];
  approvalHistory: ApprovalHistory[];
}

export const STATUS_COLORS: Record<JournalStatus, string> = {
  Draft:            "bg-muted text-muted-foreground border-border",
  "Pending Approval": "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  Approved:         "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400",
  Posted:           "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
  Cancelled:        "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
};

export const MOCK_JOURNAL_ENTRIES: JournalEntry[] = [
  {
    id: "1", no: "JV-2026-0001", date: "2026-06-01", branch: "Head Office",
    voucherType: "JV", referenceNo: "REF-001", description: "Initial Capital Investment",
    status: "Posted", total: 150000.000, createdBy: "Ahmed Al-Rashid", createdDate: "2026-06-01",
    modifiedBy: "Ahmed Al-Rashid", modifiedDate: "2026-06-01",
    approvedBy: "Mohammed Al-Bukhari", postedBy: "Ahmed Al-Rashid", postingDate: "2026-06-01",
    lines: [
      { id: "l1", accountId: "3",  description: "Capital deposit - NBB Bank", debit: "150000.000", credit: "",        costCenter: "Finance",       branch: "Head Office" },
      { id: "l2", accountId: "21", description: "Owner capital contribution",  debit: "",           credit: "150000.000", costCenter: "Finance",       branch: "Head Office" },
    ],
    approvalHistory: [
      { user: "Ahmed Al-Rashid",    date: "2026-06-01", action: "Submitted",  remarks: "Initial capital entry for FY2026" },
      { user: "Mohammed Al-Bukhari",date: "2026-06-01", action: "Approved",   remarks: "Verified against bank statement" },
      { user: "Ahmed Al-Rashid",    date: "2026-06-01", action: "Posted",     remarks: "Posted to GL" },
    ],
  },
  {
    id: "2", no: "JV-2026-0002", date: "2026-06-02", branch: "Restaurant 1",
    voucherType: "PI", referenceNo: "PO-2026-0012", description: "Inventory Purchase – Fresh Produce",
    status: "Posted", total: 8750.500, createdBy: "Fatima Hassan", createdDate: "2026-06-02",
    modifiedBy: "Fatima Hassan", modifiedDate: "2026-06-02",
    approvedBy: "Yousuf Al-Mannai", postedBy: "Fatima Hassan", postingDate: "2026-06-02",
    lines: [
      { id: "l1", accountId: "5",  description: "Fresh produce – weekly stock",  debit: "8750.500", credit: "",          costCenter: "Kitchen",       branch: "Restaurant 1" },
      { id: "l2", accountId: "11", description: "Payable to Al-Waha Suppliers",  debit: "",          credit: "8750.500", costCenter: "Procurement",   branch: "Restaurant 1" },
    ],
    approvalHistory: [
      { user: "Fatima Hassan",   date: "2026-06-02", action: "Submitted",  remarks: "Matched to PO-2026-0012" },
      { user: "Yousuf Al-Mannai",date: "2026-06-02", action: "Approved",   remarks: "PO verified" },
      { user: "Fatima Hassan",   date: "2026-06-02", action: "Posted",     remarks: "" },
    ],
  },
  {
    id: "3", no: "JV-2026-0003", date: "2026-06-03", branch: "Restaurant 1",
    voucherType: "CR", referenceNo: "POS-2026-0601", description: "Daily Sales – Dine In & Delivery",
    status: "Posted", total: 4285.750, createdBy: "Noor Al-Khalifa", createdDate: "2026-06-03",
    modifiedBy: "Noor Al-Khalifa", modifiedDate: "2026-06-03",
    approvedBy: "Ahmed Al-Rashid", postedBy: "Noor Al-Khalifa", postingDate: "2026-06-03",
    lines: [
      { id: "l1", accountId: "2",  description: "Cash received from POS",   debit: "3121.500", credit: "",          costCenter: "Operations",    branch: "Restaurant 1" },
      { id: "l2", accountId: "4",  description: "Card/BenefitPay receipts",  debit: "1164.250", credit: "",          costCenter: "Operations",    branch: "Restaurant 1" },
      { id: "l3", accountId: "31", description: "Dine in revenue",           debit: "",          credit: "2890.000", costCenter: "Operations",    branch: "Restaurant 1" },
      { id: "l4", accountId: "33", description: "Delivery revenue – Talabat",debit: "",          credit: "1395.750", costCenter: "Operations",    branch: "Restaurant 1" },
    ],
    approvalHistory: [
      { user: "Noor Al-Khalifa", date: "2026-06-03", action: "Submitted",  remarks: "End of day settlement" },
      { user: "Ahmed Al-Rashid", date: "2026-06-03", action: "Approved",   remarks: "" },
      { user: "Noor Al-Khalifa", date: "2026-06-03", action: "Posted",     remarks: "" },
    ],
  },
  {
    id: "4", no: "JV-2026-0004", date: "2026-06-10", branch: "Head Office",
    voucherType: "BP", referenceNo: "PAY-2026-0610", description: "June Staff Salaries",
    status: "Posted", total: 28500.000, createdBy: "Yousuf Al-Mannai", createdDate: "2026-06-10",
    modifiedBy: "Yousuf Al-Mannai", modifiedDate: "2026-06-10",
    approvedBy: "Mohammed Al-Bukhari", postedBy: "Yousuf Al-Mannai", postingDate: "2026-06-10",
    lines: [
      { id: "l1", accountId: "51", description: "June salaries – all branches",  debit: "28500.000", credit: "",           costCenter: "Human Resources", branch: "Head Office" },
      { id: "l2", accountId: "3",  description: "Bank transfer NBB",             debit: "",           credit: "28500.000", costCenter: "Finance",          branch: "Head Office" },
    ],
    approvalHistory: [
      { user: "Yousuf Al-Mannai",   date: "2026-06-08", action: "Submitted",  remarks: "June payroll run" },
      { user: "Mohammed Al-Bukhari",date: "2026-06-09", action: "Approved",   remarks: "Approved per HR payroll report" },
      { user: "Yousuf Al-Mannai",   date: "2026-06-10", action: "Posted",     remarks: "WPS transfer confirmed" },
    ],
  },
  {
    id: "5", no: "JV-2026-0005", date: "2026-06-15", branch: "Restaurant 3",
    voucherType: "CP", referenceNo: "PETTY-0615", description: "Petty Cash – Cleaning Supplies",
    status: "Posted", total: 145.750, createdBy: "Noor Al-Khalifa", createdDate: "2026-06-15",
    modifiedBy: "Noor Al-Khalifa", modifiedDate: "2026-06-15",
    approvedBy: "Fatima Hassan", postedBy: "Noor Al-Khalifa", postingDate: "2026-06-15",
    lines: [
      { id: "l1", accountId: "55", description: "Cleaning supplies purchase",  debit: "145.750", credit: "",          costCenter: "Operations",  branch: "Restaurant 3" },
      { id: "l2", accountId: "6",  description: "Petty cash payment",          debit: "",          credit: "145.750", costCenter: "Operations",  branch: "Restaurant 3" },
    ],
    approvalHistory: [
      { user: "Noor Al-Khalifa", date: "2026-06-15", action: "Submitted",  remarks: "" },
      { user: "Fatima Hassan",   date: "2026-06-15", action: "Approved",   remarks: "" },
      { user: "Noor Al-Khalifa", date: "2026-06-15", action: "Posted",     remarks: "" },
    ],
  },
  {
    id: "6", no: "JV-2026-0006", date: "2026-06-20", branch: "Head Office",
    voucherType: "JV", referenceNo: "VAT-Q2-2026", description: "Q2 2026 VAT Provision – 10%",
    status: "Approved", total: 6420.500, createdBy: "Ahmed Al-Rashid", createdDate: "2026-06-20",
    modifiedBy: "Ahmed Al-Rashid", modifiedDate: "2026-06-21",
    approvedBy: "Mohammed Al-Bukhari", postedBy: "", postingDate: "",
    lines: [
      { id: "l1", accountId: "31", description: "VAT on dine in sales",      debit: "3850.000", credit: "",          costCenter: "Finance",  branch: "Head Office" },
      { id: "l2", accountId: "33", description: "VAT on delivery sales",      debit: "2570.500", credit: "",          costCenter: "Finance",  branch: "Head Office" },
      { id: "l3", accountId: "12", description: "VAT payable – NBR filing",   debit: "",          credit: "6420.500", costCenter: "Finance",  branch: "Head Office" },
    ],
    approvalHistory: [
      { user: "Ahmed Al-Rashid",    date: "2026-06-20", action: "Submitted",  remarks: "Pending post to GL after NBR filing" },
      { user: "Mohammed Al-Bukhari",date: "2026-06-21", action: "Approved",   remarks: "Tax team reviewed" },
    ],
  },
  {
    id: "7", no: "JV-2026-0007", date: "2026-06-25", branch: "Restaurant 5",
    voucherType: "PV", referenceNo: "RENT-JUN-R5", description: "June Rent – Restaurant 5",
    status: "Pending Approval", total: 3200.000, createdBy: "Fatima Hassan", createdDate: "2026-06-25",
    modifiedBy: "Fatima Hassan", modifiedDate: "2026-06-25",
    approvedBy: "", postedBy: "", postingDate: "",
    lines: [
      { id: "l1", accountId: "52", description: "Monthly rent – Seef District",  debit: "3200.000", credit: "",          costCenter: "Operations",  branch: "Restaurant 5" },
      { id: "l2", accountId: "3",  description: "Bank payment",                  debit: "",          credit: "3200.000", costCenter: "Finance",      branch: "Head Office" },
    ],
    approvalHistory: [
      { user: "Fatima Hassan", date: "2026-06-25", action: "Submitted",  remarks: "Lease agreement attached" },
    ],
  },
  {
    id: "8", no: "JV-2026-0008", date: "2026-07-01", branch: "Restaurant 2",
    voucherType: "JV", referenceNo: "", description: "Monthly Depreciation – Kitchen Equipment",
    status: "Draft", total: 1250.000, createdBy: "Yousuf Al-Mannai", createdDate: "2026-07-01",
    modifiedBy: "", modifiedDate: "",
    approvedBy: "", postedBy: "", postingDate: "",
    lines: [
      { id: "l1", accountId: "8",  description: "Accumulated depreciation – equipment",  debit: "1250.000", credit: "",          costCenter: "Operations",  branch: "Restaurant 2" },
      { id: "l2", accountId: "7",  description: "Fixed assets contra",                   debit: "",          credit: "1250.000", costCenter: "Finance",      branch: "Head Office" },
    ],
    approvalHistory: [],
  },
];

export interface LedgerEntry {
  id: string;
  date: string;
  voucherNo: string;
  branch: string;
  voucherType: string;
  accountId: string;
  description: string;
  debit: number;
  credit: number;
  createdBy: string;
  status: "Posted" | "Draft";
}

export const MOCK_LEDGER_ENTRIES: LedgerEntry[] = [
  { id: "1",  date: "2026-06-01", voucherNo: "JV-2026-0001", branch: "Head Office",  voucherType: "JV", accountId: "3",  description: "Capital deposit – NBB Bank",         debit: 150000.000, credit: 0,         createdBy: "Ahmed Al-Rashid",   status: "Posted" },
  { id: "2",  date: "2026-06-01", voucherNo: "JV-2026-0001", branch: "Head Office",  voucherType: "JV", accountId: "21", description: "Owner capital contribution",          debit: 0,          credit: 150000.000,createdBy: "Ahmed Al-Rashid",   status: "Posted" },

  { id: "3",  date: "2026-06-02", voucherNo: "JV-2026-0002", branch: "Restaurant 1", voucherType: "PI", accountId: "5",  description: "Fresh produce – weekly stock",       debit: 8750.500,   credit: 0,         createdBy: "Fatima Hassan",     status: "Posted" },
  { id: "4",  date: "2026-06-02", voucherNo: "JV-2026-0002", branch: "Restaurant 1", voucherType: "PI", accountId: "11", description: "Payable to Al-Waha Suppliers",       debit: 0,          credit: 8750.500,  createdBy: "Fatima Hassan",     status: "Posted" },

  { id: "5",  date: "2026-06-03", voucherNo: "JV-2026-0003", branch: "Restaurant 1", voucherType: "CR", accountId: "2",  description: "Cash received from POS",             debit: 3121.500,   credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "6",  date: "2026-06-03", voucherNo: "JV-2026-0003", branch: "Restaurant 1", voucherType: "CR", accountId: "4",  description: "Card/BenefitPay receipts",            debit: 1164.250,   credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "7",  date: "2026-06-03", voucherNo: "JV-2026-0003", branch: "Restaurant 1", voucherType: "CR", accountId: "31", description: "Dine in revenue",                    debit: 0,          credit: 2890.000,  createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "8",  date: "2026-06-03", voucherNo: "JV-2026-0003", branch: "Restaurant 1", voucherType: "CR", accountId: "33", description: "Delivery revenue – Talabat",          debit: 0,          credit: 1395.750,  createdBy: "Noor Al-Khalifa",   status: "Posted" },

  { id: "9",  date: "2026-06-04", voucherNo: "JV-2026-0003B",branch: "Restaurant 2", voucherType: "CR", accountId: "2",  description: "Cash received – Restaurant 2",       debit: 2840.000,   credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "10", date: "2026-06-04", voucherNo: "JV-2026-0003B",branch: "Restaurant 2", voucherType: "CR", accountId: "31", description: "Dine in revenue – Restaurant 2",     debit: 0,          credit: 2840.000,  createdBy: "Noor Al-Khalifa",   status: "Posted" },

  { id: "11", date: "2026-06-05", voucherNo: "JV-2026-0004",  branch: "Restaurant 3", voucherType: "CR", accountId: "2",  description: "Cash – Restaurant 3",               debit: 1975.250,   credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "12", date: "2026-06-05", voucherNo: "JV-2026-0004",  branch: "Restaurant 3", voucherType: "CR", accountId: "32", description: "Takeaway sales – R3",               debit: 0,          credit: 1975.250,  createdBy: "Noor Al-Khalifa",   status: "Posted" },

  { id: "13", date: "2026-06-10", voucherNo: "JV-2026-0005",  branch: "Head Office",  voucherType: "BP", accountId: "51", description: "June salaries – all branches",      debit: 28500.000,  credit: 0,         createdBy: "Yousuf Al-Mannai",  status: "Posted" },
  { id: "14", date: "2026-06-10", voucherNo: "JV-2026-0005",  branch: "Head Office",  voucherType: "BP", accountId: "3",  description: "Bank transfer NBB",                 debit: 0,          credit: 28500.000, createdBy: "Yousuf Al-Mannai",  status: "Posted" },

  { id: "15", date: "2026-06-12", voucherNo: "JV-2026-0006",  branch: "Restaurant 4", voucherType: "BP", accountId: "52", description: "June rent – Restaurant 4",          debit: 2800.000,   credit: 0,         createdBy: "Fatima Hassan",     status: "Posted" },
  { id: "16", date: "2026-06-12", voucherNo: "JV-2026-0006",  branch: "Restaurant 4", voucherType: "BP", accountId: "3",  description: "Bank payment – rent",               debit: 0,          credit: 2800.000,  createdBy: "Fatima Hassan",     status: "Posted" },

  { id: "17", date: "2026-06-15", voucherNo: "JV-2026-0007",  branch: "Restaurant 5", voucherType: "BP", accountId: "53", description: "Utilities – BATELCO + MEW",         debit: 620.000,    credit: 0,         createdBy: "Yousuf Al-Mannai",  status: "Posted" },
  { id: "18", date: "2026-06-15", voucherNo: "JV-2026-0007",  branch: "Restaurant 5", voucherType: "BP", accountId: "3",  description: "Utilities bank transfer",            debit: 0,          credit: 620.000,   createdBy: "Yousuf Al-Mannai",  status: "Posted" },

  { id: "19", date: "2026-06-15", voucherNo: "JV-2026-0008",  branch: "Restaurant 3", voucherType: "CP", accountId: "55", description: "Cleaning supplies – petty cash",    debit: 145.750,    credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "20", date: "2026-06-15", voucherNo: "JV-2026-0008",  branch: "Restaurant 3", voucherType: "CP", accountId: "6",  description: "Petty cash payment",                debit: 0,          credit: 145.750,   createdBy: "Noor Al-Khalifa",   status: "Posted" },

  { id: "21", date: "2026-06-18", voucherNo: "JV-2026-0009",  branch: "Head Office",  voucherType: "JV", accountId: "56", description: "Social media marketing – June",     debit: 1800.000,   credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "22", date: "2026-06-18", voucherNo: "JV-2026-0009",  branch: "Head Office",  voucherType: "JV", accountId: "3",  description: "Agency fee payment",                debit: 0,          credit: 1800.000,  createdBy: "Noor Al-Khalifa",   status: "Posted" },

  { id: "23", date: "2026-06-20", voucherNo: "JV-2026-0010",  branch: "Head Office",  voucherType: "JV", accountId: "31", description: "VAT on dine in sales – Q2",         debit: 3850.000,   credit: 0,         createdBy: "Ahmed Al-Rashid",   status: "Posted" },
  { id: "24", date: "2026-06-20", voucherNo: "JV-2026-0010",  branch: "Head Office",  voucherType: "JV", accountId: "12", description: "VAT payable – NBR filing",           debit: 0,          credit: 6420.500,  createdBy: "Ahmed Al-Rashid",   status: "Posted" },
  { id: "25", date: "2026-06-20", voucherNo: "JV-2026-0010",  branch: "Head Office",  voucherType: "JV", accountId: "33", description: "VAT on delivery sales – Q2",        debit: 2570.500,   credit: 0,         createdBy: "Ahmed Al-Rashid",   status: "Posted" },

  { id: "26", date: "2026-06-22", voucherNo: "JV-2026-0011",  branch: "Restaurant 6", voucherType: "CR", accountId: "2",  description: "Weekend revenue – R6",              debit: 3650.000,   credit: 0,         createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "27", date: "2026-06-22", voucherNo: "JV-2026-0011",  branch: "Restaurant 6", voucherType: "CR", accountId: "31", description: "Dine in – R6",                      debit: 0,          credit: 2100.000,  createdBy: "Noor Al-Khalifa",   status: "Posted" },
  { id: "28", date: "2026-06-22", voucherNo: "JV-2026-0011",  branch: "Restaurant 6", voucherType: "CR", accountId: "34", description: "Beverage revenue – R6",             debit: 0,          credit: 1550.000,  createdBy: "Noor Al-Khalifa",   status: "Posted" },

  { id: "29", date: "2026-06-30", voucherNo: "JV-2026-0012",  branch: "Head Office",  voucherType: "JV", accountId: "8",  description: "Monthly depreciation – kitchen",    debit: 1250.000,   credit: 0,         createdBy: "Yousuf Al-Mannai",  status: "Draft"  },
  { id: "30", date: "2026-06-30", voucherNo: "JV-2026-0012",  branch: "Head Office",  voucherType: "JV", accountId: "7",  description: "Fixed assets contra entry",         debit: 0,          credit: 1250.000,  createdBy: "Yousuf Al-Mannai",  status: "Draft"  },
];

export function formatBHD(amount: number): string {
  return "BHD " + amount.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

// Keep the finance workflows available without shipping sample ledger rows.
MOCK_JOURNAL_ENTRIES.length = 0;
MOCK_LEDGER_ENTRIES.length = 0;
