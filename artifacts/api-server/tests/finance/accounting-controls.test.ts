import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateAccount, validateHierarchy, codeMatchesLevel, canApproveJournal, canDecideJournal, assertJournalScope,
  nextDocumentNumber, nextVoucherNumber,
} from "../../src/lib/accounting-rules";
import { accountBranchOptions, BRANCH_LOCATION_NAMES_SQL } from "../../src/lib/branch-options";
import { validateJournalLines, postJournalEntry, submitForApproval, decideApproval } from "../../src/lib/approval-links";
import { setFinanceTestQueryHandler } from "./finance-test-db";

const accounts = [
  {id:"group",code:"100",type:"Assets",branch:"Head Office",status:"Active",is_group_account:true,balance:0},
  {id:"cash",code:"101",type:"Assets",branch:"Head Office",status:"Active",parent_id:"group",balance:0},
  {id:"sales",code:"400",type:"Revenue",branch:"Head Office",status:"Active",balance:0},
  {id:"inactive",code:"102",type:"Assets",branch:"Head Office",status:"Inactive",balance:0},
];
const lines = [{accountId:"cash",debit:2000,credit:0},{accountId:"sales",debit:0,credit:2000}];
test("account hierarchy and classification controls", () => {
  const body = {code:"103",name:"Bank",type:"Assets",classification:"Current Assets",branch:"Head Office",parentId:"group",isGroupAccount:false,status:"Active"};
  assert.equal(validateAccount(body,accounts,["Head Office"]).parentId,"group");
  for(const patch of [{classification:"Income"},{parentId:"cash"},{parentId:"missing"},{code:"101"},{branch:"unknown"},{status:"bad"}]) {
    assert.throws(()=>validateAccount({...body,...patch},accounts,["Head Office"]));
  }
  assert.equal(
    validateAccount({ ...body, code: "101", branch: "Isa Town", parentId: null }, accounts, ["Head Office", "Isa Town"]).branch,
    "Isa Town",
  );
  assert.throws(
    () => validateAccount({ ...body, code: "101" }, accounts, ["Head Office"]),
    /unique within a branch/,
  );
  assert.throws(()=>validateAccount({...body,parentId:"cash"},accounts,["Head Office"],"group"),/Circular/);
  assert.throws(()=>validateAccount({...body,parentId:null},accounts,["Head Office"],"group"),/children/);
});
test("four-level chart: class, group, account head and posting codes", () => {
  const chart = [
    { id: "l1", new_code: "200000", name: "Liabilities", type: "Liabilities", hierarchy_level: 1, is_group_account: true },
    { id: "l2-eq", new_code: "210000", name: "Shareholder Equity", type: "Equity", parent_id: "l1", hierarchy_level: 2, is_group_account: true },
    { id: "l3", new_code: "210100", name: "Capital", type: "Equity", parent_id: "l2-eq", hierarchy_level: 3, is_group_account: true },
    { id: "l4", new_code: "210101", name: "Paid-up capital", type: "Equity", parent_id: "l3", hierarchy_level: 4, is_group_account: false },
  ];
  assert(codeMatchesLevel("100000", 1) && codeMatchesLevel("110000", 2) && codeMatchesLevel("110100", 3) && codeMatchesLevel("110101", 4));
  assert(!codeMatchesLevel("110100", 4) && !codeMatchesLevel("110101", 3) && !codeMatchesLevel("11010", 4));
  // A head may end in 50; no other level or ending gains anything from that.
  assert(codeMatchesLevel("230350", 3) && !codeMatchesLevel("230050", 3) && !codeMatchesLevel("230360", 3));
  assert(!codeMatchesLevel("235000", 2) && !codeMatchesLevel("150000", 1));
  // Level 1 is presentation only: an Equity group may sit under the Liabilities class.
  assert.equal(validateHierarchy({ parentId: "l1", newCode: "220000", type: "Equity", isGroupAccount: true }, chart), 2);
  assert.equal(validateHierarchy({ parentId: "l3", newCode: "210102", type: "Equity", isGroupAccount: false }, chart), 4);
  for (const [input, pattern] of [
    [{ parentId: "l3", newCode: "210101", type: "Equity", isGroupAccount: false }, /already used/],
    [{ parentId: "l3", newCode: "220101", type: "Equity", isGroupAccount: false }, /must start with 2101/],
    [{ parentId: "l3", newCode: "210102", type: "Liabilities", isGroupAccount: false }, /account type Equity/],
    [{ parentId: "l2-eq", newCode: "210200", type: "Equity", isGroupAccount: false }, /account head/],
    [{ parentId: "l3", newCode: "210102", type: "Equity", isGroupAccount: true }, /groups can only be levels 1 to 3/],
    [{ parentId: "l4", newCode: "210102", type: "Equity", isGroupAccount: false }, /account head/],
  ] as const) {
    assert.throws(() => validateHierarchy(input, chart), pattern);
  }
});
test("new accounts allow only eight outlets and shared scope while legacy edits retain their branch", () => {
  const branchOptions = accountBranchOptions();
  assert.equal(branchOptions.length, 9);
  assert(branchOptions.includes("All Branches"));
  assert(branchOptions.includes("Isa Town"));
  assert(!branchOptions.includes("Head Office"));
  assert(!branchOptions.includes("Central Kitchen"));
  const body = {
    code: "12120", name: "Inventory", type: "Assets", classification: "Current Assets",
    branch: "Central Kitchen", parentId: null, isGroupAccount: false, status: "Active",
  };
  assert.throws(() => validateAccount(body, accounts, branchOptions), /Choose a valid branch/);
  assert.equal(validateAccount(body, accounts, accountBranchOptions("Central Kitchen")).branch, "Central Kitchen");
  assert.equal(validateAccount({ ...body, branch: "Isa Town" }, accounts, branchOptions).branch, "Isa Town");
  assert.equal(validateAccount({ ...body, branch: "All Branches" }, accounts, branchOptions).branch, "All Branches");
  assert.match(BRANCH_LOCATION_NAMES_SQL, /status='Active'/);
  assert.match(BRANCH_LOCATION_NAMES_SQL, /'Isa Town'/);
  assert.doesNotMatch(BRANCH_LOCATION_NAMES_SQL, /restaurant_tables|Central Kitchen|Head Office/);
});
test("double entry rejects groups, inactive, missing, zero, negative, precision and unbalanced values", () => {
  assert.equal(validateJournalLines(lines,accounts).ok,true);
  for(const bad of [
    [{...lines[0],accountId:"group"},lines[1]],
    [{...lines[0],accountId:"inactive"},lines[1]],
    [{...lines[0],accountId:"missing"},lines[1]],
    [{...lines[0],debit:0},lines[1]],
    [{...lines[0],debit:-1},lines[1]],
    [{...lines[0],debit:1.0001},lines[1]],
    [lines[0],{...lines[1],credit:1500}],
  ]) assert.equal(validateJournalLines(bad,accounts).ok,false);
});
test("posting and approval permission policy and branch scope", () => {
  assert.equal(canDecideJournal({role:"Accountant",permissions:{finance:true}}),false);
  assert.equal(canDecideJournal({role:"Super Admin"}),true);
  assert.equal(canDecideJournal({permissions:{admin:true}}),true);
  assert.equal(canApproveJournal({role:"Accountant",permissions:{finance:true}}),true);
  assert.equal(canApproveJournal({role:"Accountant",moduleAccess:["/finance/journal-entries"]}),true);
  assert.equal(canApproveJournal({role:"Accountant",moduleAccess:["/finance/pnl"]}),false);
  assert.equal(canApproveJournal({role:"Accountant"}),false);
  assert.throws(()=>assertJournalScope({role:"Accountant",outlets:["Other"]},{branch:"Head Office"}));
});

test("new document numbers use readable module, year, and short sequence", async () => {
  const queries: Array<{ sql: string; params: any[] }> = [];
  const client = {
    async query(sql: string, params: any[] = []) {
      queries.push({ sql, params });
      if (/SELECT COALESCE\(MAX\(substring\(no/i.test(sql)) return { rows: [{ next: "12" }] };
      return { rows: [] };
    },
  };

  assert.equal(
    await nextDocumentNumber(client, "back_office_invoices", "EINV", "2026"),
    "EINV-2026-012",
  );
  assert.equal(queries[0].params[0], "document_number:back_office_invoices:EINV-2026-");
  assert.match(queries[1].sql, /FROM back_office_invoices/);
  assert.deepEqual(queries[1].params, ["EINV-2026-"]);
});

test("automatic journals use the monthly voucher number format", async () => {
  const client = {
    async query(sql: string, params: any[] = []) {
      if (/SELECT COALESCE\(MAX\(substring\(no/i.test(sql)) return { rows: [{ next: "7" }] };
      if (/pg_advisory_xact_lock/i.test(sql)) {
        assert.deepEqual(params, ["voucher_number:journal_entries:PV2026-11-"]);
      }
      return { rows: [] };
    },
  };

  assert.equal(await nextVoucherNumber(client, "PV", "2026-11-13"), "PV2026-11-007");
});

test("Draft -> Pending -> Approved -> Posted keeps approval separate and posting idempotent", async () => {
  const chart = structuredClone(accounts);
  const journal:any = {id:"j",no:"JV-2026-001",branch:"Head Office",status:"Draft",lines,approval_history:[{actorId:"maker"}],description:"test"};
  let approval:any;
  const query = async (sql:string,p:any[]=[]) => {
    let rows:any[]=[];
    if(sql.includes("SELECT * FROM journal_entries")) rows=[journal];
    else if(sql.includes("SELECT * FROM accounts")) rows=chart;
    else if(sql.includes("SELECT * FROM approvals")) rows=approval?[approval]:[];
    else if(sql.includes("INSERT INTO approvals")) {
      approval={id:p[0],source_type:p[6],source_id:p[7],submitted_by_id:p[10],status:"Pending"}; rows=[approval];
    } else if(sql.includes("UPDATE journal_entries SET status=$1")) journal.status=p[0];
    else if(sql.includes("UPDATE approvals SET status=$1")) {approval.status=p[0]; rows=[approval];}
    else if(sql.includes("UPDATE accounts SET balance")) chart.find(a=>a.id===p[1])!.balance+=p[0];
    else if(sql.includes("UPDATE journal_entries SET status='Posted'")) {journal.status="Posted";journal.approval_history=JSON.parse(p[0]);rows=[journal];}
    return {rows,rowCount:rows.length,command:"SELECT",oid:0,fields:[]};
  };
  setFinanceTestQueryHandler(query);
  const client={query};
  await assert.rejects(()=>postJournalEntry(client,"j",{id:"poster",name:"Poster"}),/approved/);
  await submitForApproval({type:"Journal Entry",sourceType:"journal_entry",sourceId:"j",sourceNo:journal.no,sourcePath:"/finance/journal-entries",submittedById:"maker",submittedBy:"Maker",description:"test"});
  assert.equal(journal.status,"Pending Approval");
  assert.equal(chart[1].balance,0);
  await assert.rejects(()=>decideApproval(approval.id,"Approved","",{id:"maker",name:"Maker"}),/Accounts & Finance approval permission/);
  await decideApproval(approval.id,"Approved","",{id:"checker",name:"Checker"});
  assert.equal(journal.status,"Approved");
  assert.equal(chart[1].balance,0);
  await postJournalEntry(client,"j",{id:"poster",name:"Poster"});
  assert.equal(journal.status,"Posted");
  assert.equal(chart[1].balance,2000);
  assert.equal(chart[2].balance,2000);
  await postJournalEntry(client,"j",{id:"poster",name:"Poster"});
  assert.equal(chart[1].balance,2000);
});
