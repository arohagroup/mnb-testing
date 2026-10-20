"use strict";
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  // ─── Create tables ────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS production_entries (
      id               SERIAL PRIMARY KEY,
      no               TEXT NOT NULL UNIQUE,
      date             TEXT NOT NULL,
      branch           TEXT NOT NULL,
      finished_product TEXT NOT NULL,
      output_qty       NUMERIC(10,3) NOT NULL,
      output_unit      TEXT NOT NULL DEFAULT 'kg',
      status           TEXT NOT NULL DEFAULT 'Draft',
      bom              JSONB NOT NULL DEFAULT '[]',
      notes            TEXT DEFAULT '',
      created_at       TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS purchase_entries (
      id          SERIAL PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      vendor      TEXT NOT NULL,
      date        TEXT NOT NULL,
      invoice_no  TEXT DEFAULT '',
      item        TEXT NOT NULL,
      category    TEXT DEFAULT 'Other',
      quantity    NUMERIC(10,3) NOT NULL,
      unit_price  NUMERIC(10,3) NOT NULL,
      vat         NUMERIC(5,2) DEFAULT 0,
      total       NUMERIC(10,3) NOT NULL,
      account_id  TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      status      TEXT NOT NULL DEFAULT 'Draft',
      created_at  TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS goods_receiving (
      id         SERIAL PRIMARY KEY,
      no         TEXT NOT NULL UNIQUE,
      date       TEXT NOT NULL,
      po_ref     TEXT DEFAULT '',
      vendor     TEXT NOT NULL,
      branch     TEXT NOT NULL,
      account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      status     TEXT NOT NULL DEFAULT 'Draft',
      lines      JSONB NOT NULL DEFAULT '[]',
      remarks    TEXT DEFAULT '',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  console.log("✓ Tables created");

  // ─── Production Entries ───────────────────────────────────────────────────
  const productions = [
    {
      no: "PE-2026-001", date: "2026-07-05", branch: "Hoora",
      finished_product: "Mixed Grill Platter", output_qty: 20, output_unit: "pcs",
      status: "Completed", notes: "Saturday evening prep batch",
      bom: [
        { rawMaterial: "Chicken Thigh",    qty: 3.6,  unit: "kg",  unitCost: 0.006 },
        { rawMaterial: "Lamb Kofta Mix",   qty: 2.4,  unit: "kg",  unitCost: 0.011 },
        { rawMaterial: "Beef Seekh Mix",   qty: 2.0,  unit: "kg",  unitCost: 0.013 },
        { rawMaterial: "Mixed Spices",     qty: 0.16, unit: "kg",  unitCost: 0.025 },
        { rawMaterial: "Pita Bread",       qty: 20,   unit: "pcs", unitCost: 0.080 },
      ],
    },
    {
      no: "PE-2026-002", date: "2026-07-10", branch: "Muharraq",
      finished_product: "Chicken Machboos", output_qty: 15, output_unit: "pcs",
      status: "Completed", notes: "Lunch service batch",
      bom: [
        { rawMaterial: "Whole Chicken",    qty: 12.0, unit: "kg",  unitCost: 0.005 },
        { rawMaterial: "Basmati Rice",     qty: 6.0,  unit: "kg",  unitCost: 0.003 },
        { rawMaterial: "Loomi",            qty: 45,   unit: "pcs", unitCost: 0.050 },
        { rawMaterial: "Baharat Spice",    qty: 0.15, unit: "kg",  unitCost: 0.020 },
        { rawMaterial: "Ghee",             qty: 0.45, unit: "L",   unitCost: 0.012 },
      ],
    },
    {
      no: "PE-2026-003", date: "2026-07-18", branch: "Juffair",
      finished_product: "Lamb Ouzi", output_qty: 8, output_unit: "pcs",
      status: "Completed", notes: "Friday group catering order",
      bom: [
        { rawMaterial: "Whole Leg of Lamb", qty: 9.6, unit: "kg",  unitCost: 0.009 },
        { rawMaterial: "Basmati Rice",      qty: 4.8, unit: "kg",  unitCost: 0.003 },
        { rawMaterial: "Almonds",           qty: 0.4, unit: "kg",  unitCost: 0.028 },
        { rawMaterial: "Saffron",           qty: 0.004, unit: "kg", unitCost: 4.000 },
        { rawMaterial: "Ghee",             qty: 0.32, unit: "L",   unitCost: 0.012 },
      ],
    },
    {
      no: "PE-2026-004", date: "2026-07-25", branch: "Riffa",
      finished_product: "Biryani", output_qty: 30, output_unit: "pcs",
      status: "Completed", notes: "Corporate order fulfillment",
      bom: [
        { rawMaterial: "Chicken Leg",      qty: 15.0, unit: "kg",  unitCost: 0.005 },
        { rawMaterial: "Basmati Rice",     qty: 10.5, unit: "kg",  unitCost: 0.003 },
        { rawMaterial: "Yogurt",           qty: 3.0,  unit: "kg",  unitCost: 0.004 },
        { rawMaterial: "Biryani Masala",   qty: 0.45, unit: "kg",  unitCost: 0.022 },
        { rawMaterial: "Saffron",          qty: 0.009, unit: "kg", unitCost: 4.000 },
        { rawMaterial: "Fried Onion",      qty: 1.8,  unit: "kg",  unitCost: 0.008 },
      ],
    },
    {
      no: "PE-2026-005", date: "2026-08-01", branch: "Isa Town",
      finished_product: "Kabsa Rice", output_qty: 20, output_unit: "pcs",
      status: "Completed", notes: "Weekend special",
      bom: [
        { rawMaterial: "Chicken Pieces",   qty: 12.0, unit: "kg",  unitCost: 0.005 },
        { rawMaterial: "Long Grain Rice",  qty: 8.0,  unit: "kg",  unitCost: 0.002 },
        { rawMaterial: "Kabsa Spice",      qty: 0.24, unit: "kg",  unitCost: 0.020 },
        { rawMaterial: "Tomato Paste",     qty: 0.8,  unit: "kg",  unitCost: 0.006 },
        { rawMaterial: "Almonds (toasted)",qty: 0.6,  unit: "kg",  unitCost: 0.028 },
      ],
    },
    {
      no: "PE-2026-006", date: "2026-08-05", branch: "Hoora",
      finished_product: "Grilled Prawns", output_qty: 12, output_unit: "pcs",
      status: "In Progress", notes: "Evening à la carte prep",
      bom: [
        { rawMaterial: "Tiger Prawns",     qty: 3.6,  unit: "kg",  unitCost: 0.020 },
        { rawMaterial: "Butter",           qty: 0.3,  unit: "kg",  unitCost: 0.009 },
        { rawMaterial: "Garlic",           qty: 0.096, unit: "kg", unitCost: 0.500 },
        { rawMaterial: "Paprika",          qty: 0.036, unit: "kg", unitCost: 0.018 },
      ],
    },
    {
      no: "PE-2026-007", date: "2026-08-08", branch: "Zallaq",
      finished_product: "Hummus & Bread", output_qty: 50, output_unit: "pcs",
      status: "In Progress", notes: "Buffet line — Zallaq resort",
      bom: [
        { rawMaterial: "Chickpeas (boiled)", qty: 7.5, unit: "kg", unitCost: 0.003 },
        { rawMaterial: "Tahini",            qty: 1.5, unit: "kg",  unitCost: 0.012 },
        { rawMaterial: "Lemon Juice",       qty: 0.75, unit: "L",  unitCost: 0.005 },
        { rawMaterial: "Olive Oil",         qty: 0.5,  unit: "L",  unitCost: 0.010 },
        { rawMaterial: "Arabic Bread",      qty: 100,  unit: "pcs", unitCost: 0.060 },
      ],
    },
    {
      no: "PE-2026-008", date: "2026-08-10", branch: "Nuwaidrat",
      finished_product: "Chicken Tikka", output_qty: 10, output_unit: "pcs",
      status: "Draft", notes: "Prep for tomorrow lunch",
      bom: [
        { rawMaterial: "Chicken Breast",   qty: 2.5,  unit: "kg",  unitCost: 0.006 },
        { rawMaterial: "Yogurt",           qty: 0.5,  unit: "kg",  unitCost: 0.004 },
        { rawMaterial: "Tikka Masala",     qty: 0.12, unit: "kg",  unitCost: 0.025 },
        { rawMaterial: "Lemon Juice",      qty: 0.1,  unit: "L",   unitCost: 0.005 },
      ],
    },
    {
      no: "PE-2026-009", date: "2026-08-11", branch: "Mohammed Noor Bukhari Restaurant",
      finished_product: "Mutabbal", output_qty: 25, output_unit: "pcs",
      status: "Draft", notes: "Buffet starter batch",
      bom: [
        { rawMaterial: "Eggplant",         qty: 5.0,  unit: "kg",  unitCost: 0.002 },
        { rawMaterial: "Tahini",           qty: 0.625, unit: "kg", unitCost: 0.012 },
        { rawMaterial: "Yogurt",           qty: 0.75, unit: "kg",  unitCost: 0.004 },
        { rawMaterial: "Pomegranate Seeds",qty: 0.25, unit: "kg",  unitCost: 0.040 },
      ],
    },
  ];

  for (const p of productions) {
    await pool.query(
      `INSERT INTO production_entries(no,date,branch,finished_product,output_qty,output_unit,status,bom,notes)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(no) DO NOTHING`,
      [p.no, p.date, p.branch, p.finished_product, p.output_qty, p.output_unit, p.status, JSON.stringify(p.bom), p.notes]
    );
  }
  console.log(`✓ ${productions.length} production entries seeded`);

  // ─── Purchase Entries ─────────────────────────────────────────────────────
  const purchases = [
    // Paid entries
    { no:"PUR-0001", vendor:"Al-Mawashi Livestock Co.",   date:"2026-07-02", invoice_no:"INV-MW-2201", item:"Whole Leg of Lamb",  category:"Meat & Poultry",  quantity:120, unit_price:0.009, vat:10, total:1.188*120*0.009, status:"Paid" },
    { no:"PUR-0002", vendor:"Gulf Fresh Produce LLC",     date:"2026-07-03", invoice_no:"INV-GF-0451", item:"Tomatoes",           category:"Produce",         quantity:200, unit_price:0.450, vat:10, total:200*0.450*1.10, status:"Paid" },
    { no:"PUR-0003", vendor:"Bahrain Dairy Company",      date:"2026-07-05", invoice_no:"INV-BD-3301", item:"Full Cream Milk",    category:"Dairy",           quantity:150, unit_price:0.600, vat:10, total:150*0.600*1.10, status:"Paid" },
    { no:"PUR-0004", vendor:"International Spice Traders",date:"2026-07-08", invoice_no:"INV-IS-0891", item:"Baharat Spice Mix",  category:"Dry Goods",       quantity:20,  unit_price:0.020, vat:10, total:20*0.020*1.10,  status:"Paid" },
    { no:"PUR-0005", vendor:"Al-Mawashi Livestock Co.",   date:"2026-07-10", invoice_no:"INV-MW-2250", item:"Chicken Breast",     category:"Meat & Poultry",  quantity:300, unit_price:0.006, vat:10, total:300*0.006*1.10, status:"Paid" },
    // Received
    { no:"PUR-0006", vendor:"Arabian Sea Fisheries",      date:"2026-07-15", invoice_no:"INV-AS-0120", item:"Hammour Fillet",     category:"Seafood",         quantity:80,  unit_price:0.016, vat:10, total:80*0.016*1.10,  status:"Received" },
    { no:"PUR-0007", vendor:"Gulf Fresh Produce LLC",     date:"2026-07-18", invoice_no:"INV-GF-0490", item:"Basmati Rice",       category:"Dry Goods",       quantity:500, unit_price:0.003, vat:10, total:500*0.003*1.10, status:"Received" },
    { no:"PUR-0008", vendor:"Arabian Sea Fisheries",      date:"2026-07-22", invoice_no:"INV-AS-0135", item:"Tiger Prawns",       category:"Seafood",         quantity:60,  unit_price:0.020, vat:10, total:60*0.020*1.10,  status:"Received" },
    { no:"PUR-0009", vendor:"Bahrain Dairy Company",      date:"2026-07-25", invoice_no:"INV-BD-3390", item:"Yogurt",             category:"Dairy",           quantity:200, unit_price:0.004, vat:10, total:200*0.004*1.10, status:"Received" },
    { no:"PUR-0010", vendor:"Al-Mawashi Livestock Co.",   date:"2026-07-28", invoice_no:"INV-MW-2310", item:"Lamb Kofta Mix",     category:"Meat & Poultry",  quantity:100, unit_price:0.011, vat:10, total:100*0.011*1.10, status:"Received" },
    // Approved
    { no:"PUR-0011", vendor:"International Spice Traders",date:"2026-08-01", invoice_no:"INV-IS-0940", item:"Saffron",            category:"Dry Goods",       quantity:0.5, unit_price:4.000, vat:10, total:0.5*4.000*1.10, status:"Approved" },
    { no:"PUR-0012", vendor:"Gulf Packaging Solutions",   date:"2026-08-03", invoice_no:"INV-GP-0670", item:"Food Packaging Boxes",category:"Packaging",       quantity:1000,unit_price:0.050, vat:10, total:1000*0.050*1.10,status:"Approved" },
    { no:"PUR-0013", vendor:"Arabian Sea Fisheries",      date:"2026-08-05", invoice_no:"INV-AS-0150", item:"Salmon Fillet",      category:"Seafood",         quantity:40,  unit_price:0.018, vat:10, total:40*0.018*1.10,  status:"Approved" },
    // Draft
    { no:"PUR-0014", vendor:"Gulf Fresh Produce LLC",     date:"2026-08-08", invoice_no:"",            item:"Onion (25kg bags)",  category:"Produce",         quantity:400, unit_price:0.100, vat:10, total:400*0.100*1.10, status:"Draft" },
    { no:"PUR-0015", vendor:"Al-Mawashi Livestock Co.",   date:"2026-08-10", invoice_no:"",            item:"Whole Chicken",      category:"Meat & Poultry",  quantity:250, unit_price:0.005, vat:10, total:250*0.005*1.10, status:"Draft" },
    { no:"PUR-0016", vendor:"Bahrain Dairy Company",      date:"2026-08-11", invoice_no:"",            item:"Tahini",             category:"Dairy",           quantity:50,  unit_price:0.012, vat:10, total:50*0.012*1.10,  status:"Draft" },
  ];

  // Fix totals properly
  for (const p of purchases) {
    const subtotal = p.quantity * p.unit_price;
    p.total = subtotal + subtotal * (p.vat / 100);
  }

  for (const p of purchases) {
    await pool.query(
      `INSERT INTO purchase_entries(no,vendor,date,invoice_no,item,category,quantity,unit_price,vat,total,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(no) DO NOTHING`,
      [p.no, p.vendor, p.date, p.invoice_no, p.item, p.category, p.quantity, p.unit_price, p.vat, p.total, p.status]
    );
  }
  console.log(`✓ ${purchases.length} purchase entries seeded`);

  // ─── Goods Receiving Notes ────────────────────────────────────────────────
  const grns = [
    {
      no:"GRN-2026-001", date:"2026-07-04", po_ref:"PO-2026-001", vendor:"Al-Mawashi Livestock Co.", branch:"Hoora",
      status:"Posted", remarks:"All items received in good condition. Cold chain maintained.",
      lines:[
        { item:"Whole Leg of Lamb",  orderedQty:120, receivedQty:120, unit:"kg",  unitCost:0.009 },
        { item:"Lamb Kofta Mix",     orderedQty:50,  receivedQty:48,  unit:"kg",  unitCost:0.011 },
      ],
    },
    {
      no:"GRN-2026-002", date:"2026-07-06", po_ref:"PO-2026-002", vendor:"Gulf Fresh Produce LLC", branch:"Juffair",
      status:"Posted", remarks:"Tomatoes slightly over-ripe — 5kg rejected at receiving.",
      lines:[
        { item:"Tomatoes",           orderedQty:200, receivedQty:195, unit:"kg",  unitCost:0.450 },
        { item:"Cucumber",           orderedQty:100, receivedQty:100, unit:"kg",  unitCost:0.350 },
        { item:"Lettuce",            orderedQty:50,  receivedQty:50,  unit:"kg",  unitCost:0.600 },
      ],
    },
    {
      no:"GRN-2026-003", date:"2026-07-12", po_ref:"PO-2026-003", vendor:"Arabian Sea Fisheries", branch:"Muharraq",
      status:"Posted", remarks:"Received frozen. Temperature log attached.",
      lines:[
        { item:"Hammour Fillet",     orderedQty:80,  receivedQty:80,  unit:"kg",  unitCost:0.016 },
        { item:"Tiger Prawns",       orderedQty:60,  receivedQty:58,  unit:"kg",  unitCost:0.020 },
      ],
    },
    {
      no:"GRN-2026-004", date:"2026-07-19", po_ref:"PO-2026-004", vendor:"Bahrain Dairy Company", branch:"Riffa",
      status:"Posted", remarks:"Full delivery. Expiry dates verified.",
      lines:[
        { item:"Full Cream Milk",    orderedQty:150, receivedQty:150, unit:"L",   unitCost:0.600 },
        { item:"Yogurt",             orderedQty:200, receivedQty:200, unit:"kg",  unitCost:0.004 },
        { item:"Tahini",             orderedQty:50,  receivedQty:50,  unit:"kg",  unitCost:0.012 },
      ],
    },
    {
      no:"GRN-2026-005", date:"2026-07-26", po_ref:"PO-2026-005", vendor:"International Spice Traders", branch:"Isa Town",
      status:"Posted", remarks:"Saffron batch tested — Grade A certified.",
      lines:[
        { item:"Baharat Spice Mix",  orderedQty:20,  receivedQty:20,  unit:"kg",  unitCost:0.020 },
        { item:"Saffron",            orderedQty:0.5, receivedQty:0.5, unit:"kg",  unitCost:4.000 },
        { item:"Cardamom Pods",      orderedQty:5,   receivedQty:5,   unit:"kg",  unitCost:0.080 },
      ],
    },
    {
      no:"GRN-2026-006", date:"2026-08-02", po_ref:"PO-2026-006", vendor:"Arabian Sea Fisheries", branch:"Zallaq",
      status:"Verified", remarks:"Salmon batch — quality check passed. Awaiting store posting.",
      lines:[
        { item:"Salmon Fillet",      orderedQty:40,  receivedQty:40,  unit:"kg",  unitCost:0.018 },
        { item:"Hammour Fillet",     orderedQty:30,  receivedQty:28,  unit:"kg",  unitCost:0.016 },
      ],
    },
    {
      no:"GRN-2026-007", date:"2026-08-06", po_ref:"PO-2026-007", vendor:"Gulf Fresh Produce LLC", branch:"Nuwaidrat",
      status:"Verified", remarks:"Basmati rice — bags intact, moisture check passed.",
      lines:[
        { item:"Basmati Rice",       orderedQty:500, receivedQty:500, unit:"kg",  unitCost:0.003 },
        { item:"Long Grain Rice",    orderedQty:200, receivedQty:200, unit:"kg",  unitCost:0.002 },
      ],
    },
    {
      no:"GRN-2026-008", date:"2026-08-09", po_ref:"", vendor:"Gulf Packaging Solutions", branch:"Mohammed Noor Bukhari Restaurant",
      status:"Verified", remarks:"Packaging supplies for upcoming promotion.",
      lines:[
        { item:"Food Packaging Boxes",orderedQty:1000,receivedQty:1000,unit:"pcs",unitCost:0.050 },
        { item:"Paper Bags (branded)",orderedQty:500, receivedQty:500, unit:"pcs",unitCost:0.030 },
      ],
    },
    {
      no:"GRN-2026-009", date:"2026-08-10", po_ref:"PO-2026-009", vendor:"Al-Mawashi Livestock Co.", branch:"Hoora",
      status:"Draft", remarks:"Received today — pending inspection.",
      lines:[
        { item:"Chicken Breast",     orderedQty:250, receivedQty:250, unit:"kg",  unitCost:0.006 },
        { item:"Whole Chicken",      orderedQty:150, receivedQty:150, unit:"kg",  unitCost:0.005 },
      ],
    },
    {
      no:"GRN-2026-010", date:"2026-08-11", po_ref:"PO-2026-010", vendor:"Bahrain Dairy Company", branch:"Juffair",
      status:"Draft", remarks:"Morning delivery — quality inspection in progress.",
      lines:[
        { item:"Tahini",             orderedQty:50,  receivedQty:50,  unit:"kg",  unitCost:0.012 },
        { item:"Yogurt",             orderedQty:100, receivedQty:98,  unit:"kg",  unitCost:0.004 },
      ],
    },
  ];

  for (const g of grns) {
    await pool.query(
      `INSERT INTO goods_receiving(no,date,po_ref,vendor,branch,status,lines,remarks)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(no) DO NOTHING`,
      [g.no, g.date, g.po_ref, g.vendor, g.branch, g.status, JSON.stringify(g.lines), g.remarks]
    );
  }
  console.log(`✓ ${grns.length} goods receiving notes seeded`);

  await pool.end();
  console.log("✓ Migration complete");
}

run().catch(e => { console.error(e.message); process.exit(1); });
