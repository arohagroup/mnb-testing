import { Router } from "express";
import { pool } from "@workspace/db";
import { CreateGoodsReceiptReturnBody } from "@workspace/api-zod";
import { submitForApproval } from "../lib/approval-links";
import { createFinancePostingEventTransactionally } from "../lib/finance-posting";
import { postInventoryMovement, postInventoryMovementTransactionally } from "../lib/inventory-posting";
import { loadTaxSettings, taxRateForCategory } from "../lib/tax-calculations";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";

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

async function loadChartAccountOptions() {
  const { rows } = await pool.query(
    `SELECT a.id, a.code, a.name, a.type, a.status,
            (COALESCE(a.is_group_account, false) OR EXISTS (
              SELECT 1 FROM accounts child WHERE child.parent_id = a.id
            )) AS is_group_account
     FROM accounts a
     ORDER BY a.code, a.name`,
  );
  return camelize(rows);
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
    "SELECT * FROM purchase_entries ORDER BY date DESC, id DESC"
  );
  res.json(camelize(rows));
});

router.post("/purchase-entries", async (req, res) => {
  const { vendor, date, invoiceNo, item, category, quantity, unitPrice, vat } = req.body;
  const requestedAccountId = typeof req.body.accountId === "string" ? req.body.accountId.trim() : "";
  const accountId = requestedAccountId || null;
  const qty = Number(quantity);
  const price = Number(unitPrice);
  const purchaseCategory = category || "Other";
  if (!vendor || !item || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
    res.status(400).json({ error: "Vendor, item, quantity, and unit price are required and must be valid." });
    return;
  }
  if (accountId) {
    const { rows: matchingAccounts } = await pool.query(
      "SELECT id FROM accounts WHERE id=$1",
      [accountId],
    );
    if (!matchingAccounts.length) {
      res.status(400).json({ error: "Choose an account from the chart of accounts." });
      return;
    }
  }
  let vatRate: number;
  try {
    if (vat !== undefined && vat !== null && vat !== "") {
      vatRate = Number(vat);
    } else {
      vatRate = taxRateForCategory(await loadTaxSettings(pool), purchaseCategory);
    }
  } catch (error: any) {
    res.status(400).json({ error: error?.message ?? "VAT settings could not be applied." });
    return;
  }
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 1000) {
    res.status(400).json({ error: "VAT rate must be a valid non-negative percentage." });
    return;
  }
  const subtotal = Math.round(qty * price * 1000) / 1000;
  const total = Math.round((subtotal + subtotal * (vatRate / 100)) * 1000) / 1000;

  // Auto-number
  const { rows: last } = await pool.query(
    "SELECT no FROM purchase_entries ORDER BY id DESC LIMIT 1"
  );
  let nextNo = "PUR-0001";
  if (last.length > 0) {
    const match = last[0].no.match(/PUR-(\d+)/);
    if (match) nextNo = `PUR-${String(parseInt(match[1]) + 1).padStart(4, "0")}`;
  }

  const { rows } = await pool.query(
    `INSERT INTO purchase_entries (no, vendor, date, invoice_no, item, category, quantity, unit_price, vat, total, account_id, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Draft') RETURNING *`,
    [nextNo, vendor, date || new Date().toISOString().slice(0, 10), invoiceNo || "", item, purchaseCategory, qty, price, vatRate, total, accountId]
  );
  res.status(201).json(camelize(rows[0]));
});

router.patch("/purchase-entries/:id/status", async (req, res) => {
  const valid = ["Draft", "Approved", "Received", "Paid"];
  if (!valid.includes(req.body.status)) return res.status(400).json({ error: "Invalid status" });
  const { rows: currentRows } = await pool.query(
    "SELECT * FROM purchase_entries WHERE id=$1",
    [req.params.id],
  );
  if (!currentRows.length) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (currentRows[0].status === req.body.status) {
    res.json(camelize(currentRows[0]));
    return;
  }
  const { rows } = await pool.query(
    "UPDATE purchase_entries SET status=$1 WHERE id=$2 RETURNING *",
    [req.body.status, req.params.id]
  );
  if (!rows.length) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (req.body.status === "Received") {
    const row = rows[0];
    const { rows: settingRows } = await pool.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
    let mappings: any = {};
    try { mappings = settingRows[0]?.value ? JSON.parse(settingRows[0].value) : {}; } catch { mappings = {}; }
    const expenseAccount = mappings.purchaseCategoryAccounts?.[row.category];
    const amount = Number(row.total);
    const vat = Number(row.vat) * Number(row.quantity) * Number(row.unit_price) / 100;
    const net = amount - vat;
    const lines = expenseAccount && mappings.accountsPayable && (vat === 0 || mappings.vatInputControl) && Number.isFinite(amount) && vat >= 0
      ? [{ accountId: expenseAccount, debit: net, credit: 0 }, ...(vat ? [{ accountId: mappings.vatInputControl, debit: vat, credit: 0 }] : []), { accountId: mappings.accountsPayable, debit: 0, credit: amount }]
      : undefined;
    await createFinancePostingEventTransactionally(pool, {
      sourceType: "purchase_entry", sourceId: String(row.id), eventType: req.body.status.toLowerCase(),
      sourcePayload: {
        category: row.category, total: row.total, vat: row.vat,
        quantity: row.quantity, unit_price: row.unit_price,
      },
      lines,
      reason: lines ? undefined : "Explicit purchase category, VAT-input, and accounts-payable mappings are required",
      description: `Purchase entry ${row.no || row.id}`, date: row.date,
    });
    // purchase_entries has no branch column, so the item is matched by name only.
    await postInventoryMovementTransactionally(pool, {
      sourceType: "purchase_entry", sourceId: String(row.id), eventType: "received_stock",
      createdBy: "system",
      lines: [{ itemName: row.item, quantity: Number(row.quantity) }],
    });
  } else if (req.body.status === "Paid") {
    await createFinancePostingEventTransactionally(pool, {
      sourceType: "purchase_entry", sourceId: String(rows[0].id), eventType: "paid",
      sourcePayload: { amount: rows[0].total },
      reason: "Purchase entry was marked Paid without a payment account or settlement reference",
      description: `Purchase entry settlement ${rows[0].no || rows[0].id}`, date: rows[0].date,
    });
  }
  res.json(camelize(rows[0]));
});

// ─── Goods Receiving Notes ──────────────────────────────────────────────────

router.get("/goods-receiving/account-options", async (_req, res) => {
  try {
    res.json(await loadChartAccountOptions());
  } catch {
    res.status(500).json({ error: "Failed to load chart of accounts." });
  }
});

router.get("/goods-receiving", async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM goods_receiving ORDER BY date DESC, id DESC"
  );
  res.json(camelize(rows));
});

router.post("/goods-receiving", async (req, res) => {
  const { vendor, branch, poRef, date, remarks, lines } = req.body;
  const requestedAccountId = typeof req.body.accountId === "string" ? req.body.accountId.trim() : "";
  const accountId = requestedAccountId || null;

  if (accountId) {
    const { rows: matchingAccounts } = await pool.query(
      "SELECT id FROM accounts WHERE id=$1",
      [accountId],
    );
    if (!matchingAccounts.length) {
      res.status(400).json({ error: "Choose an account from the chart of accounts." });
      return;
    }
  }

  const { rows: last } = await pool.query(
    "SELECT no FROM goods_receiving ORDER BY id DESC LIMIT 1"
  );
  let nextNo = "GRN-2026-001";
  if (last.length > 0) {
    const match = last[0].no.match(/GRN-\d{4}-(\d+)/);
    if (match) nextNo = `GRN-2026-${String(parseInt(match[1]) + 1).padStart(3, "0")}`;
  }

  const { rows } = await pool.query(
    `INSERT INTO goods_receiving (no, date, po_ref, vendor, branch, account_id, status, lines, remarks)
     VALUES ($1,$2,$3,$4,$5,$6,'Draft',$7,$8) RETURNING *`,
    [nextNo, date || new Date().toISOString().slice(0, 10), poRef || "", vendor, branch, accountId, JSON.stringify(lines || []), remarks || ""]
  );
  res.status(201).json(camelize(rows[0]));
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
      `SELECT id, no, date, vendor, branch, status, lines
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
    const returnLines: Array<Record<string, string | number>> = [];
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
    await postInventoryMovement(client, {
      sourceType: "goods_receiving_return", sourceId: String(id), eventType: "recorded",
      branch: source.branch, createdBy: req.staff.name,
      lines: returnLines.map((line) => ({
        itemName: String(line.item), quantity: -Number(line.returnedQty), unit: String(line.unit), unitCost: Number(line.unitCost),
      })),
    });
    await client.query("COMMIT");
    res.status(201).json(camelize(rows[0]));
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
  if (!valid.includes(req.body.status)) return res.status(400).json({ error: "Invalid status" });
  const { rows: currentRows } = await pool.query(
    "SELECT * FROM goods_receiving WHERE id=$1",
    [req.params.id],
  );
  if (!currentRows.length) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (currentRows[0].status === req.body.status) {
    res.json(camelize(currentRows[0]));
    return;
  }
  const { rows } = await pool.query(
    "UPDATE goods_receiving SET status=$1 WHERE id=$2 RETURNING *",
    [req.body.status, req.params.id]
  );
  if (!rows.length) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (req.body.status === "Posted") {
    await createFinancePostingEventTransactionally(pool, {
      sourceType: "goods_receiving", sourceId: String(rows[0].id), eventType: "posted",
      reason: "Goods receiving lines do not provide a reliable valued purchase linkage",
      description: `Goods receiving ${rows[0].no || rows[0].id}`, date: rows[0].date,
    });
    const grnLines = Array.isArray(rows[0].lines) ? rows[0].lines : [];
    await postInventoryMovementTransactionally(pool, {
      sourceType: "goods_receiving", sourceId: String(rows[0].id), eventType: "posted",
      branch: rows[0].branch, createdBy: "system",
      lines: grnLines.map((line: any) => ({
        itemName: String(line.item ?? ""),
        quantity: Number(line.receivedQty ?? line.received_qty ?? 0),
        unit: line.unit,
        unitCost: Number(line.unitCost ?? line.unit_cost ?? 0) || undefined,
      })).filter((line: any) => line.itemName && Number.isFinite(line.quantity) && line.quantity > 0),
    });
  }
  res.json(camelize(rows[0]));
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
