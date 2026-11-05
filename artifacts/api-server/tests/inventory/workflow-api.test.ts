import assert from "node:assert/strict";
import test, { after } from "node:test";
import express from "express";
import procurement from "../../src/routes/procurement-entries";
import inventory from "../../src/routes/inventory-ops";
import { decideApproval } from "../../src/lib/approval-links";
import { RESTAURANT_OUTLETS } from "../../src/lib/outlets";
import { reset, state } from "./workflow-db";

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => {
  req.staff = { id: "finance", name: "Test Finance", role: "Super Admin", branch: "All Branches" };
  req.log = { error() {} };
  next();
});
app.use("/api", procurement, inventory);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
after(() => new Promise<void>(resolve => server.close(() => resolve())));
async function call(path: string, body: any, method = "PATCH") {
  const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api${path}`, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as any };
}
for (const branch of RESTAURANT_OUTLETS) {
  test(`${branch}: receipt posts stock and accrual once; wastage approval posts the branch loss once`, async () => {
    reset(branch);
    const posted = await call("/goods-receiving/1/status", { status: "Posted" });
    assert.equal(posted.status, 200, JSON.stringify(posted.body));
    assert.equal(state.grn.status, "Posted");
    assert.equal(state.item.current_stock, "17.000");
    assert.deepEqual(state.journalLines, [{ accountId: "inventory", debit: 2.4, credit: 0 }, { accountId: "grni", debit: 0, credit: 2.4 }]);
    await call("/goods-receiving/1/status", { status: "Posted" });
    assert.equal(state.journalCount, 1);
    assert.equal(state.movementCount, 1);

    reset(branch);
    await decideApproval("APR-TEST", "Approved", "", { id: "finance", name: "Test Finance" });
    assert.equal(state.approval.status, "Approved");
    assert.equal(state.item.current_stock, "13.000");
    assert.equal(state.wastage.approved_by, "Test Finance");
    assert.equal(state.financeRequest.branch, branch);
    assert.deepEqual(state.journalLines, [{ accountId: "loss", debit: 2.4, credit: 0 }, { accountId: "inventory", debit: 0, credit: 2.4 }]);
    await assert.rejects(() => decideApproval("APR-TEST", "Approved", "", { id: "finance", name: "Test Finance" }), /Only pending/);
    assert.equal(state.journalCount, 1);
  });
}
test("receipt remains Verified with no changes when finance or inventory fails", async () => {
  for (const failure of ["financeFail", "inventoryFail"]) {
    reset();
    state[failure] = true;
    const result = await call("/goods-receiving/1/status", { status: "Posted" });
    assert.equal(result.status, 409);
    assert.equal(state.grn.status, "Verified");
    assert.equal(state.item.current_stock, "15.000");
    assert.equal(state.journalCount, 0);
    assert.equal(state.movementCount, 0);
  }
});
test("missing receipt account and legacy GRNs cannot falsely become Posted", async () => {
  for (const change of [{ account_id: null }, { grni_flow: false }]) {
    reset();
    Object.assign(state.grn, change);
    assert.equal((await call("/goods-receiving/1/status", { status: "Posted" })).status, 409);
    assert.equal(state.grn.status, "Verified");
    assert.equal(state.journalCount, 0);
  }
});
test("Create & Post commits the GRN, branch stock, and GRNI journal together", async () => {
  const receipt = {
    vendor: "Approved Supplier", branch: "Hoora", accountId: "inventory",
    vatRate: 10, postImmediately: true,
    lines: [{ item: "Rice", orderedQty: 2, receivedQty: 2, unit: "kg", unitCost: 1.2 }],
  };

  reset();
  const posted = await call("/goods-receiving", receipt, "POST");
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  assert.equal(posted.body.status, "Posted");
  assert.equal(posted.body.accountId, "inventory");
  assert.equal(posted.body.inventoryStatus, "Posted");
  assert.equal(state.grn.status, "Posted");
  assert.equal(state.item.current_stock, "17.000");
  assert.deepEqual(state.journalLines, [
    { accountId: "inventory", debit: 2.4, credit: 0 },
    { accountId: "grni", debit: 0, credit: 2.4 },
  ]);
  assert.equal(state.journalCount, 1);
  assert.equal(state.movementCount, 1);

  for (const failure of ["financeFail", "inventoryFail"]) {
    reset();
    state[failure] = true;
    const rejected = await call("/goods-receiving", receipt, "POST");
    assert.equal(rejected.status, 409);
    assert.equal(state.grn.id, 1, "a failed attempt must roll back the inserted GRN");
    assert.equal(state.grn.status, "Verified");
    assert.equal(state.item.current_stock, "15.000");
    assert.equal(state.journalCount, 0);
    assert.equal(state.movementCount, 0);
  }
});
test("GRN creation requires a receipt account", async () => {
  reset();
  const result = await call("/goods-receiving", {
    vendor: "Approved Supplier", branch: "Hoora", lines: [
      { item: "Rice", orderedQty: 2, receivedQty: 2, unit: "kg", unitCost: 1.2 },
    ],
  }, "POST");
  assert.equal(result.status, 400);
  assert.equal(state.grn.id, 1);
  assert.equal(state.journalCount, 0);
  assert.equal(state.movementCount, 0);
});
test("verified unposted GRN can be corrected and must be verified again", async () => {
  reset();
  const correctedLines = [{ item: "Rice", orderedQty: 2, receivedQty: 2, unit: "kg", unitCost: 1.35 }];
  const result = await call("/goods-receiving/1/lines", { lines: correctedLines });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.status, "Draft");
  assert.deepEqual(result.body.lines, correctedLines);
  assert.equal(state.grn.status, "Draft");
  assert.equal(state.item.current_stock, "15.000");
  assert.equal(state.journalCount, 0);
  assert.equal(state.movementCount, 0);
});
test("GRN line edits are rejected after posting activity or after the GRN is Posted", async () => {
  const body = { lines: [{ item: "Rice", orderedQty: 2, receivedQty: 2, unit: "kg", unitCost: 1.35 }] };
  reset();
  state.financeEventExists = true;
  assert.equal((await call("/goods-receiving/1/lines", body)).status, 409);
  assert.equal(state.grn.lines[0].receivedQty, 2);
  reset();
  state.grn.status = "Posted";
  assert.equal((await call("/goods-receiving/1/lines", body)).status, 409);
  assert.equal(state.grn.lines[0].unitCost, 1.2);
});
test("verified unposted GRN can save a valid receipt account without posting stock or finance", async () => {
  reset();
  state.grn.account_id = null;
  const result = await call("/goods-receiving/1/account", { accountId: "inventory" });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.accountId, "inventory");
  assert.equal(state.grn.status, "Verified");
  assert.equal(state.journalCount, 0);
  assert.equal(state.movementCount, 0);
});
test("receipt account correction rejects invalid accounts and any GRN with prior activity", async () => {
  reset();
  state.grn.account_id = null;
  state.accounts.push(
    { id: "inactive-account", type: "Assets", status: "Inactive", branch: "Hoora", is_group_account: false },
    { id: "group-account", type: "Assets", status: "Active", branch: "Hoora", is_group_account: true },
  );
  for (const accountId of ["missing-account", "grni", "inactive-account", "group-account"]) {
    assert.equal((await call("/goods-receiving/1/account", { accountId })).status, 400);
  }
  state.accounts.push({ id: "other-branch", type: "Assets", status: "Active", branch: "Riffa", is_group_account: false });
  assert.equal((await call("/goods-receiving/1/account", { accountId: "other-branch" })).status, 400);
  state.grn.status = "Posted";
  assert.equal((await call("/goods-receiving/1/account", { accountId: "inventory" })).status, 409);
  state.grn.status = "Verified";
  state.financeEventExists = true;
  assert.equal((await call("/goods-receiving/1/account", { accountId: "inventory" })).status, 409);
  assert.equal(state.grn.account_id, null, "rejected corrections must not change the source");
  assert.equal(state.journalCount, 0);
  assert.equal(state.movementCount, 0);
});
test("wastage submission derives the stock unit and cost and does not deduct before approval", async () => {
  reset();
  const result = await call("/wastage", {
    branch: "Hoora", inventory_item_id: "stock-1", qty: 2, reason: "Expired",
    unit_cost: 999, unit: "pcs", approved_by: "Spoofed approver",
  }, "POST");
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.status, "Pending");
  assert.equal(result.body.unit_cost, 1.2);
  assert.equal(result.body.unit, "kg");
  assert.equal(result.body.approved_by, "");
  assert.equal(state.item.current_stock, "15.000");
  assert.equal(state.journalCount, 0);
});
test("failed wastage approval leaves the request Pending and stock/finance unchanged", async () => {
  for (const failure of ["financeFail", "inventoryFail", "insufficient", "changedCost", "wrongBranch"]) {
    reset();
    if (failure === "insufficient") state.wastage.qty = 20;
    else if (failure === "changedCost") state.item.unit_cost = 2;
    else if (failure === "wrongBranch") state.accounts[0].branch = "Riffa";
    else state[failure] = true;
    await assert.rejects(() => decideApproval("APR-TEST", "Approved", "", { id: "finance", name: "Test Finance" }));
    assert.equal(state.approval.status, "Pending");
    assert.equal(state.item.current_stock, "15.000");
    assert.equal(state.journalCount, 0);
    assert.equal(state.movementCount, 0);
  }
});
test("rejected or returned wastage never deducts inventory or posts finance", async () => {
  for (const status of ["Rejected", "Returned"] as const) {
    reset();
    await decideApproval("APR-TEST", status, "Check the count", { id: "finance", name: "Test Finance" });
    assert.equal(state.approval.status, status);
    assert.equal(state.item.current_stock, "15.000");
    assert.equal(state.journalCount, 0);
  }
});
