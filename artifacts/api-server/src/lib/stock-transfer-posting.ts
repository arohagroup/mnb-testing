import { ensureCatalogStock } from "./inventory-catalog";
import { createFinancePostingEvent } from "./finance-posting";
import { resolveFinanceMappings } from "./finance-account-mappings";
import { postInventoryMovement, allInventoryLinesPosted } from "./inventory-posting";
import { isGroup } from "./accounting-rules";
import { resolveStockUnitFactor } from "./stock-unit-conversion";
import {
  buildStockTransferJournalLines,
  roundBhd,
  transferValue,
  type StockTransferStage,
} from "./stock-transfer-accounting";

type Client = {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
};

type Transfer = {
  id: string | number;
  no: string;
  date: string;
  from_location: string;
  to_location: string;
  lines: any[];
};

const norm = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

function parseLines(transfer: Transfer) {
  if (!Array.isArray(transfer.lines) || !transfer.lines.length) {
    throw failure(400, "This transfer has no item lines.");
  }
  if (transfer.lines.some((line: any) => line?.accountingFlowVersion !== 1)) {
    throw failure(409, "This transfer was created before finance posting was enabled. Create a new transfer instead; old transfers are not backfilled.");
  }
  const itemIds = transfer.lines.map((line: any) => String(line?.sourceItemId ?? ""));
  if (itemIds.some(id => !id) || new Set(itemIds).size !== itemIds.length) {
    throw failure(400, "Each transfer line must reference a different source inventory item.");
  }
  return transfer.lines;
}

async function loadInventoryItem(client: Client, id: string, branch: string) {
  const { rows } = await client.query(
    `SELECT * FROM inventory_items WHERE id::text=$1 AND lower(trim(location))=$2 FOR UPDATE`,
    [id, norm(branch)],
  );
  return rows;
}

async function assertUniqueName(client: Client, itemName: string, branch: string) {
  const { rows } = await client.query(
    `SELECT id FROM inventory_items WHERE lower(trim(item))=$1 AND lower(trim(location))=$2`,
    [norm(itemName), norm(branch)],
  );
  if (rows.length !== 1) {
    throw failure(409, rows.length
      ? `More than one "${itemName}" inventory item exists at ${branch}; resolve the duplicate before transferring.`
      : `Create "${itemName}" with zero stock at ${branch} before making this transfer.`);
  }
}

async function readBranchMappings(client: Client, branch: string) {
  const { rows } = await client.query(`SELECT value FROM company_settings WHERE key=$1`, ["finance_account_mappings"]);
  try {
    return resolveFinanceMappings(rows[0]?.value, branch);
  } catch {
    return {};
  }
}

async function accountMappingProblem(
  client: Client,
  branch: string,
  stage: StockTransferStage,
  amount: number,
  inventoryIncrease = amount,
) {
  const mappings = await readBranchMappings(client, branch);
  const lines = (() => {
    try {
      return buildStockTransferJournalLines(stage, amount, mappings, inventoryIncrease);
    } catch (error: any) {
      return error.message as string;
    }
  })();
  if (typeof lines === "string") return { reason: lines };

  const { rows: accounts } = await client.query(`SELECT * FROM accounts FOR UPDATE`);
  const required = [
    { id: mappings.inventoryAsset, role: "Inventory", type: "Assets" },
    ...(stage === "dispatched"
      ? [{ id: mappings.interbranchReceivable, role: "Due from branches", type: "Assets" }]
      : [
          { id: mappings.interbranchPayable, role: "Due to branches", type: "Liabilities" },
          ...(roundBhd(inventoryIncrease) > roundBhd(amount)
            ? [{ id: mappings.inventoryAdjustmentGain, role: "Inventory rounding gain", type: "Other Income" }]
            : []),
          ...(roundBhd(inventoryIncrease) < roundBhd(amount)
            ? [{ id: mappings.inventoryAdjustmentLoss, role: "Inventory rounding loss", type: "Other Expenses" }]
            : []),
        ]),
  ];
  for (const expected of required) {
    const account = accounts.find((row: any) => String(row.id) === String(expected.id));
    if (!account || account.status !== "Active" || account.type !== expected.type || isGroup(account, accounts) ||
        ![branch, "All Branches"].includes(String(account.branch))) {
      return { reason: `${expected.role} account is missing or invalid for ${branch}; select an active posting account assigned to this branch or All Branches.` };
    }
  }
  if (stage === "dispatched") {
    const inventory = accounts.find((row: any) => String(row.id) === String(mappings.inventoryAsset));
    if (Number(inventory?.balance) < amount) {
      return { reason: `The ${branch} inventory ledger balance is below this transfer's value. Reconcile the stock balance before dispatching.` };
    }
  }
  return { lines };
}

async function saveReview(
  client: Client,
  transfer: Transfer,
  stage: StockTransferStage,
  branch: string,
  reason: string,
  lines: any[],
  actor: { id: string; name: string },
  inventoryIncrease?: number,
) {
  const event = await createFinancePostingEvent(client, {
    sourceType: "stock_transfer",
    sourceId: String(transfer.id),
    eventType: stage,
    sourcePayload: {
      manualReviewOnly: true,
      transferNo: transfer.no,
      fromLocation: transfer.from_location,
      toLocation: transfer.to_location,
      transferLines: lines,
      branch,
      ...(inventoryIncrease === undefined ? {} : {
        inventoryIncrease,
        roundingVariance: roundBhd(inventoryIncrease - lines.reduce(
          (sum: number, line: any) => sum + Number(line.transferValue ?? transferValue(Number(line.qty), Number(line.unitCost))),
          0,
        )),
      }),
    },
    description: `Stock transfer ${transfer.no} ${stage}`,
    date: transfer.date,
    branch,
    createdBy: actor.name,
    reason,
  }, actor);
  return { posted: false as const, reason: event.reason || reason };
}

function validateQuantity(quantity: unknown) {
  const value = Number(quantity);
  if (!Number.isFinite(value) || value <= 0 || Math.abs(value * 1000 - Math.round(value * 1000)) > 0.000001) {
    throw failure(400, "Transfer quantity must be positive and no more precise than 0.001.");
  }
  return value;
}

export async function prepareStockTransferDraftLines(
  client: Client,
  fromLocation: string,
  toLocation: string,
  rawLines: any[],
) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) throw failure(400, "Add at least one item to the transfer.");
  if (!fromLocation || !toLocation || fromLocation === toLocation) {
    throw failure(400, "Choose two different transfer locations.");
  }
  const { rows: branchRows } = await client.query(
    `SELECT name FROM branches WHERE status='Active'`,
  );
  const locations = new Set(branchRows.map((row: any) => row.name));
  if (!locations.has(fromLocation) || !locations.has(toLocation)) {
    throw failure(400, "Choose active locations from the transfer form.");
  }

  const seen = new Set<string>();
  const prepared = [];
  for (const raw of rawLines) {
    const itemId = String(raw?.itemId ?? raw?.sourceItemId ?? raw?.item_id ?? raw?.inventory_item_id ?? "");
    if (!itemId || seen.has(itemId)) throw failure(400, "Select a different inventory item for each transfer line.");
    seen.add(itemId);
    const sourceMatches = await loadInventoryItem(client, itemId, fromLocation);
    if (sourceMatches.length !== 1) throw failure(409, "The selected item is no longer available at the sending location.");
    const source = sourceMatches[0];
    await assertUniqueName(client, source.item, fromLocation);
    if (source.catalog_id) await ensureCatalogStock(client, String(source.catalog_id), toLocation);
    await assertUniqueName(client, source.item, toLocation);
    const destinationRows = await client.query(
      `SELECT * FROM inventory_items WHERE lower(trim(item))=$1 AND lower(trim(location))=$2`,
      [norm(source.item), norm(toLocation)],
    );
    const destination = destinationRows.rows[0];
    const conversion = await resolveStockUnitFactor(
      client,
      String(source.item),
      String(destination.unit),
      String(source.unit),
      fromLocation,
      toLocation,
    );
    if (!conversion) {
      throw failure(409, `No ${source.unit}-to-${destination.unit} conversion is configured for "${source.item}" at ${toLocation}.`);
    }
    const qty = validateQuantity(raw?.qty);
    const stock = Number(source.current_stock);
    const unitCost = Number(source.unit_cost);
    if (!Number.isFinite(stock) || stock < qty) throw failure(409, `Not enough valid stock of "${source.item}" at ${fromLocation}.`);
    if (!Number.isFinite(unitCost) || unitCost <= 0) throw failure(409, `Set a valid unit cost for "${source.item}" at ${fromLocation} before transferring.`);
    prepared.push({
      accountingFlowVersion: 1,
      sourceItemId: String(source.id),
      destinationItemId: String(destination.id),
      item: String(source.item),
      qty,
      unit: String(source.unit),
      destinationUnit: String(destination.unit),
      destinationUnitFactor: conversion.factor,
      ...(conversion.mappingId ? { destinationUnitConversionId: conversion.mappingId } : {}),
      unitCost,
      transferValue: transferValue(qty, unitCost),
    });
  }
  return prepared;
}

export async function postStockTransferDispatch(
  client: Client,
  transfer: Transfer,
  actor: { id: string; name: string },
) {
  const originalLines = parseLines(transfer);
  const snapshots = new Map<string, any>();
  let total = 0;
  const ordered = [...originalLines].sort((a: any, b: any) => String(a.sourceItemId).localeCompare(String(b.sourceItemId)));
  for (const line of ordered) {
    const sourceRows = await loadInventoryItem(client, String(line.sourceItemId), transfer.from_location);
    if (sourceRows.length !== 1 || norm(sourceRows[0].item) !== norm(line.item) ||
        norm(sourceRows[0].unit) !== norm(line.unit)) {
      throw failure(409, `Source inventory item "${line.item}" changed; review the transfer before dispatch.`);
    }
    const source = sourceRows[0];
    await assertUniqueName(client, source.item, transfer.from_location);
    const destRows = await loadInventoryItem(client, String(line.destinationItemId), transfer.to_location);
    if (destRows.length !== 1 || norm(destRows[0].item) !== norm(line.item) ||
        norm(destRows[0].unit) !== norm(line.destinationUnit ?? source.unit)) {
      throw failure(409, `The receiving item "${line.item}" is missing or its stock unit changed after the transfer was prepared.`);
    }
    await assertUniqueName(client, source.item, transfer.to_location);
    const quantity = validateQuantity(line.qty);
    const stock = Number(source.current_stock);
    const unitCost = Number(source.unit_cost);
    if (!Number.isFinite(stock) || stock < quantity) throw failure(409, `Not enough stock of "${line.item}" to dispatch.`);
    if (!Number.isFinite(unitCost) || unitCost <= 0) throw failure(409, `The current cost for "${line.item}" is missing; transfer is not valued.`);
    const destination = destRows[0];
    const destinationStock = Number(destination.current_stock);
    if (!Number.isFinite(destinationStock) || destinationStock < 0) {
      throw failure(409, `The receiving branch has an invalid stock count for "${line.item}".`);
    }
    const value = transferValue(quantity, unitCost);
    total = roundBhd(total + value);
    snapshots.set(String(line.sourceItemId), {
      ...line,
      item: String(source.item),
      qty: quantity,
      unit: String(source.unit),
      unitCost,
      transferValue: value,
      destinationItemId: String(destination.id),
      accountingFlowVersion: 1,
    });
  }
  const prepared = originalLines.map((line: any) => snapshots.get(String(line.sourceItemId)));
  const accounting = await accountMappingProblem(client, transfer.from_location, "dispatched", total);
  if (!accounting.lines) return saveReview(client, transfer, "dispatched", transfer.from_location, accounting.reason!, prepared, actor);
  const event = await createFinancePostingEvent(client, {
    sourceType: "stock_transfer",
    sourceId: String(transfer.id),
    eventType: "dispatched",
    sourcePayload: {
      manualReviewOnly: true,
      transferNo: transfer.no,
      fromLocation: transfer.from_location,
      toLocation: transfer.to_location,
      transferLines: prepared,
      branch: transfer.from_location,
    },
    description: `Stock transfer ${transfer.no}: dispatched from ${transfer.from_location}`,
    date: transfer.date,
    branch: transfer.from_location,
    createdBy: actor.name,
    lines: accounting.lines,
  }, actor);
  if (event.status !== "Posted") return { posted: false as const, reason: event.reason || "Finance posting needs review." };

  const movements = await postInventoryMovement(client, {
    sourceType: "stock_transfer",
    sourceId: String(transfer.id),
    eventType: "dispatched",
    branch: transfer.from_location,
    createdBy: actor.name,
    lines: prepared.map((line: any) => ({
      itemName: line.item,
      quantity: -line.qty,
      unit: line.unit,
      unitCost: line.unitCost,
    })),
  });
  if (!allInventoryLinesPosted(movements)) throw failure(409, "Stock dispatch did not fully post; no transfer was finalized.");
  return { posted: true as const, lines: prepared, amount: total };
}

export async function postStockTransferReceipt(
  client: Client,
  transfer: Transfer,
  actor: { id: string; name: string },
) {
  const lines = parseLines(transfer);
  const { rows: dispatchEvent } = await client.query(
    `SELECT status FROM finance_posting_events
     WHERE source_type='stock_transfer' AND source_id=$1 AND event_type='dispatched' FOR UPDATE`,
    [String(transfer.id)],
  );
  if (dispatchEvent[0]?.status !== "Posted") {
    throw failure(409, "This transfer has no posted dispatch. Dispatch it through the updated workflow before receiving it.");
  }
  let total = 0;
  let inventoryIncrease = 0;
  const destinationCosts = new Map<string, number>();
  const ordered = [...lines].sort((a: any, b: any) => String(a.destinationItemId).localeCompare(String(b.destinationItemId)));
  for (const line of ordered) {
    const destinationRows = await loadInventoryItem(client, String(line.destinationItemId), transfer.to_location);
    if (destinationRows.length !== 1 || norm(destinationRows[0].item) !== norm(line.item)) {
      throw failure(409, `The receiving item "${line.item}" is missing from ${transfer.to_location}; no receipt was posted.`);
    }
    const destination = destinationRows[0];
    await assertUniqueName(client, destination.item, transfer.to_location);
    const destinationUnit = String(line.destinationUnit ?? line.unit);
    if (norm(destination.unit) !== norm(destinationUnit)) {
      throw failure(409, `The receiving unit for "${line.item}" changed; no receipt was posted.`);
    }
    const destinationUnitFactor = Number(line.destinationUnitFactor ?? 1);
    if (!Number.isFinite(destinationUnitFactor) || destinationUnitFactor <= 0) {
      throw failure(409, `The transfer has no valid ${line.unit}-to-${destinationUnit} conversion; no receipt was posted.`);
    }
    const quantity = validateQuantity(line.qty);
    const destinationQuantity = validateQuantity(quantity * destinationUnitFactor);
    const sourceCost = Number(line.unitCost);
    const transferAmount = transferValue(quantity, sourceCost);
    const destinationStock = Number(destination.current_stock);
    const destinationCost = Number(destination.unit_cost);
    if (!Number.isFinite(destinationStock) || destinationStock < 0 ||
        (destinationStock > 0 && (!Number.isFinite(destinationCost) || destinationCost < 0))) {
      throw failure(409, `The receiving branch's current stock value for "${line.item}" is invalid; no receipt was posted.`);
    }
    const oldValue = roundBhd(destinationStock * (destinationStock === 0 ? 0 : destinationCost));
    const newQuantity = destinationStock + destinationQuantity;
    const newAverageCost = roundBhd((oldValue + transferAmount) / newQuantity);
    if (newAverageCost <= 0) throw failure(409, `The receiving average cost for "${line.item}" is invalid; no receipt was posted.`);
    const newValue = roundBhd(newQuantity * newAverageCost);
    const itemValueIncrease = roundBhd(newValue - oldValue);
    if (itemValueIncrease < 0) throw failure(409, `The receiving inventory value for "${line.item}" would decrease; no receipt was posted.`);
    total = roundBhd(total + transferAmount);
    inventoryIncrease = roundBhd(inventoryIncrease + itemValueIncrease);
    destinationCosts.set(String(destination.id), newAverageCost);
  }
  const accounting = await accountMappingProblem(client, transfer.to_location, "received", total, inventoryIncrease);
  if (!accounting.lines) return saveReview(client, transfer, "received", transfer.to_location, accounting.reason!, lines, actor, inventoryIncrease);
  const event = await createFinancePostingEvent(client, {
    sourceType: "stock_transfer",
    sourceId: String(transfer.id),
    eventType: "received",
    sourcePayload: {
      manualReviewOnly: true,
      transferNo: transfer.no,
      fromLocation: transfer.from_location,
      toLocation: transfer.to_location,
      transferLines: lines,
      branch: transfer.to_location,
      inventoryIncrease,
      roundingVariance: roundBhd(inventoryIncrease - total),
    },
    description: `Stock transfer ${transfer.no}: received at ${transfer.to_location}`,
    date: transfer.date,
    branch: transfer.to_location,
    createdBy: actor.name,
    lines: accounting.lines,
  }, actor);
  if (event.status !== "Posted") return { posted: false as const, reason: event.reason || "Finance posting needs review." };

  const movements = await postInventoryMovement(client, {
    sourceType: "stock_transfer",
    sourceId: String(transfer.id),
    eventType: "received",
    branch: transfer.to_location,
    createdBy: actor.name,
    lines: lines.map((line: any) => {
      const destinationUnit = String(line.destinationUnit ?? line.unit);
      const destinationUnitFactor = Number(line.destinationUnitFactor ?? 1);
      return {
        itemName: line.item,
        quantity: Number(line.qty),
        unit: line.unit,
        unitCost: Number(line.unitCost),
        ...(norm(line.unit) !== norm(destinationUnit) || Math.abs(destinationUnitFactor - 1) > 0.0000001 ? {
          unitConversionFactor: destinationUnitFactor,
          unitConversionSourceUnit: String(line.unit),
          unitConversionInventoryUnit: destinationUnit,
          ...(line.destinationUnitConversionId ? {
            unitConversionMappingId: String(line.destinationUnitConversionId),
          } : {}),
        } : {}),
      };
    }),
  });
  if (!allInventoryLinesPosted(movements)) throw failure(409, "Stock receipt did not fully post; no transfer was finalized.");
  for (const [id, cost] of destinationCosts) {
    await client.query(`UPDATE inventory_items SET unit_cost=$1 WHERE id::text=$2`, [cost, id]);
  }
  return { posted: true as const, amount: total };
}
