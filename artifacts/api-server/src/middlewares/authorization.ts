import type { RequestHandler } from "express";
import { pool } from "@workspace/db";
import { getSessionUserId } from "../lib/session";
import { recordBranchesForOutlets, RESTAURANT_OUTLETS } from "../lib/outlets";

export type PermissionKey =
  | "pos"
  | "menu"
  | "inventory"
  | "finance"
  | "hr"
  | "crm"
  | "delivery"
  | "reports"
  | "analytics"
  | "procurement"
  | "admin"
  | "settings";

export interface StaffPrincipal {
  id: string;
  name: string;
  username: string;
  email: string;
  role: string;
  department: string;
  branch: string;
  outlets: string[];
  permissions: Record<PermissionKey, boolean>;
  moduleAccess: string[] | null;
}

declare global {
  namespace Express {
    interface Request {
      staff?: StaffPrincipal;
    }
  }
}

const permissionRules: Array<[string, PermissionKey | null]> = [
  ["/admin", "admin"],
  ["/doc", "admin"],
  ["/docs", "admin"],
  ["/settings", "settings"],
  ["/delivery", "delivery"],
  ["/delivery-platforms", "delivery"],
  ["/analytics", "analytics"],
  ["/product-mix", "analytics"],
  ["/finance", "finance"],
  ["/accounts-payable", "finance"],
  ["/accounts-receivable", "finance"],
  ["/invoice-receipts", "finance"],
  ["/bank-accounts", "finance"],
  ["/bank-reconciliation", "finance"],
  ["/bank-transactions", "finance"],
  ["/balance-sheet", "finance"],
  ["/cash-closings", "finance"],
  ["/cashier-adjustments", "finance"],
  ["/general-ledger", "finance"],
  ["/pnl", "finance"],
  ["/year-end-close", "finance"],
  ["/revenue-management", "finance"],
  ["/vat-reports", "finance"],
  ["/hr", "hr"],
  ["/crm", "crm"],
  ["/procurement", "procurement"],
  ["/reports", "reports"],
  ["/production", "inventory"],
  ["/production-entries", "inventory"],
  ["/inventory", "inventory"],
  ["/warehouse", "inventory"],
  ["/stock-adjustments", "inventory"],
  ["/stock-transfers", "inventory"],
  ["/wastage", "inventory"],
  ["/pos-terminal", "pos"],
  ["/pos", "menu"],
  ["/invoicing", "pos"],
  ["/tables", "pos"],
  ["/operations", "pos"],
  ["/orders", "pos"],
  ["/qr-order-requests", "pos"],
  ["/restaurant-tables", "pos"],
  ["/inventory-items", "inventory"],
  ["/inventory/catalog", "inventory"],
  ["/menu", "menu"],
  ["/recipes", "menu"],
  ["/customers", "crm"],
  ["/employees", "hr"],
  ["/payroll", "hr"],
  ["/timesheets", "hr"],
  ["/shifts", "hr"],
  ["/attendance", "hr"],
  ["/leaves", "hr"],
  ["/performance", "hr"],
  ["/vendors", "procurement"],
  ["/purchase-orders", "procurement"],
  ["/vendor-payments", "procurement"],
  ["/purchase-entry", "procurement"],
  ["/purchase-entries", "procurement"],
  ["/purchase-requests", "procurement"],
  ["/goods-receiving", "procurement"],
  ["/expenses", "finance"],
  ["/accounts", "finance"],
  ["/journal-", "finance"],
  ["/trial-balance", "finance"],
  ["/cash-", "finance"],
  ["/petty-cash", "finance"],
  ["/fixed-assets", "finance"],
  ["/receivable", "finance"],
  ["/payable", "finance"],
  ["/bank-", "finance"],
  ["/vat", "finance"],
  ["/invoices", "pos"],
  ["/quotations", "pos"],
  ["/sales-returns", "pos"],
  ["/approvals", "admin"],
  ["/dashboard", null],
  ["/config", null],
  // Authenticated modules share this read-only list to populate outlet filters.
  ["/branches", null],
  ["/units", "settings"],
];

const permissionAccessPaths: Record<PermissionKey, string[]> = {
  pos: ["/pos-terminal", "/tables", "/invoicing", "/qr-ordering", "/kds", "/pos"],
  menu: ["/pos"],
  inventory: ["/inventory", "/warehouse", "/production"],
  finance: ["/finance"],
  hr: ["/hr"],
  crm: ["/crm"],
  delivery: ["/delivery"],
  reports: ["/reports"],
  analytics: ["/analytics"],
  procurement: ["/procurement"],
  admin: ["/admin"],
  settings: ["/settings"],
};

function permissionForPath(path: string): PermissionKey | null | undefined {
  return permissionRules.find(([prefix]) =>
    prefix.endsWith("-")
      ? path.startsWith(prefix)
      : path === prefix || path.startsWith(`${prefix}/`),
  )?.[1];
}

export function hasModulePermission(staff: StaffPrincipal | undefined, permission: PermissionKey): boolean {
  if (!staff) return false;
  if (staff.role === "Super Admin") return true;
  if (staff.moduleAccess === null) return Boolean(staff.permissions[permission]);
  return staff.moduleAccess.some((allowedPath) =>
    permissionAccessPaths[permission].some(
      (prefix) => allowedPath === prefix || allowedPath.startsWith(`${prefix}/`),
    ),
  );
}

export function isGlobalStaff(staff: StaffPrincipal): boolean {
  return staff.branch === "All Branches" || staff.outlets.length === RESTAURANT_OUTLETS.length;
}

function filterBranchResponse(value: unknown, outlets: string[]): unknown {
  const permittedRecordBranches = new Set(recordBranchesForOutlets(outlets));
  if (Array.isArray(value)) {
    return value
      .filter((item) => {
        if (!item || typeof item !== "object") return true;
        const record = item as Record<string, unknown>;
        const scope = record.branch ?? record.location;
        return typeof scope !== "string" || permittedRecordBranches.has(scope);
      })
      .map((item) => filterBranchResponse(item, outlets));
  }
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, nested]) => [
      key,
      filterBranchResponse(nested, outlets),
    ]),
  );
}

export const requireStaffAuth: RequestHandler = async (req, res, next) => {
  const sessionUserId = getSessionUserId(req);
  if (!sessionUserId) {
    res.status(401).json({ error: "Authentication is required.", code: "UNAUTHENTICATED" });
    return;
  }

  try {
    const { rows } = await pool.query(
      `SELECT
        u.id, u.name, u.username, u.email, u.role, u.department, u.branch, u.outlet_access, u.module_access, u.status,
        COALESCE(r.permissions, '{}'::jsonb) AS permissions
       FROM admin_users u
       LEFT JOIN admin_roles r ON r.name = u.role
       WHERE u.id = $1
       LIMIT 1`,
      [sessionUserId],
    );
    const row = rows[0];
    if (!row) {
      res.status(403).json({
        error: "This account has not been provisioned for restaurant access.",
        code: "ACCESS_NOT_PROVISIONED",
      });
      return;
    }
    if (row.status !== "Active") {
      res.status(403).json({
        error: "This staff account is inactive. Please contact an administrator.",
        code: "ACCOUNT_INACTIVE",
      });
      return;
    }

    const outlets = Array.isArray(row.outlet_access)
      ? row.outlet_access
      : row.branch === "All Branches" ? [...RESTAURANT_OUTLETS] : [row.branch];
    req.staff = {
      id: row.id,
      name: row.name,
      username: row.username,
      email: row.email,
      role: row.role,
      department: row.department,
      branch: row.branch,
      outlets,
      permissions: row.permissions ?? {},
      moduleAccess: Array.isArray(row.module_access) ? row.module_access : null,
    };
    next();
  } catch (err) {
    req.log.error({ err }, "Unable to resolve restaurant staff access");
    res.status(503).json({
      error: "Staff access could not be verified. Please try again.",
      code: "AUTHORIZATION_UNAVAILABLE",
    });
  }
};

export const requireModulePermission: RequestHandler = (req, res, next) => {
  // Finance's All Customer submodule reuses the shared customer master for
  // maintaining customer details. Deletion remains CRM-only.
  if (
    (req.path === "/customers" || req.path.startsWith("/customers/")) &&
    (req.method === "GET" || req.method === "POST" || req.method === "PUT")
  ) {
    if (hasModulePermission(req.staff, "crm") || hasModulePermission(req.staff, "finance")) {
      next();
      return;
    }
    res.status(403).json({
      error: "You do not have permission to use this module.",
      code: "PERMISSION_DENIED",
      permission: "crm or finance",
    });
    return;
  }
  if (req.method === "GET" && req.path === "/inventory/catalog" &&
    (hasModulePermission(req.staff, "inventory") || hasModulePermission(req.staff, "procurement"))) {
    next(); return;
  }
  // The payment-method catalog is read by Finance readiness and POS refund
  // flows. Keep its writes protected by Settings, but permit these read-only
  // consumers without granting them access to the rest of Settings.
  if (
    req.method === "GET" &&
    req.path === "/settings/payment-methods" &&
    (hasModulePermission(req.staff, "finance") || hasModulePermission(req.staff, "pos"))
  ) {
    next();
    return;
  }

  const required = permissionForPath(req.path);
  if (required === undefined) {
    res.status(403).json({ error: "This API route is not available for staff access.", code: "ROUTE_BLOCKED" });
    return;
  }
  if (required && !hasModulePermission(req.staff, required)) {
    res.status(403).json({
      error: "You do not have permission to use this module.",
      code: "PERMISSION_DENIED",
      permission: required,
    });
    return;
  }
  next();
};

export const enforceBranchScope: RequestHandler = (req, res, next) => {
  const staff = req.staff;
  if (!staff || isGlobalStaff(staff)) {
    next();
    return;
  }

  const requestedScope = String(req.query.location ?? req.query.branch ?? "");
  if (requestedScope && requestedScope !== "all" && !staff.outlets.includes(requestedScope)) {
    res.status(403).json({
      error: "You can only access data for your assigned outlets.",
      code: "BRANCH_SCOPE_DENIED",
    });
    return;
  }

  if ("location" in req.query || req.path.startsWith("/operations") || req.path === "/orders" || req.path === "/restaurant-tables" || req.path === "/inventory-items") {
    if (staff.outlets.length === 1) req.query.location = staff.outlets[0];
  }
  if ("branch" in req.query || req.path.startsWith("/hr/") || req.path.startsWith("/delivery/")) {
    if (staff.outlets.length === 1) req.query.branch = staff.outlets[0];
  }

  const catalogWrite = req.path.startsWith("/inventory/catalog") ||
    (req.path === "/inventory-items" && req.method === "POST");
  if (req.body && typeof req.body === "object" && !catalogWrite) {
    for (const field of ["branch", "location", "fromLocation", "toLocation", "from_location", "to_location"]) {
      const supplied = req.body[field];
      if (supplied && !staff.outlets.includes(String(supplied))) {
        res.status(403).json({
          error: "You can only create or update records for your assigned outlets.",
          code: "BRANCH_SCOPE_DENIED",
        });
        return;
      }
      if ((field === "branch" || field === "location") && !supplied && staff.outlets.length === 1) {
        req.body[field] = staff.outlets[0];
      }
    }
  }

  const originalJson = res.json.bind(res);
  // Opening-balance routes scope every batch server-side and deliberately
  // include shared posting-account options. Do not strip those shared options.
  res.json = ((body: unknown) => originalJson(req.path.startsWith("/finance/opening-balances")
    ? body : filterBranchResponse(body, staff.outlets))) as typeof res.json;
  next();
};

export function getPermissionForPath(path: string): PermissionKey | null | undefined {
  return permissionForPath(path);
}

export function assignedBranch(req: Express.Request): string | null {
  return req.staff && !isGlobalStaff(req.staff) && req.staff.outlets.length === 1
    ? req.staff.outlets[0]
    : null;
}