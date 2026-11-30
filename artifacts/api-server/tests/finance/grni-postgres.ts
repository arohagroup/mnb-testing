import assert from "node:assert/strict";
import express from "express";
import procurementRouter from "../../src/routes/procurement-entries";
import { createFinancePostingEvent, retryFinancePostingEvent, isFinancePostingEventRetryable } from "../../src/lib/finance-posting";
import { setFinanceTestQueryHandler } from "./finance-test-db";
import { addSupplierOption, loadSupplierOptions, removeSupplierCategory } from "../../src/lib/supplier-options";

export async function run(client: any) {
  let injectInventoryFailure = false;
  setFinanceTestQueryHandler(async (sql, params) => {
    if (injectInventoryFailure && /INSERT INTO inventory_transactions/.test(sql)) {
      injectInventoryFailure = false;
      throw new Error("Isolated inventory failure");
    }
    return client.query(sql, params);
  });
  const map = { grniClearing: "grni", accountsPayable: "ap", vatInputControl: "vat" };
  const saveMap = (value: any) => client.query(
    "INSERT INTO company_settings(key,value) VALUES ('finance_account_mappings',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",
    [JSON.stringify(value)],
  );
  await saveMap(map);
  await client.query(
    `INSERT INTO tax_settings(section,data) VALUES
      ('vat',$1),('service',$2)
     ON CONFLICT(section) DO UPDATE SET data=EXCLUDED.data`,
    [
      JSON.stringify({ vatRegistered: true, vatRate: 10, vatInclusive: false }),
      JSON.stringify({ serviceChargeEnabled: false, serviceChargeRate: 0 }),
    ],
  );
  await client.query(`INSERT INTO vendors(id,name,contact_person,phone,email,category,status) VALUES
    ('vendor-active','Test Vendor','Test','','','Other','Active'),
    ('vendor-pending','Pending Vendor','Test','','','Other','Pending'),
    ('vendor-inactive','Inactive Vendor','Test','','','Other','Inactive')`);
  await client.query(`INSERT INTO accounts(id,code,name,type,branch,status,balance) VALUES
    ('asset','100','Test Furniture','Assets','Muharraq','Active',0),
    ('wrong-branch','101','Head Office Asset','Assets','Head Office','Active',0),
    ('grni','200','Test GRNI','Liabilities','All Branches','Active',0),
    ('ap','201','Test Payables','Liabilities','All Branches','Active',0),
    ('vat','102','Test Input VAT','Assets','All Branches','Active',0)`);
  await client.query(`INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,location,status)
    VALUES ('item','Test Furniture Item','Other','0','0','kg','Muharraq','Active')`);
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.staff = { id: "test", name: "Isolated Test", role: req.headers["x-scoped"] ? "Manager" : "Super Admin",
      branch: "Muharraq", outlets: req.headers["x-scoped"] ? ["Hoora"] : ["Muharraq"] };
    req.log = { error() {} };
    next();
  });
  app.use("/api", procurementRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const call = async (route: string, method = "GET", body?: any, expected = 200, scoped = false) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api${route}`, {
      method, headers: { "Content-Type": "application/json", ...(scoped ? { "x-scoped": "yes" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value = await response.json();
    assert.equal(response.status, expected, JSON.stringify(value));
    return value;
  };
  const balance = async (id: string) => Number((await client.query("SELECT balance FROM accounts WHERE id=$1", [id])).rows[0].balance);
  const stock = async () => Number((await client.query("SELECT current_stock FROM inventory_items WHERE id='item'")).rows[0].current_stock);
  const count = async (table: string) => Number((await client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
  const receipt = async (accountId = "asset", vatRate?: number) => call("/goods-receiving", "POST", {
    vendor: "Test Vendor", branch: "Muharraq", accountId, date: "2026-10-20",
    ...(vatRate !== undefined ? { vatRate } : {}),
    lines: [{ item: "Test Furniture Item", orderedQty: 10, receivedQty: 10, unit: "kg", unitCost: 10 }],
  }, 201);
  const postReceipt = async (g: any) => {
    await call(`/goods-receiving/${g.id}/status`, "PATCH", { status: "Verified" });
    return call(`/goods-receiving/${g.id}/status`, "PATCH", { status: "Posted" });
  };
  const invoice = (g: any, amount = 100, vat = 10) => ({
    vendor: "Test Vendor", item: "Test Furniture Item", quantity: amount / 10, unitPrice: 10, vat,
    goodsReceiptId: g.id, accountId: "asset", date: "2026-10-20",
  });
  try {
    const receiptsBeforeSupplierChecks = await count("goods_receiving");
    const originalOptions = await loadSupplierOptions(client);
    assert(originalOptions.categories.includes("Produce"));
    assert(originalOptions.categories.includes("Other"), "Existing supplier categories must remain selectable");
    const customCategory = await addSupplierOption(client, { kind: "category", name: "  Special   Spices  " });
    assert(customCategory.categories.includes("Special Spices"));
    const customTerm = await addSupplierOption(client, { kind: "paymentTerm", name: "Net 90" });
    assert(customTerm.paymentTerms.includes("Net 90"));
    const reloadedOptions = await loadSupplierOptions(client);
    assert(reloadedOptions.categories.includes("Special Spices"), "Custom categories must survive a fresh lookup");
    assert(reloadedOptions.paymentTerms.includes("Net 90"), "Custom terms must survive a fresh lookup");
    assert(reloadedOptions.deletableCategories.includes("Special Spices"));
    assert(!reloadedOptions.deletableCategories.includes("Produce"));
    assert(!reloadedOptions.deletableCategories.includes("Other"));
    await assert.rejects(addSupplierOption(client, { kind: "category", name: "special spices" }), /already exists/);
    await assert.rejects(addSupplierOption(client, { kind: "paymentTerm", name: "net 90" }), /already exists/);
    await assert.rejects(addSupplierOption(client, { kind: "category", name: "   " }), /between 1 and 64/);
    await assert.rejects(addSupplierOption(client, { kind: "paymentTerm", name: "x".repeat(65) }), /between 1 and 64/);
    const deletedOptions = await removeSupplierCategory(client, "special spices");
    assert(!deletedOptions.categories.includes("Special Spices"));
    assert(!deletedOptions.deletableCategories.includes("Special Spices"));
    assert(deletedOptions.paymentTerms.includes("Net 90"));
    assert(!(await loadSupplierOptions(client)).categories.includes("Special Spices"));
    await assert.rejects(removeSupplierCategory(client, "Produce"), /Built-in categories/);
    await assert.rejects(removeSupplierCategory(client, "Other"), /used by a supplier/);
    await assert.rejects(removeSupplierCategory(client, "Special Spices"), /no longer exists/);
    await assert.rejects(removeSupplierCategory(client, "   "), /valid category/);
    await addSupplierOption(client, { kind: "category", name: "Assigned" });
    await client.query("UPDATE vendors SET category='  assigned  ' WHERE id='vendor-active'");
    assert(!(await loadSupplierOptions(client)).deletableCategories.includes("Assigned"));
    await assert.rejects(removeSupplierCategory(client, "ASSIGNED"), /used by a supplier/);
    assert.equal((await client.query("SELECT category FROM vendors WHERE id='vendor-active'")).rows[0].category, "  assigned  ");
    await client.query("UPDATE vendors SET category='Other' WHERE id='vendor-active'");
    await removeSupplierCategory(client, "Assigned");
    assert((await addSupplierOption(client, { kind: "category", name: "Special Spices" })).categories.includes("Special Spices"), "Deleted categories may be deliberately added again");
    assert.deepEqual(JSON.parse((await client.query("SELECT value FROM company_settings WHERE key='finance_account_mappings'")).rows[0].value), map);
    for (const vendor of ["Pending Vendor", "Inactive Vendor", "Unknown Vendor"]) {
      const rejected = await call("/goods-receiving", "POST", {
        vendor, branch: "Muharraq", lines: [{ item: "Test Furniture Item", receivedQty: 1, unit: "kg", unitCost: 1 }],
      }, 400);
      assert.match(rejected.error, /approved, active supplier/);
    }
    assert.equal(await count("goods_receiving"), receiptsBeforeSupplierChecks);
    const g = await receipt();
    assert.equal(g.grniFlow, true);
    assert.equal(Number(g.lines[0].vatRate), 10, "The GRN saves the configured VAT estimate");
    assert.equal(await balance("asset"), 0);
    await call(`/goods-receiving/${g.id}/status`, "PATCH", { status: "Posted" }, 409);
    const posted = await postReceipt(g);
    assert.equal(posted.financePosting.status, "Posted");
    assert.equal(await balance("asset"), 100);
    assert.equal(await balance("grni"), 100);
    assert.equal(await balance("vat"), 0, "A GRN VAT estimate must not post Input VAT");
    assert.equal(await stock(), 10);

    const unvalued = await call("/goods-receiving", "POST", {
      vendor: "Test Vendor",
      branch: "Muharraq",
      accountId: "asset",
      date: "2026-10-20",
      lines: [{ item: "Test Furniture Item", orderedQty: 10, receivedQty: 0, unit: "kg", unitCost: 10 }],
    }, 201);
    await call(`/goods-receiving/${unvalued.id}/status`, "PATCH", { status: "Verified" });
    const beforeUnvaluedPost = {
      financeEvents: await count("finance_posting_events"),
      journals: await count("journal_entries"),
      inventoryMovements: await count("inventory_transactions"),
      stock: await stock(),
    };
    const blockedPost = await call(`/goods-receiving/${unvalued.id}/status`, "PATCH", { status: "Posted" }, 400);
    assert.match(blockedPost.error, /positive valued receipt/i);
    assert.equal((await client.query("SELECT status FROM goods_receiving WHERE id=$1", [unvalued.id])).rows[0].status, "Verified");
    assert.deepEqual({
      financeEvents: await count("finance_posting_events"),
      journals: await count("journal_entries"),
      inventoryMovements: await count("inventory_transactions"),
      stock: await stock(),
    }, beforeUnvaluedPost, "An unvalued receipt must not post finance or inventory activity");

    const journals = await count("journal_entries");
    await call(`/goods-receiving/${g.id}/status`, "PATCH", { status: "Posted" });
    assert.equal(await count("journal_entries"), journals);
    assert.equal(await stock(), 10);
    const grnOption = (await call("/purchase-entries/grn-options")).find((o: any) => o.id === g.id);
    assert.equal(grnOption.vatRate, 10, "The GRN estimate is offered as the invoice's starting VAT rate");
    assert.equal((await call("/purchase-entries/grn-options", "GET", undefined, 200, true)).length, 0);
    await call(`/goods-receiving/${g.id}/status`, "PATCH", { status: "Posted" }, 404, true);
    await call("/purchase-entries", "POST", invoice(g, 99), 409);
    await call("/purchase-entries", "POST", { ...invoice(g), vendor: "Wrong Vendor" }, 409);
    let p = await call("/purchase-entries", "POST", invoice(g), 201);
    assert.equal(Number(p.total), 110);
    await call("/purchase-entries", "POST", invoice(g), 409);
    await call(`/purchase-entries/${p.id}`, "PUT", { ...invoice(g), goodsReceiptId: null });
    p = await call(`/purchase-entries/${p.id}`, "PUT", invoice(g));
    assert.equal(p.goodsReceiptId, g.id);
    await call(`/purchase-entries/${p.id}/status`, "PATCH", { status: "Received" }, 409);
    await call(`/purchase-entries/${p.id}/status`, "PATCH", { status: "Approved" });
    const received = await call(`/purchase-entries/${p.id}/status`, "PATCH", { status: "Received" });
    assert.equal(received.financePosting.status, "Posted");
    assert.equal(await balance("grni"), 0);
    assert.equal(await balance("ap"), 110);
    assert.equal(await balance("vat"), 10);
    assert.equal(await stock(), 10, "Matched invoice must not receive inventory twice");
    const postedCount = await count("journal_entries");
    await call(`/purchase-entries/${p.id}/status`, "PATCH", { status: "Received" });
    assert.equal(await count("journal_entries"), postedCount);
    await call(`/purchase-entries/${p.id}/status`, "PATCH", { status: "Draft" }, 409);
    await call(`/purchase-entries/${p.id}`, "PUT", invoice(g), 409);
    const returned = await call("/goods-receiving/returns", "POST", {
      sourceGrnId: g.id, date: "2026-10-20", reason: "Damaged",
      lines: [{ sourceLineIndex: 0, returnQty: 2 }],
    }, 201);
    assert.equal(returned.financePosting.status, "Posted");
    assert.equal(await balance("asset"), 80);
    assert.equal(await balance("grni"), -20, "After-invoice physical return awaits the supplier credit");
    assert.equal(await stock(), 8);

    const beforeReturn = await receipt();
    await postReceipt(beforeReturn);
    await call("/goods-receiving/returns", "POST", {
      sourceGrnId: beforeReturn.id, date: "2026-10-20", reason: "Before invoice",
      lines: [{ sourceLineIndex: 0, returnQty: 2 }],
    }, 201);
    const option = (await call("/purchase-entries/grn-options")).find((o: any) => o.id === beforeReturn.id);
    assert.equal(option.remainingValue, 80);
    await call("/purchase-entries", "POST", invoice(beforeReturn, 100), 409);
    await call("/purchase-entries", "POST", invoice(beforeReturn, 80, 0), 201);

    await saveMap({ accountsPayable: "ap", vatInputControl: "vat" });
    const unmapped = await receipt();
    const review = await postReceipt(unmapped);
    assert.equal(review.financePosting.status, "NeedsReview");
    const stockBeforeRetry = await stock();
    await saveMap(map);
    const retry = await retryFinancePostingEvent(client, review.financePosting.id, { id: "test", name: "Test" });
    assert.equal(retry.status, "Posted");
    assert.equal(await stock(), stockBeforeRetry, "Finance retry must not receive stock again");
    assert.equal(isFinancePostingEventRetryable({ source_type: "goods_receiving", event_type: "posted", source_payload: {} }), false);
    const wrongBranch = await postReceipt(await receipt("wrong-branch"));
    assert.equal(wrongBranch.financePosting.status, "NeedsReview");
    assert.match(wrongBranch.financePosting.reason, /branch/);

    const rollbackReceipt = await receipt();
    await call(`/goods-receiving/${rollbackReceipt.id}/status`, "PATCH", { status: "Verified" });
    const beforeFailure = { balance: await balance("asset"), journals: await count("journal_entries"), stock: await stock() };
    injectInventoryFailure = true;
    await call(`/goods-receiving/${rollbackReceipt.id}/status`, "PATCH", { status: "Posted" }, 500);
    assert.equal((await client.query("SELECT status FROM goods_receiving WHERE id=$1", [rollbackReceipt.id])).rows[0].status, "Verified");
    assert.deepEqual({ balance: await balance("asset"), journals: await count("journal_entries"), stock: await stock() }, beforeFailure);
    const reversalGrn = await receipt();
    const reversalSource = await postReceipt(reversalGrn);
    await client.query(
      `INSERT INTO journal_entries(id,no,date,branch,description,status,lines)
       VALUES ('reversal-test','REV-TEST','2026-10-20','Muharraq',$1,'Draft','[]')`,
      [`Reversal of journal ${reversalSource.financePosting.journal_id} (test) — test`],
    );
    await call("/purchase-entries", "POST", invoice(reversalGrn), 409);
    await client.query(`INSERT INTO accounts(id,code,name,type,branch,status,balance) VALUES
      ('ho-ap','HO-AP','HO Payables','Liabilities','Head Office','Active',0),
      ('ho-vat','HO-VAT','HO VAT','Assets','Head Office','Active',0),
      ('ho-petty','HO-PC','HO Petty Cash','Assets','Head Office','Active',0),
      ('branch-ap','M-AP','Muharraq Payables','Liabilities','Muharraq','Active',0),
      ('branch-vat','M-VAT','Muharraq VAT','Assets','Muharraq','Active',0),
      ('branch-petty','M-PC','Muharraq Petty Cash','Assets','Muharraq','Active',0),
      ('branch-fuel','M-FUEL','Muharraq Fuel','Expenses','Muharraq','Active',0),
      ('hoora-petty','H-PC','Hoora Petty Cash','Assets','Hoora','Active',0),
      ('hoora-repairs','H-REP','Hoora Repairs','Expenses','Hoora','Active',0)`);
    const baseMap = { ...map, accountsPayable: "ho-ap", vatInputControl: "ho-vat", pettyCash: "ho-petty" };
    await saveMap(baseMap);
    const branchReceipt = await receipt();
    await postReceipt(branchReceipt);
    const branchInvoice = await call("/purchase-entries", "POST", invoice(branchReceipt), 201);
    await call(`/purchase-entries/${branchInvoice.id}/status`, "PATCH", { status: "Approved" });
    const blockedInvoice = await call(`/purchase-entries/${branchInvoice.id}/status`, "PATCH", { status: "Received" });
    assert.equal(blockedInvoice.financePosting.status, "NeedsReview");
    const blockedCash = [];
    for (const [branch, category, amount] of [["Muharraq", "Fuel", 10], ["Hoora", "Repairs", 25]] as const) {
      blockedCash.push(await createFinancePostingEvent(client, {
        sourceType: "petty_cash", sourceId: `test-${branch}`, eventType: "paid",
        sourcePayload: { category, amount }, branch, date: "2026-10-20",
        description: `${branch} cash expense`, reason: "Missing branch mapping",
      }));
    }
    const stockBeforeBranchRetries = await stock();
    const grniBeforeBranchRetries = await balance("grni");
    await saveMap({ ...baseMap, branchMappings: {
      Muharraq: { accountsPayable: "branch-ap", vatInputControl: "branch-vat",
        pettyCash: "branch-petty", expenseCategoryAccounts: { Fuel: "branch-fuel" } },
      Hoora: { pettyCash: "hoora-petty", expenseCategoryAccounts: { Repairs: "hoora-repairs" } },
    } });
    for (const event of [blockedInvoice.financePosting, ...blockedCash]) {
      assert.equal((await retryFinancePostingEvent(client, event.id, { id: "test", name: "Test" })).status, "Posted");
      await assert.rejects(retryFinancePostingEvent(client, event.id));
    }
    assert.equal(await balance("branch-ap"), 110);
    assert.equal(await balance("branch-vat"), 10);
    assert.equal(await balance("grni"), grniBeforeBranchRetries - 100);
    assert.equal(await balance("branch-fuel"), 10);
    assert.equal(await balance("hoora-repairs"), 25);
    assert.equal(await balance("branch-petty"), -10);
    assert.equal(await balance("hoora-petty"), -25);
    assert.equal(await balance("ho-ap"), 0);
    assert.equal(await balance("ho-vat"), 0);
    assert.equal(await balance("ho-petty"), 0);
    assert.equal(await stock(), stockBeforeBranchRetries, "Accounting retries must not receive inventory again");
    console.log("PASS: receipt/invoice journals, VAT, exact matching, duplicate and branch controls, draft editing, returns, branch-specific retries and atomic rollback.");
  } finally {
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
}
