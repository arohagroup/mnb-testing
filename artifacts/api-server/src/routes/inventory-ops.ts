import { Router } from "express";
import { pool } from "@workspace/db";
import { submitForApproval } from "../lib/approval-links";
import { postInventoryMovementTransactionally } from "../lib/inventory-posting";

const router = Router();

// ─── Inventory Posting Review Queue ──────────────────────────────────────────────

router.get("/inventory/posting-events", async (req, res) => {
  try {
    const values: any[] = [];
    const where: string[] = [];
    const status = String(req.query.status ?? "NeedsReview");
    if (status !== "all") { values.push(status); where.push(`status=$${values.length}`); }
    if (req.query.sourceType) { values.push(String(req.query.sourceType)); where.push(`source_type=$${values.length}`); }
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 500);
    values.push(limit);
    const { rows } = await pool.query(
      `SELECT id,source_type,source_id,event_type,line_no,item_name,branch,quantity,unit,inventory_item_id,status,reason,created_at,updated_at
       FROM inventory_transactions ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY updated_at DESC LIMIT $${values.length}`,
      values,
    );
    res.json({ events: rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Stock Adjustments ──────────────────────────────────────────────────────────

router.get("/stock-adjustments", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM stock_adjustments ORDER BY created_at DESC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/stock-adjustments", async (req, res) => {
  try {
    const { branch, type, status = "Draft", reason, lines = [], date } = req.body;
    const countRes = await pool.query("SELECT COUNT(*) FROM stock_adjustments");
    const no = `SA-2026-${String(parseInt(countRes.rows[0].count) + 1).padStart(3, "0")}`;
    const adjDate = date || new Date().toISOString().split("T")[0];
    const result = await pool.query(
      `INSERT INTO stock_adjustments (no,date,branch,type,status,reason,lines) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [no, adjDate, branch, type, status, reason, JSON.stringify(lines)]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.patch("/stock-adjustments/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    if (status === "Pending") {
      const { rows } = await pool.query(`SELECT * FROM stock_adjustments WHERE id=$1`, [req.params.id]);
      const adjustment = rows[0];
      if (!adjustment) return res.status(404).json({ error: "Not found" });
      const lines = Array.isArray(adjustment.lines) ? adjustment.lines : JSON.parse(adjustment.lines || "[]");
      const amount = lines.reduce(
        (sum: number, line: any) => sum + Math.abs(Number(line.actualQty) - Number(line.systemQty)) * Number(line.unitCost),
        0,
      );
      await submitForApproval({
        type: "Stock Adjustment",
        sourceType: "stock_adjustment",
        sourceId: String(adjustment.id),
        sourceNo: adjustment.no,
        sourcePath: "/inventory/stock-adjustments",
        submittedById: req.staff!.id,
        submittedBy: req.staff!.name,
        date: adjustment.date,
        amount,
        description: `${adjustment.type} adjustment for ${adjustment.branch}: ${adjustment.reason}`,
      });
      const updated = await pool.query(`SELECT * FROM stock_adjustments WHERE id=$1`, [req.params.id]);
      return res.json(updated.rows[0]);
    }
    if (["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({ error: "Use Approval Workflow to approve or reject this adjustment" });
    }
    const result = await pool.query(
      "UPDATE stock_adjustments SET status=$1 WHERE id=$2 RETURNING *",
      [status, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Not found" });
    res.json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Stock Transfers ────────────────────────────────────────────────────────────

router.get("/stock-transfers", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM stock_transfers ORDER BY created_at DESC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/stock-transfers", async (req, res) => {
  try {
    const { from_location, to_location, status = "Draft", notes = "", lines = [], date } = req.body;
    const countRes = await pool.query("SELECT COUNT(*) FROM stock_transfers");
    const no = `ST-2026-${String(parseInt(countRes.rows[0].count) + 1).padStart(3, "0")}`;
    const txDate = date || new Date().toISOString().split("T")[0];
    const result = await pool.query(
      `INSERT INTO stock_transfers (no,date,from_location,to_location,status,notes,lines) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [no, txDate, from_location, to_location, status, notes, JSON.stringify(lines)]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.patch("/stock-transfers/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const { rows: currentRows } = await pool.query("SELECT * FROM stock_transfers WHERE id=$1", [req.params.id]);
    if (!currentRows.length) return res.status(404).json({ error: "Not found" });
    const result = await pool.query(
      "UPDATE stock_transfers SET status=$1 WHERE id=$2 RETURNING *",
      [status, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Not found" });
    const transfer = result.rows[0];
    if (status === "Received" && currentRows[0].status !== "Received") {
      const transferLines = Array.isArray(transfer.lines) ? transfer.lines : [];
      await postInventoryMovementTransactionally(pool, {
        sourceType: "stock_transfer", sourceId: String(transfer.id), eventType: "received_out",
        branch: transfer.from_location, createdBy: "system",
        lines: transferLines.map((line: any) => ({ itemName: String(line.item), quantity: -Number(line.qty), unit: line.unit, unitCost: Number(line.unitCost) })),
      });
      await postInventoryMovementTransactionally(pool, {
        sourceType: "stock_transfer", sourceId: String(transfer.id), eventType: "received_in",
        branch: transfer.to_location, createdBy: "system",
        lines: transferLines.map((line: any) => ({ itemName: String(line.item), quantity: Number(line.qty), unit: line.unit, unitCost: Number(line.unitCost) })),
      });
    }
    res.json(transfer);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Wastage ────────────────────────────────────────────────────────────────────

router.get("/wastage", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM wastage ORDER BY created_at DESC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/wastage", async (req, res) => {
  try {
    const { branch, item, qty, unit, unit_cost, reason, approved_by = "", date } = req.body;
    const countRes = await pool.query("SELECT COUNT(*) FROM wastage");
    const no = `WS-2026-${String(parseInt(countRes.rows[0].count) + 1).padStart(3, "0")}`;
    const wastageDate = date || new Date().toISOString().split("T")[0];
    const result = await pool.query(
      `INSERT INTO wastage (no,date,branch,item,qty,unit,unit_cost,reason,approved_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [no, wastageDate, branch, item, qty, unit, unit_cost, reason, approved_by]
    );
    await postInventoryMovementTransactionally(pool, {
      sourceType: "wastage", sourceId: String(result.rows[0].id), eventType: "recorded",
      branch, createdBy: approved_by || "system",
      lines: [{ itemName: String(item), quantity: -Number(qty), unit, unitCost: Number(unit_cost) || undefined }],
    });
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Recipes ────────────────────────────────────────────────────────────────────

router.get("/recipes", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM recipes ORDER BY created_at ASC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/recipes", async (req, res) => {
  try {
    const { name, menu_item, prep_time_mins = 15, yield_portions = 1, selling_price = 0, ingredients = [] } = req.body;
    const result = await pool.query(
      `INSERT INTO recipes (name,menu_item,prep_time_mins,yield_portions,selling_price,ingredients) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [name, menu_item, prep_time_mins, yield_portions, selling_price, JSON.stringify(ingredients)]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/recipes/:id", async (req, res) => {
  try {
    const { name, menu_item, prep_time_mins, yield_portions, selling_price, ingredients = [] } = req.body;
    const result = await pool.query(
      `UPDATE recipes SET name=$1,menu_item=$2,prep_time_mins=$3,yield_portions=$4,selling_price=$5,ingredients=$6 WHERE id=$7 RETURNING *`,
      [name, menu_item, prep_time_mins, yield_portions, selling_price, JSON.stringify(ingredients), req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Not found" });
    res.json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/recipes/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM recipes WHERE id=$1", [req.params.id]);
    res.json({ deleted: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
