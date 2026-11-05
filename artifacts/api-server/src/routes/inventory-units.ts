import { Router } from "express";
import { randomUUID } from "node:crypto";
import {
  CreateInventoryUnitBody,
  CreateInventoryUnitResponse,
  HideInventoryUnitBody,
  HideInventoryUnitResponse,
  ListInventoryUnitsResponse,
} from "@workspace/api-zod";
import { pool } from "@workspace/db";
import { RESTAURANT_OUTLETS } from "../lib/outlets";

const router = Router();

const STANDARD_INVENTORY_UNITS = ["kg", "g", "L", "mL", "pcs", "rolls", "boxes", "cans", "bags"];
const standardUnitKeys = new Set(STANDARD_INVENTORY_UNITS.map((unit) => unit.toLowerCase()));

function normalizeUnit(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeKey(value: string): string {
  return normalizeUnit(value).toLowerCase();
}

function canonicalOutlet(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return RESTAURANT_OUTLETS.find((branch) => normalizeKey(branch) === normalizeKey(value)) ?? null;
}

function isAdmin(req: any): boolean {
  return req.staff?.role === "Super Admin" || req.staff?.permissions?.admin === true;
}

function validPackageFactor(value: unknown): number | null {
  const factor = typeof value === "number" ? value : Number(value);
  return Number.isFinite(factor) && factor > 0 && factor <= 99_999_999 ? factor : null;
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

router.get("/inventory/item-unit-conversions", async (req, res) => {
  const itemName = typeof req.query.itemName === "string" ? normalizeUnit(req.query.itemName) : "";
  const inventoryUnit = typeof req.query.inventoryUnit === "string" ? normalizeUnit(req.query.inventoryUnit) : "";
  const branchName = typeof req.query.branchName === "string" ? canonicalOutlet(req.query.branchName) : null;
  const values: string[] = [];
  const clauses: string[] = [];
  if (itemName) {
    values.push(normalizeKey(itemName));
    clauses.push(`item_key=$${values.length}`);
  }
  if (inventoryUnit) {
    values.push(normalizeKey(inventoryUnit));
    clauses.push(`inventory_unit_key=$${values.length}`);
  }
  if (branchName) {
    values.push(normalizeKey(branchName));
    clauses.push(`branch_key=$${values.length}`);
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, branch_name, item_name, inventory_unit, receiving_unit, factor, is_active, updated_at
       FROM inventory_item_unit_conversions
       ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
       ORDER BY branch_name, item_name, receiving_unit`,
      values,
    );
    return res.json(rows.map(row => ({
      id: row.id,
      branchName: row.branch_name,
      itemName: row.item_name,
      inventoryUnit: row.inventory_unit,
      receivingUnit: row.receiving_unit,
      factor: Number(row.factor),
      isActive: row.is_active,
      updatedAt: row.updated_at,
    })));
  } catch (error: any) {
    if (error?.code === "42P01") {
      return res.status(503).json({ error: "Package conversion setup is not installed. Apply the inventory package-conversion database migration first." });
    }
    throw error;
  }
});

router.post("/inventory/item-unit-conversions", async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Only an administrator can manage package conversions." });
  const itemName = typeof req.body?.itemName === "string" ? normalizeUnit(req.body.itemName) : "";
  const inventoryUnit = typeof req.body?.inventoryUnit === "string" ? normalizeUnit(req.body.inventoryUnit) : "";
  const receivingUnit = typeof req.body?.receivingUnit === "string" ? normalizeUnit(req.body.receivingUnit) : "";
  const branchName = canonicalOutlet(req.body?.branchName);
  const factor = validPackageFactor(req.body?.factor);
  if (!branchName) {
    return res.status(400).json({ error: "Select one of the eight restaurant branches for this package conversion." });
  }
  if (!itemName || itemName.length > 120 || !inventoryUnit || inventoryUnit.length > 64 ||
      !receivingUnit || receivingUnit.length > 64 || !factor) {
    return res.status(400).json({ error: "Enter an item, stock unit, receipt unit, and positive conversion factor." });
  }
  if (normalizeKey(inventoryUnit) === normalizeKey(receivingUnit)) {
    return res.status(400).json({ error: "Receipt unit must differ from the item's stock unit." });
  }

  try {
    const inventoryRow = await pool.query<{ location: string }>(
      `SELECT location
       FROM inventory_items
       WHERE lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=$1
         AND lower(regexp_replace(trim(unit),'[[:space:]]+',' ','g'))=$2
         AND lower(regexp_replace(trim(location),'[[:space:]]+',' ','g'))=$3
       LIMIT 1`,
      [normalizeKey(itemName), normalizeKey(inventoryUnit), normalizeKey(branchName)],
    );
    if (!inventoryRow.rows.length) {
      return res.status(404).json({ error: `${itemName} with stock unit ${inventoryUnit} was not found at ${branchName}.` });
    }
    const savedBranchName = normalizeUnit(inventoryRow.rows[0].location);
    const { rows } = await pool.query(
      `INSERT INTO inventory_item_unit_conversions
        (id,branch_key,branch_name,item_key,item_name,inventory_unit_key,inventory_unit,receiving_unit_key,receiving_unit,factor,is_active,created_by,updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,$11,$11)
       ON CONFLICT (item_key,inventory_unit_key,receiving_unit_key,branch_key)
       DO UPDATE SET branch_name=EXCLUDED.branch_name, item_name=EXCLUDED.item_name, inventory_unit=EXCLUDED.inventory_unit,
         receiving_unit=EXCLUDED.receiving_unit, factor=EXCLUDED.factor, is_active=TRUE,
         updated_by=EXCLUDED.updated_by, updated_at=NOW()
       RETURNING id,branch_name,item_name,inventory_unit,receiving_unit,factor,is_active,updated_at`,
      [
        randomUUID(),
        normalizeKey(savedBranchName),
        savedBranchName,
        normalizeKey(itemName),
        itemName,
        normalizeKey(inventoryUnit),
        inventoryUnit,
        normalizeKey(receivingUnit),
        receivingUnit,
        factor.toFixed(6),
        req.staff?.name ?? null,
      ],
    );
    const row = rows[0];
    return res.status(200).json({
      id: row.id,
      branchName: row.branch_name,
      itemName: row.item_name,
      inventoryUnit: row.inventory_unit,
      receivingUnit: row.receiving_unit,
      factor: Number(row.factor),
      isActive: row.is_active,
      updatedAt: row.updated_at,
    });
  } catch (error: any) {
    if (error?.code === "42P01") {
      return res.status(503).json({ error: "Package conversion setup is not installed. Apply the inventory package-conversion database migration first." });
    }
    throw error;
  }
});

router.patch("/inventory/item-unit-conversions/:id", async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Only an administrator can manage package conversions." });
  const hasFactor = Object.hasOwn(req.body ?? {}, "factor");
  const hasActive = Object.hasOwn(req.body ?? {}, "isActive");
  const factor = hasFactor ? validPackageFactor(req.body.factor) : null;
  if (!hasFactor && !hasActive) return res.status(400).json({ error: "Provide a positive factor or active status." });
  if (hasFactor && !factor) return res.status(400).json({ error: "Conversion factor must be positive." });
  if (hasActive && typeof req.body.isActive !== "boolean") return res.status(400).json({ error: "Active status must be true or false." });
  try {
    const { rows } = await pool.query(
      `UPDATE inventory_item_unit_conversions
       SET factor=CASE WHEN $2::numeric IS NULL THEN factor ELSE $2::numeric END,
           is_active=CASE WHEN $3::boolean IS NULL THEN is_active ELSE $3::boolean END,
           updated_by=$4, updated_at=NOW()
       WHERE id=$1
       RETURNING id,branch_name,item_name,inventory_unit,receiving_unit,factor,is_active,updated_at`,
      [req.params.id, factor?.toFixed(6) ?? null, hasActive ? req.body.isActive : null, req.staff?.name ?? null],
    );
    if (!rows.length) return res.status(404).json({ error: "Package conversion not found." });
    const row = rows[0];
    return res.json({
      id: row.id,
      branchName: row.branch_name,
      itemName: row.item_name,
      inventoryUnit: row.inventory_unit,
      receivingUnit: row.receiving_unit,
      factor: Number(row.factor),
      isActive: row.is_active,
      updatedAt: row.updated_at,
    });
  } catch (error: any) {
    if (error?.code === "42P01") {
      return res.status(503).json({ error: "Package conversion setup is not installed. Apply the inventory package-conversion database migration first." });
    }
    throw error;
  }
});

export const inventoryUnitsRouter = router;
