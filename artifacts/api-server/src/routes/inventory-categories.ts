import { Router } from "express";
import {
  CreateInventoryCategoryBody,
  CreateInventoryCategoryResponse,
  HideInventoryCategoryBody,
  HideInventoryCategoryResponse,
  ListInventoryCategoriesResponse,
} from "@workspace/api-zod";
import { pool } from "@workspace/db";

const router = Router();

const STANDARD_INVENTORY_CATEGORIES = [
  "Meat & Poultry",
  "Seafood",
  "Vegetables",
  "Dairy",
  "Dry Goods",
  "Spices",
  "Oils & Sauces",
  "Beverages",
  "Bakery",
  "Packaging",
];
const standardCategoryKeys = new Set(
  STANDARD_INVENTORY_CATEGORIES.map((category) => category.toLowerCase()),
);

function normalizeCategory(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export async function ensureInventoryCategorySettingsTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_category_settings (
      category_key TEXT PRIMARY KEY,
      category_name TEXT NOT NULL,
      is_visible BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

router.get("/inventory/categories", async (_req, res) => {
  const { rows } = await pool.query<{ name: string }>(
    `
      SELECT MIN(BTRIM(available.name)) AS name
      FROM (
        SELECT UNNEST($1::text[]) AS name
        UNION ALL
        SELECT category AS name FROM inventory_items WHERE category IS NOT NULL
        UNION ALL
        SELECT category_name AS name FROM inventory_category_settings WHERE is_visible = TRUE
      ) AS available
      WHERE NULLIF(BTRIM(available.name), '') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM inventory_category_settings hidden
          WHERE hidden.category_key = LOWER(BTRIM(available.name))
            AND hidden.is_visible = FALSE
        )
      GROUP BY LOWER(BTRIM(available.name))
      ORDER BY LOWER(BTRIM(available.name))
    `,
    [STANDARD_INVENTORY_CATEGORIES],
  );

  res.json(ListInventoryCategoriesResponse.parse(rows.map((row) => row.name)));
});

router.post("/inventory/categories", async (req, res) => {
  const parsed = CreateInventoryCategoryBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a category name between 1 and 64 characters." });
  }

  const categoryName = normalizeCategory(parsed.data.category);
  if (!categoryName) {
    return res.status(400).json({ error: "Category name cannot be empty." });
  }

  const categoryKey = categoryName.toLowerCase();
  if (standardCategoryKeys.has(categoryKey)) {
    return res.status(409).json({ error: "Standard inventory categories are already available." });
  }

  const { rows } = await pool.query<{ category_name: string; is_visible: boolean }>(
    `
      INSERT INTO inventory_category_settings (category_key, category_name, is_visible)
      VALUES ($1, $2, TRUE)
      ON CONFLICT (category_key)
      DO UPDATE SET category_name = EXCLUDED.category_name, is_visible = TRUE, updated_at = NOW()
      RETURNING category_name, is_visible
    `,
    [categoryKey, categoryName],
  );

  return res.status(201).json(
    CreateInventoryCategoryResponse.parse({
      category: rows[0].category_name,
      isVisible: rows[0].is_visible,
    }),
  );
});

router.patch("/inventory/categories", async (req, res) => {
  const parsed = HideInventoryCategoryBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Enter a valid category name." });
  }

  const categoryName = normalizeCategory(parsed.data.category);
  if (!categoryName) {
    return res.status(400).json({ error: "Category name cannot be empty." });
  }

  const categoryKey = categoryName.toLowerCase();
  if (standardCategoryKeys.has(categoryKey)) {
    return res.status(409).json({ error: "Standard inventory categories cannot be hidden." });
  }

  const { rows } = await pool.query<{ category_name: string; is_visible: boolean }>(
    `
      INSERT INTO inventory_category_settings (category_key, category_name, is_visible)
      VALUES ($1, $2, FALSE)
      ON CONFLICT (category_key)
      DO UPDATE SET is_visible = FALSE, updated_at = NOW()
      RETURNING category_name, is_visible
    `,
    [categoryKey, categoryName],
  );

  return res.json(
    HideInventoryCategoryResponse.parse({
      category: rows[0].category_name,
      isVisible: rows[0].is_visible,
    }),
  );
});

export const inventoryCategoriesRouter = router;
