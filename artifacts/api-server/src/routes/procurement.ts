import { Router } from "express";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { randomUUID } from "node:crypto";
import { db } from "@workspace/db";
import { pool } from "@workspace/db";
import { purchaseOrders, purchaseOrderLines, vendorPayments } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { submitForApproval } from "../lib/approval-links";
import { orderBalances } from "../lib/purchase-credit-policy";

const router = Router();

function mapVendorPayment(row: any) {
  return {
    ...row,
    vendorId: row.vendor_id ?? row.vendorId,
    vendorName: row.vendor_name ?? row.vendorName,
    poRef: row.po_ref ?? row.poRef,
    amount: Number(row.amount),
    paymentNo: row.no ?? row.paymentNo,
    paymentDate: row.date ?? row.paymentDate,
  };
}

async function validatePaymentAllocation(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  payment: { poRef?: string; vendorId?: string | null; vendorName: string; amount: number; currency: string },
  excludePaymentId?: string,
) {
  if (payment.currency !== "BHD") throw Object.assign(new Error("Completed vendor payments must use BHD for PO allocation."), { statusCode: 400 });
  if (!payment.poRef) throw Object.assign(new Error("Select a received purchase order before completing this payment."), { statusCode: 400 });
  const { rows: orders } = await client.query(
    `SELECT * FROM purchase_orders WHERE id=$1 OR no=$1 FOR UPDATE`,
    [payment.poRef],
  );
  const order = orders[0];
  if (!order) throw Object.assign(new Error("The selected purchase order was not found."), { statusCode: 404 });
  if (order.status !== "Received") throw Object.assign(new Error("Payments can only be allocated to received purchase orders."), { statusCode: 409 });
  const vendorMatches = payment.vendorId && order.vendor_id
    ? String(payment.vendorId) === String(order.vendor_id)
    : String(payment.vendorName).trim().toLowerCase() === String(order.vendor_name).trim().toLowerCase();
  if (!vendorMatches) throw Object.assign(new Error("The purchase order belongs to a different vendor."), { statusCode: 409 });

  const { rows: allocatedRows } = await client.query(
    `SELECT *
     FROM vendor_payments
     WHERE status='Completed' AND currency='BHD'
       AND (po_ref=$1 OR po_ref=$2)
       AND ($3::text IS NULL OR id<>$3)`,
    [order.id, order.no, excludePaymentId ?? null],
  );
  const { rows: creditRows } = await client.query(
    `SELECT * FROM purchase_returns WHERE purchase_order_id=$1 AND status='Confirmed'`, [order.id],
  );
  const outstanding = orderBalances(order, allocatedRows, creditRows).outstanding;
  if (payment.amount > outstanding + 0.0005) {
    throw Object.assign(new Error(`Payment exceeds this purchase order's remaining balance of BHD ${outstanding.toFixed(3)}.`), { statusCode: 409 });
  }
  return order;
}

async function postVendorPayment(client: any, row: any) {
  if (row.status !== "Completed") return;
  const [{ rows: settings }, { rows: banks }] = await Promise.all([
    client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]),
    client.query(`SELECT * FROM bank_accounts`),
  ]);
  let mappings: any = {};
  try { mappings = resolveFinanceMappings(settings[0]?.value, row.branch ?? "Head Office"); } catch { mappings = {}; }
  let paymentAccount: string | undefined;
  if (row.method === "Cash") paymentAccount = mappings.cashOnHand;
  else {
    const bank = banks.find((candidate: any) => String(candidate.code) === String(row.bank) || String(candidate.name) === String(row.bank) || String(candidate.bank_name) === String(row.bank));
    paymentAccount = bank ? mappings.bankAccounts?.[bank.id] : undefined;
  }
  const amount = Number(row.amount);
  const lines = paymentAccount && mappings.accountsPayable && Number.isFinite(amount)
    ? [{ accountId: mappings.accountsPayable, debit: amount, credit: 0 }, { accountId: paymentAccount, debit: 0, credit: amount }]
    : undefined;
  return createFinancePostingEvent(client, {
    sourceType: "vendor_payment", sourceId: String(row.id), eventType: "completed",
    sourcePayload: {
      method: row.method, bank: row.bank, amount: row.amount,
      poRef: row.po_ref ?? row.poRef, vendorId: row.vendor_id ?? row.vendorId,
    }, lines,
    reason: lines ? undefined : "Completed vendor payment requires exact Cash or configured bank-account resolution",
    description: `Vendor payment ${row.no || row.id}`, date: row.date,
  });
}

// ── Purchase Orders ──────────────────────────────────────────────────────────
router.get("/purchase-orders", async (req, res) => {
  try {
    const orders = await db.select().from(purchaseOrders).orderBy(purchaseOrders.date);
    const lines  = await db.select().from(purchaseOrderLines);
    const { rows: credits } = await pool.query("SELECT * FROM purchase_returns WHERE status='Confirmed'");
    const { rows: payments } = await pool.query("SELECT * FROM vendor_payments WHERE status='Completed'");
    const result = orders.map(o => ({
      ...o,
      ...(() => {
        const b = orderBalances({ ...o, vendor_id: o.vendorId, vendor_name: o.vendorName }, payments, credits);
        return { paidAmount: b.paid, creditAmount: b.credit, outstandingAmount: o.status === "Received" ? b.outstanding : 0, supplierCredit: b.supplierCredit };
      })(),
      lines: lines.filter(l => l.poId === o.id),
    }));
    res.json(result);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/purchase-orders/:id", async (req, res) => {
  try {
    const [order] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id));
    if (!order) return res.status(404).json({ error: "Not found" });
    const lines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, order.id));
    res.json({ ...order, lines });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/purchase-orders", async (req, res) => {
  try {
    const { id, lines = [], ...body } = req.body;
    const count = await db.select().from(purchaseOrders);
    const no = body.no || `PO-${new Date().getFullYear()}-${String(count.length + 1).padStart(3, "0")}`;
    const newId = id || no;
    const total = lines.reduce((s: number, l: any) => s + l.qty * l.unitPrice, 0);
    const [order] = await db.insert(purchaseOrders).values({ id: newId, no, ...body, total: String(total) }).returning();
    if (lines.length > 0) {
      await db.insert(purchaseOrderLines).values(
        lines.map((l: any) => ({
          poId: newId, item: l.item || l.description, qty: String(l.qty),
          unit: l.unit, unitPrice: String(l.unitPrice), total: String(l.qty * l.unitPrice),
        }))
      );
    }
    const savedLines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, newId));
    res.status(201).json({ ...order, lines: savedLines });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/purchase-orders/:id", async (req, res) => {
  try {
    const { id, lines, createdAt, updatedAt, ...body } = req.body;
    const [order] = await db.update(purchaseOrders)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(purchaseOrders.id, req.params.id)).returning();
    if (!order) return res.status(404).json({ error: "Not found" });
    if (lines) {
      await db.delete(purchaseOrderLines).where(eq(purchaseOrderLines.poId, req.params.id));
      if (lines.length > 0) {
        await db.insert(purchaseOrderLines).values(
          lines.map((l: any) => ({
            poId: req.params.id, item: l.item || l.description, qty: String(l.qty),
            unit: l.unit, unitPrice: String(l.unitPrice), total: String(l.qty * l.unitPrice),
          }))
        );
      }
    }
    const savedLines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, req.params.id));
    res.json({ ...order, lines: savedLines });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.patch("/purchase-orders/:id/status", async (req, res) => {
  try {
    if (req.body.status === "Pending") {
      const [order] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id));
      if (!order) return res.status(404).json({ error: "Not found" });
      await submitForApproval({
        type: "Purchase Order",
        sourceType: "purchase_order",
        sourceId: order.id,
        sourceNo: order.no,
        sourcePath: "/procurement/purchase-orders",
        submittedById: req.staff!.id,
        submittedBy: req.staff!.name,
        date: order.date,
        amount: Number(order.total),
        description: `Purchase order for ${order.vendorName}${order.notes ? `: ${order.notes}` : ""}`,
      });
      const [updated] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id));
      return res.json(updated);
    }
    if (["Approved", "Cancelled"].includes(req.body.status)) {
      return res.status(400).json({ error: "Use Approval Workflow to approve or reject this purchase order" });
    }
    const [order] = await db.update(purchaseOrders)
      .set({ status: req.body.status, updatedAt: new Date() })
      .where(eq(purchaseOrders.id, req.params.id)).returning();
    res.json(order);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ── Vendor Payments ──────────────────────────────────────────────────────────
router.get("/vendor-payments", async (req, res) => {
  try {
    const rows = await db.select().from(vendorPayments).orderBy(vendorPayments.date);
    res.json(rows.map(mapVendorPayment));
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/vendor-payments", async (req, res) => {
  const body = req.body ?? {};
  const amount = Number(body.amount);
  const status = String(body.status ?? "Pending");
  const currency = String(body.currency ?? "BHD");
  const vendorId = body.vendorId ? String(body.vendorId) : null;
  const vendorName = String(body.vendorName ?? body.vendor ?? "").trim();
  const poRef = String(body.poRef ?? body.poNumber ?? "").trim();
  const date = String(body.date ?? body.paymentDate ?? new Date().toISOString().slice(0, 10));
  const method = String(body.method ?? "");
  if (!vendorName || !Number.isFinite(amount) || amount <= 0 || !method ||
      !["Pending", "Processed", "Cleared", "Completed", "Cancelled"].includes(status) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: "Vendor, positive amount, payment method, valid date, and status are required." });
    return;
  }
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    let order: any;
    if (poRef) {
      order = await validatePaymentAllocation(client, {
        poRef, vendorId, vendorName, amount, currency,
      });
    }
    if (status === "Completed") {
      if (!order) {
        order = await validatePaymentAllocation(client, {
          poRef, vendorId, vendorName, amount, currency,
        });
      }
    }
    await client.query("SELECT pg_advisory_xact_lock(6283740292)");
    const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS count FROM vendor_payments`);
    const no = body.no || `VP-${new Date().getFullYear()}-${String(Number(countRows[0]?.count ?? 0) + 1).padStart(3, "0")}`;
    const id = body.id || randomUUID();
    const { rows } = await client.query(
      `INSERT INTO vendor_payments
       (id,no,date,vendor_id,vendor_name,po_ref,amount,method,bank,reference,status,currency,notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        id, no, date, vendorId, vendorName, order?.id ?? null,
        amount.toFixed(3), method, body.bank || null, String(body.reference ?? ""),
        status, currency, String(body.notes ?? ""),
      ],
    );
    const row = rows[0];
    if (row.status === "Completed") await postVendorPayment(client, row);
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json(mapVendorPayment(row));
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e?.statusCode ?? 500).json({ error: e?.message ?? "Vendor payment could not be recorded." });
  } finally {
    client.release();
  }
});

router.put("/vendor-payments/:id", async (req, res) => {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const { rows: currentRows } = await client.query(
      `SELECT * FROM vendor_payments WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    const current = currentRows[0];
    if (!current) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(404).json({ error: "Not found" });
      return;
    }
    const body = req.body ?? {};
    if (current.status === "Completed") {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(409).json({ error: "Completed vendor payments are immutable." });
      return;
    }
    const status = String(body.status ?? current.status);
    if (!["Pending", "Processed", "Cleared", "Completed", "Cancelled"].includes(status)) {
      res.status(400).json({ error: "Invalid vendor payment status." });
      await client.query("ROLLBACK");
      transactionOpen = false;
      return;
    }
    const vendorId = body.vendorId ?? current.vendor_id;
    const vendorName = String(body.vendorName ?? current.vendor_name).trim();
    const amount = Number(body.amount ?? current.amount);
    const currency = String(body.currency ?? current.currency ?? "BHD");
    const rawPoRef = body.poRef ?? body.poNumber ?? current.po_ref ?? "";
    let order: any;
    if (rawPoRef) {
      order = await validatePaymentAllocation(client, {
        poRef: String(rawPoRef), vendorId, vendorName, amount, currency,
      }, String(current.id));
    }
    if (status === "Completed" && !order) {
      order = await validatePaymentAllocation(client, {
        poRef: String(rawPoRef), vendorId, vendorName, amount, currency,
      }, String(current.id));
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "Payment amount must be greater than zero." });
      await client.query("ROLLBACK");
      transactionOpen = false;
      return;
    }
    const date = String(body.date ?? body.paymentDate ?? current.date);
    const { rows } = await client.query(
      `UPDATE vendor_payments SET
         date=$1,vendor_id=$2,vendor_name=$3,po_ref=$4,amount=$5,method=$6,bank=$7,
         reference=$8,status=$9,currency=$10,notes=$11,updated_at=NOW()
       WHERE id=$12 RETURNING *`,
      [
        date, vendorId, vendorName, order?.id ?? null, amount.toFixed(3),
        body.method ?? current.method, body.bank ?? current.bank,
        body.reference ?? current.reference, status, currency,
        body.notes ?? current.notes, current.id,
      ],
    );
    const row = rows[0];
    if (row.status === "Completed") await postVendorPayment(client, row);
    await client.query("COMMIT");
    transactionOpen = false;
    res.json(mapVendorPayment(row));
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e?.statusCode ?? 500).json({ error: e?.message ?? "Vendor payment could not be updated." });
  } finally {
    client.release();
  }
});

export default router;
