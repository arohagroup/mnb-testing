// One-time, explicitly approved cleanup of posted ledger rows and direct sources.
// Default mode rehearses the complete transaction and rolls it back.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decimal, journalMovement, milli } from "./lib/pos-invoice-reset.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { Client } = createRequire(new URL("../lib/db/package.json", import.meta.url))("pg");
const quote = value => {
  assert.match(value, /^[A-Za-z_][A-Za-z0-9_]*$/, "Unsafe database identifier");
  return `"${value}"`;
};
const sorted = values => [...values].map(String).sort();
const setEqual = (left, right, message) => assert.deepEqual(sorted(left), sorted(right), message);
const parseLines = row => Array.isArray(row.lines) ? row.lines : JSON.parse(row.lines || "[]");
const stockStatus = (stock, minimum) =>
  stock <= 0 ? "Critical" : stock <= minimum ? "Low" : "OK";

const expectedPostedJournalIds = [
  "4cb9be9c-746a-42a4-a470-a738b26d33a7",
  "7a56c52f-2b4b-4ce6-ba62-21e22fa6737a",
  ...Array.from({ length: 19 }, (_, index) =>
    `DEMO-PR-JV-DEMO-WF-PAYROLL-2026-10-DEMO-WF-EMP-${String(index + 1).padStart(3, "0")}`),
  "af0a62f3-110f-4a9a-b304-196edfa51841",
  "bf579ed3-5835-426b-aa44-e7b5e7200eec",
  "f0dcfe1a-4036-403c-b57a-281cbd3c687f",
  "f0ef2e25-73cf-4f66-9797-0bda92638755",
  "je-1791031956012-3k7irb",
  "je-1791032475762-xcio7e",
  "je-1791032668577-ttw401",
  "je-1791705818748-ob1rrv",
  "je-1791705933251-ov1oir",
  "je-1791710414782-809xhe",
  "je-1791710654713-nzhhtw",
  "je-1793536486139-gt7aa2",
  "je-2b67e2d8-85ed-4727-a2c3-fe39692875f6",
  "je-31696f88-57be-4a84-b3ac-7bab63aa0f07",
  "je-46d46668-df30-4a46-8bc8-fc11eb0cce68",
  "je-61ac0ca4-94d4-404d-a9e6-26fd55c5c4bc",
  "je-627e7cf1-696a-464b-9598-6046bdae679c",
  "je-91274860-4be4-4f0f-a357-f620573d4d62",
];
const expectedApprovedJournalIds = [
  "je-1791032766905-n4m8ml",
  "je-1793435945908-o39o6s",
];
const payrollSourceIds = Array.from({ length: 19 }, (_, index) =>
  `DEMO-WF-PAYROLL-2026-10-DEMO-WF-EMP-${String(index + 1).padStart(3, "0")}`);
const sourceIdsByType = {
  payroll: payrollSourceIds,
  purchase_entry: ["19", "20"],
  goods_receiving: ["14", "17"],
  petty_cash: ["pc-1791706029574"],
  stock_transfer_test_setup: ["stock-transfer-test-1736ED735D43"],
};
const expectedEventCounts = {
  payroll: 19,
  purchase_entry: 2,
  goods_receiving: 2,
  petty_cash: 1,
  stock_transfer_test_setup: 1,
};
const expectedEventTypes = {
  payroll: "approved",
  purchase_entry: "received",
  goods_receiving: "posted",
  petty_cash: "paid",
  stock_transfer_test_setup: "opening_stock",
};
const poId = "PO-2026-001";
const pettyCashId = "pc-1791706029574";
const targetInventorySourceIds = ["14", "17"];
const requiredTables = [
  "accounts",
  "approvals",
  "finance_posting_events",
  "goods_receiving",
  "goods_receiving_returns",
  "inventory_items",
  "inventory_transactions",
  "journal_entries",
  "payroll_entries",
  "petty_cash_voucher_lines",
  "petty_cash_vouchers",
  "purchase_entries",
  "purchase_order_lines",
  "purchase_orders",
  "purchase_returns",
  "sales_return_refunds",
  "stock_transfers",
  "vendor_payments",
];
const mutationTables = [
  "accounts",
  "approvals",
  "finance_posting_events",
  "goods_receiving",
  "inventory_items",
  "inventory_transactions",
  "journal_entries",
  "payroll_entries",
  "petty_cash_voucher_lines",
  "petty_cash_vouchers",
  "purchase_entries",
  "purchase_order_lines",
  "purchase_orders",
  "purchase_returns",
  "stock_transfers",
  "vendor_payments",
  "goods_receiving_returns",
].sort();
const deletedTables = [
  "finance_posting_events",
  "inventory_transactions",
  "approvals",
  "purchase_entries",
  "goods_receiving",
  "petty_cash_vouchers",
  "purchase_order_lines",
  "purchase_orders",
  "journal_entries",
];

assert(process.argv.includes("--approved-posted-ledger-sources"),
  "Explicit approval to remove the posted ledger and direct sources is required");
assert(process.argv.includes("--preview-database"),
  "Select the project's current Neon database explicitly");
assert(process.env.NODE_ENV !== "production" && process.env.USE_PRODUCTION_DATABASE !== "true",
  "Run this maintenance-only command outside production startup mode");
assert(process.env.NEON_DATABASE_URL || process.env.DATABASE_URL,
  "The project's Neon database connection is not configured");

const apply = process.argv.includes("--apply");
const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;
const client = new Client({ connectionString });
const targetIds = new Map();
const rawBackup = {};
const idsFor = table => [...(targetIds.get(table) ?? [])];
const setTargetIds = (table, ids) => targetIds.set(table, new Set(ids.map(String)));

const readRows = async (table, ids) => {
  assert(requiredTables.includes(table), `Unexpected table ${table}`);
  if (!ids.length) return { raw: [], rows: [] };
  const result = await client.query(
    `SELECT to_jsonb(t)::text AS raw FROM ${quote(table)} t
     WHERE id::text=ANY($1::text[]) ORDER BY id::text`,
    [ids],
  );
  return {
    raw: result.rows.map(row => row.raw),
    rows: result.rows.map(row => JSON.parse(row.raw)),
  };
};

const fingerprint = async (table, excludedIds = [], ignoredFields = []) => {
  assert.match(table, /^[A-Za-z_][A-Za-z0-9_]*$/);
  const params = [];
  const clauses = [];
  if (excludedIds.length) {
    params.push(excludedIds);
    clauses.push(`id::text<>ALL($${params.length}::text[])`);
  }
  let expression = "to_jsonb(t)";
  if (ignoredFields.length) {
    params.push(ignoredFields);
    expression = `(to_jsonb(t) - $${params.length}::text[])`;
  }
  return (await client.query(
    `SELECT count(*)::int AS count,
      md5(coalesce(string_agg(md5(${expression}::text),'' ORDER BY md5(${expression}::text)),'')) AS hash
     FROM ${quote(table)} t ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}`,
    params,
  )).rows[0];
};

const deleteByIds = async (table, ids) => {
  if (!ids.length) return 0;
  const result = await client.query(
    `DELETE FROM ${quote(table)} WHERE id::text=ANY($1::text[])`,
    [ids],
  );
  assert.equal(result.rowCount, ids.length, `Unexpected deleted row count in ${table}`);
  return result.rowCount;
};

const assertNoIdsRemain = async (table, ids) => {
  if (!ids.length) return;
  const result = await client.query(
    `SELECT id::text FROM ${quote(table)} WHERE id::text=ANY($1::text[])`,
    [ids],
  );
  assert.equal(result.rowCount, 0, `A target row remains in ${table}`);
};

await client.connect();
let transactionOpen = false;
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  transactionOpen = true;
  await client.query("SET LOCAL lock_timeout='8s'");
  await client.query("SET LOCAL statement_timeout='120s'");
  await client.query("SET LOCAL TIME ZONE 'UTC'");

  const target = (await client.query(
    `SELECT current_database() AS name, current_setting('transaction_read_only') AS read_only`,
  )).rows[0];
  assert.equal(target.name, "neondb", "Unexpected database; refusing to run");
  assert.equal(target.read_only, "off", "Database is not writable");

  const presentTables = new Set((await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public'",
  )).rows.map(row => row.tablename));
  assert(requiredTables.every(table => presentTables.has(table)),
    "A required source table is missing; no changes made");
  await client.query(
    `LOCK TABLE ${mutationTables.map(quote).join(",")} IN SHARE ROW EXCLUSIVE MODE`,
  );

  const postedJournals = (await client.query(
    `SELECT * FROM journal_entries WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [[...expectedPostedJournalIds]],
  )).rows;
  assert.equal(postedJournals.length, 39, "The approved posted journal set changed");
  assert(postedJournals.every(row => row.status === "Posted"), "A target journal is no longer Posted");
  const allPostedIds = (await client.query(
    `SELECT id FROM journal_entries WHERE status='Posted' ORDER BY id`,
  )).rows.map(row => row.id);
  setEqual(allPostedIds, expectedPostedJournalIds,
    "The posted journal population changed; no changes made");

  const approvedJournals = (await client.query(
    `SELECT * FROM journal_entries WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [[...expectedApprovedJournalIds]],
  )).rows;
  assert.equal(approvedJournals.length, 2, "The two protected Approved journals changed");
  assert(approvedJournals.every(row => row.status === "Approved"),
    "A protected journal is no longer Approved");
  const allApprovedIds = (await client.query(
    `SELECT id FROM journal_entries WHERE status='Approved' ORDER BY id`,
  )).rows.map(row => row.id);
  setEqual(allApprovedIds, expectedApprovedJournalIds,
    "The Approved journal population changed; no changes made");

  const journalIds = postedJournals.map(row => String(row.id));
  const targetEvents = (await client.query(
    `SELECT * FROM finance_posting_events
     WHERE journal_id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [journalIds],
  )).rows;
  assert.equal(targetEvents.length, 25, "The linked finance-event set changed");
  const eventCounts = {};
  const eventSourceIds = {};
  const eventJournalIds = new Set();
  for (const event of targetEvents) {
    assert.equal(event.status, "Posted", "A linked event is not Posted");
    assert.equal(event.event_type, expectedEventTypes[event.source_type],
      `Unexpected event type for ${event.source_type}`);
    eventCounts[event.source_type] = (eventCounts[event.source_type] ?? 0) + 1;
    (eventSourceIds[event.source_type] ??= []).push(String(event.source_id));
    assert(!eventJournalIds.has(String(event.journal_id)),
      "A posted journal has duplicate linked finance events");
    eventJournalIds.add(String(event.journal_id));
  }
  assert.deepEqual(eventCounts, expectedEventCounts, "Unexpected linked finance-event types");
  assert.equal(eventJournalIds.size, 25, "Expected one finance event for each linked journal");
  for (const [sourceType, expectedIds] of Object.entries(sourceIdsByType)) {
    setEqual(eventSourceIds[sourceType] ?? [], expectedIds,
      `The ${sourceType} source set changed`);
  }
  const linkedJournalIds = [...eventJournalIds];
  assert.equal(journalIds.filter(id => !linkedJournalIds.includes(id)).length, 14,
    "Expected fourteen posted journals without a finance source event");

  let lineCount = 0;
  let totalDebit = 0n;
  let totalCredit = 0n;
  for (const journal of postedJournals) {
    const lines = parseLines(journal);
    lineCount += lines.length;
    for (const line of lines) {
      totalDebit += milli(line.debit ?? 0);
      totalCredit += milli(line.credit ?? 0);
    }
  }
  assert.equal(lineCount, 83, "The approved journal line count changed");
  assert.equal(totalDebit, totalCredit, "Posted journals do not balance");
  assert.equal(decimal(totalDebit), "1166511.500",
    "The posted debit total changed; no changes made");

  const expectedApprovedApprovals = (await client.query(
    `SELECT id,source_id FROM approvals
     WHERE source_type='journal_entry' AND source_id=ANY($1::text[]) ORDER BY id`,
    [expectedApprovedJournalIds],
  )).rows;
  assert.equal(expectedApprovedApprovals.length, 2,
    "The two protected journal approvals changed");

  const journalApprovals = (await client.query(
    `SELECT * FROM approvals
     WHERE source_type='journal_entry' AND source_id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [journalIds],
  )).rows;
  assert.equal(journalApprovals.length, 10, "The posted-journal approval set changed");
  const purchaseOrderApprovals = (await client.query(
    `SELECT * FROM approvals
     WHERE source_type='purchase_order' AND source_id=$1 ORDER BY id FOR UPDATE`,
    [poId],
  )).rows;
  assert.equal(purchaseOrderApprovals.length, 1, "The linked purchase-order approval changed");
  assert.equal(purchaseOrderApprovals[0].status, "Approved");
  const approvalsToDelete = [...journalApprovals, ...purchaseOrderApprovals];

  const otherSourceApprovals = (await client.query(
    `SELECT id,source_type,source_id FROM approvals
     WHERE (source_type='payroll' AND source_id=ANY($1::text[]))
        OR (source_type='purchase_entry' AND source_id=ANY($2::text[]))
        OR (source_type='goods_receiving' AND source_id=ANY($3::text[]))
        OR (source_type='petty_cash' AND source_id=ANY($4::text[]))
        OR (source_type='stock_transfer_test_setup' AND source_id=ANY($5::text[]))`,
    [
      sourceIdsByType.payroll,
      sourceIdsByType.purchase_entry,
      sourceIdsByType.goods_receiving,
      sourceIdsByType.petty_cash,
      sourceIdsByType.stock_transfer_test_setup,
    ],
  )).rows;
  assert.equal(otherSourceApprovals.length, 0,
    "Unexpected approval history for a direct source; no changes made");

  const reviewEvents = (await client.query(
    `SELECT * FROM finance_posting_events WHERE status='NeedsReview' ORDER BY id`,
  )).rows;
  assert.equal(reviewEvents.length, 5, "The protected review-event set changed");
  assert.deepEqual(
    reviewEvents.reduce((counts, event) => {
      counts[event.source_type] = (counts[event.source_type] ?? 0) + 1;
      return counts;
    }, {}),
    { cashier_adjustment: 1, goods_receiving: 4 },
    "Unexpected NeedsReview event types",
  );

  const payrollRows = (await client.query(
    `SELECT * FROM payroll_entries WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [sourceIdsByType.payroll],
  )).rows;
  assert.equal(payrollRows.length, 0,
    "A payroll source row now exists; review it before deleting");

  const purchaseRows = (await client.query(
    `SELECT * FROM purchase_entries WHERE id::text=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [sourceIdsByType.purchase_entry],
  )).rows;
  assert.deepEqual(purchaseRows.map(row => String(row.id)), ["20"],
    "The direct purchase-invoice source set changed");
  assert.equal(purchaseRows[0].no, "PUR-0001");
  assert.equal(purchaseRows[0].status, "Received");
  assert.equal(String(purchaseRows[0].goods_receipt_id), "17");
  const invoiceIds = sourceIdsByType.purchase_entry;

  const receiptRows = (await client.query(
    `SELECT * FROM goods_receiving WHERE id::text=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [sourceIdsByType.goods_receiving],
  )).rows;
  assert.deepEqual(receiptRows.map(row => String(row.id)), ["17"],
    "The direct goods-receipt source set changed");
  assert.equal(receiptRows[0].no, "GRN-2026-001");
  assert.equal(receiptRows[0].branch, "Isa Town");
  assert.equal(receiptRows[0].status, "Posted");
  assert.equal(receiptRows[0].po_ref, poId);

  const pettyCashRows = (await client.query(
    `SELECT * FROM petty_cash_vouchers WHERE id=$1 FOR UPDATE`,
    [pettyCashId],
  )).rows;
  assert.equal(pettyCashRows.length, 1, "The direct petty-cash voucher changed");
  assert.equal(pettyCashRows[0].no, "PC-2026-002");
  assert.equal(pettyCashRows[0].status, "Paid");

  const poRows = (await client.query(
    `SELECT * FROM purchase_orders WHERE id=$1 FOR UPDATE`,
    [poId],
  )).rows;
  assert.equal(poRows.length, 1, "The approved purchase order changed");
  assert.equal(poRows[0].branch, "Hoora");
  assert.equal(poRows[0].status, "Received");
  assert.equal(String(poRows[0].total), "55.000");
  const poLines = (await client.query(
    `SELECT * FROM purchase_order_lines WHERE po_id=$1 ORDER BY id FOR UPDATE`,
    [poId],
  )).rows;
  assert.equal(poLines.length, 1, "The linked purchase-order line set changed");
  assert.equal(poLines[0].item, "Spices");
  assert.equal(String(poLines[0].qty), "5.000");
  const poReceiptReferences = (await client.query(
    `SELECT id FROM goods_receiving WHERE po_ref=$1 ORDER BY id`,
    [poId],
  )).rows;
  assert.deepEqual(poReceiptReferences.map(row => String(row.id)), ["17"],
    "Another goods receipt refers to the approved purchase order");

  for (const [table, query, params] of [
    ["vendor_payments", `SELECT id FROM vendor_payments
      WHERE purchase_invoice_id::text=ANY($1::text[])`, [invoiceIds]],
    ["purchase_returns", `SELECT id FROM purchase_returns
      WHERE source_invoice_id::text=ANY($1::text[]) OR purchase_order_id=$2`, [invoiceIds, poId]],
    ["goods_receiving_returns", `SELECT id FROM goods_receiving_returns
      WHERE source_grn_id::text=ANY($1::text[])`, [sourceIdsByType.goods_receiving]],
    ["petty_cash_voucher_lines", `SELECT id FROM petty_cash_voucher_lines
      WHERE voucher_id=$1`, [pettyCashId]],
  ]) {
    assert.equal((await client.query(query, params)).rowCount, 0,
      `Unexpected linked rows in ${table}; no changes made`);
  }
  const testTransferRows = (await client.query(
    `SELECT id FROM stock_transfers WHERE no ILIKE '%1736ED735D43%'`,
  )).rows;
  assert.equal(testTransferRows.length, 0, "A linked stock transfer exists; review it first");

  const salesReturnReferences = (await client.query(
    `SELECT id FROM sales_return_refunds WHERE journal_id=ANY($1::text[])`,
    [journalIds],
  )).rows;
  assert.equal(salesReturnReferences.length, 0,
    "A sales-return record references a target journal");

  const stockMovements = (await client.query(
    `SELECT * FROM inventory_transactions
     WHERE source_type='goods_receiving' AND source_id=ANY($1::text[])
     ORDER BY source_id,line_no FOR UPDATE`,
    [targetInventorySourceIds],
  )).rows;
  assert.equal(stockMovements.length, 2, "The linked receipt-stock movement set changed");
  assert(stockMovements.every(row =>
    row.event_type === "posted" && row.status === "Posted" && row.inventory_item_id),
  "A linked stock movement is incomplete or not Posted");
  setEqual(stockMovements.map(row => row.source_id), targetInventorySourceIds,
    "Unexpected posted receipt-stock sources");
  const movementDeltas = new Map();
  for (const movement of stockMovements) {
    const itemId = String(movement.inventory_item_id);
    movementDeltas.set(itemId, (movementDeltas.get(itemId) ?? 0n) + milli(movement.quantity));
  }
  const itemIds = [...movementDeltas.keys()];
  assert.equal(itemIds.length, 2, "Expected two distinct receipt-stock items");
  const items = (await client.query(
    `SELECT * FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE`,
    [itemIds],
  )).rows;
  assert.equal(items.length, 2, "A linked inventory item is missing");
  const itemBalancesAfter = {};
  for (const item of items) {
    const linked = stockMovements.filter(row => row.inventory_item_id === item.id);
    assert.equal(linked.length, 1, `Unexpected movement count for ${item.item}`);
    assert(linked.every(row =>
      row.branch === item.location && row.item_name === item.item && row.unit === item.unit),
    `Receipt movement does not match item ${item.id}`);
    const next = milli(item.current_stock) - movementDeltas.get(String(item.id));
    assert(next >= 0n, `Reversing receipts would make ${item.item} stock negative`);
    itemBalancesAfter[item.id] = {
      current_stock: decimal(next),
      status: stockStatus(Number(next) / 1000, Number(item.min_stock)),
    };
  }
  assert.equal(itemBalancesAfter["INV-0005"]?.current_stock, "5.000",
    "Central Kitchen Spices stock changed; no changes made");
  assert.equal(itemBalancesAfter["INV-0005"]?.status, "Low");
  assert.equal(itemBalancesAfter["INV-69d6261b-8824-4c30-9a31-43082ba25939"]?.current_stock, "0.000",
    "Isa Town Spices stock changed; no changes made");
  assert.equal(itemBalancesAfter["INV-69d6261b-8824-4c30-9a31-43082ba25939"]?.status, "Critical");

  const accounts = (await client.query("SELECT * FROM accounts ORDER BY id")).rows;
  const accountDeltas = journalMovement(
    postedJournals.map(row => ({ ...row, lines: parseLines(row) })),
    accounts,
  );
  const accountIds = [...accountDeltas.keys()];
  assert(accountIds.length > 0, "The approved posted journals have no account effects");
  const accountBalancesAfter = Object.fromEntries(accountIds.map(id => {
    const account = accounts.find(row => row.id === id);
    assert(account, `Missing account ${id} from a posted journal`);
    return [id, decimal(milli(account.balance) - accountDeltas.get(id))];
  }));

  setTargetIds("finance_posting_events", targetEvents.map(row => row.id));
  setTargetIds("inventory_transactions", stockMovements.map(row => row.id));
  setTargetIds("approvals", approvalsToDelete.map(row => row.id));
  setTargetIds("purchase_entries", purchaseRows.map(row => row.id));
  setTargetIds("goods_receiving", receiptRows.map(row => row.id));
  setTargetIds("petty_cash_vouchers", pettyCashRows.map(row => row.id));
  setTargetIds("purchase_order_lines", poLines.map(row => row.id));
  setTargetIds("purchase_orders", poRows.map(row => row.id));
  setTargetIds("journal_entries", journalIds);
  setTargetIds("accounts", accountIds);
  setTargetIds("inventory_items", itemIds);

  const beforeRows = {};
  for (const table of deletedTables) {
    beforeRows[table] = (await readRows(table, idsFor(table))).raw;
  }
  beforeRows.accounts = (await readRows("accounts", accountIds)).raw;
  beforeRows.inventory_items = (await readRows("inventory_items", itemIds)).raw;

  const publicTables = (await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
  )).rows.map(row => row.tablename);
  const beforeFingerprints = {};
  for (const table of publicTables) {
    beforeFingerprints[table] = {
      retained: await fingerprint(table, idsFor(table)),
      metadata: table === "accounts"
        ? await fingerprint(table, [], ["balance", "updated_at"])
        : table === "inventory_items"
          ? await fingerprint(table, [], ["current_stock", "status"])
          : null,
    };
  }
  const beforeChangedRows = {
    accounts: Object.fromEntries(accounts.filter(row => accountIds.includes(row.id))
      .map(row => [row.id, row])),
    inventory_items: Object.fromEntries(items.map(row => [row.id, row])),
  };
  const reviewEventFingerprint = await fingerprint(
    "finance_posting_events",
    idsFor("finance_posting_events"),
  );

  let backupPath;
  if (apply) {
    const directory = path.join(root, "generated-artifacts/posted-ledger-cleanup");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    backupPath = path.join(directory, `before-${Date.now()}.json.gz`);
    const backupText = JSON.stringify({
      metadata: {
        kind: "User-approved cleanup of posted journals and linked sources",
        database: target.name,
        approvedPostedJournalIds: journalIds,
        protectedApprovedJournalIds: expectedApprovedJournalIds,
        deletedEventIds: idsFor("finance_posting_events"),
        deletedApprovalIds: idsFor("approvals"),
        accountBalancesAfter,
        inventoryItemsAfter: itemBalancesAfter,
        debitAndCreditTotal: decimal(totalDebit),
        beforeFingerprints,
      },
      tables: Object.fromEntries(Object.entries(beforeRows)
        .map(([table, rows]) => [table, rows.map(row => JSON.parse(row))])),
    });
    await writeFile(`${backupPath}.tmp`, gzipSync(backupText), { mode: 0o600 });
    await rename(`${backupPath}.tmp`, backupPath);
    assert.equal(gunzipSync(await readFile(backupPath)).toString(), backupText,
      "Recovery backup verification failed");
  }

  for (const [accountId, balance] of Object.entries(accountBalancesAfter)) {
    assert.equal((await client.query(
      `UPDATE accounts SET balance=$1,updated_at=NOW() WHERE id=$2`,
      [balance, accountId],
    )).rowCount, 1);
  }
  for (const [itemId, values] of Object.entries(itemBalancesAfter)) {
    assert.equal((await client.query(
      `UPDATE inventory_items SET current_stock=$1,status=$2 WHERE id=$3`,
      [values.current_stock, values.status, itemId],
    )).rowCount, 1);
  }

  for (const table of [
    "finance_posting_events",
    "inventory_transactions",
    "approvals",
    "purchase_entries",
    "goods_receiving",
    "petty_cash_vouchers",
    "purchase_order_lines",
    "purchase_orders",
    "journal_entries",
  ]) {
    await deleteByIds(table, idsFor(table));
  }

  for (const table of deletedTables) await assertNoIdsRemain(table, idsFor(table));
  assert.equal((await client.query(
    `SELECT count(*)::int AS count FROM journal_entries WHERE status='Posted'`,
  )).rows[0].count, 0, "A posted journal remains after cleanup");
  assert.deepEqual((await client.query(
    `SELECT id FROM journal_entries WHERE status='Approved' ORDER BY id`,
  )).rows.map(row => row.id), expectedApprovedJournalIds,
  "The two protected Approved journals were changed");
  assert.equal((await client.query(
    `SELECT count(*)::int AS count FROM finance_posting_events WHERE status='NeedsReview'`,
  )).rows[0].count, 5, "A review-only finance event was changed");
  assert.deepEqual(await fingerprint("finance_posting_events"), reviewEventFingerprint,
    "Finance posting events changed beyond the approved deletion");

  for (const table of publicTables) {
    const exclude = idsFor(table);
    if (table === "accounts") {
      assert.deepEqual(
        await fingerprint(table, exclude),
        beforeFingerprints[table].retained,
        "Unrelated account records changed",
      );
      assert.deepEqual(
        await fingerprint(table, [], ["balance", "updated_at"]),
        beforeFingerprints[table].metadata,
        "Account data changed beyond balance and update timestamps",
      );
      const rowsAfter = (await client.query(
        `SELECT * FROM accounts WHERE id=ANY($1::text[]) ORDER BY id`,
        [accountIds],
      )).rows;
      for (const row of rowsAfter) {
        const before = beforeChangedRows.accounts[row.id];
        const afterMetadata = { ...row };
        const beforeMetadata = { ...before };
        delete afterMetadata.balance;
        delete beforeMetadata.balance;
        delete afterMetadata.updated_at;
        delete beforeMetadata.updated_at;
        assert.deepEqual(afterMetadata, beforeMetadata, `Account metadata changed for ${row.id}`);
        assert.equal(String(row.balance), accountBalancesAfter[row.id]);
      }
    } else if (table === "inventory_items") {
      assert.deepEqual(
        await fingerprint(table, exclude),
        beforeFingerprints[table].retained,
        "Unrelated inventory items changed",
      );
      assert.deepEqual(
        await fingerprint(table, [], ["current_stock", "status"]),
        beforeFingerprints[table].metadata,
        "Inventory data changed beyond stock and status",
      );
      const rowsAfter = (await client.query(
        `SELECT * FROM inventory_items WHERE id=ANY($1::text[]) ORDER BY id`,
        [itemIds],
      )).rows;
      assert.equal(rowsAfter.length, itemIds.length);
      for (const row of rowsAfter) {
        const before = beforeChangedRows.inventory_items[row.id];
        const afterMetadata = { ...row };
        const beforeMetadata = { ...before };
        delete afterMetadata.current_stock;
        delete beforeMetadata.current_stock;
        delete afterMetadata.status;
        delete beforeMetadata.status;
        assert.deepEqual(afterMetadata, beforeMetadata, `Inventory item metadata changed for ${row.id}`);
        assert.equal(String(row.current_stock), itemBalancesAfter[row.id].current_stock);
        assert.equal(row.status, itemBalancesAfter[row.id].status);
      }
    } else {
      assert.deepEqual(
        await fingerprint(table, exclude),
        beforeFingerprints[table].retained,
        `Unrelated ${table} records changed`,
      );
    }
  }

  if (apply) {
    await client.query("COMMIT");
    transactionOpen = false;
    const remaining = (await client.query(
      `SELECT id FROM journal_entries WHERE id=ANY($1::text[])`,
      [journalIds],
    )).rows;
    assert.equal(remaining.length, 0, "A target journal is still present after commit");
  } else {
    await client.query("ROLLBACK");
    transactionOpen = false;
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    for (const table of publicTables) {
      assert.deepEqual(
        await fingerprint(table),
        (await client.query(
          `SELECT count(*)::int AS count,
            md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) AS hash
           FROM ${quote(table)} t`,
        )).rows[0],
        `Post-rollback comparison failed for ${table}`,
      );
    }
    await client.query("ROLLBACK");
    transactionOpen = false;
  }

  console.log(JSON.stringify({
    mode: apply ? "COMMITTED" : "ROLLED BACK AFTER VERIFIED REHEARSAL",
    database: target.name,
    postedJournalsRemoved: journalIds.length,
    journalLinesRemoved: lineCount,
    journalDebitAndCreditReversed: decimal(totalDebit),
    linkedFinanceEventsRemoved: targetEvents.length,
    postedJournalApprovalsRemoved: journalApprovals.length,
    linkedPurchaseOrderApprovalsRemoved: purchaseOrderApprovals.length,
    directSourceRowsRemoved: {
      purchaseInvoices: purchaseRows.length,
      goodsReceipts: receiptRows.length,
      pettyCashVouchers: pettyCashRows.length,
      purchaseOrders: poRows.length,
      purchaseOrderLines: poLines.length,
      payrollEntries: payrollRows.length,
    },
    inventoryMovementsRemoved: stockMovements.length,
    accountsAdjusted: accountIds.length,
    inventoryItemsAdjusted: itemIds.length,
    resultingInventory: itemBalancesAfter,
    protectedApprovedJournals: expectedApprovedJournalIds.length,
    protectedNeedsReviewEvents: reviewEvents.length,
    backupPath,
  }, null, 2));
} catch (error) {
  if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
