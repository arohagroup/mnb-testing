import { Router } from "express";
import { db } from "@workspace/db";
import { expenses } from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";
import { expenseBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";
import { submitForApproval } from "../lib/approval-links";

const router = Router();

function requestedOutlets(raw: unknown): string[] {
  const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  return [...new Set(
    values
      .flatMap((value) => String(value).split(","))
      .map((value) => value.trim())
      .filter(Boolean),
  )];
}

router.get("/expenses/summary", async (req, res): Promise<void> => {
  try {
    const staff = req.staff;
    const requested = requestedOutlets(req.query.locations);
    const isGlobalStaff = Boolean(
      staff && (staff.branch === "All Branches" || staff.outlets.length === RESTAURANT_OUTLETS.length),
    );
    const requestedAllLocations = requested.length === 0 || requested.includes("all");
    const scopedOutlets = requestedAllLocations
      ? (isGlobalStaff ? [] : staff?.outlets ?? [])
      : requested;

    if (!isGlobalStaff && scopedOutlets.length === 0) {
      res.json({ total: 0, recordCount: 0, outlets: [] });
      return;
    }

    if (!isGlobalStaff && scopedOutlets.some((outlet) => !staff?.outlets.includes(outlet))) {
      res.status(403).json({
        error: "You can only access finance data for your assigned outlets.",
        code: "BRANCH_SCOPE_DENIED",
      });
      return;
    }

    const expenseBranches = expenseBranchesForOutlets(scopedOutlets);
    const [summary] = await db
      .select({
        total: sql<string>`COALESCE(SUM(${expenses.amount}), 0)`,
        recordCount: sql<number>`COUNT(*)`,
      })
      .from(expenses)
      .where(expenseBranches.length > 0 ? inArray(expenses.branch, expenseBranches) : undefined);

    res.json({
      total: Number(summary?.total ?? 0),
      recordCount: Number(summary?.recordCount ?? 0),
      outlets: scopedOutlets,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/expenses", async (req, res) => {
  try {
    const rows = await db.select().from(expenses).orderBy(expenses.date);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/expenses", async (req, res) => {
  try {
    const { id, ...body } = req.body;
    const count = await db.select().from(expenses);
    const newNo = body.no || `EXP-${new Date().getFullYear()}-${String(count.length + 1).padStart(3, "0")}`;
    const newId = id || newNo;
    const [row] = await db.insert(expenses).values({ id: newId, no: newNo, ...body }).returning();
    await submitForApproval({
      type: "Expense",
      sourceType: "expense",
      sourceId: row.id,
      sourceNo: row.no,
      sourcePath: "/finance/expenses",
      submittedById: req.staff!.id,
      submittedBy: req.staff!.name,
      date: row.date,
      amount: Number(row.amount),
      description: `${row.description} — ${row.supplier}`,
    });
    res.status(201).json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/expenses/:id", async (req, res) => {
  try {
    const { id, createdAt, updatedAt, ...body } = req.body;
    const [row] = await db.update(expenses).set({ ...body, updatedAt: new Date() })
      .where(eq(expenses.id, req.params.id)).returning();
    if (!row) return res.status(404).json({ error: "Not found" });
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.delete("/expenses/:id", async (req, res) => {
  try {
    await db.delete(expenses).where(eq(expenses.id, req.params.id));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
