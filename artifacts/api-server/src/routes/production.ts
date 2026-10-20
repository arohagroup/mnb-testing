import { Router } from "express";
import { pool } from "@workspace/db";
import { postInventoryMovementTransactionally } from "../lib/inventory-posting";

const router = Router();

function camelize(obj: any): any {
  if (Array.isArray(obj)) return obj.map(camelize);
  if (obj !== null && typeof obj === "object" && !(obj instanceof Date)) {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [
        k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
        camelize(v),
      ])
    );
  }
  return obj;
}

// GET /production-entries
router.get("/production-entries", async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM production_entries ORDER BY date DESC, id DESC"
  );
  res.json(camelize(rows));
});

// POST /production-entries
router.post("/production-entries", async (req, res) => {
  const { branch, finishedProduct, outputQty, outputUnit, date, notes, bom } = req.body;

  // Auto-generate entry number
  const { rows: last } = await pool.query(
    "SELECT no FROM production_entries ORDER BY id DESC LIMIT 1"
  );
  let nextNo = "PE-2026-001";
  if (last.length > 0) {
    const match = last[0].no.match(/PE-\d{4}-(\d+)/);
    if (match) nextNo = `PE-2026-${String(parseInt(match[1]) + 1).padStart(3, "0")}`;
  }

  const { rows } = await pool.query(
    `INSERT INTO production_entries (no, date, branch, finished_product, output_qty, output_unit, status, bom, notes)
     VALUES ($1, $2, $3, $4, $5, $6, 'Draft', $7, $8)
     RETURNING *`,
    [
      nextNo,
      date || new Date().toISOString().slice(0, 10),
      branch,
      finishedProduct,
      outputQty,
      outputUnit || "kg",
      JSON.stringify(bom || []),
      notes || "",
    ]
  );
  res.status(201).json(camelize(rows[0]));
});

// PATCH /production-entries/:id/status
router.patch("/production-entries/:id/status", async (req, res) => {
  const { status } = req.body;
  const valid = ["Draft", "In Progress", "Completed", "Cancelled"];
  if (!valid.includes(status)) {
    return res.status(400).json({ error: "Invalid status" });
  }
  const { rows: currentRows } = await pool.query("SELECT * FROM production_entries WHERE id=$1", [req.params.id]);
  if (!currentRows.length) return res.status(404).json({ error: "Not found" });
  const { rows } = await pool.query(
    "UPDATE production_entries SET status=$1 WHERE id=$2 RETURNING *",
    [status, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: "Not found" });
  if (status === "Completed" && currentRows[0].status !== "Completed") {
    const entry = rows[0];
    const bom = Array.isArray(entry.bom) ? entry.bom : [];
    await postInventoryMovementTransactionally(pool, {
      sourceType: "production_entry", sourceId: String(entry.id), eventType: "consumed",
      branch: entry.branch, createdBy: "system",
      lines: bom.map((line: any) => ({
        itemName: String(line.rawMaterial), quantity: -Number(line.qty), unit: line.unit, unitCost: Number(line.unitCost) || undefined,
      })),
    });
    await postInventoryMovementTransactionally(pool, {
      sourceType: "production_entry", sourceId: String(entry.id), eventType: "produced",
      branch: entry.branch, createdBy: "system",
      lines: [{ itemName: String(entry.finished_product), quantity: Number(entry.output_qty), unit: entry.output_unit }],
    });
  }
  res.json(camelize(rows[0]));
});

// DELETE /production-entries/:id
router.delete("/production-entries/:id", async (req, res) => {
  const { rows } = await pool.query(
    "DELETE FROM production_entries WHERE id=$1 AND status='Draft' RETURNING id",
    [req.params.id]
  );
  if (!rows.length) return res.status(400).json({ error: "Only Draft entries can be deleted" });
  res.json({ deleted: rows[0].id });
});

export default router;
