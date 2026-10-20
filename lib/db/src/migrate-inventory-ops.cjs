"use strict";
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  // ─── Create tables ────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stock_transfers (
      id            SERIAL PRIMARY KEY,
      no            TEXT NOT NULL UNIQUE,
      date          TEXT NOT NULL,
      from_location TEXT NOT NULL,
      to_location   TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'Draft',
      notes         TEXT DEFAULT '',
      lines         JSONB NOT NULL DEFAULT '[]',
      created_at    TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id         SERIAL PRIMARY KEY,
      no         TEXT NOT NULL UNIQUE,
      date       TEXT NOT NULL,
      branch     TEXT NOT NULL,
      type       TEXT NOT NULL,
      status     TEXT NOT NULL DEFAULT 'Draft',
      reason     TEXT NOT NULL,
      lines      JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS wastage (
      id          SERIAL PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      date        TEXT NOT NULL,
      branch      TEXT NOT NULL,
      item        TEXT NOT NULL,
      qty         NUMERIC(10,3) NOT NULL,
      unit        TEXT NOT NULL,
      unit_cost   NUMERIC(10,3) NOT NULL DEFAULT 0,
      reason      TEXT NOT NULL,
      approved_by TEXT DEFAULT '',
      created_at  TIMESTAMP DEFAULT NOW()
    )
  `);

  console.log("✓ Tables created");

  // ─── Stock Transfers ──────────────────────────────────────────────────────
  const transfers = [
    {
      no:"ST-2026-001", date:"2026-07-10", from_location:"Muharraq", to_location:"Juffair",
      status:"Received", notes:"Weekly produce resupply",
      lines:[
        { item:"Tomatoes",       qty:30,  unit:"kg",  unitCost:0.450 },
        { item:"Cucumber",       qty:20,  unit:"kg",  unitCost:0.350 },
        { item:"Lettuce",        qty:10,  unit:"kg",  unitCost:0.600 },
      ],
    },
    {
      no:"ST-2026-002", date:"2026-07-18", from_location:"Hoora", to_location:"Riffa",
      status:"Received", notes:"Dry goods transfer — Riffa low stock",
      lines:[
        { item:"Basmati Rice",   qty:100, unit:"kg",  unitCost:0.003 },
        { item:"Cooking Oil",    qty:20,  unit:"L",   unitCost:1.200 },
        { item:"Sugar",          qty:25,  unit:"kg",  unitCost:0.450 },
      ],
    },
    {
      no:"ST-2026-003", date:"2026-07-25", from_location:"Isa Town", to_location:"Nuwaidrat",
      status:"In Transit", notes:"Protein stock emergency transfer",
      lines:[
        { item:"Chicken Breast", qty:50,  unit:"kg",  unitCost:0.006 },
        { item:"Lamb Shoulder",  qty:20,  unit:"kg",  unitCost:0.009 },
      ],
    },
    {
      no:"ST-2026-004", date:"2026-08-01", from_location:"Muharraq", to_location:"Zallaq",
      status:"In Transit", notes:"Weekend catering stock",
      lines:[
        { item:"Prawns (frozen)", qty:15, unit:"kg",  unitCost:0.020 },
        { item:"Hammour Fillet",  qty:20, unit:"kg",  unitCost:0.016 },
        { item:"Salmon Fillet",   qty:10, unit:"kg",  unitCost:0.018 },
      ],
    },
    {
      no:"ST-2026-005", date:"2026-08-05", from_location:"Hoora", to_location:"Mohammed Noor Bukhari Restaurant",
      status:"Received", notes:"Head office spice restock",
      lines:[
        { item:"Baharat Spice",  qty:5,   unit:"kg",  unitCost:0.020 },
        { item:"Saffron",        qty:0.1, unit:"kg",  unitCost:4.000 },
        { item:"Cardamom Pods",  qty:2,   unit:"kg",  unitCost:0.080 },
      ],
    },
    {
      no:"ST-2026-006", date:"2026-08-08", from_location:"Juffair", to_location:"Hoora",
      status:"Draft", notes:"Bread and dairy rebalance",
      lines:[
        { item:"Pita Bread",     qty:200, unit:"pcs", unitCost:0.060 },
        { item:"Arabic Bread",   qty:100, unit:"pcs", unitCost:0.060 },
        { item:"Full Cream Milk",qty:30,  unit:"L",   unitCost:0.600 },
      ],
    },
    {
      no:"ST-2026-007", date:"2026-08-10", from_location:"Riffa", to_location:"Zallaq",
      status:"In Transit", notes:"Beverage restock for weekend",
      lines:[
        { item:"Mineral Water 500ml", qty:500, unit:"pcs", unitCost:0.120 },
        { item:"Juice Carton 1L",     qty:100, unit:"pcs", unitCost:0.450 },
        { item:"Karak Tea Mix",       qty:5,   unit:"kg",  unitCost:2.500 },
      ],
    },
    {
      no:"ST-2026-008", date:"2026-08-11", from_location:"Isa Town", to_location:"Muharraq",
      status:"Draft", notes:"Vegetable surplus reallocation",
      lines:[
        { item:"Onion",          qty:40,  unit:"kg",  unitCost:0.100 },
        { item:"Potato",         qty:30,  unit:"kg",  unitCost:0.150 },
        { item:"Garlic",         qty:5,   unit:"kg",  unitCost:0.500 },
      ],
    },
  ];

  for (const t of transfers) {
    await pool.query(
      `INSERT INTO stock_transfers(no,date,from_location,to_location,status,notes,lines)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(no) DO NOTHING`,
      [t.no, t.date, t.from_location, t.to_location, t.status, t.notes, JSON.stringify(t.lines)]
    );
  }
  console.log(`✓ ${transfers.length} stock transfers seeded`);

  // ─── Stock Adjustments ────────────────────────────────────────────────────
  const adjustments = [
    {
      no:"SA-2026-001", date:"2026-07-05", branch:"Hoora", type:"Decrease", status:"Approved",
      reason:"Cycle count — rice stock lower than system",
      lines:[
        { item:"Basmati Rice",    systemQty:120, actualQty:108, unit:"kg",  unitCost:0.003 },
        { item:"Long Grain Rice", systemQty:80,  actualQty:74,  unit:"kg",  unitCost:0.002 },
      ],
    },
    {
      no:"SA-2026-002", date:"2026-07-12", branch:"Juffair", type:"Increase", status:"Approved",
      reason:"Supplier delivery variance — received more than PO qty",
      lines:[
        { item:"Chicken Breast",  systemQty:200, actualQty:218, unit:"kg",  unitCost:0.006 },
      ],
    },
    {
      no:"SA-2026-003", date:"2026-07-20", branch:"Riffa", type:"Decrease", status:"Approved",
      reason:"Spoilage discovered during audit — produce",
      lines:[
        { item:"Tomatoes",        systemQty:45,  actualQty:38,  unit:"kg",  unitCost:0.450 },
        { item:"Lettuce",         systemQty:20,  actualQty:14,  unit:"kg",  unitCost:0.600 },
        { item:"Fresh Herbs",     systemQty:8,   actualQty:5,   unit:"kg",  unitCost:0.800 },
      ],
    },
    {
      no:"SA-2026-004", date:"2026-07-28", branch:"Muharraq", type:"Decrease", status:"Approved",
      reason:"Cooking oil evaporation and spillage allowance",
      lines:[
        { item:"Vegetable Oil",   systemQty:60,  actualQty:54,  unit:"L",   unitCost:1.200 },
      ],
    },
    {
      no:"SA-2026-005", date:"2026-08-03", branch:"Isa Town", type:"Decrease", status:"Approved",
      reason:"Ramadan stock audit — spice quantities",
      lines:[
        { item:"Baharat Spice",   systemQty:10,  actualQty:7,   unit:"kg",  unitCost:0.020 },
        { item:"Cumin",           systemQty:5,   actualQty:4,   unit:"kg",  unitCost:0.015 },
        { item:"Cardamom",        systemQty:3,   actualQty:2.5, unit:"kg",  unitCost:0.080 },
      ],
    },
    {
      no:"SA-2026-006", date:"2026-08-06", branch:"Nuwaidrat", type:"Increase", status:"Draft",
      reason:"System sync — manual count shows higher stock than ERP",
      lines:[
        { item:"Pita Bread",      systemQty:200, actualQty:240, unit:"pcs", unitCost:0.060 },
        { item:"Arabic Bread",    systemQty:150, actualQty:180, unit:"pcs", unitCost:0.060 },
      ],
    },
    {
      no:"SA-2026-007", date:"2026-08-09", branch:"Zallaq", type:"Decrease", status:"Draft",
      reason:"Seafood audit — frozen stock lower than recorded",
      lines:[
        { item:"Tiger Prawns",    systemQty:30,  actualQty:25,  unit:"kg",  unitCost:0.020 },
        { item:"Hammour Fillet",  systemQty:25,  actualQty:20,  unit:"kg",  unitCost:0.016 },
        { item:"Salmon Fillet",   systemQty:15,  actualQty:12,  unit:"kg",  unitCost:0.018 },
      ],
    },
    {
      no:"SA-2026-008", date:"2026-08-11", branch:"Hoora", type:"Decrease", status:"Draft",
      reason:"Daily variance check — beverage stock",
      lines:[
        { item:"Mineral Water 500ml", systemQty:500, actualQty:482, unit:"pcs", unitCost:0.120 },
        { item:"Soft Drinks (can)",   systemQty:200, actualQty:188, unit:"pcs", unitCost:0.180 },
      ],
    },
  ];

  for (const a of adjustments) {
    await pool.query(
      `INSERT INTO stock_adjustments(no,date,branch,type,status,reason,lines)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(no) DO NOTHING`,
      [a.no, a.date, a.branch, a.type, a.status, a.reason, JSON.stringify(a.lines)]
    );
  }
  console.log(`✓ ${adjustments.length} stock adjustments seeded`);

  // ─── Wastage ──────────────────────────────────────────────────────────────
  const wastages = [
    // Hoora
    { no:"WS-2026-001", date:"2026-07-08", branch:"Hoora",    item:"Grilled Hammour",     qty:1.5,  unit:"kg",  unit_cost:7.000,  reason:"Expired",      approved_by:"Hassan Al-Khalifa" },
    { no:"WS-2026-002", date:"2026-07-15", branch:"Hoora",    item:"Tomatoes",             qty:4.0,  unit:"kg",  unit_cost:0.450,  reason:"Damaged",      approved_by:"Hassan Al-Khalifa" },
    { no:"WS-2026-003", date:"2026-07-22", branch:"Hoora",    item:"Mixed Grill Platter",  qty:2.0,  unit:"pcs", unit_cost:8.500,  reason:"Over-prepared", approved_by:"Hassan Al-Khalifa" },
    { no:"WS-2026-004", date:"2026-07-29", branch:"Hoora",    item:"Pita Bread",           qty:30.0, unit:"pcs", unit_cost:0.060,  reason:"Expired",      approved_by:"Hassan Al-Khalifa" },
    { no:"WS-2026-005", date:"2026-08-05", branch:"Hoora",    item:"Chicken Breast",       qty:2.5,  unit:"kg",  unit_cost:0.006,  reason:"Spillage",     approved_by:"Hassan Al-Khalifa" },
    // Juffair
    { no:"WS-2026-006", date:"2026-07-10", branch:"Juffair",  item:"Salmon Fillet",        qty:1.2,  unit:"kg",  unit_cost:8.000,  reason:"Expired",      approved_by:"Ahmed Al-Mannai" },
    { no:"WS-2026-007", date:"2026-07-20", branch:"Juffair",  item:"Lamb Shoulder",        qty:3.0,  unit:"kg",  unit_cost:0.009,  reason:"Damaged",      approved_by:"Ahmed Al-Mannai" },
    { no:"WS-2026-008", date:"2026-08-01", branch:"Juffair",  item:"Tiger Prawns",         qty:0.8,  unit:"kg",  unit_cost:0.020,  reason:"Over-prepared", approved_by:"Ahmed Al-Mannai" },
    // Muharraq
    { no:"WS-2026-009", date:"2026-07-14", branch:"Muharraq", item:"Lettuce",              qty:5.0,  unit:"kg",  unit_cost:0.600,  reason:"Expired",      approved_by:"Nasser Al-Dosari" },
    { no:"WS-2026-010", date:"2026-07-25", branch:"Muharraq", item:"Biryani (cooked)",     qty:3.0,  unit:"pcs", unit_cost:4.500,  reason:"Over-prepared", approved_by:"Nasser Al-Dosari" },
    { no:"WS-2026-011", date:"2026-08-04", branch:"Muharraq", item:"Basmati Rice",         qty:8.0,  unit:"kg",  unit_cost:0.003,  reason:"Damaged",      approved_by:"Nasser Al-Dosari" },
    // Riffa
    { no:"WS-2026-012", date:"2026-07-17", branch:"Riffa",    item:"Chicken Tikka",        qty:1.5,  unit:"pcs", unit_cost:5.500,  reason:"Customer Return", approved_by:"Khalid Al-Rumaihi" },
    { no:"WS-2026-013", date:"2026-07-30", branch:"Riffa",    item:"Fresh Herbs",          qty:2.0,  unit:"kg",  unit_cost:0.800,  reason:"Expired",      approved_by:"Khalid Al-Rumaihi" },
    // Isa Town
    { no:"WS-2026-014", date:"2026-07-19", branch:"Isa Town", item:"Lamb Chops",           qty:2.0,  unit:"kg",  unit_cost:9.500,  reason:"Damaged",      approved_by:"Ibrahim Al-Baker" },
    { no:"WS-2026-015", date:"2026-08-08", branch:"Isa Town", item:"Milk",                 qty:10.0, unit:"L",   unit_cost:0.600,  reason:"Expired",      approved_by:"Ibrahim Al-Baker" },
    // Zallaq
    { no:"WS-2026-016", date:"2026-08-02", branch:"Zallaq",   item:"Hammour Fillet",       qty:2.5,  unit:"kg",  unit_cost:7.000,  reason:"Damaged",      approved_by:"Yusuf Al-Zayani" },
    { no:"WS-2026-017", date:"2026-08-09", branch:"Zallaq",   item:"Lobster (frozen)",     qty:1.0,  unit:"kg",  unit_cost:12.000, reason:"Spillage",     approved_by:"Yusuf Al-Zayani" },
    // Nuwaidrat
    { no:"WS-2026-018", date:"2026-07-26", branch:"Nuwaidrat",item:"Kabsa Rice (cooked)",  qty:4.0,  unit:"pcs", unit_cost:4.200,  reason:"Over-prepared", approved_by:"Mohammed Al-Fardan" },
    { no:"WS-2026-019", date:"2026-08-07", branch:"Nuwaidrat",item:"Vegetable Oil",        qty:2.0,  unit:"L",   unit_cost:1.200,  reason:"Spillage",     approved_by:"Mohammed Al-Fardan" },
    // MNB Head Office
    { no:"WS-2026-020", date:"2026-08-10", branch:"Mohammed Noor Bukhari Restaurant", item:"Saffron", qty:0.05, unit:"kg", unit_cost:4.000, reason:"Damaged", approved_by:"Ahmed K." },
  ];

  for (const w of wastages) {
    await pool.query(
      `INSERT INTO wastage(no,date,branch,item,qty,unit,unit_cost,reason,approved_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(no) DO NOTHING`,
      [w.no, w.date, w.branch, w.item, w.qty, w.unit, w.unit_cost, w.reason, w.approved_by]
    );
  }
  console.log(`✓ ${wastages.length} wastage entries seeded`);

  await pool.end();
  console.log("✓ Migration complete");
}

run().catch(e => { console.error(e.message); process.exit(1); });
