import { Router } from "express";
import { pool } from "@workspace/db";
import { BRANCH_LOCATION_NAMES_SQL } from "../lib/branch-options";
import { GetDemoDatasetStatusResponse } from "@workspace/api-zod";

const router = Router();

// Available to authenticated staff without exposing company or finance settings.
router.get("/config/demo-dataset", async (_req, res) => {
  try {
    const { rows } = await pool.query("SELECT value FROM company_settings WHERE key=$1", ["demo_dataset"]);
    if (!rows[0]) {
      res.json(GetDemoDatasetStatusResponse.parse({ isDemo: false, label: null, from: null, to: null }));
      return;
    }
    const marker = JSON.parse(rows[0].value);
    if (marker.label !== "DEMO DATA — NOT REAL BUSINESS PERFORMANCE") throw new Error("Invalid dataset label");
    res.json(GetDemoDatasetStatusResponse.parse({
      isDemo: true, label: marker.label, from: marker.from, to: marker.to,
    }));
  } catch {
    res.status(500).json({ error: "Dataset identification could not be loaded." });
  }
});

// Current choices use the eight active outlets, not historical location labels.
router.get("/branches", async (_req, res) => {
  const { rows } = await pool.query(BRANCH_LOCATION_NAMES_SQL);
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
