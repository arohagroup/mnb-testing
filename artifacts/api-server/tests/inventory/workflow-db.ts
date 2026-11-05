export * from "../finance/finance-test-db";

export const state: any = {};
let snapshot: any;
export function reset(branch = "Hoora") {
  Object.keys(state).forEach(key => delete state[key]);
  Object.assign(state, {
    branch, financeFail: false, inventoryFail: false, financePosted: false, financeEventExists: false, inventoryEventExists: false, journalCount: 0, movementCount: 0,
    vendors: [{ id: "vendor-1", name: "Approved Supplier", status: "Active" }],
    accounts: [
      { id: "inventory", code: "INV", name: "Inventory", type: "Assets", status: "Active", branch, is_group_account: false },
      { id: "loss", code: "LOSS", name: "Inventory loss", type: "Other Expenses", status: "Active", branch, is_group_account: false },
      { id: "grni", code: "GRNI", name: "GRNI", type: "Liabilities", status: "Active", branch: "All Branches", is_group_account: false },
    ],
    item: { id: "stock-1", item: "Rice", location: branch, current_stock: "15.000", min_stock: "4", unit: "kg", unit_cost: "1.200" },
    grn: { id: 1, no: "TEST-GRN", date: "2026-11-04", branch, status: "Verified", grni_flow: true, account_id: "inventory",
      lines: [{ item: "Rice", receivedQty: 2, unit: "kg", unitCost: 1.2 }] },
    wastage: { id: 1, no: "TEST-WS", branch, date: "2026-11-04", item: "Rice", qty: "2", unit: "kg", unit_cost: "1.200", reason: "Expired", approved_by: "" },
    approval: { id: "APR-TEST", type: "Wastage", source_type: "wastage", source_id: "1", status: "Pending", submitted_by_id: "recorder" },
  });
}
reset();
async function query(sql: string, params: any[] = []): Promise<{ rows: any[] }> {
  const text = sql.trim().replace(/\s+/g, " ");
  if (text === "BEGIN") { snapshot = structuredClone(state); return { rows: [] }; }
  if (text === "COMMIT") { snapshot = null; return { rows: [] }; }
  if (text === "ROLLBACK") {
    if (snapshot) { Object.keys(state).forEach(key => delete state[key]); Object.assign(state, snapshot); snapshot = null; }
    return { rows: [] };
  }
  if (text.startsWith("SELECT * FROM goods_receiving WHERE")) return { rows: [structuredClone(state.grn)] };
  if (text.startsWith("SELECT id FROM vendors WHERE name=")) {
    return { rows: state.vendors.filter((vendor: any) => vendor.name === params[0] && vendor.status === "Active").slice(0, 1) };
  }
  if (text.startsWith("SELECT data FROM tax_settings WHERE section=")) {
    return { rows: [{ data: { vatRegistered: true, vatRate: 10 } }] };
  }
  if (text.startsWith("SELECT no FROM goods_receiving ORDER BY")) return { rows: [] };
  if (text.startsWith("INSERT INTO goods_receiving")) {
    const [no, date, po_ref, vendor, branch, account_id, status, lines, remarks] = params;
    state.grn = {
      id: 2, no, date, po_ref, vendor, branch, account_id, status,
      lines: JSON.parse(lines), remarks, grni_flow: true,
    };
    return { rows: [structuredClone(state.grn)] };
  }
  if (text.startsWith("SELECT EXISTS ( SELECT 1 FROM finance_posting_events")) {
    return { rows: [{ has_finance: state.financeEventExists, has_inventory: state.inventoryEventExists }] };
  }
  if (text === "SELECT * FROM accounts") return { rows: structuredClone(state.accounts) };
  if (text.startsWith("UPDATE goods_receiving SET account_id=")) {
    state.grn.account_id = params[0];
    return { rows: [structuredClone(state.grn)] };
  }
  if (text.startsWith("UPDATE goods_receiving SET lines=")) {
    state.grn.lines = JSON.parse(params[0]);
    state.grn.status = params[1];
    return { rows: [structuredClone(state.grn)] };
  }
  if (text.startsWith("UPDATE goods_receiving SET status=")) { state.grn.status = params[0]; return { rows: [structuredClone(state.grn)] }; }
  if (text.startsWith("SELECT value FROM company_settings")) return { rows: [{ value: JSON.stringify({
    grniClearing: "grni", branchMappings: { [state.branch]: { inventoryAsset: "inventory", inventoryAdjustmentLoss: "loss" } },
  }) }] };
  if (text.startsWith("SELECT * FROM accounts") || text.startsWith("SELECT a.*, EXISTS")) return { rows: structuredClone(state.accounts) };
  if (text.startsWith("SELECT * FROM inventory_items")) return { rows: [structuredClone(state.item)] };
  if (text.startsWith("SELECT * FROM wastage WHERE")) return { rows: [structuredClone(state.wastage)] };
  if (text.startsWith("SELECT status FROM finance_posting_events")) return { rows: state.financePosted ? [{ status: "Posted" }] : [] };
  if (text.startsWith("UPDATE wastage SET approved_by")) { state.wastage.approved_by = params[0]; return { rows: [] }; }
  if (text.startsWith("SELECT * FROM approvals WHERE id=")) return { rows: [structuredClone(state.approval)] };
  if (text.startsWith("SELECT * FROM approvals WHERE source_type=")) return { rows: [] };
  if (text.startsWith("UPDATE approvals SET status=")) { state.approval.status = params[0]; return { rows: [structuredClone(state.approval)] }; }
  if (text.startsWith("SELECT nextval(")) return { rows: [{ id: 2 }] };
  if (text.startsWith("INSERT INTO wastage")) {
    const [id, no, date, branch, item, qty, unit, unit_cost, reason] = params;
    state.wastage = { id, no, date, branch, item, qty, unit, unit_cost, reason, approved_by: "" };
    return { rows: [structuredClone(state.wastage)] };
  }
  if (text.startsWith("INSERT INTO approvals")) {
    state.approval = { id: params[0], type: params[1], source_type: params[6], source_id: params[7], status: "Pending" };
    return { rows: [structuredClone(state.approval)] };
  }
  throw new Error(`Unexpected fixture SQL: ${text}`);
}
export const pool = { query, async connect() { return { query, release() {} }; } };

export async function createFinancePostingEvent(_client: unknown, request: any) {
  if (state.financeFail || !request.lines) return { status: "NeedsReview", reason: request.reason ?? "Test finance blocker" };
  state.financePosted = true;
  state.journalCount++;
  state.journalLines = structuredClone(request.lines);
  state.financeRequest = structuredClone(request);
  return { status: "Posted", journal_id: "test-journal" };
}
export async function postInventoryMovement(_client: unknown, request: any) {
  if (state.inventoryFail) return request.lines.map(() => ({ status: "NeedsReview", reason: "Test stock blocker" }));
  state.movementCount++;
  state.inventoryRequest = structuredClone(request);
  state.item.current_stock = (Number(state.item.current_stock) + request.lines.reduce((sum: number, line: any) => sum + line.quantity, 0)).toFixed(3);
  return request.lines.map(() => ({ status: "Posted" }));
}
