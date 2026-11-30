import { Router } from "express";
import { pool } from "@workspace/db";
import { CreateGoodsReceiptBody, CreateGoodsReceiptReturnBody, UpdateGoodsReceiptLinesBody } from "@workspace/api-zod";
import { submitForApproval } from "../lib/approval-links";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { postInventoryMovement } from "../lib/inventory-posting";
import { GRNI_FLOW, buildGrniReceiptLines, buildGrniReturnLines, receiptAccountingSnapshot } from "../lib/grni-accounting";
import { assertProcurementBranch } from "../lib/procurement-access";
import { isGroup } from "../lib/accounting-rules";
import vendorInvoiceWorkflowRouter from "./vendor-invoice-workflow";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";
import { bindCatalogLines, validateReceiptOrder } from "../lib/inventory-catalog";
import { invoicePaymentStatus } from "../lib/p2p-audit";
import { updateOrderReceiptStatus } from "../lib/p2p-audit";

const router = Router();

function camelize(obj: any): any {
  if (Array.isArray(obj)) return obj.map(camelize);
  if (obj !== null && typeof obj === "object" && !(obj instanceof Date)) {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [
        k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
        camelize(v),
      ])
    );
  }
  return obj;
}

async function loadChartAccountOptions(branch?: string) {
  const branchClause = branch
    ? `WHERE (
         a.branch IS NULL
         OR BTRIM(a.branch) = ''
         OR LOWER(BTRIM(a.branch)) = 'all branches'
         OR LOWER(BTRIM(a.branch)) = LOWER(BTRIM($1))
       )`
    : "";
  const { rows } = await pool.query(
    `SELECT a.id, a.code, a.name, a.type, a.status, a.branch,
            (COALESCE(a.is_group_account, false) OR EXISTS (
              SELECT 1 FROM accounts child WHERE child.parent_id = a.id
            )) AS is_group_account
     FROM accounts a
     ${branchClause}
     ORDER BY a.code, a.name`,
    branch ? [branch] : [],
  );
  return camelize(rows);
}

const receiptAccountTypes = new Set(["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"]);

async function validateReceiptAccount(client: any, accountId: string, branch: string) {
  const { rows: accounts } = await client.query("SELECT * FROM accounts");
  const account = accounts.find((candidate: any) => String(candidate.id) === accountId);
  const fail = (message: string): never => {
    throw Object.assign(new Error(message), { statusCode: 400 });
  };
  if (!account || account.status !== "Active") {
    fail("Choose an active receipt account from Chart of Accounts.");
  }
  if (isGroup(account, accounts)) {
    fail("Choose a posting-level account, not a group account.");
  }
  if (!receiptAccountTypes.has(account.type)) {
    fail("The receipt account must be an asset, inventory/cost, or expense account.");
  }
  const accountBranch = String(account.branch ?? "").trim().toLowerCase();
  const receiptBranch = String(branch ?? "").trim().toLowerCase();
  if (accountBranch && accountBranch !== "all branches" && accountBranch !== receiptBranch) {
    fail(`Choose an account assigned to ${branch} or All Branches.`);
  }
  return account;
}

// ─── Purchase Entries ───────────────────────────────────────────────────────

router.get("/purchase-entries/account-options", async (_req, res) => {
  try {
    res.json(await loadChartAccountOptions());
  } catch {
    res.status(500).json({ error: "Failed to load chart of accounts." });
  }
});

router.get("/purchase-entries", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT p.*, g.no AS goods_receipt_no, f.status AS finance_status, f.reason AS finance_reason,
       j.status AS journal_status,
       COALESCE((SELECT SUM(v.amount) FROM vendor_payments v WHERE v.purchase_invoice_id=p.id
         AND v.status='Completed' AND COALESCE(v.currency,'BHD')='BHD'),0) AS paid_amount,
       COALESCE((SELECT SUM(c.total) FROM purchase_returns c WHERE c.source_invoice_id=p.id
         AND c.status='Confirmed'),0) AS credit_amount
     FROM purchase_entries p LEFT JOIN goods_receiving g ON g.id=p.goods_receipt_id
     LEFT JOIN finance_posting_events f ON f.source_type='purchase_entry' AND f.source_id=p.id::text AND f.event_type='received'
     LEFT JOIN journal_entries j ON j.id=f.journal_id
     ORDER BY p.date DESC,p.id DESC`
  );
  res.json(camelize(rows.map(row => ({
    ...row, payment_status: invoicePaymentStatus(row, Number(row.paid_amount), Number(row.credit_amount),
      row.finance_status === "Posted" && row.journal_status === "Posted"),
  }))));
});

router.use(vendorInvoiceWorkflowRouter);

// ─── Goods Receiving Notes ──────────────────────────────────────────────────

router.get("/goods-receiving/account-options", async (req, res) => {
  const branch = typeof req.query.branch === "string" ? req.query.branch.trim() : "";
  try {
    res.json(await loadChartAccountOptions(branch || undefined));
  } catch {
    res.status(500).json({ error: "Failed to load chart of accounts." });
  }
});

router.get("/goods-receiving", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT g.*, f.status AS finance_status, f.reason AS finance_reason,
       inventory.inventory_status, inventory.inventory_reason
     FROM goods_receiving g LEFT JOIN finance_posting_events f
       ON f.source_type='goods_receiving' AND f.source_id=g.id::text AND f.event_type='posted'
     LEFT JOIN LATERAL (
       SELECT
         CASE
           WHEN COUNT(*) = 0 THEN 'NotPosted'
           WHEN bool_and(i.status='Posted') THEN 'Posted'
           ELSE 'NeedsReview'
         END AS inventory_status,
         string_agg(DISTINCT NULLIF(i.reason, ''), '; ')
           FILTER (WHERE i.status='NeedsReview') AS inventory_reason
       FROM inventory_transactions i
       WHERE i.source_type='goods_receiving'
         AND i.source_id=g.id::text
         AND i.event_type='posted'
     ) inventory ON TRUE
     ORDER BY g.date DESC,g.id DESC`
  );
  res.json(camelize(rows));
});

async function postGoodsReceipt(client: any, row: any, staff: any) {
  if (!row.grni_flow) {
    throw Object.assign(new Error("This legacy receipt cannot be automatically posted into the new accounting flow. Review it separately; no historical postings were changed."), { statusCode: 409 });
  }
  await validateReceiptOrder(client, row);
  const sourcePayload = receiptAccountingSnapshot(row);
  if (sourcePayload.valuationError) {
    throw Object.assign(new Error(`Cannot post this GRN: ${sourcePayload.valuationError}`), { statusCode: 400 });
  }
  const proposal = await buildGrniReceiptLines(client, sourcePayload);
  const financePosting = await createFinancePostingEvent(client, {
    sourceType: "goods_receiving", sourceId: String(row.id), eventType: "posted",
    sourcePayload, ...proposal, branch: row.branch, createdBy: staff?.name,
    description: `Goods receiving ${row.no}`, date: row.date,
  }, { id: staff?.id ?? "system", name: staff?.name ?? "Finance automation" });
  if (financePosting.status !== "Posted") {
    throw Object.assign(new Error(`Receipt accounting could not post: ${financePosting.reason ?? "check the receipt account and branch GRNI mapping"}. No stock or finance changes were saved.`), { statusCode: 409 });
  }

  const receiptLines = Array.isArray(row.lines)
    ? row.lines
    : typeof row.lines === "string"
      ? JSON.parse(row.lines)
      : [];
  const inventoryPosting = await postInventoryMovement(client, {
    sourceType: "goods_receiving", sourceId: String(row.id), eventType: "posted",
    branch: row.branch, createdBy: staff?.name,
    requireAllLinesPosted: true,
    lines: receiptLines.map((line: any, sourceLineIndex: number) => ({
      itemName: String(line.item ?? ""), quantity: Number(line.receivedQty ?? line.received_qty ?? 0),
      catalogItemId: line.catalogItemId,
      unit: line.unit, unitCost: Number(line.unitCost ?? line.unit_cost ?? 0),
      sourceLineIndex,
      ...(line.stockUnitConversion ? {
        unitConversionFactor: Number(line.stockUnitConversion.factor),
        unitConversionSourceUnit: String(line.stockUnitConversion.sourceUnit ?? line.unit ?? ""),
        unitConversionInventoryUnit: String(line.stockUnitConversion.inventoryUnit ?? ""),
        unitConversionMappingId: String(line.stockUnitConversion.mappingId ?? ""),
      } : {}),
    })).filter((line: any) => line.itemName && Number.isFinite(line.quantity) && line.quantity > 0),
  });
  const inventoryStatus = inventoryPosting.length > 0 && inventoryPosting.every((event: any) => event.status === "Posted")
    ? "Posted"
    : "NeedsReview";
  const inventoryReason = inventoryPosting
    .filter((event: any) => event.status !== "Posted" && event.reason)
    .map((event: any) => String(event.reason))
    .join("; ") || null;
  if (inventoryStatus !== "Posted") {
    throw Object.assign(new Error(`Receipt stock could not post: ${inventoryReason ?? "add positive received quantities and check branch items/units"}. No stock or finance changes were saved.`), { statusCode: 409 });
  }
  const savedLines = receiptLines.map((line: any) => ({ ...line }));
  for (const event of inventoryPosting as any[]) {
    const sourceLineIndex = Number(event.sourceLineIndex);
    if (event.status === "Posted" && event.stockUnitConversion &&
        Number.isInteger(sourceLineIndex) && sourceLineIndex >= 0 && sourceLineIndex < savedLines.length) {
      savedLines[sourceLineIndex] = { ...savedLines[sourceLineIndex], stockUnitConversion: event.stockUnitConversion };
    }
  }
  await client.query(
    "UPDATE goods_receiving SET lines=$1::jsonb WHERE id=$2",
    [JSON.stringify(savedLines), row.id],
  );
  await updateOrderReceiptStatus(client, row);
  return { financePosting, inventoryPosting, inventoryStatus, inventoryReason };
}

router.post("/goods-receiving", async (req, res) => {
  const parsed = CreateGoodsReceiptBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Vendor, branch, receipt account and valid receipt lines are required." });
    return;
  }
  const { vendor, branch, poRef, date, remarks, lines, accountId, postImmediately = false } = parsed.data;
  try { assertProcurementBranch(req.staff, branch); }
  catch (e: any) { res.status(e.statusCode).json({ error: e.message }); return; }
  const client = await pool.connect();
  const db = client;
  try {
    await client.query("BEGIN");
    await validateReceiptOrder(db, { poRef, branch, vendor, lines });
    const boundLines = await bindCatalogLines(db, branch, lines);
    await validateReceiptAccount(db, accountId, branch);
    const { rows: approvedVendors } = await db.query(
      "SELECT id FROM vendors WHERE name=$1 AND status='Active' LIMIT 1",
      [vendor],
    );
    if (!approvedVendors.length) {
      throw Object.assign(new Error("Choose an approved, active supplier before creating a GRN."), { statusCode: 400 });
    }
    const { rows: vatRows } = await db.query("SELECT data FROM tax_settings WHERE section=$1", ["vat"]);
    const storedVat = vatRows[0]?.data;
    const vatSettings = typeof storedVat === "string" ? JSON.parse(storedVat) : storedVat;
    if (!vatSettings || typeof vatSettings.vatRegistered !== "boolean") {
      throw Object.assign(new Error("Configure VAT registration settings before creating a GRN."), { statusCode: 503 });
    }
    const configuredRate = vatSettings.vatRegistered ? Number(vatSettings.vatRate) : 0;
    let inheritedRate: number | null = null;
    if (parsed.data.vatRate === undefined && poRef) {
      const { rows: orders } = await db.query("SELECT vat_rate FROM purchase_orders WHERE no=$1", [poRef]);
      if (orders[0]?.vat_rate !== null && orders[0]?.vat_rate !== undefined) inheritedRate = Number(orders[0].vat_rate);
    }
    const vatRate = parsed.data.vatRate === undefined ? (inheritedRate ?? configuredRate) : Number(parsed.data.vatRate);
    if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 1000 ||
        (vatSettings.vatRegistered && (!Number.isFinite(configuredRate) || configuredRate < 0 || configuredRate > 1000)) ||
        (!vatSettings.vatRegistered && vatRate !== 0)) {
      throw Object.assign(new Error("Choose a valid VAT rate for the saved VAT registration settings."), { statusCode: 400 });
    }

    const { rows: last } = await db.query(
      `SELECT no FROM goods_receiving ORDER BY id DESC LIMIT 1${client ? " FOR UPDATE" : ""}`,
    );
    let nextNo = "GRN-2026-001";
    if (last.length > 0) {
      const match = last[0].no.match(/GRN-\d{4}-(\d+)/);
      if (match) nextNo = `GRN-2026-${String(parseInt(match[1]) + 1).padStart(3, "0")}`;
    }

    const { rows } = await db.query(
      `INSERT INTO goods_receiving (no, date, po_ref, vendor, branch, account_id, status, lines, remarks, grni_flow)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING *`,
      [nextNo, date || new Date().toISOString().slice(0, 10), poRef || "", vendor, branch, accountId,
        postImmediately ? "Verified" : "Draft",
         JSON.stringify(boundLines.map((line: any) => ({ ...line, vatRate }))), remarks || ""],
    );
    const created = rows[0];
    const posting = postImmediately ? await postGoodsReceipt(db, created, req.staff) : undefined;
    const saved = postImmediately
      ? (await db.query("UPDATE goods_receiving SET status=$1 WHERE id=$2 RETURNING *", ["Posted", created.id])).rows[0]
      : created;
    await client.query("COMMIT");
    res.status(201).json({ ...camelize(saved), ...posting });
  } catch (error: any) {
    await client.query("ROLLBACK");
    const statusCode = error.statusCode ?? 503;
    req.log.error({ err: error }, "Could not create goods receipt");
    res.status(statusCode).json({
      error: error.statusCode ? error.message : "Could not create the goods receipt. Check VAT settings and try again.",
    });
  } finally {
    client.release();
  }
});

router.patch("/goods-receiving/:id/lines", async (req, res) => {
  const parsed = UpdateGoodsReceiptLinesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Receipt lines must have valid items, quantities, units, and unit costs." });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT * FROM goods_receiving WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const row = rows[0];
    if (!row) throw Object.assign(new Error("GRN not found."), { statusCode: 404 });
    assertProcurementBranch(req.staff, row.branch);
    if (!row.grni_flow || !["Draft", "Verified"].includes(row.status)) {
      throw Object.assign(new Error("Only Draft or Verified new-flow GRNs can be edited."), { statusCode: 409 });
    }

    const existingActivity = await client.query(
      `SELECT
         EXISTS (
           SELECT 1 FROM finance_posting_events
           WHERE source_type='goods_receiving' AND source_id=$1
         ) AS has_finance,
         EXISTS (
           SELECT 1 FROM inventory_transactions
           WHERE source_type='goods_receiving' AND source_id=$1
         ) AS has_inventory`,
      [String(row.id)],
    );
    if (existingActivity.rows[0]?.has_finance || existingActivity.rows[0]?.has_inventory) {
      throw Object.assign(new Error("This GRN already has finance or inventory activity and cannot be edited here."), { statusCode: 409 });
    }

    const nextStatus = row.status === "Verified" ? "Draft" : row.status;
    await validateReceiptOrder(client, { ...row, lines: parsed.data.lines });
    const boundLines = await bindCatalogLines(client, row.branch, parsed.data.lines);
    const saved = await client.query(
      "UPDATE goods_receiving SET lines=$1, status=$2 WHERE id=$3 RETURNING *",
      [JSON.stringify(boundLines), nextStatus, row.id],
    );
    await client.query("COMMIT");
    res.json(camelize(saved.rows[0]));
  } catch (error: any) {
    await client.query("ROLLBACK");
    const statusCode = error.statusCode ?? 500;
    req.log.error({ err: error }, "Could not edit goods receipt");
    res.status(statusCode).json({
      error: statusCode === 500 ? "Could not edit the goods receipt." : error.message,
    });
  } finally {
    client.release();
  }
});

router.patch("/goods-receiving/:id/account", async (req, res) => {
  const accountId = typeof req.body?.accountId === "string" ? req.body.accountId.trim() : "";
  if (!accountId) {
    res.status(400).json({ error: "Choose a receipt account." });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT * FROM goods_receiving WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const row = rows[0];
    if (!row) throw Object.assign(new Error("GRN not found"), { statusCode: 404 });
    assertProcurementBranch(req.staff, row.branch);
    if (row.status !== "Verified" || !row.grni_flow) {
      throw Object.assign(new Error("Only a Verified new-flow GRN can have its receipt account changed."), { statusCode: 409 });
    }

    const existingActivity = await client.query(
      `SELECT
         EXISTS (
           SELECT 1 FROM finance_posting_events
           WHERE source_type='goods_receiving' AND source_id=$1
         ) AS has_finance,
         EXISTS (
           SELECT 1 FROM inventory_transactions
           WHERE source_type='goods_receiving' AND source_id=$1
         ) AS has_inventory`,
      [String(row.id)],
    );
    if (existingActivity.rows[0]?.has_finance || existingActivity.rows[0]?.has_inventory) {
      throw Object.assign(new Error("This GRN already has finance or inventory activity; its receipt account cannot be changed here."), { statusCode: 409 });
    }

    await validateReceiptAccount(client, accountId, row.branch);

    const saved = await client.query(
      "UPDATE goods_receiving SET account_id=$1 WHERE id=$2 RETURNING *",
      [accountId, row.id],
    );
    await client.query("COMMIT");
    res.json(camelize(saved.rows[0]));
  } catch (error: any) {
    await client.query("ROLLBACK");
    const statusCode = error.statusCode ?? 500;
    req.log.error({ err: error }, "Could not update GRN receipt account");
    res.status(statusCode).json({
      error: statusCode === 500 ? "Could not update the receipt account." : error.message,
    });
  } finally {
    client.release();
  }
});

router.get("/goods-receiving/returns", async (req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM goods_receiving_returns ORDER BY date DESC, id DESC",
  );
  res.json(camelize(rows));
});

router.post("/goods-receiving/returns", async (req, res) => {
  const body = CreateGoodsReceiptReturnBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Return details are invalid. Check the date, reason, and quantities." });
    return;
  }
  const { sourceGrnId, date, lines: requestedLines } = body.data;
  const reason = body.data.reason.trim();
  const remarks = (body.data.remarks ?? "").trim();

  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (!Number.isSafeInteger(sourceGrnId) || sourceGrnId <= 0) {
    res.status(400).json({ error: "Choose a valid goods receipt note." });
    return;
  }
  if (Number.isNaN(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== date) {
    res.status(400).json({ error: "Enter a valid return date." });
    return;
  }
  if (!reason || reason.length > 200 || remarks.length > 2000) {
    res.status(400).json({ error: "Enter a reason (up to 200 characters) and keep notes under 2,000 characters." });
    return;
  }
  if (requestedLines.length < 1 || requestedLines.length > 100) {
    res.status(400).json({ error: "Add at least one return line." });
    return;
  }
  if (!req.staff) {
    res.status(401).json({ error: "Authenticated staff session required." });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const sourceResult = await client.query(
      `SELECT id, no, date, vendor, branch, status, lines, grni_flow
       FROM goods_receiving
       WHERE id=$1
       FOR UPDATE`,
      [sourceGrnId],
    );
    const source = sourceResult.rows[0];
    if (!source) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Goods receipt note not found." });
      return;
    }
    const allowedBranches = new Set(recordBranchesForOutlets(req.staff.outlets));
    const isGlobalStaff = req.staff.role === "Super Admin"
      || req.staff.branch === "All Branches"
      || req.staff.outlets.length === RESTAURANT_OUTLETS.length;
    if (!isGlobalStaff && !allowedBranches.has(source.branch)) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Goods receipt note not found." });
      return;
    }
    if (source.status !== "Posted") {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Only posted goods receipt notes can be returned." });
      return;
    }

    const sourceLines = Array.isArray(source.lines) ? source.lines : [];
    const priorReturns = await client.query(
      "SELECT lines FROM goods_receiving_returns WHERE source_grn_id=$1",
      [sourceGrnId],
    );
    const returnedBySourceLine = new Map<number, number>();
    for (const savedReturn of priorReturns.rows) {
      const savedLines = Array.isArray(savedReturn.lines) ? savedReturn.lines : [];
      for (const savedLine of savedLines) {
        const index = Number(savedLine.sourceLineIndex);
        const qty = Number(savedLine.returnedQty);
        if (Number.isInteger(index) && Number.isFinite(qty) && qty > 0) {
          returnedBySourceLine.set(index, (returnedBySourceLine.get(index) ?? 0) + qty);
        }
      }
    }

    const seenIndexes = new Set<number>();
    const returnLines: Array<Record<string, any>> = [];
    let totalValue = 0;
    for (const inputLine of requestedLines) {
      const sourceLineIndex = Number(inputLine?.sourceLineIndex);
      const returnQty = Number(inputLine?.returnQty);
      if (!Number.isInteger(sourceLineIndex) || sourceLineIndex < 0 || sourceLineIndex >= sourceLines.length) {
        throw Object.assign(new Error("A return line does not match the selected goods receipt note."), { statusCode: 400 });
      }
      if (seenIndexes.has(sourceLineIndex)) {
        throw Object.assign(new Error("Each goods receipt line can only appear once in a return note."), { statusCode: 400 });
      }
      seenIndexes.add(sourceLineIndex);
      if (!Number.isFinite(returnQty) || returnQty <= 0) {
        throw Object.assign(new Error("Return quantities must be greater than zero."), { statusCode: 400 });
      }

      const sourceLine = sourceLines[sourceLineIndex];
      const item = String(sourceLine.item ?? sourceLine.name ?? "").trim();
      const orderedQty = Number(sourceLine.orderedQty ?? sourceLine.ordered_qty ?? 0);
      const receivedQty = Number(sourceLine.receivedQty ?? sourceLine.received_qty ?? 0);
      const unit = String(sourceLine.unit ?? "").trim();
      const unitCost = Number(sourceLine.unitCost ?? sourceLine.unit_cost ?? 0);
      const returnedPreviously = returnedBySourceLine.get(sourceLineIndex) ?? 0;
      const returnableQty = Math.max(0, receivedQty - returnedPreviously);

      if (
        !item
        || !unit
        || !Number.isFinite(orderedQty)
        || orderedQty < 0
        || !Number.isFinite(receivedQty)
        || receivedQty <= 0
        || !Number.isFinite(unitCost)
        || unitCost < 0
      ) {
        throw Object.assign(new Error(`Goods receipt line ${sourceLineIndex + 1} is missing valid item, unit, quantity, or cost details.`), { statusCode: 409 });
      }
      if (returnQty > returnableQty + 0.000001) {
        throw Object.assign(new Error(`${item}: only ${returnableQty} ${unit} remains returnable.`), { statusCode: 409 });
      }

      const returnValue = Math.round(returnQty * unitCost * 1000) / 1000;
      totalValue += returnValue;
      returnLines.push({
        sourceLineIndex,
        item,
        orderedQty,
        receivedQty,
        returnedQty: returnQty,
        unit,
        unitCost,
        returnValue,
        ...(sourceLine.stockUnitConversion ? { stockUnitConversion: sourceLine.stockUnitConversion } : {}),
      });
    }

    totalValue = Math.round(totalValue * 1000) / 1000;
    const idResult = await client.query(
      "SELECT nextval(pg_get_serial_sequence('goods_receiving_returns', 'id'))::integer AS id",
    );
    const id = Number(idResult.rows[0].id);
    const no = `GRNR-${date.slice(0, 4)}-${String(id).padStart(5, "0")}`;
    const { rows } = await client.query(
      `INSERT INTO goods_receiving_returns
        (id, no, source_grn_id, source_grn_no, date, vendor, branch, reason, remarks, status, lines, total_value, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Recorded',$10::jsonb,$11,$12)
       RETURNING *`,
      [
        id,
        no,
        sourceGrnId,
        source.no,
        date,
        source.vendor,
        source.branch,
        reason,
        remarks,
        JSON.stringify(returnLines),
        totalValue,
        req.staff.name,
      ],
    );
    const inventoryPosting = await postInventoryMovement(client, {
      sourceType: "goods_receiving_return", sourceId: String(id), eventType: "recorded",
      branch: source.branch, createdBy: req.staff.name,
      requireAllLinesPosted: true,
      lines: returnLines.map((line) => ({
        itemName: String(line.item), quantity: -Number(line.returnedQty), unit: String(line.unit), unitCost: Number(line.unitCost),
        ...(line.stockUnitConversion ? {
          unitConversionFactor: Number(line.stockUnitConversion.factor),
          unitConversionSourceUnit: String(line.stockUnitConversion.sourceUnit ?? line.unit),
          unitConversionInventoryUnit: String(line.stockUnitConversion.inventoryUnit ?? ""),
          unitConversionMappingId: String(line.stockUnitConversion.mappingId ?? ""),
        } : {}),
      })),
    });
    if (inventoryPosting.length !== returnLines.length || inventoryPosting.some(event => event.status !== "Posted")) {
      throw Object.assign(new Error("The return could not update stock. Check item mappings, units and available quantities. No return was saved."), { statusCode: 409 });
    }
    let financePosting;
    if (source.grni_flow && totalValue > 0) {
      const payload = { accountingFlow: GRNI_FLOW, sourceGrnId, returnValue: totalValue };
      const proposal = await buildGrniReturnLines(client, payload);
      financePosting = await createFinancePostingEvent(client, {
        sourceType: "goods_receiving_return", sourceId: String(id), eventType: "recorded",
        sourcePayload: payload, ...proposal, branch: source.branch, date,
        description: `Goods receipt return ${no} against ${source.no}`, createdBy: req.staff.name,
      }, { id: req.staff.id, name: req.staff.name });
      if (financePosting.status !== "Posted") {
        throw Object.assign(new Error(`The return accounting could not post: ${financePosting.reason ?? "check GRNI mappings"}. No stock or finance changes were saved.`), { statusCode: 409 });
      }
    }
    await client.query("COMMIT");
    res.status(201).json({ ...camelize(rows[0]), financePosting });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    const statusCode = error?.statusCode ?? 500;
    if (statusCode === 500) req.log.error({ err: error }, "Failed to record goods receipt return");
    res.status(statusCode).json({
      error: statusCode === 500 ? "The goods receipt return could not be recorded." : error.message,
    });
  } finally {
    client.release();
  }
});

router.patch("/goods-receiving/:id/status", async (req, res) => {
  const valid = ["Draft", "Verified", "Posted"];
  if (!valid.includes(req.body.status)) { res.status(400).json({ error: "Invalid status" }); return; }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM goods_receiving WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!row) throw Object.assign(new Error("GRN not found"), { statusCode: 404 });
    assertProcurementBranch(req.staff, row.branch);
    if (row.status === req.body.status) {
      await client.query("COMMIT");
      res.json(camelize(row));
      return;
    }
    if (valid.indexOf(req.body.status) !== valid.indexOf(row.status) + 1) {
      throw Object.assign(new Error("Verify the GRN before posting; posted receipts cannot be reset"), { statusCode: 409 });
    }
    let posting;
    if (req.body.status === "Posted") {
      posting = await postGoodsReceipt(client, row, req.staff);
    }
    const saved = (await client.query("UPDATE goods_receiving SET status=$1 WHERE id=$2 RETURNING *", [req.body.status, row.id])).rows[0];
    await client.query("COMMIT");
    res.json({ ...camelize(saved), ...posting, inventoryPosting: camelize(posting?.inventoryPosting) });
  } catch (e: any) {
    await client.query("ROLLBACK");
    req.log.error({ err: e }, "Could not change GRN status");
    res.status(e.statusCode ?? 500).json({ error: e.statusCode ? e.message : "Could not change GRN status" });
  } finally { client.release(); }
});

router.post("/goods-receiving/:id/retry-inventory", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query(
      "SELECT * FROM goods_receiving WHERE id=$1 FOR UPDATE",
      [req.params.id],
    )).rows[0];
    if (!row) throw Object.assign(new Error("GRN not found"), { statusCode: 404 });
    assertProcurementBranch(req.staff, row.branch);
    if (row.status !== "Posted") {
      throw Object.assign(new Error("Only a posted GRN can retry its inventory movement"), { statusCode: 409 });
    }
    if (!row.grni_flow) {
      throw Object.assign(new Error("Legacy GRNs are not backfilled automatically"), { statusCode: 409 });
    }

    let sourceLines = row.lines;
    if (typeof sourceLines === "string") {
      try { sourceLines = JSON.parse(sourceLines); }
      catch { sourceLines = []; }
    }
    const lines = (Array.isArray(sourceLines) ? sourceLines : [])
      .map((line: any, sourceLineIndex: number) => ({
        itemName: String(line.item ?? ""),
        quantity: Number(line.receivedQty ?? line.received_qty ?? 0),
        unit: line.unit,
        unitCost: Number(line.unitCost ?? line.unit_cost ?? 0),
        sourceLineIndex,
        ...(line.stockUnitConversion ? {
          unitConversionFactor: Number(line.stockUnitConversion.factor),
          unitConversionSourceUnit: String(line.stockUnitConversion.sourceUnit ?? line.unit ?? ""),
          unitConversionInventoryUnit: String(line.stockUnitConversion.inventoryUnit ?? ""),
          unitConversionMappingId: String(line.stockUnitConversion.mappingId ?? ""),
        } : {}),
      }))
      .filter((line: any) => line.itemName && Number.isFinite(line.quantity) && line.quantity > 0);
    if (!lines.length) {
      throw Object.assign(new Error("This GRN has no valid received lines to post"), { statusCode: 409 });
    }

    const inventoryPosting = await postInventoryMovement(client, {
      sourceType: "goods_receiving",
      sourceId: String(row.id),
      eventType: "posted",
      branch: row.branch,
      createdBy: req.staff?.name,
      lines,
    });
    const unresolved = inventoryPosting.filter((event: any) => event.status !== "Posted");
    if (unresolved.length) {
      const reason = unresolved.map((event: any) => event.reason).filter(Boolean).join("; ");
      throw Object.assign(
        new Error(reason || "Inventory movement still needs review"),
        { statusCode: 409 },
      );
    }

    const savedLines = (Array.isArray(sourceLines) ? sourceLines : []).map((line: any) => ({ ...line }));
    for (const event of inventoryPosting as any[]) {
      const sourceLineIndex = Number(event.sourceLineIndex);
      if (event.status === "Posted" && event.stockUnitConversion &&
          Number.isInteger(sourceLineIndex) && sourceLineIndex >= 0 && sourceLineIndex < savedLines.length) {
        savedLines[sourceLineIndex] = { ...savedLines[sourceLineIndex], stockUnitConversion: event.stockUnitConversion };
      }
    }
    await client.query(
      "UPDATE goods_receiving SET lines=$1::jsonb WHERE id=$2",
      [JSON.stringify(savedLines), row.id],
    );

    await client.query("COMMIT");
    res.json({
      inventoryStatus: "Posted",
      inventoryReason: null,
      inventoryPosting: camelize(inventoryPosting),
    });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    const statusCode = error?.statusCode ?? 500;
    if (statusCode === 500) req.log.error({ err: error }, "Failed to retry GRN inventory posting");
    res.status(statusCode).json({
      error: statusCode === 500 ? "Could not retry the GRN inventory movement." : error.message,
    });
  } finally {
    client.release();
  }
});

// ─── Purchase Requests ──────────────────────────────────────────────────────

router.get("/purchase-requests", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM purchase_requests ORDER BY date DESC, id DESC"
    );
    res.json(camelize(rows));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/purchase-requests", async (req, res) => {
  try {
    const { requestedBy, branch, category, priority = "Normal", notes = "", lines = [] } = req.body;
    const date = new Date().toISOString().slice(0, 10);
    const { rows: last } = await pool.query(
      "SELECT no FROM purchase_requests ORDER BY created_at DESC LIMIT 1"
    );
    let nextNo = "PRQ-2026-001";
    if (last.length) {
      const m = last[0].no.match(/PRQ-\d+-(\d+)/);
      if (m) nextNo = `PRQ-2026-${String(parseInt(m[1]) + 1).padStart(3, "0")}`;
    }
    const id = nextNo;
    const { rows } = await pool.query(
      `INSERT INTO purchase_requests(id,no,date,requested_by,branch,category,priority,status,notes,lines)
       VALUES($1,$2,$3,$4,$5,$6,$7,'Draft',$8,$9) RETURNING *`,
      [id, nextNo, date, requestedBy, branch, category, priority, notes, JSON.stringify(lines)]
    );
    res.status(201).json(camelize(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/purchase-requests/:id/status", async (req, res) => {
  try {
    const valid = ["Draft", "Pending", "Approved", "Rejected", "Converted"];
    if (!valid.includes(req.body.status))
      return res.status(400).json({ error: `status must be one of: ${valid.join(", ")}` });
    if (req.body.status === "Pending") {
      const { rows } = await pool.query(`SELECT * FROM purchase_requests WHERE id=$1`, [req.params.id]);
      const request = rows[0];
      if (!request) return res.status(404).json({ error: "Not found" });
      const lines = Array.isArray(request.lines) ? request.lines : JSON.parse(request.lines || "[]");
      const amount = lines.reduce(
        (sum: number, line: any) => sum + Number(line.qty || 0) * Number(line.estimatedCost || 0),
        0,
      );
      await submitForApproval({
        type: "Purchase Request",
        sourceType: "purchase_request",
        sourceId: request.id,
        sourceNo: request.no,
        sourcePath: "/procurement/purchase-requests",
        submittedById: req.staff!.id,
        submittedBy: req.staff!.name,
        date: request.date,
        amount,
        description: `${request.category} request for ${request.branch}${request.notes ? `: ${request.notes}` : ""}`,
      });
      const updated = await pool.query(`SELECT * FROM purchase_requests WHERE id=$1`, [req.params.id]);
      return res.json(camelize(updated.rows[0]));
    }
    if (["Approved", "Rejected"].includes(req.body.status)) {
      return res.status(400).json({ error: "Use Approval Workflow to approve or reject this request" });
    }
    const { rows } = await pool.query(
      "UPDATE purchase_requests SET status=$1 WHERE id=$2 RETURNING *",
      [req.body.status, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    res.json(camelize(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
