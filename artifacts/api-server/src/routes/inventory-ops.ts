import { Router } from "express";
import { pool } from "@workspace/db";
import { submitForApproval, submitForApprovalInTransaction } from "../lib/approval-links";
import { postInventoryMovement } from "../lib/inventory-posting";
import { createFinancePostingEvent } from "../lib/finance-posting";
import { resolveFinanceMappings } from "../lib/finance-account-mappings";
import { assertProcurementBranch } from "../lib/procurement-access";
import { RESTAURANT_OUTLETS } from "../lib/outlets";
import { CreateWastageRequestBody } from "@workspace/api-zod";
import { buildStockAdjustmentJournalLines, type StockAdjustmentType } from "../lib/stock-adjustment-accounting";
import {
  prepareStockTransferDraftLines,
  postStockTransferDispatch,
  postStockTransferReceipt,
} from "../lib/stock-transfer-posting";

const router = Router();
const stockAdjustmentTypes = new Set<StockAdjustmentType>(["Opening Stock", "Increase", "Decrease"]);
const httpError = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

async function buildAdjustmentSnapshot(
  client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> },
  branch: string,
  type: StockAdjustmentType,
  rawLines: any[],
) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) throw httpError(400, "Add at least one inventory item.");
  const seen = new Set<string>();
  const requestedLines = rawLines.map(raw => {
    const itemId = String(raw?.itemId ?? raw?.inventoryItemId ?? "");
    const actualQty = Number(raw?.actualQty);
    if (!itemId || !Number.isFinite(actualQty) || actualQty < 0) {
      throw httpError(400, "Choose an inventory item and enter a valid physical quantity.");
    }
    if (seen.has(itemId)) throw httpError(400, "An item can appear only once in an adjustment.");
    seen.add(itemId);
    return { itemId, actualQty };
  });
  const { rows: items } = await client.query(
    `SELECT id,item,current_stock,unit,location,unit_cost
     FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [requestedLines.map(line => line.itemId)],
  );
  const itemsById = new Map(items.map(item => [String(item.id), item]));
  const duplicateNames = [...new Set(items.map(item => String(item.item).trim().toLowerCase()))];
  const sameNameRows = duplicateNames.length
    ? await client.query(
      `SELECT id,item FROM inventory_items
       WHERE lower(trim(item))=ANY($1::text[]) AND lower(trim(location))=lower(trim($2))`,
      [duplicateNames, branch],
    )
    : { rows: [] };
  const sameNameIds = new Map<string, string[]>();
  for (const row of sameNameRows.rows) {
    const name = String(row.item).trim().toLowerCase();
    sameNameIds.set(name, [...(sameNameIds.get(name) ?? []), String(row.id)]);
  }
  const lines = [];
  for (const { itemId, actualQty } of requestedLines) {
    const item = itemsById.get(itemId);
    if (!item || item.location !== branch) throw httpError(400, "Choose an inventory item from the selected branch.");
    const matchingIds = sameNameIds.get(String(item.item).trim().toLowerCase()) ?? [];
    if (matchingIds.length !== 1 || matchingIds[0] !== String(item.id)) {
      throw httpError(409, `${item.item} is not unique at ${branch}; rename the duplicate item before adjusting stock.`);
    }
    const systemQty = Number(item.current_stock);
    const unitCost = Number(item.unit_cost);
    if (!Number.isFinite(systemQty) || systemQty < 0 || !Number.isFinite(unitCost) || unitCost <= 0) {
      throw httpError(400, `${item.item} needs a valid stock quantity and positive unit cost before it can be adjusted.`);
    }
    const difference = actualQty - systemQty;
    if (type === "Opening Stock" && (systemQty !== 0 || difference <= 0)) {
      throw httpError(400, "Opening Stock is only for a new item with zero system stock and a positive physical count.");
    }
    if (type === "Increase" && difference <= 0) {
      throw httpError(400, `${item.item}: an Increase must be greater than the current system quantity.`);
    }
    if (type === "Decrease" && difference >= 0) {
      throw httpError(400, `${item.item}: a Decrease must be less than the current system quantity.`);
    }
    lines.push({
      itemId: item.id,
      item: item.item,
      systemQty,
      actualQty,
      unit: item.unit,
      unitCost,
    });
  }
  return lines;
}

// ─── Inventory Posting Review Queue ──────────────────────────────────────────────

router.get("/inventory/posting-events", async (req, res) => {
  try {
    const values: any[] = [];
    const where: string[] = [];
    const status = String(req.query.status ?? "NeedsReview");
    if (status !== "all") { values.push(status); where.push(`status=$${values.length}`); }
    if (req.query.sourceType) { values.push(String(req.query.sourceType)); where.push(`source_type=$${values.length}`); }
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 500);
    values.push(limit);
    const { rows } = await pool.query(
      `SELECT id,source_type,source_id,event_type,line_no,item_name,branch,quantity,unit,inventory_item_id,status,reason,created_at,updated_at
       FROM inventory_transactions ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY updated_at DESC LIMIT $${values.length}`,
      values,
    );
    res.json({ events: rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/inventory/items/:id/history", async (req, res) => {
  try {
    const itemResult = await pool.query(
      `SELECT id,item,location,unit,current_stock
       FROM inventory_items WHERE id=$1`,
      [req.params.id],
    );
    const item = itemResult.rows[0];
    if (!item) return res.status(404).json({ error: "Inventory item not found." });
    try {
      assertProcurementBranch(req.staff, item.location);
    } catch (error: any) {
      return res.status(error.statusCode ?? 404).json({ error: error.message });
    }

    const { rows } = await pool.query(
      `SELECT
         movement.id,
         movement.source_type,
         movement.source_id,
         movement.event_type,
         movement.line_no,
         movement.branch,
         movement.quantity,
         movement.unit,
         movement.unit_cost,
         movement.reason,
         movement.created_by,
         movement.created_at,
         COALESCE(
           NULLIF(receipt.no, ''),
           NULLIF(receipt_return.no, ''),
           NULLIF(purchase.no, ''),
           NULLIF(adjustment.no, ''),
           NULLIF(waste.no, ''),
           NULLIF(production.no, ''),
           NULLIF(transfer.no, ''),
           NULLIF(pos.order_no, ''),
           NULLIF(invoice.no, ''),
           movement.source_id
         ) AS source_reference,
         CASE movement.source_type
           WHEN 'goods_receiving' THEN CONCAT_WS(' · ',
             NULLIF(receipt.vendor, ''),
             CASE WHEN NULLIF(receipt.po_ref, '') IS NOT NULL THEN 'PO ' || receipt.po_ref END,
             NULLIF(receipt.remarks, '')
           )
           WHEN 'goods_receiving_return' THEN CONCAT_WS(' · ',
             CASE WHEN NULLIF(receipt_return.source_grn_no, '') IS NOT NULL THEN 'Against GRN ' || receipt_return.source_grn_no END,
             NULLIF(receipt_return.reason, ''),
             NULLIF(receipt_return.remarks, '')
           )
           WHEN 'purchase_entry' THEN CONCAT_WS(' · ',
             NULLIF(purchase.vendor, ''),
             CASE WHEN NULLIF(purchase.invoice_no, '') IS NOT NULL THEN 'Invoice ' || purchase.invoice_no END
           )
           WHEN 'stock_adjustment' THEN CONCAT_WS(' · ',
             NULLIF(adjustment.type, ''),
             NULLIF(adjustment.reason, '')
           )
           WHEN 'wastage' THEN NULLIF(waste.reason, '')
           WHEN 'production_entry' THEN CONCAT_WS(' · ',
             CASE WHEN NULLIF(production.finished_product, '') IS NOT NULL THEN 'Output ' || production.finished_product END,
             NULLIF(production.notes, '')
           )
           WHEN 'stock_transfer' THEN CONCAT_WS(' · ',
             CASE
               WHEN NULLIF(transfer.from_location, '') IS NOT NULL AND NULLIF(transfer.to_location, '') IS NOT NULL
               THEN transfer.from_location || ' → ' || transfer.to_location
             END,
             NULLIF(transfer.notes, '')
           )
           WHEN 'pos_order' THEN CONCAT_WS(' · ',
             CASE WHEN NULLIF(pos.table_no, '') IS NOT NULL THEN 'Table ' || pos.table_no END,
             NULLIF(pos.status, '')
           )
           WHEN 'invoice_dispatch' THEN CONCAT_WS(' · ',
             CASE WHEN invoice.no IS NOT NULL THEN 'Invoice ' || invoice.no END,
             NULLIF(invoice.customer_name, '')
           )
           ELSE NULL
         END AS reference_details,
         COALESCE(
           receipt.date::text,
           receipt_return.date::text,
           purchase.date::text,
           adjustment.date::text,
           waste.date::text,
           production.date::text,
           transfer.date::text,
           pos.date::text,
           dispatch.date::text
         ) AS source_date
       FROM inventory_transactions movement
       LEFT JOIN goods_receiving receipt
         ON movement.source_type='goods_receiving' AND receipt.id::text=movement.source_id
       LEFT JOIN goods_receiving_returns receipt_return
         ON movement.source_type='goods_receiving_return' AND receipt_return.id::text=movement.source_id
       LEFT JOIN purchase_entries purchase
         ON movement.source_type='purchase_entry' AND purchase.id::text=movement.source_id
       LEFT JOIN stock_adjustments adjustment
         ON movement.source_type='stock_adjustment' AND adjustment.id::text=movement.source_id
       LEFT JOIN wastage waste
         ON movement.source_type='wastage' AND waste.id::text=movement.source_id
       LEFT JOIN production_entries production
         ON movement.source_type='production_entry' AND production.id::text=movement.source_id
       LEFT JOIN stock_transfers transfer
         ON movement.source_type='stock_transfer' AND transfer.id::text=movement.source_id
       LEFT JOIN orders pos
         ON movement.source_type='pos_order' AND pos.id=movement.source_id
       LEFT JOIN invoice_dispatches dispatch
         ON movement.source_type='invoice_dispatch' AND dispatch.id=movement.source_id
       LEFT JOIN back_office_invoices invoice
         ON dispatch.invoice_id=invoice.id
       WHERE movement.inventory_item_id=$1 AND movement.status='Posted'
       ORDER BY movement.created_at DESC,movement.line_no ASC`,
      [String(item.id)],
    );
    return res.json({
      item: {
        id: String(item.id),
        name: String(item.item),
        branch: String(item.location),
        unit: String(item.unit),
        currentStock: String(item.current_stock),
      },
      movements: rows,
    });
  } catch (error: any) {
    req.log.error({ err: error, itemId: req.params.id }, "Could not load inventory item history");
    return res.status(500).json({ error: "Could not load stock history for this inventory item." });
  }
});

// ─── Stock Adjustments ──────────────────────────────────────────────────────────

router.get("/stock-adjustments", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM stock_adjustments ORDER BY created_at DESC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/stock-adjustments", async (req, res) => {
  if (!req.staff) return res.status(401).json({ error: "Authenticated staff session required" });
  const { branch, type, reason, lines = [], date } = req.body;
  if (typeof branch !== "string" || !branch.trim() ||
      !stockAdjustmentTypes.has(type as StockAdjustmentType) ||
      typeof reason !== "string" || !reason.trim()) {
    return res.status(400).json({ error: "Branch, adjustment type, reason, and valid inventory lines are required." });
  }
  if (date !== undefined && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
    return res.status(400).json({ error: "Enter a valid adjustment date." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["stock_adjustment_number"]);
    const snapshot = await buildAdjustmentSnapshot(client, branch.trim(), type, lines);
    const countRes = await client.query("SELECT COUNT(*) FROM stock_adjustments");
    const no = `SA-${(date ?? new Date().toISOString().slice(0, 10)).slice(0, 4)}-${String(Number(countRes.rows[0].count) + 1).padStart(4, "0")}`;
    const adjDate = date || new Date().toISOString().split("T")[0];
    const result = await client.query(
      `INSERT INTO stock_adjustments (no,date,branch,type,status,reason,lines) VALUES ($1,$2,$3,$4,'Draft',$5,$6) RETURNING *`,
      [no, adjDate, branch.trim(), type, reason.trim(),
        JSON.stringify(snapshot.map(line => ({ ...line, accountingWorkflowVersion: 1 })))]
    );
    await client.query("COMMIT");
    return res.status(201).json(result.rows[0]);
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    return res.status(err.statusCode ?? 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

router.patch("/stock-adjustments/:id/status", async (req, res) => {
  if (!req.staff) return res.status(401).json({ error: "Authenticated staff session required" });
  const { status } = req.body;
  if (status === "Pending") {
    try {
      const { rows } = await pool.query(`SELECT * FROM stock_adjustments WHERE id=$1`, [req.params.id]);
      const adjustment = rows[0];
      if (!adjustment) return res.status(404).json({ error: "Stock adjustment not found." });
      if (!["Draft", "Rejected"].includes(adjustment.status)) {
        return res.status(409).json({ error: "Only a draft or rejected adjustment can be submitted." });
      }
      const lines = Array.isArray(adjustment.lines) ? adjustment.lines : JSON.parse(adjustment.lines || "[]");
      if (!lines.length || lines.some((line: any) => line.accountingWorkflowVersion !== 1)) {
        return res.status(409).json({ error: "This older adjustment cannot be resubmitted because its stock flow predates accounting controls. Create a new adjustment; no history will be changed." });
      }
      const client = await pool.connect();
      try {
        const snapshot = await buildAdjustmentSnapshot(client, adjustment.branch, adjustment.type, lines);
        if (snapshot.some((line, index) =>
          line.itemId !== lines[index].itemId ||
          String(line.unit ?? "").trim().toLowerCase() !== String(lines[index].unit ?? "").trim().toLowerCase() ||
          Math.abs(line.systemQty - Number(lines[index].systemQty)) > 0.0005 ||
          Math.abs(line.unitCost - Number(lines[index].unitCost)) > 0.0005
        )) {
          return res.status(409).json({ error: "Stock, stock unit, or unit cost changed after this draft was made. Create a new adjustment using the latest quantities." });
        }
      } finally {
        client.release();
      }
      const amount = lines.reduce(
        (sum: number, line: any) => sum + Math.abs(Number(line.actualQty) - Number(line.systemQty)) * Number(line.unitCost),
        0,
      );
      await submitForApproval({
        type: "Stock Adjustment",
        sourceType: "stock_adjustment",
        sourceId: String(adjustment.id),
        sourceNo: adjustment.no,
        sourcePath: "/inventory/stock-adjustments",
        submittedById: req.staff.id,
        submittedBy: req.staff.name,
        date: adjustment.date,
        amount,
        description: `${adjustment.type} adjustment for ${adjustment.branch}: ${adjustment.reason}`,
      });
      const updated = await pool.query(`SELECT * FROM stock_adjustments WHERE id=$1`, [req.params.id]);
      return res.json(updated.rows[0]);
    } catch (err: any) {
      return res.status(err.statusCode ?? 500).json({ error: err.message });
    }
  }
  if (status === "Posted") {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(`SELECT * FROM stock_adjustments WHERE id=$1 FOR UPDATE`, [req.params.id]);
      const adjustment = rows[0];
      if (!adjustment) throw httpError(404, "Stock adjustment not found.");
      if (adjustment.status === "Posted") {
        await client.query("COMMIT");
        return res.json(adjustment);
      }
      if (adjustment.status !== "Approved") {
        throw httpError(409, "The adjustment must be approved before it can be posted.");
      }
      const rawLines = Array.isArray(adjustment.lines) ? adjustment.lines : JSON.parse(adjustment.lines || "[]");
      if (!rawLines.length || rawLines.some((line: any) => line.accountingWorkflowVersion !== 1)) {
        throw httpError(409, "This older adjustment cannot be posted because its stock flow predates accounting controls. Create a new adjustment; no history will be changed.");
      }
      const snapshot = await buildAdjustmentSnapshot(client, adjustment.branch, adjustment.type, rawLines);
      if (snapshot.some((line, index) =>
        line.itemId !== rawLines[index].itemId ||
        String(line.unit ?? "").trim().toLowerCase() !== String(rawLines[index].unit ?? "").trim().toLowerCase() ||
        Math.abs(line.systemQty - Number(rawLines[index].systemQty)) > 0.0005 ||
        Math.abs(line.unitCost - Number(rawLines[index].unitCost)) > 0.0005
      )) {
        throw httpError(409, "Stock, stock unit, or unit cost changed after approval. Return this adjustment and create a new one from the latest quantities.");
      }

      const setting = await client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
      let storedMappings: any;
      try {
        storedMappings = setting.rows[0]?.value ? JSON.parse(setting.rows[0].value) : {};
      } catch {
        throw httpError(409, "Finance mappings are invalid. Correct the Chart of Accounts mappings before posting.");
      }
      const branchMappings = storedMappings?.branchMappings?.[adjustment.branch];
      if (!branchMappings) throw httpError(409, `Separate finance mappings are not configured for ${adjustment.branch}.`);
      const mappings = resolveFinanceMappings(storedMappings, adjustment.branch);
      const journal = buildStockAdjustmentJournalLines(adjustment.type, snapshot, mappings);
      const requiredIds = [...new Set(journal.lines.map(line => line.accountId))];
      const accountResult = await client.query(
        `SELECT id,type,branch,status,is_group_account,parent_id FROM accounts WHERE id=ANY($1::text[]) FOR UPDATE`,
        [requiredIds],
      );
      const expectedTypes: Record<string, string> = {
        [mappings.inventoryAsset!]: "Assets",
        ...(adjustment.type === "Opening Stock" ? { [mappings.openingBalanceEquity!]: "Equity" } : {}),
        ...(adjustment.type === "Increase" ? { [mappings.inventoryAdjustmentGain!]: "Other Income" } : {}),
        ...(adjustment.type === "Decrease" ? { [mappings.inventoryAdjustmentLoss!]: "Other Expenses" } : {}),
      };
      for (const [id, expectedType] of Object.entries(expectedTypes)) {
        const account = accountResult.rows.find((item: any) => item.id === id);
        if (!account || account.status !== "Active" || account.is_group_account ||
            account.type !== expectedType || account.branch !== adjustment.branch) {
          throw httpError(409, `The ${adjustment.branch} stock posting account is inactive, incorrectly classified, or assigned to another branch.`);
        }
        const children = await client.query(`SELECT 1 FROM accounts WHERE parent_id=$1 LIMIT 1`, [id]);
        if (children.rows.length) throw httpError(409, "A stock posting account must be a leaf account.");
      }

      const existingEvent = await client.query(
        `SELECT status FROM finance_posting_events WHERE source_type='stock_adjustment' AND source_id=$1 AND event_type='posted' FOR UPDATE`,
        [String(adjustment.id)],
      );
      if (existingEvent.rows[0]?.status === "Posted") {
        throw httpError(409, "A finance posting already exists for this adjustment. Contact an administrator to reconcile it before retrying.");
      }
      const movementResults = await postInventoryMovement(client, {
        sourceType: "stock_adjustment",
        sourceId: String(adjustment.id),
        eventType: "posted",
        branch: adjustment.branch,
        createdBy: req.staff.name,
        lines: snapshot.map(line => ({
          itemName: line.item,
          quantity: line.actualQty - line.systemQty,
          unit: line.unit,
          unitCost: line.unitCost,
        })),
      });
      if (movementResults.length !== snapshot.length || movementResults.some(event => event.status !== "Posted")) {
        throw httpError(409, "The inventory movement could not be verified. No stock or finance changes were saved.");
      }
      const financePosting = await createFinancePostingEvent(client, {
        sourceType: "stock_adjustment",
        sourceId: String(adjustment.id),
        eventType: "posted",
        sourcePayload: { type: adjustment.type, lines: snapshot },
        description: `${adjustment.type} stock adjustment ${adjustment.no}`,
        date: adjustment.date,
        branch: adjustment.branch,
        createdBy: req.staff.name,
        lines: journal.lines,
      }, { id: req.staff.id, name: req.staff.name });
      if (financePosting.status !== "Posted") {
        throw httpError(409, `Finance posting was not completed: ${financePosting.reason ?? "the journal requires review"}. No stock or finance changes were saved.`);
      }
      const updated = await client.query(
        `UPDATE stock_adjustments SET status='Posted' WHERE id=$1 RETURNING *`,
        [adjustment.id],
      );
      await client.query("COMMIT");
      return res.json({ ...updated.rows[0], financePosting });
    } catch (err: any) {
      await client.query("ROLLBACK").catch(() => undefined);
      return res.status(err.statusCode ?? 500).json({ error: err.message });
    } finally {
      client.release();
    }
  }
  if (["Approved", "Rejected"].includes(status)) {
    return res.status(400).json({ error: "Use Approval Workflow to approve or reject this adjustment." });
  }
  return res.status(400).json({ error: "Only submission for approval and final posting are allowed here. Use Approval Workflow to return an adjustment to Draft." });
});

// ─── Stock Transfers ────────────────────────────────────────────────────────────

router.get("/stock-transfers", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM stock_transfers ORDER BY created_at DESC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/stock-transfers", async (req, res): Promise<void> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const fromLocation = String(req.body.from_location ?? "");
    const toLocation = String(req.body.to_location ?? "");
    const txDate = req.body.date || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate) || new Date(`${txDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== txDate) {
      throw httpError(400, "Choose a valid transfer date.");
    }
    const notes = String(req.body.notes ?? "").trim();
    if (notes.length > 1000) throw httpError(400, "Transfer notes are too long.");
    const lines = await prepareStockTransferDraftLines(client, fromLocation, toLocation, req.body.lines);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["stock_transfer_number"]);
    const numberPattern = `^ST-${txDate.slice(0, 4)}-(\\d+)$`;
    const sequenceRes = await client.query(
      "SELECT COALESCE(MAX((regexp_match(no, $1))[1]::integer), 0) + 1 AS next_number FROM stock_transfers WHERE no ~ $1",
      [numberPattern],
    );
    const no = `ST-${txDate.slice(0, 4)}-${String(Number(sequenceRes.rows[0].next_number)).padStart(3, "0")}`;
    const result = await client.query(
      `INSERT INTO stock_transfers (no,date,from_location,to_location,status,notes,lines)
       VALUES ($1,$2,$3,$4,'Draft',$5,$6) RETURNING *`,
      [no, txDate, fromLocation, toLocation, notes, JSON.stringify(lines)],
    );
    await client.query("COMMIT");
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(err.statusCode ?? 500).json({ error: err.message });
  } finally { client.release(); }
});

router.patch("/stock-transfers/:id/status", async (req, res): Promise<void> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT * FROM stock_transfers WHERE id=$1 FOR UPDATE", [req.params.id]);
    if (!rows.length) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Transfer not found." });
      return;
    }
    const transfer = rows[0];
    const requestedStatus = String(req.body.status ?? "");
    const actor = {
      id: String(req.staff?.id ?? "system"),
      name: String(req.staff?.name ?? "System"),
    };
    if (requestedStatus === "Cancelled" && transfer.status === "Draft") {
      const cancelled = await client.query(
        "UPDATE stock_transfers SET status='Cancelled' WHERE id=$1 RETURNING *",
        [req.params.id],
      );
      await client.query("COMMIT");
      res.json(cancelled.rows[0]);
      return;
    }
    if (requestedStatus === "In Transit" && transfer.status === "Draft") {
      const posting = await postStockTransferDispatch(client, transfer, actor);
      if (!posting.posted) {
        await client.query("COMMIT");
        res.status(409).json({ error: posting.reason, needsReview: true });
        return;
      }
      const updated = await client.query(
        "UPDATE stock_transfers SET status='In Transit',lines=$1 WHERE id=$2 RETURNING *",
        [JSON.stringify(posting.lines), req.params.id],
      );
      await client.query("COMMIT");
      res.json(updated.rows[0]);
      return;
    }
    if (requestedStatus === "Received" && transfer.status === "In Transit") {
      const posting = await postStockTransferReceipt(client, transfer, actor);
      if (!posting.posted) {
        await client.query("COMMIT");
        res.status(409).json({ error: posting.reason, needsReview: true });
        return;
      }
      const received = await client.query(
        "UPDATE stock_transfers SET status='Received' WHERE id=$1 RETURNING *",
        [req.params.id],
      );
      await client.query("COMMIT");
      res.json(received.rows[0]);
      return;
    }
    if (requestedStatus === transfer.status) {
      await client.query("COMMIT");
      res.json(transfer);
      return;
    }
    throw httpError(409, "Allowed steps are Draft → In Transit → Received. A draft may be cancelled; a dispatched transfer cannot be cancelled.");
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(err.statusCode ?? 500).json({ error: err.message });
  } finally { client.release(); }
});

// ─── Wastage ────────────────────────────────────────────────────────────────────

router.get("/wastage", async (req, res) => {
  try {
    if (!req.staff) { res.status(401).json({ error: "Authenticated staff session required." }); return; }
    const result = await pool.query(
      `SELECT w.*, a.id AS approval_id, a.status AS approval_status, f.status AS finance_status,
              f.reason AS finance_reason,
              CASE WHEN a.id IS NULL THEN 'Legacy'
                   WHEN f.status='Posted' AND a.status='Approved' THEN 'Posted'
                   ELSE a.status END AS status
       FROM wastage w
       LEFT JOIN approvals a ON a.source_type='wastage' AND a.source_id=w.id::text
       LEFT JOIN finance_posting_events f ON f.source_type='wastage' AND f.source_id=w.id::text AND f.event_type='approved'
       ORDER BY w.created_at DESC`,
    );
    res.json(result.rows.filter(row => {
      try { assertProcurementBranch(req.staff, row.branch); return true; }
      catch { return false; }
    }));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/wastage", async (req, res) => {
  const client = await pool.connect();
  try {
    if (!req.staff) throw httpError(401, "Authenticated staff session required.");
    const parsed = CreateWastageRequestBody.safeParse(req.body);
    if (!parsed.success) throw httpError(400, "Choose a branch stock item, a positive quantity (up to three decimal places), reason and valid date.");
    const { branch, reason, date, inventory_item_id, qty } = parsed.data;
    if (!(RESTAURANT_OUTLETS as readonly string[]).includes(branch) || !Number.isFinite(qty) || qty <= 0 ||
        !["Expired", "Damaged", "Over-production", "Spillage", "Quality Reject"].includes(reason)) {
      throw httpError(400, "Choose a restaurant branch, stock item, positive quantity and wastage reason.");
    }
    assertProcurementBranch(req.staff, branch);
    const wastageDate = date || new Date().toISOString().split("T")[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(wastageDate) || !Number.isFinite(Date.parse(wastageDate)) ||
        new Date(wastageDate).toISOString().slice(0, 10) !== wastageDate) throw httpError(400, "Enter a valid wastage date.");
    await client.query("BEGIN");
    const items = await client.query(
      `SELECT * FROM inventory_items WHERE location=$1 AND
       (($2::text IS NOT NULL AND id::text=$2) OR ($2::text IS NULL AND lower(trim(item))=lower(trim($3))))
       ORDER BY id FOR UPDATE`,
      [branch, inventory_item_id, ""],
    );
    if (items.rows.length !== 1) throw httpError(409, "Select one unique stock item at this branch.");
    const item = items.rows[0];
    const unitCost = Number(item.unit_cost);
    if (!Number.isFinite(Number(item.current_stock)) || Number(item.current_stock) < qty) throw httpError(409, "The wastage quantity exceeds available branch stock.");
    if (!Number.isFinite(unitCost) || unitCost <= 0) throw httpError(409, "A positive inventory unit cost is required to value this loss.");
    const id = (await client.query("SELECT nextval(COALESCE(pg_get_serial_sequence('wastage','id'), 'wastage_id_seq'))::integer AS id")).rows[0].id;
    const no = `WS-${wastageDate.slice(0, 4)}-${String(id).padStart(5, "0")}`;
    const result = await client.query(
      `INSERT INTO wastage (id,no,date,branch,item,qty,unit,unit_cost,reason,approved_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'') RETURNING *`,
      [id, no, wastageDate, branch, item.item, qty, item.unit, unitCost, reason],
    );
    const approval = await submitForApprovalInTransaction(client, {
      type: "Wastage", sourceType: "wastage", sourceId: String(id), sourceNo: no,
      sourcePath: "/inventory/wastage", submittedById: req.staff.id, submittedBy: req.staff.name,
      date: wastageDate, amount: Math.round(qty * unitCost * 1000) / 1000,
      description: `${reason}: ${qty} ${item.unit} ${item.item} — ${branch}. Approval posts stock and inventory-loss expense together.`,
    });
    await client.query("COMMIT");
    res.status(201).json({ ...result.rows[0], status: "Pending", approval_id: approval.id });
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    res.status(err.statusCode ?? 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ─── Recipes ────────────────────────────────────────────────────────────────────

router.get("/recipes", async (_req, res) => {
  try {
    const result = await pool.query("SELECT * FROM recipes ORDER BY created_at ASC");
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/recipes", async (req, res) => {
  try {
    const { name, menu_item, prep_time_mins = 15, yield_portions = 1, selling_price = 0, ingredients = [] } = req.body;
    const result = await pool.query(
      `INSERT INTO recipes (name,menu_item,prep_time_mins,yield_portions,selling_price,ingredients) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [name, menu_item, prep_time_mins, yield_portions, selling_price, JSON.stringify(ingredients)]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/recipes/:id", async (req, res) => {
  try {
    const { name, menu_item, prep_time_mins, yield_portions, selling_price, ingredients = [] } = req.body;
    const result = await pool.query(
      `UPDATE recipes SET name=$1,menu_item=$2,prep_time_mins=$3,yield_portions=$4,selling_price=$5,ingredients=$6 WHERE id=$7 RETURNING *`,
      [name, menu_item, prep_time_mins, yield_portions, selling_price, JSON.stringify(ingredients), req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Not found" });
    res.json(result.rows[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/recipes/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM recipes WHERE id=$1", [req.params.id]);
    res.json({ deleted: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
