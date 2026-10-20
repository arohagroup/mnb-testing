/**
 * One-time migration: create quotations, sales_returns, sales_return_lines
 * and seed realistic data. Safe to run multiple times (ON CONFLICT DO NOTHING).
 */
import { pool } from "@workspace/db";

async function run() {
  // ─── Create tables ────────────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS quotations (
      id          TEXT PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      status      TEXT NOT NULL DEFAULT 'Draft',
      customer    TEXT NOT NULL,
      subject     TEXT NOT NULL,
      date        TEXT NOT NULL,
      amount      NUMERIC(10,3) NOT NULL DEFAULT 0,
      created_at  TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sales_returns (
      id          TEXT PRIMARY KEY,
      no          TEXT NOT NULL UNIQUE,
      date        TEXT NOT NULL,
      invoice_ref TEXT,
      customer    TEXT NOT NULL,
      branch      TEXT NOT NULL,
      reason      TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'Pending',
      notes       TEXT DEFAULT ''
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sales_return_lines (
      id          SERIAL PRIMARY KEY,
      return_id   TEXT NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
      item        TEXT NOT NULL,
      qty         INTEGER NOT NULL DEFAULT 1,
      unit_price  NUMERIC(10,3) NOT NULL DEFAULT 0
    )
  `);

  console.log("✓ Tables created");

  // ─── Quotations ───────────────────────────────────────────────────────────
  const quotations = [
    // Accepted
    { id:"QT-0001", no:"QT-0001", status:"Accepted", customer:"Bahrain Polytechnic",      subject:"Catering – Annual Staff Day 2026",           date:"2026-07-02", amount:3850.000 },
    { id:"QT-0002", no:"QT-0002", status:"Accepted", customer:"Gulf Air Corporate",        subject:"Business Lounge Catering (Aug 2026)",         date:"2026-07-08", amount:7200.000 },
    { id:"QT-0003", no:"QT-0003", status:"Accepted", customer:"BAPCO Refinery",            subject:"Ramadan Iftar Package – 200 Persons",         date:"2026-06-15", amount:12500.000 },
    { id:"QT-0004", no:"QT-0004", status:"Accepted", customer:"BDF Officers' Club",        subject:"Monthly Buffet Contract (Jul–Sep 2026)",      date:"2026-06-20", amount:5400.000 },
    { id:"QT-0005", no:"QT-0005", status:"Accepted", customer:"Zain Bahrain HQ",           subject:"Quarterly Corporate Lunch Boxes",             date:"2026-07-18", amount:2950.000 },
    // Pending
    { id:"QT-0006", no:"QT-0006", status:"Pending",  customer:"NBB Head Office",           subject:"Eid Celebration Dinner – 150 Guests",         date:"2026-08-01", amount:6750.000 },
    { id:"QT-0007", no:"QT-0007", status:"Pending",  customer:"Bahrain Tourism Authority", subject:"Heritage Food Festival Booth",                date:"2026-08-04", amount:4100.000 },
    { id:"QT-0008", no:"QT-0008", status:"Pending",  customer:"Al-Moayyed Group",          subject:"Weekly Executive Lunch Subscription",         date:"2026-08-06", amount:3300.000 },
    { id:"QT-0009", no:"QT-0009", status:"Pending",  customer:"Aluminium Bahrain (ALBA)",  subject:"Factory Canteen – Monthly Meal Plan",         date:"2026-08-09", amount:18400.000 },
    { id:"QT-0010", no:"QT-0010", status:"Pending",  customer:"Ithmaar Bank",              subject:"Board Meeting Luncheon (Sep 2026)",           date:"2026-08-10", amount:1850.000 },
    // Rejected
    { id:"QT-0011", no:"QT-0011", status:"Rejected", customer:"Royal Bahrain Hospital",    subject:"Patient Meal Service – 3-Month Pilot",       date:"2026-06-10", amount:22000.000 },
    { id:"QT-0012", no:"QT-0012", status:"Rejected", customer:"Al Waha Club",              subject:"Summer BBQ Night – 300 Covers",               date:"2026-06-28", amount:5600.000 },
    // Draft
    { id:"QT-0013", no:"QT-0013", status:"Draft",    customer:"University of Bahrain",     subject:"Student Canteen Franchise Proposal",          date:"2026-08-08", amount:9800.000 },
    { id:"QT-0014", no:"QT-0014", status:"Draft",    customer:"Reef Resort Zallaq",        subject:"Weekend Brunches – Collaborative Menu",       date:"2026-08-10", amount:3150.000 },
    { id:"QT-0015", no:"QT-0015", status:"Draft",    customer:"Ministry of Interior",      subject:"National Day Gala Dinner – 500 Pax",          date:"2026-08-11", amount:41000.000 },
  ];

  for (const q of quotations) {
    await pool.query(
      `INSERT INTO quotations(id,no,status,customer,subject,date,amount)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO NOTHING`,
      [q.id, q.no, q.status, q.customer, q.subject, q.date, q.amount]
    );
  }
  console.log(`✓ Seeded ${quotations.length} quotations`);

  // ─── Sales Returns ────────────────────────────────────────────────────────
  const returns = [
    // Pending
    { id:"SR-001", no:"SR-2026-001", date:"2026-08-09", invoiceRef:"INV-2026-0142", customer:"Walk-in – Table 4",    branch:"Hoora",    reason:"Wrong Order",          status:"Pending",  notes:"Customer received lamb instead of chicken." },
    { id:"SR-002", no:"SR-2026-002", date:"2026-08-08", invoiceRef:"INV-2026-0138", customer:"Al-Mannai Family",     branch:"Juffair",  reason:"Poor Quality",         status:"Pending",  notes:"Fish dish undercooked, customer complained." },
    { id:"SR-003", no:"SR-2026-003", date:"2026-08-07", invoiceRef:"INV-2026-0131", customer:"Corporate – Zain BH", branch:"Muharraq", reason:"Duplicate Charge",     status:"Pending",  notes:"Double billed for same order." },
    // Approved
    { id:"SR-004", no:"SR-2026-004", date:"2026-08-05", invoiceRef:"INV-2026-0119", customer:"Walk-in – Table 12",  branch:"Riffa",    reason:"Customer Dissatisfied",status:"Approved", notes:"Portions too small per customer feedback." },
    { id:"SR-005", no:"SR-2026-005", date:"2026-08-03", invoiceRef:"INV-2026-0105", customer:"Al-Baker Group",      branch:"Isa Town", reason:"Wrong Order",          status:"Approved", notes:"Vegetarian menu served to meat-order table." },
    // Refunded
    { id:"SR-006", no:"SR-2026-006", date:"2026-07-29", invoiceRef:"INV-2026-0088", customer:"Walk-in – Table 7",  branch:"Hoora",    reason:"Poor Quality",         status:"Refunded", notes:"Cold soup served. Refund processed via card." },
    { id:"SR-007", no:"SR-2026-007", date:"2026-07-25", invoiceRef:"INV-2026-0074", customer:"Nader Al-Fardan",    branch:"Nuwaidrat",reason:"Duplicate Charge",     status:"Refunded", notes:"Cash refund issued at branch." },
    { id:"SR-008", no:"SR-2026-008", date:"2026-07-20", invoiceRef:"INV-2026-0061", customer:"Walk-in – Table 2",  branch:"Zallaq",   reason:"Wrong Order",          status:"Refunded", notes:"Full table order mixed up." },
    // Rejected
    { id:"SR-009", no:"SR-2026-009", date:"2026-07-15", invoiceRef:"INV-2026-0048", customer:"Al-Zayani Family",   branch:"Hoora",    reason:"Other",                status:"Rejected", notes:"Claim submitted 10 days after dining; outside policy window." },
    { id:"SR-010", no:"SR-2026-010", date:"2026-07-10", invoiceRef:"INV-2026-0033", customer:"Walk-in – Table 9",  branch:"Juffair",  reason:"Customer Dissatisfied",status:"Rejected", notes:"No documentation provided by customer." },
    { id:"SR-011", no:"SR-2026-011", date:"2026-08-10", invoiceRef:"INV-2026-0155", customer:"Gulf Air Corporate", branch:"Muharraq", reason:"Poor Quality",         status:"Pending",  notes:"Catering box contents did not match order sheet." },
    { id:"SR-012", no:"SR-2026-012", date:"2026-08-11", invoiceRef:"INV-2026-0160", customer:"Walk-in – Table 6",  branch:"Riffa",    reason:"Wrong Order",          status:"Pending",  notes:"Grilled prawns delivered to table expecting lamb chops." },
  ];

  const lines: Array<{ returnId: string; item: string; qty: number; unitPrice: number }> = [
    // SR-001
    { returnId:"SR-001", item:"Grilled Chicken Machboos",  qty:1, unitPrice:5.800 },
    // SR-002
    { returnId:"SR-002", item:"Grilled Hammour",            qty:1, unitPrice:7.000 },
    { returnId:"SR-002", item:"Soft Drinks",                qty:2, unitPrice:0.750 },
    // SR-003
    { returnId:"SR-003", item:"Mixed Grill Platter",        qty:2, unitPrice:8.500 },
    { returnId:"SR-003", item:"Lamb Ouzi",                  qty:1, unitPrice:9.000 },
    // SR-004
    { returnId:"SR-004", item:"Biryani",                    qty:1, unitPrice:4.500 },
    { returnId:"SR-004", item:"Kabsa Rice",                 qty:1, unitPrice:4.200 },
    // SR-005
    { returnId:"SR-005", item:"Hummus & Bread",             qty:3, unitPrice:1.200 },
    { returnId:"SR-005", item:"Stuffed Vine Leaves",        qty:2, unitPrice:2.500 },
    // SR-006
    { returnId:"SR-006", item:"Lentil Soup",                qty:1, unitPrice:1.500 },
    // SR-007
    { returnId:"SR-007", item:"Lamb Chops",                 qty:2, unitPrice:9.500 },
    // SR-008
    { returnId:"SR-008", item:"Grilled Prawns",             qty:2, unitPrice:7.500 },
    { returnId:"SR-008", item:"Chicken Tikka",              qty:1, unitPrice:5.500 },
    { returnId:"SR-008", item:"Mixed Salad",                qty:2, unitPrice:1.800 },
    // SR-009
    { returnId:"SR-009", item:"Grilled Salmon",             qty:1, unitPrice:8.000 },
    // SR-010
    { returnId:"SR-010", item:"Chicken Machboos",           qty:1, unitPrice:5.800 },
    // SR-011
    { returnId:"SR-011", item:"Corporate Lunch Box x12",    qty:12, unitPrice:3.500 },
    // SR-012
    { returnId:"SR-012", item:"Grilled Prawns",             qty:1, unitPrice:7.500 },
  ];

  for (const r of returns) {
    await pool.query(
      `INSERT INTO sales_returns(id,no,date,invoice_ref,customer,branch,reason,status,notes)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO NOTHING`,
      [r.id, r.no, r.date, r.invoiceRef, r.customer, r.branch, r.reason, r.status, r.notes]
    );
  }
  for (const l of lines) {
    await pool.query(
      `INSERT INTO sales_return_lines(return_id,item,qty,unit_price)
       SELECT $1,$2,$3,$4
       WHERE NOT EXISTS (
         SELECT 1 FROM sales_return_lines WHERE return_id=$1 AND item=$2
       )`,
      [l.returnId, l.item, l.qty, l.unitPrice]
    );
  }
  console.log(`✓ Seeded ${returns.length} sales returns with ${lines.length} lines`);

  await pool.end();
  console.log("✓ Done");
}

run().catch(e => { console.error(e); process.exit(1); });
