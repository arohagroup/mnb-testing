import { Router } from "express";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { db, pool } from "@workspace/db";
import { payrollEntries } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createFinancePostingEventTransactionally } from "../lib/finance-posting";

const router = Router();

async function postPayrollApproval(row: any) {
  if (row.status !== "Approved") return;
  const { rows } = await pool.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  let mappings: any = {};
  try { mappings = resolveFinanceMappings(rows[0]?.value, row.branch); } catch { mappings = {}; }
  const amount = Number(row.basic_salary ?? 0) + Number(row.allowances ?? 0) + Number(row.overtime ?? 0);
  const deductions = Number(row.deductions ?? 0);
  const social = Number(row.social_insurance ?? 0);
  const lines = deductions === 0 && social === 0 && mappings.payrollExpense && mappings.accountsPayable && Number.isFinite(amount)
    ? [{ accountId: mappings.payrollExpense, debit: amount, credit: 0 }, { accountId: mappings.accountsPayable, debit: 0, credit: amount }]
    : undefined;
  return createFinancePostingEventTransactionally(pool, {
    sourceType: "payroll", sourceId: String(row.id), eventType: "approved",
    sourcePayload: {
      basic_salary: row.basicSalary ?? row.basic_salary,
      allowances: row.allowances,
      overtime: row.overtime,
      deductions: row.deductions,
      social_insurance: row.socialInsurance ?? row.social_insurance,
    },
    lines,
    reason: lines ? undefined : deductions !== 0 || social !== 0
      ? "Payroll deductions or social insurance require explicit liability mappings"
      : "Payroll-expense and accounts-payable mappings are required",
    description: `Payroll ${row.period || row.id}`, date: new Date().toISOString().slice(0, 10), branch: row.branch,
  });
}

router.get("/payroll", async (req, res) => {
  try {
    const rows = await db.select().from(payrollEntries).orderBy(payrollEntries.name);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/payroll", async (req, res) => {
  try {
    const { id, ...body } = req.body;
    const newId = id || `PR-${Date.now()}`;
    const [row] = await db.insert(payrollEntries).values({ id: newId, ...body }).returning();
    await postPayrollApproval(row);
    res.status(201).json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/payroll/:id", async (req, res) => {
  try {
    const [current] = await db.select().from(payrollEntries).where(eq(payrollEntries.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const { id, createdAt, updatedAt, ...body } = req.body;
    const [row] = await db.update(payrollEntries).set({ ...body, updatedAt: new Date() })
      .where(eq(payrollEntries.id, req.params.id)).returning();
    if (row && current.status !== "Approved" && row.status === "Approved") await postPayrollApproval(row);
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.patch("/payroll/:id/status", async (req, res) => {
  try {
    const [current] = await db.select().from(payrollEntries).where(eq(payrollEntries.id, req.params.id));
    if (!current) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [row] = await db.update(payrollEntries).set({ status: req.body.status, updatedAt: new Date() })
      .where(eq(payrollEntries.id, req.params.id)).returning();
    if (row && current.status !== "Approved" && row.status === "Approved") await postPayrollApproval(row);
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
