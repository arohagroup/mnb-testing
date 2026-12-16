import { Router } from "express";
import { pool } from "@workspace/db";
import { RESTAURANT_OUTLETS } from "../lib/outlets";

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

  // Initialize only an empty registry. Never resurrect retired sample branches.
  const existingBranches = await pool.query("SELECT 1 FROM branches LIMIT 1");
  if (!existingBranches.rows.length) {
    for (const [index, name] of RESTAURANT_OUTLETS.entries()) {
      await pool.query(
        `INSERT INTO branches (id,code,name,type,status)
         VALUES ($1,$2,$3,'Restaurant','Active') ON CONFLICT (id) DO NOTHING`,
        [`outlet-${name.toLowerCase().replaceAll(" ", "-")}`, `BR-${String(index + 1).padStart(3, "0")}`, name],
      );
    }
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
      `SELECT * FROM branches WHERE name = ANY($1::text[]) ORDER BY type DESC, code ASC`,
      [RESTAURANT_OUTLETS]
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
    if (!RESTAURANT_OUTLETS.includes(String(name ?? "").trim() as (typeof RESTAURANT_OUTLETS)[number])) {
      return res.status(400).json({ error: "Choose one of the configured restaurant outlets." });
    }
    if (type && type !== "Restaurant") {
      return res.status(400).json({ error: "Only configured restaurant outlets can be added." });
    }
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
    if (!RESTAURANT_OUTLETS.includes(String(name ?? "").trim() as (typeof RESTAURANT_OUTLETS)[number])) {
      return res.status(400).json({ error: "Choose one of the configured restaurant outlets." });
    }
    if (type && type !== "Restaurant") {
      return res.status(400).json({ error: "Only configured restaurant outlets can be saved." });
    }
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
