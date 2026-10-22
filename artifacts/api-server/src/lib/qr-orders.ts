import { assertJournalScope } from "./accounting-rules";
import type { FinancePostingClient } from "./finance-posting";

export const qrRequestResponse = (row: any) => ({
  id: row.id, tableId: row.table_id, tableNumber: row.table_number, branch: row.branch,
  items: row.items, total: Number(row.total), status: row.status,
  orderId: row.order_id ?? null, createdAt: new Date(row.created_at).toISOString(),
});

export async function lockQrCheckout(client: FinancePostingClient, staff: any, id: unknown, items: any[], branch: string, tableId: string) {
  if (id === undefined) return;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw Object.assign(new Error("Invalid QR request"), { statusCode: 400 });
  }
  const row = (await client.query("SELECT * FROM qr_order_requests WHERE id=$1 FOR UPDATE", [id])).rows[0];
  if (!row) throw Object.assign(new Error("QR request not found"), { statusCode: 404 });
  assertJournalScope(staff, row);
  if (row.status !== "Pending") throw Object.assign(new Error("This QR request was already checked out or rejected"), { statusCode: 409 });
  if (row.branch !== branch || row.table_id !== tableId) {
    throw Object.assign(new Error("Select the QR request's branch and table before checkout"), { statusCode: 409 });
  }
  const shape = (lines: any[]) => lines.map(line => [String(line.itemId), Number(line.quantity)]).sort((a,b) => String(a[0]).localeCompare(String(b[0])));
  if (JSON.stringify(shape(row.items)) !== JSON.stringify(shape(items))) {
    throw Object.assign(new Error("QR checkout must match the requested items and quantities. Reject it and create a separate sale for changes."), { statusCode: 409 });
  }
  const menu = (await client.query("SELECT id,price,available FROM menu_items WHERE id=ANY($1::text[])", [items.map(item => item.itemId)])).rows;
  if (items.some(item => !menu.some(row => row.id === item.itemId && row.available && Number(row.price) === Number(item.unitPrice)))) {
    throw Object.assign(new Error("Menu availability or prices changed. Reload the QR request before checkout."), { statusCode: 409 });
  }
}
