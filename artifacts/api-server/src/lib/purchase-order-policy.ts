import { BRANCH_LOCATION_NAMES_SQL } from "./branch-options";
import { assertProcurementBranch } from "./procurement-access";
import { purchaseOrderNet, PurchaseOrderVatError } from "./purchase-order-vat";

type Queryable = { query: (text: string, params?: any[]) => Promise<{ rows: any[] }> };
const invalid = (message: string, statusCode = 400): never => {
  throw Object.assign(new Error(message), { statusCode });
};

export function validateOrderLines(lines: unknown) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 100 ||
      lines.some(line => !String(line?.item ?? line?.description ?? "").trim() || !String(line?.unit ?? "").trim())) {
    invalid("Add 1–100 order lines, each with an item, unit, positive quantity and non-negative price.");
  }
  return purchaseOrderNet(lines as any[]);
}

export async function validateOrderContext(client: Queryable, staff: any, input: { branch?: unknown; vendorId?: unknown }) {
  const branch = typeof input.branch === "string" ? input.branch.trim() : "";
  const vendorId = typeof input.vendorId === "string" ? input.vendorId.trim() : "";
  if (!branch || branch === "All Branches") invalid("Choose the receiving branch.");
  assertProcurementBranch(staff, branch);
  const locations = (await client.query(BRANCH_LOCATION_NAMES_SQL)).rows.map(row => row.name);
  if (!locations.includes(branch)) invalid("Choose a configured receiving branch.");
  if (!vendorId) invalid("Choose an approved, active supplier.");
  const vendor = (await client.query("SELECT id,name,status FROM vendors WHERE id=$1", [vendorId])).rows[0];
  if (!vendor || vendor.status !== "Active") invalid("Choose an approved, active supplier.");
  return { branch, vendorId, vendorName: String(vendor.name) };
}

export function validateOrderTransition(current: string, next: unknown) {
  if (next === current) return;
  if (next === "Received" || next === "Partially") invalid("Receipt status is updated automatically by posted GRNs. Open Goods Receiving to receive this order.", 409);
  if (next === "Approved" || next === "Cancelled") invalid("Use Approval Workflow to approve or reject this purchase order.");
  const transitions: Record<string, string[]> = {
    Draft: ["Pending"], Approved: ["Sent"],
  };
  if (typeof next !== "string" || !transitions[current]?.includes(next)) {
    invalid("Follow the order sequence: Draft → approval → Approved → Sent → Received.", 409);
  }
}

export function orderErrorStatus(error: any) {
  return error.statusCode ?? (error instanceof PurchaseOrderVatError ? error.status : error.code === "23505" ? 409 : 500);
}
