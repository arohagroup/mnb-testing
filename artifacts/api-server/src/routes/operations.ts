import { Router } from "express";
import { db } from "@workspace/db";
import { orders, restaurantTables, inventoryItems } from "@workspace/db/schema";
import { eq, and, gte, inArray, sql } from "drizzle-orm";
import { pool } from "@workspace/db";
import { randomUUID } from "node:crypto";
import { CreateOrderBody } from "@workspace/api-zod";
import { assignedBranch } from "../middlewares/authorization";
import { validatePaymentAllocations } from "../lib/pos-payments";
import { buildPosOrderLines, createFinancePostingEvent } from "../lib/finance-posting";
import { postPosConsumption } from "../lib/pos-consumption";
import { lockQrCheckout } from "../lib/qr-orders";
import { calculatePosTax, loadTaxSettings } from "../lib/tax-calculations";

const router = Router();

export function parseInventoryNumber(value: unknown, field: string, defaultValue?: number):
  { ok: true; value: number } | { ok: false; error: string } {
  if (value === undefined && defaultValue !== undefined) return { ok: true, value: defaultValue };
  if (typeof value !== "number" && typeof value !== "string") {
    return { ok: false, error: `${field} must be a valid non-negative number.` };
  }
  if (typeof value === "string" && !value.trim()) {
    return { ok: false, error: `${field} must be a valid non-negative number.` };
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, error: `${field} must be a valid non-negative number.` };
  }
  return { ok: true, value: parsed };
}
const getTodayDate = () => new Date().toISOString().slice(0, 10);
import { reportingStartDate } from "../lib/reporting-start-date";
const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// ── /api/operations/stats?location=all|<name> ─────────────────────────
router.get("/operations/stats", async (req, res) => {
  const REPORT_START_DATE = await reportingStartDate(pool);
  const loc = assignedBranch(req) ?? (req.query.location as string) ?? "all";
  const isAll = loc === "all";
  const today = getTodayDate();

  // Today's revenue + order count
  const revenueRows = await db
    .select({
      revenue: sql<string>`COALESCE(SUM(CASE WHEN ${orders.status} = 'Served' THEN ${orders.amount} ELSE 0 END), 0)`,
      totalOrders: sql<number>`COUNT(*)`,
    })
    .from(orders)
    .where(
      isAll
        ? and(eq(orders.date, today), gte(orders.date, REPORT_START_DATE))
        : and(eq(orders.date, today), eq(orders.location, loc), gte(orders.date, REPORT_START_DATE))
    );

  // Table stats
  const tableRows = await db
    .select({ status: restaurantTables.status })
    .from(restaurantTables)
    .where(isAll ? undefined : eq(restaurantTables.location, loc));

  const occupied  = tableRows.filter(t => t.status === "Occupied").length;
  const reserved  = tableRows.filter(t => t.status === "Reserved").length;
  const available = tableRows.filter(t => t.status === "Available").length;

  // Inventory alert count
  const invRows = await db
    .select({ id: inventoryItems.id })
    .from(inventoryItems)
    .where(
      isAll
        ? inArray(inventoryItems.status, ["Critical", "Low"])
        : and(
            eq(inventoryItems.location, loc),
            inArray(inventoryItems.status, ["Critical", "Low"])
          )
    );

  res.json({
    revenue: Math.round(Number(revenueRows[0]?.revenue ?? 0) * 1000) / 1000,
    totalOrders: Number(revenueRows[0]?.totalOrders ?? 0),
    activeTables: occupied + reserved,
    occupiedTables: occupied,
    availableTables: available,
    inventoryAlerts: invRows.length,
  });
});

// ── /api/operations/revenue-trend?location=all|<name> ────────────────
router.get("/operations/revenue-trend", async (req, res) => {
  const REPORT_START_DATE = await reportingStartDate(pool);
  const loc = assignedBranch(req) ?? (req.query.location as string) ?? "all";
  const isAll = loc === "all";

  const rows = await db
    .select({
      dayOfWeek: orders.dayOfWeek,
      revenue: sql<string>`SUM(${orders.amount})`,
    })
    .from(orders)
    .where(
      isAll
        ? and(gte(orders.date, REPORT_START_DATE), eq(orders.status, "Served"))
        : and(gte(orders.date, REPORT_START_DATE), eq(orders.location, loc), eq(orders.status, "Served"))
    )
    .groupBy(orders.dayOfWeek);

  const map: Record<string, number> = {};
  for (const r of rows) map[r.dayOfWeek] = Math.round(Number(r.revenue) * 1000) / 1000;

  const trend = rows.length
    ? DAY_ORDER.map(name => ({ name, revenue: map[name] ?? 0 }))
    : [];
  res.json(trend);
});

// ── /api/operations/orders?location=all|<name> ───────────────────────
router.get("/operations/orders", async (req, res) => {
  const REPORT_START_DATE = await reportingStartDate(pool);
  const loc = assignedBranch(req) ?? (req.query.location as string) ?? "all";
  const isAll = loc === "all";
  const today = getTodayDate();

  const rows = await db
    .select()
    .from(orders)
    .where(
      isAll
        ? and(eq(orders.date, today), gte(orders.date, REPORT_START_DATE))
        : and(eq(orders.date, today), eq(orders.location, loc), gte(orders.date, REPORT_START_DATE))
    )
    .limit(12);

  res.json(
    rows.map(o => ({
      id: o.orderNo,
      restaurant: o.location,
      table: o.tableNo,
      amount: Number(o.amount),
      status: o.status,
    }))
  );
});

// ── /api/operations/location-performance ─────────────────────────────
router.get("/operations/location-performance", async (req, res) => {
  const REPORT_START_DATE = await reportingStartDate(pool);
  const requestedLocation = String(req.query.location ?? "all");
  const branch = assignedBranch(req) ?? (requestedLocation !== "all" ? requestedLocation : null);
  const rows = await db
    .select({
      name: orders.location,
      revenue: sql<string>`SUM(${orders.amount})`,
    })
    .from(orders)
    .where(
      branch
        ? and(gte(orders.date, REPORT_START_DATE), eq(orders.location, branch), eq(orders.status, "Served"))
        : and(gte(orders.date, REPORT_START_DATE), eq(orders.status, "Served"))
    )
    .groupBy(orders.location)
    .orderBy(sql`SUM(${orders.amount}) DESC`);

  res.json(rows.map(r => ({ name: r.name, revenue: Math.round(Number(r.revenue) * 1000) / 1000 })));
});

// ── /api/restaurant-tables?location=<name> ───────────────────────────
router.get("/restaurant-tables", async (req, res) => {
  const loc = assignedBranch(req) ?? (req.query.location as string) ?? "";
  const rows = await db
    .select()
    .from(restaurantTables)
    .where(loc && loc !== "all" ? eq(restaurantTables.location, loc) : undefined);

  res.json(
    rows.map(t => ({
      id: t.id,
      number: t.number,
      zone: t.zone,
      location: t.location,
      capacity: t.capacity,
      status: t.status,
      bill: t.bill ? Number(t.bill) : undefined,
      seated: t.seated ?? undefined,
      reservationName: t.reservationName ?? undefined,
      time: t.reservationTime ?? undefined,
    }))
  );
});

// ── GET /api/orders?location=all|<name>&status=all|<status> ──────────
router.get("/orders", async (req, res) => {
  try {
    const loc    = assignedBranch(req) ?? (req.query.location as string) ?? "all";
    const status = (req.query.status  as string) ?? "all";
    const params: any[] = [];
    const clauses: string[] = [];
    if (loc !== "all")    { params.push(loc);    clauses.push(`o.location=$${params.length}`); }
    if (status !== "all") { params.push(status); clauses.push(`o.status=$${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

    const { rows: itemTableCheck } = await pool.query(
      "SELECT to_regclass('public.order_items') IS NOT NULL AS available",
    );
    const itemFields = itemTableCheck[0]?.available
      ? `COALESCE(
           JSON_AGG(
             JSON_BUILD_OBJECT('name', oi.item_name, 'quantity', oi.quantity, 'unitPrice', oi.unit_price::float)
             ORDER BY oi.item_name
           ) FILTER (WHERE oi.id IS NOT NULL),
           '[]'::json
         ) AS items`
      : "'[]'::json AS items";
    const itemJoin = itemTableCheck[0]?.available
      ? "LEFT JOIN order_items oi ON oi.order_id = o.id"
      : "";
    const itemGroup = itemTableCheck[0]?.available
      ? ", o.id, o.order_no, o.date, o.day_of_week, o.location, o.table_no, o.amount, o.status"
      : "";
    const q = `
      SELECT
        o.id, o.order_no, o.date, o.day_of_week, o.location, o.table_no,
        o.amount::float AS amount, o.status,
        ${itemFields},
        COALESCE((
          SELECT JSON_AGG(JSON_BUILD_OBJECT(
            'payment_method_id', op.payment_method_id,
            'method_type', op.method_type,
            'method_name', op.method_name,
            'amount', op.amount::float,
            'tendered_amount', op.tendered_amount::float,
            'change_amount', op.change_amount::float,
            'reference', op.reference
          ) ORDER BY op.created_at)
          FROM order_payments op WHERE op.order_id = o.id
        ), '[]'::json) AS payments
      FROM orders o
      ${itemJoin}
      ${where}
      ${itemGroup ? `GROUP BY ${itemGroup.slice(2)}` : ""}
      ORDER BY o.date DESC, o.id DESC LIMIT 200
    `;
    const { rows } = await pool.query(q, params);
    res.json(rows);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── PATCH /api/restaurant-tables/:id ─────────────────────────────────
router.patch("/restaurant-tables/:id", async (req, res) => {
  const { status, bill, seated, reservationName, reservationTime } = req.body;
  const sets: string[] = [];
  const vals: any[] = [];
  let i = 1;
  if (status !== undefined)          { sets.push(`status=$${i++}`);           vals.push(status); }
  if (bill !== undefined)            { sets.push(`bill=$${i++}`);             vals.push(bill); }
  if (seated !== undefined)          { sets.push(`seated=$${i++}`);           vals.push(seated); }
  if (reservationName !== undefined) { sets.push(`reservation_name=$${i++}`); vals.push(reservationName); }
  if (reservationTime !== undefined) { sets.push(`reservation_time=$${i++}`); vals.push(reservationTime); }
  if (!sets.length) return res.status(400).json({ error: "Nothing to update" });
  vals.push(req.params.id);
  let where = `id=$${i}`;
  const branch = assignedBranch(req);
  if (branch) {
    vals.push(branch);
    where += ` AND location=$${++i}`;
  }
  const { rows } = await pool.query(
    `UPDATE restaurant_tables SET ${sets.join(",")} WHERE ${where} RETURNING *`, vals
  );
  if (!rows.length) return res.status(404).json({ error: "Not found" });
  res.json(rows[0]);
});

// ── POST /api/orders ──────────────────────────────────────────────────
router.post("/orders", async (req, res): Promise<void> => {
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid order or payment details.", details: parsed.error.flatten() });
    return;
  }

  const {
    tableNo, tableId, amount, paymentMode, payments, status = "Served",
    items, subtotal, discount, discountPercent, vat, serviceCharge, orderType,
  } = parsed.data;
  const location = assignedBranch(req) ?? parsed.data.location;
  if (!location) {
    res.status(400).json({ error: "A restaurant location is required." });
    return;
  }

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query("SELECT pg_advisory_xact_lock(6283740291)");
    await lockQrCheckout(client, req.staff, req.body.qrRequestId, items ?? [], location, tableId ?? "");

    let authoritativeAmount = Number(amount);
    let taxCalculation: ReturnType<typeof calculatePosTax> | undefined;
    if (items?.length) {
      try {
        const settings = await loadTaxSettings(client);
        const itemIds = [...new Set(items.map((item: any) => String(item.itemId)))];
        const { rows: menuRows } = await client.query(
          `SELECT id, vat_treatment
           FROM menu_items WHERE id = ANY($1::text[]) AND available = TRUE FOR SHARE`,
          [itemIds],
        );
        if (menuRows.length !== itemIds.length) {
          throw new Error("Some menu items are unavailable. Refresh the menu and try again.");
        }
        const menuById = new Map(menuRows.map((item: any) => [String(item.id), item.vat_treatment]));
        const requestedDiscountPercent = discountPercent ??
          (Number(subtotal) > 0 ? Number(discount ?? 0) / Number(subtotal) * 100 : 0);
        taxCalculation = calculatePosTax(settings, {
          items: items.map((item: any) => ({
            ...item,
            vatTreatment: menuById.get(String(item.itemId)),
          })),
          discountPercent: requestedDiscountPercent,
          orderType: orderType ?? "dine-in",
        });
      } catch (error: any) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        res.status(400).json({ error: error?.message ?? "POS tax settings could not be applied." });
        return;
      }
      authoritativeAmount = taxCalculation.total;
      if (authoritativeAmount <= 0 || Math.round(authoritativeAmount * 1000) !== Math.round(Number(amount) * 1000)) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        res.status(409).json({
          error: "The POS total changed after tax settings were applied. Refresh the checkout and confirm the new total.",
          expectedAmount: authoritativeAmount,
        });
        return;
      }
    }

    const methodIds = [...new Set(payments.map(payment => payment.paymentMethodId))];
    const { rows: configuredMethods } = await client.query(
      `SELECT id, name, type, enabled FROM payment_methods
       WHERE id = ANY($1::text[]) AND enabled = TRUE`,
      [methodIds],
    );
    const allocationResult = validatePaymentAllocations(
      paymentMode,
      authoritativeAmount,
      payments,
      configuredMethods,
    );
    if (!allocationResult.valid) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      res.status(400).json({ error: allocationResult.error });
      return;
    }

    if (tableId) {
      const { rows: updatedTables } = await client.query(
        `UPDATE restaurant_tables SET status = 'Available', bill = NULL
         WHERE id = $1 AND location = $2 RETURNING id`,
        [tableId, location],
      );
      if (!updatedTables.length) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        res.status(404).json({ error: "The selected table was not found at this location." });
        return;
      }
    }

    const { rows: sequenceRows } = await client.query(
      `SELECT COALESCE(MAX(substring(order_no from 5)::bigint), 0) AS last_order_number
       FROM orders
       WHERE order_no ~ '^ORD-[0-9]+$'`,
    );
    const lastOrderNumber = Number(sequenceRows[0]?.last_order_number ?? 0);
    const nextOrderNumber = lastOrderNumber + 1;
    const id = `ORD-${String(nextOrderNumber).padStart(5, "0")}`;
    const businessDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bahrain",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const businessDateForWeekday = new Date(`${businessDate}T12:00:00.000Z`);
    const dayOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][businessDateForWeekday.getUTCDay()];
    const roundedAmount = (Math.round(authoritativeAmount * 1000) / 1000).toFixed(3);
    const { rows } = await client.query(
      `INSERT INTO orders(id,order_no,date,day_of_week,location,table_no,amount,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [id, id, businessDate, dayOfWeek, location, tableNo, roundedAmount, status],
    );

    for (const payment of allocationResult.payments) {
      await client.query(
        `INSERT INTO order_payments(
           id, order_id, payment_method_id, method_type, method_name,
           amount, tendered_amount, change_amount, reference
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          id,
          payment.paymentMethodId,
          payment.methodType,
          payment.methodName,
          payment.amount.toFixed(3),
          payment.tenderedAmount.toFixed(3),
          payment.changeAmount.toFixed(3),
          payment.reference,
        ],
      );
    }

      const sourcePayload = {
        branch: location,
        amount: Number(rows[0].amount),
        items: taxCalculation?.items ?? items?.map((item: any) => ({
          itemId: item.itemId,
          name: item.name,
          category: item.category ?? "",
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
        })),
        subtotal: taxCalculation?.subtotal ?? (subtotal === undefined ? undefined : Number(subtotal)),
        discount: taxCalculation?.discount ?? (discount === undefined ? undefined : Number(discount)),
        discountPercent: taxCalculation?.discountPercent ?? (discountPercent === undefined ? undefined : Number(discountPercent)),
        vat: taxCalculation?.vat ?? (vat === undefined ? undefined : Number(vat)),
        itemVat: taxCalculation?.itemVat,
        serviceCharge: taxCalculation?.serviceCharge ?? (serviceCharge === undefined ? undefined : Number(serviceCharge)),
        serviceChargeVat: taxCalculation?.serviceChargeVat,
        netItems: taxCalculation?.netItems,
        vatInclusive: taxCalculation?.vatInclusive,
        taxSnapshot: taxCalculation?.taxSnapshot,
        orderType: taxCalculation?.orderType ?? orderType ?? "dine-in",
        payments: allocationResult.payments.map(payment => ({
          paymentMethodId: payment.paymentMethodId,
          methodType: payment.methodType,
          methodName: payment.methodName,
          amount: payment.amount,
          tenderedAmount: payment.tenderedAmount,
          reference: payment.reference,
        })),
      };
      const isServed = status === "Served";
      const posPosting = isServed
        ? await buildPosOrderLines(client, sourcePayload)
        : { lines: undefined, reason: "POS order is not served yet; finance posting will wait for finalization" };
      const financePosting = await createFinancePostingEvent(client, {
        sourceType: "pos_order", sourceId: id, eventType: isServed ? "served" : "awaiting_service",
        sourcePayload,
        lines: posPosting.lines,
        reason: posPosting.reason ?? "Required POS accounting mapping or detail is missing",
       description: `POS order ${id}`, date: businessDate, branch: location,
     });
    const costPosting = isServed ? await postPosConsumption(client, {
      id, branch: location, date: businessDate, items: sourcePayload.items ?? [], createdBy: req.staff?.name,
    }) : undefined;
    if (req.body.qrRequestId) await client.query(
      "UPDATE qr_order_requests SET status='CheckedOut',order_id=$1,updated_at=now() WHERE id=$2", [id, req.body.qrRequestId],
    );
    await client.query("COMMIT");
    transactionOpen = false;
    res.status(201).json({
      ...rows[0],
      financePosting, costPosting,
      amount: Number(rows[0].amount),
      payments: allocationResult.payments.map(payment => ({
        payment_method_id: payment.paymentMethodId,
        method_type: payment.methodType,
        method_name: payment.methodName,
        amount: payment.amount,
        tendered_amount: payment.tenderedAmount,
        change_amount: payment.changeAmount,
        reference: payment.reference,
      })),
    });
  } catch (error: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    req.log?.error({ err: error }, "Unable to complete POS order");
    res.status(error.statusCode ?? 500).json({ error: error.statusCode ? error.message : "The order could not be saved. No payment record was created." });
  } finally {
    client.release();
  }
});

// ── PATCH /api/orders/:id/status ─────────────────────────────────────
router.patch("/orders/:id/status", async (req, res) => {
  const { status } = req.body;
  const allowed = ["Preparing", "Ready", "Served"];
  if (!status || !allowed.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${allowed.join(", ")}` });
  }
  const branch = assignedBranch(req);
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const selectQuery = branch
      ? `SELECT * FROM orders WHERE id=$1 AND location=$2 FOR UPDATE`
      : `SELECT * FROM orders WHERE id=$1 FOR UPDATE`;
    const selectParams = branch ? [req.params.id, branch] : [req.params.id];
    const current = await client.query(selectQuery, selectParams);
    if (!current.rows[0]) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(404).json({ error: "Order not found" });
    }

    const order = current.rows[0];
    const updateQuery = branch
      ? `UPDATE orders SET status=$1 WHERE id=$2 AND location=$3 RETURNING *`
      : `UPDATE orders SET status=$1 WHERE id=$2 RETURNING *`;
    const updateParams = branch ? [status, req.params.id, branch] : [status, req.params.id];
    const updated = await client.query(updateQuery, updateParams);
    if (!updated.rows[0]) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(404).json({ error: "Order not found" });
    }

    // Only a newly served order can post. The creation-time snapshot lets a
    // later Ready/Preparing -> Served transition post without reconstructing
    // missing cart or tender details from mutable operational data.
    let financePosting;
    let costPosting;
    if (status === "Served" && order.status !== "Served") {
      const pending = await client.query(
        `SELECT * FROM finance_posting_events
         WHERE source_type=$1 AND source_id=$2 AND event_type=$3 FOR UPDATE`,
        ["pos_order", order.id, "awaiting_service"],
      );
      if (pending.rows[0]) {
        const rawPayload = pending.rows[0].source_payload;
        const sourcePayload = typeof rawPayload === "string" ? JSON.parse(rawPayload) : rawPayload;
        const posPosting = await buildPosOrderLines(client, sourcePayload);
        financePosting = await createFinancePostingEvent(client, {
          sourceType: "pos_order",
          sourceId: order.id,
          eventType: "served",
          sourcePayload,
          lines: posPosting.lines,
          reason: posPosting.reason ?? "Required POS accounting mapping or detail is missing",
          description: sourcePayload.description ?? `POS order ${order.id}`,
          date: sourcePayload.date ?? order.date,
          branch: sourcePayload.branch ?? order.location,
        });
        costPosting = await postPosConsumption(client, {
          id: order.id, branch: sourcePayload.branch ?? order.location, date: sourcePayload.date ?? order.date,
          items: sourcePayload.items ?? [], createdBy: req.staff?.name,
        });
        await client.query(`DELETE FROM finance_posting_events WHERE id=$1`, [pending.rows[0].id]);
      } else {
        financePosting = { status: "NeedsReview",
          reason: "No complete saved checkout snapshot is available. Review this older order manually; no accounting entry was guessed." };
      }
    }

    await client.query("COMMIT");
    transactionOpen = false;
    res.json({ ...updated.rows[0], financePosting, costPosting });
  } catch (error: any) {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    req.log.error({ err: error }, "Unable to update POS order status");
    res.status(500).json({ error: "The order status could not be updated." });
  } finally {
    client.release();
  }
});

// ── GET /api/inventory-items?location=all|<name>&category=<cat>&status=<s>&full=1 ──
router.get("/inventory-items", async (req, res) => {
  const loc      = (req.query.location as string) ?? "all";
  const category = (req.query.category as string) ?? "all";
  const status   = (req.query.status   as string) ?? "all";
  const full     = req.query.full === "1"; // if true, return all items; else only alerts

  const params: any[] = [];
  const clauses: string[] = [];
  if (loc !== "all")      { params.push(loc);      clauses.push(`location=$${params.length}`); }
  if (category !== "all") { params.push(category); clauses.push(`category=$${params.length}`); }
  if (status !== "all")   { params.push(status);   clauses.push(`status=$${params.length}`); }
  if (!full && loc === "all" && category === "all" && status === "all") {
    clauses.push(`status IN ('Critical','Low')`); // legacy dashboard view
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const { rows } = await pool.query(
    `SELECT * FROM inventory_items ${where} ORDER BY category, item`,
    params
  );
  res.json(rows);
});

// ── POST /api/inventory-items ─────────────────────────────────────────
router.post("/inventory-items", async (req, res) => {
  try {
    const { item, category, currentStock, minStock, unit, location, unitCost } = req.body;
    const stockInput = parseInventoryNumber(currentStock, "Current stock", 0);
    const minimumInput = parseInventoryNumber(minStock, "Minimum stock", 0);
    const costInput = parseInventoryNumber(unitCost, "Unit cost", 0);
    const invalid = [stockInput, minimumInput, costInput].find(value => !value.ok);
    if (invalid && !invalid.ok) { res.status(400).json({ error: invalid.error }); return; }
    if (stockInput.ok && stockInput.value !== 0) {
      res.status(400).json({ error: "Create the item with zero stock, then record opening stock through an approved Stock Adjustment." });
      return;
    }
    const { rows: cnt } = await pool.query("SELECT COUNT(*) FROM inventory_items");
    const seq = parseInt(cnt[0].count) + 1;
    const id = `INV-${String(seq).padStart(4, "0")}`;
    const stock = stockInput.ok ? stockInput.value : 0;
    const min   = minimumInput.ok ? minimumInput.value : 0;
    const cost  = costInput.ok ? costInput.value : 0;
    const st    = stock <= 0 ? "Critical" : stock <= min ? "Low" : "OK";
    const { rows } = await pool.query(
      `INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,location,status,unit_cost)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [id, item, category, String(stock), String(min), unit, location, st, cost.toFixed(3)]
    );
    res.status(201).json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

const normalizeInventoryKey = (value: unknown) =>
  String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const isCarStockUnit = (value: unknown) =>
  ["car", "carton", "cartons"].includes(normalizeInventoryKey(value));
const isLiterStockUnit = (value: unknown) =>
  ["l", "liter", "liters", "litre", "litres"].includes(normalizeInventoryKey(value));
const roundStockQuantity = (value: number) => Math.round(value * 1000) / 1000;
const inventoryRouteError = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

async function loadLitersPerCar(
  client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> },
  itemName: string,
  branchName: string,
  carUnit: string,
) {
  const { rows } = await client.query(
    `SELECT inventory_unit,receiving_unit,factor FROM inventory_item_unit_conversions
     WHERE item_key=$1 AND branch_key=$2 AND is_active=TRUE
       AND (
         (inventory_unit_key=$3 AND receiving_unit_key=ANY($4::text[]))
         OR (receiving_unit_key=$3 AND inventory_unit_key=ANY($4::text[]))
       )
     ORDER BY updated_at DESC LIMIT 1`,
    [
      normalizeInventoryKey(itemName),
      normalizeInventoryKey(branchName),
      normalizeInventoryKey(carUnit),
      ["l", "liter", "liters", "litre", "litres"],
    ],
  );
  const factor = Number(rows[0]?.factor);
  if (!Number.isFinite(factor) || factor <= 0) return undefined;
  const inventoryIsCar = normalizeInventoryKey(rows[0].inventory_unit ?? "") === normalizeInventoryKey(carUnit);
  return {
    litersPerCar: inventoryIsCar ? 1 / factor : factor,
    literUnit: inventoryIsCar ? String(rows[0].receiving_unit) : String(rows[0].inventory_unit),
  };
}

async function saveCarConversions(
  client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> },
  {
    itemName, branchName, carUnit, literUnit, litersPerCar, actor,
  }: { itemName: string; branchName: string; carUnit: string; literUnit: string; litersPerCar: number; actor?: string },
) {
  const conversions = [
    { inventoryUnit: carUnit, receivingUnit: literUnit, factor: 1 / litersPerCar },
    { inventoryUnit: literUnit, receivingUnit: carUnit, factor: litersPerCar },
  ];
  for (const conversion of conversions) {
    await client.query(
      `INSERT INTO inventory_item_unit_conversions
         (id,branch_key,branch_name,item_key,item_name,inventory_unit_key,inventory_unit,
          receiving_unit_key,receiving_unit,factor,is_active,created_by,updated_by,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,$11,$11,NOW())
       ON CONFLICT (item_key,inventory_unit_key,receiving_unit_key,branch_key)
       DO UPDATE SET branch_name=EXCLUDED.branch_name,item_name=EXCLUDED.item_name,
         inventory_unit=EXCLUDED.inventory_unit,receiving_unit=EXCLUDED.receiving_unit,
         factor=EXCLUDED.factor,is_active=TRUE,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
      [
        randomUUID(),
        normalizeInventoryKey(branchName),
        branchName,
        normalizeInventoryKey(itemName),
        itemName,
        normalizeInventoryKey(conversion.inventoryUnit),
        conversion.inventoryUnit,
        normalizeInventoryKey(conversion.receivingUnit),
        conversion.receivingUnit,
        String(conversion.factor),
        actor ?? null,
      ],
    );
  }
}

// ── PATCH /api/inventory-items/:id ───────────────────────────────────
router.patch("/inventory-items/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { item, category, minStock, unit, location, unitCost, carFactorLiters } = req.body;
    if (Object.hasOwn(req.body ?? {}, "currentStock")) {
      throw inventoryRouteError(400, "Current stock cannot be edited here. Use an approved Stock Adjustment so inventory and accounting stay in sync.");
    }
    const { rows: currentRows } = await client.query(
      "SELECT * FROM inventory_items WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    if (!currentRows.length) throw inventoryRouteError(404, "Not found");
    const current = currentRows[0];
    const currentQuantity = Number(current.current_stock);
    const currentMinimum = Number(current.min_stock);
    const currentCost = Number(current.unit_cost ?? 0);
    const oldUnit = String(current.unit ?? "");
    const nextUnit = String(unit ?? oldUnit);
    const unitChanged = normalizeInventoryKey(nextUnit) !== normalizeInventoryKey(oldUnit);
    const stockValuationLocked = !Number.isFinite(currentQuantity) || currentQuantity !== 0;
    let conversionRatio = 1;
    let convertedUnit = false;
    let litersPerCar: number | undefined;
    let literUnit = "l";

    if (carFactorLiters !== undefined) {
      const factorInput = parseInventoryNumber(carFactorLiters, "Liters per Car");
      if (!factorInput.ok || factorInput.value <= 0) {
        throw inventoryRouteError(400, "Enter a positive number of liters per Car.");
      }
      litersPerCar = factorInput.value;
    }

    if (isCarStockUnit(nextUnit)) {
      if (isLiterStockUnit(oldUnit)) {
        if (litersPerCar === undefined) {
          throw inventoryRouteError(400, "Enter the liters-per-Car factor before changing this item's stock unit.");
        }
        literUnit = oldUnit;
        conversionRatio = 1 / litersPerCar;
        convertedUnit = unitChanged;
      } else if (isCarStockUnit(oldUnit)) {
        const oldConversion = await loadLitersPerCar(client, current.item, current.location, oldUnit);
        if (oldConversion) {
          literUnit = oldConversion.literUnit;
          const nextFactor = litersPerCar ?? oldConversion.litersPerCar;
          if (litersPerCar !== undefined) {
            conversionRatio = oldConversion.litersPerCar / nextFactor;
            convertedUnit = Math.abs(conversionRatio - 1) > 0.0000001;
          }
          litersPerCar = nextFactor;
        } else if (litersPerCar !== undefined) {
          literUnit = "l";
        }
      } else {
        throw inventoryRouteError(400, "Car stock can only be converted from a liter-based stock unit.");
      }
    } else if (isCarStockUnit(oldUnit) && isLiterStockUnit(nextUnit) && unitChanged) {
      const oldConversion = await loadLitersPerCar(client, current.item, current.location, oldUnit);
      if (!oldConversion) {
        throw inventoryRouteError(409, "No saved Car-to-liter factor exists for this branch, so the stock unit cannot be safely changed.");
      }
      literUnit = nextUnit;
      litersPerCar = oldConversion.litersPerCar;
      conversionRatio = oldConversion.litersPerCar;
      convertedUnit = true;
    }

    if (unitChanged && !convertedUnit && stockValuationLocked) {
      throw inventoryRouteError(400,
        "With stock on hand, the stock unit can only be changed between liters and Car using a saved factor. Other unit changes require zero stock.");
    }
    if (convertedUnit && unitCost !== undefined && Number(unitCost) !== currentCost) {
      throw inventoryRouteError(400, "Unit cost is converted automatically with the stock unit. Save the unit conversion first, then edit other catalog values.");
    }
    if (convertedUnit && minStock !== undefined &&
        Math.abs(Number(minStock) - currentMinimum) > 0.000001) {
      throw inventoryRouteError(400, "Minimum stock is converted automatically with the stock unit. Save the unit conversion first, then edit the minimum.");
    }

    const minimumInput = parseInventoryNumber(minStock ?? current.min_stock, "Minimum stock");
    if (!minimumInput.ok) throw inventoryRouteError(400, minimumInput.error);
    const costInput = unitCost === undefined ? undefined : parseInventoryNumber(unitCost, "Unit cost");
    if (costInput && !costInput.ok) throw inventoryRouteError(400, costInput.error);

    let nextStock = currentQuantity;
    let nextMinimum = minimumInput.value;
    let nextCost = costInput?.ok ? costInput.value : currentCost;
    if (convertedUnit) {
      if (!Number.isFinite(currentQuantity) || currentQuantity < 0 ||
          !Number.isFinite(currentMinimum) || currentMinimum < 0 ||
          !Number.isFinite(currentCost) || currentCost < 0 ||
          !Number.isFinite(conversionRatio) || conversionRatio <= 0) {
        throw inventoryRouteError(409, "Current stock, minimum, or unit cost is invalid; no unit conversion was saved.");
      }
      const exactStock = currentQuantity * conversionRatio;
      if (Math.abs(exactStock * 1000 - Math.round(exactStock * 1000)) > 0.00001) {
        throw inventoryRouteError(409, "This factor would create stock more precise than 0.001. Choose a factor that converts the current stock cleanly.");
      }
      nextStock = roundStockQuantity(exactStock);
      if (currentQuantity > 0 && nextStock <= 0) {
        throw inventoryRouteError(409, "This factor would round positive stock down to zero. Choose a larger or more precise package factor.");
      }
      nextMinimum = roundStockQuantity(currentMinimum * conversionRatio);
      nextCost = nextStock > 0
        ? (currentQuantity * currentCost) / nextStock
        : currentCost / conversionRatio;
    }

    if (stockValuationLocked && !convertedUnit &&
        ((location !== undefined && location !== current.location) ||
         (unitCost !== undefined && Number(unitCost) !== currentCost))) {
      throw inventoryRouteError(400,
        "Branch and unit cost cannot be changed while stock is on hand. Use Stock Transfer for a branch move; correct the catalog cost only when on-hand stock is zero.");
    }

    const nextStatus = Number.isFinite(nextStock) && nextStock >= 0
      ? nextStock <= 0 ? "Critical" : nextStock <= nextMinimum ? "Low" : "OK"
      : current.status;
    const { rows } = await client.query(
      `UPDATE inventory_items
       SET item=$1,category=$2,current_stock=$3,min_stock=$4,unit=$5,location=$6,status=$7,unit_cost=$8
       WHERE id=$9 RETURNING *`,
      [
        item ?? current.item,
        category ?? current.category,
        String(nextStock),
        String(nextMinimum),
        nextUnit,
        location ?? current.location,
        nextStatus,
        String(nextCost),
        req.params.id,
      ],
    );

    const carUnitForMapping = isCarStockUnit(nextUnit)
      ? nextUnit
      : isCarStockUnit(oldUnit)
        ? oldUnit
        : undefined;
    if (carUnitForMapping && litersPerCar !== undefined) {
      await saveCarConversions(client, {
        itemName: String(item ?? current.item),
        branchName: String(location ?? current.location),
        carUnit: carUnitForMapping,
        literUnit,
        litersPerCar,
        actor: req.staff?.name,
      });
    }
    await client.query("COMMIT");
    return res.json(rows[0]);
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => undefined);
    return res.status(e.statusCode ?? 500).json({ error: e.message });
  } finally {
    client.release();
  }
});

export default router;
