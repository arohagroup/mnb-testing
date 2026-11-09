import { randomUUID } from "node:crypto";
import { ensureCatalogStock } from "./inventory-catalog";

export type InventoryPostingClient = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

export type InventoryPostingPool = InventoryPostingClient & {
  connect: () => Promise<InventoryPostingClient & { release: () => void }>;
};

export type InventoryMovementLine = {
  itemName: string;
  catalogItemId?: string;
  /** Stable item-master ID when the source document already selected an item. */
  inventoryItemId?: string;
  /** Signed delta: positive = stock in, negative = stock out. In `unit`, not the inventory item's unit. */
  quantity: number;
  unit?: string;
  unitCost?: number;
  /** Original source-document line index, used only to return posting metadata to its owner. */
  sourceLineIndex?: number;
  /** Snapshot used by GRN returns so later edits to a package factor cannot change old receipts. */
  unitConversionFactor?: number;
  unitConversionSourceUnit?: string;
  unitConversionInventoryUnit?: string;
  unitConversionMappingId?: string;
};

export interface InventoryMovementRequest {
  sourceType: string;
  sourceId: string;
  eventType: string;
  /** Omit when the source document has no branch; items are then matched by name only. */
  branch?: string;
  lines: InventoryMovementLine[];
  createdBy?: string;
  /** Hold every line for review instead of applying only the matched subset. */
  requireAllLinesPosted?: boolean;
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
  car: { base: "carton", factor: 1 }, carton: { base: "carton", factor: 1 }, cartons: { base: "carton", factor: 1 },
};

export function convertQuantity(quantity: number, fromUnit: string | undefined, toUnit: string | undefined): number | undefined {
  if (!fromUnit || !toUnit || normalize(fromUnit) === normalize(toUnit)) return quantity;
  const from = UNIT_FAMILIES[normalize(fromUnit)];
  const to = UNIT_FAMILIES[normalize(toUnit)];
  if (!from || !to || from.base !== to.base) return undefined;
  return (quantity * from.factor) / to.factor;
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
  if (!request.lines.length) return [];
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    [`inventory_posting:${request.sourceType}:${request.sourceId}:${request.eventType}`],
  );
  const lineNumbers = request.lines.map((_, index) => index);
  const existingResult = await client.query(
    `SELECT * FROM inventory_transactions
     WHERE source_type=$1 AND source_id=$2 AND event_type=$3 AND line_no=ANY($4::int[])
     FOR UPDATE`,
    [request.sourceType, request.sourceId, request.eventType, lineNumbers],
  );
  const existingByLine = new Map<number, any>(
    existingResult.rows.map(row => [Number(row.line_no), row]),
  );
  const resultByLine = new Map<number, any>();
  for (const [lineNo, existing] of existingByLine) {
    if (existing.status === "Posted") {
      const line = request.lines[lineNo];
      const hasLineMetadata = line?.sourceLineIndex !== undefined || line?.unitConversionFactor !== undefined;
      resultByLine.set(lineNo, hasLineMetadata ? {
        ...existing,
        ...(line?.sourceLineIndex !== undefined ? { sourceLineIndex: line.sourceLineIndex } : {}),
        ...(line?.unitConversionFactor
          ? {
              stockUnitConversion: {
              factor: line.unitConversionFactor,
              sourceUnit: line.unitConversionSourceUnit ?? line.unit,
              inventoryUnit: line.unitConversionInventoryUnit,
              mappingId: line.unitConversionMappingId,
              },
            }
          : {}),
      } : existing);
    }
  }

  const unresolvedLines = request.lines
    .map((line, lineNo) => ({ line, lineNo }))
    .filter(({ lineNo }) => existingByLine.get(lineNo)?.status !== "Posted");
  if (!unresolvedLines.length) {
    return request.lines.map((_, lineNo) => resultByLine.get(lineNo));
  }
  // Only explicit shared identities allocate new receipt stock. Negative
  // movements still require an existing branch stock record.
  for (const { line } of unresolvedLines) {
    if (line.catalogItemId && request.branch) {
      const stock = await ensureCatalogStock(client, line.catalogItemId, request.branch);
      line.inventoryItemId = String(stock.id);
    }
  }

  const normalizedNames = [...new Set(unresolvedLines.map(({ line }) => normalize(line.itemName)))];
  const requestedItemIds = [...new Set(unresolvedLines
    .map(({ line }) => String(line.inventoryItemId ?? "").trim())
    .filter(Boolean))];
  const itemResult = request.branch
    ? await client.query(
      `SELECT * FROM inventory_items
       WHERE (id::text=ANY($1::text[])
         OR lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=ANY($2::text[]))
         AND lower(regexp_replace(trim(location),'[[:space:]]+',' ','g'))=$3
       ORDER BY id FOR UPDATE`,
      [requestedItemIds, normalizedNames, normalize(request.branch)],
    )
    : await client.query(
      `SELECT * FROM inventory_items
       WHERE id::text=ANY($1::text[])
          OR lower(regexp_replace(trim(item),'[[:space:]]+',' ','g'))=ANY($2::text[])
       ORDER BY id FOR UPDATE`,
      [requestedItemIds, normalizedNames],
    );
  const itemsByName = new Map<string, any[]>();
  const itemsById = new Map<string, any>();
  for (const item of itemResult.rows) {
    itemsById.set(String(item.id), item);
    const name = normalize(item.item);
    const matches = itemsByName.get(name) ?? [];
    matches.push(item);
    itemsByName.set(name, matches);
  }

  const currentStockByItem = new Map<string, number>();
  const changedItems = new Map<string, { stock: string; status: string }>();
  const rowsToUpsert: any[] = [];
  const configuredConversions = new Map<string, any>();
  let conversionLookupLoaded = false;
  let conversionTableUnavailable = false;
  const loadConfiguredConversions = async () => {
    if (conversionLookupLoaded) return;
    conversionLookupLoaded = true;
    try {
      const { rows } = await client.query(
        `SELECT id,item_key,inventory_unit_key,receiving_unit_key,branch_key,factor
         FROM inventory_item_unit_conversions
         WHERE item_key=ANY($1::text[]) AND branch_key=$2 AND is_active=TRUE`,
        [normalizedNames, normalize(request.branch ?? "")],
      );
      for (const row of rows) {
        configuredConversions.set(
          `${normalize(row.item_key)}|${normalize(row.inventory_unit_key)}|${normalize(row.receiving_unit_key)}|${normalize(row.branch_key)}`,
          row,
        );
      }
    } catch (error: any) {
      if (error?.code === "42P01") conversionTableUnavailable = true;
      else throw error;
    }
  };
  for (const { line, lineNo } of unresolvedLines) {
    const existing = existingByLine.get(lineNo);
    const linkedItem = line.inventoryItemId ? itemsById.get(String(line.inventoryItemId)) : undefined;
    const matches = line.inventoryItemId
      ? linkedItem ? [linkedItem] : []
      : itemsByName.get(normalize(line.itemName)) ?? [];
    let reason: string | undefined;
    let item: any;
    if (matches.length !== 1) {
      reason = matches.length === 0
        ? line.inventoryItemId
          ? `Linked inventory item "${line.inventoryItemId}"${request.branch ? ` at branch "${request.branch}"` : ""} does not exist`
          : `No inventory item named "${line.itemName}"${request.branch ? ` at branch "${request.branch}"` : ""} exists`
        : `Multiple inventory items named "${line.itemName}"${request.branch ? ` at branch "${request.branch}"` : ""} exist; cannot resolve which to adjust`;
    } else {
      item = matches[0];
      if (line.inventoryItemId && normalize(item.item) !== normalize(line.itemName)) {
        reason = "The linked inventory item does not match the dispatch line";
      } else if (request.branch && normalize(item.location) !== normalize(request.branch)) {
        reason = `The linked inventory item is not at branch "${request.branch}"`;
      } else if (!Number.isFinite(line.quantity) || line.quantity === 0 || !Number.isFinite(Number(item.current_stock))) {
        reason = "A valid stock quantity and finite nonzero movement are required";
      } else {
        let deltaInItemUnit = convertQuantity(line.quantity, line.unit, item.unit);
        let appliedConversion: { factor: number; sourceUnit: string; inventoryUnit: string; mappingId?: string } | undefined;
        if (line.unitConversionFactor !== undefined) {
          const factor = Number(line.unitConversionFactor);
          const sourceUnit = String(line.unitConversionSourceUnit ?? line.unit ?? "");
          const inventoryUnit = String(line.unitConversionInventoryUnit ?? item.unit ?? "");
          if (!Number.isFinite(factor) || factor <= 0 ||
              normalize(sourceUnit) !== normalize(line.unit)) {
            deltaInItemUnit = undefined;
            reason = "The saved package conversion does not match this receipt's source and inventory units";
          } else if (normalize(inventoryUnit) === normalize(item.unit)) {
            deltaInItemUnit = line.quantity * factor;
            appliedConversion = {
              factor,
              sourceUnit,
              inventoryUnit,
              ...(line.unitConversionMappingId ? { mappingId: line.unitConversionMappingId } : {}),
            };
          } else {
            // A receipt/return can outlive a stock-unit conversion. Keep the
            // original source factor, then bridge its saved inventory unit to
            // the branch's current stock unit using the current item mapping.
            await loadConfiguredConversions();
            const rebase = configuredConversions.get(
              `${normalize(item.item)}|${normalize(item.unit)}|${normalize(inventoryUnit)}|${normalize(request.branch ?? item.location)}`,
            );
            const rebaseFactor = Number(rebase?.factor);
            if (rebase && Number.isFinite(rebaseFactor) && rebaseFactor > 0) {
              const effectiveFactor = factor * rebaseFactor;
              deltaInItemUnit = line.quantity * effectiveFactor;
              appliedConversion = {
                factor: effectiveFactor,
                sourceUnit,
                inventoryUnit: String(item.unit),
                mappingId: String(rebase.id),
              };
            } else {
              deltaInItemUnit = undefined;
              reason = `Saved receipt conversion targets "${inventoryUnit}", but no branch factor converts it to current stock unit "${item.unit}"`;
            }
          }
        } else if (deltaInItemUnit === undefined) {
          await loadConfiguredConversions();
          let mapping = configuredConversions.get(
            `${normalize(item.item)}|${normalize(item.unit)}|${normalize(line.unit)}|${normalize(request.branch ?? item.location)}`,
          );
          let sourceToMappingUnit = 1;
          if (!mapping) {
            for (const candidate of configuredConversions.values()) {
              if (normalize(candidate.item_key) !== normalize(item.item) ||
                  normalize(candidate.inventory_unit_key) !== normalize(item.unit) ||
                  normalize(candidate.branch_key) !== normalize(request.branch ?? item.location)) continue;
              const candidateUnit = String(candidate.receiving_unit_key ?? "");
              const compatibleFactor = convertQuantity(1, line.unit, candidateUnit);
              if (compatibleFactor === undefined) continue;
              mapping = candidate;
              sourceToMappingUnit = compatibleFactor;
              break;
            }
          }
          const factor = Number(mapping?.factor) * sourceToMappingUnit;
          if (mapping && Number.isFinite(factor) && factor > 0) {
            deltaInItemUnit = line.quantity * factor;
            appliedConversion = {
              factor,
              sourceUnit: String(line.unit ?? ""),
              inventoryUnit: String(item.unit ?? ""),
              mappingId: String(mapping.id),
            };
          }
        }
        if (deltaInItemUnit !== undefined && appliedConversion) {
          const roundedMovement = Number(deltaInItemUnit.toFixed(3));
          if (roundedMovement === 0 && deltaInItemUnit !== 0) {
            deltaInItemUnit = undefined;
            reason = "The converted movement is smaller than the inventory precision of 0.001; no stock was changed";
          } else {
            deltaInItemUnit = roundedMovement;
          }
        }
        if (deltaInItemUnit === undefined) {
          reason ??= conversionTableUnavailable
            ? "Package conversion setup is not installed; apply the inventory package-conversion database migration"
            : `"${line.itemName}" receipt unit "${line.unit}" cannot be reconciled with inventory unit "${item.unit}" at ${request.branch ?? item.location}. An administrator must set this branch's package factor before posting`;
        } else {
          const currentStock = currentStockByItem.get(String(item.id)) ?? Number(item.current_stock);
          const newStock = currentStock + deltaInItemUnit;
          if (["pos_order", "invoice_dispatch", "wastage", "goods_receiving_return"].includes(request.sourceType) && newStock < -0.0005) {
            reason = "Insufficient stock; stock was not reduced below zero";
          } else {
            currentStockByItem.set(String(item.id), newStock);
            const newStatus = newStock <= 0 ? "Critical" : newStock <= Number(item.min_stock) ? "Low" : "OK";
            changedItems.set(String(item.id), { stock: newStock.toFixed(3), status: newStatus });
            const valuedUnitCost = request.sourceType === "pos_order"
              ? (item.unit_cost !== null && item.unit_cost !== "" && Number.isFinite(Number(item.unit_cost)) && Number(item.unit_cost) >= 0
                ? Number(item.unit_cost) * deltaInItemUnit / line.quantity : null)
              : line.unitCost ?? null;
            rowsToUpsert.push({
              id: existing?.id ?? randomUUID(),
              lineNo,
              line,
              branch: request.branch ?? item.location,
              transactionQuantity: appliedConversion ? deltaInItemUnit : line.quantity,
              transactionUnit: appliedConversion ? item.unit : line.unit,
              unitCost: appliedConversion
                ? request.sourceType === "pos_order"
                  ? (item.unit_cost !== null && Number.isFinite(Number(item.unit_cost))
                    ? Number(item.unit_cost)
                    : null)
                  : line.unitCost === undefined || line.unitCost === null
                    ? null
                    : Number((Number(line.unitCost) / (deltaInItemUnit / line.quantity)).toFixed(3))
                : valuedUnitCost,
              inventoryItemId: item.id,
              appliedConversion,
              status: "Posted",
              reason: null,
            });
            continue;
          }
        }
      }
    }
    rowsToUpsert.push({
      id: existing?.id ?? randomUUID(),
      lineNo,
      line,
      branch: request.branch ?? "",
      unitCost: line.unitCost ?? null,
      inventoryItemId: null,
      status: "NeedsReview",
      reason,
    });
  }

  if (request.requireAllLinesPosted && rowsToUpsert.some(row => row.status !== "Posted")) {
    const blockers = [...new Set(rowsToUpsert
      .filter(row => row.status !== "Posted")
      .map(row => row.reason)
      .filter(Boolean))].join("; ");
    const alreadyPostedCount = [...existingByLine.values()].filter(row => row.status === "Posted").length;
    const holdReason = alreadyPostedCount
      ? "Some ingredient lines were already posted; remaining lines are held for review to avoid extending a partial movement."
      : `Full ingredient movement held because ${blockers || "one or more lines require review"}.`;
    changedItems.clear();
    for (const row of rowsToUpsert) {
      if (row.status === "Posted") {
        row.status = "NeedsReview";
        row.reason = holdReason;
      }
    }
  }

  // A new catalog stock row starts with no cost. Value only new receipts at
  // this branch's weighted average; never rewrite a posted movement.
  const receiptCosts = new Map<string, { quantity: number; value: number }>();
  if (request.sourceType === "goods_receiving") {
    for (const row of rowsToUpsert) {
      if (row.status !== "Posted" || !row.inventoryItemId) continue;
      const item = itemsById.get(String(row.inventoryItemId));
      if (!item?.catalog_id || Number(row.line.quantity) <= 0 || !Number.isFinite(Number(row.line.unitCost))) continue;
      const prior = receiptCosts.get(String(item.id)) ?? {
        quantity: Number(item.current_stock), value: Number(item.current_stock) * Number(item.unit_cost || 0),
      };
      prior.quantity += Number(row.transactionQuantity ?? row.line.quantity);
      prior.value += Number(row.line.quantity) * Number(row.line.unitCost);
      receiptCosts.set(String(item.id), prior);
    }
  }
  if (changedItems.size) {
    const updateValues: any[] = [];
    const updateRows = [...changedItems.entries()];
    const updateTuples = updateRows.map(([id, value], index) => {
      const offset = index * 3;
      updateValues.push(id, value.stock, value.status);
      return `($${offset + 1}::text,$${offset + 2}::text,$${offset + 3}::text)`;
    });
    await client.query(
      `UPDATE inventory_items AS item
       SET current_stock=data.current_stock,status=data.status
       FROM (VALUES ${updateTuples.join(",")}) AS data(id,current_stock,status)
       WHERE item.id=data.id`,
      updateValues,
    );
    for (const [id, value] of receiptCosts) {
      if (changedItems.has(id) && value.quantity > 0) await client.query(
        "UPDATE inventory_items SET unit_cost=$1 WHERE id=$2",
        [(value.value / value.quantity).toFixed(3), id],
      );
    }
  }

  const insertValues: any[] = [];
  const insertColumns = 14;
  const insertTuples = rowsToUpsert.map((row, index) => {
    const offset = index * insertColumns;
    insertValues.push(
      row.id,
      request.sourceType,
      request.sourceId,
      request.eventType,
      row.lineNo,
      row.line.itemName,
      row.branch,
      row.transactionQuantity ?? row.line.quantity,
      row.transactionUnit ?? row.line.unit ?? null,
      row.unitCost,
      row.inventoryItemId,
      row.status,
      row.reason,
      request.createdBy ?? "system",
    );
    return `(${Array.from({ length: insertColumns }, (_, column) => `$${offset + column + 1}`).join(",")})`;
  });
  const postedResult = await client.query(
    `INSERT INTO inventory_transactions
       (id,source_type,source_id,event_type,line_no,item_name,branch,quantity,unit,unit_cost,inventory_item_id,status,reason,created_by)
     VALUES ${insertTuples.join(",")}
     ON CONFLICT (source_type,source_id,event_type,line_no)
     DO UPDATE SET
       status=EXCLUDED.status,
       reason=EXCLUDED.reason,
       inventory_item_id=CASE WHEN EXCLUDED.status='Posted' THEN EXCLUDED.inventory_item_id ELSE inventory_transactions.inventory_item_id END,
       unit_cost=CASE WHEN EXCLUDED.status='Posted' THEN EXCLUDED.unit_cost ELSE inventory_transactions.unit_cost END,
       updated_at=NOW()
     RETURNING *`,
    insertValues,
  );
  for (const row of postedResult.rows) {
    const source = rowsToUpsert.find(candidate => candidate.lineNo === Number(row.line_no));
    const hasLineMetadata = source?.line?.sourceLineIndex !== undefined || source?.appliedConversion !== undefined;
    resultByLine.set(Number(row.line_no), hasLineMetadata ? {
      ...row,
      ...(source?.line?.sourceLineIndex !== undefined ? { sourceLineIndex: source.line.sourceLineIndex } : {}),
      ...(source?.appliedConversion ? { stockUnitConversion: source.appliedConversion } : {}),
    } : row);
  }

  return request.lines.map((_, lineNo) => {
    const result = resultByLine.get(lineNo);
    if (!result) throw new Error(`Inventory movement line ${lineNo} did not produce a result`);
    return result;
  });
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
