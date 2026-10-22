import assert from "node:assert/strict";
import express from "express";
import { setFinanceTestQueryHandler } from "./finance-test-db";
import procurement from "../../src/routes/procurement";
import finance from "../../src/routes/finance";
import { createFinancePostingEvent } from "../../src/lib/finance-posting";
import { supplierPayableReport, invoiceBalance } from "../../src/lib/supplier-payables";

export async function run(client: any) {
  setFinanceTestQueryHandler((sql, params) => client.query(sql, params));
  for (const table of ["accounts","journal_entries","finance_posting_events","company_settings","purchase_entries",
    "vendor_payments","purchase_returns","purchase_orders","vendors","bank_accounts"]) {
    await client.query(`DELETE FROM ${table}`);
  }
  await client.query(`INSERT INTO accounts(id,code,name,type,branch,status,balance) VALUES
    ('ap','ap','Supplier Payable','Liabilities','Hoora','Active',0),
    ('cash','cash','Cash','Assets','Hoora','Active',0),
    ('inventory','inv','Inventory','Assets','Hoora','Active',0),
    ('vat','vat','VAT','Assets','Hoora','Active',0)`);
  const map = { branchMappings: { Hoora: { accountsPayable: "ap", cashOnHand: "cash" } } };
  await client.query(`INSERT INTO company_settings(key,value) VALUES('finance_account_mappings',$1)`, [JSON.stringify(map)]);
  const inv = (await client.query(`INSERT INTO purchase_entries(no,vendor,date,item,category,quantity,unit_price,vat,total,status,branch)
    VALUES('PUR-TEST','ABC Spices','2026-10-01','Spices','Dry Goods',5,10,10,55,'Received','Hoora') RETURNING *`)).rows[0];
  await client.query(`INSERT INTO purchase_entries(no,vendor,date,item,category,quantity,unit_price,vat,total,status,branch)
    VALUES('PUR-DRAFT','ABC Spices','2026-10-01','Spices','Dry Goods',5,10,10,55,'Draft','Hoora')`);
  await client.query(`INSERT INTO purchase_orders(id,no,date,vendor_name,branch,status,total)
    VALUES('po','PO-TEST','2026-10-01','ABC Spices','Hoora','Received',500)`);
  await createFinancePostingEvent(client, {
    sourceType:"purchase_entry",sourceId:String(inv.id),eventType:"received",date:inv.date,branch:"Hoora",
    description:"Supplier invoice",lines:[{accountId:"inventory",debit:50,credit:0},{accountId:"vat",debit:5,credit:0},{accountId:"ap",debit:0,credit:55}],
  });
  const app=express();app.use(express.json());app.use((req:any,_res,next)=>{
    req.staff={id:"tester",name:"Test",role:"Super Admin",branch:"All Branches",outlets:[],permissions:{finance:true,procurement:true},moduleAccess:null};
    req.log={error(){}};next();
  });app.use("/api",procurement,finance);
  const server=app.listen(0,"127.0.0.1");await new Promise<void>(resolve=>server.once("listening",resolve));
  const call=async(path:string,method="GET",body?:any,status=200)=>{
    const r=await fetch(`http://127.0.0.1:${(server.address()as any).port}/api${path}`,{method,headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
    const result=await r.json();assert.equal(r.status,status,JSON.stringify(result));return result;
  };
  try {
    let report=await call("/accounts-payable");
    assert.equal(report.invoices.length,1,"Drafts and purchase orders must not create invoice debt");
    assert.equal(report.reconciliation.documentBalance,55);
    assert.equal(report.reconciliation.ledgerBalance,55);
    assert.equal(report.reconciliation.reconciled,true);
    const payment={purchaseInvoiceId:inv.id,vendorName:"ABC Spices",amount:20,method:"Cash",date:"2026-10-02",status:"Completed",currency:"BHD",reference:"PAID"};
    await call("/vendor-payments","POST",{...payment,purchaseInvoiceId:undefined,poRef:"po"},409);
    await call("/vendor-payments","POST",{...payment,vendorName:"Wrong Supplier"},409);
    await call("/vendor-payments","POST",{...payment,amount:56},409);
    await call("/vendor-payments","POST",payment,201);
    report=await call("/accounts-payable");
    assert.equal(report.invoices[0].paidAmount,20);
    assert.equal(report.reconciliation.documentBalance,35);
    assert.equal(report.reconciliation.ledgerBalance,35);
    assert.equal(report.reconciliation.reconciled,true);
    assert.equal(Number((await client.query("SELECT balance FROM accounts WHERE id='inventory'")).rows[0].balance),50,"Payment must not consume stock");
    await call("/vendor-payments","POST",{...payment,amount:36},409);
    const pending=await call("/vendor-payments","POST",{...payment,amount:35,status:"Pending"},201);
    await call(`/vendor-payments/${pending.id}`,"PUT",{status:"Completed"});
    report=await call("/accounts-payable");
    assert.equal(report.reconciliation.documentBalance,0);
    assert.equal(report.reconciliation.ledgerBalance,0);
    assert.equal(report.invoices[0].status,"Paid","Full payment should update the invoice status without a second journal");
    await call(`/vendor-payments/${pending.id}`,"PUT",{status:"Completed"},409);
    assert.equal((await call("/vendor-payments/options")).invoices[0].outstandingAmount,0);
    assert.equal(invoiceBalance(inv,[{purchase_invoice_id:inv.id,status:"Completed",amount:20,currency:"BHD"}],
      [{source_invoice_id:inv.id,status:"Confirmed",total:11}]).outstanding,24);
    await client.query(`INSERT INTO vendor_payments(id,no,date,vendor_name,po_ref,amount,method,reference,status,currency)
      VALUES('legacy','VP-OLD','2026-10-01','ABC Spices','po',5,'Cash','old','Completed','BHD')`);
    report=await call("/accounts-payable");
    assert.equal(report.unallocatedPayments.length,1);
    assert.equal(report.reconciliation.documentBalance,0,"Do not guess a legacy payment allocation");
    assert.equal(report.reconciliation.reconciled,false);
    const scoped=await supplierPayableReport(client,b=>b==="Muharraq",false);
    assert.equal(scoped.invoices.length,0);assert.equal(scoped.payments.length,0);
    const tb=await call("/trial-balance?month=2026-10");
    const debit=tb.reduce((n:number,r:any)=>n+Number(r.closing_debit),0);
    const credit=tb.reduce((n:number,r:any)=>n+Number(r.closing_credit),0);
    assert.equal(debit,credit);
    console.log("PASS: Invoice AP → partial/final cash payment → ledger/TB reconciliation; overpayments, wrong suppliers, PO-only completion and duplicate completion blocked.");
    console.log("PASS: Draft/PO debt excluded; confirmed invoice credits calculated once; old unallocated payments preserved and scoped records protected.");
  } finally { await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve())); }
}
