import { Router } from "express";
import { db, pool } from "@workspace/db";
import { vendors } from "@workspace/db";
import { eq } from "drizzle-orm";
import { submitForApproval } from "../lib/approval-links";
import { CreateSupplierOptionBody, CreateSupplierOptionResponse, ListSupplierOptionsResponse, DeleteSupplierCategoryBody, DeleteSupplierCategoryResponse } from "@workspace/api-zod";
import { addSupplierOption, loadSupplierOptions, removeSupplierCategory } from "../lib/supplier-options";

const router = Router();

router.get("/vendors", async (req, res) => {
  try {
    const rows = await db.select().from(vendors).orderBy(vendors.name);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/vendors/options", async (_req, res) => {
  try {
    res.json(ListSupplierOptionsResponse.parse(await loadSupplierOptions(pool)));
  } catch {
    res.status(500).json({ error: "Could not load supplier categories and payment terms." });
  }
});

router.post("/vendors/options", async (req, res) => {
  const body = CreateSupplierOptionBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Choose a valid option type and enter a name between 1 and 64 characters." });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const options = CreateSupplierOptionResponse.parse(await addSupplierOption(client, body.data));
    await client.query("COMMIT");
    res.status(201).json(options);
  } catch (error: any) {
    await client.query("ROLLBACK");
    res.status(error.statusCode ?? 500).json({
      error: error.statusCode ? error.message : "Could not save the supplier option. Please try again.",
    });
  } finally { client.release(); }
});

router.delete("/vendors/options/category", async (req, res) => {
  const body = DeleteSupplierCategoryBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Choose a valid category name." });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const options = DeleteSupplierCategoryResponse.parse(await removeSupplierCategory(client, body.data.name));
    await client.query("COMMIT");
    res.json(options);
  } catch (error: any) {
    await client.query("ROLLBACK");
    res.status(error.statusCode ?? 500).json({
      error: error.statusCode ? error.message : "Could not delete the category. Please try again.",
    });
  } finally { client.release(); }
});

router.get("/vendors/:id", async (req, res) => {
  try {
    const [row] = await db.select().from(vendors).where(eq(vendors.id, req.params.id));
    if (!row) return res.status(404).json({ error: "Not found" });
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/vendors", async (req, res) => {
  try {
    const { id, ...body } = req.body;
    const newId = id || `V-${String(Date.now()).slice(-6)}`;
    const [row] = await db.insert(vendors).values({ id: newId, ...body, status: "Pending" }).returning();
    await submitForApproval({
      type: "Vendor Creation",
      sourceType: "vendor",
      sourceId: row.id,
      sourceNo: row.id,
      sourcePath: "/procurement/vendors",
      submittedById: req.staff!.id,
      submittedBy: req.staff!.name,
      amount: null,
      description: `New ${row.category} supplier: ${row.name}`,
    });
    res.status(201).json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/vendors/:id", async (req, res) => {
  try {
    const { id, createdAt, updatedAt, ...body } = req.body;
    const [row] = await db.update(vendors).set({ ...body, updatedAt: new Date() })
      .where(eq(vendors.id, req.params.id)).returning();
    if (!row) return res.status(404).json({ error: "Not found" });
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.delete("/vendors/:id", async (req, res) => {
  try {
    await db.delete(vendors).where(eq(vendors.id, req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
