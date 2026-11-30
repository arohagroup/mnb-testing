import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

export type CatalogClient = { query: (text: string, params?: any[]) => Promise<{ rows: any[] }> };
export const catalogKey = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
export const catalogError = (message: string, statusCode = 409) => Object.assign(new Error(message), { statusCode });

/** Parameterized adapter keeps catalog assignment on the PO's Drizzle transaction. */
export function catalogTransactionClient(tx: any): CatalogClient {
  return { query: (text, params = []) => tx.execute(sql.join(
    text.split(/(\$\d+)/g).filter(Boolean).map(part => /^\$\d+$/.test(part)
      ? sql`${params[Number(part.slice(1)) - 1]}` : sql.raw(part)), sql.raw(""),
  )) };
}

/** Caller owns a transaction. Never merges or relabels existing branch rows. */
export async function ensureCatalogStock(client: CatalogClient, catalogId: string, branch: string) {
  if (!branch || branch === "All Branches") throw catalogError("Choose an actual receiving branch.", 400);
  if (!(await client.query("SELECT name FROM branches WHERE name=$1 AND status='Active'", [branch])).rows.length) {
    throw catalogError("Choose an active receiving branch.", 400);
  }
  const catalog = (await client.query("SELECT * FROM inventory_catalog WHERE id=$1 AND is_active=true FOR SHARE", [catalogId])).rows[0];
  if (!catalog) throw catalogError("Choose an active catalog item.", 400);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`catalog_stock:${catalogId}:${catalogKey(branch)}`]);
  const existing = (await client.query(`SELECT * FROM inventory_items
    WHERE lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=$1
      AND lower(trim(location))=$2 ORDER BY id FOR UPDATE`, [catalog.name_key, catalogKey(branch)])).rows;
  if (existing.length) {
    if (existing.length !== 1 || existing[0].catalog_id !== catalogId) {
      throw catalogError(`${catalog.item} has unresolved legacy stock at ${branch}; review its identity before receiving it.`);
    }
    return existing[0];
  }
  return (await client.query(`INSERT INTO inventory_items
    (id,catalog_id,item,category,current_stock,min_stock,unit,location,status,unit_cost)
    VALUES($1,$2,$3,$4,'0','0',$5,$6,'Critical',0) RETURNING *`,
  [`INV-${randomUUID()}`, catalogId, catalog.item, catalog.category, catalog.unit, branch])).rows[0];
}

/** New purchasing documents retain identity; legacy names may use one existing branch row only. */
export async function bindCatalogLines(client: CatalogClient, branch: string, lines: any[]) {
  const bound = [];
  for (const raw of lines) {
    const item = String(raw.item ?? raw.description ?? "").trim();
    const explicitId = raw.catalogItemId ?? raw.catalogId;
    const candidates = (await client.query(`SELECT * FROM inventory_catalog
      WHERE ${explicitId ? "id=$1" : "name_key=$1"} AND is_active=true`,
    [explicitId || catalogKey(item)])).rows;
    const catalog = candidates[0];
    if (catalog) {
      if (catalogKey(catalog.item) !== catalogKey(item)) throw catalogError("The selected catalog ID does not match the item name.", 400);
      const stock = await ensureCatalogStock(client, String(catalog.id), branch);
      if (catalogKey(stock.item) !== catalogKey(item)) throw catalogError("The catalog item changed. Refresh and select it again.");
      bound.push({ ...raw, item, catalogItemId: String(catalog.id), inventoryItemId: stock.id });
    } else {
      if (explicitId) throw catalogError("The selected catalog item is unavailable.", 400);
      const legacy = (await client.query(`SELECT * FROM inventory_items
        WHERE lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=$1
        AND lower(trim(location))=$2`, [catalogKey(item), catalogKey(branch)])).rows;
      if (legacy.length !== 1) throw catalogError(`Create or review the catalog item "${item}" before assigning it to ${branch}.`, 400);
      bound.push({ ...raw, item, inventoryItemId: legacy[0].id });
    }
  }
  return bound;
}

/** PO branch/vendor/items/units and cumulative posted quantities are authoritative. */
export async function validateReceiptOrder(client: CatalogClient, receipt: any) {
  if (!receipt.po_ref && !receipt.poRef) return;
  const ref = receipt.po_ref || receipt.poRef;
  const orders = (await client.query("SELECT * FROM purchase_orders WHERE id=$1 OR no=$1 FOR UPDATE", [ref])).rows;
  if (orders.length !== 1) throw catalogError("Select an existing purchase order.", 400);
  const order = orders[0];
  if (!["Approved", "Sent", "Partially", "Received"].includes(order.status)) throw catalogError("The linked purchase order must be approved before receiving.");
  if (order.branch !== receipt.branch || catalogKey(order.vendor_name) !== catalogKey(receipt.vendor)) {
    throw catalogError("Receipt branch and supplier must match the purchase order.", 400);
  }
  const ordered = (await client.query("SELECT * FROM purchase_order_lines WHERE po_id=$1", [order.id])).rows;
  const prior = (await client.query(`SELECT lines FROM goods_receiving
    WHERE (po_ref=$1 OR po_ref=$2) AND status='Posted' AND id<>$3`,
  [order.id, order.no, receipt.id || 0])).rows.flatMap(row => row.lines || []);
  const key = (line: any) => `${catalogKey(line.item)}|${catalogKey(line.unit)}`;
  const capacity = new Map<string, number>();
  for (const line of ordered) capacity.set(key(line), (capacity.get(key(line)) || 0) + Number(line.qty));
  const used = new Map<string, number>();
  for (const line of [...prior, ...receipt.lines]) {
    const quantity = Number(line.receivedQty ?? line.received_qty ?? 0);
    if (quantity <= 0) continue;
    const matching = ordered.filter(candidate => key(candidate) === key(line));
    if (!matching.length || (line.catalogItemId && matching.some(candidate => candidate.catalog_id && candidate.catalog_id !== line.catalogItemId))) {
      throw catalogError("Receipt items, catalog identities and units must match the linked purchase order.", 400);
    }
    const prices = new Set(matching.map(candidate => Math.round(Number(candidate.unit_price ?? candidate.unitPrice) * 1000)));
    const receivedPrice = Math.round(Number(line.unitCost ?? line.unit_cost) * 1000);
    if (prices.size !== 1 || !prices.has(receivedPrice)) {
      throw catalogError(`${line.item}: receipt unit cost must match the PO unit price. Resolve ambiguous lines or price differences before posting.`);
    }
    used.set(key(line), (used.get(key(line)) || 0) + quantity);
    if (used.get(key(line))! > (capacity.get(key(line)) || 0) + 0.0005) {
      throw catalogError(`${line.item}: received quantity exceeds the purchase order's remaining quantity.`);
    }
  }
}
