import { rejectTraining } from "../lib/cash-controls";
import { Router } from "express";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { randomUUID } from "node:crypto";
import { db } from "@workspace/db";
import { pool } from "@workspace/db";
import { purchaseOrders, purchaseOrderLines, vendorPayments } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { submitForApproval } from "../lib/approval-links";
import { orderBalances } from "../lib/purchase-credit-policy";
import { allocateInvoicePayment, invoiceBalance } from "../lib/supplier-payables";
import { assertProcurementBranch } from "../lib/procurement-access";
import { supplierPayableReport } from "../lib/supplier-payables";
import { globalPurchaseScope, purchaseBranchAllowed } from "../lib/purchase-workspace";
import { purchaseOrderNet, purchaseOrderVatSummary, resolvePurchaseOrderVatRate } from "../lib/purchase-order-vat";
import { orderErrorStatus, validateOrderContext, validateOrderLines, validateOrderTransition } from "../lib/purchase-order-policy";
import { bindCatalogLines, catalogTransactionClient } from "../lib/inventory-catalog";
import { orderReceiptPosition } from "../lib/p2p-audit";
import { assertUniquePaymentReference } from "../lib/purchase-duplicate-controls";

const router = Router();

router.get("/vendor-payments/options", async (req, res) => {
  try {
    const report = await supplierPayableReport(pool,
      branch => Boolean(req.staff && purchaseBranchAllowed(req.staff, branch)),
      Boolean(req.staff && globalPurchaseScope(req.staff)));
    const banks = (await pool.query("SELECT id,code,name,bank_name FROM bank_accounts")).rows;
    res.json({ ...report, banks });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

function mapVendorPayment(row: any) {
  return {
    ...row,
    vendorId: row.vendor_id ?? row.vendorId,
    vendorName: row.vendor_name ?? row.vendorName,
    poRef: row.po_ref ?? row.poRef,
    amount: Number(row.amount),
    paymentNo: row.no ?? row.paymentNo,
    paymentDate: row.date ?? row.paymentDate,
    purchaseInvoiceId: row.purchase_invoice_id ?? row.purchaseInvoiceId ?? null,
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
  rejectTraining(row.notes, row.reference, row.invoiceNo, row.vendor_name ?? row.vendorName);
  const [{ rows: settings }, { rows: banks }] = await Promise.all([
    client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]),
    client.query(`SELECT * FROM bank_accounts`),
  ]);
  let mappings: any = {};
  const branch = String(row.branch ?? "").trim();
  try { if (branch) mappings = resolveFinanceMappings(settings[0]?.value, branch); } catch { mappings = {}; }
  let paymentAccount: string | undefined;
  if (row.method === "Cash") paymentAccount = mappings.cashOnHand;
  else {
    const matches = banks.filter((candidate: any) => String(candidate.id) === String(row.bank) || String(candidate.code) === String(row.bank) || String(candidate.name) === String(row.bank) || String(candidate.bank_name) === String(row.bank));
    const bank = matches.length === 1 ? matches[0] : undefined;
    paymentAccount = bank ? mappings.bankAccounts?.[bank.id] : undefined;
  }
  const amount = Number(row.amount);
  const apAccount = row.payableAccountId ?? mappings.accountsPayable;
  const lines = paymentAccount && apAccount && Number.isFinite(amount)
    ? [{ accountId: apAccount, debit: amount, credit: 0 }, { accountId: paymentAccount, debit: 0, credit: amount }]
    : undefined;
  return createFinancePostingEvent(client, {
    sourceType: "vendor_payment", sourceId: String(row.id), eventType: "completed",
    sourcePayload: {
      method: row.method, bank: row.bank, amount: row.amount,
      poRef: row.po_ref ?? row.poRef, vendorId: row.vendor_id ?? row.vendorId,
      purchaseInvoiceId: row.purchase_invoice_id, payableAccountId: apAccount, branch: row.branch,
    }, lines,
    reason: lines ? undefined : "Completed vendor payment requires exact Cash or configured bank-account resolution",
       description: `Vendor payment ${row.no || row.id}`, date: row.date, branch,
  });
}

async function updateSettledInvoice(client: any, invoice: any) {
  const payments = (await client.query("SELECT * FROM vendor_payments WHERE purchase_invoice_id=$1", [invoice.id])).rows;
  const credits = (await client.query("SELECT * FROM purchase_returns WHERE source_invoice_id=$1 AND status='Confirmed'", [invoice.id])).rows;
  if (invoiceBalance(invoice, payments, credits).outstanding <= 0.0005) {
    // This is a derived label, not another payment or accounting entry.
    await client.query("UPDATE purchase_entries SET status='Paid' WHERE id=$1", [invoice.id]);
  }
}

// ── Purchase Orders ──────────────────────────────────────────────────────────
router.get("/purchase-orders", async (req, res) => {
  try {
    const orders = await db.select().from(purchaseOrders).orderBy(purchaseOrders.date);
    const lines  = await db.select().from(purchaseOrderLines);
    const { rows: credits } = await pool.query("SELECT * FROM purchase_returns WHERE status='Confirmed'");
    const { rows: payments } = await pool.query("SELECT * FROM vendor_payments WHERE status='Completed'");
    const { rows: receipts } = await pool.query("SELECT * FROM goods_receiving WHERE status='Posted'");
    const result = orders.map(o => ({
      ...o,
      ...purchaseOrderVatSummary(o),
      ...orderReceiptPosition(o, lines.filter(l => l.poId === o.id), receipts),
      ...(() => {
        const b = orderBalances({ ...o, vendor_id: o.vendorId, vendor_name: o.vendorName }, payments, credits);
        const position = orderReceiptPosition(o, lines.filter(l => l.poId === o.id), receipts);
        return { paidAmount: b.paid, creditAmount: b.credit,
          outstandingAmount: position.remainingCommitment, supplierCredit: b.supplierCredit };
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
    if (!order) { res.status(404).json({ error: "Not found" }); return; }
    assertProcurementBranch(req.staff, order.branch);
    const lines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, order.id));
    const receipts = (await pool.query("SELECT * FROM goods_receiving WHERE po_ref=$1 OR po_ref=$2", [order.id, order.no])).rows;
    res.json({ ...order, ...purchaseOrderVatSummary(order), ...orderReceiptPosition(order, lines, receipts), lines });
  } catch (e: any) {
    res.status(orderErrorStatus(e)).json({ error: e.message });
  }
});

router.post("/purchase-orders", async (req, res) => {
  try {
    const { id, lines = [], vatRate: requestedRate, total: _total, estimatedVat: _vat, estimatedGrossTotal: _gross, ...body } = req.body;
    const context = await validateOrderContext(pool, req.staff, body);
    const total = validateOrderLines(lines);
    const vatRate = await resolvePurchaseOrderVatRate(pool, requestedRate);
    const result = await db.transaction(async tx => {
    const catalogLines = await bindCatalogLines(catalogTransactionClient(tx), context.branch, lines);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('purchase_order_number'))`);
    const year = new Date().getFullYear();
    const existing = await tx.select().from(purchaseOrders);
    const next = Math.max(0, ...existing.map(order => Number(order.no.match(new RegExp(`^PO-${year}-(\\d+)$`))?.[1] ?? 0))) + 1;
    const no = body.no || `PO-${year}-${String(next).padStart(3, "0")}`;
    const newId = id || no;
    const [order] = await tx.insert(purchaseOrders).values({
      ...body, ...context, status: "Draft", id: newId, no, date: body.date || new Date().toISOString().slice(0, 10),
      total: String(total), vatRate: String(vatRate),
    }).returning();
    if (lines.length > 0) {
      await tx.insert(purchaseOrderLines).values(
        catalogLines.map((l: any) => ({
          catalogId: l.catalogItemId ?? null,
          poId: newId, item: l.item || l.description, qty: String(l.qty),
          unit: l.unit, unitPrice: String(l.unitPrice), total: String(purchaseOrderNet([l])),
        }))
      );
    }
    const savedLines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, newId));
    return { ...order, ...purchaseOrderVatSummary(order), lines: savedLines };
    });
    res.status(201).json(result);
  } catch (e: any) {
    res.status(orderErrorStatus(e)).json({ error: e.message });
  }
});

router.put("/purchase-orders/:id", async (req, res) => {
  try {
    const { id, lines, createdAt, updatedAt, vatRate: requestedRate, total: _total, estimatedVat: _vat, estimatedGrossTotal: _gross, ...body } = req.body;
    const [current] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id));
    if (!current) { res.status(404).json({ error: "Not found" }); return; }
    assertProcurementBranch(req.staff, current.branch);
    if (current.status !== "Draft") { res.status(409).json({ error: "Only Draft orders can be edited. Finalized orders retain their original details." }); return; }
    const context = await validateOrderContext(pool, req.staff, {
      branch: body.branch ?? current.branch, vendorId: body.vendorId ?? current.vendorId,
    });
    const vatFields = requestedRate === undefined ? {} : { vatRate: String(await resolvePurchaseOrderVatRate(pool, requestedRate)) };
    const totalFields = lines === undefined ? {} : { total: String(validateOrderLines(lines)) };
    const result = await db.transaction(async tx => {
    const reassignedLines = lines === undefined && context.branch !== current.branch
      ? await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, current.id)) : undefined;
    const catalogLines = lines === undefined && !reassignedLines ? undefined
      : await bindCatalogLines(catalogTransactionClient(tx), context.branch, lines ?? reassignedLines);
    const [order] = await tx.update(purchaseOrders)
      .set({ ...body, ...context, status: "Draft", ...vatFields, ...totalFields, updatedAt: new Date() })
      .where(eq(purchaseOrders.id, req.params.id)).returning();
    if (!order) return null;
    if (lines !== undefined) {
      await tx.delete(purchaseOrderLines).where(eq(purchaseOrderLines.poId, req.params.id));
      if (lines.length > 0) {
        await tx.insert(purchaseOrderLines).values(
          catalogLines!.map((l: any) => ({
            catalogId: l.catalogItemId ?? null,
            poId: req.params.id, item: l.item || l.description, qty: String(l.qty),
            unit: l.unit, unitPrice: String(l.unitPrice), total: String(purchaseOrderNet([l])),
          }))
        );
      }
    }
    const savedLines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, req.params.id));
    return { ...order, ...purchaseOrderVatSummary(order), lines: savedLines };
    });
    if (!result) { res.status(404).json({ error: "Not found" }); return; }
    res.json(result);
  } catch (e: any) {
    res.status(orderErrorStatus(e)).json({ error: e.message });
  }
});

router.patch("/purchase-orders/:id/status", async (req, res) => {
  try {
    const [current] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id));
    if (!current) { res.status(404).json({ error: "Not found" }); return; }
    assertProcurementBranch(req.staff, current.branch);
    validateOrderTransition(current.status, req.body.status);
    if (current.status === req.body.status) { res.json(current); return; }
    if (req.body.status === "Pending") {
      const order = current;
      await validateOrderContext(pool, req.staff, order);
      const lines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.poId, order.id));
      if (validateOrderLines(lines) <= 0) { res.status(400).json({ error: "Enter a positive order value before submitting for approval." }); return; }
      await submitForApproval({
        type: "Purchase Order",
        sourceType: "purchase_order",
        sourceId: order.id,
        sourceNo: order.no,
        sourcePath: "/procurement/orders",
        submittedById: req.staff!.id,
        submittedBy: req.staff!.name,
        date: order.date,
        amount: Number(order.total),
        description: `Purchase order for ${order.vendorName}${order.notes ? `: ${order.notes}` : ""}`,
      });
      const [updated] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id));
      res.json(updated); return;
    }
    if (["Approved", "Cancelled"].includes(req.body.status)) {
      res.status(400).json({ error: "Use Approval Workflow to approve or reject this purchase order" }); return;
    }
    const [order] = await db.update(purchaseOrders)
      .set({ status: req.body.status, updatedAt: new Date() })
      .where(eq(purchaseOrders.id, req.params.id)).returning();
    res.json(order);
  } catch (e: any) {
    res.status(orderErrorStatus(e)).json({ error: e.message });
  }
});

// ── Vendor Payments ──────────────────────────────────────────────────────────
router.get("/vendor-payments", async (req, res) => {
  try {
    const all = (await pool.query(`SELECT p.*,i.branch AS invoice_branch,po.branch AS po_branch
      FROM vendor_payments p LEFT JOIN purchase_entries i ON i.id=p.purchase_invoice_id
      LEFT JOIN purchase_orders po ON po.id=p.po_ref OR po.no=p.po_ref ORDER BY p.date DESC`)).rows;
    const rows = all.filter(p => req.staff && (globalPurchaseScope(req.staff)
      || purchaseBranchAllowed(req.staff, p.invoice_branch ?? p.po_branch)));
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
  const invoiceId = body.purchaseInvoiceId;
  const date = String(body.date ?? body.paymentDate ?? new Date().toISOString().slice(0, 10));
  const method = String(body.method ?? "");
  if (!vendorName || !Number.isFinite(amount) || amount <= 0 || !["Cash","Bank Transfer","Cheque"].includes(method) ||
      Math.abs(amount * 1000 - Math.round(amount * 1000)) > 0.000001 ||
      (invoiceId != null && (!Number.isSafeInteger(Number(invoiceId)) || Number(invoiceId) < 1)) ||
      !["Pending", "Processed", "Cleared", "Completed", "Cancelled"].includes(status) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: "Vendor, positive amount, payment method, valid date, and status are required." });
    return;
  }
  if (status === "Completed" && method !== "Cash" && (!body.bank || !String(body.reference ?? "").trim())) {
    res.status(400).json({ error: "Select the paying bank account and enter a payment reference." }); return;
  }
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    await assertUniquePaymentReference(client, { reference: body.reference, vendorName, bank: method === "Cash" ? null : body.bank, method, status });
    let order: any;
    let invoice: any;
    if (invoiceId) {
      invoice = await allocateInvoicePayment(client, { invoiceId, vendorName, amount, currency });
      assertProcurementBranch(req.staff, invoice.branch);
      if (date < invoice.date) throw Object.assign(new Error("Payment date cannot precede the supplier invoice."), { statusCode: 409 });
    }
    if (poRef && !invoice) {
      order = await validatePaymentAllocation(client, {
        poRef, vendorId, vendorName, amount, currency,
      });
    }
    if (status === "Completed") {
      if (!invoice) throw Object.assign(new Error("Select a finalized supplier invoice. PO-only settlements must be reviewed, not guessed."), { statusCode: 409 });
    }
    await client.query("SELECT pg_advisory_xact_lock(6283740292)");
    const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS count FROM vendor_payments`);
    const no = body.no || `VP-${new Date().getFullYear()}-${String(Number(countRows[0]?.count ?? 0) + 1).padStart(3, "0")}`;
    const id = body.id || randomUUID();
    const { rows } = await client.query(
      `INSERT INTO vendor_payments
       (id,no,date,vendor_id,vendor_name,po_ref,amount,method,bank,reference,status,currency,notes,purchase_invoice_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        id, no, date, vendorId, vendorName, order?.id ?? null,
        amount.toFixed(3), method, method === "Cash" ? null : body.bank || null, String(body.reference ?? ""),
        status, currency, String(body.notes ?? ""), invoice?.id ?? null,
      ],
    );
    const row = rows[0];
    if (row.status === "Completed") {
      const posting = await postVendorPayment(client, { ...row, invoiceNo: invoice.no ?? invoice.invoice_no, vendor_name: vendorName, branch: invoice.branch, payableAccountId: invoice.payableAccountId });
      if (posting?.status !== "Posted") throw Object.assign(new Error("Payment accounting could not post. Check the branch cash/bank mapping before completing payment."), { statusCode: 409 });
      await updateSettledInvoice(client, invoice);
    }
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json(mapVendorPayment(row));
  } catch (e: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    res.status(e?.code === "23505" ? 409 : e?.statusCode ?? 500).json({ error: e?.code === "23505" ? "This payment reference has already been recorded. Check the payment list before retrying." : e?.message ?? "Vendor payment could not be recorded." });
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
    const invoiceId = body.purchaseInvoiceId ?? current.purchase_invoice_id;
    let invoice: any;
    if (invoiceId) {
      invoice = await allocateInvoicePayment(client, { invoiceId, vendorName, amount, currency }, String(current.id));
      assertProcurementBranch(req.staff, invoice.branch);
    }
    let order: any;
    if (rawPoRef && !invoice) {
      order = await validatePaymentAllocation(client, {
        poRef: String(rawPoRef), vendorId, vendorName, amount, currency,
      }, String(current.id));
    }
    if (status === "Completed" && !invoice) throw Object.assign(new Error("Select a finalized supplier invoice before completing payment."), { statusCode: 409 });
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "Payment amount must be greater than zero." });
      await client.query("ROLLBACK");
      transactionOpen = false;
      return;
    }
    const date = String(body.date ?? body.paymentDate ?? current.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
      || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 0.000001
      || (invoice && date < invoice.date)) {
      throw Object.assign(new Error("Enter a valid payment date and amount with no more than three decimal places."), { statusCode: 400 });
    }
    const method = String(body.method ?? current.method);
    if (!["Cash","Bank Transfer","Cheque"].includes(method)
      || (status === "Completed" && method !== "Cash"
        && (!(body.bank ?? current.bank) || !String(body.reference ?? current.reference ?? "").trim()))) {
      throw Object.assign(new Error("Select a supported method, bank account and payment reference."), { statusCode: 400 });
    }
    const bank = method === "Cash" ? null : body.bank ?? current.bank;
    await assertUniquePaymentReference(client, {
      reference: body.reference ?? current.reference, vendorName, bank, method, status,
    }, String(current.id));
    const { rows } = await client.query(
      `UPDATE vendor_payments SET
         date=$1,vendor_id=$2,vendor_name=$3,po_ref=$4,amount=$5,method=$6,bank=$7,
         reference=$8,status=$9,currency=$10,notes=$11,updated_at=NOW(),
         purchase_invoice_id=$13
       WHERE id=$12 RETURNING *`,
      [
        date, vendorId, vendorName, invoice ? (rawPoRef || null) : (order?.id ?? null), amount.toFixed(3),
        method, bank,
        body.reference ?? current.reference, status, currency,
        body.notes ?? current.notes, current.id, invoice?.id ?? null,
      ],
    );
    const row = rows[0];
    if (row.status === "Completed") {
      const posting = await postVendorPayment(client, { ...row, invoiceNo: invoice.no ?? invoice.invoice_no, vendor_name: vendorName, branch: invoice.branch, payableAccountId: invoice.payableAccountId });
      if (posting?.status !== "Posted") throw Object.assign(new Error("Payment accounting could not post. Check the branch cash/bank mapping."), { statusCode: 409 });
      await updateSettledInvoice(client, invoice);
    }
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
