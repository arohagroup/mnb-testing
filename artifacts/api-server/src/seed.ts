/**
 * Comprehensive database seeder.
 * Creates all Drizzle-managed tables (if not yet migrated) and populates them
 * with realistic MNB Restaurant Group data on first boot.
 * Uses ON CONFLICT DO NOTHING so re-running is always safe.
 */
import { pool } from "@workspace/db";

export async function runSeed() {
  if (process.env.NODE_ENV === "production") return;
  const seedNonPosDemoData = false;
  // ── Create tables ────────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS employees (
      id               TEXT PRIMARY KEY,
      emp_id           TEXT NOT NULL UNIQUE,
      full_name        TEXT NOT NULL,
      cpr_number       TEXT NOT NULL,
      passport_number  TEXT,
      visa_number      TEXT,
      nationality      TEXT NOT NULL,
      department       TEXT NOT NULL,
      branch           TEXT NOT NULL,
      manager          TEXT,
      job_title        TEXT NOT NULL,
      date_of_joining  TEXT NOT NULL,
      status           TEXT NOT NULL DEFAULT 'Active',
      basic_salary     NUMERIC(12,3) NOT NULL DEFAULT 0,
      employment_type  TEXT DEFAULT 'Full-time',
      phone            TEXT,
      email            TEXT,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payroll_entries (
      id               TEXT PRIMARY KEY,
      employee_id      TEXT NOT NULL,
      name             TEXT NOT NULL,
      department       TEXT NOT NULL,
      branch           TEXT NOT NULL,
      period           TEXT NOT NULL DEFAULT 'July 2026',
      basic_salary     NUMERIC(12,3) NOT NULL DEFAULT 0,
      allowances       NUMERIC(12,3) NOT NULL DEFAULT 0,
      overtime         NUMERIC(12,3) NOT NULL DEFAULT 0,
      deductions       NUMERIC(12,3) NOT NULL DEFAULT 0,
      social_insurance NUMERIC(12,3) NOT NULL DEFAULT 0,
      status           TEXT NOT NULL DEFAULT 'Draft',
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS customers (
      id               TEXT PRIMARY KEY,
      type             TEXT NOT NULL DEFAULT 'Individual',
      name             TEXT NOT NULL,
      cr_number        TEXT,
      vat_number       TEXT,
      billing_address  TEXT,
      contact_person   TEXT,
      phone            TEXT NOT NULL,
      email            TEXT NOT NULL,
      total_orders     INTEGER DEFAULT 0,
      total_spend      NUMERIC(12,3) DEFAULT 0,
      status           TEXT NOT NULL DEFAULT 'Active',
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id               TEXT PRIMARY KEY,
      name             TEXT NOT NULL,
      cr_number        TEXT,
      vat_number       TEXT,
      contact_person   TEXT NOT NULL,
      phone            TEXT NOT NULL,
      email            TEXT NOT NULL,
      address          TEXT,
      bank_name        TEXT,
      iban             TEXT,
      payment_terms    TEXT NOT NULL DEFAULT 'Net 30',
      credit_limit     NUMERIC(12,3) DEFAULT 0,
      status           TEXT NOT NULL DEFAULT 'Active',
      category         TEXT NOT NULL,
      total_orders     INTEGER DEFAULT 0,
      total_spend      NUMERIC(12,3) DEFAULT 0,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id               TEXT PRIMARY KEY,
      no               TEXT NOT NULL UNIQUE,
      date             TEXT NOT NULL,
      branch           TEXT NOT NULL,
      category         TEXT NOT NULL,
      description      TEXT NOT NULL,
      amount           NUMERIC(12,3) NOT NULL,
      method           TEXT NOT NULL DEFAULT 'Bank Transfer',
      supplier         TEXT NOT NULL,
      reference        TEXT,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id            TEXT PRIMARY KEY,
      category_id   INTEGER NOT NULL,
      category_name TEXT NOT NULL,
      name          TEXT NOT NULL,
      price         NUMERIC(12,3) NOT NULL,
      image         TEXT,
      available     BOOLEAN NOT NULL DEFAULT TRUE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // ── Employees ─────────────────────────────────────────────────────────────────
  const empRows = [
    { id:"EMP-001", empId:"EMP-001", fullName:"Ahmed Al-Dosari",    cpr:"830101001",  passport:"BH1234501", visa:"V-001", nationality:"Bahraini",    dept:"Management",     branch:"Head Office",     manager:"",              jobTitle:"General Manager",       doj:"2018-01-15", status:"Active",   salary:1800, type:"Full-time", phone:"+973 3300 0001", email:"ahmed@mnb.bh" },
    { id:"EMP-002", empId:"EMP-002", fullName:"Sarah Al-Khalifa",   cpr:"900202002",  passport:"BH1234502", visa:"V-002", nationality:"Bahraini",    dept:"Finance",        branch:"Head Office",     manager:"Ahmed Al-Dosari",jobTitle:"Finance Manager",        doj:"2019-03-01", status:"Active",   salary:1400, type:"Full-time", phone:"+973 3300 0002", email:"sarah@mnb.bh" },
    { id:"EMP-003", empId:"EMP-003", fullName:"Ravi Kumar",         cpr:"850303003",  passport:"IN9876501", visa:"V-003", nationality:"Indian",       dept:"Kitchen",        branch:"Muharraq",manager:"Ahmed Al-Dosari",jobTitle:"Head Chef",              doj:"2019-06-10", status:"Active",   salary:1200, type:"Full-time", phone:"+973 3300 0003", email:"ravi@mnb.bh" },
    { id:"EMP-004", empId:"EMP-004", fullName:"Fatima Noor",        cpr:"920404004",  passport:"BH1234504", visa:"V-004", nationality:"Bahraini",    dept:"Front of House", branch:"Juffair",  manager:"Ahmed Al-Dosari",jobTitle:"Branch Manager",         doj:"2020-01-20", status:"Active",   salary:1100, type:"Full-time", phone:"+973 3300 0004", email:"fatima@mnb.bh" },
    { id:"EMP-005", empId:"EMP-005", fullName:"Mohammed Al-Farsi",  cpr:"880505005",  passport:"OM8765401", visa:"V-005", nationality:"Omani",        dept:"Kitchen",        branch:"Riffa",     manager:"Ravi Kumar",     jobTitle:"Line Cook",              doj:"2021-03-15", status:"Active",   salary:550, type:"Full-time",  phone:"+973 3300 0005", email:"mfarsi@mnb.bh" },
    { id:"EMP-006", empId:"EMP-006", fullName:"Grace Reyes",        cpr:"950606006",  passport:"PH1122001", visa:"V-006", nationality:"Filipino",     dept:"Front of House", branch:"Muharraq",manager:"Fatima Noor",    jobTitle:"Cashier",               doj:"2021-07-01", status:"Active",   salary:500, type:"Full-time",  phone:"+973 3300 0006", email:"grace@mnb.bh" },
    { id:"EMP-007", empId:"EMP-007", fullName:"Hassan Khalid",      cpr:"870707007",  passport:"BH1234507", visa:"V-007", nationality:"Bahraini",    dept:"Management",     branch:"Riffa",     manager:"Ahmed Al-Dosari",jobTitle:"Branch Manager",         doj:"2018-11-01", status:"Active",   salary:1050, type:"Full-time", phone:"+973 3300 0007", email:"hassan@mnb.bh" },
    { id:"EMP-008", empId:"EMP-008", fullName:"Priya Sharma",       cpr:"960808008",  passport:"IN9876502", visa:"V-008", nationality:"Indian",       dept:"HR",             branch:"Head Office",     manager:"Ahmed Al-Dosari",jobTitle:"HR Manager",             doj:"2020-04-01", status:"Active",   salary:950, type:"Full-time",  phone:"+973 3300 0008", email:"priya@mnb.bh" },
    { id:"EMP-009", empId:"EMP-009", fullName:"Omar Hassan",        cpr:"910909009",  passport:"BH1234509", visa:"V-009", nationality:"Bahraini",    dept:"Delivery",       branch:"Nuwaidrat",      manager:"Fatima Noor",    jobTitle:"Delivery Supervisor",   doj:"2022-02-01", status:"Active",   salary:700, type:"Full-time",  phone:"+973 3300 0009", email:"omar@mnb.bh" },
    { id:"EMP-010", empId:"EMP-010", fullName:"Elena Rodriguez",    cpr:"940110010",  passport:"PH1122002", visa:"V-010", nationality:"Filipino",     dept:"Kitchen",        branch:"Amwaj Lagoon",    manager:"Ravi Kumar",     jobTitle:"Pastry Chef",           doj:"2021-10-15", status:"Inactive", salary:750, type:"Full-time",  phone:"+973 3300 0010", email:"elena@mnb.bh" },
    { id:"EMP-011", empId:"EMP-011", fullName:"Raj Patel",          cpr:"860111011",  passport:"IN9876503", visa:"V-011", nationality:"Indian",       dept:"Management",     branch:"Hoora",manager:"Ahmed Al-Dosari",jobTitle:"Branch Manager",         doj:"2019-09-01", status:"Active",   salary:1000, type:"Full-time", phone:"+973 3300 0011", email:"raj@mnb.bh" },
    { id:"EMP-012", empId:"EMP-012", fullName:"Yusuf Al-Farsi",     cpr:"930212012",  passport:"BH1234512", visa:"V-012", nationality:"Bahraini",    dept:"Management",     branch:"Isa Town",        manager:"Ahmed Al-Dosari",jobTitle:"Branch Manager",         doj:"2020-08-01", status:"Active",   salary:1000, type:"Full-time", phone:"+973 3300 0012", email:"yusuf@mnb.bh" },
  ];

  if (seedNonPosDemoData) for (const e of empRows) {
    await pool.query(`
      INSERT INTO employees (id,emp_id,full_name,cpr_number,passport_number,visa_number,nationality,department,branch,manager,job_title,date_of_joining,status,basic_salary,employment_type,phone,email)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      ON CONFLICT (id) DO NOTHING
    `, [e.id,e.empId,e.fullName,e.cpr,e.passport,e.visa,e.nationality,e.dept,e.branch,e.manager,e.jobTitle,e.doj,e.status,e.salary,e.type,e.phone,e.email]);
  }

  // ── Payroll Entries ───────────────────────────────────────────────────────────
  const payRows = [
    { id:"PR-001", empId:"EMP-001", name:"Ahmed Al-Dosari",   dept:"Management",     branch:"Head Office",     basic:1800, allow:450,  ot:0,   ded:120, si:90,  status:"Approved" },
    { id:"PR-002", empId:"EMP-002", name:"Sarah Al-Khalifa",  dept:"Finance",        branch:"Head Office",     basic:1400, allow:350,  ot:80,  ded:90,  si:70,  status:"Approved" },
    { id:"PR-003", empId:"EMP-003", name:"Ravi Kumar",        dept:"Kitchen",        branch:"Muharraq",basic:1200, allow:300,  ot:120, ded:80,  si:60,  status:"Approved" },
    { id:"PR-004", empId:"EMP-004", name:"Fatima Noor",       dept:"Front of House", branch:"Juffair",  basic:1100, allow:275,  ot:60,  ded:75,  si:55,  status:"Approved" },
    { id:"PR-005", empId:"EMP-005", name:"Mohammed Al-Farsi", dept:"Kitchen",        branch:"Riffa",     basic:550,  allow:138,  ot:90,  ded:40,  si:28,  status:"Draft"    },
    { id:"PR-006", empId:"EMP-006", name:"Grace Reyes",       dept:"Front of House", branch:"Muharraq",basic:500,  allow:125,  ot:40,  ded:35,  si:25,  status:"Draft"    },
    { id:"PR-007", empId:"EMP-007", name:"Hassan Khalid",     dept:"Management",     branch:"Riffa",     basic:1050, allow:263,  ot:0,   ded:70,  si:53,  status:"Approved" },
    { id:"PR-008", empId:"EMP-008", name:"Priya Sharma",      dept:"HR",             branch:"Head Office",     basic:950,  allow:238,  ot:0,   ded:65,  si:48,  status:"Approved" },
    { id:"PR-009", empId:"EMP-009", name:"Omar Hassan",       dept:"Delivery",       branch:"Nuwaidrat",      basic:700,  allow:175,  ot:50,  ded:48,  si:35,  status:"Draft"    },
    { id:"PR-010", empId:"EMP-010", name:"Elena Rodriguez",   dept:"Kitchen",        branch:"Amwaj Lagoon",    basic:750,  allow:188,  ot:30,  ded:50,  si:38,  status:"On Hold"  },
    { id:"PR-011", empId:"EMP-011", name:"Raj Patel",         dept:"Management",     branch:"Hoora",basic:1000, allow:250,  ot:0,   ded:68,  si:50,  status:"Approved" },
    { id:"PR-012", empId:"EMP-012", name:"Yusuf Al-Farsi",    dept:"Management",     branch:"Isa Town",        basic:1000, allow:250,  ot:0,   ded:68,  si:50,  status:"Approved" },
  ];

  if (seedNonPosDemoData) for (const p of payRows) {
    await pool.query(`
      INSERT INTO payroll_entries (id,employee_id,name,department,branch,period,basic_salary,allowances,overtime,deductions,social_insurance,status)
      VALUES ($1,$2,$3,$4,$5,'July 2026',$6,$7,$8,$9,$10,$11)
      ON CONFLICT (id) DO NOTHING
    `, [p.id,p.empId,p.name,p.dept,p.branch,p.basic,p.allow,p.ot,p.ded,p.si,p.status]);
  }

  // ── Customers ─────────────────────────────────────────────────────────────────
  const custRows = [
    { id:"C-001", type:"Corporate", name:"Gulf Hotels Group",        cr:"12345-1", vat:"200001000001", addr:"Manama Centre, Bahrain",       contact:"Khalid Al-Rasheed", phone:"+973 1700 1001", email:"procurement@gulfhotels.bh",  orders:48, spend:9250.000, status:"Active"   },
    { id:"C-002", type:"Corporate", name:"Bapco Catering Services",  cr:"23456-1", vat:"200002000002", addr:"Awali, Southern Governorate",  contact:"Nadia Al-Mansoori", phone:"+973 1700 1002", email:"catering@bapco.bh",          orders:36, spend:7400.500, status:"Active"   },
    { id:"C-003", type:"Corporate", name:"BBK Corporate Events",     cr:"34567-1", vat:"200003000003", addr:"Diplomatic Area, Manama",      contact:"Sara Al-Zayani",    phone:"+973 1700 1003", email:"events@bbk.com.bh",          orders:22, spend:4800.000, status:"Active"   },
    { id:"C-004", type:"Individual",name:"Mohammed Al-Kooheji",      cr:"",        vat:"",             addr:"Riffa, Southern Governorate",  contact:"Mohammed Al-Kooheji",phone:"+973 3900 2001", email:"m.kooheji@mail.com",         orders:12, spend:980.750,  status:"Active"   },
    { id:"C-005", type:"Individual",name:"Aisha Bint Khalid",        cr:"",        vat:"",             addr:"Juffair, Capital Governorate", contact:"Aisha Bint Khalid", phone:"+973 3900 2002", email:"aisha.k@mail.com",           orders:8,  spend:620.000,  status:"Active"   },
    { id:"C-006", type:"Corporate", name:"ALBA Catering Division",   cr:"45678-1", vat:"200004000004", addr:"Alba City, Bahrain",           contact:"Ali Al-Baharna",    phone:"+973 1700 1004", email:"catering@alba.com.bh",       orders:60, spend:12500.000,status:"Active"   },
    { id:"C-007", type:"Corporate", name:"Mumtalakat Events",        cr:"56789-1", vat:"200005000005", addr:"Seef District, Manama",        contact:"Hessa Al-Khalifa",  phone:"+973 1700 1005", email:"events@mumtalakat.bh",       orders:15, spend:3200.000, status:"Active"   },
    { id:"C-008", type:"Individual",name:"Yousif Abdulla",           cr:"",        vat:"",             addr:"Muharraq Governorate",         contact:"Yousif Abdulla",    phone:"+973 3900 2003", email:"yousif.a@mail.com",          orders:5,  spend:320.500,  status:"Active"   },
    { id:"C-009", type:"Corporate", name:"Ithmaar Bank Catering",    cr:"67890-1", vat:"200006000006", addr:"Seef District, Manama",        contact:"Mariam Al-Dossary", phone:"+973 1700 1006", email:"catering@ithmaar.com",       orders:24, spend:5100.000, status:"Active"   },
    { id:"C-010", type:"Individual",name:"Fatima Al-Noaimi",         cr:"",        vat:"",             addr:"Hamad Town, Bahrain",          contact:"Fatima Al-Noaimi",  phone:"+973 3900 2004", email:"f.noaimi@mail.com",          orders:10, spend:780.000,  status:"Inactive" },
  ];

  if (seedNonPosDemoData) for (const c of custRows) {
    await pool.query(`
      INSERT INTO customers (id,type,name,cr_number,vat_number,billing_address,contact_person,phone,email,total_orders,total_spend,status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (id) DO NOTHING
    `, [c.id,c.type,c.name,c.cr,c.vat,c.addr,c.contact,c.phone,c.email,c.orders,c.spend,c.status]);
  }

  // ── Vendors ───────────────────────────────────────────────────────────────────
  const vendorRows = [
    { id:"V-001", name:"Al-Jazira Meat Supplies",    cr:"11111-1", vat:"200010000001", contact:"Nasser Al-Jaziri",  phone:"+973 1760 0001", email:"sales@jazira-meat.bh",    addr:"Sitra Industrial Area",   bank:"BBK",      iban:"BH29BBK00000000001234",  terms:"Net 30", limit:5000,  status:"Active", cat:"Meat & Poultry", orders:72, spend:18400.000 },
    { id:"V-002", name:"Gulf Fresh Vegetables",      cr:"22222-1", vat:"200010000002", contact:"Layla Al-Mahmood",  phone:"+973 1760 0002", email:"orders@gulffresh.bh",     addr:"Manama Wholesale Market", bank:"NBB",      iban:"BH29NBB00000000002345",  terms:"Net 15", limit:3000,  status:"Active", cat:"Vegetables & Fruits", orders:120, spend:12600.000 },
    { id:"V-003", name:"Bahrain Flour Mills",        cr:"33333-1", vat:"200010000003", contact:"Ibrahim Al-Hashim", phone:"+973 1760 0003", email:"trade@bflour.bh",         addr:"Hidd Industrial Area",    bank:"AUB",      iban:"BH29AUB00000000003456",  terms:"Net 30", limit:4000,  status:"Active", cat:"Dry Goods", orders:48, spend:8200.000 },
    { id:"V-004", name:"Nader's Dairy & Eggs",       cr:"44444-1", vat:"200010000004", contact:"Nader Al-Mannai",   phone:"+973 1760 0004", email:"supply@nadersdairy.bh",   addr:"Muharraq Industrial",     bank:"Ahli Utd", iban:"BH29AUBL00000000004567", terms:"Net 7",  limit:2000,  status:"Active", cat:"Dairy & Eggs", orders:96, spend:9800.000 },
    { id:"V-005", name:"Seef Spice Trading",         cr:"55555-1", vat:"200010000005", contact:"Ali Al-Tarroumi",   phone:"+973 1760 0005", email:"info@seefspice.bh",       addr:"Old Manama Souq",         bank:"BBK",      iban:"BH29BBK00000000005678",  terms:"Net 30", limit:1500,  status:"Active", cat:"Spices & Herbs", orders:36, spend:4100.000 },
    { id:"V-006", name:"PackPro Bahrain",            cr:"66666-1", vat:"200010000006", contact:"Reem Al-Suwaidi",   phone:"+973 1760 0006", email:"sales@packpro.bh",        addr:"East Riffa",              bank:"NBB",      iban:"BH29NBB00000000006789",  terms:"Net 30", limit:3500,  status:"Active", cat:"Packaging", orders:24, spend:6300.000 },
    { id:"V-007", name:"Al-Watania Frozen Foods",    cr:"77777-1", vat:"200010000007", contact:"Walid Al-Ansari",   phone:"+973 1760 0007", email:"orders@alwatania.bh",     addr:"Sitra Cold Storage",      bank:"BISB",     iban:"BH29BISB00000000007890", terms:"Net 14", limit:6000,  status:"Active", cat:"Frozen Goods", orders:60, spend:15200.000 },
    { id:"V-008", name:"CleanAid Supplies",          cr:"88888-1", vat:"200010000008", contact:"Suha Al-Rumaihi",   phone:"+973 1760 0008", email:"info@cleanaid.bh",        addr:"Hamad Town",              bank:"KFH",      iban:"BH29KFH00000000008901",  terms:"Net 30", limit:1000,  status:"Inactive", cat:"Cleaning & Hygiene", orders:18, spend:2100.000 },
  ];

  if (seedNonPosDemoData) for (const v of vendorRows) {
    await pool.query(`
      INSERT INTO vendors (id,name,cr_number,vat_number,contact_person,phone,email,address,bank_name,iban,payment_terms,credit_limit,status,category,total_orders,total_spend)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
      ON CONFLICT (id) DO NOTHING
    `, [v.id,v.name,v.cr,v.vat,v.contact,v.phone,v.email,v.addr,v.bank,v.iban,v.terms,v.limit,v.status,v.cat,v.orders,v.spend]);
  }

  // ── Expenses ──────────────────────────────────────────────────────────────────
  const expRows = [
    { id:"EXP-2026-001", no:"EXP-2026-001", date:"2026-07-02", branch:"Muharraq",    cat:"Utilities",    desc:"Monthly electricity & water bill",     amount:380.000, method:"Bank Transfer", supplier:"Ministry of Works",     ref:"MOWE-2026-07" },
    { id:"EXP-2026-002", no:"EXP-2026-002", date:"2026-07-05", branch:"Juffair",      cat:"Maintenance",  desc:"A/C service & filter replacement",      amount:145.500, method:"Bank Transfer", supplier:"CoolAir Services",      ref:"CA-6712"      },
    { id:"EXP-2026-003", no:"EXP-2026-003", date:"2026-07-08", branch:"Riffa",         cat:"Marketing",    desc:"Social media advertising – July",       amount:250.000, method:"Credit Card",   supplier:"Meta Ads",              ref:"META-0708"    },
    { id:"EXP-2026-004", no:"EXP-2026-004", date:"2026-07-10", branch:"Head Office",         cat:"Office",       desc:"Stationery & printing supplies",         amount:82.750,  method:"Cash",          supplier:"Office Max Bahrain",    ref:"OM-4421"      },
    { id:"EXP-2026-005", no:"EXP-2026-005", date:"2026-07-12", branch:"Hoora",    cat:"Utilities",    desc:"Monthly internet & phone line",          amount:95.000,  method:"Bank Transfer", supplier:"Batelco",               ref:"BTC-2026-07"  },
    { id:"EXP-2026-006", no:"EXP-2026-006", date:"2026-07-15", branch:"Muharraq",    cat:"Maintenance",  desc:"Kitchen equipment deep clean",           amount:210.000, method:"Bank Transfer", supplier:"CleanPro Bahrain",      ref:"CP-3318"      },
    { id:"EXP-2026-007", no:"EXP-2026-007", date:"2026-07-17", branch:"Nuwaidrat",          cat:"Utilities",    desc:"LPG gas cylinders refill x8",            amount:128.000, method:"Cash",          supplier:"National Gas Company",  ref:"NGC-9901"     },
    { id:"EXP-2026-008", no:"EXP-2026-008", date:"2026-07-19", branch:"Muharraq Souq",       cat:"Maintenance",  desc:"Refrigerator unit compressor repair",   amount:320.000, method:"Bank Transfer", supplier:"FrostFix Bahrain",      ref:"FF-2245"      },
    { id:"EXP-2026-009", no:"EXP-2026-009", date:"2026-07-21", branch:"Head Office",         cat:"HR & Training",desc:"Staff food safety certification",        amount:480.000, method:"Bank Transfer", supplier:"NSF International",     ref:"NSF-BH-0721"  },
    { id:"EXP-2026-010", no:"EXP-2026-010", date:"2026-07-22", branch:"Isa Town",            cat:"Marketing",    desc:"In-store menu board redesign",           amount:175.000, method:"Cheque",        supplier:"SignPro Bahrain",       ref:"SP-8843"      },
    { id:"EXP-2026-011", no:"EXP-2026-011", date:"2026-07-24", branch:"Amwaj Lagoon",        cat:"Utilities",    desc:"Monthly electricity bill",               amount:425.000, method:"Bank Transfer", supplier:"Ministry of Works",     ref:"MOWE-2026-07B"},
    { id:"EXP-2026-012", no:"EXP-2026-012", date:"2026-07-26", branch:"Riffa",         cat:"Office",       desc:"POS terminal annual software license",   amount:600.000, method:"Bank Transfer", supplier:"KNET Solutions",        ref:"KNET-0726"    },
    { id:"EXP-2026-013", no:"EXP-2026-013", date:"2026-07-28", branch:"Juffair",      cat:"Maintenance",  desc:"Exhaust hood cleaning & grease trap",    amount:180.000, method:"Cash",          supplier:"HygieneFirst",          ref:"HF-5501"      },
    { id:"EXP-2026-014", no:"EXP-2026-014", date:"2026-07-30", branch:"Hoora",    cat:"Marketing",    desc:"Ramadan loyalty campaign materials",     amount:350.000, method:"Credit Card",   supplier:"PrintXpress Bahrain",   ref:"PX-7712"      },
    { id:"EXP-2026-015", no:"EXP-2026-015", date:"2026-07-31", branch:"Head Office",         cat:"Insurance",    desc:"Annual commercial kitchen insurance",   amount:1200.000,method:"Bank Transfer", supplier:"Gulf Insurance Group",  ref:"GIG-ANN-2026" },
  ];

  if (seedNonPosDemoData) for (const ex of expRows) {
    await pool.query(`
      INSERT INTO expenses (id,no,date,branch,category,description,amount,method,supplier,reference)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (id) DO NOTHING
    `, [ex.id,ex.no,ex.date,ex.branch,ex.cat,ex.desc,ex.amount,ex.method,ex.supplier,ex.ref]);
  }

  // ── Menu Categories ───────────────────────────────────────────────────────────
  const cats = [
    { name:"Grills",      order:1 },
    { name:"Main Course", order:2 },
    { name:"Appetizers",  order:3 },
    { name:"Salads",      order:4 },
    { name:"Soups",       order:5 },
    { name:"Sandwiches",  order:6 },
    { name:"Beverages",   order:7 },
    { name:"Desserts",    order:8 },
  ];
  for (const c of cats) {
    await pool.query(
      `INSERT INTO menu_categories (name, sort_order) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING`,
      [c.name, c.order]
    );
  }

  // ── Menu Items ────────────────────────────────────────────────────────────────
  // Get category IDs
  const { rows: catRows } = await pool.query(`SELECT id, name FROM menu_categories`);
  const catMap: Record<string, number> = {};
  catRows.forEach((r: any) => { catMap[r.name] = r.id; });

  const U = (id: string) => `https://images.unsplash.com/photo-${id}?w=400&q=80&fit=crop`;
  const menuItems = [
    // Grills
    { id:"MI-001", cat:"Grills",      name:"Mixed Grill Platter",  price:8.500, avail:true,  img:U("1544025162-d76538a6d0d3") },
    { id:"MI-002", cat:"Grills",      name:"Grilled Hammour",       price:6.000, avail:true,  img:U("1467003909585-2f8a72700288") },
    { id:"MI-003", cat:"Grills",      name:"Grilled Prawns",        price:7.500, avail:true,  img:U("1603360946369-dc9bb6258143") },
    { id:"MI-004", cat:"Grills",      name:"Lamb Chops",            price:9.000, avail:true,  img:U("1558030006-450675393462") },
    { id:"MI-005", cat:"Grills",      name:"Chicken Tikka",         price:4.500, avail:true,  img:U("1599487488170-d11ec9c172f0") },
    { id:"MI-006", cat:"Grills",      name:"Grilled Salmon",        price:8.000, avail:true,  img:U("1519708227418-c8fd9a32b7a2") },
    // Main Course
    { id:"MI-007", cat:"Main Course", name:"Chicken Machboos",      price:3.500, avail:true,  img:U("1585937421612-70a008356fbe") },
    { id:"MI-008", cat:"Main Course", name:"Lamb Ouzi",             price:5.500, avail:true,  img:U("1529563021893-cc83c992d75d") },
    { id:"MI-009", cat:"Main Course", name:"Kabsa Rice",            price:4.500, avail:true,  img:U("1596797038530-2c107229654b") },
    { id:"MI-010", cat:"Main Course", name:"Thareed",               price:4.000, avail:true,  img:U("1547592180-85f173990554") },
    { id:"MI-011", cat:"Main Course", name:"Biryani",               price:3.750, avail:true,  img:U("1631515243349-e0cb75fb8d3a") },
    // Appetizers
    { id:"MI-012", cat:"Appetizers",  name:"Hummus & Bread",        price:1.500, avail:true,  img:U("1585032226651-759b368d7246") },
    { id:"MI-013", cat:"Appetizers",  name:"Stuffed Vine Leaves",   price:2.500, avail:true,  img:U("1534422298391-e4f8c172dddb") },
    { id:"MI-014", cat:"Appetizers",  name:"Mutabbal",              price:1.500, avail:true,  img:U("1511690743698-d9d85f2fbf38") },
    { id:"MI-015", cat:"Appetizers",  name:"Fatayer",               price:2.000, avail:true,  img:U("1601050690597-df0568f70950") },
    // Salads
    { id:"MI-016", cat:"Salads",      name:"Fattoush Salad",        price:1.800, avail:true,  img:U("1512621776951-a57141f2eefd") },
    { id:"MI-017", cat:"Salads",      name:"Caesar Salad",          price:2.200, avail:true,  img:U("1546069901-ba9599a7e63c") },
    { id:"MI-018", cat:"Salads",      name:"Tabbouleh",             price:1.600, avail:true,  img:U("1505253716362-afaea1d3d1af") },
    // Soups
    { id:"MI-019", cat:"Soups",       name:"Lentil Soup",           price:1.200, avail:true,  img:U("1547592166-23ac45744acd") },
    { id:"MI-020", cat:"Soups",       name:"Harees",                price:2.000, avail:false, img:U("1476718406336-4b8e92e1e0eb") },
    // Sandwiches
    { id:"MI-021", cat:"Sandwiches",  name:"Shawarma Wrap",         price:1.800, avail:true,  img:U("1529006557810-274b9b2fc783") },
    { id:"MI-022", cat:"Sandwiches",  name:"Falafel Wrap",          price:1.500, avail:true,  img:U("1529006557810-274b9b2fc783") },
    { id:"MI-023", cat:"Sandwiches",  name:"Kofta Burger",          price:2.200, avail:true,  img:U("1568901346375-23c9450c58cd") },
    // Beverages
    { id:"MI-024", cat:"Beverages",   name:"Karak Tea",             price:0.500, avail:true,  img:U("1576092768241-dec231879fc3") },
    { id:"MI-025", cat:"Beverages",   name:"Arabic Coffee",         price:0.300, avail:true,  img:U("1509042239860-f550ce710b93") },
    { id:"MI-026", cat:"Beverages",   name:"Fresh Orange Juice",    price:1.200, avail:true,  img:U("1621506289937-a8e4df240d0b") },
    { id:"MI-027", cat:"Beverages",   name:"Laban",                 price:0.500, avail:true,  img:U("1571167530149-c1105da0b9d0") },
    { id:"MI-028", cat:"Beverages",   name:"Soft Drink",            price:0.400, avail:true,  img:U("1527960471264-932f39eb5846") },
    // Desserts
    { id:"MI-029", cat:"Desserts",    name:"Kunafa",                price:2.000, avail:true,  img:U("1579306194872-64d3b7bac4c2") },
    { id:"MI-030", cat:"Desserts",    name:"Luqaimat",              price:1.500, avail:true,  img:U("1551024709-8f23befc6f87") },
    { id:"MI-031", cat:"Desserts",    name:"Umm Ali",               price:1.800, avail:true,  img:U("1563729784474-d77dbb933a9e") },
    { id:"MI-032", cat:"Desserts",    name:"Baklava",               price:2.500, avail:true,  img:U("1519915028121-7d3463d20b13") },
  ];

  for (const m of menuItems) {
    const catId = catMap[m.cat];
    if (!catId) continue;
    await pool.query(`
      INSERT INTO menu_items (id, category_id, category_name, name, price, image, available)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (id) DO NOTHING
    `, [m.id, catId, m.cat, m.name, m.price, m.img, m.avail]);
  }

  // ── Restaurant Tables ─────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS restaurant_tables (
      id               TEXT PRIMARY KEY,
      number           TEXT NOT NULL,
      zone             TEXT NOT NULL,
      location         TEXT NOT NULL,
      capacity         INTEGER NOT NULL,
      status           TEXT NOT NULL DEFAULT 'Available',
      bill             NUMERIC(10,3),
      seated           TEXT,
      reservation_name TEXT,
      reservation_time TEXT
    )
  `);

  const tableLocations = [
    "Muharraq", "Juffair", "Riffa",
    "Hoora", "Nuwaidrat", "Isa Town",
  ];
  const tableZones = ["Main Hall", "Terrace", "VIP", "Family Section"];
  let tIdx = 1;
  for (const loc of tableLocations) {
    for (let t = 1; t <= 8; t++) {
      const id = `TBL-${String(tIdx).padStart(3,"0")}`;
      const zone = tableZones[(t - 1) % tableZones.length];
      const cap = [2, 4, 4, 6, 6, 8, 2, 4][t - 1];
      const statuses = ["Available","Occupied","Available","Reserved","Occupied","Available","Available","Occupied"];
      const status = statuses[t - 1];
      const bill = status === "Occupied" ? (12 + t * 3.5).toFixed(3) : null;
      const seated = status === "Occupied" ? `${cap - 1} guests` : null;
      const resName = status === "Reserved" ? "Al-Khalifa Family" : null;
      const resTime = status === "Reserved" ? "19:30" : null;
      await pool.query(`
        INSERT INTO restaurant_tables (id, number, zone, location, capacity, status, bill, seated, reservation_name, reservation_time)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT (id) DO NOTHING
      `, [id, `T${t}`, zone, loc, cap, status, bill, seated, resName, resTime]);
      tIdx++;
    }
  }

  // ── Orders ────────────────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id         TEXT PRIMARY KEY,
      order_no   TEXT NOT NULL,
      date       TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      location   TEXT NOT NULL,
      table_no   TEXT NOT NULL,
      amount     NUMERIC(10,3) NOT NULL,
      status     TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  const orderData = [
    // Today (2026-08-11, Tue) — across locations
    { id:"ORD-001", no:"ORD-001", date:"2026-08-11", day:"Tue", loc:"Muharraq",    tbl:"T1", amt:18.500, status:"Served"    },
    { id:"ORD-002", no:"ORD-002", date:"2026-08-11", day:"Tue", loc:"Muharraq",    tbl:"T3", amt:24.750, status:"Served"    },
    { id:"ORD-003", no:"ORD-003", date:"2026-08-11", day:"Tue", loc:"Muharraq",    tbl:"T5", amt:12.000, status:"Preparing" },
    { id:"ORD-004", no:"ORD-004", date:"2026-08-11", day:"Tue", loc:"Juffair",      tbl:"T2", amt:31.500, status:"Served"    },
    { id:"ORD-005", no:"ORD-005", date:"2026-08-11", day:"Tue", loc:"Juffair",      tbl:"T4", amt:16.250, status:"Ready"     },
    { id:"ORD-006", no:"ORD-006", date:"2026-08-11", day:"Tue", loc:"Riffa",         tbl:"T1", amt:22.000, status:"Served"    },
    { id:"ORD-007", no:"ORD-007", date:"2026-08-11", day:"Tue", loc:"Riffa",         tbl:"T6", amt:45.000, status:"Served"    },
    { id:"ORD-008", no:"ORD-008", date:"2026-08-11", day:"Tue", loc:"Hoora",    tbl:"T2", amt:9.500,  status:"Preparing" },
    { id:"ORD-009", no:"ORD-009", date:"2026-08-11", day:"Tue", loc:"Nuwaidrat",          tbl:"T3", amt:27.750, status:"Served"    },
    { id:"ORD-010", no:"ORD-010", date:"2026-08-11", day:"Tue", loc:"Isa Town",            tbl:"T1", amt:14.000, status:"Ready"     },
    { id:"ORD-011", no:"ORD-011", date:"2026-08-11", day:"Tue", loc:"Muharraq",    tbl:"T2", amt:33.000, status:"Served"    },
    { id:"ORD-012", no:"ORD-012", date:"2026-08-11", day:"Tue", loc:"Juffair",      tbl:"T5", amt:19.500, status:"Served"    },
    // Past week
    { id:"ORD-013", no:"ORD-013", date:"2026-08-10", day:"Mon", loc:"Muharraq",    tbl:"T1", amt:28.000, status:"Served"    },
    { id:"ORD-014", no:"ORD-014", date:"2026-08-10", day:"Mon", loc:"Riffa",         tbl:"T3", amt:41.500, status:"Served"    },
    { id:"ORD-015", no:"ORD-015", date:"2026-08-09", day:"Sun", loc:"Juffair",      tbl:"T2", amt:55.000, status:"Served"    },
    { id:"ORD-016", no:"ORD-016", date:"2026-08-09", day:"Sun", loc:"Isa Town",            tbl:"T4", amt:18.750, status:"Served"    },
    { id:"ORD-017", no:"ORD-017", date:"2026-08-08", day:"Sat", loc:"Muharraq",    tbl:"T5", amt:62.000, status:"Served"    },
    { id:"ORD-018", no:"ORD-018", date:"2026-08-08", day:"Sat", loc:"Hoora",    tbl:"T1", amt:37.500, status:"Served"    },
    { id:"ORD-019", no:"ORD-019", date:"2026-08-07", day:"Fri", loc:"Riffa",         tbl:"T2", amt:48.000, status:"Served"    },
    { id:"ORD-020", no:"ORD-020", date:"2026-08-07", day:"Fri", loc:"Nuwaidrat",          tbl:"T3", amt:29.250, status:"Served"    },
    { id:"ORD-021", no:"ORD-021", date:"2026-08-06", day:"Thu", loc:"Muharraq",    tbl:"T4", amt:22.500, status:"Served"    },
    { id:"ORD-022", no:"ORD-022", date:"2026-08-06", day:"Thu", loc:"Juffair",      tbl:"T1", amt:34.000, status:"Served"    },
    { id:"ORD-023", no:"ORD-023", date:"2026-08-05", day:"Wed", loc:"Isa Town",            tbl:"T2", amt:15.500, status:"Served"    },
    { id:"ORD-024", no:"ORD-024", date:"2026-08-05", day:"Wed", loc:"Riffa",         tbl:"T5", amt:52.750, status:"Served"    },
  ];

  for (const o of orderData) {
    await pool.query(`
      INSERT INTO orders (id, order_no, date, day_of_week, location, table_no, amount, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (id) DO NOTHING
    `, [o.id, o.no, o.date, o.day, o.loc, o.tbl, o.amt, o.status]);
  }

  // ── Purchase Orders & Purchase Order Lines ───────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id            TEXT PRIMARY KEY,
      no            TEXT NOT NULL UNIQUE,
      date          TEXT NOT NULL,
      vendor_id     TEXT,
      vendor_name   TEXT NOT NULL,
      branch        TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'Draft',
      notes         TEXT DEFAULT '',
      delivery_date TEXT DEFAULT '',
      total         NUMERIC(12,3) NOT NULL DEFAULT 0,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS purchase_order_lines (
      id         SERIAL PRIMARY KEY,
      po_id      TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      item       TEXT NOT NULL,
      qty        NUMERIC(12,3) NOT NULL,
      unit       TEXT NOT NULL,
      unit_price NUMERIC(12,3) NOT NULL,
      total      NUMERIC(12,3) NOT NULL
    );
  `);

  const poRows = [
    { id:"PO-2026-001", no:"PO-2026-001", date:"2026-01-05", vid:"V-001", vname:"Al-Jazira Meat Supplies",  branch:"Hoora",       status:"Received", delivery:"2026-01-08",  total:1680.000, item:"Lamb Fillet",     qty:80,  unit:"kg",   up:21.000  },
    { id:"PO-2026-002", no:"PO-2026-002", date:"2026-01-10", vid:"V-002", vname:"Gulf Fresh Vegetables",     branch:"Juffair",     status:"Received", delivery:"2026-01-12",  total:564.000,  item:"Tomatoes",        qty:120, unit:"kg",   up:4.700   },
    { id:"PO-2026-003", no:"PO-2026-003", date:"2026-02-02", vid:"V-003", vname:"Bahrain Flour Mills",       branch:"Muharraq",    status:"Received", delivery:"2026-02-05",  total:850.000,  item:"Basmati Rice",    qty:200, unit:"kg",   up:4.250   },
    { id:"PO-2026-004", no:"PO-2026-004", date:"2026-02-15", vid:"V-001", vname:"Al-Jazira Meat Supplies",  branch:"Riffa",       status:"Received", delivery:"2026-02-18",  total:1890.000, item:"Chicken Breast",  qty:90,  unit:"kg",   up:21.000  },
    { id:"PO-2026-005", no:"PO-2026-005", date:"2026-03-05", vid:"V-004", vname:"Nader's Dairy & Eggs",      branch:"Isa Town",    status:"Received", delivery:"2026-03-07",  total:432.000,  item:"Fresh Milk",      qty:300, unit:"ltr",  up:1.440   },
    { id:"PO-2026-006", no:"PO-2026-006", date:"2026-03-18", vid:"V-005", vname:"Seef Spice Trading",        branch:"Nuwaidrat",   status:"Received", delivery:"2026-03-20",  total:290.000,  item:"Mixed Spices",    qty:50,  unit:"kg",   up:5.800   },
    { id:"PO-2026-007", no:"PO-2026-007", date:"2026-04-01", vid:"V-001", vname:"Al-Jazira Meat Supplies",  branch:"Hoora",       status:"Received", delivery:"2026-04-04",  total:2100.000, item:"Lamb Chops",      qty:100, unit:"kg",   up:21.000  },
    { id:"PO-2026-008", no:"PO-2026-008", date:"2026-04-12", vid:"V-002", vname:"Gulf Fresh Vegetables",     branch:"Zallaq",      status:"Received", delivery:"2026-04-14",  total:648.000,  item:"Onions",          qty:200, unit:"kg",   up:3.240   },
    { id:"PO-2026-009", no:"PO-2026-009", date:"2026-05-03", vid:"V-006", vname:"PackPro Bahrain",            branch:"Muharraq",    status:"Received", delivery:"2026-05-06",  total:810.000,  item:"Food Containers",  qty:1000,unit:"pcs",  up:0.810   },
    { id:"PO-2026-010", no:"PO-2026-010", date:"2026-05-10", vid:"V-001", vname:"Al-Jazira Meat Supplies",  branch:"Juffair",     status:"Received", delivery:"2026-05-13",  total:1800.000, item:"Chicken Breast",  qty:100, unit:"kg",   up:18.000  },
    { id:"PO-2026-011", no:"PO-2026-011", date:"2026-05-25", vid:"V-003", vname:"Bahrain Flour Mills",       branch:"Riffa",       status:"Received", delivery:"2026-05-28",  total:740.000,  item:"Wheat Flour",     qty:200, unit:"kg",   up:3.700   },
    { id:"PO-2026-012", no:"PO-2026-012", date:"2026-06-08", vid:"V-007", vname:"Al-Watania Frozen Foods",  branch:"Isa Town",    status:"Received", delivery:"2026-06-11",  total:1220.000, item:"Frozen Prawns",   qty:50,  unit:"kg",   up:24.400  },
    { id:"PO-2026-013", no:"PO-2026-013", date:"2026-06-20", vid:"V-004", vname:"Nader's Dairy & Eggs",      branch:"Hoora",       status:"Received", delivery:"2026-06-22",  total:470.000,  item:"Eggs",            qty:500, unit:"pcs",  up:0.940   },
    { id:"PO-2026-014", no:"PO-2026-014", date:"2026-07-02", vid:"V-001", vname:"Al-Jazira Meat Supplies",  branch:"Muharraq",    status:"Received", delivery:"2026-07-05",  total:1980.000, item:"Mixed Meat",      qty:90,  unit:"kg",   up:22.000  },
    { id:"PO-2026-015", no:"PO-2026-015", date:"2026-07-15", vid:"V-002", vname:"Gulf Fresh Vegetables",     branch:"Juffair",     status:"Received", delivery:"2026-07-17",  total:590.000,  item:"Vegetables Mix",  qty:150, unit:"kg",   up:3.933   },
    { id:"PO-2026-016", no:"PO-2026-016", date:"2026-08-01", vid:"V-005", vname:"Seef Spice Trading",        branch:"Riffa",       status:"Approved", delivery:"2026-08-05",  total:265.000,  item:"Cardamom",        qty:20,  unit:"kg",   up:13.250  },
    { id:"PO-2026-017", no:"PO-2026-017", date:"2026-08-06", vid:"V-001", vname:"Al-Jazira Meat Supplies",  branch:"Hoora",       status:"Sent",     delivery:"2026-08-10",  total:2250.000, item:"Chicken & Lamb",  qty:100, unit:"kg",   up:22.500  },
    { id:"PO-2026-018", no:"PO-2026-018", date:"2026-08-09", vid:"V-007", vname:"Al-Watania Frozen Foods",  branch:"Zallaq",      status:"Draft",    delivery:"2026-08-14",  total:980.000,  item:"Frozen Seafood",  qty:40,  unit:"kg",   up:24.500  },
  ];

  if (seedNonPosDemoData) for (const po of poRows) {
    await pool.query(`
      INSERT INTO purchase_orders (id,no,date,vendor_id,vendor_name,branch,status,delivery_date,total,notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'')
      ON CONFLICT (id) DO NOTHING
    `, [po.id, po.no, po.date, po.vid, po.vname, po.branch, po.status, po.delivery, po.total]);
    await pool.query(`
      INSERT INTO purchase_order_lines (po_id, item, qty, unit, unit_price, total)
      SELECT $1,$2,$3,$4,$5,$6
      WHERE EXISTS (SELECT 1 FROM purchase_orders WHERE id=$1)
        AND NOT EXISTS (SELECT 1 FROM purchase_order_lines WHERE po_id=$1)
    `, [po.id, po.item, po.qty, po.unit, po.up, po.total]);
  }

  // ── Back-Office Invoices & Invoice Lines ─────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS back_office_invoices (
      id          TEXT PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      date        TEXT NOT NULL,
      due_date    TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      branch      TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'Draft',
      notes       TEXT DEFAULT '',
      subtotal    NUMERIC(12,3) NOT NULL DEFAULT 0,
      vat         NUMERIC(12,3) NOT NULL DEFAULT 0,
      total       NUMERIC(12,3) NOT NULL DEFAULT 0,
      amount_due  NUMERIC(12,3) NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS invoice_lines (
      id          SERIAL PRIMARY KEY,
      invoice_id  TEXT NOT NULL REFERENCES back_office_invoices(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      qty         NUMERIC(12,3) NOT NULL,
      unit        TEXT DEFAULT 'svc',
      unit_price  NUMERIC(12,3) NOT NULL,
      total       NUMERIC(12,3) NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendor_payments (
      id          TEXT PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      date        TEXT NOT NULL,
      vendor_id   TEXT,
      vendor_name TEXT NOT NULL,
      po_ref      TEXT,
      amount      NUMERIC(12,3) NOT NULL,
      method      TEXT NOT NULL,
      bank        TEXT,
      reference   TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'Pending',
      currency    TEXT DEFAULT 'BHD',
      notes       TEXT DEFAULT '',
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Monthly catering & B2B invoices — Jan-Aug 2026
  // Each month has 2-3 invoices across branches; subtotal × 1.1 VAT = total
  const mk = (sub: number) => ({ sub: sub.toFixed(3), vat: (sub * 0.1).toFixed(3), total: (sub * 1.1).toFixed(3) });
  const invoiceRows = [
    // January
    { id:"BOI-2026-001", no:"BOI-2026-001", date:"2026-01-08", due:"2026-02-07", cust:"Bapco Catering Services",    branch:"Hoora",       status:"Paid",    ...mk(4200) },
    { id:"BOI-2026-002", no:"BOI-2026-002", date:"2026-01-15", due:"2026-02-14", cust:"BBK Corporate Events",       branch:"Juffair",     status:"Paid",    ...mk(3800) },
    { id:"BOI-2026-003", no:"BOI-2026-003", date:"2026-01-22", due:"2026-02-21", cust:"Gulf Air Catering",          branch:"Muharraq",    status:"Paid",    ...mk(5100) },
    // February
    { id:"BOI-2026-004", no:"BOI-2026-004", date:"2026-02-05", due:"2026-03-07", cust:"ALBA Catering Division",     branch:"Riffa",       status:"Paid",    ...mk(4600) },
    { id:"BOI-2026-005", no:"BOI-2026-005", date:"2026-02-18", due:"2026-03-20", cust:"Bapco Catering Services",    branch:"Hoora",       status:"Paid",    ...mk(3950) },
    { id:"BOI-2026-006", no:"BOI-2026-006", date:"2026-02-25", due:"2026-03-27", cust:"Al-Osra Hospitality",        branch:"Isa Town",    status:"Paid",    ...mk(3200) },
    // March
    { id:"BOI-2026-007", no:"BOI-2026-007", date:"2026-03-04", due:"2026-04-03", cust:"BBK Corporate Events",       branch:"Zallaq",      status:"Paid",    ...mk(5800) },
    { id:"BOI-2026-008", no:"BOI-2026-008", date:"2026-03-12", due:"2026-04-11", cust:"Gulf Air Catering",          branch:"Juffair",     status:"Paid",    ...mk(4400) },
    { id:"BOI-2026-009", no:"BOI-2026-009", date:"2026-03-20", due:"2026-04-19", cust:"Fatima Al-Noaimi",           branch:"Muharraq",    status:"Paid",    ...mk(2800) },
    // April
    { id:"BOI-2026-010", no:"BOI-2026-010", date:"2026-04-03", due:"2026-05-03", cust:"Bapco Catering Services",    branch:"Hoora",       status:"Paid",    ...mk(4900) },
    { id:"BOI-2026-011", no:"BOI-2026-011", date:"2026-04-14", due:"2026-05-14", cust:"ALBA Catering Division",     branch:"Riffa",       status:"Paid",    ...mk(3700) },
    { id:"BOI-2026-012", no:"BOI-2026-012", date:"2026-04-28", due:"2026-05-28", cust:"Noor Events Co.",            branch:"Nuwaidrat",   status:"Paid",    ...mk(3100) },
    // May
    { id:"BOI-2026-013", no:"BOI-2026-013", date:"2026-05-07", due:"2026-06-06", cust:"Gulf Air Catering",          branch:"Muharraq",    status:"Paid",    ...mk(6200) },
    { id:"BOI-2026-014", no:"BOI-2026-014", date:"2026-05-15", due:"2026-06-14", cust:"BBK Corporate Events",       branch:"Juffair",     status:"Paid",    ...mk(4100) },
    { id:"BOI-2026-015", no:"BOI-2026-015", date:"2026-05-22", due:"2026-06-21", cust:"Al-Osra Hospitality",        branch:"Isa Town",    status:"Paid",    ...mk(3600) },
    // June
    { id:"BOI-2026-016", no:"BOI-2026-016", date:"2026-06-04", due:"2026-07-04", cust:"Bapco Catering Services",    branch:"Hoora",       status:"Paid",    ...mk(5500) },
    { id:"BOI-2026-017", no:"BOI-2026-017", date:"2026-06-12", due:"2026-07-12", cust:"ALBA Catering Division",     branch:"Zallaq",      status:"Paid",    ...mk(4800) },
    { id:"BOI-2026-018", no:"BOI-2026-018", date:"2026-06-19", due:"2026-07-19", cust:"Gulf Air Catering",          branch:"Riffa",       status:"Paid",    ...mk(4200) },
    { id:"BOI-2026-019", no:"BOI-2026-019", date:"2026-06-27", due:"2026-07-27", cust:"Fatima Al-Noaimi",           branch:"Mohammed Noor Bukhari Restaurant", status:"Paid", ...mk(2600) },
    // July
    { id:"BOI-2026-020", no:"BOI-2026-020", date:"2026-07-03", due:"2026-08-02", cust:"BBK Corporate Events",       branch:"Muharraq",    status:"Paid",    ...mk(5900) },
    { id:"BOI-2026-021", no:"BOI-2026-021", date:"2026-07-10", due:"2026-08-09", cust:"Bapco Catering Services",    branch:"Juffair",     status:"Paid",    ...mk(4700) },
    { id:"BOI-2026-022", no:"BOI-2026-022", date:"2026-07-18", due:"2026-08-17", cust:"Noor Events Co.",            branch:"Riffa",       status:"Sent",    ...mk(3400) },
    { id:"BOI-2026-023", no:"BOI-2026-023", date:"2026-07-25", due:"2026-08-24", cust:"Al-Osra Hospitality",        branch:"Isa Town",    status:"Overdue", ...mk(2900) },
    // August (partial — month to date)
    { id:"BOI-2026-024", no:"BOI-2026-024", date:"2026-08-02", due:"2026-09-01", cust:"Gulf Air Catering",          branch:"Hoora",       status:"Sent",    ...mk(4400) },
    { id:"BOI-2026-025", no:"BOI-2026-025", date:"2026-08-07", due:"2026-09-06", cust:"ALBA Catering Division",     branch:"Zallaq",      status:"Draft",   ...mk(3800) },
  ];

  if (seedNonPosDemoData) for (const inv of invoiceRows) {
    const amtDue = inv.status === "Paid" ? "0.000" : inv.total;
    await pool.query(`
      INSERT INTO back_office_invoices (id,no,date,due_date,customer_name,branch,status,subtotal,vat,total,amount_due,notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'')
      ON CONFLICT (id) DO NOTHING
    `, [inv.id, inv.no, inv.date, inv.due, inv.cust, inv.branch, inv.status, inv.sub, inv.vat, inv.total, amtDue]);
    // Add a single line per invoice
    await pool.query(`
      INSERT INTO invoice_lines (invoice_id, description, qty, unit, unit_price, total)
      SELECT $1,$2,1,'svc',$3,$3
      WHERE EXISTS (SELECT 1 FROM back_office_invoices WHERE id=$1)
        AND NOT EXISTS (SELECT 1 FROM invoice_lines WHERE invoice_id=$1)
    `, [inv.id, `Catering & F&B Services — ${inv.branch}`, inv.sub]);
  }

  // Vendor payments — realistic payments to our 7 active vendors
  const vpRows = [
    { id:"VP-001", no:"VP-2026-001", date:"2026-01-10", vid:"V-001", vname:"Al-Jazira Meat Supplies",   poRef:"PO-2026-001", amount:1850.000, method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-10011" },
    { id:"VP-002", no:"VP-2026-002", date:"2026-01-20", vid:"V-002", vname:"Gulf Fresh Vegetables",      poRef:"PO-2026-002", amount:620.000,  method:"Cheque",        bank:"BBK",    ref:"CHQ-00441" },
    { id:"VP-003", no:"VP-2026-003", date:"2026-02-05", vid:"V-003", vname:"Bahrain Flour Mills",        poRef:"PO-2026-003", amount:940.000,  method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-10245" },
    { id:"VP-004", no:"VP-2026-004", date:"2026-02-18", vid:"V-001", vname:"Al-Jazira Meat Supplies",   poRef:"PO-2026-004", amount:2100.000, method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-10412" },
    { id:"VP-005", no:"VP-2026-005", date:"2026-03-08", vid:"V-004", vname:"Nader's Dairy & Eggs",       poRef:"PO-2026-005", amount:480.000,  method:"Cheque",        bank:"BISB",   ref:"CHQ-00512" },
    { id:"VP-006", no:"VP-2026-006", date:"2026-03-20", vid:"V-005", vname:"Seef Spice Trading",         poRef:"PO-2026-006", amount:315.000,  method:"Cash",          bank:"",       ref:"CASH-0088" },
    { id:"VP-007", no:"VP-2026-007", date:"2026-04-03", vid:"V-001", vname:"Al-Jazira Meat Supplies",   poRef:"PO-2026-007", amount:2350.000, method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-10680" },
    { id:"VP-008", no:"VP-2026-008", date:"2026-04-15", vid:"V-002", vname:"Gulf Fresh Vegetables",      poRef:"PO-2026-008", amount:710.000,  method:"Bank Transfer", bank:"BBK",    ref:"BBK-TXN-20891" },
    { id:"VP-009", no:"VP-2026-009", date:"2026-05-02", vid:"V-006", vname:"PackPro Bahrain",             poRef:"PO-2026-009", amount:890.000,  method:"Bank Transfer", bank:"BISB",   ref:"BISB-TXN-30124" },
    { id:"VP-010", no:"VP-2026-010", date:"2026-05-14", vid:"V-001", vname:"Al-Jazira Meat Supplies",   poRef:"PO-2026-010", amount:1980.000, method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-11002" },
    { id:"VP-011", no:"VP-2026-011", date:"2026-05-28", vid:"V-003", vname:"Bahrain Flour Mills",        poRef:"PO-2026-011", amount:820.000,  method:"Cheque",        bank:"BBK",    ref:"CHQ-00688" },
    { id:"VP-012", no:"VP-2026-012", date:"2026-06-10", vid:"V-007", vname:"Al-Watania Frozen Foods",   poRef:"PO-2026-012", amount:1340.000, method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-11220" },
    { id:"VP-013", no:"VP-2026-013", date:"2026-06-22", vid:"V-004", vname:"Nader's Dairy & Eggs",       poRef:"PO-2026-013", amount:520.000,  method:"Cash",          bank:"",       ref:"CASH-0105" },
    { id:"VP-014", no:"VP-2026-014", date:"2026-07-05", vid:"V-001", vname:"Al-Jazira Meat Supplies",   poRef:"PO-2026-014", amount:2200.000, method:"Bank Transfer", bank:"NBB",    ref:"NBB-TXN-11450" },
    { id:"VP-015", no:"VP-2026-015", date:"2026-07-18", vid:"V-002", vname:"Gulf Fresh Vegetables",      poRef:"PO-2026-015", amount:650.000,  method:"Bank Transfer", bank:"BBK",    ref:"BBK-TXN-21340" },
    { id:"VP-016", no:"VP-2026-016", date:"2026-08-04", vid:"V-005", vname:"Seef Spice Trading",         poRef:"PO-2026-016", amount:290.000,  method:"Cash",          bank:"",       ref:"CASH-0118" },
  ];

  if (seedNonPosDemoData) for (const vp of vpRows) {
    await pool.query(`
      INSERT INTO vendor_payments (id,no,date,vendor_id,vendor_name,po_ref,amount,method,bank,reference,status,currency)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Completed','BHD')
      ON CONFLICT (id) DO NOTHING
    `, [vp.id, vp.no, vp.date, vp.vid, vp.vname, vp.poRef, vp.amount, vp.method, vp.bank, vp.ref]);
  }

  // ── Inventory Items ───────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_items (
      id            TEXT PRIMARY KEY,
      item          TEXT NOT NULL,
      category      TEXT NOT NULL,
      current_stock TEXT NOT NULL,
      min_stock     TEXT NOT NULL,
      unit          TEXT NOT NULL,
      location      TEXT NOT NULL,
      status        TEXT NOT NULL
    )
  `);

  const invLocations = ["Muharraq", "Juffair", "Riffa", "Isa Town"];
  const invTemplate = [
    { item:"Chicken Breast",    cat:"Meat & Poultry",  curr:"12",  min:"10", unit:"kg",   statusFn: (i:number) => i===1?"Critical":"OK" },
    { item:"Lamb Fillet",       cat:"Meat & Poultry",  curr:"8",   min:"5",  unit:"kg",   statusFn: () => "OK" },
    { item:"Basmati Rice",      cat:"Dry Goods",       curr:"45",  min:"20", unit:"kg",   statusFn: () => "OK" },
    { item:"Chickpeas",         cat:"Dry Goods",       curr:"15",  min:"10", unit:"kg",   statusFn: () => "OK" },
    { item:"Cooking Oil",       cat:"Oils & Fats",     curr:"18",  min:"15", unit:"ltr",  statusFn: (i:number) => i===2?"Low":"OK" },
    { item:"Tomatoes",          cat:"Vegetables",      curr:"25",  min:"15", unit:"kg",   statusFn: () => "OK" },
    { item:"Onions",            cat:"Vegetables",      curr:"30",  min:"20", unit:"kg",   statusFn: () => "OK" },
    { item:"Garlic",            cat:"Vegetables",      curr:"4",   min:"5",  unit:"kg",   statusFn: () => "Low" },
    { item:"Arabic Bread",      cat:"Bakery",          curr:"200", min:"100",unit:"pcs",  statusFn: () => "OK" },
    { item:"Milk",              cat:"Dairy",           curr:"40",  min:"30", unit:"ltr",  statusFn: () => "OK" },
    { item:"Cardamom",          cat:"Spices",          curr:"2",   min:"3",  unit:"kg",   statusFn: (i:number) => i===3?"Critical":"Low" },
    { item:"Cumin",             cat:"Spices",          curr:"3",   min:"2",  unit:"kg",   statusFn: () => "OK" },
  ];

  let invIdx = 1;
  if (seedNonPosDemoData) for (const loc of invLocations) {
    for (const inv of invTemplate) {
      const id = `INV-${String(invIdx).padStart(4,"0")}`;
      const locIdx = invLocations.indexOf(loc);
      await pool.query(`
        INSERT INTO inventory_items (id, item, category, current_stock, min_stock, unit, location, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (id) DO NOTHING
      `, [id, inv.item, inv.cat, inv.curr, inv.min, inv.unit, loc, inv.statusFn(locIdx)]);
      invIdx++;
    }
  }
}
