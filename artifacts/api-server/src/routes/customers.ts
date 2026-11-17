import { Router } from "express";
import { db } from "@workspace/db";
import { customers } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();

router.get("/customers", async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(customers).orderBy(customers.name);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/customers/:id", async (req, res): Promise<void> => {
  try {
    const [row] = await db.select().from(customers).where(eq(customers.id, req.params.id));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/customers", async (req, res): Promise<void> => {
  try {
    const { id, ...body } = req.body;
    const newId = id || `C-${String(Date.now()).slice(-6)}`;
    const [row] = await db.insert(customers).values({ id: newId, ...body }).returning();
    res.status(201).json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/customers/:id", async (req, res): Promise<void> => {
  try {
    const { id, createdAt, updatedAt, ...body } = req.body;
    const [row] = await db.update(customers).set({ ...body, updatedAt: new Date() })
      .where(eq(customers.id, req.params.id)).returning();
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.delete("/customers/:id", async (req, res): Promise<void> => {
  try {
    await db.delete(customers).where(eq(customers.id, req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
