import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();

async function ensureTables() {
  // Company info stored as simple key-value rows
  await pool.query(`
    CREATE TABLE IF NOT EXISTS company_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    )
  `);

  // Branches table — distinct from the simple location list used elsewhere
  await pool.query(`
    CREATE TABLE IF NOT EXISTS branches (
      id      TEXT PRIMARY KEY,
      code    TEXT NOT NULL,
      name    TEXT NOT NULL,
      type    TEXT NOT NULL DEFAULT 'Restaurant',
      manager TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      contact TEXT NOT NULL DEFAULT '',
      vat     TEXT NOT NULL DEFAULT '-',
      status  TEXT NOT NULL DEFAULT 'Active'
    )
  `);

  // Seed default company info
  const companyDefaults: Record<string, string> = {
    name:       "Al Zain Restaurant Group W.L.L.",
    crNumber:   "123456-1",
    vatNumber:  "200011122200002",
    address:    "Bldg 123, Road 456, Block 789, Seef District",
    contact:    "+973 1700 0000",
    email:      "info@alzain-group.bh",
    currency:   "BHD - Bahraini Dinar",
    fiscalYear: "January - December",
  };
  for (const [key, value] of Object.entries(companyDefaults)) {
    await pool.query(
      `INSERT INTO company_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
      [key, value]
    );
  }

  // Seed branches
  const branchSeed = [
    { id:"1", code:"HO-001", name:"Al Zain Head Office",   type:"Head Office", manager:"Ahmed Al-Dosari",  address:"Seef District, Manama",              contact:"+973 1755 0000", vat:"200011122200002", status:"Active"   },
    { id:"2", code:"BR-001", name:"Seef Mall Branch",      type:"Restaurant",  manager:"Sarah Johnson",     address:"Seef Mall, 1st Floor",               contact:"+973 1755 1111", vat:"200011122200002", status:"Active"   },
    { id:"3", code:"BR-002", name:"Juffair Square",        type:"Restaurant",  manager:"Mohammed Ali",      address:"Juffair Square, Al Shabab Ave",       contact:"+973 1722 2222", vat:"200011122200002", status:"Active"   },
    { id:"4", code:"BR-003", name:"Riffa Views",           type:"Restaurant",  manager:"Hassan Khalid",     address:"Riffa Views, East Riffa",             contact:"+973 1733 3333", vat:"200011122200002", status:"Active"   },
    { id:"5", code:"BR-004", name:"Muharraq Souq",         type:"Restaurant",  manager:"Fatima Noor",       address:"Near Bab Al Bahrain, Muharraq",       contact:"+973 1744 4444", vat:"-",               status:"Active"   },
    { id:"6", code:"BR-005", name:"Adliya Block 338",      type:"Restaurant",  manager:"Raj Patel",         address:"Block 338, Adliya",                   contact:"+973 1766 6666", vat:"200011122200002", status:"Active"   },
    { id:"7", code:"BR-006", name:"Amwaj Lagoon",          type:"Restaurant",  manager:"Elena Rodriguez",   address:"The Lagoon, Amwaj Islands",           contact:"+973 1777 7777", vat:"200011122200002", status:"Inactive" },
    { id:"8", code:"BR-007", name:"Sitra Mall",            type:"Restaurant",  manager:"Omar Hassan",       address:"Sitra Mall, Ground Floor",            contact:"+973 1788 8888", vat:"-",               status:"Active"   },
    { id:"9", code:"BR-008", name:"Isa Town",              type:"Restaurant",  manager:"Yusuf Al-Farsi",    address:"Isa Town Educational Area",           contact:"+973 1799 9999", vat:"200011122200002", status:"Active"   },
  ];
  for (const b of branchSeed) {
    await pool.query(
      `INSERT INTO branches (id, code, name, type, manager, address, contact, vat, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
      [b.id, b.code, b.name, b.type, b.manager, b.address, b.contact, b.vat, b.status]
    );
  }
}

if (process.env.NODE_ENV !== "production") ensureTables().catch(console.error);

// ── Company Info ──────────────────────────────────────────────────────────────

router.get("/settings/company", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT key, value FROM company_settings`);
    const info: Record<string, string> = {};
    rows.forEach(r => { info[r.key] = r.value; });
    res.json(info);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch company settings" });
  }
});

router.put("/settings/company", async (req, res) => {
  try {
    const updates = req.body as Record<string, string>;
    for (const [key, value] of Object.entries(updates)) {
      if (key === "currency") continue; // currency is read-only
      await pool.query(
        `INSERT INTO company_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, value]
      );
    }
    const { rows } = await pool.query(`SELECT key, value FROM company_settings`);
    const info: Record<string, string> = {};
    rows.forEach(r => { info[r.key] = r.value; });
    res.json(info);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update company settings" });
  }
});

// ── Branches ─────────────────────────────────────────────────────────────────

router.get("/settings/branches", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM branches ORDER BY type DESC, code ASC`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch branches" });
  }
});

router.post("/settings/branches", async (req, res) => {
  try {
    const { code, name, type, manager, address, contact, vat } = req.body;
    const id = `br-${Date.now()}`;
    const { rows } = await pool.query(
      `INSERT INTO branches (id, code, name, type, manager, address, contact, vat, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Active') RETURNING *`,
      [id, code, name, type || "Restaurant", manager, address, contact || "", vat || "-"]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create branch" });
  }
});

router.put("/settings/branches/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { code, name, type, manager, address, contact, vat } = req.body;
    const { rows } = await pool.query(
      `UPDATE branches SET code=$1, name=$2, type=$3, manager=$4, address=$5, contact=$6, vat=$7
       WHERE id=$8 RETURNING *`,
      [code, name, type, manager, address, contact || "", vat || "-", id]
    );
    if (!rows.length) return res.status(404).json({ error: "Branch not found" });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update branch" });
  }
});

router.patch("/settings/branches/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `UPDATE branches
       SET status = CASE WHEN status = 'Active' THEN 'Inactive' ELSE 'Active' END
       WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: "Branch not found" });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to toggle branch status" });
  }
});

export default router;
