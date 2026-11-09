import { Router, type RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { CreateInventoryCatalogItemBody } from "@workspace/api-zod";
import { catalogError, catalogKey } from "../lib/inventory-catalog";
import { assertProcurementBranch } from "../lib/procurement-access";

const router = Router();
router.get("/inventory/catalog", async (req, res) => {
  try {
    const items = (await pool.query(`SELECT c.id,c.item,c.category,c.unit,count(i.id)::int AS "stockCount"
      FROM inventory_catalog c LEFT JOIN inventory_items i ON i.catalog_id=c.id
      WHERE c.is_active=true GROUP BY c.id ORDER BY c.item`)).rows;
    const legacy = (await pool.query("SELECT id,item,category,unit,location FROM inventory_items WHERE catalog_id IS NULL ORDER BY item,location")).rows;
    const needsReview = legacy.filter(row => {
      try { assertProcurementBranch(req.staff, row.location); return true; } catch { return false; }
    });
    res.json({ items, needsReview });
  } catch { res.status(503).json({ error: "Catalog unavailable. Apply the inventory catalog migration before using this feature." }); }
});

export const createCatalogItem: RequestHandler = async (req, res) => {
  const parsed = CreateInventoryCatalogItemBody.safeParse(req.body);
  const forbidden = ["location", "branch", "currentStock", "current_stock", "minStock", "unitCost"];
  if (!parsed.success || forbidden.some(key => Object.hasOwn(req.body || {}, key))) {
    res.status(400).json({ error: "Create catalog items with item, category and unit only. Assign a branch through a purchase order or GRN; opening stock requires an approved adjustment." }); return;
  }
  const body = parsed.data;
  if (![body.item, body.category, body.unit].every(value => value.trim())) {
    res.status(400).json({ error: "Item, category and unit cannot be blank." }); return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const nameKey = catalogKey(body.item);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`catalog_name:${nameKey}`]);
    const legacy = (await client.query(`SELECT 1 FROM inventory_items
      WHERE lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=$1 AND catalog_id IS NULL LIMIT 1`, [nameKey])).rows;
    if (legacy.length) throw catalogError("This name has unresolved legacy stock; use a distinct name or review the legacy records.");
    const row = (await client.query(`INSERT INTO inventory_catalog(id,name_key,item,category,unit)
      VALUES($1,$2,$3,$4,$5) RETURNING id,item,category,unit`,
    [`CAT-${randomUUID()}`, nameKey, body.item.trim(), body.category.trim(), body.unit.trim()])).rows[0];
    await client.query("COMMIT");
    res.status(201).json({ ...row, stockCount: 0 });
  } catch (error: any) {
    await client.query("ROLLBACK");
    res.status(error.code === "23505" ? 409 : error.statusCode || 500).json({ error: error.code === "23505" ? "An item with this name already exists in the catalog, including archived items." : error.statusCode ? error.message : "Catalog item could not be created." });
  } finally { client.release(); }
};
router.post("/inventory/catalog", createCatalogItem);

for (const method of ["patch", "delete"] as const) router[method]("/inventory/catalog/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM inventory_catalog WHERE id=$1 AND is_active=true FOR UPDATE", [req.params.id])).rows[0];
    if (!row) throw catalogError("Catalog item not found.", 404);
    if ((await client.query("SELECT 1 FROM inventory_items WHERE catalog_id=$1 LIMIT 1", [row.id])).rows.length) {
      throw catalogError("This item is assigned to branch stock. Its identity is protected; edit branch stock settings instead.");
    }
    if (method === "delete") {
      await client.query("UPDATE inventory_catalog SET is_active=false WHERE id=$1", [row.id]);
      await client.query("COMMIT"); res.sendStatus(204); return;
    }
    const parsed = CreateInventoryCatalogItemBody.safeParse(req.body);
    if (!parsed.success || ![parsed.data.item, parsed.data.category, parsed.data.unit].every(value => value.trim())) throw catalogError("Item, category and unit are required.", 400);
    const body = parsed.data;
    const legacy = (await client.query(`SELECT 1 FROM inventory_items
      WHERE lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=$1 LIMIT 1`, [catalogKey(body.item)])).rows;
    if (legacy.length) throw catalogError("That name already belongs to branch stock; no identities were merged.");
    const saved = (await client.query(`UPDATE inventory_catalog SET name_key=$1,item=$2,category=$3,unit=$4 WHERE id=$5
      RETURNING id,item,category,unit`, [catalogKey(body.item), body.item.trim(), body.category.trim(), body.unit.trim(), row.id])).rows[0];
    await client.query("COMMIT"); res.json({ ...saved, stockCount: 0 });
  } catch (error: any) {
    await client.query("ROLLBACK");
    res.status(error.code === "23505" ? 409 : error.statusCode || 500).json({ error: error.code === "23505" ? "That catalog name already exists." : error.statusCode ? error.message : "Catalog item could not be changed." });
  } finally { client.release(); }
});
export default router;
