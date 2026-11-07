import { Router } from "express";
import { journalError } from "../lib/journal-errors";
import { pool } from "@workspace/db";
import { assertJournalScope, canApproveJournal } from "../lib/accounting-rules";
import { addApprovalSupplierNames } from "../lib/approval-suppliers";
import {
  APPROVAL_STATUSES,
  decideApproval,
  ensureApprovalLinkSchema,
  submitForApproval,
} from "../lib/approval-links";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

async function init() {
  await ensureApprovalLinkSchema();
  const { rows } = await q(`SELECT COUNT(*) FROM approvals`);
  if (seedDemoData && Number(rows[0].count) === 0) {
    const seeds = [
      { id: "PRQ-001", type: "Purchase Request", submitted_by: "Ahmed Al-Farsi", date: "15 Jun 2026", amount: 1250.000, description: "Weekly produce supply for Juffair branch", status: "Pending" },
      { id: "LEV-012", type: "Leave Request", submitted_by: "Sarah Johnson", date: "14 Jun 2026", amount: null, description: "Annual leave (14 days)", status: "Approved" },
      { id: "EXP-045", type: "Expense", submitted_by: "Mohammed Ali", date: "14 Jun 2026", amount: 12.500, description: "Fuel for delivery van", status: "Pending" },
      { id: "VEN-008", type: "Vendor Creation", submitted_by: "Procurement Team", date: "13 Jun 2026", amount: null, description: "New seafood supplier - Gulf Catch", status: "Approved" },
      { id: "AST-002", type: "Asset Purchase", submitted_by: "IT Dept", date: "12 Jun 2026", amount: 850.000, description: "New POS terminals for Muharraq branch", status: "Returned" },
      { id: "ADJ-023", type: "Stock Adjustment", submitted_by: "Kitchen Manager", date: "12 Jun 2026", amount: null, description: "Spoilage write-off (Tomatoes)", status: "Rejected" },
      { id: "PO-102", type: "Purchase Order", submitted_by: "Finance Dept", date: "11 Jun 2026", amount: 3400.000, description: "Monthly meat supply from Al Zain", status: "Pending" },
      { id: "PRQ-002", type: "Purchase Request", submitted_by: "Fatima Noor", date: "10 Jun 2026", amount: 450.000, description: "Beverage restock for Seef branch", status: "Approved" },
      { id: "LEV-013", type: "Leave Request", submitted_by: "Raj Patel", date: "10 Jun 2026", amount: null, description: "Sick leave (2 days)", status: "Pending" },
      { id: "EXP-046", type: "Expense", submitted_by: "Elena Rodriguez", date: "09 Jun 2026", amount: 45.000, description: "Staff meal during double shift", status: "Approved" },
      { id: "AST-003", type: "Asset Purchase", submitted_by: "Operations", date: "08 Jun 2026", amount: 1200.000, description: "Replacement espresso machine", status: "Pending" },
      { id: "PO-103", type: "Purchase Order", submitted_by: "Finance Dept", date: "07 Jun 2026", amount: 890.500, description: "Packaging materials - Eco Pack", status: "Approved" },
      { id: "ADJ-024", type: "Stock Adjustment", submitted_by: "Warehouse Mgr", date: "07 Jun 2026", amount: null, description: "Inventory count reconciliation", status: "Approved" },
      { id: "VEN-009", type: "Vendor Creation", submitted_by: "Procurement Team", date: "06 Jun 2026", amount: null, description: "New bakery supplier - Manama Breads", status: "Returned" },
      { id: "LEV-014", type: "Leave Request", submitted_by: "Omar Hassan", date: "05 Jun 2026", amount: null, description: "Emergency family leave", status: "Approved" },
      { id: "PRQ-003", type: "Purchase Request", submitted_by: "Ahmed Al-Farsi", date: "04 Jun 2026", amount: 210.000, description: "Specialty spices for new menu", status: "Rejected" },
      { id: "EXP-047", type: "Expense", submitted_by: "Mohammed Ali", date: "04 Jun 2026", amount: 8.000, description: "Parking fees", status: "Approved" },
      { id: "PO-104", type: "Purchase Order", submitted_by: "Finance Dept", date: "03 Jun 2026", amount: 1550.000, description: "Dairy products quarterly contract", status: "Pending" },
      { id: "AST-004", type: "Asset Purchase", submitted_by: "HR Dept", date: "02 Jun 2026", amount: 300.000, description: "Office chairs for admin staff", status: "Pending" },
      { id: "ADJ-025", type: "Stock Adjustment", submitted_by: "Kitchen Manager", date: "01 Jun 2026", amount: null, description: "Recipe yield adjustment (Rice)", status: "Approved" },
    ];
    for (const s of seeds) {
      await q(
        `INSERT INTO approvals (id,type,submitted_by,date,amount,description,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [s.id, s.type, s.submitted_by, s.date, s.amount ?? null, s.description, s.status]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(() => undefined);

function mapRow(r: any) {
  return {
    id: r.id, type: r.type, submittedBy: r.submitted_by,
    date: r.date, amount: r.amount !== null ? Number(r.amount) : null,
    description: r.description, status: r.status, comment: r.comment ?? "",
    sourceType: r.source_type ?? null, sourceId: r.source_id ?? null,
    sourceNo: r.source_no ?? null, sourcePath: r.source_path ?? null,
    supplierName: r.supplier_name ?? null,
    decidedBy: r.decided_by ?? null, decidedAt: r.decided_at ?? null,
  };
}

router.get("/approvals", async (req, res) => {
  try {
    await ensureApprovalLinkSchema();
    const { status, type } = req.query as any;
    let sql = `SELECT * FROM approvals`;
    const params: any[] = [];
    const conditions: string[] = [];
    if (status) { conditions.push(`status = $${params.length + 1}`); params.push(status); }
    if (type)   { conditions.push(`type = $${params.length + 1}`); params.push(type); }
    if (conditions.length) sql += ` WHERE ${conditions.join(" AND ")}`;
    sql += ` ORDER BY created_at DESC`;
    const { rows } = await q(sql, params);
    res.json((await addApprovalSupplierNames(pool, rows)).map(mapRow));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/approvals/:id/status", async (req, res) => {
  try {
    const approval = await q("SELECT * FROM approvals WHERE id=$1", [req.params.id]);
    if (["opening_balance", "opening_balance_settlement"].includes(approval.rows[0]?.source_type)) {
      if (!canApproveJournal(req.staff)) { res.status(403).json({ error: "Opening balances require Accounts & Finance approval access" }); return; }
      const sourceId = approval.rows[0].source_id;
      const source = approval.rows[0].source_type === "opening_balance"
        ? await q("SELECT branch FROM opening_balance_batches WHERE id=$1", [sourceId])
        : await q(`SELECT b.branch FROM opening_balance_settlements s JOIN opening_balance_lines l ON l.id=s.line_id
          JOIN opening_balance_batches b ON b.id=l.batch_id WHERE s.id=$1`, [sourceId]);
      if (!source.rows[0]) { res.status(404).json({ error: "Opening-balance source not found" }); return; }
      assertJournalScope(req.staff, source.rows[0]);
    }
    if (approval.rows[0]?.source_type === "journal_entry") {
       if (!canApproveJournal(req.staff)) { res.status(403).json({ error: "Journal decisions require Accounts & Finance access" }); return; }
      const journal = await q("SELECT * FROM journal_entries WHERE id=$1", [approval.rows[0].source_id]);
       if (!journal.rows[0]) { res.status(404).json({ error: "Journal not found" }); return; }
       res.locals.journalId = journal.rows[0].id;
      assertJournalScope(req.staff, journal.rows[0]);
    }
    if (approval.rows[0]?.source_type === "petty_cash_voucher") {
      if (!canApproveJournal(req.staff)) {
        res.status(403).json({ error: "Petty-cash voucher decisions require Accounts & Finance access" });
        return;
      }
      const voucher = await q("SELECT * FROM petty_cash_vouchers WHERE id=$1", [approval.rows[0].source_id]);
      if (!voucher.rows[0]) { res.status(404).json({ error: "Petty-cash voucher not found" }); return; }
      assertJournalScope(req.staff, voucher.rows[0]);
    }
    if (approval.rows[0]?.source_type === "cashier_adjustment") {
      if (!canApproveJournal(req.staff)) {
        res.status(403).json({ error: "Cashier adjustment decisions require Accounts & Finance access" });
        return;
      }
      const adjustment = await q("SELECT * FROM cashier_adjustments WHERE id=$1", [approval.rows[0].source_id]);
      if (!adjustment.rows[0]) { res.status(404).json({ error: "Cashier adjustment not found" }); return; }
      assertJournalScope(req.staff, adjustment.rows[0]);
    }
    if (approval.rows[0]?.source_type === "employee_change") {
      res.status(409).json({ error: "Review employee changes in HR → Employees, where outlet access and submitter separation are checked." });
      return;
    }
    if (approval.rows[0]?.source_type === "wastage") {
      if (!canApproveJournal(req.staff)) {
        res.status(403).json({ error: "Wastage decisions post inventory and accounts and require Accounts & Finance approval access." });
        return;
      }
      const source = await q("SELECT * FROM wastage WHERE id::text=$1", [approval.rows[0].source_id]);
      if (!source.rows[0]) { res.status(404).json({ error: "Wastage record not found" }); return; }
      assertJournalScope(req.staff, source.rows[0]);
    }
    const { status, comment } = req.body;
    if (!APPROVAL_STATUSES.includes(status)) {
      res.status(400).json({ error: "Invalid approval status" }); return;
    }
    if (status === "Pending") {
      res.status(400).json({ error: "Use the source module to resubmit a returned or rejected request" }); return;
    }
    const row = await decideApproval(
      req.params.id,
      status,
      comment ?? "",
      { id: req.staff!.id, name: req.staff!.name, canApproveOwnJournal: canApproveJournal(req.staff) },
    );
    res.json(mapRow((await addApprovalSupplierNames(pool, [row]))[0]));
  } catch (e: any) {
    journalError(req, res, e);
  }
});

router.post("/approvals/:id/resubmit", async (req, res) => {
  try {
    await ensureApprovalLinkSchema();
    const { rows } = await q(`SELECT * FROM approvals WHERE id=$1`, [req.params.id]);
    const approval = rows[0];
    if (!approval) { res.status(404).json({ error: "Not found" }); return; }
    if (["opening_balance", "opening_balance_settlement"].includes(approval.source_type)) {
      res.status(409).json({ error: "Review and submit opening balances from Settings → Opening Balances." }); return;
    }
    if (approval.source_type === "journal_entry") { res.status(409).json({ error: "Resubmit journals from Journal Entries after return to Draft" }); return; }
    if (approval.source_type === "petty_cash_voucher") {
      res.status(409).json({ error: "Petty-cash approvals are immutable. Create a corrected voucher instead of resubmitting the same details." });
      return;
    }
    if (approval.source_type === "cashier_adjustment") {
      res.status(409).json({ error: "Resubmit cashier adjustments from the Cashier Adjustments page after editing the returned record." });
      return;
    }
    if (approval.source_type === "employee_change") {
      res.status(409).json({ error: "Edit and resubmit employee changes from HR → Employees." });
      return;
    }
    if (!approval.source_type || !approval.source_id) {
      res.status(400).json({ error: "Legacy approval records cannot be resubmitted" }); return;
    }
    if (!["Returned", "Rejected"].includes(approval.status)) {
      res.status(409).json({ error: "Only returned or rejected requests can be resubmitted" }); return;
    }
    if (approval.source_type === "wastage") {
      const source = await q("SELECT * FROM wastage WHERE id::text=$1", [approval.source_id]);
      if (!source.rows[0]) { res.status(404).json({ error: "Wastage record not found" }); return; }
      assertJournalScope(req.staff, source.rows[0]);
    }
    const updated = await submitForApproval({
      type: approval.type,
      sourceType: approval.source_type,
      sourceId: approval.source_id,
      sourceNo: approval.source_no,
      sourcePath: approval.source_path,
      submittedById: req.staff!.id,
      submittedBy: req.staff!.name,
      date: new Date().toISOString().slice(0, 10),
      amount: approval.amount === null ? null : Number(approval.amount),
      description: approval.description,
    });
    res.json(mapRow((await addApprovalSupplierNames(pool, [updated]))[0]));
  } catch (e: any) {
    res.status(e.statusCode ?? 500).json({ error: e.message });
  }
});

export default router;
