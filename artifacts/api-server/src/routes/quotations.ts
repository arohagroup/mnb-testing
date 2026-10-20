import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();

// GET /api/quotations
router.get("/quotations", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, no, status, customer, subject, date, amount::float AS amount FROM quotations ORDER BY created_at DESC`
    );
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// POST /api/quotations
router.post("/quotations", async (req, res) => {
  try {
    const { customer, subject, amount, status = "Draft" } = req.body;
    const now = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    const { rows: cnt } = await pool.query(`SELECT COUNT(*) FROM quotations`);
    const next = parseInt(cnt[0].count) + 1;
    const id = `q${Date.now()}`;
    const no = `QT-${String(next).padStart(4, "0")}`;
    const { rows } = await pool.query(
      `INSERT INTO quotations(id,no,status,customer,subject,date,amount) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *, amount::float AS amount`,
      [id, no, status, customer, subject, now, parseFloat(amount) || 0]
    );
    res.status(201).json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// PATCH /api/quotations/:id/status
router.patch("/quotations/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const { rows } = await pool.query(
      `UPDATE quotations SET status=$1 WHERE id=$2 RETURNING *, amount::float AS amount`,
      [status, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
