import type { IRouter } from "express";

type RouteMethods = Record<string, boolean | undefined>;

interface RouteLayer {
  route?: {
    path?: string | string[];
    methods?: RouteMethods;
  };
  handle?: {
    stack?: RouteLayer[];
  };
}

export interface ApiEndpoint {
  method: string;
  path: string;
  group: string;
}

function joinPaths(parent: string, child: string): string {
  const joined = `/${[parent, child].filter(Boolean).join("/")}`
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
  return joined || "/";
}

function endpointGroup(path: string): string {
  const firstSegment = path.split("/").filter(Boolean)[0] ?? "other";
  const labels: Record<string, string> = {
    accounts: "Finance",
    "accounts-payable": "Finance",
    "accounts-receivable": "Finance",
    "balance-sheet": "Finance",
    "bank-accounts": "Finance",
    "bank-reconciliation": "Finance",
    "bank-reconciliations": "Finance",
    "bank-transactions": "Finance",
    "cash-closings": "Finance",
    "cashier-adjustments": "Finance",
    "fixed-assets": "Finance",
    "general-ledger": "Finance",
    "invoice-receipts": "Finance",
    "journal-entries": "Finance",
    "journal-register": "Finance",
    "opening-balances": "Finance",
    "petty-cash": "Finance",
    "trial-balance": "Finance",
    "vat-reports": "Finance",
    "year-end-close": "Finance",
    "purchase-orders": "Purchase",
    "purchase-entries": "Purchase",
    "purchase-requests": "Purchase",
    "purchase-returns": "Purchase",
    "goods-receiving": "Purchase",
    "vendor-payments": "Purchase",
    vendors: "Purchase",
    inventory: "Inventory",
    "inventory-items": "Inventory",
    "inventory-categories": "Inventory",
    "stock-adjustments": "Inventory",
    "stock-transfers": "Inventory",
    wastage: "Inventory",
    production: "Inventory",
    employees: "Human Resources",
    payroll: "Human Resources",
    shifts: "Human Resources",
    timesheets: "Human Resources",
    "hr-attendance": "Human Resources",
    "hr-leaves": "Human Resources",
    "hr-performance": "Human Resources",
    analytics: "Analytics",
    reports: "Reports",
    settings: "Settings",
    admin: "Administration",
    auth: "Authentication",
    delivery: "Delivery",
    "delivery-platforms": "Delivery",
    menu: "Restaurant Operations",
    orders: "Restaurant Operations",
    "restaurant-tables": "Restaurant Operations",
    quotations: "Restaurant Operations",
    invoices: "Invoicing",
    "sales-returns": "Restaurant Operations",
    customers: "Customers",
    config: "Configuration",
    branches: "Configuration",
    units: "Configuration",
    healthz: "System",
  };
  return labels[firstSegment] ??
    firstSegment.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function collectApiEndpoints(router: IRouter): ApiEndpoint[] {
  const endpoints = new Map<string, ApiEndpoint>();
  const visit = (layers: RouteLayer[], parentPath = "") => {
    for (const layer of layers) {
      if (layer.route) {
        const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        const methods = Object.entries(layer.route.methods ?? {})
          .filter(([, enabled]) => enabled)
          .map(([method]) => method.toUpperCase())
          .sort();
        for (const routePath of routePaths) {
          if (typeof routePath !== "string") continue;
          const path = joinPaths(parentPath, routePath);
          if (path === "/doc" || path.startsWith("/doc/") ||
              path === "/docs" || path.startsWith("/docs/")) continue;
          for (const method of methods) {
            endpoints.set(`${method} ${path}`, { method, path, group: endpointGroup(path) });
          }
        }
      } else if (layer.handle?.stack) {
        visit(layer.handle.stack, parentPath);
      }
    }
  };

  visit((router as unknown as { stack: RouteLayer[] }).stack ?? []);
  return [...endpoints.values()].sort((left, right) =>
    left.group.localeCompare(right.group) ||
    left.path.localeCompare(right.path) ||
    left.method.localeCompare(right.method),
  );
}
