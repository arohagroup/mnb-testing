import { Router, type IRouter } from "express";
import type { RequestHandler } from "express";
import { hasModulePermission, type StaffPrincipal } from "../middlewares/authorization";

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
    "inventory/units": "Inventory",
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
    "auth": "Authentication",
    "delivery": "Delivery",
    "delivery-platforms": "Delivery",
    "menu": "Restaurant Operations",
    orders: "Restaurant Operations",
    "restaurant-tables": "Restaurant Operations",
    quotations: "Restaurant Operations",
    invoices: "Invoicing",
    "sales-returns": "Restaurant Operations",
    customers: "Customers",
    config: "Configuration",
    branches: "Configuration",
    units: "Configuration",
    "healthz": "System",
  };
  return labels[firstSegment] ?? firstSegment.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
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
          if (path === "/docs" || path.startsWith("/docs/")) continue;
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

const requireAdmin: RequestHandler = (req, res, next) => {
  if (!hasModulePermission(req.staff as StaffPrincipal | undefined, "admin")) {
    res.status(403).json({ error: "API Explorer is available to administrators only." });
    return;
  }
  next();
};

const apiExplorerHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>API Explorer</title>
    <style>
      :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #17251f; background: #f5f7f5; }
      * { box-sizing: border-box; }
      body { margin: 0; }
      header { background: #10241d; color: white; padding: 22px clamp(18px, 4vw, 52px); }
      header h1 { margin: 0; font-size: 23px; }
      header p { margin: 7px 0 0; color: #bfd0c7; font-size: 13px; }
      main { max-width: 1480px; margin: auto; padding: 22px clamp(14px, 3vw, 40px) 48px; }
      .notice { border: 1px solid #e4c98e; background: #fff9e9; border-radius: 10px; color: #6e541d; padding: 12px 15px; font-size: 13px; line-height: 1.45; margin-bottom: 17px; }
      .layout { display: grid; grid-template-columns: minmax(280px, 410px) minmax(0, 1fr); gap: 18px; align-items: start; }
      .panel { background: white; border: 1px solid #dce5df; border-radius: 13px; box-shadow: 0 2px 8px #17332608; overflow: hidden; }
      .panel-head { padding: 15px 16px; border-bottom: 1px solid #e8eeea; }
      .panel-head h2 { font-size: 15px; margin: 0 0 10px; }
      input, textarea, button { font: inherit; }
      input { width: 100%; border: 1px solid #d7e0da; border-radius: 8px; padding: 9px 10px; outline: none; color: #17251f; background: white; }
      input:focus { border-color: #47856a; box-shadow: 0 0 0 3px #47856a20; }
      #endpoint-list { max-height: calc(100vh - 250px); overflow: auto; }
      .group-title { padding: 12px 14px 6px; font-size: 10px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; color: #75837b; background: #fafcfb; }
      .endpoint { width: 100%; border: 0; border-bottom: 1px solid #edf1ee; background: white; padding: 10px 12px; display: flex; align-items: center; gap: 9px; text-align: left; cursor: pointer; }
      .endpoint:hover, .endpoint.selected { background: #f1f7f3; }
      .method { min-width: 54px; text-align: center; border-radius: 5px; padding: 4px 5px; font-size: 9px; font-weight: 800; letter-spacing: .04em; }
      .GET { color: #08784a; background: #e6f6ed; }
      .POST { color: #855b05; background: #fff3cf; }
      .PUT, .PATCH { color: #3b5fa6; background: #eaf0ff; }
      .DELETE { color: #a73636; background: #ffeded; }
      .path { min-width: 0; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #2d3c34; }
      .count { color: #718077; font-size: 11px; }
      #details { padding: 18px; }
      #empty { padding: 50px 20px; color: #77847c; text-align: center; font-size: 14px; }
      .detail-title { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
      .detail-title h2 { margin: 0; font-size: 16px; overflow-wrap: anywhere; }
      .field-label { display: block; margin: 13px 0 6px; font-size: 11px; font-weight: 750; color: #56665d; }
      .help { margin: 6px 0 0; font-size: 11px; line-height: 1.45; color: #78867e; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
      button.primary { border: 0; color: white; background: #1e6847; border-radius: 8px; padding: 9px 14px; font-size: 12px; font-weight: 700; cursor: pointer; }
      button.primary:hover { background: #17553a; }
      button:disabled { opacity: .45; cursor: not-allowed; }
      .result { margin-top: 18px; border: 1px solid #dce5df; border-radius: 9px; overflow: hidden; }
      .result-head { padding: 9px 12px; background: #f7faf8; border-bottom: 1px solid #e5ece7; display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; }
      pre { margin: 0; padding: 13px; max-height: 48vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: #fcfdfc; }
      .status-ok { color: #08784a; } .status-bad { color: #ad3434; }
      .disabled-note { border: 1px solid #e4c98e; background: #fff9e9; border-radius: 8px; padding: 12px; color: #6e541d; font-size: 12px; line-height: 1.5; }
      @media (max-width: 820px) { .layout { grid-template-columns: 1fr; } #endpoint-list { max-height: 40vh; } }
    </style>
  </head>
  <body>
    <header>
      <h1>Restaurant API Explorer</h1>
      <p>Browse registered API routes and inspect live responses using your signed-in account.</p>
    </header>
    <main>
      <div class="notice"><strong>Safe testing:</strong> GET requests can be run here. Create, update, and delete calls are listed but disabled to prevent accidental changes to active records. Your normal sign-in and module permissions still apply.</div>
      <div class="layout">
        <section class="panel">
          <div class="panel-head">
            <h2>API endpoints <span class="count" id="count"></span></h2>
            <input id="search" type="search" placeholder="Search method, path, or group…" aria-label="Search API endpoints">
          </div>
          <div id="endpoint-list" aria-live="polite"></div>
        </section>
        <section class="panel" id="details-panel">
          <div id="empty">Select an endpoint to see its method, path, and test a safe read request.</div>
          <div id="details" hidden></div>
        </section>
      </div>
    </main>
    <script>
      const list = document.getElementById("endpoint-list");
      const search = document.getElementById("search");
      const count = document.getElementById("count");
      const details = document.getElementById("details");
      const empty = document.getElementById("empty");
      let endpoints = [];
      let selectedKey = "";

      const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
      }[char]));
      const keyOf = (endpoint) => endpoint.method + " " + endpoint.path;

      function renderList() {
        const term = search.value.trim().toLowerCase();
        const filtered = endpoints.filter((endpoint) =>
          (endpoint.group + " " + endpoint.method + " " + endpoint.path).toLowerCase().includes(term)
        );
        count.textContent = "(" + filtered.length + ")";
        let currentGroup = "";
        list.innerHTML = filtered.map((endpoint) => {
          const heading = endpoint.group !== currentGroup
            ? (currentGroup = endpoint.group, '<div class="group-title">' + esc(currentGroup) + "</div>")
            : "";
          const key = keyOf(endpoint);
          return heading + '<button class="endpoint ' + (key === selectedKey ? "selected" : "") +
            '" type="button" data-key="' + esc(key) + '"><span class="method ' + esc(endpoint.method) +
            '">' + esc(endpoint.method) + '</span><span class="path">' + esc(endpoint.path) + "</span></button>";
        }).join("") || '<div class="group-title">No matching endpoints</div>';
      }

      function selectEndpoint(endpoint) {
        selectedKey = keyOf(endpoint);
        renderList();
        empty.hidden = true;
        details.hidden = false;
        const safe = endpoint.method === "GET";
        const requestPath = "/api" + endpoint.path;
        details.innerHTML =
          '<div class="detail-title"><span class="method ' + esc(endpoint.method) + '">' + esc(endpoint.method) +
          '</span><h2>' + esc(endpoint.path) + '</h2></div>' +
          '<p class="help">Group: ' + esc(endpoint.group) + '. Requests run against this preview using your current sign-in session. API-level access checks remain enabled.</p>' +
          (safe
            ? '<label class="field-label" for="request-url">Request URL</label><input id="request-url" value="' + esc(requestPath) +
              '" spellcheck="false"><p class="help">Replace any <code>:id</code> path segment with a real record ID. Add query filters in the URL when needed.</p>' +
              '<div class="actions"><button id="run-request" class="primary" type="button">Run GET request</button></div>' +
              '<div id="response-slot"></div>'
            : '<div class="disabled-note"><strong>Write request not run.</strong><br>This ' + esc(endpoint.method) +
              ' route may create, change, or delete business data. Request body details are not complete in the current API reference. Use an isolated test database before enabling write tests.</div>');

        const runButton = document.getElementById("run-request");
        if (runButton) runButton.addEventListener("click", runRequest);
      }

      async function runRequest() {
        const input = document.getElementById("request-url");
        const slot = document.getElementById("response-slot");
        let url;
        try {
          url = new URL(input.value, window.location.origin);
          if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
            throw new Error("Only same-origin /api/ URLs are allowed.");
          }
        } catch (error) {
          slot.innerHTML = '<div class="disabled-note">' + esc(error.message || "Enter a valid API URL.") + "</div>";
          return;
        }

        const button = document.getElementById("run-request");
        button.disabled = true;
        button.textContent = "Loading…";
        slot.innerHTML = "";
        const startedAt = performance.now();
        try {
          const response = await fetch(url, {
            method: "GET",
            credentials: "same-origin",
            headers: { "Accept": "application/json" },
          });
          const raw = await response.text();
          let body;
          try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
          const output = typeof body === "string" ? body : JSON.stringify(body, null, 2);
          const elapsed = Math.round(performance.now() - startedAt);
          slot.innerHTML = '<div class="result"><div class="result-head"><span>Response <span class="' +
            (response.ok ? "status-ok" : "status-bad") + '">' + response.status + " " +
            esc(response.statusText) + '</span></span><span>' + elapsed + ' ms · ' +
            esc(response.headers.get("content-type") || "unknown content type") +
            '</span></div><pre>' + esc(output ?? "No response body") + "</pre></div>";
        } catch (error) {
          slot.innerHTML = '<div class="disabled-note">' + esc(error.message || "Request failed.") + "</div>";
        } finally {
          button.disabled = false;
          button.textContent = "Run GET request";
        }
      }

      search.addEventListener("input", renderList);
      fetch("/api/docs/endpoints", { credentials: "same-origin", headers: { "Accept": "application/json" } })
        .then(async (response) => {
          if (!response.ok) throw new Error(response.status === 401 ? "Sign in to use the API Explorer." : "API endpoint list is unavailable (" + response.status + ").");
          return response.json();
        })
        .then((payload) => { endpoints = payload.endpoints || []; renderList(); })
        .catch((error) => {
          list.innerHTML = '<div class="group-title">' + esc(error.message) + "</div>";
        });
      list.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-key]");
        if (!button) return;
        const endpoint = endpoints.find((item) => keyOf(item) === button.dataset.key);
        if (endpoint) selectEndpoint(endpoint);
      });
    </script>
  </body>
</html>`;

export function createApiDocsRouter(getEndpoints: () => ApiEndpoint[]): IRouter {
  const router = Router();
  router.use(requireAdmin);
  router.get("/docs", (_req, res) => {
    res.type("html").send(apiExplorerHtml);
  });
  router.get("/docs/endpoints", (_req, res) => {
    res.json({ endpoints: getEndpoints() });
  });
  return router;
}
