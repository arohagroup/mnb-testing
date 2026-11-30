import { pool } from "@workspace/db";
import type { StaffPrincipal } from "../middlewares/authorization";
import { RESTAURANT_OUTLETS, recordBranchesForOutlets } from "./outlets";
import { money, normalizedName, sameSupplier } from "./purchase-credit-policy";

export const purchaseViewPaths = {
  "purchase-returns": "/procurement/purchase-returns",
  "supplier-activity": "/procurement/supplier-activity",
  payable: "/procurement/reports/payable",
  receipts: "/procurement/reports/receipts",
  orders: "/procurement/reports/orders",
  suppliers: "/procurement/reports/suppliers",
} as const;
export type PurchaseView = keyof typeof purchaseViewPaths;
export function globalPurchaseScope(staff: StaffPrincipal) {
  return staff.branch === "All Branches" || staff.outlets.length === RESTAURANT_OUTLETS.length;
}
export function purchaseBranchAllowed(staff: StaffPrincipal, branch: string) {
  return globalPurchaseScope(staff) || recordBranchesForOutlets(staff.outlets).includes(branch);
}
export function purchasePageAllowed(staff: StaffPrincipal, view: PurchaseView) {
  return staff.role === "Super Admin" || (staff.moduleAccess === null
    ? Boolean(staff.permissions.procurement)
    : staff.moduleAccess.includes(purchaseViewPaths[view])
      || (view === "supplier-activity" && staff.moduleAccess.includes("/procurement/all-vendors")));
}
export function canConfirmPurchaseCredit(staff: StaffPrincipal) {
  return staff.role === "Super Admin" || (Boolean(staff.permissions.finance) && (staff.moduleAccess === null
    || staff.moduleAccess.some(path => path === "/finance" || path.startsWith("/finance/"))));
}
const str = (value: unknown) => value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
const num = (value: unknown) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) throw new Error("A purchase record contains an invalid numeric value.");
  return n;
};
export function serializePurchaseCredit(row: any) {
  return {
    id: str(row.id), no: str(row.no), date: str(row.date),
    sourceInvoiceId: num(row.source_invoice_id), sourceInvoiceNo: str(row.source_invoice_no),
    purchaseOrderId: str(row.purchase_order_id), purchaseOrderNo: str(row.purchase_order_no),
    receiptReturnId: row.receipt_return_id == null ? null : num(row.receipt_return_id),
    vendorId: row.vendor_id == null ? null : str(row.vendor_id), vendorName: str(row.vendor_name),
    branch: str(row.branch), item: str(row.item), quantity: num(row.quantity),
    unitPrice: num(row.unit_price), vatRate: num(row.vat_rate), netAmount: num(row.net_amount),
    vatAmount: num(row.vat_amount), total: num(row.total), reason: str(row.reason), notes: str(row.notes),
    status: row.status, version: num(row.version), createdBy: str(row.created_by), createdAt: str(row.created_at),
    confirmedBy: str(row.confirmed_by), confirmedAt: str(row.confirmed_at),
    financeStatus: str(row.finance_status || (row.status === "Confirmed" ? "NeedsReview" : "Not applicable")),
    financeReason: str(row.finance_reason),
  };
}
export const creditSelect = `SELECT c.*, f.status AS finance_status, f.reason AS finance_reason
  FROM purchase_returns c LEFT JOIN finance_posting_events f
    ON f.source_type='purchase_return' AND f.source_id=c.id AND f.event_type='confirmed'`;

/** Scope raw records BEFORE generating ledger events or returning aggregates. */
export async function loadPurchaseWorkspace(staff: StaffPrincipal, view: PurchaseView) {
  const supplierRows = (await pool.query(`SELECT id,name,category,status,contact_person,phone,email,address,
    vat_number,cr_number,payment_terms,credit_limit,created_at FROM vendors ORDER BY name,id`)).rows;
  const suppliers = supplierRows.map(v => ({
    id: str(v.id), name: str(v.name), category: str(v.category), status: str(v.status),
    contactPerson: str(v.contact_person), phone: str(v.phone), email: str(v.email), address: str(v.address),
    vatNumber: str(v.vat_number), crNumber: str(v.cr_number), paymentTerms: str(v.payment_terms),
    creditLimit: num(v.credit_limit), createdAt: str(v.created_at),
  }));
  const empty = { suppliers, orders: [], invoices: [], receipts: [], goodsReturns: [], payments: [], credits: [], activity: [],
    canConfirm: canConfirmPurchaseCredit(staff), generatedAt: new Date().toISOString() };
  if (view === "suppliers") return empty;
  const [poResult, lineResult, invoiceResult, receiptResult, goodsResult, paymentResult, creditResult] = await Promise.all([
    pool.query("SELECT * FROM purchase_orders ORDER BY date,id"),
    pool.query("SELECT * FROM purchase_order_lines ORDER BY id"),
    pool.query("SELECT * FROM purchase_entries ORDER BY date,id"),
    pool.query("SELECT * FROM goods_receiving ORDER BY date,id"),
    pool.query("SELECT * FROM goods_receiving_returns ORDER BY date,id"),
    pool.query("SELECT * FROM vendor_payments ORDER BY date,id"),
    pool.query(`${creditSelect} ORDER BY c.date,c.id`),
  ]);
  const allOrders = poResult.rows;
  const ordersRaw = allOrders.filter(o => purchaseBranchAllowed(staff, o.branch));
  const visibleOrderIds = new Set(ordersRaw.map(o => o.id));
  const creditsRaw = creditResult.rows.filter(c => purchaseBranchAllowed(staff, c.branch));
  const mappedInvoices = new Set(creditsRaw.map(c => Number(c.source_invoice_id)));
  // Legacy invoice rows have no branch. Do not expose them across outlets based on supplier name.
  const invoicesRaw = invoiceResult.rows.filter(i => globalPurchaseScope(staff)
    || (i.branch ? purchaseBranchAllowed(staff, i.branch) : mappedInvoices.has(Number(i.id))));
  const receiptsRaw = receiptResult.rows.filter(r => purchaseBranchAllowed(staff, r.branch));
  const goodsRaw = goodsResult.rows.filter(r => purchaseBranchAllowed(staff, r.branch));
  const paymentOrder = (p: any) => allOrders.find(o => [String(o.id), String(o.no)].includes(String(p.po_ref ?? "")) && sameSupplier(p, o));
  const paymentInvoice = (p: any) => invoicesRaw.find(i => String(i.id) === String(p.purchase_invoice_id)
    && normalizedName(i.vendor) === normalizedName(p.vendor_name));
  const paymentsRaw = paymentResult.rows.filter(p => {
    const order = paymentOrder(p);
    return globalPurchaseScope(staff) || Boolean(paymentInvoice(p)) || (order && visibleOrderIds.has(order.id));
  });
  const receiptsById = new Map(receiptsRaw.map(receipt => [String(receipt.id), receipt]));
  const receiptForInvoice = (invoice: any) => invoice?.goods_receipt_id == null
    ? undefined
    : receiptsById.get(String(invoice.goods_receipt_id));
  const vendorIdFor = (name: string) => {
    const candidates = suppliers.filter(v => normalizedName(v.name) === normalizedName(name));
    return candidates.length === 1 ? candidates[0].id : null;
  };
  const orders = ordersRaw.map(o => ({
    id: str(o.id), no: str(o.no), date: str(o.date), vendorId: o.vendor_id ?? vendorIdFor(o.vendor_name),
    vendorName: str(o.vendor_name), branch: str(o.branch), status: str(o.status), total: num(o.total),
    deliveryDate: str(o.delivery_date), notes: str(o.notes),
    lines: lineResult.rows.filter(l => l.po_id === o.id).map(l => ({
      item: str(l.item), qty: num(l.qty), unit: str(l.unit), unitPrice: num(l.unit_price), total: num(l.total),
    })),
  }));
  const invoices = invoicesRaw.map(i => {
    const receipt = receiptForInvoice(i);
    return {
      id: num(i.id), no: str(i.no), invoiceNo: str(i.invoice_no), vendor: str(i.vendor), date: str(i.date),
      item: str(i.item), category: str(i.category), quantity: num(i.quantity), unitPrice: num(i.unit_price),
      vat: num(i.vat), total: num(i.total), status: str(i.status), branch: str(i.branch),
      goodsReceiptNo: str(receipt?.no), purchaseOrderNo: str(receipt?.po_ref),
    };
  });
  const receipts = receiptsRaw.map(r => ({
    id: num(r.id), no: str(r.no), date: str(r.date), vendor: str(r.vendor), branch: str(r.branch),
    poRef: str(r.po_ref), status: str(r.status), remarks: str(r.remarks),
    lines: (Array.isArray(r.lines) ? r.lines : []).map((l: any) => ({
      item: str(l.item), orderedQty: num(l.orderedQty), receivedQty: num(l.receivedQty), unit: str(l.unit), unitCost: num(l.unitCost),
    })),
  }));
  const goodsReturns = goodsRaw.map(r => ({
    id: num(r.id), no: str(r.no), sourceGrnId: num(r.source_grn_id), sourceGrnNo: str(r.source_grn_no),
    date: str(r.date), vendor: str(r.vendor), branch: str(r.branch), reason: str(r.reason), totalValue: num(r.total_value),
    lines: (Array.isArray(r.lines) ? r.lines : []).map((l: any) => ({
      sourceLineIndex: num(l.sourceLineIndex), item: str(l.item), returnedQty: num(l.returnedQty), unit: str(l.unit),
    })),
  }));
  const payments = paymentsRaw.map(p => {
    const invoice = paymentInvoice(p);
    const receipt = receiptForInvoice(invoice);
    const linkedOrder = paymentOrder(p);
    const visibleOrder = linkedOrder && visibleOrderIds.has(linkedOrder.id) ? linkedOrder : undefined;
    const purchaseOrderNo = str(receipt?.po_ref || visibleOrder?.no);
    return {
      id: str(p.id), no: str(p.no), date: str(p.date), vendorId: p.vendor_id ?? vendorIdFor(p.vendor_name),
      vendorName: str(p.vendor_name), poRef: str(p.po_ref), amount: num(p.amount),
      method: str(p.method), status: str(p.status), currency: str(p.currency ?? "BHD"), reference: str(p.reference),
      branch: str(invoice?.branch ?? visibleOrder?.branch),
      purchaseInvoiceNo: invoice ? str(invoice.invoice_no || invoice.no) : "",
      purchaseOrderNo,
    };
  });
  const credits = creditsRaw.map(serializePurchaseCredit);
  const activity: any[] = [];
  const event = (kind: string, row: any, amount: number, impact: number, sourcePath: string, description: string) => {
    activity.push({ id: `${kind}:${row.id}`, kind, date: row.date, vendorId: row.vendorId ?? vendorIdFor(row.vendorName ?? row.vendor),
      vendorName: row.vendorName ?? row.vendor, branch: row.branch ?? "", reference: row.no,
      status: row.status ?? "Recorded", amount: money(amount), balanceImpact: money(impact),
      sourcePath, description, currency: row.currency ?? "BHD" });
  };
  for (const o of orders) event("PurchaseOrder", o, o.total, 0, "/procurement/orders", "Order commitment only; supplier debt is recognized from finalized invoices");
  for (const i of invoices) event("Invoice", i, i.total, ["Received", "Paid"].includes(i.status) ? i.total : 0,
    "/procurement/purchase-entry", `${i.invoiceNo || i.no} — ${i.item}; finalized invoice payable`);
  for (const r of receipts) event("Receipt", r, r.lines.reduce((s: number, l: any) => s + l.receivedQty * l.unitCost, 0), 0, "/procurement/receiving", r.poRef || "Goods receipt");
  for (const r of goodsReturns) event("GoodsReturn", r, r.totalValue, 0, "/procurement/receiving-return", "Physical stock return and eligible GRNI reversal; a separate invoice credit reduces supplier debt");
  for (const [index, p] of payments.entries()) {
    const original = paymentsRaw[index];
    const invoice = paymentInvoice(original);
    const applies = invoice && ["Received", "Paid"].includes(invoice.status) && p.status === "Completed" && p.currency === "BHD";
    event("Payment", p, p.amount, applies ? -p.amount : 0, "/procurement/vendor-payments",
      applies ? `Allocated to invoice ${invoice.invoice_no || invoice.no}` : "Not applied: pending, missing invoice allocation, non-BHD or mismatched supplier; review required");
  }
  for (const c of credits) event("PurchaseReturn", c, c.total, c.status === "Confirmed" ? -c.total : 0,
    "/procurement/purchase-returns", `${c.sourceInvoiceNo} / ${c.purchaseOrderNo} — ${c.reason}`);
  activity.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return {
    ...empty,
    orders: ["purchase-returns", "supplier-activity", "payable", "orders"].includes(view) ? orders : [],
    invoices: ["purchase-returns", "supplier-activity"].includes(view) ? invoices : [],
    receipts: ["purchase-returns", "supplier-activity", "receipts"].includes(view) ? receipts : [],
    goodsReturns: ["purchase-returns", "supplier-activity", "receipts"].includes(view) ? goodsReturns : [],
    payments: ["supplier-activity", "payable", "orders"].includes(view) ? payments : [],
    credits: ["purchase-returns", "supplier-activity", "payable", "orders"].includes(view) ? credits : [],
    activity: view === "supplier-activity" ? activity
      : view === "payable" ? activity.filter(a => ["Invoice", "Payment", "PurchaseReturn"].includes(a.kind)) : [],
  };
}
