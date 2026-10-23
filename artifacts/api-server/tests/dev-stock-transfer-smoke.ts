import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { createFinancePostingEvent } from "../src/lib/finance-posting";
import { postInventoryMovement, allInventoryLinesPosted } from "../src/lib/inventory-posting";
import {
  prepareStockTransferDraftLines,
  postStockTransferDispatch,
  postStockTransferReceipt,
} from "../src/lib/stock-transfer-posting";

const sourceBranch = "Central Kitchen";
const destinationBranch = "Adliya Block 338";
const unit = "kg";
const sourceQuantity = 2;
const transferQuantity = 1;
const unitCost = 1;
const actor = { id: "development-test", name: "Development stock transfer test" };
const runId = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
const itemName = `TEST - Stock Transfer Flow ${runId}`;
const itemIdSource = `TEST-ST-CK-${runId}`;
const itemIdDestination = `TEST-ST-AD-${runId}`;
const setupSourceId = `stock-transfer-test-${runId}`;
const transferNo = `ST-2026-TEST-${runId}`;
const date = "2026-10-23";

if (process.env.NODE_ENV !== "development" || process.env.USE_PRODUCTION_DATABASE === "true") {
  throw new Error("This smoke test is restricted to the development database.");
}

const client = await pool.connect();
try {
  await client.query("BEGIN");
  const database = await client.query("SELECT current_database() AS name");
  console.log(`Connected with NODE_ENV=development to database ${database.rows[0]?.name ?? "(unknown)"}`);

  const branchCheck = await client.query(
    `SELECT name FROM branches WHERE status='Active' AND name = ANY($1::text[])`,
    [[sourceBranch, destinationBranch]],
  );
  assert.equal(branchCheck.rows.length, 2, "Both transfer branches must be active.");

  const accountRows = await client.query(
    `SELECT id,name,branch,type,balance FROM accounts
     WHERE branch=$1 AND status='Active' AND COALESCE(is_group_account,false)=false
       AND id IN (
         SELECT value::jsonb->'branchMappings'->$1->>'inventoryAsset'
         FROM company_settings WHERE key='finance_account_mappings'
         UNION
         SELECT id FROM accounts WHERE branch=$1 AND name='Opening Balance Equity — Central Kitchen'
       )`,
    [sourceBranch],
  );
  const inventoryAccount = accountRows.rows.find((row: any) => row.type === "Assets" && row.name === "Inventory");
  const openingEquity = accountRows.rows.find((row: any) => row.type === "Equity");
  assert.ok(inventoryAccount, "Central Kitchen inventory account is required.");
  assert.ok(openingEquity, "Central Kitchen opening-balance equity account is required.");

  const before = await client.query(
    `SELECT id,balance FROM accounts WHERE id = ANY($1::text[])`,
    [[
      inventoryAccount.id,
      openingEquity.id,
      ...accountRows.rows.filter((row: any) => row.id !== inventoryAccount.id && row.id !== openingEquity.id).map((row: any) => row.id),
    ]],
  );
  const sourceInventoryBalanceBefore = Number(inventoryAccount.balance);
  const equityBalanceBefore = Number(openingEquity.balance);

  await client.query(
    `INSERT INTO inventory_items
       (id,item,category,current_stock,min_stock,unit,location,status,unit_cost)
     VALUES
       ($1,$2,'Test Data','0','0',$3,$4,'OK',$5),
       ($6,$2,'Test Data','0','0',$3,$7,'OK',0)`,
    [itemIdSource, itemName, unit, sourceBranch, unitCost, itemIdDestination, destinationBranch],
  );

  const opening = await createFinancePostingEvent(client, {
    sourceType: "stock_transfer_test_setup",
    sourceId: setupSourceId,
    eventType: "opening_stock",
    description: `TEST ONLY: opening stock for ${itemName}`,
    date,
    branch: sourceBranch,
    createdBy: actor.name,
    lines: [
      { accountId: inventoryAccount.id, debit: 2, credit: 0 },
      { accountId: openingEquity.id, debit: 0, credit: 2 },
    ],
    sourcePayload: { testOnly: true, itemName, quantity: sourceQuantity, unit, unitCost },
  }, actor);
  assert.equal(opening.status, "Posted", `Opening stock finance entry did not post: ${opening.reason ?? ""}`);

  const openingMovement = await postInventoryMovement(client, {
    sourceType: "stock_transfer_test_setup",
    sourceId: setupSourceId,
    eventType: "opening_stock",
    branch: sourceBranch,
    createdBy: actor.name,
    lines: [{ itemName, quantity: sourceQuantity, unit, unitCost }],
  });
  assert.ok(allInventoryLinesPosted(openingMovement), "Opening test stock did not post.");

  const preparedLines = await prepareStockTransferDraftLines(
    client,
    sourceBranch,
    destinationBranch,
    [{ itemId: itemIdSource, qty: transferQuantity }],
  );
  const inserted = await client.query(
    `INSERT INTO stock_transfers (no,date,from_location,to_location,status,notes,lines)
     VALUES ($1,$2,$3,$4,'Draft',$5,$6) RETURNING *`,
    [
      transferNo,
      date,
      sourceBranch,
      destinationBranch,
      "TEST ONLY — development stock transfer flow check",
      JSON.stringify(preparedLines),
    ],
  );
  const transfer = inserted.rows[0];

  const dispatch = await postStockTransferDispatch(client, transfer, actor);
  assert.equal(dispatch.posted, true, `Dispatch did not post: ${dispatch.reason ?? ""}`);
  await client.query(
    `UPDATE stock_transfers SET status='In Transit',lines=$1 WHERE id=$2`,
    [JSON.stringify(dispatch.lines), transfer.id],
  );

  const receipt = await postStockTransferReceipt(
    client,
    { ...transfer, status: "In Transit", lines: dispatch.lines },
    actor,
  );
  assert.equal(receipt.posted, true, `Receipt did not post: ${receipt.reason ?? ""}`);
  await client.query(`UPDATE stock_transfers SET status='Received' WHERE id=$1`, [transfer.id]);

  const final = await client.query(
    `SELECT
       (SELECT current_stock FROM inventory_items WHERE id=$1) AS source_stock,
       (SELECT current_stock FROM inventory_items WHERE id=$2) AS destination_stock,
       (SELECT unit_cost FROM inventory_items WHERE id=$1) AS source_cost,
       (SELECT unit_cost FROM inventory_items WHERE id=$2) AS destination_cost,
       (SELECT status FROM stock_transfers WHERE id=$3) AS transfer_status,
       (SELECT count(*) FROM finance_posting_events
         WHERE source_type='stock_transfer' AND source_id=$3 AND status='Posted') AS transfer_events_posted,
       (SELECT count(*) FROM inventory_transactions
         WHERE source_type='stock_transfer' AND source_id=$3 AND status='Posted') AS transfer_movements_posted`,
    [itemIdSource, itemIdDestination, String(transfer.id)],
  );
  const result = final.rows[0];
  assert.equal(Number(result.source_stock), 1);
  assert.equal(Number(result.destination_stock), 1);
  assert.equal(Number(result.source_cost), 1);
  assert.equal(Number(result.destination_cost), 1);
  assert.equal(result.transfer_status, "Received");
  assert.equal(Number(result.transfer_events_posted), 2);
  assert.equal(Number(result.transfer_movements_posted), 2);

  const trialBalance = await client.query(
    `SELECT COALESCE(SUM((line->>'debit')::numeric),0) AS debit,
            COALESCE(SUM((line->>'credit')::numeric),0) AS credit
     FROM journal_entries entry
     CROSS JOIN LATERAL jsonb_array_elements(entry.lines) AS line
     WHERE entry.status='Posted'`,
  );
  assert.equal(Number(trialBalance.rows[0].debit), Number(trialBalance.rows[0].credit), "Trial Balance must remain balanced.");

  const accountDeltas = await client.query(
    `SELECT id,balance FROM accounts WHERE id=ANY($1::text[])`,
    [[inventoryAccount.id, openingEquity.id]],
  );
  const sourceInventoryAfter = Number(accountDeltas.rows.find((row: any) => row.id === inventoryAccount.id).balance);
  const equityAfter = Number(accountDeltas.rows.find((row: any) => row.id === openingEquity.id).balance);
  assert.equal(sourceInventoryAfter, sourceInventoryBalanceBefore + 1);
  assert.equal(equityAfter, equityBalanceBefore - 2);

  await client.query("COMMIT");
  console.log(JSON.stringify({
    testItem: itemName,
    transferNo,
    from: sourceBranch,
    to: destinationBranch,
    sourceStockAfter: result.source_stock,
    destinationStockAfter: result.destination_stock,
    financeEventsPosted: Number(result.transfer_events_posted),
    inventoryMovementsPosted: Number(result.transfer_movements_posted),
    trialBalanceDebit: trialBalance.rows[0].debit,
    trialBalanceCredit: trialBalance.rows[0].credit,
    testDataCommittedToDevelopment: true,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
