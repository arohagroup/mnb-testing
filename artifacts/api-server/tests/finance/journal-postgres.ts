import assert from "node:assert/strict";
import express from "express";
import financeRouter from "../../src/routes/finance";
import { setFinanceTestQueryHandler } from "./finance-test-db";

export async function run(client: any) {
  setFinanceTestQueryHandler((sql, params) => client.query(sql, params));
  const app = express();
  app.use(express.json());
  // Synthetic actors are confined to this loopback-only test server.
  app.use((req: any, _res, next) => {
    const actor = req.headers["x-test-actor"];
    const checker = actor === "checker";
    const noAccess = actor === "no-access";
    req.staff = {id: checker ? "checker" : noAccess ? "visitor" : "maker",
      name: checker ? "Checker" : noAccess ? "Visitor" : "Maker",
      role:checker ? "Accountant" : noAccess ? "Cashier" : "Super Admin",
      permissions:checker ? {finance:true} : noAccess ? {} : {admin:true,finance:true},
      outlets:["Head Office"]};
    req.log = {error: (...args:any[]) => console.error(...args)};
    next();
  });
  app.use("/api",financeRouter);
  const server = app.listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const address = server.address() as any;
  const call = async(path:string,method="GET",body?:any,actor="maker",expected=200)=>{
    const response=await fetch(`http://127.0.0.1:${address.port}/api${path}`,{
      method,headers:{"Content-Type":"application/json","x-test-actor":actor},
      body:body===undefined?undefined:JSON.stringify(body),
    });
    const result=await response.json();
    assert.equal(response.status,expected,JSON.stringify(result));return result;
  };
  const payload={date:"2026-10-05",branch:"Head Office",voucherType:"JV",description:"Isolated workflow test",
    lines:[{accountId:"bank",debit:2000,credit:0},{accountId:"cash",debit:0,credit:2000}]};
  const balances=async()=> (await client.query("SELECT balance::text FROM accounts ORDER BY id")).rows;
  try {
    const starting=await balances();
    let j=await call("/journal-entries","POST",payload,"maker",201);
    assert.equal(j.status,"Draft");
    assert((await call("/journal-entries")).some((r:any)=>r.id===j.id));
    j=await call(`/journal-entries/${j.id}`,"PUT",{...payload,description:"Edited test"});
    assert.equal(j.approval_history.at(-1).action,"Draft edited");
    const transition=async(id:string,status:string,actor="maker")=>call(`/journal-entries/${id}/status`,"PATCH",{status},actor);
    j=await transition(j.id,"Pending Approval");
    assert.equal(j.status,"Pending Approval");assert.equal(j.approval_history.at(-1).action,"Pending");
    assert.equal(j.approval_history.at(-1).by,"Maker");
    const approval=(await call("/finance/journal-approvals")).find((a:any)=>a.sourceId===j.id || a.source_id===j.id);
    assert(approval);
    await call(`/finance/journal-approvals/${approval.id}/status`,"PATCH",{status:"Approved",comment:null},"maker");
    assert.equal((await call("/journal-entries")).find((r:any)=>r.id===j.id).status,"Approved");
    let financeMaker=await call("/journal-entries","POST",payload,"checker",201);
    await transition(financeMaker.id,"Pending Approval","checker");
    const financeApproval=(await call("/finance/journal-approvals")).find((a:any)=>a.sourceId===financeMaker.id || a.source_id===financeMaker.id);
    assert(financeApproval);
    await call(`/finance/journal-approvals/${financeApproval.id}/status`,"PATCH",{status:"Approved"},"no-access",403);
    await call(`/finance/journal-approvals/${financeApproval.id}/status`,"PATCH",{status:"Approved"},"checker");
    financeMaker=(await call("/journal-entries")).find((r:any)=>r.id===financeMaker.id);
    assert.equal(financeMaker.status,"Approved");
    assert.deepEqual(await balances(),starting);
    assert.equal((await call("/general-ledger")).lines.length,0);
    j=await transition(j.id,"Posted","maker");assert.equal(j.status,"Posted");
    const posted=await balances();assert.notDeepEqual(posted,starting);
    assert.deepEqual(posted.map((r:any)=>Number(r.balance)),[2000,-2000]);
    assert.equal((await call("/general-ledger")).lines.length,2);
    await transition(j.id,"Posted","maker");
    assert.deepEqual(await balances(),posted);
    await call(`/journal-entries/${j.id}`,"PUT",payload,"maker",409);
    await call(`/journal-entries/${j.id}`,"DELETE",undefined,"maker",409);
    for(const outcome of ["Returned","Rejected"]) {
      let draft=await call("/journal-entries","POST",payload,"maker",201);
      await transition(draft.id,"Pending Approval");
      const a=(await call("/finance/journal-approvals")).find((a:any)=>a.sourceId===draft.id || a.source_id===draft.id);
      await call(`/finance/journal-approvals/${a.id}/status`,"PATCH",{status:outcome,comment:"Review"},"checker");
      draft=(await call("/journal-entries")).find((r:any)=>r.id===draft.id);
      assert.equal(draft.status,outcome==="Returned"?"Draft":"Rejected");
      assert.equal(draft.branch,"Head Office");
      assert.equal(draft.approval_history.at(-1).action,outcome);
      if(outcome==="Returned") await transition(draft.id,"Pending Approval");
    }
    assert.deepEqual(await balances(),posted);
    assert.equal((await call("/general-ledger")).lines.length,2);
    const failDraft=await call("/journal-entries","POST",payload,"maker",201);
    setFinanceTestQueryHandler(async(sql,params)=>{
      if(sql.includes("UPDATE journal_entries SET status=$1")) {
        throw Object.assign(new Error("private SQL failure sentinel"),{code:"42P18"});
      }
      return client.query(sql,params);
    });
    const failure=await call(`/journal-entries/${failDraft.id}/status`,"PATCH",{status:"Pending Approval"},"maker",500);
    assert(!failure.error.includes("private SQL"));
    setFinanceTestQueryHandler((sql,params)=>client.query(sql,params));
    assert.equal((await call("/journal-entries")).find((r:any)=>r.id===failDraft.id).status,"Draft");
    assert.equal((await client.query("SELECT count(*)::int n FROM approvals WHERE source_id=$1",[failDraft.id])).rows[0].n,0);
    assert.deepEqual(await balances(),posted);
    console.log("PASS: failed submission rolls back status/approval atomically and sanitizes the API error.");
    console.log("PASS: real PostgreSQL + HTTP create/open/edit/save/submit/approve/post/ledger/balances/retry/reject/return/resubmit/history/branch; synthetic actors, temporary tables only.");
  } finally {await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
}
