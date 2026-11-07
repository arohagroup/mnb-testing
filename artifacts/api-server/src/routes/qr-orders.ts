import { Router } from "express";
import { pool } from "@workspace/db";
import { SubmitQrOrderBody } from "@workspace/api-zod";
import { assertJournalScope } from "../lib/accounting-rules";
import { calculatePosTax, loadTaxSettings } from "../lib/tax-calculations";
import { qrRequestResponse } from "../lib/qr-orders";

export const publicQrRouter = Router();
export const staffQrRouter = Router();
publicQrRouter.get("/public/qr-menu", async (req, res): Promise<void> => {
  try {
    const table = (await pool.query("SELECT id,number,location FROM restaurant_tables WHERE id=$1", [String(req.query.table ?? "")])).rows[0];
    if (!table) { res.status(404).json({ error: "This table QR code is invalid. Please ask a staff member." }); return; }
    const menu = (await pool.query(
      "SELECT id,name,category_name,price,vat_treatment FROM menu_items WHERE available=true AND vat_treatment IN ('standard','zero') ORDER BY category_name,name",
    )).rows;
    res.set("Cache-Control", "no-store").json({ tableId: table.id, tableNumber: table.number, branch: table.location,
      items: menu.map(row => ({ id: row.id, name: row.name, category: row.category_name, price: Number(row.price) })) });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});
publicQrRouter.post("/public/qr-orders", async (req, res): Promise<void> => {
  const parsed = SubmitQrOrderBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Choose between 1 and 30 menu items with quantities from 1 to 20." }); return; }
  const body = parsed.data;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`qr-request:${body.tableId}`]);
    const table = (await client.query("SELECT id,number,location FROM restaurant_tables WHERE id=$1", [body.tableId])).rows[0];
    if (!table) throw Object.assign(new Error("Table not found"), { statusCode: 404 });
    if (new Set(body.items.map(item => item.itemId)).size !== body.items.length) throw Object.assign(new Error("Duplicate menu item"), { statusCode: 400 });
    const existing = (await client.query("SELECT * FROM qr_order_requests WHERE id=$1", [body.requestId])).rows[0];
    if (existing) {
      const shape = (items: any[]) => items.map(item => [item.itemId,item.quantity]).sort();
      if (existing.table_id !== body.tableId || JSON.stringify(shape(existing.items)) !== JSON.stringify(shape(body.items))) {
        throw Object.assign(new Error("Request ID is already used for another order"), { statusCode: 409 });
      }
      await client.query("COMMIT"); res.status(201).json(qrRequestResponse(existing)); return;
    }
    const count = (await client.query(
      "SELECT count(*) FROM qr_order_requests WHERE table_id=$1 AND created_at>now()-interval '1 hour'", [body.tableId],
    )).rows[0];
    if (Number(count.count) >= 20) throw Object.assign(new Error("Too many requests for this table. Please ask a staff member."), { statusCode: 429 });
    const menu = (await client.query(
      "SELECT id,name,category_name,price,vat_treatment FROM menu_items WHERE id=ANY($1::text[]) AND available=true",
      [body.items.map(item => item.itemId)],
    )).rows;
    if (menu.length !== body.items.length) throw Object.assign(new Error("Some items are no longer available. Refresh the menu."), { statusCode: 409 });
    if (menu.some(item => item.vat_treatment !== "standard" && item.vat_treatment !== "zero")) {
      throw Object.assign(new Error("Some menu items need a tax rate selected in Menu Management."), { statusCode: 409 });
    }
    const items = body.items.map(line => {
      const item = menu.find(item => item.id === line.itemId)!;
      return { ...line, name: item.name, category: item.category_name, vatTreatment: item.vat_treatment, unitPrice: Number(item.price) };
    });
    const tax = calculatePosTax(await loadTaxSettings(client), { items, discountPercent: 0, orderType: "dine-in" });
    const result = (await client.query(
      `INSERT INTO qr_order_requests(id,table_id,table_number,branch,items,total)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [body.requestId, table.id, table.number, table.location, JSON.stringify(items), tax.total],
    )).rows[0];
    await client.query("COMMIT");
    res.status(201).json(qrRequestResponse(result));
  } catch (error: any) { await client.query("ROLLBACK"); res.status(error.statusCode ?? 500).json({ error: error.message }); }
  finally { client.release(); }
});
staffQrRouter.get("/qr-order-requests", async (req, res): Promise<void> => {
  try {
    const rows = (await pool.query("SELECT * FROM qr_order_requests WHERE status='Pending' ORDER BY created_at")).rows;
    const permitted = rows.filter(row => { try { assertJournalScope(req.staff,row); return true; } catch { return false; } });
    res.set("Cache-Control","no-store").json(permitted.map(qrRequestResponse));
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});
staffQrRouter.post("/qr-order-requests/:id/reject", async (req, res): Promise<void> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const row = (await client.query("SELECT * FROM qr_order_requests WHERE id=$1 FOR UPDATE", [req.params.id])).rows[0];
    if (!row) throw Object.assign(new Error("Request not found"), { statusCode: 404 });
    assertJournalScope(req.staff,row);
    if (row.status !== "Pending") throw Object.assign(new Error("Only pending requests can be rejected"), { statusCode: 409 });
    const updated = (await client.query("UPDATE qr_order_requests SET status='Rejected',updated_at=now() WHERE id=$1 RETURNING *", [row.id])).rows[0];
    await client.query("COMMIT"); res.json(qrRequestResponse(updated));
  } catch (error: any) { await client.query("ROLLBACK"); res.status(error.statusCode ?? 500).json({ error: error.message }); }
  finally { client.release(); }
});
