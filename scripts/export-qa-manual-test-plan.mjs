// Generate the MNB ERP Manual Test Plan & End-to-End QA Workbook (.xlsx)
// Usage: node scripts/export-qa-manual-test-plan.mjs [output.xlsx]
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const XLSX = createRequire(
  new URL("../artifacts/restaurant-management/package.json", import.meta.url),
)("xlsx");

const output = process.argv[2] ?? "deliverables/MNB_ERP_Manual_QA_Test_Plan.xlsx";

const workbook = XLSX.utils.book_new();

// ---------------------------------------------------------------------------
// Sheet 1: Test Plan & Setup
// ---------------------------------------------------------------------------
const testPlanRows = [
  ["MNB (Mohammed Noor Bukhari Restaurant) ERP — Manual Test Plan & QA Procedure"],
  [],
  ["PROJECT DETAILS"],
  ["Project", "MNB — Mohammed Noor Bukhari Restaurant (8-Outlet Chain)"],
  ["Module Under Test", "Core Accounting & Financial Management (Vouchers, Ledgers, Purchasing/P2P, Inventory, POS, Financial Reports)"],
  ["Environment", "Staging on Replit (Isolated Development/Staging DB — NEVER run QA vouchers against Production)"],
  ["Staging URL", "https://ec79a749-47b6-469e-b020-92a7cd7d9480-00-2til71s7eorxk.pike.replit.dev/"],
  ["Currency", "BHD (3 decimal places, e.g., BHD 10.000)"],
  ["Active Outlets (8)", "Hoora, Muharraq, Juffair, Isa Town, Zallaq, Riffa, Nuwaidrat, Budaiya"],
  ["Retired / Dummy Outlets (Must NOT Appear)", "Head Office, Central Kitchen, Adliya Block 338"],
  [],
  ["QA IMPLEMENTATION NOTES"],
  ["Cash Flow", "Cash liquidity is tracked via Accounts & Finance > Cash & Bank Ledger, Daily Cash Closing, and Bank Reconciliation. Log a requirement gap in Defect Log if a standalone Cash Flow Statement is required."],
  ["Contra Entries", "Cash-to-Bank, Bank-to-Cash, and Petty Cash refills are recorded via Accounts & Finance > Journal Entries (balanced transfer) or Accounts & Finance > Petty Cash (Refill)."],
  ["Auto-Posting Voucher Codes", "JV (accruals/adjustments), PV (cash payments), BPV (bank payments), RV (cash receipts), BRV (bank/card receipts), CN (returns/credit notes)."],
  ["Baseline Capture", "Before executing Module B, capture baseline Trial Balance, P&L, Balance Sheet (Consolidated + Hoora + Muharraq), and Stock Valuation."],
  [],
  ["TEST ROLES & ACCOUNTS", "Assigned Scope", "Primary QA Responsibilities"],
  ["Admin", "All Branches (8 outlets)", "Master setup, users/roles, approvals, consolidated reports"],
  ["Accountant", "All Branches (8 outlets)", "COA, account mappings, JVs/Contra, approvals, GL, TB, P&L, BS, Bank Rec, VAT"],
  ["Outlet Manager (Hoora) — qa_mgr_hoora", "Hoora only", "PO, GRN, stock transfer out, wastage request, Hoora outlet reports"],
  ["Outlet Manager (Muharraq) — qa_mgr_muharraq", "Muharraq only", "Receive stock transfer, Muharraq outlet verification, cross-outlet check"],
  ["Cashier (Hoora) — qa_cashier_hoora", "Hoora only", "POS Terminal sales, returns, Daily Cash Closing"],
  [],
  ["STANDARD TEST DATA PACK (Prefix all new records with QA-)"],
  ["Supplier", "QA Gulf Food Trading (Category: Food & Beverages, Status: Active)"],
  ["Customer", "QA Al Noor Catering (Status: Active)"],
  ["Raw Material Item", "QA Basmati Rice 10kg (Unit: kg, Unit Cost: BHD 0.800, Reorder Level: 5, Opening Stock: 0)"],
  ["Menu Item & Recipe", "QA Chicken Bukhari (Price: BHD 2.500, VAT: Standard Rated 10%, Recipe: 0.25 kg QA Basmati Rice 10kg)"],
  ["Primary Test Outlets", "Hoora (Outlet A) and Muharraq (Outlet B)"],
  [],
  ["ENTRY & EXIT CRITERIA"],
  ["Entry Criteria", "Staging build running; both API Server and Web App healthy; 8 outlets active; 4-level COA loaded with 0 orphans; VAT (10%) configured; Hoora & Muharraq finance mappings active; test user credentials ready."],
  ["Exit Criteria", "100% Critical/High TCs executed & Passed; 0 open Sev-1/Sev-2 defects; Trial Balance balanced (Debits = Credits) for every outlet and Consolidated; Balance Sheet balanced (Assets = Liabilities + Equity); all reconciliations within BHD 0.000 variance."],
];

const wsPlan = XLSX.utils.aoa_to_sheet(testPlanRows);
wsPlan["!cols"] = [{ wch: 36 }, { wch: 28 }, { wch: 92 }];
XLSX.utils.book_append_sheet(workbook, wsPlan, "Test Plan & Setup");

// ---------------------------------------------------------------------------
// Sheet 2: Execution Summary (Dynamic Formulas)
// ---------------------------------------------------------------------------
const summaryRows = [
  ["MNB ERP — QA Execution Summary Dashboard"],
  ["Update the Status column (Pass / Fail / Blocked / Not Run) on the test sheets; totals below recalculate automatically."],
  [],
  ["Module / Sheet", "Total TCs", "Passed", "Failed", "Blocked", "Not Run", "Pass Rate"],
  [
    "A. Master Setup",
    { f: 'COUNTIF(\'E2E Test Cases\'!B2:B100,"A. Master Setup")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"A. Master Setup",\'E2E Test Cases\'!J2:J100,"Pass")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"A. Master Setup",\'E2E Test Cases\'!J2:J100,"Fail")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"A. Master Setup",\'E2E Test Cases\'!J2:J100,"Blocked")' },
    { f: 'B5-C5-D5-E5' },
    { f: 'IF(B5=0,0,C5/B5)', z: "0.0%" },
  ],
  [
    "B. Vouchers & P2P",
    { f: 'COUNTIF(\'E2E Test Cases\'!B2:B100,"B. Vouchers & P2P")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"B. Vouchers & P2P",\'E2E Test Cases\'!J2:J100,"Pass")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"B. Vouchers & P2P",\'E2E Test Cases\'!J2:J100,"Fail")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"B. Vouchers & P2P",\'E2E Test Cases\'!J2:J100,"Blocked")' },
    { f: 'B6-C6-D6-E6' },
    { f: 'IF(B6=0,0,C6/B6)', z: "0.0%" },
  ],
  [
    "C. Inventory & Transfers",
    { f: 'COUNTIF(\'E2E Test Cases\'!B2:B100,"C. Inventory & Transfers")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"C. Inventory & Transfers",\'E2E Test Cases\'!J2:J100,"Pass")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"C. Inventory & Transfers",\'E2E Test Cases\'!J2:J100,"Fail")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"C. Inventory & Transfers",\'E2E Test Cases\'!J2:J100,"Blocked")' },
    { f: 'B7-C7-D7-E7' },
    { f: 'IF(B7=0,0,C7/B7)', z: "0.0%" },
  ],
  [
    "D. POS & Cash Closing",
    { f: 'COUNTIF(\'E2E Test Cases\'!B2:B100,"D. POS & Cash Closing")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"D. POS & Cash Closing",\'E2E Test Cases\'!J2:J100,"Pass")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"D. POS & Cash Closing",\'E2E Test Cases\'!J2:J100,"Fail")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"D. POS & Cash Closing",\'E2E Test Cases\'!J2:J100,"Blocked")' },
    { f: 'B8-C8-D8-E8' },
    { f: 'IF(B8=0,0,C8/B8)', z: "0.0%" },
  ],
  [
    "E. Ledger Verification",
    { f: 'COUNTIF(\'E2E Test Cases\'!B2:B100,"E. Ledger Verification")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"E. Ledger Verification",\'E2E Test Cases\'!J2:J100,"Pass")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"E. Ledger Verification",\'E2E Test Cases\'!J2:J100,"Fail")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"E. Ledger Verification",\'E2E Test Cases\'!J2:J100,"Blocked")' },
    { f: 'B9-C9-D9-E9' },
    { f: 'IF(B9=0,0,C9/B9)', z: "0.0%" },
  ],
  [
    "F. Financial & Stock Reports",
    { f: 'COUNTIF(\'E2E Test Cases\'!B2:B100,"F. Financial & Stock Reports")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"F. Financial & Stock Reports",\'E2E Test Cases\'!J2:J100,"Pass")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"F. Financial & Stock Reports",\'E2E Test Cases\'!J2:J100,"Fail")' },
    { f: 'COUNTIFS(\'E2E Test Cases\'!B2:B100,"F. Financial & Stock Reports",\'E2E Test Cases\'!J2:J100,"Blocked")' },
    { f: 'B10-C10-D10-E10' },
    { f: 'IF(B10=0,0,C10/B10)', z: "0.0%" },
  ],
  [
    "G. Cross-Module Reconciliation",
    { f: 'COUNTA(\'Reconciliation Checks\'!A2:A50)' },
    { f: 'COUNTIF(\'Reconciliation Checks\'!F2:F50,"Pass")' },
    { f: 'COUNTIF(\'Reconciliation Checks\'!F2:F50,"Fail")' },
    { f: 'COUNTIF(\'Reconciliation Checks\'!F2:F50,"Blocked")' },
    { f: 'B11-C11-D11-E11' },
    { f: 'IF(B11=0,0,C11/B11)', z: "0.0%" },
  ],
  [
    "H. Negative & Multi-Outlet",
    { f: 'COUNTA(\'Negative & Multi-Outlet\'!A2:A50)' },
    { f: 'COUNTIF(\'Negative & Multi-Outlet\'!F2:F50,"Pass")' },
    { f: 'COUNTIF(\'Negative & Multi-Outlet\'!F2:F50,"Fail")' },
    { f: 'COUNTIF(\'Negative & Multi-Outlet\'!F2:F50,"Blocked")' },
    { f: 'B12-C12-D12-E12' },
    { f: 'IF(B12=0,0,C12/B12)', z: "0.0%" },
  ],
  [
    "TOTAL",
    { f: "SUM(B5:B12)" },
    { f: "SUM(C5:C12)" },
    { f: "SUM(D5:D12)" },
    { f: "SUM(E5:E12)" },
    { f: "SUM(F5:F12)" },
    { f: "IF(B13=0,0,C13/B13)", z: "0.0%" },
  ],
  [],
  ["OPEN DEFECTS BY SEVERITY", "Count"],
  ["Sev-1 (Blocker / Accounting Mismatch)", { f: 'COUNTIFS(\'Defect Log\'!H2:H200,"Open",\'Defect Log\'!I2:I200,"Sev-1")' }],
  ["Sev-2 (Major Functional)", { f: 'COUNTIFS(\'Defect Log\'!H2:H200,"Open",\'Defect Log\'!I2:I200,"Sev-2")' }],
  ["Sev-3 (Minor)", { f: 'COUNTIFS(\'Defect Log\'!H2:H200,"Open",\'Defect Log\'!I2:I200,"Sev-3")' }],
  ["Sev-4 (Cosmetic / UX)", { f: 'COUNTIFS(\'Defect Log\'!H2:H200,"Open",\'Defect Log\'!I2:I200,"Sev-4")' }],
  ["Total Open Defects", { f: "SUM(B16:B19)" }],
];

const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
wsSummary["!cols"] = [{ wch: 36 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
XLSX.utils.book_append_sheet(workbook, wsSummary, "Execution Summary");

// ---------------------------------------------------------------------------
// Sheet 3: E2E Test Cases (Modules A-F)
// ---------------------------------------------------------------------------
const e2eHeader = [
  "Test ID",
  "Module",
  "Scenario / Objective",
  "Role",
  "Outlet Scope",
  "Pre-Conditions",
  "Step-by-Step Navigation & Input Data",
  "Expected Result",
  "Where Effect Must Reflect",
  "Status",
  "Actual Result",
  "Tester",
  "Date",
  "Screenshot / Ref",
];

const e2eCases = [
  [
    "TC-A01", "A. Master Setup", "Company & 8 Outlets Verification", "Admin", "All 8 Outlets",
    "Signed in as Admin on staging.",
    "1. Go to Settings > Company & Branches.\n2. Verify Company Name (Mohammed Noor Bukhari Restaurant), CR/VAT, Currency (BHD).\n3. Confirm all 8 outlets are Active: Hoora, Muharraq, Juffair, Isa Town, Zallaq, Riffa, Nuwaidrat, Budaiya.\n4. Confirm retired dummy locations (Head Office, Central Kitchen, Adliya Block 338) do NOT appear.",
    "All 8 active outlets listed; no retired/dummy locations selectable anywhere in branch dropdowns.",
    "Top-bar branch switcher; Dashboard All locations filter; all transaction branch pickers",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-A02", "A. Master Setup", "4-Level Chart of Accounts & Branch Mappings", "Admin / Accountant", "All Branches / Hoora / Muharraq",
    "4-level COA loaded.",
    "1. Go to Accounts & Finance > Chart of Accounts.\n2. Expand L1 Class > L2 Group > L3 Account Head > L4 Posting in AG Grid tree.\n3. Click Add Account > Role: Posting account (level 4), Parent: L3 head (e.g., 420900), Name: QA Test Expense, Account Code: valid 6-digit child code matching parent prefix, Classification: matching type, Branch: All Branches, Status: Active > Create Account.\n4. Open Account Mappings > Scope: Hoora & Muharraq > confirm active posting accounts mapped for Inventory, GRNI, AP, AR, Input/Output VAT, Sales, POS COGS, Cash, Bank, Petty Cash.",
    "New L4 posting account saves under its L3 head with BHD 0.000 balance; all branch finance mappings are active.",
    "Chart of Accounts tree; Journal Entries account picker; Trial Balance",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-A03", "A. Master Setup", "Tax/VAT, Payment Methods & Kitchen Warehouses", "Admin", "All 8 Outlets",
    "Signed in as Admin.",
    "1. Go to Settings > Tax & VAT Settings > confirm Standard Rated (10%) and Zero Rated (0%) are active.\n2. Go to Settings > Payment Methods > confirm Cash, Card/Benefit, Bank Transfer are active.\n3. Go to Inventory & Warehouse > Warehouse Management > verify Hoora and Muharraq stores are active.",
    "VAT rates, payment tenders, and outlet kitchen/warehouse stores are active and selectable.",
    "POS Terminal; Invoicing; Purchase Orders; GRN; Stock Transfers",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-A04", "A. Master Setup", "Centralized Items, Menu, Recipe, Supplier & Customer Setup", "Admin", "Centralized (Shared Master)",
    "Signed in as Admin.",
    "1. Raw Material: Inventory & Warehouse > Inventory Management > Add Item > Name: QA Basmati Rice 10kg, Unit: kg, Unit Cost: 0.800, Reorder: 5 > Save.\n2. Menu Item: Restaurant Operations > Menu Management > Add Menu Item > Name: QA Chicken Bukhari, Price: 2.500, VAT Treatment: Standard Rated, Status: Active > Save.\n3. Recipe: Inventory & Warehouse > Recipe Management > select QA Chicken Bukhari > add QA Basmati Rice 10kg, Qty: 0.25 kg > Save.\n4. Supplier: Purchase > Supplier Master > Add Supplier > Name: QA Gulf Food Trading, Category: Food & Beverages > Save.\n5. Customer: CRM & Loyalty > Customer Management > Add Customer > Name: QA Al Noor Catering > Save.",
    "All master records save and are visible across outlets; new shared raw material starts with 0 opening stock.",
    "POS Terminal; Purchase Orders; GRN; Back Office Invoice; Inventory Ledger",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-A05", "A. Master Setup", "Users & Outlet-Wise Role Assignment", "Admin", "Hoora, Muharraq, All",
    "Signed in as Admin.",
    "1. Go to Administration > Roles & Permissions > review Outlet Manager, Cashier, Accountant permissions.\n2. Go to Administration > User Management > confirm/create: qa_mgr_hoora (Outlet Manager, Hoora), qa_mgr_muharraq (Outlet Manager, Muharraq), qa_cashier_hoora (Cashier, Hoora), qa_accountant (Accountant, All Branches).",
    "Users save with exact branch scope and role permissions.",
    "Login session; sidebar navigation; top-bar branch switcher restrictions",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-B01", "B. Vouchers & P2P", "Purchase Flow: LPO -> GRN -> Vendor Invoice -> Payment", "Outlet Manager / Accountant", "Hoora",
    "QA Gulf Food Trading & QA Basmati Rice 10kg exist; baseline TB captured.",
    "1. PO: Purchase > Purchase Order - LPO > New PO > Branch: Hoora, Supplier: QA Gulf Food Trading, Item: QA Basmati Rice 10kg, Qty: 100, Rate: 0.800, Est. VAT: 10% (Net 80.000, Est. VAT 8.000) > Submit & Approve. Verify NO GL posting yet.\n2. GRN: Purchase > Local Purchase - Goods Receipt Note > New GRN > Link PO (item/cost locked), Received Qty: 50 (Net 40.000), Account: Hoora Inventory > Save Draft (no Create & Post button) > Verify > Post.\n3. Invoice: Purchase > Vendor Invoice Register > New Invoice > Link GRN (item/qty 50/net 40.000 prefill; invoice date editable), VAT 10% (4.000, Gross 44.000) > Finalize/Post.\n4. Payment: Purchase > Payment > Record Payment > Supplier: QA Gulf Food Trading, Branch: Hoora, Method: Bank Transfer, Allocate 44.000 to Invoice > Submit.",
    "PO: no GL debt (commitment 80.000 -> 40.000 remaining).\nGRN: Stock +50; Dr Inventory 40.000 / Cr GRNI 40.000.\nInvoice: no duplicate stock; Dr GRNI 40.000, Dr Input VAT 4.000 / Cr AP 44.000 (GRNI = 0).\nPayment (BPV): Dr AP 44.000 / Cr Bank 44.000 (AP = 0).",
    "Supplier Activity; Payable Activity Report Summary; Inventory Management; GL; TB; BS; VAT Reports",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-B02", "B. Vouchers & P2P", "Sales Voucher (Back Office Invoice) & Receipt Voucher", "Accountant", "Hoora",
    "QA Al Noor Catering exists.",
    "1. Go to Restaurant Operations > Invoicing > Back Office Invoice > New Invoice > Branch: Hoora, Customer: QA Al Noor Catering, Qty: 20, Rate: 2.500 (Net 50.000, VAT 10% 5.000, Gross 55.000) > Save & Post.\n2. Go to Accounts & Finance > Accounts Receivable > Open Invoices > confirm Amount Due = BHD 55.000.\n3. Go to Accounts & Finance > Receipt Voucher > New Receipt > Customer: QA Al Noor Catering, Branch: Hoora, Link Invoice, Method: Bank Transfer, Amount: 55.000 > Post.",
    "Invoice posts Dr AR 55.000 / Cr Sales 50.000, Cr Output VAT 5.000.\nReceipt (BRV) posts Dr Bank 55.000 / Cr AR 55.000.\nOpen Invoice balance drops to BHD 0.000 (not double-subtracted).",
    "Accounts Receivable > Open Invoices; GL; Cash & Bank Ledger; P&L; BS; VAT Reports",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-B03", "B. Vouchers & P2P", "Operating Expense Voucher (Unpaid -> Approval -> Payment)", "Outlet Manager -> Accountant", "Hoora",
    "Signed in as Hoora Manager, then Accountant/Admin.",
    "1. Go to Accounts & Finance > Expenses > New Expense > Branch: Hoora, Account: QA Test Expense, Amount: 25.000, Description: QA Hoora Electricity Test > confirm no payment method at submit; Status: Unpaid > Submit.\n2. Sign in as Admin/Accountant > Administration > Approval Workflow > Approve.\n3. Go to Accounts & Finance > Expenses > open approved expense > Record Payment > Method: Bank Transfer, Bank: Hoora Bank, Ref: QA-PAY-001 > Submit.",
    "On Approval: Dr Expense 25.000 / Cr AP 25.000 (remains Unpaid).\nOn Payment (BPV): Dr AP 25.000 / Cr Bank 25.000 (status Paid).",
    "Expenses; Approval Workflow; GL; AP; Cash & Bank Ledger; P&L; BS",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-B04", "B. Vouchers & P2P", "Manual Journal Voucher (JV) & Contra / Petty Cash Refill", "Accountant", "Muharraq & Hoora",
    "Signed in as Accountant.",
    "1. Manual JV: Accounts & Finance > Journal Entries > New Journal Entry > Branch: Muharraq, Ref: QA-JV-001 > Line 1: Dr QA Test Expense 15.000; Line 2: Cr Accrued Expenses 15.000 > Post.\n2. Contra / Refill: Accounts & Finance > Petty Cash > Refill (or balanced JV) > Branch: Hoora, Ref: QA-CONTRA-001 > Dr Hoora Petty Cash 30.000 / Cr Hoora Bank 30.000 > Post.",
    "JV posts cleanly to Muharraq; Contra moves BHD 30.000 between Asset accounts with ZERO impact on P&L.",
    "Journal Register; General Ledger; Cash & Bank Ledger; TB; P&L (JV only); BS",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-C01", "C. Inventory & Transfers", "Stock Balance, Ledger & Valuation Check After GRN", "Outlet Manager / Accountant", "Hoora",
    "TC-B01 completed (+50 kg QA Basmati Rice 10kg at 0.800).",
    "1. Switch top-bar location to Hoora.\n2. Go to Inventory & Warehouse > Inventory Management > search QA Basmati Rice 10kg > verify Qty = 50.\n3. Go to Reports > Inventory Ledger > filter QA Basmati Rice 10kg, Hoora > verify GRN receipt +50 @ 0.800 = BHD 40.000.\n4. Go to Reports > Stock Valuation > confirm Hoora includes BHD 40.000.",
    "Stock quantity (50 kg) and valuation (BHD 40.000) match posted GRN.",
    "Inventory Management; Reports > Inventory Ledger; Reports > Stock Valuation",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-C02", "C. Inventory & Transfers", "Inter-Outlet Stock Transfer (Hoora -> Muharraq)", "Outlet Managers (Hoora & Muharraq)", "Hoora -> Muharraq",
    "Hoora holds 50 kg QA Basmati Rice 10kg @ BHD 0.800.",
    "1. Go to Inventory & Warehouse > Stock Transfers > New Transfer > From: Hoora, To: Muharraq, Item: QA Basmati Rice 10kg, Qty: 20 (BHD 16.000) > Dispatch.\n2. Sign in as qa_mgr_muharraq (or Admin) > Receive/Confirm transfer at Muharraq.\n3. Check Inventory Management for Hoora (30 kg) and Muharraq (20 kg).\n4. Check General Ledger for sending and receiving legs.",
    "Hoora stock -20 (-16.000); Muharraq stock +20 (+16.000); consolidated stock unchanged at 50 kg (40.000); inter-branch clearing nets to 0.000.",
    "Stock Transfers; Inventory Management; Inventory Ledger; Stock Valuation; GL; Balance Sheet",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-C03", "C. Inventory & Transfers", "Approval-Gated Wastage Entry", "Outlet Manager -> Accountant", "Hoora",
    "Hoora holds 30 kg QA Basmati Rice 10kg.",
    "1. Go to Inventory & Warehouse > Wastage Management > Record Wastage > Branch: Hoora, Item: QA Basmati Rice 10kg, Qty: 2 (BHD 1.600), Reason: Spoilage > Submit.\n2. Confirm Hoora stock remains 30 kg while Pending Approval.\n3. Sign in as Accountant/Admin > Administration > Approval Workflow > Approve.\n4. Confirm Hoora stock drops to 28 kg and GL posts Dr Inventory Loss/Wastage 1.600 / Cr Inventory 1.600.",
    "Stock deduction and expense journal occur atomically ONLY upon Finance approval.",
    "Wastage Management; Inventory Ledger; GL; P&L; Balance Sheet",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-D01", "D. POS & Cash Closing", "POS Sale with Recipe Deduction & Auto Finance Posting", "Cashier (Hoora)", "Hoora",
    "QA Chicken Bukhari (2.500, 10% VAT, recipe 0.25 kg rice); Hoora has 28 kg rice.",
    "1. Sign in as qa_cashier_hoora > go to Restaurant Operations > POS Terminal (Branch: Hoora).\n2. Add 4 x QA Chicken Bukhari > verify Subtotal 10.000, VAT 1.000, Total 11.000.\n3. Click Checkout / Pay > Tender: Cash, Amount: 11.000 > Complete/Serve order.\n4. Check Inventory Management (Hoora): rice reduced by 1.0 kg to 27 kg.\n5. Check General Ledger: Sales journal (Dr Cash 11.000 / Cr Sales 10.000, Cr Output VAT 1.000) and COGS journal (Dr POS COGS 0.800 / Cr Inventory 0.800).",
    "POS receipt generated; stock reduced by exact recipe qty (1.0 kg); Sales, VAT, Cash, and COGS journals balanced.",
    "POS Terminal; Inventory Ledger; GL; Cash & Bank Ledger; Sales Reports; P&L; BS; VAT Reports",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-D02", "D. POS & Cash Closing", "Sales Return / Credit Note (Cooked Food — No Ingredient Restock)", "Cashier / Manager", "Hoora",
    "TC-D01 order completed (4 x QA Chicken Bukhari).",
    "1. Go to Restaurant Operations > Invoicing > Sales Returns > New Sales Return.\n2. Link TC-D01 order > return 1 x QA Chicken Bukhari (Net 2.500, VAT 0.250, Gross 2.750) > Post Credit Note (CN) and record refund payout separately if paid.\n3. Check Inventory Management (Hoora): confirm QA Basmati Rice 10kg stays 27 kg (cooked food does NOT restock raw ingredients).\n4. Check GL: Dr Sales Return/Revenue 2.500, Dr Output VAT 0.250 / Cr Cash or Refund Liability 2.750.",
    "Revenue & Output VAT reversed accurately; raw ingredient stock unchanged.",
    "Sales Returns; GL; P&L; VAT Reports; Cash & Bank Ledger",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-D03", "D. POS & Cash Closing", "Daily Cash Closing & Shift Reconciliation", "Cashier (Hoora)", "Hoora",
    "TC-D01 (+11.000 cash) & TC-D02 (-2.750 cash refund if cash payout).",
    "1. Go to Accounts & Finance > Daily Cash Closing > Branch: Hoora, Date: today.\n2. Verify Expected Cash equals today's net cash sales less cash refunds.\n3. Enter Actual Counted Cash matching Expected Cash (or test a 0.500 shortage and log via Accounts & Finance > Cashier Adjustments).\n4. Submit Cash Closing.",
    "Shift closes cleanly; any variance posts to Cash Short/Over without distorting Sales Revenue.",
    "Daily Cash Closing; Cashier Adjustments; Cash & Bank Ledger; GL",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-E01", "E. Ledger Verification", "General Ledger & Journal Register (Outlet & Consolidated)", "Accountant", "Hoora, Muharraq & All",
    "Modules B-D completed.",
    "1. Go to Accounts & Finance > Journal Register > Date: today, Branch: Hoora > confirm all B-D vouchers appear with Total Dr = Total Cr.\n2. Go to Accounts & Finance > General Ledger:\n   - Filter Hoora + Voucher Type BPV -> vendor payment (44.000) & expense payment (25.000).\n   - Filter Voucher Type CN -> sales return (2.750).\n   - Switch Branch to All Branches -> confirm Hoora entries AND Muharraq QA-JV-001 (15.000) appear together.",
    "Voucher type filters match displayed codes; outlet filters isolate outlet entries; consolidated shows all outlets.",
    "Journal Register; General Ledger",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-F01", "F. Financial & Stock Reports", "Trial Balance (Outlet-Wise & Consolidated)", "Accountant", "Hoora, Muharraq & All",
    "Modules B-E completed.",
    "1. Go to Accounts & Finance > Trial Balance.\n2. Filter Branch: Hoora -> verify Total Debits = Total Credits and account movements match Hoora GL.\n3. Filter Branch: Muharraq -> verify QA-JV-001 (15.000) and +16.000 inventory transfer appear without Hoora leakage.\n4. Filter All Branches -> verify Consolidated Total Debits = Total Credits = sum of all 8 outlets.",
    "Balanced Trial Balance at both outlet and consolidated levels with 0.000 variance.",
    "Accounts & Finance > Trial Balance",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-F02", "F. Financial & Stock Reports", "Profit & Loss Statement (Outlet-Wise & Consolidated)", "Accountant", "Hoora, Muharraq & All",
    "Baseline P&L recorded.",
    "1. Go to Accounts & Finance > Profit & Loss.\n2. Filter Hoora (today): Revenue delta = +57.500 (+50.000 invoice +10.000 POS -2.500 return); COGS delta = +0.800; Expenses delta = +26.600 (+25.000 expense +1.600 wastage); Contra/PO/GRN/Payments excluded.\n3. Filter Muharraq: Expense delta = +15.000.\n4. Filter All Branches: Consolidated Net Profit delta = Hoora + Muharraq.",
    "P&L movements match posted income/COGS/expense journals exactly.",
    "Accounts & Finance > Profit & Loss; Dashboard Executive Overview",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-F03", "F. Financial & Stock Reports", "Balance Sheet (Outlet-Wise & Consolidated)", "Accountant", "Hoora, Muharraq & All",
    "Baseline Balance Sheet recorded.",
    "1. Go to Accounts & Finance > Balance Sheet.\n2. Check Hoora, Muharraq, and All Branches: verify Total Assets = Total Liabilities + Total Equity (including Current Year P&L).\n3. Verify GRNI delta = 0.000, AP delta = 0.000, AR delta = 0.000, Consolidated Inventory delta = +37.600 (Hoora +21.600 + Muharraq +16.000).",
    "Balance Sheet balances at outlet and consolidated levels; clearing accounts at 0.000.",
    "Accounts & Finance > Balance Sheet",
    "Not Run", "", "", "", "",
  ],
  [
    "TC-F04", "F. Financial & Stock Reports", "Cash & Bank Ledger, Bank Rec, VAT Reports & Stock Valuation", "Accountant", "Hoora, Muharraq & All",
    "Modules B-D completed.",
    "1. Accounts & Finance > Cash & Bank Ledger: verify Opening + Inflows - Outflows = Closing Cash/Bank.\n2. Accounts & Finance > Bank Reconciliation: confirm BHD-only bank lines match posted bank transactions.\n3. Accounts & Finance > VAT Reports: verify Input VAT +4.000, Output VAT +5.750, Net VAT Payable delta +1.750.\n4. Reports > Stock Valuation: verify Hoora (27 kg x 0.800 = 21.600) + Muharraq (20 kg x 0.800 = 16.000) = BHD 37.600.",
    "Cash movements, VAT return figures, and Stock Valuation reconcile 100% with Balance Sheet & GL.",
    "Cash & Bank Ledger; Bank Reconciliation; VAT Reports; Reports > Stock Valuation",
    "Not Run", "", "", "", "",
  ],
];

const wsE2E = XLSX.utils.aoa_to_sheet([e2eHeader, ...e2eCases]);
wsE2E["!cols"] = [
  { wch: 10 }, { wch: 24 }, { wch: 36 }, { wch: 22 }, { wch: 22 },
  { wch: 30 }, { wch: 68 }, { wch: 46 }, { wch: 36 }, { wch: 12 },
  { wch: 26 }, { wch: 14 }, { wch: 12 }, { wch: 18 },
];
wsE2E["!autofilter"] = { ref: wsE2E["!ref"] };
wsE2E["!freeze"] = { xSplit: 0, ySplit: 1 };
XLSX.utils.book_append_sheet(workbook, wsE2E, "E2E Test Cases");

// ---------------------------------------------------------------------------
// Sheet 4: Reconciliation Checks (Module G)
// ---------------------------------------------------------------------------
const reconHeader = [
  "Check ID", "Reconciliation Chain", "Formula / Verification Rule",
  "Expected Variance", "Actual Variance (BHD)", "Status", "Notes / Evidence",
];
const reconRows = [
  ["RC-01", "Voucher -> Ledger -> Trial Balance", "Sum of today's posted vouchers in Journal Register = Net movement in General Ledger = Trial Balance movement", "BHD 0.000", "", "Not Run", ""],
  ["RC-02", "P2P Balance Separation", "PO (80.000) - GRN (40.000) = Commitment (40.000); GRN (40.000) - Invoice (40.000) = GRNI (0.000); Invoice (44.000) - Payment (44.000) = AP (0.000)", "BHD 0.000", "", "Not Run", ""],
  ["RC-03", "POS -> Sales -> Stock -> Cash", "POS Net Sales (7.500) = P&L POS Revenue; Recipe Qty (1.0 kg x 0.800) = Stock Ledger out = P&L COGS (0.800); Net Cash = Cash Ledger & Daily Cash Closing", "BHD 0.000", "", "Not Run", ""],
  ["RC-04", "Inventory Valuation -> Balance Sheet", "Reports > Stock Valuation delta (+37.600: Hoora 21.600 + Muharraq 16.000) = Balance Sheet Inventory account delta (+37.600)", "BHD 0.000", "", "Not Run", ""],
  ["RC-05", "Executive Dashboard -> P&L", "Dashboard Executive Overview posted revenue (Hoora & Consolidated) = Profit & Loss posted revenue for identical date range", "BHD 0.000", "", "Not Run", ""],
];

const wsRecon = XLSX.utils.aoa_to_sheet([reconHeader, ...reconRows]);
wsRecon["!cols"] = [{ wch: 10 }, { wch: 30 }, { wch: 76 }, { wch: 18 }, { wch: 20 }, { wch: 12 }, { wch: 30 }];
wsRecon["!autofilter"] = { ref: wsRecon["!ref"] };
wsRecon["!freeze"] = { xSplit: 0, ySplit: 1 };
XLSX.utils.book_append_sheet(workbook, wsRecon, "Reconciliation Checks");

// ---------------------------------------------------------------------------
// Sheet 5: Negative & Multi-Outlet (Module H)
// ---------------------------------------------------------------------------
const negHeader = [
  "Test ID", "Scenario", "Exact Steps & Input Data", "Expected Result",
  "Actual Result", "Status", "Severity if Failed", "Screenshot / Ref",
];
const negRows = [
  ["TC-N01", "Unbalanced Journal Entry", "Accounts & Finance > Journal Entries > New > Dr 10.000, Cr 9.000 > Click Save/Post.", "Blocked with validation error; no journal created.", "", "Not Run", "Sev-1", ""],
  ["TC-N02", "Duplicate COA Code / Invalid Parent Prefix", "Chart of Accounts > Add Account > enter existing 6-digit code (e.g., 120101) or code not starting with L3 parent prefix > Create.", "Blocked with conflict/validation error.", "", "Not Run", "Sev-2", ""],
  ["TC-N03", "Insufficient Stock on Transfer & POS", "Inventory > Stock Transfers > try transferring 999 kg QA Basmati Rice 10kg from Hoora (27 kg available). Also test POS sale when ingredient stock = 0.", "Transfer blocked for insufficient stock; POS holds all ingredient lines in Finance Review (no partial deduction or negative stock).", "", "Not Run", "Sev-1", ""],
  ["TC-N04", "POS Return Exceeding Sale / Payment", "Invoicing > Sales Returns > New > select TC-D01 order (4 sold, 1 returned) > attempt to return 5 units or refund > paid amount.", "Blocked; return qty & payout capped at remaining eligible sale/payment.", "", "Not Run", "Sev-1", ""],
  ["TC-N05", "Duplicate Vendor Invoice / Duplicate Payment", "Attempt to match a second Vendor Invoice to fully-invoiced GRN from TC-B01, or pay BHD 44.000 again against paid invoice.", "Blocked; prevents duplicate GRNI clearing or overpayment.", "", "Not Run", "Sev-1", ""],
  ["TC-N06", "Cross-Outlet Access Restriction", "Sign in as qa_mgr_hoora (Hoora only) > attempt to switch branch to Muharraq, create Muharraq GRN/Expense, or view Muharraq inventory.", "Only Hoora selectable; other outlets locked/hidden; API rejects cross-outlet writes.", "", "Not Run", "Sev-1", ""],
  ["TC-N07", "Invalid / Missing Mandatory Fields", "Submit Expense with amount 0.000 or -5.000; PO without supplier; Menu Item without VAT treatment.", "Form validation blocks submit and highlights required/invalid field.", "", "Not Run", "Sev-2", ""],
  ["TC-N08", "Posting to Summary Group Account (L1-L3)", "Accounts & Finance > Journal Entries > New > attempt to select an L1/L2/L3 summary account (e.g., 120100).", "Summary accounts excluded/rejected; only active L4 posting accounts allowed.", "", "Not Run", "Sev-1", ""],
];

const wsNeg = XLSX.utils.aoa_to_sheet([negHeader, ...negRows]);
wsNeg["!cols"] = [{ wch: 10 }, { wch: 34 }, { wch: 64 }, { wch: 52 }, { wch: 28 }, { wch: 12 }, { wch: 18 }, { wch: 18 }];
wsNeg["!autofilter"] = { ref: wsNeg["!ref"] };
wsNeg["!freeze"] = { xSplit: 0, ySplit: 1 };
XLSX.utils.book_append_sheet(workbook, wsNeg, "Negative & Multi-Outlet");

// ---------------------------------------------------------------------------
// Sheet 6: Defect Log
// ---------------------------------------------------------------------------
const defectHeader = [
  "Defect ID", "Test ID", "Module", "Outlet", "Step #", "Expected Result",
  "Actual Result", "Status", "Severity", "Assigned To", "Screenshot / Evidence Ref", "Retest Status",
];
const defectRows = Array.from({ length: 15 }, (_, idx) => [
  `DEF-${String(idx + 1).padStart(3, "0")}`, "", "", "", "", "", "", "", "", "", "", "",
]);

const wsDefect = XLSX.utils.aoa_to_sheet([defectHeader, ...defectRows]);
wsDefect["!cols"] = [
  { wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 16 }, { wch: 10 }, { wch: 36 },
  { wch: 36 }, { wch: 14 }, { wch: 12 }, { wch: 16 }, { wch: 24 }, { wch: 14 },
];
wsDefect["!autofilter"] = { ref: wsDefect["!ref"] };
wsDefect["!freeze"] = { xSplit: 0, ySplit: 1 };
XLSX.utils.book_append_sheet(workbook, wsDefect, "Defect Log");

await mkdir(path.dirname(output), { recursive: true });
XLSX.writeFile(workbook, output);
console.log(JSON.stringify({
  output,
  sheets: workbook.SheetNames,
  e2eCases: e2eCases.length,
  reconChecks: reconRows.length,
  negativeCases: negRows.length,
  totalCases: e2eCases.length + reconRows.length + negRows.length,
}));
