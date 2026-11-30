import assert from "node:assert/strict";
import express from "express";
import entries from "../../src/routes/procurement-entries";
import procurement from "../../src/routes/procurement";
import finance from "../../src/routes/finance";
import { setFinanceTestQueryHandler } from "./finance-test-db";
import { loadPurchaseWorkspace } from "../../src/lib/purchase-workspace";
import { supplierPayableReport } from "../../src/lib/supplier-payables";
import { validateOrderTransition } from "../../src/lib/purchase-order-policy";

export async function run(client: any) {
  setFinanceTestQueryHandler((sql, params) => client.query(sql, params));
  const staff = { id: "tester", name: "P2P test", role: "Super Admin", branch: "All Branches",
    outlets: [], permissions: { finance: true, procurement: true }, moduleAccess: null } as any;
  await client.query("INSERT INTO branches(id,code,name,status) VALUES('branch','HOORA','Hoora','Active')");
  await client.query("INSERT INTO vendors(id,name,status,contact_person,phone,email,category) VALUES('vendor','P2P Supplier','Active','','','','Other')");
  await client.query(`INSERT INTO accounts(id,code,name,type,branch,status,balance) VALUES
    ('inventory','100','Inventory','Assets','All Branches','Active',0),
    ('grni','200','GRNI','Liabilities','All Branches','Active',0),
    ('ap','201','Accounts Payable','Liabilities','All Branches','Active',0),
    ('bank-ledger','101','Test Bank Ledger','Assets','All Branches','Active',1000),
    ('opening-equity','300','Opening Capital','Equity','All Branches','Active',1000)`);
  await client.query(`INSERT INTO bank_accounts(id,code,name,bank_name,branch,currency)
    VALUES('bank','BANK-TEST','P2P Bank','P2P Bank','Hoora','BHD')`);
  const mapping = { branchMappings: { Hoora: { grniClearing: "grni", accountsPayable: "ap", bankAccounts: { bank: "bank-ledger" } } } };
  await client.query("INSERT INTO company_settings(key,value) VALUES('finance_account_mappings',$1)", [JSON.stringify(mapping)]);
  await client.query(`INSERT INTO tax_settings(section,data) VALUES('vat','{"vatRegistered":false,"vatRate":0}')`);
  await client.query(`INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,location,status,unit_cost)
    VALUES('stock','Rice','Other','0','0','kg','Hoora','Critical',0)`);
  await client.query(`INSERT INTO purchase_orders(id,no,date,vendor_id,vendor_name,branch,status,total)
    VALUES('po','PO-P2P','2026-11-10','vendor','P2P Supplier','Hoora','Approved',100)`);
  await client.query(`INSERT INTO purchase_order_lines(po_id,item,qty,unit,unit_price,total) VALUES('po','Rice',100,'kg',1,100)`);
  assert.equal((await client.query("SELECT * FROM journal_entries")).rows.length, 0, "PO is not a GL journal");
  const app = express(); app.use(express.json());
  app.use((req: any, _res, next) => { req.staff = staff; req.log = { error() {} }; next(); });
  app.use("/api", entries, procurement, finance);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const call = async (path: string, method = "GET", body?: any, expected = 200) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api${path}`, {
      method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
    });
    const result = await r.json(); assert.equal(r.status, expected, JSON.stringify(result)); return result;
  };
  const balance = async (id: string) => Number((await client.query("SELECT balance FROM accounts WHERE id=$1", [id])).rows[0].balance);
  try {
    assert.throws(() => validateOrderTransition("Approved", "Received"), /automatically/);
    await call("/goods-receiving", "POST", {
      vendor: "P2P Supplier", branch: "Hoora", poRef: "PO-P2P", accountId: "inventory", date: "2026-11-11",
      lines: [{ item: "Rice", orderedQty: 100, receivedQty: 50, unit: "kg", unitCost: 2 }],
    }, 409);
    const receipt = await call("/goods-receiving", "POST", {
      vendor: "P2P Supplier", branch: "Hoora", poRef: "PO-P2P", accountId: "inventory", date: "2026-11-11",
      lines: [{ item: "Rice", orderedQty: 100, receivedQty: 50, unit: "kg", unitCost: 1 }],
    }, 201);
    if (receipt.status !== "Posted") {
      await call(`/goods-receiving/${receipt.id}/status`, "PATCH", { status: "Verified" });
      await call(`/goods-receiving/${receipt.id}/status`, "PATCH", { status: "Posted" });
    }
    assert.equal(await balance("inventory"), 50); assert.equal(await balance("grni"), 50);
    assert.equal((await client.query("SELECT status FROM purchase_orders WHERE id='po'")).rows[0].status, "Partially");
    const count = (await client.query("SELECT COUNT(*)::int AS n FROM journal_entries")).rows[0].n;
    await call(`/goods-receiving/${receipt.id}/status`, "PATCH", { status: "Posted" });
    assert.equal((await client.query("SELECT COUNT(*)::int AS n FROM journal_entries")).rows[0].n, count);
    const input = { vendor: "P2P Supplier", item: "Rice", quantity: 50, unitPrice: 1, vat: 0,
      goodsReceiptId: receipt.id, invoiceNo: "SUP-001", date: "2026-11-11" };
    await call("/purchase-entries", "POST", { ...input, quantity: 25, unitPrice: 2 }, 409);
    const invoice = await call("/purchase-entries", "POST", input, 201);
    await call("/purchase-entries", "POST", { ...input, invoiceNo: " sup-001 " }, 409);
    await call(`/purchase-entries/${invoice.id}/status`, "PATCH", { status: "Approved" });
    await client.query("UPDATE company_settings SET value='{}' WHERE key='finance_account_mappings'");
    await call(`/purchase-entries/${invoice.id}/status`, "PATCH", { status: "Received" }, 409);
    assert.equal((await client.query("SELECT status FROM purchase_entries WHERE id=$1", [invoice.id])).rows[0].status, "Approved");
    assert.equal(await balance("ap"), 0, "A failed invoice posting must not create AP");
    await client.query("UPDATE company_settings SET value=$1 WHERE key='finance_account_mappings'", [JSON.stringify(mapping)]);
    await call(`/purchase-entries/${invoice.id}/status`, "PATCH", { status: "Received" });
    await call(`/purchase-entries/${invoice.id}/status`, "PATCH", { status: "Paid" }, 409);
    assert.equal(await balance("grni"), 0); assert.equal(await balance("ap"), 50);
    const pay = { vendorName: "P2P Supplier", purchaseInvoiceId: invoice.id, method: "Bank Transfer",
      bank: "bank", reference: "TRF-PART", amount: 20, currency: "BHD", status: "Completed", date: "2026-11-12" };
    const partial = await call("/vendor-payments", "POST", pay, 201);
    assert.equal(await balance("ap"), 30); assert.equal(await balance("bank-ledger"), 980);
    assert.equal((await call("/purchase-entries")).find((i: any) => i.id === invoice.id).paymentStatus, "Partially Paid");
    await call("/vendor-payments", "POST", pay, 409);
    await call("/vendor-payments", "POST", { ...pay, amount: 31, reference: "OVERPAY" }, 409);
    await call("/vendor-payments", "POST", { ...pay, amount: 30, reference: "TRF-FINAL" }, 201);
    assert.equal(await balance("ap"), 0); assert.equal(await balance("bank-ledger"), 950);
    assert.equal(await balance("inventory"), 50, "Invoicing and paying do not receive stock again");
    assert.equal((await call("/purchase-entries")).find((i: any) => i.id === invoice.id).paymentStatus, "Paid");
    const report = await supplierPayableReport(client, () => true, true);
    assert.equal(report.reconciliation.reconciled, true);
    const ws = await loadPurchaseWorkspace(staff, "supplier-activity");
    assert.equal(ws.orders[0].remainingCommitment, 50);
    assert.equal(ws.activity.reduce((sum, a) => sum + a.grniImpact, 0), 0);
    assert.equal(ws.activity.reduce((sum, a) => sum + a.postedApImpact, 0), 0);
    assert.equal(ws.activity.reduce((sum, a) => sum + a.paymentImpact, 0), 50);
    assert(ws.activity.filter(a => a.kind !== "PurchaseOrder").every(a => a.journalNo && a.journalDebit === a.journalCredit));
    const tb = await call("/trial-balance?month=2026-11");
    const totalSide = (side: string) => Math.round(tb.reduce((sum: number, r: any) => sum + Number(r[side] || 0), 0) * 1000);
    assert.equal(totalSide("closing_debit"), totalSide("closing_credit"));
    const bs = await call("/balance-sheet?asOf=2026-11-30");
    assert.equal(Number(bs.find((r: any) => r.id === "inventory").statement_balance), 50);
    assert.equal(Number(bs.find((r: any) => r.id === "bank-ledger").statement_balance), 950);
    assert.equal(Number(bs.find((r: any) => r.id === "ap")?.statement_balance ?? 0), 0);
    console.log("PASS: partial GRN → GRNI → supplier invoice/AP → partial/final bank payments → supplier GL reconciliation; duplicates and overpayments blocked.");
    const postedPayment = ws.activity.find(a => a.id === `Payment:${partial.id}`)!;
    const reversal = await call(`/journal-entries/${postedPayment.journalId}/reverse`, "POST", { reason: "Isolated payment correction test" }, 201);
    assert.equal(reversal.status, "Draft");
    await call(`/journal-entries/${postedPayment.journalId}/reverse`, "POST", { reason: "Duplicate" }, 409);
    assert.equal(await balance("bank-ledger"), 950, "A reversal draft must not affect the ledger");
    // Approved fixture: actual authorization/approval workflow is covered by its own suite.
    await client.query("UPDATE journal_entries SET status='Approved' WHERE id=$1", [reversal.id]);
    await call(`/journal-entries/${reversal.id}/status`, "PATCH", { status: "Posted" });
    assert.equal(await balance("ap"), 20); assert.equal(await balance("bank-ledger"), 970);
    const corrected = await loadPurchaseWorkspace(staff, "supplier-activity");
    const reversalRow = corrected.activity.find(a => a.id === `Reversal:${reversal.id}`);
    assert.equal(reversalRow?.postedApImpact, 20);
    assert.equal(reversalRow?.paymentImpact, -20);
    assert(!reversalRow?.description.includes(postedPayment.journalId), "Visible reversal descriptions must not contain internal journal IDs");
    assert.equal((await supplierPayableReport(client, () => true, true)).reconciliation.reconciled, false,
      "A standalone journal reversal must expose, not conceal, a source-document mismatch");
    console.log("PASS: controlled reversal draft/posting and duplicate reversal guard; audit timeline shows the correction and supplier reconciliation flags the source mismatch.");
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
}
