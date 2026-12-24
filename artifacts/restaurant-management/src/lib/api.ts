/**
 * Lightweight API client — all calls go to /api (proxied to the API server
 * in dev via Vite proxy; routed by Replit's path-based router in production).
 */
import type { FinanceMappingConfiguration, GoodsReceiptReturn, GoodsReceiptReturnInput, SupplierOptions, SupplierOptionInput } from "@workspace/api-client-react";
import type { QrMenu, QrOrderInput, QrOrderRequest, SalesRefundInput, SalesRefundReceipt } from "@workspace/api-client-react";
import type { SupplierPayableReport } from "@workspace/api-client-react";
import type { DemoDatasetStatus } from "@workspace/api-client-react";
import type { ListDeliveryPartnerSalesParams } from "@workspace/api-client-react";
import type {
  ListGeneralLedgerPageParams,
  ListJournalEntriesPageParams,
  ListJournalRegisterPageParams,
} from "@workspace/api-client-react";

const BASE = "/api";

function financePagePath(path: string, params?: object) {
  if (!params) return path;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return `${path}?${query.toString()}`;
}

// Convert snake_case keys → camelCase (shallow + nested arrays)
function camelize(obj: any): any {
  if (Array.isArray(obj)) return obj.map(camelize);
  if (obj !== null && typeof obj === "object") {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [
        k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
        camelize(v),
      ])
    );
  }
  return obj;
}

// Finance pages historically consume both naming conventions. Preserve both
// at this boundary, including nested journal details and audit history.
function financeAliases(obj: any): any {
  if (Array.isArray(obj)) return obj.map(financeAliases);
  if (!obj || typeof obj !== "object") return obj;
  return Object.fromEntries(Object.entries(obj).flatMap(([key,value]) => {
    const normalized = financeAliases(value);
    const snake = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
    return snake === key ? [[key,normalized]] : [[key,normalized],[snake,normalized]];
  }));
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    cache: "no-store",
    ...options,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    let message = text || `HTTP ${res.status}`;
    try {
      const payload = JSON.parse(text);
      if (typeof payload?.error === "string") message = payload.error;
      else if (typeof payload?.message === "string") message = payload.message;
    } catch {
      // Preserve plain-text error responses from proxies and older endpoints.
    }
    throw new Error(message);
  }
  const json = await res.json();
  return camelize(json) as T;
}

export type TaxSettings = {
  vat?: {
    vatRegistered?: boolean;
    vatRate?: number;
    vatInclusive?: boolean;
    applyVatToServiceCharge?: boolean;
    applyToTakeaway?: boolean;
    applyToDelivery?: boolean;
    [key: string]: unknown;
  };
  service?: {
    serviceChargeEnabled?: boolean;
    serviceChargeRate?: number;
    [key: string]: unknown;
  };
  categories?: Record<string, number>;
  rounding?: Record<string, unknown>;
};

// Entity-specific normalizers so the pages keep working with their existing types
function mapEmployee(e: any) {
  return {
    ...e,
    fullName: e.fullName ?? e.name,
    name: e.fullName ?? e.name,
    empId: e.empId ?? e.employeeId,
    employeeId: e.empId ?? e.employeeId,
    jobTitle: e.jobTitle ?? e.position,
    position: e.jobTitle ?? e.position,
    joinDate: e.dateOfJoining ?? e.joinDate,
    basicSalary: Number(e.basicSalary ?? e.basic_salary ?? 0),
    hrDetails: e.hrDetails ?? e.hr_details ?? {},
    approvalStatus: e.approvalStatus ?? e.approval_status ?? null,
    approvalRequestId: e.approvalRequestId ?? e.approval_request_id ?? null,
    approvalSubmitterId: e.approvalSubmitterId ?? e.approval_submitter_id ?? null,
  };
}
function mapPO(o: any) {
  const derivedStatus = ["Approved", "Sent", "Partially", "Received"].includes(o.status)
    ? o.receiptStatus === "Partially Received" ? "Partially"
      : o.receiptStatus === "Fully Received" ? "Received" : o.status
    : o.status;
  return {
    ...o,
    recordedStatus: o.status,
    status: derivedStatus,
    poNumber: o.no ?? o.poNumber,
    issueDate: o.date ?? o.issueDate,
    items: (o.lines ?? o.items ?? []).map((l: any) => ({
      ...l,
      description: l.item ?? l.description,
      catalogId: l.catalogId ?? l.catalogItemId ?? null,
    })),
  };
}
function mapPOInput(data: any) {
  if (!data || !Array.isArray(data.lines)) return data;
  return {
    ...data,
    lines: data.lines.map((line: any) => {
      const catalogItemId = line.catalogItemId ?? line.catalogId;
      return catalogItemId ? { ...line, catalogItemId: String(catalogItemId) } : line;
    }),
  };
}
function mapVP(p: any) {
  return {
    ...p,
    paymentNo: p.no ?? p.paymentNo,
    paymentDate: p.date ?? p.paymentDate,
    purchaseInvoiceId: p.purchase_invoice_id ?? p.purchaseInvoiceId ?? null,
  };
}
function mapStockTransfer(t: any) {
  return {
    ...t,
    id:           String(t.id),
    fromLocation: t.from_location ?? t.fromLocation,
    toLocation:   t.to_location   ?? t.toLocation,
    lines: (typeof t.lines === "string" ? JSON.parse(t.lines) : t.lines ?? []).map((l: any) => ({
      ...l,
      qty:      Number(l.qty      ?? 0),
      unitCost: Number(l.unitCost ?? l.unit_cost ?? 0),
    })),
  };
}
function mapStockAdj(a: any) {
  return {
    ...a,
    id: String(a.id),
    lines: (typeof a.lines === "string" ? JSON.parse(a.lines) : a.lines ?? []).map((l: any) => ({
      ...l,
      systemQty: Number(l.systemQty ?? l.system_qty ?? 0),
      actualQty: Number(l.actualQty ?? l.actual_qty ?? 0),
      unitCost:  Number(l.unitCost  ?? l.unit_cost  ?? 0),
    })),
  };
}
function mapWastage(w: any) {
  return {
    ...w,
    id:         String(w.id),
    qty:        Number(w.qty       ?? 0),
    unitCost:   Number(w.unit_cost ?? w.unitCost ?? 0),
    approvedBy: w.approved_by ?? w.approvedBy ?? "",
    approvalId: w.approval_id ?? w.approvalId ?? null,
    financeStatus: w.finance_status ?? w.financeStatus ?? null,
  };
}
function mapRecipe(r: any) {
  return {
    ...r,
    id:            String(r.id),
    name:          r.name,
    menuItem:      r.menu_item      ?? r.menuItem,
    prepTimeMins:  Number(r.prep_time_mins  ?? r.prepTimeMins  ?? 15),
    yieldPortions: Number(r.yield_portions  ?? r.yieldPortions ?? 1),
    sellingPrice:  Number(r.selling_price   ?? r.sellingPrice  ?? 0),
    ingredients:   (typeof r.ingredients === "string" ? JSON.parse(r.ingredients) : r.ingredients ?? []),
  };
}
function mapInvoice(inv: any) {
  const apiStatus = String(inv.status ?? "");
  return {
    ...inv,
    // Canonical aliases expected by the UI
    invoiceNo:     inv.no ?? inv.invoiceNo ?? inv.invoiceNumber,
    invoiceNumber: inv.no ?? inv.invoiceNumber,
    issueDate:     inv.date ?? inv.issueDate ?? inv.invoiceDate,
    invoiceDate:   inv.date ?? inv.invoiceDate,
    customerName:  inv.customerName ?? inv.customer_name ?? inv.customer,
    status: apiStatus === "Issued" || apiStatus === "Unpaid" ? "Sent"
      : apiStatus === "Partially Paid" ? "Partial" : apiStatus,
    // Coerce NUMERIC strings → numbers so arithmetic works correctly
    subtotal:  Number(inv.subtotal  ?? 0),
    vat:       Number(inv.vat       ?? 0),
    total:     Number(inv.total     ?? 0),
    amountDue: Number(inv.amountDue ?? inv.amount_due ?? 0),
    items: (inv.lines ?? inv.items ?? []).map((l: any) => ({
      ...l,
      id:          l.id,
      description: l.description,
      inventoryItemId: l.inventoryItemId ?? l.inventory_item_id ?? null,
      qty:         Number(l.qty       ?? l.quantity ?? 1),
      unitPrice:   Number(l.unitPrice ?? l.unit_price ?? 0),
      total:       Number(l.total ?? Number(l.qty ?? l.quantity ?? 1) * Number(l.unitPrice ?? l.unit_price ?? 0)),
    })),
    dispatches: inv.dispatches ?? [],
  };
}
function mapPayroll(e: any) {
  return {
    ...e,
    employeeId: e.employeeId,
  };
}

export const api = {
  analytics: {
    floorTables: (location = "all") =>
      request<any[]>(`/analytics/floor-tables?location=${encodeURIComponent(location)}`),
  },
  qrOrders: {
    menu: (table: string) => request<QrMenu>(`/public/qr-menu?table=${encodeURIComponent(table)}`),
    create: (data: QrOrderInput) => request<QrOrderRequest>("/public/qr-orders", { method: "POST", body: JSON.stringify(data) }),
    list: () => request<QrOrderRequest[]>("/qr-order-requests"),
    reject: (id: string) => request<QrOrderRequest>(`/qr-order-requests/${encodeURIComponent(id)}/reject`, { method: "POST" }),
  },
  // Vendors
  vendors: {
    options: () => request<SupplierOptions>("/vendors/options"),
    addOption: (data: SupplierOptionInput) => request<SupplierOptions>("/vendors/options", { method: "POST", body: JSON.stringify(data) }),
    deleteCategory: (name: string) => request<SupplierOptions>("/vendors/options/category", { method: "DELETE", body: JSON.stringify({ name }) }),
    list:   ()           => request<any[]>("/vendors"),
    get:    (id: string) => request<any>(`/vendors/${id}`),
    create: (data: any)  => request<any>("/vendors", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/vendors/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/vendors/${id}`, { method: "DELETE" }),
  },
  // Customers
  customers: {
    list:   ()           => request<any[]>("/customers"),
    get:    (id: string) => request<any>(`/customers/${id}`),
    create: (data: any)  => request<any>("/customers", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/customers/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/customers/${id}`, { method: "DELETE" }),
  },
  // Employees
  employees: {
    list:   ()           => request<any[]>("/employees").then(r => r.map(mapEmployee)),
    get:    (id: string) => request<any>(`/employees/${id}`).then(mapEmployee),
    create: (data: any)  => request<any>("/employees", { method: "POST", body: JSON.stringify({ fullName: data.name, empId: data.employeeId, jobTitle: data.position, ...data }) }).then(mapEmployee),
    update: (id: string, data: any) => request<any>(`/employees/${id}`, { method: "PUT", body: JSON.stringify({ fullName: data.name, empId: data.employeeId, jobTitle: data.position, ...data }) }).then(mapEmployee),
    delete: (id: string) => request<any>(`/employees/${id}`, { method: "DELETE" }),
  },
  employeeChanges: {
    list: () => request<any[]>("/hr/employee-changes"),
    decide: (id: string, status: "Approved" | "Returned" | "Rejected", comment: string) =>
      request<any>(`/hr/employee-changes/${encodeURIComponent(id)}/decision`, {
        method: "POST", body: JSON.stringify({ status, comment }),
      }),
    resubmit: (id: string, proposedData: any) =>
      request<any>(`/hr/employee-changes/${encodeURIComponent(id)}/resubmit`, {
        method: "POST", body: JSON.stringify({ proposedData }),
      }),
  },
  // Expenses
  expenses: {
    list:   ()           => request<any[]>("/expenses"),
    summary: (locations: string[]) => {
      const params = new URLSearchParams({ locations: locations.join(",") });
      return request<{ total: number; recordCount: number; outlets: string[] }>(
        `/expenses/summary?${params.toString()}`,
      );
    },
    create: (data: any)  => request<any>("/expenses", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/expenses/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    pay: (id: string, data: any) => request<any>(`/expenses/${id}/payment`, { method: "POST", body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/expenses/${id}`, { method: "DELETE" }),
  },
  // Purchase Orders
  purchaseOrders: {
    list:         ()                        => request<any[]>("/purchase-orders").then(r => r.map(mapPO)),
    get:          (id: string)              => request<any>(`/purchase-orders/${id}`).then(mapPO),
    create:       (data: any)               => request<any>("/purchase-orders", { method: "POST", body: JSON.stringify(mapPOInput(data)) }).then(mapPO),
    update:       (id: string, data: any)   => request<any>(`/purchase-orders/${id}`, { method: "PUT", body: JSON.stringify(data) }).then(mapPO),
    updateStatus: (id: string, status: string) => request<any>(`/purchase-orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }).then(mapPO),
  },
  // Vendor Payments
  vendorPayments: {
    options: () => request<SupplierPayableReport & { banks: Record<string, any>[] }>("/vendor-payments/options"),
    list:   ()           => request<any[]>("/vendor-payments").then(r => r.map(mapVP)),
    create: (data: any)  => request<any>("/vendor-payments", { method: "POST", body: JSON.stringify(data) }).then(mapVP),
    update: (id: string, data: any) => request<any>(`/vendor-payments/${id}`, { method: "PUT", body: JSON.stringify(data) }).then(mapVP),
  },
  // Invoices
  invoices: {
    list:         ()                           => request<any[]>("/invoices").then(r => r.map(mapInvoice)),
    listByType:   (documentType: "EInvoice" | "BackOffice") => request<any[]>(
      documentType ? `/invoices?documentType=${encodeURIComponent(documentType)}` : "/invoices",
    ).then(r => r.map(mapInvoice)),
    get:          (id: string)                 => request<any>(`/invoices/${id}`).then(mapInvoice),
    create:       (data: any)                  => request<any>("/invoices", { method: "POST", body: JSON.stringify(data) }).then(mapInvoice),
    update:       (id: string, data: any)      => request<any>(`/invoices/${id}`, { method: "PUT", body: JSON.stringify(data) }).then(mapInvoice),
    updateStatus: (id: string, status: string) => request<any>(`/invoices/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: status === "Sent" ? "Issued" : status }),
    }).then(mapInvoice),
    dispatch: (id: string, data: any) => request<any>(`/invoices/${encodeURIComponent(id)}/dispatches`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  },
  invoiceReceipts: {
    list: () => request<any[]>("/invoice-receipts"),
    create: (data: any) => request<any>("/invoice-receipts", { method: "POST", body: JSON.stringify(data) }),
  },
  // Payroll
  payroll: {
    list:         ()                           => request<any[]>("/payroll").then(r => r.map(mapPayroll)),
    create:       (data: any)                  => request<any>("/payroll", { method: "POST", body: JSON.stringify(data) }).then(mapPayroll),
    update:       (id: string, data: any)      => request<any>(`/payroll/${id}`, { method: "PUT", body: JSON.stringify(data) }).then(mapPayroll),
    updateStatus: (id: string, status: string, hrReviewConfirmed = false, includeDemo = false) => request<any>(`/payroll/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, hrReviewConfirmed, includeDemo }),
    }).then(mapPayroll),
    paymentOptions: (id: string, includeDemo = false) => request<{ banks: any[]; amount: number; period: string; branch: string }>(`/payroll/${encodeURIComponent(id)}/payment-options${includeDemo ? "?includeDemo=true" : ""}`),
    recordPayment: (id: string, data: { bankAccountId: string; paymentDate: string; reference?: string; includeDemo?: boolean }) =>
      request<any>(`/payroll/${encodeURIComponent(id)}/payment`, { method: "POST", body: JSON.stringify(data) }).then(mapPayroll),
  },
  // Operations (dashboard data)
  operations: {
    stats:               (location = "all") => request<any>(`/operations/stats?location=${encodeURIComponent(location)}`),
    revenueTrend:        (location = "all") => request<any[]>(`/operations/revenue-trend?location=${encodeURIComponent(location)}`),
    orders:              (location = "all") => request<any[]>(`/orders?location=${encodeURIComponent(location)}`),
    locationPerformance: ()                 => request<any[]>(`/operations/location-performance`),
    tables:              (location: string) => request<any[]>(`/restaurant-tables?location=${encodeURIComponent(location)}`),
    inventory:           (location = "all") => request<any[]>(`/inventory-items?location=${encodeURIComponent(location)}`),
    inventoryAll:        (location = "all") => request<any[]>(`/inventory-items?location=${encodeURIComponent(location)}&full=1`),
    createInventoryItem:  (data: any) => request<any>("/inventory-items", { method: "POST", body: JSON.stringify(data) }),
  },
  // Quotations
  quotations: {
    list:         ()                           => request<any[]>("/quotations"),
    create:       (data: any)                  => request<any>("/quotations", { method: "POST", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) => request<any>(`/quotations/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  },
  // Sales Returns
  salesReturns: {
    refund: (id: string, data: SalesRefundInput) => request<SalesRefundReceipt>(`/sales-returns/${encodeURIComponent(id)}/refund`, { method: "POST", body: JSON.stringify(data) }),
    list:         ()                           => request<any[]>("/sales-returns"),
    create:       (data: any)                  => request<any>("/sales-returns", { method: "POST", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) => request<any>(`/sales-returns/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  },
  // Orders (POS + KDS)
  orders: {
    list:         (location = "all", status = "all") => request<any[]>(`/orders?location=${encodeURIComponent(location)}&status=${encodeURIComponent(status)}`),
    create:       (data: any)                        => request<any>("/orders", { method: "POST", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string)       => request<any>(`/orders/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  },
  paymentMethods: {
    list:   ()             => request<any[]>("/settings/payment-methods"),
    toggle: (id: string)   => request<any>(`/settings/payment-methods/${encodeURIComponent(id)}/toggle`, { method: "PATCH" }),
    update: (id: string, data: any) => request<any>(`/settings/payment-methods/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
  },
  paymentReports: {
    totals: (from: string, to: string, location = "all") =>
      request<any>(`/reports/payment-totals?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&location=${encodeURIComponent(location)}`),
    salesTotals: (from: string, to: string, location = "all") =>
      request<any>(`/reports/payment-totals?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&location=${encodeURIComponent(location)}&scope=sales-report`),
  },
  // Table mutations
  tables: {
    list:   (location: string) => request<any[]>(`/restaurant-tables?location=${encodeURIComponent(location)}`),
    update: (id: string, data: any) => request<any>(`/restaurant-tables/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  },
  // Menu
  menu: {
    categories: () => request<any[]>("/menu/categories"),
    items:      () => request<any[]>("/menu/items"),
    createItem: (data: any)              => request<any>("/menu/items", { method: "POST", body: JSON.stringify(data) }),
    updateItem: (id: string, data: any)  => request<any>(`/menu/items/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteItem: (id: string)             => request<any>(`/menu/items/${id}`, { method: "DELETE" }),
  },
  // Stock Adjustments
  stockAdjustments: {
    list:         ()                           => request<any[]>("/stock-adjustments").then(r => r.map(mapStockAdj)),
    create:       (data: any)                  => request<any>("/stock-adjustments", { method: "POST", body: JSON.stringify(data) }).then(mapStockAdj),
    updateStatus: (id: string, status: string) => request<any>(`/stock-adjustments/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }).then(mapStockAdj),
  },
  // Stock Transfers
  stockTransfers: {
    list:         ()                           => request<any[]>("/stock-transfers").then(r => r.map(mapStockTransfer)),
    create:       (data: any)                  => request<any>("/stock-transfers", { method: "POST", body: JSON.stringify(data) }).then(mapStockTransfer),
    updateStatus: (id: string, status: string) => request<any>(`/stock-transfers/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }).then(mapStockTransfer),
  },
  inventoryItemUnitConversions: {
    list: (itemName?: string, inventoryUnit?: string, branchName?: string) => {
      const params = new URLSearchParams();
      if (itemName) params.set("itemName", itemName);
      if (inventoryUnit) params.set("inventoryUnit", inventoryUnit);
      if (branchName) params.set("branchName", branchName);
      return request<any[]>(`/inventory/item-unit-conversions${params.size ? `?${params}` : ""}`);
    },
    save: (data: { branchName: string; itemName: string; inventoryUnit: string; receivingUnit: string; factor: number }) =>
      request<any>("/inventory/item-unit-conversions", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: { factor?: number; isActive?: boolean }) =>
      request<any>(`/inventory/item-unit-conversions/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }),
  },
  // Wastage
  wastage: {
    list:   ()           => request<any[]>("/wastage").then(r => r.map(mapWastage)),
    create: (data: import("@workspace/api-client-react").WastageSubmissionInput) => request<any>("/wastage", { method: "POST", body: JSON.stringify(data) }).then(mapWastage),
  },
  // Recipes
  recipes: {
    list:   ()                          => request<any[]>("/recipes").then(r => r.map(mapRecipe)),
    create: (data: any)                 => request<any>("/recipes", { method: "POST", body: JSON.stringify(data) }).then(mapRecipe),
    update: (id: string, data: any)     => request<any>(`/recipes/${id}`, { method: "PUT", body: JSON.stringify(data) }).then(mapRecipe),
    delete: (id: string)                => request<any>(`/recipes/${id}`, { method: "DELETE" }),
  },
  // Config lookups (branches, units)
  config: {
    demoDataset: () => request<DemoDatasetStatus>("/config/demo-dataset"),
    branches: () => request<string[]>("/branches"),
    units:    () => request<string[]>("/units"),
  },
  // Purchase Entries
  purchaseEntries: {
    list:         ()                           => request<any[]>("/purchase-entries"),
    accountOptions: ()                         => request<any[]>("/purchase-entries/account-options"),
    grnOptions: (invoiceId?: string | null) => request<any[]>(`/purchase-entries/grn-options${invoiceId ? `?invoiceId=${encodeURIComponent(invoiceId)}` : ""}`),
    create:       (data: any)                  => request<any>("/purchase-entries", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/purchase-entries/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) => request<any>(`/purchase-entries/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  },
  // Goods Receiving Notes
  goodsReceiving: {
    list:         ()                           => request<any[]>("/goods-receiving"),
    accountOptions: (branch?: string)          => request<any[]>(`/goods-receiving/account-options${branch ? `?branch=${encodeURIComponent(branch)}` : ""}`),
    create:       (data: any)                  => request<any>("/goods-receiving", { method: "POST", body: JSON.stringify(data) }),
    updateLines:  (id: string, lines: any[])    => request<any>(`/goods-receiving/${encodeURIComponent(id)}/lines`, { method: "PATCH", body: JSON.stringify({ lines }) }),
    updateAccount: (id: string, accountId: string) => request<any>(`/goods-receiving/${encodeURIComponent(id)}/account`, { method: "PATCH", body: JSON.stringify({ accountId }) }),
    updateStatus: (id: string, status: string) => request<any>(`/goods-receiving/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    retryInventory: (id: string)              => request<any>(`/goods-receiving/${id}/retry-inventory`, { method: "POST", body: JSON.stringify({}) }),
    returns: {
      list:   ()        => request<GoodsReceiptReturn[]>("/goods-receiving/returns"),
      create: (data: GoodsReceiptReturnInput) => request<GoodsReceiptReturn>("/goods-receiving/returns", { method: "POST", body: JSON.stringify(data) }),
    },
  },
  // Production Entries
  production: {
    list:         ()                           => request<any[]>("/production-entries"),
    create:       (data: any)                  => request<any>("/production-entries", { method: "POST", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) => request<any>(`/production-entries/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    delete:       (id: string)                 => request<any>(`/production-entries/${id}`, { method: "DELETE" }),
  },
  // Finance — Chart of Accounts
  accounts: {
    classifications: () => request<Record<string, string[]>>("/finance/account-classifications"),
    list:         ()                           => request<any[]>("/accounts").then(financeAliases),
    goodsReceipts: (id: string)                => request<any[]>(`/accounts/${encodeURIComponent(id)}/goods-receipts`),
    create:       (data: any)                  => request<any>("/accounts", { method: "POST", body: JSON.stringify(data) }),
    update:       (id: string, data: any)      => request<any>(`/accounts/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) => request<any>(`/accounts/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    delete:       (id: string)                 => request<any>(`/accounts/${id}`, { method: "DELETE" }),
    audit:        (id: string)                 => request<any[]>(`/accounts/${encodeURIComponent(id)}/audit`),
    importReport: ()                           => request<any>("/finance/coa-import-report"),
    dimensionRules: (id: string)               => request<any[]>(`/accounts/${encodeURIComponent(id)}/dimension-rules`),
    saveDimensionRules: (id: string, rules: Array<{ dimensionId: string; requirement: string }>) =>
      request<any>(`/accounts/${encodeURIComponent(id)}/dimension-rules`, { method: "PUT", body: JSON.stringify({ rules }) }),
    dimensions:   ()                           => request<any[]>("/finance/dimensions"),
    addDimensionValue: (dimensionId: string, data: { code: string; name: string }) =>
      request<any>(`/finance/dimensions/${encodeURIComponent(dimensionId)}/values`, { method: "POST", body: JSON.stringify(data) }),
    updateDimensionValue: (id: string, data: { name: string; status: string }) =>
      request<any>(`/finance/dimension-values/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
  },
  // Finance — Journal Entries
  journalEntries: {
    list:         (params?: ListJournalEntriesPageParams) => request<any>(financePagePath("/journal-entries", params)).then(financeAliases),
    create:       (data: any)                  => request<any>("/journal-entries", { method: "POST", body: JSON.stringify(data) }),
    update:       (id: string, data: any)      => request<any>(`/journal-entries/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    updateStatus: (id: string, data: any)      => request<any>(`/journal-entries/${id}/status`, { method: "PATCH", body: JSON.stringify(data) }),
    reverse:      (id: string, reason: string) => request<any>(`/journal-entries/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason }) }),
    delete:       (id: string)                 => request<any>(`/journal-entries/${id}`, { method: "DELETE" }),
  },
  // Finance — Reports (read-only)
  finance: {
    accountMappings:     () => request<FinanceMappingConfiguration>("/finance/account-mappings"),
    updateAccountMappings: (data: FinanceMappingConfiguration) => request<FinanceMappingConfiguration>("/finance/account-mappings", { method: "PUT", body: JSON.stringify(data) }),
    postingEvents: () => request<{ events: any[] }>("/finance/posting-events"),
    retryPostingEvent: (id: string) => request<any>(`/finance/posting-events/${encodeURIComponent(id)}/retry`, { method: "POST" }),
    correctGrnPostingAccount: (id: string, data: { accountId: string; reason: string }) =>
      request<any>(`/finance/posting-events/${encodeURIComponent(id)}/correct-grn-account`, { method: "POST", body: JSON.stringify(data) }),
    journalApprovals: () => request<any[]>("/finance/journal-approvals"),
    decideJournalApproval: (id: string, status: string, comment = "") =>
      request<any>(`/finance/journal-approvals/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, comment }) }),
    generalLedger:      (params?: ListGeneralLedgerPageParams) => request<any>(financePagePath("/general-ledger", params)).then(financeAliases),
    journalRegister:    (params?: ListJournalRegisterPageParams) => request<any>(financePagePath("/journal-register", params)).then(financeAliases),
    trialBalance:       (month?: string, filters?: { branch?: string; dateFrom?: string; dateTo?: string }) =>
      request<any[]>(financePagePath("/trial-balance", { month, ...filters })).then(financeAliases),
    pnl:                (from?: string, to?: string, branch?: string) => {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (branch && branch !== "All Branches") params.set("branch", branch);
      const query = params.toString();
      return request<any[]>(`/pnl${query ? `?${query}` : ""}`).then(financeAliases);
    },
    createYearEndCloseDraft: (data: { financialYearStart: number; branch: string; retainedEarningsAccountId: string }) =>
      request<any>("/year-end-close/draft", { method: "POST", body: JSON.stringify(data) }),
    balanceSheet:       (asOf?: string) => request<any[]>(`/balance-sheet${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ""}`).then(financeAliases),
    accountsPayable:    ()  => request<SupplierPayableReport>("/accounts-payable"),
    accountsReceivable: ()  => request<any>("/accounts-receivable"),
    deliveryPartnerSales: (params?: ListDeliveryPartnerSalesParams) =>
      request<any>(financePagePath("/accounts-receivable/delivery-sales", params)),
    revenueManagement:  ()  => request<any>("/revenue-management"),
    bankReconciliation: ()  => request<any>("/bank-reconciliation"),
    vatReports:         ()  => request<any>("/vat-reports"),
    bankAccounts:       ()  => request<any[]>("/bank-accounts"),
    bankTransactions:   (account?: string) => request<any[]>(`/bank-transactions${account ? `?account=${encodeURIComponent(account)}` : ""}`),
  },
  // Finance — Cashier Adjustments
  cashierAdjustments: {
    list:   ()           => request<any[]>("/cashier-adjustments"),
    create: (data: any)  => request<any>("/cashier-adjustments", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/cashier-adjustments/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    submit: (id: string) => request<any>(`/cashier-adjustments/${id}/submit`, { method: "POST" }),
    post: (id: string) => request<any>(`/cashier-adjustments/${id}/post`, { method: "POST" }),
    reverse: (id: string, reason: string) => request<any>(`/cashier-adjustments/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason }) }),
  },
  // Finance — Cash Closings
  cashClosings: {
    list:   ()           => request<any[]>("/cash-closings"),
    create: (data: any)  => request<any>("/cash-closings", { method: "POST", body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/cash-closings/${id}`, { method: "DELETE" }),
  },
  // Finance — Petty Cash
  pettyCash: {
    config:  ()           => request<{ vatRegistered: boolean; vatRate: number }>("/petty-cash/config"),
    list:   ()           => request<any[]>("/petty-cash"),
    create: (data: any)  => request<any>("/petty-cash", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/petty-cash/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
    submit: (id: string) => request<any>(`/petty-cash/${encodeURIComponent(id)}/submit`, { method: "POST", body: JSON.stringify({}) }),
    postApproved: (id: string) => request<any>(`/petty-cash/${encodeURIComponent(id)}/post`, { method: "POST", body: JSON.stringify({}) }),
    delete: (id: string) => request<any>(`/petty-cash/${id}`, { method: "DELETE" }),
  },
  // Finance — Fixed Assets
  fixedAssets: {
    list:         ()                              => request<any[]>("/fixed-assets"),
    numbering:    ()                              => request<any>("/fixed-assets/numbering"),
    saveCode:     (data: any)                     => request<any>("/fixed-assets/numbering/codes", { method: "PUT", body: JSON.stringify(data) }),
    renumber:     (id: string, data: any)         => request<any>(`/fixed-assets/${id}/renumber`, { method: "POST", body: JSON.stringify(data) }),
    create:       (data: any)                     => request<any>("/fixed-assets", { method: "POST", body: JSON.stringify(data) }),
    update:       (id: string, data: any)         => request<any>(`/fixed-assets/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    updateStatus: (id: string, data: any)         => request<any>(`/fixed-assets/${id}/status`, { method: "PATCH", body: JSON.stringify(data) }),
  },
  // Shifts
  shifts: {
    list:   ()                           => request<any[]>("/shifts"),
    create: (data: any)                  => request<any>("/shifts", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any)      => request<any>(`/shifts/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string)                 => request<any>(`/shifts/${id}`, { method: "DELETE" }),
  },
  // Timesheets
  timesheets: {
    list:         ()                           => request<any[]>("/timesheets"),
    create:       (data: any)                  => request<any>("/timesheets", { method: "POST", body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) => request<any>(`/timesheets/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  },
  // Attendance
  attendance: {
    list: () => request<any[]>("/hr/attendance"),
  },
  hrLeaves: {
    list: (status?: string) => {
      const query = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<any[]>(`/hr/leaves${query}`);
    },
  },
  // Approvals
  approvals: {
    list:         ()                                           => request<any[]>("/approvals"),
    updateStatus: (id: string, status: string, comment = "")  => request<any>(`/approvals/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, comment }) }),
    resubmit:     (id: string)                                 => request<any>(`/approvals/${id}/resubmit`, { method: "POST" }),
  },
  // Delivery Platforms
  deliveryPlatforms: {
    list:   ()                          => request<any[]>("/delivery-platforms"),
    create: (data: any)                 => request<any>("/delivery-platforms", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: any)     => request<any>(`/delivery-platforms/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  },
  // Company & Branch Settings
  settings: {
    tax: (): Promise<TaxSettings> => request<TaxSettings>("/settings/tax"),
    getCompany: ()              => request<Record<string, string>>("/settings/company"),
    updateCompany: (data: any)  => request<Record<string, string>>("/settings/company", { method: "PUT", body: JSON.stringify(data) }),
    getBranches: ()             => request<any[]>("/settings/branches"),
    createBranch: (data: any)   => request<any>("/settings/branches", { method: "POST", body: JSON.stringify(data) }),
    updateBranch: (id: string, data: any) => request<any>(`/settings/branches/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    toggleStatus: (id: string)  => request<any>(`/settings/branches/${id}/status`, { method: "PATCH" }),
  },
  // Product Mix Analysis
  productMix: {
    list: (filters?: { branch?: string; category?: string; shift?: string; channel?: string; platform?: string }) => {
      const params = new URLSearchParams();
      if (filters?.branch)   params.set("branch",   filters.branch);
      if (filters?.category) params.set("category", filters.category);
      if (filters?.shift)    params.set("shift",    filters.shift);
      if (filters?.channel)  params.set("channel",  filters.channel);
      if (filters?.platform) params.set("platform", filters.platform);
      const qs = params.toString();
      return request<any[]>(`/product-mix${qs ? "?" + qs : ""}`);
    },
  },
};

export default api;
