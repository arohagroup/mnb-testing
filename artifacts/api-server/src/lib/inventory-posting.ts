import { randomUUID } from "node:crypto";

export type InventoryPostingClient = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

export type InventoryPostingPool = InventoryPostingClient & {
  connect: () => Promise<InventoryPostingClient & { release: () => void }>;
};

export type InventoryMovementLine = {
  itemName: string;
  /** Signed delta: positive = stock in, negative = stock out. In `unit`, not the inventory item's unit. */
  quantity: number;
  unit?: string;
  unitCost?: number;
};

export interface InventoryMovementRequest {
  sourceType: string;
  sourceId: string;
  eventType: string;
  /** Omit when the source document has no branch; items are then matched by name only. */
  branch?: string;
  lines: InventoryMovementLine[];
  createdBy?: string;
}

const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

// There is no item master yet, so cross-table units are reconciled through this
// small, explicit conversion table rather than guessed. Anything outside these
// families is treated as incompatible and routed to review.
const UNIT_FAMILIES: Record<string, { base: string; factor: number }> = {
  g: { base: "kg", factor: 0.001 }, gram: { base: "kg", factor: 0.001 }, grams: { base: "kg", factor: 0.001 },
  kg: { base: "kg", factor: 1 }, kilogram: { base: "kg", factor: 1 }, kilograms: { base: "kg", factor: 1 },
  ml: { base: "l", factor: 0.001 }, milliliter: { base: "l", factor: 0.001 }, milliliters: { base: "l", factor: 0.001 },
  l: { base: "l", factor: 1 }, liter: { base: "l", factor: 1 }, liters: { base: "l", factor: 1 },
  pcs: { base: "pcs", factor: 1 }, pc: { base: "pcs", factor: 1 }, piece: { base: "pcs", factor: 1 }, pieces: { base: "pcs", factor: 1 },
};

export function convertQuantity(quantity: number, fromUnit: string | undefined, toUnit: string | undefined): number | undefined {
  if (!fromUnit || !toUnit || normalize(fromUnit) === normalize(toUnit)) return quantity;
  const from = UNIT_FAMILIES[normalize(fromUnit)];
  const to = UNIT_FAMILIES[normalize(toUnit)];
  if (!from || !to || from.base !== to.base) return undefined;
  return (quantity * from.factor) / to.factor;
}

async function findInventoryItem(client: InventoryPostingClient, itemName: string, branch: string | undefined) {
  if (branch) {
    const { rows } = await client.query(
      `SELECT * FROM inventory_items WHERE lower(trim(item))=$1 AND lower(trim(location))=$2 FOR UPDATE`,
      [normalize(itemName), normalize(branch)],
    );
    return rows;
  }
  const { rows } = await client.query(
    `SELECT * FROM inventory_items WHERE lower(trim(item))=$1 FOR UPDATE`,
    [normalize(itemName)],
  );
  return rows;
}

async function saveReview(
  client: InventoryPostingClient,
  existingId: string | undefined,
  request: InventoryMovementRequest,
  lineNo: number,
  line: InventoryMovementLine,
  reason: string,
) {
  const id = existingId ?? randomUUID();
  const result = await client.query(
    `INSERT INTO inventory_transactions
       (id,source_type,source_id,event_type,line_no,item_name,branch,quantity,unit,unit_cost,status,reason,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'NeedsReview',$11,$12)
     ON CONFLICT (source_type,source_id,event_type,line_no)
     DO UPDATE SET status='NeedsReview', reason=EXCLUDED.reason, updated_at=NOW()
     RETURNING *`,
    [id, request.sourceType, request.sourceId, request.eventType, lineNo, line.itemName, request.branch ?? "",
      line.quantity, line.unit ?? null, line.unitCost ?? null, reason, request.createdBy ?? "system"],
  );
  return result.rows[0];
}

/**
 * Posts one inventory-affecting event's lines atomically with the caller's
 * transaction. Mirrors finance-posting.ts: idempotent per (sourceType,
 * sourceId, eventType, lineNo) with an advisory lock, and anything that
 * can't be confidently resolved to exactly one inventory item (no match,
 * ambiguous match, or an unreconcilable unit) is parked as NeedsReview
 * instead of guessed. The caller must already own a transaction.
 */
export async function postInventoryMovement(client: InventoryPostingClient, request: InventoryMovementRequest) {
  const results: any[] = [];
  if (!request.lines.length) return results;
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    [`inventory_posting:${request.sourceType}:${request.sourceId}:${request.eventType}`],
  );
  for (const [lineNo, line] of request.lines.entries()) {
    const existing = await client.query(
      `SELECT * FROM inventory_transactions
       WHERE source_type=$1 AND source_id=$2 AND event_type=$3 AND line_no=$4 FOR UPDATE`,
      [request.sourceType, request.sourceId, request.eventType, lineNo],
    );
    if (existing.rows[0]?.status === "Posted") { results.push(existing.rows[0]); continue; }

    const matches = await findInventoryItem(client, line.itemName, request.branch);
    if (matches.length !== 1) {
      const reason = matches.length === 0
        ? `No inventory item named "${line.itemName}"${request.branch ? ` at branch "${request.branch}"` : ""} exists`
        : `Multiple inventory items named "${line.itemName}"${request.branch ? ` at branch "${request.branch}"` : ""} exist; cannot resolve which to adjust`;
      results.push(await saveReview(client, existing.rows[0]?.id, request, lineNo, line, reason));
      continue;
    }
    const item = matches[0];
    if (!Number.isFinite(line.quantity) || line.quantity === 0 || !Number.isFinite(Number(item.current_stock))) {
      results.push(await saveReview(client, existing.rows[0]?.id, request, lineNo, line,
        "A valid stock quantity and finite nonzero movement are required"));
      continue;
    }
    const deltaInItemUnit = convertQuantity(line.quantity, line.unit, item.unit);
    if (deltaInItemUnit === undefined) {
      results.push(await saveReview(client, existing.rows[0]?.id, request, lineNo, line,
        `"${line.itemName}" unit "${line.unit}" cannot be reconciled with inventory unit "${item.unit}"`));
      continue;
    }

    const newStock = Number(item.current_stock) + deltaInItemUnit;
    if (request.sourceType === "pos_order" && newStock < -0.0005) {
      results.push(await saveReview(client, existing.rows[0]?.id, request, lineNo, line, "Insufficient ingredient stock; stock was not reduced below zero"));
      continue;
    }
    const valuedUnitCost = request.sourceType === "pos_order"
      ? (item.unit_cost !== null && item.unit_cost !== "" && Number.isFinite(Number(item.unit_cost)) && Number(item.unit_cost) >= 0
        ? Number(item.unit_cost) * deltaInItemUnit / line.quantity : null)
      : line.unitCost ?? null;
    const newStatus = newStock <= 0 ? "Critical" : newStock <= Number(item.min_stock) ? "Low" : "OK";
    await client.query(`UPDATE inventory_items SET current_stock=$1, status=$2 WHERE id=$3`,
      [newStock.toFixed(3), newStatus, item.id]);

    const id = existing.rows[0]?.id ?? randomUUID();
    const posted = await client.query(
      `INSERT INTO inventory_transactions
         (id,source_type,source_id,event_type,line_no,item_name,branch,quantity,unit,unit_cost,inventory_item_id,status,reason,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Posted',NULL,$12)
       ON CONFLICT (source_type,source_id,event_type,line_no)
       DO UPDATE SET status='Posted', reason=NULL, inventory_item_id=EXCLUDED.inventory_item_id,
         unit_cost=EXCLUDED.unit_cost, updated_at=NOW()
       RETURNING *`,
      [id, request.sourceType, request.sourceId, request.eventType, lineNo, line.itemName, request.branch ?? item.location,
        line.quantity, line.unit ?? null, valuedUnitCost, item.id, request.createdBy ?? "system"],
    );
    results.push(posted.rows[0]);
  }
  return results;
}

export interface SoldItem { name: string; quantity: number }

/**
 * Explodes sold menu items into raw-ingredient consumption via `recipes`.
 * A menu item with no matching recipe consumes nothing — there is no way to
 * know its ingredients, so silently skipping (rather than guessing) is the
 * conservative choice here, same as everywhere else in this module.
 */
export async function buildRecipeConsumptionLines(
  client: InventoryPostingClient,
  items: SoldItem[],
): Promise<InventoryMovementLine[]> {
  const lines: InventoryMovementLine[] = [];
  for (const sold of items) {
    if (!sold?.name || !Number.isFinite(sold.quantity) || sold.quantity <= 0) continue;
    const { rows } = await client.query(
      `SELECT * FROM recipes WHERE lower(trim(menu_item))=$1 LIMIT 1`,
      [normalize(sold.name)],
    );
    const recipe = rows[0];
    if (!recipe) continue;
    const ingredients: any[] = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
    const yieldPortions = Number(recipe.yield_portions) || 1;
    for (const ingredient of ingredients) {
      const perPortion = Number(ingredient.quantity) / yieldPortions;
      if (!Number.isFinite(perPortion)) continue;
      lines.push({ itemName: String(ingredient.name), quantity: -(perPortion * sold.quantity), unit: ingredient.unit });
    }
  }
  return lines;
}

/** Use this for hooks that do not already own a transaction; keeps the stock
 * update and ledger row atomic. */
export async function postInventoryMovementTransactionally(
  pool: InventoryPostingPool,
  request: InventoryMovementRequest,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await postInventoryMovement(client, request);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** True if every line of a movement posted (no line needed review). */
export function allInventoryLinesPosted(results: Array<{ status?: string }>) {
  return results.every((row) => row.status === "Posted");
}
