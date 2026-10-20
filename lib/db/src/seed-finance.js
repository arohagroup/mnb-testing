/**
 * Finance tables seed — run with:
 * NODE_PATH=/home/runner/workspace/node_modules/.pnpm/pg@8.20.0/node_modules node lib/db/src/seed-finance.js
 */
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  const client = await pool.connect();
  try {
    // ── Create tables ─────────────────────────────────────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        parent_id TEXT,
        branch TEXT NOT NULL DEFAULT 'Head Office',
        status TEXT NOT NULL DEFAULT 'Active',
        created_by TEXT NOT NULL DEFAULT 'Admin',
        created_date TEXT NOT NULL,
        balance NUMERIC(14,3) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS journal_entries (
        id TEXT PRIMARY KEY,
        no TEXT NOT NULL UNIQUE,
        date TEXT NOT NULL,
        branch TEXT NOT NULL,
        voucher_type TEXT NOT NULL DEFAULT 'JV',
        reference_no TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Draft',
        created_by TEXT NOT NULL,
        lines JSONB NOT NULL DEFAULT '[]',
        approval_history JSONB NOT NULL DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS cashier_adjustments (
        id TEXT PRIMARY KEY,
        no TEXT NOT NULL UNIQUE,
        date TEXT NOT NULL,
        branch TEXT NOT NULL,
        cashier TEXT NOT NULL,
        shift TEXT NOT NULL,
        expected_cash NUMERIC(12,3) NOT NULL,
        actual_cash NUMERIC(12,3) NOT NULL,
        type TEXT NOT NULL,
        approved_by TEXT NOT NULL DEFAULT '',
        remarks TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS cash_closings (
        id TEXT PRIMARY KEY,
        no TEXT NOT NULL UNIQUE,
        date TEXT NOT NULL,
        cashier TEXT NOT NULL,
        branch TEXT NOT NULL,
        shift TEXT NOT NULL,
        opening_cash NUMERIC(12,3) NOT NULL DEFAULT 0,
        cash_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
        card_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
        benefit_pay_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
        total_sales NUMERIC(12,3) NOT NULL DEFAULT 0,
        expected_cash NUMERIC(12,3) NOT NULL DEFAULT 0,
        closing_cash NUMERIC(12,3) NOT NULL DEFAULT 0,
        difference NUMERIC(12,3) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'Balanced',
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS petty_cash_vouchers (
        id TEXT PRIMARY KEY,
        no TEXT NOT NULL UNIQUE,
        date TEXT NOT NULL,
        category TEXT NOT NULL,
        amount NUMERIC(12,3) NOT NULL,
        description TEXT NOT NULL,
        branch TEXT NOT NULL,
        payee TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Paid',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS fixed_assets (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        purchase_date TEXT NOT NULL,
        purchase_value NUMERIC(12,3) NOT NULL,
        vendor TEXT NOT NULL,
        warranty_expiry TEXT NOT NULL DEFAULT '',
        branch TEXT NOT NULL,
        assigned_to TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Active',
        history JSONB NOT NULL DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS bank_accounts (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        bank_name TEXT NOT NULL,
        account_no TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'Current',
        balance NUMERIC(14,3) NOT NULL DEFAULT 0,
        branch TEXT NOT NULL DEFAULT 'Head Office',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS bank_transactions (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        reference TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL,
        debit NUMERIC(12,3) NOT NULL DEFAULT 0,
        credit NUMERIC(12,3) NOT NULL DEFAULT 0,
        balance NUMERIC(14,3) NOT NULL DEFAULT 0,
        bank_account_id TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'Other',
        reconciled TEXT NOT NULL DEFAULT 'No',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    console.log("Tables created");

    // ── Truncate for idempotency ───────────────────────────────────────
    await client.query(`
      TRUNCATE accounts, journal_entries, cashier_adjustments, cash_closings,
               petty_cash_vouchers, fixed_assets, bank_accounts, bank_transactions
      RESTART IDENTITY CASCADE;
    `);
    console.log("Truncated");

    // ── Accounts (Chart of Accounts) ─────────────────────────────────
    await client.query(`
      INSERT INTO accounts (id,code,name,type,parent_id,branch,status,created_by,created_date,balance) VALUES
      ('acc-1','1000','Cash & Bank','Assets',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',45250.000),
      ('acc-2','1001','Petty Cash','Assets','acc-1','Head Office','Active','Ahmed Al-Rashid','2024-01-01',1200.000),
      ('acc-3','1002','NBB Current Account','Assets','acc-1','Head Office','Active','Ahmed Al-Rashid','2024-01-01',28500.000),
      ('acc-4','1003','BBK Current Account','Assets','acc-1','Juffair','Active','Ahmed Al-Rashid','2024-01-01',15550.000),
      ('acc-5','1100','Accounts Receivable','Assets',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',18450.000),
      ('acc-6','1200','Inventory','Assets',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',32000.000),
      ('acc-7','1300','Prepaid Expenses','Assets',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',4500.000),
      ('acc-8','1500','Fixed Assets','Assets',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',125000.000),
      ('acc-9','1501','Accumulated Depreciation','Assets','acc-8','Head Office','Active','Ahmed Al-Rashid','2024-01-01',-28000.000),
      ('acc-10','2000','Accounts Payable','Liabilities',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',12800.000),
      ('acc-11','2100','Accrued Expenses','Liabilities',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',3200.000),
      ('acc-12','2200','VAT Payable','Liabilities',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',4150.000),
      ('acc-13','2300','Short-term Loans','Liabilities',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',15000.000),
      ('acc-14','3000','Owner Equity','Equity',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',180000.000),
      ('acc-15','3100','Retained Earnings','Equity','acc-14','Head Office','Active','Ahmed Al-Rashid','2024-01-01',52000.000),
      ('acc-16','4000','Food & Beverage Revenue','Revenue',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',285000.000),
      ('acc-17','4001','Dine-in Revenue','Revenue','acc-16','Head Office','Active','Ahmed Al-Rashid','2024-01-01',178000.000),
      ('acc-18','4002','Delivery Revenue','Revenue','acc-16','Head Office','Active','Ahmed Al-Rashid','2024-01-01',72000.000),
      ('acc-19','4003','Takeaway Revenue','Revenue','acc-16','Head Office','Active','Ahmed Al-Rashid','2024-01-01',35000.000),
      ('acc-20','5000','Cost of Goods Sold','Cost of Goods Sold',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',114000.000),
      ('acc-21','5001','Food Cost','Cost of Goods Sold','acc-20','Head Office','Active','Ahmed Al-Rashid','2024-01-01',89000.000),
      ('acc-22','5002','Beverage Cost','Cost of Goods Sold','acc-20','Head Office','Active','Ahmed Al-Rashid','2024-01-01',25000.000),
      ('acc-23','6000','Salaries & Wages','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',68000.000),
      ('acc-24','6001','Management Salaries','Expenses','acc-23','Head Office','Active','Ahmed Al-Rashid','2024-01-01',24000.000),
      ('acc-25','6002','Kitchen Staff Wages','Expenses','acc-23','Head Office','Active','Ahmed Al-Rashid','2024-01-01',28000.000),
      ('acc-26','6003','Service Staff Wages','Expenses','acc-23','Head Office','Active','Ahmed Al-Rashid','2024-01-01',16000.000),
      ('acc-27','6100','Rent & Lease','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',32000.000),
      ('acc-28','6200','Utilities','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',8400.000),
      ('acc-29','6300','Marketing & Advertising','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',5200.000),
      ('acc-30','6400','Maintenance & Repairs','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',3800.000),
      ('acc-31','6500','Depreciation','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',7000.000),
      ('acc-32','6600','Insurance','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',2400.000),
      ('acc-33','6700','Professional Fees','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',1800.000),
      ('acc-34','6800','Miscellaneous Expenses','Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',1200.000),
      ('acc-35','7000','Interest Income','Other Income',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',850.000),
      ('acc-36','8000','Interest Expense','Other Expenses',NULL,'Head Office','Active','Ahmed Al-Rashid','2024-01-01',1200.000)
    `);
    console.log("Accounts seeded");

    // ── Journal Entries ───────────────────────────────────────────────
    await client.query(`
      INSERT INTO journal_entries (id,no,date,branch,voucher_type,reference_no,description,status,created_by,lines,approval_history) VALUES
      ('je-1','JV-2026-001','2026-07-01','Head Office','JV','REF-0701','Monthly rent payment — July 2026','Posted','Ahmed Al-Rashid',
        '[{"id":"l1","accountId":"acc-27","description":"Rent July","debit":"4000","credit":"","costCenter":"","branch":"Head Office"},{"id":"l2","accountId":"acc-3","description":"NBB payment","debit":"","credit":"4000","costCenter":"","branch":"Head Office"}]'::jsonb,
        '[{"date":"2026-07-01","action":"Created","by":"Ahmed Al-Rashid"},{"date":"2026-07-02","action":"Approved","by":"Fatima Hassan"},{"date":"2026-07-02","action":"Posted","by":"Fatima Hassan"}]'::jsonb),
      ('je-2','JV-2026-002','2026-07-05','Head Office','PV','PV-0705','Vendor payment — Al Zain Meat Trading','Posted','Fatima Hassan',
        '[{"id":"l3","accountId":"acc-10","description":"AP clearance","debit":"4238","credit":"","costCenter":"","branch":"Head Office"},{"id":"l4","accountId":"acc-3","description":"NBB transfer","debit":"","credit":"4238","costCenter":"","branch":"Head Office"}]'::jsonb,
        '[{"date":"2026-07-05","action":"Created","by":"Fatima Hassan"},{"date":"2026-07-05","action":"Posted","by":"Ahmed Al-Rashid"}]'::jsonb),
      ('je-3','JV-2026-003','2026-07-10','Hoora','JV','REF-0710','Utility bills — Hoora branch July','Posted','Yousuf Al-Mannai',
        '[{"id":"l5","accountId":"acc-28","description":"Electricity & Water","debit":"620","credit":"","costCenter":"Hoora","branch":"Hoora"},{"id":"l6","accountId":"acc-1","description":"Cash payment","debit":"","credit":"620","costCenter":"Hoora","branch":"Hoora"}]'::jsonb,
        '[{"date":"2026-07-10","action":"Created","by":"Yousuf Al-Mannai"},{"date":"2026-07-11","action":"Posted","by":"Ahmed Al-Rashid"}]'::jsonb),
      ('je-4','JV-2026-004','2026-07-15','Head Office','RV','RV-0715','Sales revenue recognition — Week 2','Posted','Ahmed Al-Rashid',
        '[{"id":"l7","accountId":"acc-1","description":"Cash & card receipts","debit":"28500","credit":"","costCenter":"","branch":"Head Office"},{"id":"l8","accountId":"acc-16","description":"Food & beverage revenue","debit":"","credit":"27143","costCenter":"","branch":"Head Office"},{"id":"l9","accountId":"acc-12","description":"VAT collected 5%","debit":"","credit":"1357","costCenter":"","branch":"Head Office"}]'::jsonb,
        '[{"date":"2026-07-15","action":"Created","by":"Ahmed Al-Rashid"},{"date":"2026-07-15","action":"Posted","by":"Ahmed Al-Rashid"}]'::jsonb),
      ('je-5','JV-2026-005','2026-07-20','Head Office','JV','REF-0720','Staff salaries — July advance','Approved','Fatima Hassan',
        '[{"id":"l10","accountId":"acc-23","description":"Salaries advance","debit":"12000","credit":"","costCenter":"","branch":"Head Office"},{"id":"l11","accountId":"acc-3","description":"NBB transfer","debit":"","credit":"12000","costCenter":"","branch":"Head Office"}]'::jsonb,
        '[{"date":"2026-07-20","action":"Created","by":"Fatima Hassan"},{"date":"2026-07-21","action":"Approved","by":"Ahmed Al-Rashid"}]'::jsonb),
      ('je-6','JV-2026-006','2026-07-25','Riffa','JV','REF-0725','Marketing spend — social media ads','Pending Approval','Yousuf Al-Mannai',
        '[{"id":"l12","accountId":"acc-29","description":"Social media advertising","debit":"850","credit":"","costCenter":"Riffa","branch":"Riffa"},{"id":"l13","accountId":"acc-2","description":"Petty cash","debit":"","credit":"850","costCenter":"Riffa","branch":"Riffa"}]'::jsonb,
        '[{"date":"2026-07-25","action":"Created","by":"Yousuf Al-Mannai"}]'::jsonb),
      ('je-7','JV-2026-007','2026-07-28','Head Office','JV','REF-0728','Depreciation charge — July 2026','Draft','Ahmed Al-Rashid',
        '[{"id":"l14","accountId":"acc-31","description":"Monthly depreciation","debit":"583","credit":"","costCenter":"","branch":"Head Office"},{"id":"l15","accountId":"acc-9","description":"Accumulated depreciation","debit":"","credit":"583","costCenter":"","branch":"Head Office"}]'::jsonb,
        '[]'::jsonb),
      ('je-8','JV-2026-008','2026-08-01','Juffair','PV','PV-0801','Insurance premium — Juffair branch','Posted','Fatima Hassan',
        '[{"id":"l16","accountId":"acc-32","description":"Insurance premium","debit":"400","credit":"","costCenter":"Juffair","branch":"Juffair"},{"id":"l17","accountId":"acc-4","description":"BBK transfer","debit":"","credit":"400","costCenter":"Juffair","branch":"Juffair"}]'::jsonb,
        '[{"date":"2026-08-01","action":"Created","by":"Fatima Hassan"},{"date":"2026-08-01","action":"Posted","by":"Ahmed Al-Rashid"}]'::jsonb)
    `);
    console.log("Journal entries seeded");

    // ── Cashier Adjustments ───────────────────────────────────────────
    await client.query(`
      INSERT INTO cashier_adjustments (id,no,date,branch,cashier,shift,expected_cash,actual_cash,type,approved_by,remarks) VALUES
      ('ca-1','CA-2026-001','2026-07-28','Hoora','Ahmed Al-Farsi','Morning (6AM–2PM)',1842.500,1839.500,'Short','Mohammed Noor','BHD 3.000 short — under investigation'),
      ('ca-2','CA-2026-002','2026-07-28','Juffair','Zahra Ali','Afternoon (2PM–10PM)',2310.000,2312.500,'Excess','Fatima Yousef','BHD 2.500 excess — deposited'),
      ('ca-3','CA-2026-003','2026-07-27','Riffa','Sayed Ali','Morning (6AM–2PM)',1550.000,1543.000,'Short','Hassan Jasim','Customer change error suspected'),
      ('ca-4','CA-2026-004','2026-07-27','Mohammed Noor Bukhari Restaurant','Sarah Khan','Night (10PM–6AM)',980.000,981.000,'Excess','Mohammed Noor','Minor rounding — treated as income'),
      ('ca-5','CA-2026-005','2026-07-26','Muharraq','Jaber Ali','Afternoon (2PM–10PM)',1420.000,1415.500,'Short','Ali Al-Saffar','4.500 short — deducted from cashier'),
      ('ca-6','CA-2026-006','2026-07-26','Hoora','Ahmed Al-Farsi','Morning (6AM–2PM)',875.000,875.000,'Excess','Mohammed Noor','No variance'),
      ('ca-7','CA-2026-007','2026-07-25','Isa Town','Noor Al-Khalifa','Evening (2PM–10PM)',1125.000,1130.000,'Excess','Fatima Yousef','Confirmed by supervisor'),
      ('ca-8','CA-2026-008','2026-07-25','Zallaq','Omar Hassan','Morning (6AM–2PM)',690.000,685.000,'Short','Hassan Jasim','Petty cash used without voucher')
    `);
    console.log("Cashier adjustments seeded");

    // ── Cash Closings ─────────────────────────────────────────────────
    await client.query(`
      INSERT INTO cash_closings (id,no,date,cashier,branch,shift,opening_cash,cash_sales,card_sales,benefit_pay_sales,total_sales,expected_cash,closing_cash,difference,status,notes) VALUES
      ('cc-1','CC-2026-001','2026-07-28','Fatima Noor','Juffair','Morning',100.000,345.500,210.000,150.000,705.500,445.500,445.500,0,'Balanced',''),
      ('cc-2','CC-2026-002','2026-07-28','Ali Hassan','Hoora','Morning',150.000,412.200,320.500,240.000,972.700,562.200,560.200,-2.000,'Short','2.000 short, cashier signed off'),
      ('cc-3','CC-2026-003','2026-07-28','Sarah Mohammed','Riffa','Afternoon',100.000,280.000,450.000,190.500,920.500,380.000,381.500,1.500,'Over','Minor rounding'),
      ('cc-4','CC-2026-004','2026-07-27','Khalid Al-Dosari','Muharraq','Evening',100.000,510.300,620.000,310.000,1440.300,610.300,610.300,0,'Balanced',''),
      ('cc-5','CC-2026-005','2026-07-27','Zainab Abbas','Juffair','Night',200.000,890.500,1200.000,560.000,2650.500,1090.500,1090.500,0,'Balanced',''),
      ('cc-6','CC-2026-006','2026-07-27','Fatima Noor','Juffair','Morning',100.000,310.000,180.500,120.000,610.500,410.000,410.000,0,'Balanced',''),
      ('cc-7','CC-2026-007','2026-07-26','Mohammed Noor','Hoora','Evening',100.000,425.000,310.000,180.000,915.000,525.000,515.000,-10.000,'Short','Under investigation'),
      ('cc-8','CC-2026-008','2026-07-26','Aisha Ahmed','Zallaq','Afternoon',150.000,220.500,340.000,110.000,670.500,370.500,370.500,0,'Balanced',''),
      ('cc-9','CC-2026-009','2026-07-25','Ali Hassan','Hoora','Morning',150.000,390.000,290.000,210.000,890.000,540.000,540.000,0,'Balanced',''),
      ('cc-10','CC-2026-010','2026-07-25','Sarah Mohammed','Riffa','Evening',100.000,480.000,510.500,280.000,1270.500,580.000,585.000,5.000,'Over','Confirmed by manager')
    `);
    console.log("Cash closings seeded");

    // ── Petty Cash Vouchers ───────────────────────────────────────────
    await client.query(`
      INSERT INTO petty_cash_vouchers (id,no,date,category,amount,description,branch,payee,status) VALUES
      ('pc-1','PC-2026-001','2026-07-15','Fuel',12.500,'Delivery van fuel refill','Hoora','Gulf Gas Station','Paid'),
      ('pc-2','PC-2026-002','2026-07-14','Cleaning',25.000,'Deep cleaning supplies','Juffair','Al-Bader Supplies','Paid'),
      ('pc-3','PC-2026-003','2026-07-12','Repairs',45.000,'Fixing broken POS printer','Riffa','Tech Fix Bahrain','Paid'),
      ('pc-4','PC-2026-004','2026-07-10','Office Supplies',8.500,'A4 paper and pens','Head Office','Stationery World','Paid'),
      ('pc-5','PC-2026-005','2026-07-08','Miscellaneous',15.000,'Staff water and tea','Head Office','Al-Jazeera Market','Paid'),
      ('pc-6','PC-2026-006','2026-07-06','Fuel',15.000,'Manager car fuel','Muharraq','Shell Station','Paid'),
      ('pc-7','PC-2026-007','2026-07-03','Repairs',120.000,'AC maintenance service','Muharraq','Cool Tech','Paid'),
      ('pc-8','PC-2026-008','2026-07-01','Cleaning',18.000,'Window cleaning service','Juffair','Clean Masters','Paid'),
      ('pc-9','PC-2026-009','2026-06-28','Fuel',14.500,'Delivery van fuel','Hoora','Gulf Gas Station','Paid'),
      ('pc-10','PC-2026-010','2026-06-25','Office Supplies',22.000,'Printer ink cartridges','Head Office','Stationery World','Paid'),
      ('pc-11','PC-2026-011','2026-06-22','Miscellaneous',5.500,'Postal stamps','Head Office','Bahrain Post','Paid'),
      ('pc-12','PC-2026-012','2026-06-20','Repairs',35.000,'Plumbing fix in washroom','Zallaq','Plumbing Pro','Paid'),
      ('pc-13','PC-2026-013','2026-06-15','Cleaning',12.000,'Pest control visit','Isa Town','Pest Away','Paid'),
      ('pc-14','PC-2026-014','2026-06-10','Fuel',11.000,'Delivery bike fuel','Muharraq','Shell Station','Paid'),
      ('pc-15','PC-2026-015','2026-06-05','Office Supplies',16.500,'Files and folders','Head Office','Stationery World','Paid')
    `);
    console.log("Petty cash vouchers seeded");

    // ── Fixed Assets ──────────────────────────────────────────────────
    await client.query(`
      INSERT INTO fixed_assets (id,code,name,category,purchase_date,purchase_value,vendor,warranty_expiry,branch,assigned_to,status,history) VALUES
      ('fa-1','FA-0001','Dell XPS 15 Laptop','Laptop','2024-01-15',750.000,'Advantage IT Solutions','2027-01-15','Head Office','Ahmed Al-Farsi','Active','[{"id":"h1","date":"15 Jan 2024","description":"Asset purchased and registered","user":"Admin"},{"id":"h2","date":"18 Jan 2024","description":"Assigned to Ahmed Al-Farsi","user":"HR Dept"}]'::jsonb),
      ('fa-2','FA-0002','Epson LaserJet Pro','Printer','2023-03-20',125.500,'Bahrain Stationers','2024-03-20','Head Office','HR Dept','Active','[{"id":"h3","date":"20 Mar 2023","description":"Asset purchased","user":"Admin"}]'::jsonb),
      ('fa-3','FA-0003','Industrial Double Freezer','Freezer','2022-02-10',1200.000,'Gulf Kitchen Equipment','2025-02-10','Juffair','Kitchen','Under Maintenance','[{"id":"h4","date":"10 Feb 2022","description":"Asset purchased and installed","user":"Admin"},{"id":"h5","date":"05 Jun 2026","description":"Moved to Under Maintenance — cooling issue","user":"Chef Raj"}]'::jsonb),
      ('fa-4','FA-0004','Verifone POS Terminal','POS Machine','2025-05-05',450.000,'TechSolutions Middle East','2028-05-05','Hoora','Cashier 1','Active','[{"id":"h6","date":"05 May 2025","description":"Asset purchased","user":"Admin"}]'::jsonb),
      ('fa-5','FA-0005','Pizza Oven - Stone Base','Kitchen Equipment','2023-11-12',2400.000,'Gulf Kitchen Equipment','2026-11-12','Zallaq','Kitchen','Active','[{"id":"h7","date":"12 Nov 2023","description":"Asset purchased and installed","user":"Admin"}]'::jsonb),
      ('fa-6','FA-0006','Dining Chair Set (x40)','Furniture','2022-08-01',1800.000,'Manama Interiors','2024-08-01','Muharraq','Dining Area','Active','[{"id":"h8","date":"01 Aug 2022","description":"Asset purchased","user":"Admin"}]'::jsonb),
      ('fa-7','FA-0007','Walk-in Refrigerator','Refrigerator','2021-09-15',3500.000,'Gulf Kitchen Equipment','2023-09-15','Isa Town','Kitchen','Active','[{"id":"h9","date":"15 Sep 2021","description":"Asset purchased","user":"Admin"}]'::jsonb),
      ('fa-8','FA-0008','Commercial Dishwasher','Kitchen Equipment','2023-04-10',980.000,'Al-Futtaim Engineering','2026-04-10','Riffa','Kitchen','Active','[{"id":"h10","date":"10 Apr 2023","description":"Asset purchased and installed","user":"Admin"}]'::jsonb),
      ('fa-9','FA-0009','CCTV System (16 cameras)','Security Equipment','2024-06-01',1250.000,'Safe Guard Bahrain','2027-06-01','Head Office','Security Dept','Active','[{"id":"h11","date":"01 Jun 2024","description":"Full CCTV system installed","user":"Admin"}]'::jsonb),
      ('fa-10','FA-0010','Central Kitchen Hood','Kitchen Equipment','2022-03-15',2800.000,'Gulf Kitchen Equipment','2025-03-15','Mohammed Noor Bukhari Restaurant','Kitchen','Disposed','[{"id":"h12","date":"15 Mar 2022","description":"Asset purchased","user":"Admin"},{"id":"h13","date":"01 Jul 2026","description":"Disposed — replaced with new model","user":"Ahmed Al-Rashid"}]'::jsonb)
    `);
    console.log("Fixed assets seeded");

    // ── Bank Accounts ─────────────────────────────────────────────────
    await client.query(`
      INSERT INTO bank_accounts (id,code,name,bank_name,account_no,type,balance,branch) VALUES
      ('ba-1','CASH-001','Head Office Petty Cash','Cash','PETTY-HO',    'Cash',  1200.000,'Head Office'),
      ('ba-2','NBB-001', 'NBB Current Account',    'National Bank of Bahrain','BH12NBB0001234567890','Current',28500.000,'Head Office'),
      ('ba-3','BBK-001', 'BBK Current Account',    'Bank of Bahrain & Kuwait','BH29BBK0009876543210','Current',15550.000,'Juffair'),
      ('ba-4','AUB-001', 'Ahli United Bank',       'Ahli United Bank','BH67AUB0001122334455','Savings',  8200.000,'Riffa'),
      ('ba-5','CASH-002','Branch Cash Float',       'Cash','PETTY-BR',   'Cash',   2800.000,'Muharraq')
    `);
    console.log("Bank accounts seeded");

    // ── Bank Transactions ─────────────────────────────────────────────
    await client.query(`
      INSERT INTO bank_transactions (id,date,reference,description,debit,credit,balance,bank_account_id,type,reconciled) VALUES
      ('bt-1', '2026-07-01','REF-0701','Opening balance July',0,0,28500.000,'ba-2','Opening','Yes'),
      ('bt-2', '2026-07-01','REF-0701-A','Rent payment — July',4000.000,0,24500.000,'ba-2','Payment','Yes'),
      ('bt-3', '2026-07-03','INV-2026-031','Customer payment — invoice 031',0,1850.000,26350.000,'ba-2','Receipt','Yes'),
      ('bt-4', '2026-07-05','VP-2026-002','Vendor payment — Al Zain Meat',4238.000,0,22112.000,'ba-2','Payment','Yes'),
      ('bt-5', '2026-07-07','INV-2026-032','Customer payment — invoice 032',0,2400.000,24512.000,'ba-2','Receipt','Yes'),
      ('bt-6', '2026-07-10','UTIL-JUL','Utility bills transfer',620.000,0,23892.000,'ba-2','Payment','Yes'),
      ('bt-7', '2026-07-12','SAL-ADV','Salary advance transfer',12000.000,0,11892.000,'ba-2','Payroll','Yes'),
      ('bt-8', '2026-07-15','SALES-W2','Sales receipts week 2',0,28500.000,40392.000,'ba-2','Receipt','Yes'),
      ('bt-9', '2026-07-18','VP-2026-003','Vendor payment — Gulf Fresh',0,0,40392.000,'ba-2','Payment','No'),
      ('bt-10','2026-07-20','INSUR-JUL','Insurance premium',400.000,0,39992.000,'ba-2','Payment','Yes'),
      ('bt-11','2026-07-22','INV-2026-035','Customer payment',0,3200.000,43192.000,'ba-2','Receipt','Yes'),
      ('bt-12','2026-07-25','SALES-W3','Sales receipts week 3',0,18500.000,61692.000,'ba-2','Receipt','No'),
      ('bt-13','2026-07-28','MAINT-JUL','Maintenance & repairs',980.000,0,60712.000,'ba-2','Payment','No'),
      ('bt-14','2026-07-30','CLOSE-JUL','Month-end balance',0,0,28500.000,'ba-2','Closing','No'),
      ('bt-15','2026-07-01','BBK-OPEN','BBK opening balance July',0,0,15550.000,'ba-3','Opening','Yes'),
      ('bt-16','2026-07-10','BBK-INS','Insurance premium — Juffair',400.000,0,15150.000,'ba-3','Payment','Yes'),
      ('bt-17','2026-07-15','BBK-SALES','Juffair sales receipts',0,8200.000,23350.000,'ba-3','Receipt','Yes'),
      ('bt-18','2026-07-25','BBK-FOOD','Food cost payment',3200.000,0,20150.000,'ba-3','Payment','No')
    `);
    console.log("Bank transactions seeded");

    console.log("✅ Finance seed complete");
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch(e => { console.error(e); process.exit(1); });
