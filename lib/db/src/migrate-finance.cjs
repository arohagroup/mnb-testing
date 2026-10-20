"use strict";
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  // ─── Create tables ────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS accounts (
      id           TEXT PRIMARY KEY,
      code         TEXT NOT NULL,
      name         TEXT NOT NULL,
      type         TEXT NOT NULL,
      parent_id    TEXT,
      branch       TEXT DEFAULT 'Head Office',
      status       TEXT DEFAULT 'Active',
      created_by   TEXT DEFAULT 'Admin',
      created_date TEXT,
      balance      NUMERIC(14,3) DEFAULT 0,
      updated_at   TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS journal_entries (
      id               TEXT PRIMARY KEY,
      no               TEXT NOT NULL UNIQUE,
      date             TEXT NOT NULL,
      branch           TEXT NOT NULL,
      voucher_type     TEXT DEFAULT 'JV',
      reference_no     TEXT DEFAULT '',
      description      TEXT NOT NULL,
      status           TEXT DEFAULT 'Draft',
      created_by       TEXT DEFAULT 'Admin',
      lines            JSONB NOT NULL DEFAULT '[]',
      approval_history JSONB NOT NULL DEFAULT '[]',
      updated_at       TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS invoices (
      id          TEXT PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      date        TEXT NOT NULL,
      customer_id TEXT,
      location    TEXT DEFAULT 'Hoora',
      status      TEXT DEFAULT 'Unpaid',
      order_type  TEXT DEFAULT 'Dine-in',
      subtotal    NUMERIC(14,3) DEFAULT 0,
      vat         NUMERIC(14,3) DEFAULT 0,
      total       NUMERIC(14,3) DEFAULT 0,
      created_at  TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS bank_accounts (
      id             TEXT PRIMARY KEY,
      code           TEXT NOT NULL,
      name           TEXT NOT NULL,
      bank_name      TEXT NOT NULL,
      account_number TEXT DEFAULT '',
      currency       TEXT DEFAULT 'BHD',
      opening_balance NUMERIC(14,3) DEFAULT 0,
      current_balance NUMERIC(14,3) DEFAULT 0,
      branch         TEXT DEFAULT 'Head Office',
      status         TEXT DEFAULT 'Active',
      created_at     TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS bank_transactions (
      id              SERIAL PRIMARY KEY,
      bank_account_id TEXT NOT NULL,
      date            TEXT NOT NULL,
      description     TEXT NOT NULL,
      reference       TEXT DEFAULT '',
      debit           NUMERIC(14,3) DEFAULT 0,
      credit          NUMERIC(14,3) DEFAULT 0,
      balance         NUMERIC(14,3) DEFAULT 0,
      reconciled      BOOLEAN DEFAULT FALSE,
      created_at      TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cashier_adjustments (
      id            TEXT PRIMARY KEY,
      no            TEXT NOT NULL UNIQUE,
      date          TEXT NOT NULL,
      branch        TEXT NOT NULL,
      cashier       TEXT NOT NULL,
      shift         TEXT NOT NULL,
      expected_cash NUMERIC(14,3) DEFAULT 0,
      actual_cash   NUMERIC(14,3) DEFAULT 0,
      type          TEXT NOT NULL,
      approved_by   TEXT DEFAULT '',
      remarks       TEXT DEFAULT '',
      created_at    TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_closings (
      id                TEXT PRIMARY KEY,
      no                TEXT NOT NULL UNIQUE,
      date              TEXT NOT NULL,
      cashier           TEXT NOT NULL,
      branch            TEXT NOT NULL,
      shift             TEXT NOT NULL,
      opening_cash      NUMERIC(14,3) DEFAULT 0,
      cash_sales        NUMERIC(14,3) DEFAULT 0,
      card_sales        NUMERIC(14,3) DEFAULT 0,
      benefit_pay_sales NUMERIC(14,3) DEFAULT 0,
      total_sales       NUMERIC(14,3) DEFAULT 0,
      expected_cash     NUMERIC(14,3) DEFAULT 0,
      closing_cash      NUMERIC(14,3) DEFAULT 0,
      difference        NUMERIC(14,3) DEFAULT 0,
      status            TEXT DEFAULT 'Balanced',
      notes             TEXT DEFAULT '',
      created_at        TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS petty_cash_vouchers (
      id          TEXT PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      date        TEXT NOT NULL,
      category    TEXT NOT NULL,
      amount      NUMERIC(14,3) DEFAULT 0,
      description TEXT NOT NULL,
      branch      TEXT NOT NULL,
      payee       TEXT DEFAULT '',
      status      TEXT DEFAULT 'Paid',
      created_at  TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS fixed_assets (
      id              TEXT PRIMARY KEY,
      code            TEXT NOT NULL UNIQUE,
      name            TEXT NOT NULL,
      category        TEXT NOT NULL,
      purchase_date   TEXT NOT NULL,
      purchase_value  NUMERIC(14,3) DEFAULT 0,
      vendor          TEXT DEFAULT '',
      warranty_expiry TEXT DEFAULT '',
      branch          TEXT NOT NULL,
      assigned_to     TEXT DEFAULT '',
      status          TEXT DEFAULT 'Active',
      history         JSONB DEFAULT '[]',
      updated_at      TIMESTAMP DEFAULT NOW()
    )
  `);

  console.log("✓ Tables created");

  // ─── Chart of Accounts ────────────────────────────────────────────────────
  const accounts = [
    // Assets
    { id:"acc-1001", code:"1001", name:"Cash in Hand",             type:"Assets",             balance:  4250.000 },
    { id:"acc-1002", code:"1002", name:"Bank — BBK Current",       type:"Assets",             balance: 48320.500 },
    { id:"acc-1003", code:"1003", name:"Bank — BISB Current",      type:"Assets",             balance: 22100.000 },
    { id:"acc-1004", code:"1004", name:"Bank — NBB Savings",       type:"Assets",             balance: 15000.000 },
    { id:"acc-1005", code:"1005", name:"Accounts Receivable",      type:"Assets",             balance: 12800.000 },
    { id:"acc-1006", code:"1006", name:"Inventory — Food",         type:"Assets",             balance:  8400.000 },
    { id:"acc-1007", code:"1007", name:"Inventory — Beverages",    type:"Assets",             balance:  2100.000 },
    { id:"acc-1008", code:"1008", name:"Prepaid Rent",             type:"Assets",             balance:  6000.000 },
    { id:"acc-1009", code:"1009", name:"Fixed Assets (Net)",       type:"Assets",             balance:185000.000 },
    // Liabilities
    { id:"acc-2001", code:"2001", name:"Accounts Payable",         type:"Liabilities",        balance: 18400.000 },
    { id:"acc-2002", code:"2002", name:"VAT Payable",              type:"Liabilities",        balance:  3200.000 },
    { id:"acc-2003", code:"2003", name:"Accrued Salaries",         type:"Liabilities",        balance:  9500.000 },
    { id:"acc-2004", code:"2004", name:"Short-term Loans",         type:"Liabilities",        balance: 25000.000 },
    // Equity
    { id:"acc-3001", code:"3001", name:"Owner's Capital",          type:"Equity",             balance:200000.000 },
    { id:"acc-3002", code:"3002", name:"Retained Earnings",        type:"Equity",             balance: 48170.500 },
    // Revenue
    { id:"acc-4001", code:"4001", name:"Food Sales",               type:"Revenue",            balance: 98400.000 },
    { id:"acc-4002", code:"4002", name:"Beverage Sales",           type:"Revenue",            balance: 18600.000 },
    { id:"acc-4003", code:"4003", name:"Catering Revenue",         type:"Revenue",            balance: 32000.000 },
    { id:"acc-4004", code:"4004", name:"Delivery Revenue",         type:"Revenue",            balance:  8800.000 },
    { id:"acc-4005", code:"4005", name:"Private Events Revenue",   type:"Revenue",            balance: 15200.000 },
    // COGS
    { id:"acc-5001", code:"5001", name:"Food Cost — Raw Materials","type":"Cost of Goods Sold", balance: 38400.000 },
    { id:"acc-5002", code:"5002", name:"Beverage Cost",            type:"Cost of Goods Sold", balance:  5200.000 },
    { id:"acc-5003", code:"5003", name:"Packaging & Disposables",  type:"Cost of Goods Sold", balance:  1800.000 },
    // Expenses
    { id:"acc-6001", code:"6001", name:"Salaries & Wages",         type:"Expenses",           balance: 38500.000 },
    { id:"acc-6002", code:"6002", name:"Rent — Branch Premises",   type:"Expenses",           balance: 18000.000 },
    { id:"acc-6003", code:"6003", name:"Utilities — Electricity",  type:"Expenses",           balance:  4200.000 },
    { id:"acc-6004", code:"6004", name:"Utilities — Water & Gas",  type:"Expenses",           balance:  1400.000 },
    { id:"acc-6005", code:"6005", name:"Marketing & Promotions",   type:"Expenses",           balance:  3600.000 },
    { id:"acc-6006", code:"6006", name:"Repairs & Maintenance",    type:"Expenses",           balance:  2100.000 },
    { id:"acc-6007", code:"6007", name:"Depreciation",             type:"Expenses",           balance:  4800.000 },
    { id:"acc-6008", code:"6008", name:"Insurance",                type:"Expenses",           balance:  1800.000 },
    { id:"acc-6009", code:"6009", name:"Staff Meals & Benefits",   type:"Expenses",           balance:  1200.000 },
    { id:"acc-6010", code:"6010", name:"Delivery Charges",         type:"Expenses",           balance:    900.000 },
    // Other
    { id:"acc-7001", code:"7001", name:"Interest Income",          type:"Other Income",       balance:    480.000 },
    { id:"acc-8001", code:"8001", name:"Bank Charges",             type:"Other Expenses",     balance:    320.000 },
  ];

  for (const a of accounts) {
    await pool.query(
      `INSERT INTO accounts(id,code,name,type,balance,created_date,status)
       VALUES($1,$2,$3,$4,$5,'2026-01-01','Active') ON CONFLICT(id) DO NOTHING`,
      [a.id, a.code, a.name, a.type, a.balance]
    );
  }
  console.log(`✓ ${accounts.length} accounts seeded`);

  // ─── Journal Entries ──────────────────────────────────────────────────────
  const now = new Date().toISOString().slice(0,10);
  const approval = (user = "Ahmed K.") => [{ user, action: "Approved", date: now, note: "Reviewed and approved" }];

  const journalEntries = [
    // July sales revenue
    {
      id:"je-001", no:"JV-2026-001", date:"2026-07-31", branch:"All Branches",
      voucher_type:"JV", reference_no:"SALES-JUL", description:"July 2026 — Monthly Sales Revenue Recognition", status:"Posted",
      lines:[
        { accountId:"acc-1005", description:"A/R — July food & beverage sales",   debit:68500, credit:0 },
        { accountId:"acc-4001", description:"Food sales revenue — July",           debit:0, credit:52000 },
        { accountId:"acc-4002", description:"Beverage sales revenue — July",       debit:0, credit:9800 },
        { accountId:"acc-4004", description:"Delivery revenue — July",             debit:0, credit:4200 },
        { accountId:"acc-2002", description:"VAT payable — July output",           debit:0, credit:2500 },
      ],
    },
    // July COGS
    {
      id:"je-002", no:"JV-2026-002", date:"2026-07-31", branch:"All Branches",
      voucher_type:"JV", reference_no:"COGS-JUL", description:"July 2026 — Cost of Goods Sold", status:"Posted",
      lines:[
        { accountId:"acc-5001", description:"Food raw material consumption — July", debit:20300, credit:0 },
        { accountId:"acc-5002", description:"Beverage cost — July",                 debit:2900,  credit:0 },
        { accountId:"acc-5003", description:"Packaging consumption — July",         debit:800,   credit:0 },
        { accountId:"acc-1006", description:"Inventory reduction",                  debit:0, credit:24000 },
      ],
    },
    // July payroll
    {
      id:"je-003", no:"JV-2026-003", date:"2026-07-31", branch:"All Branches",
      voucher_type:"JV", reference_no:"PAY-JUL", description:"July 2026 — Payroll Disbursement", status:"Posted",
      lines:[
        { accountId:"acc-6001", description:"Salaries & wages — July",   debit:19200, credit:0 },
        { accountId:"acc-2003", description:"Accrued payroll cleared",   debit:4750,  credit:0 },
        { accountId:"acc-1002", description:"Bank — BBK payroll payout", debit:0, credit:23950 },
      ],
    },
    // July rent
    {
      id:"je-004", no:"JV-2026-004", date:"2026-07-01", branch:"All Branches",
      voucher_type:"JV", reference_no:"RENT-JUL", description:"July 2026 — Branch Rent Payments", status:"Posted",
      lines:[
        { accountId:"acc-6002", description:"Branch rent — July",        debit:9000, credit:0 },
        { accountId:"acc-1008", description:"Prepaid rent utilised",     debit:0,    credit:3000 },
        { accountId:"acc-1002", description:"Bank — BBK rent payment",   debit:0,    credit:6000 },
      ],
    },
    // July utilities
    {
      id:"je-005", no:"JV-2026-005", date:"2026-07-25", branch:"All Branches",
      voucher_type:"JV", reference_no:"UTIL-JUL", description:"July 2026 — Utilities Settlement", status:"Posted",
      lines:[
        { accountId:"acc-6003", description:"Electricity — July",        debit:2100, credit:0 },
        { accountId:"acc-6004", description:"Water & gas — July",        debit:700,  credit:0 },
        { accountId:"acc-1002", description:"Bank payment",              debit:0,    credit:2800 },
      ],
    },
    // July catering invoice receipt
    {
      id:"je-006", no:"JV-2026-006", date:"2026-07-15", branch:"Hoora",
      voucher_type:"RV", reference_no:"C-001", description:"Gulf Hotels Group — Catering receipt July", status:"Posted",
      lines:[
        { accountId:"acc-1002", description:"Cash received from Gulf Hotels",       debit:16000, credit:0 },
        { accountId:"acc-1005", description:"A/R settlement",                        debit:0,    credit:15000 },
        { accountId:"acc-4003", description:"Catering revenue recognised",           debit:0,    credit:1000 },
      ],
    },
    // August sales (partial month)
    {
      id:"je-007", no:"JV-2026-007", date:"2026-08-10", branch:"All Branches",
      voucher_type:"JV", reference_no:"SALES-AUG1", description:"August 2026 — Week 1-2 Sales Accrual", status:"Posted",
      lines:[
        { accountId:"acc-1005", description:"A/R — partial August sales",   debit:28400, credit:0 },
        { accountId:"acc-4001", description:"Food sales — Aug partial",      debit:0,    credit:21000 },
        { accountId:"acc-4002", description:"Beverage sales — Aug partial",  debit:0,    credit:4200 },
        { accountId:"acc-4004", description:"Delivery — Aug partial",        debit:0,    credit:1600 },
        { accountId:"acc-2002", description:"VAT output",                    debit:0,    credit:1600 },
      ],
    },
    // August COGS
    {
      id:"je-008", no:"JV-2026-008", date:"2026-08-10", branch:"All Branches",
      voucher_type:"JV", reference_no:"COGS-AUG1", description:"August 2026 — Week 1-2 COGS", status:"Posted",
      lines:[
        { accountId:"acc-5001", description:"Food cost — Aug W1-2",   debit:8200, credit:0 },
        { accountId:"acc-5002", description:"Beverage cost — Aug W1-2",debit:1200, credit:0 },
        { accountId:"acc-1006", description:"Inventory drawdown",      debit:0,    credit:9400 },
      ],
    },
    // Bank charge
    {
      id:"je-009", no:"JV-2026-009", date:"2026-07-31", branch:"Head Office",
      voucher_type:"JV", reference_no:"BNK-JUL", description:"July 2026 — Bank Service Charges", status:"Posted",
      lines:[
        { accountId:"acc-8001", description:"Bank charges — BBK July", debit:160, credit:0 },
        { accountId:"acc-1002", description:"Bank deduction",           debit:0,   credit:160 },
      ],
    },
    // Interest income
    {
      id:"je-010", no:"JV-2026-010", date:"2026-07-31", branch:"Head Office",
      voucher_type:"JV", reference_no:"INT-JUL", description:"July 2026 — Interest Income on Savings", status:"Posted",
      lines:[
        { accountId:"acc-1004", description:"Interest credited — NBB savings", debit:240, credit:0 },
        { accountId:"acc-7001", description:"Interest income recognised",       debit:0,   credit:240 },
      ],
    },
    // Marketing spend
    {
      id:"je-011", no:"JV-2026-011", date:"2026-07-20", branch:"Head Office",
      voucher_type:"JV", reference_no:"MKT-JUL", description:"July 2026 — Digital & Social Marketing", status:"Posted",
      lines:[
        { accountId:"acc-6005", description:"Marketing campaign spend", debit:1800, credit:0 },
        { accountId:"acc-1002", description:"Bank payment",             debit:0,    credit:1800 },
      ],
    },
    // Depreciation
    {
      id:"je-012", no:"JV-2026-012", date:"2026-07-31", branch:"Head Office",
      voucher_type:"JV", reference_no:"DEP-JUL", description:"July 2026 — Monthly Depreciation Charge", status:"Posted",
      lines:[
        { accountId:"acc-6007", description:"Depreciation — kitchen equipment", debit:2400, credit:0 },
        { accountId:"acc-1009", description:"Accumulated depreciation",          debit:0,   credit:2400 },
      ],
    },
    // Draft entry (pending)
    {
      id:"je-013", no:"JV-2026-013", date:"2026-08-11", branch:"Hoora",
      voucher_type:"JV", reference_no:"INS-AUG", description:"August 2026 — Insurance Premium Renewal (DRAFT)", status:"Draft",
      lines:[
        { accountId:"acc-6008", description:"Insurance premium Q3",  debit:900, credit:0 },
        { accountId:"acc-2001", description:"Payable to insurer",     debit:0,   credit:900 },
      ],
    },
    // Private events
    {
      id:"je-014", no:"JV-2026-014", date:"2026-07-28", branch:"Zallaq",
      voucher_type:"RV", reference_no:"EVT-007", description:"Mumtalakat Events — Private Function Invoice", status:"Posted",
      lines:[
        { accountId:"acc-1002", description:"Cash received",            debit:8000, credit:0 },
        { accountId:"acc-4005", description:"Private event revenue",    debit:0,    credit:7600 },
        { accountId:"acc-2002", description:"VAT on event",             debit:0,    credit:400 },
      ],
    },
    // Repairs
    {
      id:"je-015", no:"JV-2026-015", date:"2026-08-05", branch:"Muharraq",
      voucher_type:"JV", reference_no:"REP-001", description:"Commercial Oven Repair — Muharraq Branch", status:"Posted",
      lines:[
        { accountId:"acc-6006", description:"Oven repair & parts",  debit:1050, credit:0 },
        { accountId:"acc-1002", description:"Cash payment",         debit:0,    credit:1050 },
      ],
    },
  ];

  for (const je of journalEntries) {
    await pool.query(
      `INSERT INTO journal_entries(id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'Ahmed K.',$9,$10) ON CONFLICT(no) DO NOTHING`,
      [je.id, je.no, je.date, je.branch, je.voucher_type, je.reference_no,
       je.description, je.status, JSON.stringify(je.lines),
       je.status === "Posted" ? JSON.stringify(approval()) : JSON.stringify([])]
    );
  }
  console.log(`✓ ${journalEntries.length} journal entries seeded`);

  // ─── Customer Invoices (A/R + Revenue Management) ─────────────────────────
  const branches = ["Hoora","Juffair","Muharraq","Riffa","Isa Town","Nuwaidrat","Zallaq","Mohammed Noor Bukhari Restaurant"];
  const orderTypes = ["Dine-in","Takeaway","Delivery","Catering","Private Event"];
  const customerIds = ["C-001","C-002","C-003","C-004","C-005","C-006","C-007","C-008","C-009","C-010"];

  const invoices = [
    // Paid — July
    { id:"inv-001", no:"SINV-2026-001", date:"2026-07-02", customer_id:"C-001", location:"Hoora",    status:"Paid",   order_type:"Catering",      subtotal:5000.000, vat:250.000, total:5250.000 },
    { id:"inv-002", no:"SINV-2026-002", date:"2026-07-05", customer_id:"C-003", location:"Juffair",  status:"Paid",   order_type:"Private Event", subtotal:3200.000, vat:160.000, total:3360.000 },
    { id:"inv-003", no:"SINV-2026-003", date:"2026-07-08", customer_id:"C-006", location:"Muharraq", status:"Paid",   order_type:"Catering",      subtotal:8500.000, vat:425.000, total:8925.000 },
    { id:"inv-004", no:"SINV-2026-004", date:"2026-07-10", customer_id:"C-002", location:"Riffa",    status:"Paid",   order_type:"Catering",      subtotal:4200.000, vat:210.000, total:4410.000 },
    { id:"inv-005", no:"SINV-2026-005", date:"2026-07-12", customer_id:"C-004", location:"Hoora",    status:"Paid",   order_type:"Dine-in",       subtotal: 180.000, vat:  9.000, total: 189.000 },
    { id:"inv-006", no:"SINV-2026-006", date:"2026-07-14", customer_id:"C-009", location:"Isa Town", status:"Paid",   order_type:"Catering",      subtotal:6800.000, vat:340.000, total:7140.000 },
    { id:"inv-007", no:"SINV-2026-007", date:"2026-07-16", customer_id:"C-007", location:"Zallaq",   status:"Paid",   order_type:"Private Event", subtotal:7600.000, vat:380.000, total:7980.000 },
    { id:"inv-008", no:"SINV-2026-008", date:"2026-07-18", customer_id:"C-005", location:"Juffair",  status:"Paid",   order_type:"Dine-in",       subtotal: 240.000, vat: 12.000, total: 252.000 },
    { id:"inv-009", no:"SINV-2026-009", date:"2026-07-20", customer_id:"C-001", location:"Hoora",    status:"Paid",   order_type:"Catering",      subtotal:9200.000, vat:460.000, total:9660.000 },
    { id:"inv-010", no:"SINV-2026-010", date:"2026-07-22", customer_id:"C-010", location:"Nuwaidrat",status:"Paid",   order_type:"Takeaway",      subtotal: 320.000, vat: 16.000, total: 336.000 },
    { id:"inv-011", no:"SINV-2026-011", date:"2026-07-24", customer_id:"C-002", location:"Riffa",    status:"Paid",   order_type:"Catering",      subtotal:5500.000, vat:275.000, total:5775.000 },
    { id:"inv-012", no:"SINV-2026-012", date:"2026-07-26", customer_id:"C-008", location:"Muharraq", status:"Paid",   order_type:"Dine-in",       subtotal: 420.000, vat: 21.000, total: 441.000 },
    { id:"inv-013", no:"SINV-2026-013", date:"2026-07-28", customer_id:"C-006", location:"Zallaq",   status:"Paid",   order_type:"Catering",      subtotal:11000.000,vat:550.000, total:11550.000 },
    { id:"inv-014", no:"SINV-2026-014", date:"2026-07-30", customer_id:"C-003", location:"Juffair",  status:"Paid",   order_type:"Delivery",      subtotal: 580.000, vat: 29.000, total: 609.000 },
    // Unpaid — August
    { id:"inv-015", no:"SINV-2026-015", date:"2026-08-02", customer_id:"C-001", location:"Hoora",    status:"Unpaid", order_type:"Catering",      subtotal:7200.000, vat:360.000, total:7560.000 },
    { id:"inv-016", no:"SINV-2026-016", date:"2026-08-04", customer_id:"C-009", location:"Isa Town", status:"Unpaid", order_type:"Catering",      subtotal:4800.000, vat:240.000, total:5040.000 },
    { id:"inv-017", no:"SINV-2026-017", date:"2026-08-06", customer_id:"C-007", location:"Zallaq",   status:"Unpaid", order_type:"Private Event", subtotal:12000.000,vat:600.000, total:12600.000 },
    { id:"inv-018", no:"SINV-2026-018", date:"2026-08-08", customer_id:"C-002", location:"Muharraq", status:"Unpaid", order_type:"Catering",      subtotal:3600.000, vat:180.000, total:3780.000 },
    { id:"inv-019", no:"SINV-2026-019", date:"2026-08-09", customer_id:"C-004", location:"Hoora",    status:"Unpaid", order_type:"Dine-in",       subtotal: 380.000, vat: 19.000, total: 399.000 },
    { id:"inv-020", no:"SINV-2026-020", date:"2026-08-11", customer_id:"C-006", location:"Juffair",  status:"Unpaid", order_type:"Catering",      subtotal:9500.000, vat:475.000, total:9975.000 },
  ];

  for (const inv of invoices) {
    await pool.query(
      `INSERT INTO invoices(id,no,date,customer_id,location,status,order_type,subtotal,vat,total)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(no) DO NOTHING`,
      [inv.id, inv.no, inv.date, inv.customer_id, inv.location, inv.status, inv.order_type, inv.subtotal, inv.vat, inv.total]
    );
  }
  console.log(`✓ ${invoices.length} customer invoices seeded`);

  // ─── Bank Accounts ────────────────────────────────────────────────────────
  const bankAccounts = [
    { id:"ba-001", code:"BA001", name:"BBK Current Account",    bank_name:"Bank of Bahrain & Kuwait", account_number:"0120-344521-001", opening_balance:50000, current_balance:48320.500 },
    { id:"ba-002", code:"BA002", name:"BISB Current Account",   bank_name:"Bahrain Islamic Bank",     account_number:"0885-221144-002", opening_balance:25000, current_balance:22100.000 },
    { id:"ba-003", code:"BA003", name:"NBB Savings Account",    bank_name:"National Bank of Bahrain", account_number:"1002-556677-003", opening_balance:15000, current_balance:15240.000 },
    { id:"ba-004", code:"BA004", name:"Petty Cash — Head Office",bank_name:"Cash",                   account_number:"",                opening_balance:2000,  current_balance:1680.000 },
  ];

  for (const ba of bankAccounts) {
    await pool.query(
      `INSERT INTO bank_accounts(id,code,name,bank_name,account_number,opening_balance,current_balance)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING`,
      [ba.id, ba.code, ba.name, ba.bank_name, ba.account_number, ba.opening_balance, ba.current_balance]
    );
  }
  console.log(`✓ ${bankAccounts.length} bank accounts seeded`);

  // ─── Bank Transactions ────────────────────────────────────────────────────
  // BBK transactions with running balance starting at 50,000
  const bbkTxns = [
    { date:"2026-07-01", description:"Opening Balance",                      reference:"",          debit:0,       credit:0,      balance:50000.000 },
    { date:"2026-07-01", description:"Rent payments — 6 branches",           reference:"RENT-JUL",  debit:0,       credit:6000,   balance:44000.000 },
    { date:"2026-07-05", description:"Gulf Hotels Group — catering receipt", reference:"C-001",     debit:16000,   credit:0,      balance:60000.000 },
    { date:"2026-07-10", description:"Supplier payment — Al-Mawashi",        reference:"PO-2026-001",debit:0,      credit:3240,   balance:56760.000 },
    { date:"2026-07-14", description:"Supplier payment — Arabian Sea",       reference:"PO-2026-003",debit:0,      credit:2640,   balance:54120.000 },
    { date:"2026-07-20", description:"Marketing payment — Digital agency",   reference:"MKT-JUL",   debit:0,       credit:1800,   balance:52320.000 },
    { date:"2026-07-25", description:"Utilities — EWA payment",              reference:"UTIL-JUL",  debit:0,       credit:2800,   balance:49520.000 },
    { date:"2026-07-28", description:"Mumtalakat Events — private function", reference:"EVT-007",   debit:8000,    credit:0,      balance:57520.000 },
    { date:"2026-07-31", description:"Payroll disbursement — July",          reference:"PAY-JUL",   debit:0,       credit:23950,  balance:33570.000 },
    { date:"2026-07-31", description:"Bank service charges — July",          reference:"BNK-JUL",   debit:0,       credit:160,    balance:33410.000 },
    { date:"2026-08-02", description:"BAPCO Catering receipt",               reference:"C-002",     debit:9000,    credit:0,      balance:42410.000 },
    { date:"2026-08-05", description:"Oven repair payment — Muharraq",       reference:"REP-001",   debit:0,       credit:1050,   balance:41360.000 },
    { date:"2026-08-06", description:"Supplier payment — Gulf Fresh",        reference:"PO-2026-007",debit:0,      credit:2860,   balance:38500.000 },
    { date:"2026-08-10", description:"ALBA Catering Division receipt",       reference:"C-006",     debit:15000,   credit:0,      balance:53500.000 },
    { date:"2026-08-11", description:"Payroll advance — August",             reference:"PAY-AUG1",  debit:0,       credit:5180,   balance:48320.500 },
  ];

  let rec_count = 0;
  for (const t of bbkTxns) {
    const reconciled = t.date <= "2026-07-31"; // July entries are reconciled
    await pool.query(
      `INSERT INTO bank_transactions(bank_account_id,date,description,reference,debit,credit,balance,reconciled)
       VALUES('ba-001',$1,$2,$3,$4,$5,$6,$7)`,
      [t.date, t.description, t.reference, t.debit, t.credit, t.balance, reconciled]
    );
    if (reconciled) rec_count++;
  }

  // BISB transactions
  const bisbTxns = [
    { date:"2026-07-01", description:"Opening Balance",                         reference:"",         debit:0,     credit:0,     balance:25000.000 },
    { date:"2026-07-06", description:"BBK Corporate Events receipt",            reference:"C-003",    debit:3360,  credit:0,     balance:28360.000 },
    { date:"2026-07-12", description:"Staff meals supplier payment",            reference:"MEALS-JUL",debit:0,     credit:600,   balance:27760.000 },
    { date:"2026-07-18", description:"Insurance quarterly premium",             reference:"INS-Q2",   debit:0,     credit:900,   balance:26860.000 },
    { date:"2026-07-25", description:"Ithmaar Bank Catering receipt",           reference:"C-009",    debit:7140,  credit:0,     balance:34000.000 },
    { date:"2026-07-31", description:"Bank charges — BISB July",                reference:"BNK-BISB", debit:0,     credit:80,    balance:33920.000 },
    { date:"2026-08-04", description:"Supplier payment — Bahrain Dairy",        reference:"PO-2026-009",debit:0,  credit:5720,  balance:28200.000 },
    { date:"2026-08-08", description:"Delivery partner settlement",             reference:"DEL-AUG",  debit:0,     credit:1100,  balance:27100.000 },
    { date:"2026-08-11", description:"Current balance",                         reference:"",         debit:0,     credit:5000,  balance:22100.000 },
  ];

  for (const t of bisbTxns) {
    const reconciled = t.date <= "2026-07-31";
    await pool.query(
      `INSERT INTO bank_transactions(bank_account_id,date,description,reference,debit,credit,balance,reconciled)
       VALUES('ba-002',$1,$2,$3,$4,$5,$6,$7)`,
      [t.date, t.description, t.reference, t.debit, t.credit, t.balance, reconciled]
    );
  }
  console.log(`✓ ${bbkTxns.length + bisbTxns.length} bank transactions seeded`);

  // ─── Cashier Adjustments ──────────────────────────────────────────────────
  const cashierAdjs = [
    { id:"ca-001", no:"CA-2026-001", date:"2026-07-05", branch:"Hoora",    cashier:"Fatima Nasser",  shift:"Morning", expected_cash:820.000, actual_cash:812.500, type:"Short",  approved_by:"Hassan Al-Khalifa", remarks:"BHD 7.5 short — possible till error" },
    { id:"ca-002", no:"CA-2026-002", date:"2026-07-10", branch:"Juffair",  cashier:"Ali Mohammed",   shift:"Evening", expected_cash:940.000, actual_cash:943.000, type:"Excess", approved_by:"Ahmed Al-Mannai",   remarks:"BHD 3 excess — customer overpaid, returned" },
    { id:"ca-003", no:"CA-2026-003", date:"2026-07-15", branch:"Muharraq", cashier:"Sara Khalid",    shift:"Morning", expected_cash:760.000, actual_cash:760.000, type:"Excess", approved_by:"Nasser Al-Dosari",  remarks:"Balanced" },
    { id:"ca-004", no:"CA-2026-004", date:"2026-07-20", branch:"Riffa",    cashier:"Yousif Isa",     shift:"Evening", expected_cash:680.000, actual_cash:672.000, type:"Short",  approved_by:"Khalid Al-Rumaihi", remarks:"BHD 8 short — under investigation" },
    { id:"ca-005", no:"CA-2026-005", date:"2026-07-25", branch:"Isa Town", cashier:"Maryam Ali",     shift:"Morning", expected_cash:890.000, actual_cash:892.500, type:"Excess", approved_by:"Ibrahim Al-Baker",  remarks:"BHD 2.5 excess — rounding in customer's favour" },
    { id:"ca-006", no:"CA-2026-006", date:"2026-07-31", branch:"Zallaq",   cashier:"Omar Hassan",    shift:"Evening", expected_cash:1100.000,actual_cash:1096.000,type:"Short",  approved_by:"Yusuf Al-Zayani",   remarks:"BHD 4 short — end of month reconciled" },
    { id:"ca-007", no:"CA-2026-007", date:"2026-08-03", branch:"Hoora",    cashier:"Fatima Nasser",  shift:"Morning", expected_cash:745.000, actual_cash:745.000, type:"Excess", approved_by:"Hassan Al-Khalifa", remarks:"Balanced" },
    { id:"ca-008", no:"CA-2026-008", date:"2026-08-07", branch:"Nuwaidrat",cashier:"Dalal Yusuf",    shift:"Evening", expected_cash:620.000, actual_cash:617.000, type:"Short",  approved_by:"Mohammed Al-Fardan",remarks:"BHD 3 short — change error logged" },
    { id:"ca-009", no:"CA-2026-009", date:"2026-08-10", branch:"Juffair",  cashier:"Ali Mohammed",   shift:"Morning", expected_cash:870.000, actual_cash:874.000, type:"Excess", approved_by:"Ahmed Al-Mannai",   remarks:"BHD 4 excess — void receipt reprocessed" },
  ];

  for (const ca of cashierAdjs) {
    await pool.query(
      `INSERT INTO cashier_adjustments(id,no,date,branch,cashier,shift,expected_cash,actual_cash,type,approved_by,remarks)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(no) DO NOTHING`,
      [ca.id, ca.no, ca.date, ca.branch, ca.cashier, ca.shift, ca.expected_cash, ca.actual_cash, ca.type, ca.approved_by, ca.remarks]
    );
  }
  console.log(`✓ ${cashierAdjs.length} cashier adjustments seeded`);

  // ─── Cash Closings ────────────────────────────────────────────────────────
  const cashClosings = [
    // Hoora
    { id:"cc-001", no:"CC-2026-001", date:"2026-07-08", cashier:"Fatima Nasser", branch:"Hoora",    shift:"Morning", opening_cash:500, cash_sales:820,   card_sales:1240,  benefit_pay_sales:380,  closing_cash:1322, notes:"Smooth operation" },
    { id:"cc-002", no:"CC-2026-002", date:"2026-07-15", cashier:"Fatima Nasser", branch:"Hoora",    shift:"Evening", opening_cash:300, cash_sales:960,   card_sales:1480,  benefit_pay_sales:290,  closing_cash:1261, notes:"" },
    { id:"cc-003", no:"CC-2026-003", date:"2026-07-22", cashier:"Fatima Nasser", branch:"Hoora",    shift:"Morning", opening_cash:500, cash_sales:1100,  card_sales:1620,  benefit_pay_sales:450,  closing_cash:1600, notes:"Weekend uplift" },
    { id:"cc-004", no:"CC-2026-004", date:"2026-07-29", cashier:"Fatima Nasser", branch:"Hoora",    shift:"Evening", opening_cash:300, cash_sales:880,   card_sales:1320,  benefit_pay_sales:340,  closing_cash:1180, notes:"" },
    // Juffair
    { id:"cc-005", no:"CC-2026-005", date:"2026-07-07", cashier:"Ali Mohammed",  branch:"Juffair",  shift:"Morning", opening_cash:400, cash_sales:940,   card_sales:1560,  benefit_pay_sales:420,  closing_cash:1341, notes:"" },
    { id:"cc-006", no:"CC-2026-006", date:"2026-07-14", cashier:"Ali Mohammed",  branch:"Juffair",  shift:"Evening", opening_cash:300, cash_sales:860,   card_sales:1400,  benefit_pay_sales:380,  closing_cash:1160, notes:"" },
    { id:"cc-007", no:"CC-2026-007", date:"2026-07-21", cashier:"Ali Mohammed",  branch:"Juffair",  shift:"Morning", opening_cash:400, cash_sales:1050,  card_sales:1680,  benefit_pay_sales:460,  closing_cash:1451, notes:"Strong week" },
    // Muharraq
    { id:"cc-008", no:"CC-2026-008", date:"2026-07-09", cashier:"Sara Khalid",   branch:"Muharraq", shift:"Morning", opening_cash:350, cash_sales:760,   card_sales:1120,  benefit_pay_sales:280,  closing_cash:1110, notes:"" },
    { id:"cc-009", no:"CC-2026-009", date:"2026-07-23", cashier:"Sara Khalid",   branch:"Muharraq", shift:"Evening", opening_cash:300, cash_sales:840,   card_sales:1280,  benefit_pay_sales:310,  closing_cash:1140, notes:"" },
    // Riffa
    { id:"cc-010", no:"CC-2026-010", date:"2026-07-11", cashier:"Yousif Isa",    branch:"Riffa",    shift:"Morning", opening_cash:400, cash_sales:680,   card_sales:980,   benefit_pay_sales:240,  closing_cash:1080, notes:"" },
    { id:"cc-011", no:"CC-2026-011", date:"2026-07-25", cashier:"Yousif Isa",    branch:"Riffa",    shift:"Evening", opening_cash:300, cash_sales:720,   card_sales:1100,  benefit_pay_sales:290,  closing_cash:1020, notes:"" },
    // August
    { id:"cc-012", no:"CC-2026-012", date:"2026-08-04", cashier:"Fatima Nasser", branch:"Hoora",    shift:"Morning", opening_cash:500, cash_sales:990,   card_sales:1520,  benefit_pay_sales:410,  closing_cash:1489, notes:"" },
    { id:"cc-013", no:"CC-2026-013", date:"2026-08-06", cashier:"Ali Mohammed",  branch:"Juffair",  shift:"Evening", opening_cash:300, cash_sales:870,   card_sales:1380,  benefit_pay_sales:350,  closing_cash:1170, notes:"" },
    { id:"cc-014", no:"CC-2026-014", date:"2026-08-10", cashier:"Sara Khalid",   branch:"Muharraq", shift:"Morning", opening_cash:350, cash_sales:800,   card_sales:1200,  benefit_pay_sales:300,  closing_cash:1150, notes:"" },
  ];

  for (const cc of cashClosings) {
    const total_sales = cc.cash_sales + cc.card_sales + cc.benefit_pay_sales;
    const expected_cash = cc.opening_cash + cc.cash_sales;
    const difference = cc.closing_cash - expected_cash;
    const status = Math.abs(difference) < 0.01 ? "Balanced" : difference > 0 ? "Over" : "Short";
    await pool.query(
      `INSERT INTO cash_closings(id,no,date,cashier,branch,shift,opening_cash,cash_sales,card_sales,benefit_pay_sales,total_sales,expected_cash,closing_cash,difference,status,notes)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT(no) DO NOTHING`,
      [cc.id,cc.no,cc.date,cc.cashier,cc.branch,cc.shift,cc.opening_cash,cc.cash_sales,cc.card_sales,
       cc.benefit_pay_sales,total_sales,expected_cash,cc.closing_cash,difference,status,cc.notes]
    );
  }
  console.log(`✓ ${cashClosings.length} cash closings seeded`);

  // ─── Petty Cash ───────────────────────────────────────────────────────────
  const pettyCash = [
    { id:"pc-001", no:"PC-2026-001", date:"2026-07-03", category:"Cleaning Supplies",   amount:18.500, description:"Dishwasher liquid & sponges",          branch:"Hoora",    payee:"Sultan Supermarket" },
    { id:"pc-002", no:"PC-2026-002", date:"2026-07-05", category:"Office Stationery",   amount:12.000, description:"Printer paper & pens for office",       branch:"Head Office",payee:"Office Mart" },
    { id:"pc-003", no:"PC-2026-003", date:"2026-07-08", category:"Transport",           amount:8.000,  description:"Taxi for urgent ingredient pickup",     branch:"Muharraq", payee:"Taxi driver" },
    { id:"pc-004", no:"PC-2026-004", date:"2026-07-10", category:"Cleaning Supplies",   amount:22.000, description:"Cleaning detergents — monthly restock", branch:"Juffair",  payee:"Lulu Hypermarket" },
    { id:"pc-005", no:"PC-2026-005", date:"2026-07-12", category:"Staff Welfare",       amount:35.000, description:"Staff Eid celebration — light snacks",  branch:"All Branches",payee:"Geant" },
    { id:"pc-006", no:"PC-2026-006", date:"2026-07-15", category:"Maintenance",         amount:14.500, description:"Tap washer replacement — Hoora kitchen", branch:"Hoora",   payee:"Plumber" },
    { id:"pc-007", no:"PC-2026-007", date:"2026-07-17", category:"Transport",           amount:5.000,  description:"Petrol for company car",                branch:"Riffa",    payee:"BAPCO station" },
    { id:"pc-008", no:"PC-2026-008", date:"2026-07-20", category:"Office Stationery",   amount:9.500,  description:"Receipt rolls for POS terminals",       branch:"Isa Town", payee:"Paper World" },
    { id:"pc-009", no:"PC-2026-009", date:"2026-07-22", category:"Cleaning Supplies",   amount:16.000, description:"Mop heads & floor cleaner",             branch:"Zallaq",   payee:"Carrefour" },
    { id:"pc-010", no:"PC-2026-010", date:"2026-07-25", category:"Maintenance",         amount:28.000, description:"Light bulb replacements — dining area", branch:"Muharraq", payee:"Electrical shop" },
    { id:"pc-011", no:"PC-2026-011", date:"2026-07-28", category:"Transport",           amount:6.500,  description:"Delivery van petrol",                   branch:"Nuwaidrat",payee:"BAPCO station" },
    { id:"pc-012", no:"PC-2026-012", date:"2026-07-30", category:"Office Stationery",   amount:18.000, description:"Menu printing — updated items",         branch:"Head Office",payee:"Print House" },
    { id:"pc-013", no:"PC-2026-013", date:"2026-08-02", category:"Cleaning Supplies",   amount:20.000, description:"Weekly cleaning supplies restock",      branch:"Hoora",    payee:"Sultan Supermarket" },
    { id:"pc-014", no:"PC-2026-014", date:"2026-08-05", category:"Staff Welfare",       amount:42.000, description:"Team lunch — kitchen staff",            branch:"Juffair",  payee:"In-house" },
    { id:"pc-015", no:"PC-2026-015", date:"2026-08-07", category:"Maintenance",         amount:11.500, description:"Seal replacement — cold storage door",  branch:"Riffa",    payee:"Tech service" },
    { id:"pc-016", no:"PC-2026-016", date:"2026-08-10", category:"Transport",           amount:7.000,  description:"Fuel for ingredient pickup run",        branch:"Isa Town", payee:"BAPCO station" },
    { id:"pc-017", no:"PC-2026-017", date:"2026-08-11", category:"Office Stationery",   amount:15.000, description:"Folders & labels for stock records",   branch:"Head Office",payee:"Office Mart" },
  ];

  for (const pc of pettyCash) {
    await pool.query(
      `INSERT INTO petty_cash_vouchers(id,no,date,category,amount,description,branch,payee,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'Paid') ON CONFLICT(no) DO NOTHING`,
      [pc.id, pc.no, pc.date, pc.category, pc.amount, pc.description, pc.branch, pc.payee]
    );
  }
  console.log(`✓ ${pettyCash.length} petty cash vouchers seeded`);

  // ─── Fixed Assets ─────────────────────────────────────────────────────────
  const fixedAssets = [
    { id:"fa-001", code:"FA-0001", name:"Industrial Combi Oven — Hoora",       category:"Kitchen Equipment",  purchase_date:"2024-03-15", purchase_value:4800.000, vendor:"Al-Zayani Trading",    warranty_expiry:"2027-03-15", branch:"Hoora",    assigned_to:"Kitchen Team", status:"Active" },
    { id:"fa-002", code:"FA-0002", name:"Industrial Combi Oven — Juffair",     category:"Kitchen Equipment",  purchase_date:"2024-03-15", purchase_value:4800.000, vendor:"Al-Zayani Trading",    warranty_expiry:"2027-03-15", branch:"Juffair",  assigned_to:"Kitchen Team", status:"Active" },
    { id:"fa-003", code:"FA-0003", name:"Walk-in Cold Storage — Hoora",        category:"Refrigeration",      purchase_date:"2023-08-01", purchase_value:12000.000,vendor:"Cool Tech Bahrain",     warranty_expiry:"2026-08-01", branch:"Hoora",    assigned_to:"Store Manager",status:"Active" },
    { id:"fa-004", code:"FA-0004", name:"Walk-in Cold Storage — Muharraq",     category:"Refrigeration",      purchase_date:"2023-08-01", purchase_value:12000.000,vendor:"Cool Tech Bahrain",     warranty_expiry:"2026-08-01", branch:"Muharraq", assigned_to:"Store Manager",status:"Active" },
    { id:"fa-005", code:"FA-0005", name:"POS Terminal System — 8 units",       category:"IT Equipment",       purchase_date:"2025-01-10", purchase_value:6400.000, vendor:"Techno Gulf",          warranty_expiry:"2028-01-10", branch:"All Branches",assigned_to:"Operations",  status:"Active" },
    { id:"fa-006", code:"FA-0006", name:"Delivery Van — White Toyota",         category:"Vehicles",           purchase_date:"2024-06-01", purchase_value:8500.000, vendor:"Al-Haddad Motors",     warranty_expiry:"2027-06-01", branch:"Head Office",assigned_to:"Delivery Team",status:"Active" },
    { id:"fa-007", code:"FA-0007", name:"Dining Tables & Chairs — Hoora (set)",category:"Furniture & Fixtures",purchase_date:"2023-02-20",purchase_value:3200.000, vendor:"Modern Furniture Co.", warranty_expiry:"",           branch:"Hoora",    assigned_to:"F&B Manager",  status:"Active" },
    { id:"fa-008", code:"FA-0008", name:"Dining Tables & Chairs — Juffair",   category:"Furniture & Fixtures",purchase_date:"2023-02-20",purchase_value:3200.000, vendor:"Modern Furniture Co.", warranty_expiry:"",           branch:"Juffair",  assigned_to:"F&B Manager",  status:"Active" },
    { id:"fa-009", code:"FA-0009", name:"Commercial Dishwasher — Muharraq",   category:"Kitchen Equipment",  purchase_date:"2024-09-05", purchase_value:2800.000, vendor:"Al-Zayani Trading",    warranty_expiry:"2027-09-05", branch:"Muharraq", assigned_to:"Kitchen Team", status:"Active" },
    { id:"fa-010", code:"FA-0010", name:"CCTV System — 6 branches",           category:"Security Equipment", purchase_date:"2025-03-01", purchase_value:4200.000, vendor:"Gulf Security Systems", warranty_expiry:"2028-03-01",branch:"All Branches",assigned_to:"Admin",       status:"Active" },
    { id:"fa-011", code:"FA-0011", name:"Outdoor Signage — Hoora",            category:"Signage",            purchase_date:"2023-05-15", purchase_value:1800.000, vendor:"Sign Masters",         warranty_expiry:"",           branch:"Hoora",    assigned_to:"Marketing",    status:"Active" },
    { id:"fa-012", code:"FA-0012", name:"Commercial Gas Range — Riffa",       category:"Kitchen Equipment",  purchase_date:"2024-11-01", purchase_value:3600.000, vendor:"Al-Zayani Trading",    warranty_expiry:"2027-11-01", branch:"Riffa",    assigned_to:"Kitchen Team", status:"Active" },
    { id:"fa-013", code:"FA-0013", name:"Office Laptop — Finance Dept",       category:"IT Equipment",       purchase_date:"2025-07-01", purchase_value: 480.000, vendor:"Jacky's Electronics",  warranty_expiry:"2028-07-01", branch:"Head Office",assigned_to:"Finance Team", status:"Active" },
    { id:"fa-014", code:"FA-0014", name:"Water Purification System — Zallaq", category:"Kitchen Equipment",  purchase_date:"2024-04-10", purchase_value:1200.000, vendor:"Pure Water Bahrain",   warranty_expiry:"2027-04-10", branch:"Zallaq",   assigned_to:"Kitchen Team", status:"Active" },
    { id:"fa-015", code:"FA-0015", name:"Old Mixer — Isa Town (decommissioned)",category:"Kitchen Equipment", purchase_date:"2021-06-01",purchase_value: 900.000, vendor:"Al-Zayani Trading",    warranty_expiry:"2024-06-01", branch:"Isa Town", assigned_to:"",             status:"Disposed" },
  ];

  const historyEntry = (name, date) => [{ id:`h-${Date.now()}`, date, description:"Asset purchased and registered", user:"Ahmed K." }];

  for (const fa of fixedAssets) {
    await pool.query(
      `INSERT INTO fixed_assets(id,code,name,category,purchase_date,purchase_value,vendor,warranty_expiry,branch,assigned_to,status,history)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(code) DO NOTHING`,
      [fa.id, fa.code, fa.name, fa.category, fa.purchase_date, fa.purchase_value,
       fa.vendor, fa.warranty_expiry, fa.branch, fa.assigned_to, fa.status,
       JSON.stringify(historyEntry(fa.name, fa.purchase_date))]
    );
  }
  console.log(`✓ ${fixedAssets.length} fixed assets seeded`);

  await pool.end();
  console.log("✓ Finance migration complete");
}

run().catch(e => { console.error(e.message); process.exit(1); });
