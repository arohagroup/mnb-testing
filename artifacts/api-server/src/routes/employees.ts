import { Router } from "express";
import { db } from "@workspace/db";
import { employees } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { isSyntheticHrRecord } from "../lib/hr-demo-records";

const router = Router();

router.get("/employees", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, typeof req.query.branch === "string" ? req.query.branch : undefined);
    const rows = await db.select().from(employees)
      .where(scope ? inArray(employees.branch, scope) : undefined)
      .orderBy(employees.fullName);
    res.json(rows.map(row => ({ ...row, isDemo: isSyntheticHrRecord(row) })));
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.get("/employees/:id", async (req, res) => {
  try {
    const [row] = await db.select().from(employees).where(eq(employees.id, req.params.id));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, row.branch);
    res.json({ ...row, isDemo: isSyntheticHrRecord(row) });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.post("/employees", async (req, res) => {
  try {
    const { id, ...body } = req.body;
    assertHrBranchAccess(req.staff!, body.branch);
    const newId = id || `EMP-${String(Date.now()).slice(-6)}`;
    const empId = body.empId || newId;
    const [row] = await db.insert(employees).values({ id: newId, empId, ...body }).returning();
    res.status(201).json({ ...row, isDemo: isSyntheticHrRecord(row) });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.put("/employees/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(employees).where(eq(employees.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    const { id, createdAt, updatedAt, ...body } = req.body;
    if (isSyntheticHrRecord(current) && !isSyntheticHrRecord({ ...current, ...body })) {
      res.status(409).json({ error: "Keep the demo or synthetic label on this employee record." });
      return;
    }
    if (body.branch !== undefined) assertHrBranchAccess(req.staff!, body.branch);
    const [row] = await db.update(employees).set({ ...body, updatedAt: new Date() })
      .where(eq(employees.id, req.params.id)).returning();
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json({ ...row, isDemo: isSyntheticHrRecord(row) });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

router.delete("/employees/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(employees).where(eq(employees.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    assertHrBranchAccess(req.staff!, current.branch);
    await db.delete(employees).where(eq(employees.id, req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(httpStatus(e)).json({ error: e.message });
  }
});

export default router;
