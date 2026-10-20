import { Router } from "express";
import {
  CreateInventoryUnitBody,
  CreateInventoryUnitResponse,
  HideInventoryUnitBody,
  HideInventoryUnitResponse,
  ListInventoryUnitsResponse,
} from "@workspace/api-zod";
import { pool } from "@workspace/db";

const router = Router();

const STANDARD_INVENTORY_UNITS = ["kg", "g", "L", "mL", "pcs", "rolls", "boxes", "cans", "bags"];
const standardUnitKeys = new Set(STANDARD_INVENTORY_UNITS.map((unit) => unit.toLowerCase()));

function normalizeUnit(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export async function ensureInventoryUnitSettingsTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_unit_settings (
      unit_key TEXT PRIMARY KEY,
      unit_name TEXT NOT NULL,
      is_visible BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

router.get("/inventory/units", async (_req, res) => {
  const { rows } = await pool.query<{ name: string }>(
    `
      SELECT MIN(BTRIM(available.name)) AS name
      FROM (
        SELECT UNNEST($1::text[]) AS name
        UNION ALL
        SELECT unit AS name FROM inventory_items WHERE unit IS NOT NULL
        UNION ALL
        SELECT unit_name AS name FROM inventory_unit_settings WHERE is_visible = TRUE
      ) AS available
      WHERE NULLIF(BTRIM(available.name), '') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM inventory_unit_settings hidden
          WHERE hidden.unit_key = LOWER(BTRIM(available.name))
            AND hidden.is_visible = FALSE
        )
      GROUP BY LOWER(BTRIM(available.name))
      ORDER BY LOWER(BTRIM(available.name))
    `,
    [STANDARD_INVENTORY_UNITS],
  );

  res.json(ListInventoryUnitsResponse.parse(rows.map((row) => row.name)));
});

router.post("/inventory/units", async (req, res) => {
  const parsed = CreateInventoryUnitBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a unit name between 1 and 64 characters." });
  }

  const unitName = normalizeUnit(parsed.data.unit);
  if (!unitName) {
    return res.status(400).json({ error: "Unit name cannot be empty." });
  }

  const unitKey = unitName.toLowerCase();
  if (standardUnitKeys.has(unitKey)) {
    return res.status(409).json({ error: "Standard inventory units are already available." });
  }

  const { rows } = await pool.query<{ unit_name: string; is_visible: boolean }>(
    `
      INSERT INTO inventory_unit_settings (unit_key, unit_name, is_visible)
      VALUES ($1, $2, TRUE)
      ON CONFLICT (unit_key)
      DO UPDATE SET unit_name = EXCLUDED.unit_name, is_visible = TRUE, updated_at = NOW()
      RETURNING unit_name, is_visible
    `,
    [unitKey, unitName],
  );

  return res.status(201).json(
    CreateInventoryUnitResponse.parse({
      unit: rows[0].unit_name,
      isVisible: rows[0].is_visible,
    }),
  );
});

router.patch("/inventory/units", async (req, res) => {
  const parsed = HideInventoryUnitBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid unit name." });
  }

  const unitName = normalizeUnit(parsed.data.unit);
  if (!unitName) {
    return res.status(400).json({ error: "Unit name cannot be empty." });
  }

  const unitKey = unitName.toLowerCase();
  if (standardUnitKeys.has(unitKey)) {
    return res.status(409).json({ error: "Standard inventory units cannot be hidden." });
  }

  const { rows } = await pool.query<{ unit_name: string; is_visible: boolean }>(
    `
      INSERT INTO inventory_unit_settings (unit_key, unit_name, is_visible)
      VALUES ($1, $2, FALSE)
      ON CONFLICT (unit_key)
      DO UPDATE SET is_visible = FALSE, updated_at = NOW()
      RETURNING unit_name, is_visible
    `,
    [unitKey, unitName],
  );

  return res.json(
    HideInventoryUnitResponse.parse({
      unit: rows[0].unit_name,
      isVisible: rows[0].is_visible,
    }),
  );
});

export const inventoryUnitsRouter = router;
