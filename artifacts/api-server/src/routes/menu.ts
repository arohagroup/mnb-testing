import { Router } from "express";
import { db } from "@workspace/db";
import { menuCategories, menuItems } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();

router.get("/menu/categories", async (req, res) => {
  try {
    const rows = await db.select().from(menuCategories).orderBy(menuCategories.sortOrder);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/menu/items", async (req, res) => {
  try {
    const rows = await db.select().from(menuItems).orderBy(menuItems.categoryId, menuItems.name);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/menu/items", async (req, res) => {
  try {
    const { id, ...body } = req.body;
    const newId = id || `item-${Date.now()}`;
    const [row] = await db.insert(menuItems).values({ id: newId, ...body }).returning();
    res.status(201).json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/menu/items/:id", async (req, res) => {
  try {
    const { id, createdAt, updatedAt, ...body } = req.body;
    const [row] = await db.update(menuItems).set({ ...body, updatedAt: new Date() })
      .where(eq(menuItems.id, req.params.id)).returning();
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.delete("/menu/items/:id", async (req, res) => {
  try {
    await db.delete(menuItems).where(eq(menuItems.id, req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
