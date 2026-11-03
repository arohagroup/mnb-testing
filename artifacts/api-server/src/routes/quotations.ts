import { Router } from "express";
import { pool } from "@workspace/db";
import { randomUUID } from "node:crypto";
import { isQuotationStatus, parseQuotation } from "../lib/quotation-validation";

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
  const parsed = parseQuotation(req.body);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const client = await pool.connect();
  try {
    const { customer, subject, amount, status } = parsed.value;
    const now = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('quotation:number'))");
    const { rows: cnt } = await client.query(
      `SELECT COALESCE(MAX(substring(no FROM 4)::bigint), 0) + 1 AS next
       FROM quotations WHERE no ~ '^QT-[0-9]+$'`,
    );
    const next = String(cnt[0].next);
    const id = `q-${randomUUID()}`;
    const no = `QT-${String(next).padStart(4, "0")}`;
    const { rows } = await client.query(
      `INSERT INTO quotations(id,no,status,customer,subject,date,amount) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *, amount::float AS amount`,
      [id, no, status, customer, subject, now, amount]
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (e: any) {
    await client.query("ROLLBACK");
    req.log?.error({ err: e }, "Quotation creation failed");
    res.status(500).json({ error: "Could not save the quotation. Please retry." });
  } finally { client.release(); }
});

// PATCH /api/quotations/:id/status
router.patch("/quotations/:id/status", async (req, res) => {
  if (!isQuotationStatus(req.body?.status)) {
    res.status(400).json({ error: "Choose Draft, Pending, Accepted, or Rejected." });
    return;
  }
  try {
    const { status } = req.body;
    const { rows } = await pool.query(
      `UPDATE quotations SET status=$1 WHERE id=$2 RETURNING *, amount::float AS amount`,
      [status, req.params.id]
    );
    if (!rows.length) { res.status(404).json({ error: "Quotation not found." }); return; }
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
