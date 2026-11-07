import assert from "node:assert/strict";
import express from "express";
import { randomUUID } from "node:crypto";
import { setFinanceTestQueryHandler } from "./finance-test-db";
import operationsRouter from "../../src/routes/operations";
import salesReturnsRouter from "../../src/routes/sales-returns";
import salesRefundsRouter from "../../src/routes/sales-refunds";
import { publicQrRouter,staffQrRouter } from "../../src/routes/qr-orders";
import financeRouter from "../../src/routes/finance";
import { createFinancePostingEvent, retryFinancePostingEvent } from "../../src/lib/finance-posting";
import { mapPosOrderToEInvoice } from "../../src/lib/pos-einvoice";

export async function run(client:any) {
  setFinanceTestQueryHandler((sql,params)=>client.query(sql,params));
  const map={salesRevenue:"sales",vatControl:"vat",inventoryAsset:"inventory",costOfSales:"cogs",accountsReceivable:"ar",
    paymentMethodAccounts:{cash:"cash",card:"cash",bank:"cash"}};
  const saveMap=(data:any)=>client.query(`INSERT INTO company_settings(key,value) VALUES('finance_account_mappings',$1)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`,[JSON.stringify(data)]);
  await saveMap(map);
  await client.query(`INSERT INTO accounts(id,code,name,type,branch,status,balance) VALUES
    ('cash','100','Cash','Assets','Hoora','Active',0),('ar','110','AR','Assets','Hoora','Active',0),
    ('inventory','120','Inventory','Assets','Hoora','Active',20),('equity','300','Equity','Equity','Hoora','Active',20),
    ('sales','400','Sales','Revenue','Hoora','Active',0),('vat','200','VAT','Liabilities','Hoora','Active',0),
    ('cogs','500','COGS','Cost of Goods Sold','Hoora','Active',0)`);
  await client.query(`INSERT INTO payment_methods(id,name,type,enabled) VALUES
    ('cash','Cash','cash',true),('card','Card','CaRd',true),('bank','Bank',' bAnK ',true),
    ('disabled','Disabled Cash','cash',false),('corporate','Corporate Account','corporate',true),
    ('voucher','Gift Card','voucher',true),('crypto','Crypto','crypto',true)`);
  await client.query(`INSERT INTO tax_settings(section,data) VALUES
    ('vat','{"vatRegistered":true,"vatRate":10,"vatInclusive":false}'),
    ('service','{"serviceChargeEnabled":false,"serviceChargeRate":0}'),('categories','{}')`);
  await client.query(`INSERT INTO restaurant_tables(id,number,zone,location,capacity,status) VALUES('table','1','Dining','Hoora',4,'Available')`);
  await client.query(`INSERT INTO menu_items(id,name,category_id,category_name,price,vat_treatment,available) VALUES('meal','Rice Meal',1,'Food',5,'standard',true)`);
  await client.query(`INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,unit_cost,location,status)
    VALUES('rice','Rice','Food','10','1','kg',2,'Hoora','OK')`);
  // Only schema metadata is inspected; the fixture remains wholly inside temporary tables.
  const recipeColumns=(await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='recipes'")).rows.map((row:any)=>row.column_name);
  assert(recipeColumns.includes("yield_portions"));
  await client.query(`INSERT INTO recipes(id,name,menu_item,yield_portions,ingredients)
    VALUES(1,'Rice Recipe','Rice Meal',1,'[{"name":"Rice","quantity":100,"unit":"g"}]')`);
  const app=express();app.use(express.json());app.use("/api",publicQrRouter);
  app.use((req:any,_res,next)=>{
    req.staff={id:"tester",name:"Isolated Test",role:req.headers["x-scoped"]?"Manager":"Super Admin",branch:"Hoora",
      outlets:req.headers["x-scoped"]?["Muharraq"]:["Hoora"],permissions:{finance:true,pos:true,invoicing:true},moduleAccess:null};
    req.log={error(){}};next();
  });
  app.use("/api",operationsRouter,staffQrRouter,salesReturnsRouter,salesRefundsRouter,financeRouter);
  const server=app.listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const call=async(route:string,method="GET",body?:any,status=200,scoped=false)=>{
    const response=await fetch(`http://127.0.0.1:${(server.address()as any).port}/api${route}`,{
      method,headers:{"Content-Type":"application/json",...(scoped?{"x-scoped":"yes"}:{})},
      body:body===undefined?undefined:JSON.stringify(body),
    });const value=await response.json();
    assert.equal(response.status,status,JSON.stringify(value));return value;
  };
  const scalar=async(sql:string,params?:any[])=>Number(Object.values((await client.query(sql,params)).rows[0])[0]);
  try{
    const menu=await call("/public/qr-menu?table=table");assert.equal(menu.branch,"Hoora");assert.equal(menu.items[0].price,5);
    await call("/public/qr-menu?table=invalid","GET",undefined,404);
    const requestId=randomUUID();
    const qr={requestId,tableId:"table",items:[{itemId:"meal",quantity:2}]};
    const requested=await call("/public/qr-orders","POST",qr,201);
    assert.equal(requested.total,11);assert.equal(requested.status,"Pending");
    await call("/public/qr-orders","POST",qr,201);
    assert.equal(await scalar("SELECT count(*) FROM qr_order_requests"),1);
    assert.equal(await scalar("SELECT count(*) FROM journal_entries"),0);
    assert.equal(await scalar("SELECT count(*) FROM orders"),0);
    assert.equal((await call("/qr-order-requests","GET",undefined,200,true)).length,0);
    await call(`/qr-order-requests/${requestId}/reject`,"POST",{},403,true);
    const order={qrRequestId:requestId,location:"Hoora",tableNo:"T-1",tableId:"table",amount:11,status:"Preparing",
      paymentMode:"single",payments:[{paymentMethodId:"cash",amount:11,tenderedAmount:11}],
      orderType:"dine-in",items:[{itemId:"meal",name:"Rice Meal",category:"Food",quantity:2,unitPrice:5,lineTotal:10}]};
    await call("/orders","POST",{...order,items:[{...order.items[0],quantity:1}]},409);
    assert.equal(await scalar("SELECT count(*) FROM order_payments"),0);
    const saved=await call("/orders","POST",order,201);
    assert.equal(await scalar("SELECT count(*) FROM journal_entries"),0);
    await call("/orders","POST",order,409);
    const served = await call(`/orders/${saved.id}/status`,"PATCH",{status:"Served"});
    assert.equal(served.financePosting.status,"Posted");
    assert.equal(served.costPosting.status,"Posted");
    assert.equal(await scalar("SELECT count(*) FROM journal_entries"),2);
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='cogs'"),0.4);
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='inventory'"),19.6);
    assert.equal(await scalar("SELECT current_stock FROM inventory_items WHERE id='rice'"),9.8);
    const posEvent=(await client.query("SELECT * FROM finance_posting_events WHERE source_type='pos_order' AND source_id=$1",[saved.id])).rows[0];
    const invoiceView=mapPosOrderToEInvoice(served,posEvent);
    assert(invoiceView,"Complete served POS order must have an E-Invoice view");
    assert.equal(invoiceView.total,11);
    assert.equal(await scalar("SELECT count(*) FROM journal_entries"),2,"Reading an E-Invoice must not post again");
    const initialLedger=await call("/general-ledger");
    assert.equal(initialLedger.accounts.find((a:any)=>a.id==="cash").closing_balance,11);
    assert.equal(initialLedger.lines.filter((line:any)=>line.account_id==="cash").length,1);
    const initialTb=await call("/trial-balance?month=2026-10");
    assert.equal(initialTb.find((a:any)=>a.id==="cash").closing_debit,11);
    assert.equal(initialTb.find((a:any)=>a.id==="sales").closing_credit,10);
    assert.equal(initialTb.find((a:any)=>a.id==="vat").closing_credit,1);
    const revenue=await call("/revenue-management");
    assert.equal(revenue.pos_revenue,11,"Operational gross must include VAT");
    assert.equal(revenue.pos_posting_summary.posted_count,1);
    assert.equal(revenue.pos_posting_summary.unposted_count,0);
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='ar'"),0,"Fully paid POS sale must not create receivables");
    console.log("PASS: POS E-Invoice, payment ledger, VAT and Trial Balance reconcile to one BHD 11 paid sale, without duplicate posting.");
    await call(`/orders/${saved.id}/status`,"PATCH",{status:"Served"});
    assert.equal(await scalar("SELECT count(*) FROM journal_entries"),2);
    assert.equal(await scalar("SELECT count(*) FROM inventory_transactions"),1);
    console.log("PASS: QR is unpaid/no ledger until staff checkout; Served posts revenue and valued COGS once.");

    await saveMap({...map,costOfSales:""});
    const second=await call("/orders","POST",{...order,qrRequestId:undefined,status:"Served"},201);
    assert.equal(second.costPosting.status,"NeedsReview");
    const review=(await client.query("SELECT * FROM finance_posting_events WHERE source_type='pos_order_cost' AND source_id=$1",[second.id])).rows[0];
    await client.query("UPDATE inventory_items SET unit_cost=999 WHERE id='rice'");
    await saveMap(map);await retryFinancePostingEvent(client,review.id,{id:"tester",name:"Test"});
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='cogs'"),0.8);
    assert.equal(await scalar("SELECT current_stock FROM inventory_items WHERE id='rice'"),9.6);
    console.log("PASS: Cost mapping retry uses immutable cost, never consumes stock twice or uses a later cost.");

    await client.query(`INSERT INTO back_office_invoices(id,no,customer_name,date,due_date,branch,status,subtotal,vat,total,amount_due)
      VALUES('invoice','INV-TEST','Customer','2026-10-22','2026-11-22','Hoora','Issued',10,1,11,6)`);
    await createFinancePostingEvent(client,{sourceType:"invoice",sourceId:"invoice",eventType:"issued",description:"Test Invoice",date:"2026-10-22",branch:"Hoora",
      lines:[{accountId:"ar",debit:11,credit:0},{accountId:"sales",debit:0,credit:10},{accountId:"vat",debit:0,credit:1}]});
    await createFinancePostingEvent(client,{sourceType:"invoice_receipt",sourceId:"receipt",eventType:"paid",description:"Test Receipt",date:"2026-10-22",branch:"Hoora",
      lines:[{accountId:"cash",debit:5,credit:0},{accountId:"ar",debit:0,credit:5}]});
    const ret=await call("/sales-returns","POST",{invoiceRef:"INV-TEST",customer:"Customer",branch:"Hoora",reason:"Returned",
      date:"2026-10-22",lines:[{item:"Rice Meal",qty:1,unitPrice:11}]},201);
    await call(`/sales-returns/${ret.id}/status`,"PATCH",{status:"Refunded"},409);
    await call(`/sales-returns/${ret.id}/status`,"PATCH",{status:"Approved"});
    const returned=(await call("/sales-returns")).find((row:any)=>row.id===ret.id);
    assert.equal(Number(returned.refundable_amount),5);assert.equal(returned.credit_posting_status,"Posted");
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='ar'"),-5);
    assert.equal(await scalar("SELECT count(*) FROM inventory_transactions"),2,"Returned cooked food must not restock raw rice");
    const refund={requestId:randomUUID(),amount:2,paymentMethodId:"cash",date:"2026-10-22"};
    await call(`/sales-returns/${ret.id}/refund`,"POST",refund,403,true);
    await call(`/sales-returns/${ret.id}/refund`,"POST",refund);
    await call(`/sales-returns/${ret.id}/refund`,"POST",refund);
    assert.equal(await scalar("SELECT count(*) FROM sales_return_refunds"),1);
    for (const paymentMethodId of ["disabled","corporate","voucher","crypto"]) {
      await call(`/sales-returns/${ret.id}/refund`,"POST",
        {...refund,requestId:randomUUID(),amount:1,paymentMethodId,reference:"Cannot bypass allowed type"},400);
    }
    for (const paymentMethodId of ["card","bank"]) {
      await call(`/sales-returns/${ret.id}/refund`,"POST",
        {...refund,requestId:randomUUID(),amount:1,paymentMethodId},400);
    }
    await call(`/sales-returns/${ret.id}/refund`,"POST",{...refund,requestId:randomUUID(),amount:4},409);
    await call(`/sales-returns/${ret.id}/refund`,"POST",
      {...refund,requestId:randomUUID(),amount:1,paymentMethodId:"card",reference:"Card payout"},200);
    await call(`/sales-returns/${ret.id}/refund`,"POST",
      {...refund,requestId:randomUUID(),amount:2,paymentMethodId:"bank",reference:"Bank payout"},200);
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='ar'"),0);
    assert.equal((await call("/sales-returns")).find((row:any)=>row.id===ret.id).status,"Refunded");
    const duplicate=await call("/sales-returns","POST",{invoiceRef:"invoice",customer:"Customer",branch:"Hoora",reason:"Duplicate",
      date:"2026-10-22",lines:[{item:"Rice Meal",qty:1,unitPrice:11}]},201);
    await call(`/sales-returns/${duplicate.id}/status`,"PATCH",{status:"Approved"},409);
    const posReturn=await call("/sales-returns","POST",{invoiceRef:saved.id,customer:"POS Customer",branch:"Hoora",reason:"Full sale refund",
      date:"2026-10-22",lines:[{item:"Rice Meal (2 portions, including original VAT)",qty:1,unitPrice:11}]},201);
    await call(`/sales-returns/${posReturn.id}/status`,"PATCH",{status:"Approved"});
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='cash'"),22,"Credit must not pretend cash was refunded");
    await client.query("UPDATE payment_methods SET type='Cash' WHERE id='cash'");
    await call(`/sales-returns/${posReturn.id}/refund`,"POST",{...refund,requestId:randomUUID(),amount:11});
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='cash'"),11);
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='ar'"),0);
    assert.equal(await scalar("SELECT balance FROM accounts WHERE id='cogs'"),0.8);
    const imbalance=await scalar(`SELECT sum(CASE WHEN type IN ('Assets','Expenses','Other Expenses','Cost of Goods Sold')
      THEN balance ELSE -balance END) FROM accounts`);
    assert.equal(imbalance,0,"Trial Balance must still tally after sales, credits, tax reversals and refunds");
    const tb=await call("/trial-balance?month=2026-10");
    assert.equal(tb.reduce((sum:number,row:any)=>sum+Number(row.closing_debit),0),
      tb.reduce((sum:number,row:any)=>sum+Number(row.closing_credit),0));
    const pnl=await call("/pnl?from=2026-10-01&to=2026-10-31&branch=Hoora");
    assert.equal(pnl.find((row:any)=>row.id==="sales").period_amount,10);
    assert.equal(pnl.find((row:any)=>row.id==="cogs").period_amount,0.8);
    const sheet=await call("/balance-sheet");
    const assets=sheet.filter((row:any)=>row.type==="Assets").reduce((sum:number,row:any)=>sum+Number(row.statement_balance),0);
    const claims=sheet.filter((row:any)=>row.type!=="Assets").reduce((sum:number,row:any)=>sum+Number(row.statement_balance),0);
    assert.equal(Math.round(assets*1000),Math.round(claims*1000));
    console.log("PASS: Credit reverses original sales/VAT, cash refunds capped at prior payments, duplicate/over-refunds blocked, ledger balanced.");
    console.log("PASS: POS credits stage customer credit until actual refund; Trial Balance, P&L and Balance Sheet APIs match the ledger.");
    console.log("PASS: lowercase cash, mixed-case card/bank and legacy Cash refunds work; non-cash references, enabled flags, permissions, entitlement caps and idempotency remain enforced.");
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
