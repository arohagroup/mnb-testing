import { Router } from "express";
import { db } from "@workspace/db";
import { vendors } from "@workspace/db";
import { eq } from "drizzle-orm";
import { submitForApproval } from "../lib/approval-links";

const router = Router();

router.get("/vendors", async (req, res) => {
  try {
    const rows = await db.select().from(vendors).orderBy(vendors.name);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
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
