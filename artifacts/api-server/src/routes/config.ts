import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();

// Returns all branch/location names from restaurant_tables + Central Kitchen
router.get("/branches", async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT DISTINCT location AS name FROM restaurant_tables
    UNION
    SELECT 'Central Kitchen'
    ORDER BY name
  `);
  res.json(rows.map(r => r.name));
});

// Returns all distinct units from inventory_items + production_entries
router.get("/units", async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT DISTINCT unit AS name FROM inventory_items
    UNION
    SELECT DISTINCT output_unit FROM production_entries
    UNION
    SELECT 'portion' UNION SELECT 'batch' UNION SELECT 'ltr'
    ORDER BY name
  `);
  res.json(rows.map(r => r.name));
});

export default router;
