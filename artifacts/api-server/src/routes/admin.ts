import { Router } from "express";
import { pool } from "@workspace/db";
import { hashPassword } from "../lib/password";
import { DEFAULT_STAFF_CREDENTIALS } from "../lib/staff-credentials";
import { RESTAURANT_OUTLETS } from "../lib/outlets";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const normalizeModuleAccess = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.filter((path): path is string => typeof path === "string" && path.startsWith("/")))];
};
const serializeJsonArray = (value: string[] | null) => value === null ? null : JSON.stringify(value);

const ROLE_MODULE_PATHS: Record<string, string[]> = {
  pos: [
    "/pos-terminal", "/tables", "/invoicing/invoices", "/invoicing/quotations",
    "/invoicing/sales-returns", "/invoicing/back-office-invoice", "/qr-ordering", "/kds",
  ],
  menu: ["/pos"],
  inventory: [
    "/inventory/recipes", "/inventory", "/warehouse", "/inventory/stock-transfers",
    "/inventory/stock-adjustments", "/inventory/wastage", "/production/entries",
  ],
  procurement: [
    "/procurement/vendors", "/procurement/requests", "/procurement/orders",
    "/procurement/purchase-entry", "/procurement/receiving", "/procurement/receiving-return",
    "/procurement/vendor-payments", "/procurement/purchase-returns", "/procurement/supplier-activity",
    "/procurement/all-vendors",
    "/procurement/reports/payable", "/procurement/reports/receipts", "/procurement/reports/orders",
    "/procurement/reports/suppliers",
  ],
  finance: [
    "/finance/chart-of-accounts", "/finance/general-ledger", "/finance/journal-entries",
    "/finance/journal-register", "/finance/trial-balance", "/finance/pnl",
    "/finance/balance-sheet", "/finance/payable", "/finance/receivable",
    "/finance/cash-bank-ledger", "/finance/expenses", "/finance/cashier-adjustment",
    "/finance/revenue", "/finance/bank", "/finance/vat", "/finance/cash-closing",
    "/finance/petty-cash", "/finance/fixed-assets",
  ],
  analytics: [
    "/analytics/sales", "/analytics/revenue", "/analytics/performance",
    "/analytics/product-mix", "/analytics/inventory", "/analytics/executive",
  ],
  hr: [
    "/hr/employees", "/hr/attendance", "/hr/timesheets", "/hr/shifts",
    "/hr/leaves", "/hr/payroll", "/hr/performance",
  ],
  delivery: [
    "/delivery/settings", "/delivery/talabat", "/delivery/jahez",
    "/delivery/orders", "/delivery/menu-sync", "/delivery/analytics",
  ],
  crm: ["/crm/customers", "/crm/loyalty", "/crm/membership", "/crm/feedback"],
  admin: ["/admin/approvals", "/admin/users", "/admin/roles", "/admin/logs", "/admin/settings"],
  reports: [
    "/reports/inventory-ledger", "/reports/stock-valuation", "/reports/sales",
    "/reports/procurement", "/reports/hr", "/reports/financial",
  ],
  settings: [
    "/settings/company-branches", "/settings/restaurant", "/settings/payments",
    "/settings/tax", "/settings/notifications",
  ],
  executiveDashboard: ["/dashboard"],
};

const ROLE_PERMISSION_KEYS = Object.keys(ROLE_MODULE_PATHS);
const ROLE_COLORS = new Set([
  "bg-purple-600",
  "bg-blue-600",
  "bg-green-600",
  "bg-yellow-600",
  "bg-pink-600",
  "bg-teal-600",
  "bg-orange-600",
  "bg-red-600",
  "bg-indigo-600",
  "bg-cyan-600",
]);
const SYSTEM_ROLE_NAMES = new Set([
  "Super Admin",
  "General Manager",
  "Branch Manager",
  "Accountant",
  "HR Manager",
  "Cashier",
  "Kitchen Staff",
  "Delivery Staff",
]);

const normalizeRolePermissions = (value: unknown): Record<string, boolean> => {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries(ROLE_PERMISSION_KEYS.map((key) => [key, input[key] === true]));
};
const seedDemoActivityLogs = false;

const moduleAccessFromRolePermissions = (permissions: Record<string, boolean>) =>
  Object.entries(ROLE_MODULE_PATHS)
    .filter(([permission]) => permissions[permission])
    .flatMap(([, paths]) => paths);

/* ─── TABLE SETUP ─── */
export async function ensureAdminTables() {
  if (process.env.NODE_ENV === "production") return;

  await q(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      department TEXT DEFAULT '',
      branch TEXT DEFAULT 'All Branches',
      status TEXT DEFAULT 'Active',
      last_login TIMESTAMPTZ,
      avatar TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await q(`ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS username TEXT`);
  await q(`ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS password_hash TEXT`);
  await q(`ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS outlet_access JSONB`);
  await q(`ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS module_access JSONB`);
  await q(`ALTER TABLE admin_users ALTER COLUMN email DROP NOT NULL`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS admin_users_username_key ON admin_users (LOWER(username))`);
  await q(`
    CREATE TABLE IF NOT EXISTS admin_roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      permissions JSONB DEFAULT '{}',
      user_count INTEGER DEFAULT 0,
      color TEXT DEFAULT 'bg-blue-500',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await q(`
    CREATE TABLE IF NOT EXISTS admin_activity_logs (
      id TEXT PRIMARY KEY,
      user_name TEXT NOT NULL,
      user_role TEXT DEFAULT '',
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      description TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      status TEXT DEFAULT 'Success',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await q(`
    CREATE TABLE IF NOT EXISTS admin_system_settings (
      id TEXT PRIMARY KEY DEFAULT 'main',
      general JSONB DEFAULT '{}',
      pos JSONB DEFAULT '{}',
      notifications JSONB DEFAULT '{}',
      security JSONB DEFAULT '{}',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  /* ─── SEED USERS ─── */
  const { rows: uc } = await q(`SELECT COUNT(*) FROM admin_users`);
  if (Number(uc[0].count) === 0) {
    const users = [
      { id:"usr-001", name:"Ahmed K. Al-Rashidi",   email:"ahmed.k@alzain-group.bh",    role:"Super Admin",      dept:"Executive",    branch:"All Branches", status:"Active",   phone:"+973-3901-0001", last:"2026-08-11T08:30:00+03:00" },
      { id:"usr-002", name:"Elena Rodriguez",        email:"elena.r@alzain-group.bh",    role:"General Manager",  dept:"Management",   branch:"All Branches", status:"Active",   phone:"+973-3901-0002", last:"2026-08-11T08:45:00+03:00" },
      { id:"usr-003", name:"Mohammed Al-Hassan",     email:"m.hassan@alzain-group.bh",   role:"Branch Manager",   dept:"Operations",   branch:"Restaurant 1", status:"Active",   phone:"+973-3901-0003", last:"2026-08-11T09:00:00+03:00" },
      { id:"usr-004", name:"Fatima Al-Dosari",       email:"fatima.d@alzain-group.bh",   role:"Branch Manager",   dept:"Operations",   branch:"Restaurant 2", status:"Active",   phone:"+973-3901-0004", last:"2026-08-10T17:20:00+03:00" },
      { id:"usr-005", name:"Khalid Al-Zain",         email:"khalid.z@alzain-group.bh",   role:"Branch Manager",   dept:"Operations",   branch:"Restaurant 3", status:"Active",   phone:"+973-3901-0005", last:"2026-08-11T07:55:00+03:00" },
      { id:"usr-006", name:"Layla Mahmoud",           email:"layla.m@alzain-group.bh",    role:"Accountant",       dept:"Finance",      branch:"All Branches", status:"Active",   phone:"+973-3901-0006", last:"2026-08-11T09:15:00+03:00" },
      { id:"usr-007", name:"Omar Abdulrahman",        email:"omar.a@alzain-group.bh",     role:"HR Manager",       dept:"Human Resources", branch:"All Branches", status:"Active", phone:"+973-3901-0007", last:"2026-08-10T16:40:00+03:00" },
      { id:"usr-008", name:"Sarah Al-Khalifa",        email:"sarah.k@alzain-group.bh",    role:"Cashier",          dept:"Operations",   branch:"Restaurant 1", status:"Active",   phone:"+973-3901-0008", last:"2026-08-11T08:05:00+03:00" },
      { id:"usr-009", name:"Yusuf Al-Musawi",         email:"yusuf.m@alzain-group.bh",    role:"Cashier",          dept:"Operations",   branch:"Restaurant 2", status:"Active",   phone:"+973-3901-0009", last:"2026-08-09T21:00:00+03:00" },
      { id:"usr-010", name:"Noura Al-Buainain",       email:"noura.b@alzain-group.bh",    role:"Kitchen Staff",    dept:"Kitchen",      branch:"Restaurant 1", status:"Active",   phone:"+973-3901-0010", last:"2026-08-11T07:30:00+03:00" },
      { id:"usr-011", name:"Tariq Al-Madani",         email:"tariq.m@alzain-group.bh",    role:"Delivery Staff",   dept:"Delivery",     branch:"Restaurant 2", status:"Inactive", phone:"+973-3901-0011", last:"2026-07-28T14:00:00+03:00" },
      { id:"usr-012", name:"Hessa Al-Najjar",         email:"hessa.n@alzain-group.bh",    role:"Cashier",          dept:"Operations",   branch:"Restaurant 3", status:"Active",   phone:"+973-3901-0012", last:"2026-08-11T10:00:00+03:00" },
    ];
    for (const u of users) {
      await q(
        `INSERT INTO admin_users (id,name,email,role,department,branch,status,phone,last_login) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [u.id,u.name,u.email,u.role,u.dept,u.branch,u.status,u.phone,u.last]
      );
    }
  }
  for (const credential of DEFAULT_STAFF_CREDENTIALS) {
    await q(
      `UPDATE admin_users
       SET username = CASE
           WHEN id = 'usr-001' AND username = 'ahmed.admin' THEN $1
           ELSE COALESCE(username, $1)
         END,
           password_hash = COALESCE(password_hash, $2)
       WHERE id = $3`,
      [credential.username, hashPassword(credential.password), credential.id],
    );
  }

  /* ─── SEED ROLES ─── */
  const { rows: rc } = await q(`SELECT COUNT(*) FROM admin_roles`);
  if (Number(rc[0].count) === 0) {
    const allPerms = { pos:true, menu:true, inventory:true, finance:true, hr:true, crm:true, delivery:true, reports:true, analytics:true, procurement:true, admin:true, settings:true, executiveDashboard:true };
    const roles = [
      { id:"role-001", name:"Super Admin",      desc:"Full system access",                 color:"bg-purple-600", count:1,  perms: allPerms },
      { id:"role-002", name:"General Manager",  desc:"All operations, no system settings", color:"bg-blue-600",   count:1,  perms: { pos:true, menu:true, inventory:true, finance:true, hr:true, crm:true, delivery:true, reports:true, analytics:true, procurement:true, admin:true, settings:false } },
      { id:"role-003", name:"Branch Manager",   desc:"Branch-level operations management", color:"bg-green-600",  count:3,  perms: { pos:true, menu:true, inventory:true, finance:false, hr:true, crm:true, delivery:true, reports:true, analytics:false, procurement:true, admin:false, settings:false } },
      { id:"role-004", name:"Accountant",       desc:"Finance and reporting access",       color:"bg-yellow-600", count:1,  perms: { pos:false, menu:false, inventory:true, finance:true, hr:false, crm:false, delivery:false, reports:true, analytics:true, procurement:true, admin:false, settings:false } },
      { id:"role-005", name:"HR Manager",       desc:"Human resources management",         color:"bg-pink-600",   count:1,  perms: { pos:false, menu:false, inventory:false, finance:false, hr:true, crm:true, delivery:false, reports:false, analytics:false, procurement:false, admin:false, settings:false } },
      { id:"role-006", name:"Cashier",          desc:"POS and customer-facing operations", color:"bg-teal-600",   count:3,  perms: { pos:true, menu:false, inventory:false, finance:false, hr:false, crm:true, delivery:false, reports:false, analytics:false, procurement:false, admin:false, settings:false } },
      { id:"role-007", name:"Kitchen Staff",    desc:"Kitchen display and production",     color:"bg-orange-600", count:1,  perms: { pos:false, menu:false, inventory:true, finance:false, hr:false, crm:false, delivery:false, reports:false, analytics:false, procurement:false, admin:false, settings:false } },
      { id:"role-008", name:"Delivery Staff",   desc:"Delivery order management",          color:"bg-red-600",    count:1,  perms: { pos:false, menu:false, inventory:false, finance:false, hr:false, crm:false, delivery:true, reports:false, analytics:false, procurement:false, admin:false, settings:false } },
    ];
    for (const r of roles) {
      await q(
        `INSERT INTO admin_roles (id,name,description,permissions,user_count,color) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [r.id,r.name,r.desc,JSON.stringify(r.perms),r.count,r.color]
      );
    }
  }

  /* Existing staff accounts inherit their role's sidebar pages until a Super Admin customizes them. */
  const { rows: roleAccessRows } = await q(`SELECT name, permissions FROM admin_roles`);
  for (const role of roleAccessRows) {
    await q(
      `UPDATE admin_users SET module_access=$1 WHERE role=$2 AND module_access IS NULL`,
      [JSON.stringify(moduleAccessFromRolePermissions(role.permissions ?? {})), role.name],
    );
  }

  /* ─── SEED ACTIVITY LOGS ─── */
  const { rows: lc } = await q(`SELECT COUNT(*) FROM admin_activity_logs`);
  if (seedDemoActivityLogs && Number(lc[0].count) === 0) {
    const logs = [
      { id:"log-001", user:"Ahmed K. Al-Rashidi",   role:"Super Admin",     action:"Login",         module:"Auth",        desc:"Successful login from Chrome/Windows",         ip:"192.168.1.10", status:"Success", ts:"2026-08-11T08:30:00" },
      { id:"log-002", user:"Elena Rodriguez",         role:"General Manager", action:"Login",         module:"Auth",        desc:"Successful login from Safari/macOS",            ip:"192.168.1.22", status:"Success", ts:"2026-08-11T08:45:00" },
      { id:"log-003", user:"Sarah Al-Khalifa",        role:"Cashier",         action:"Login",         module:"Auth",        desc:"Successful login from POS terminal",            ip:"192.168.1.31", status:"Success", ts:"2026-08-11T08:05:00" },
      { id:"log-004", user:"Sarah Al-Khalifa",        role:"Cashier",         action:"Create",        module:"POS",         desc:"New order #ORD-2480 — BD 45.50",               ip:"192.168.1.31", status:"Success", ts:"2026-08-11T08:22:00" },
      { id:"log-005", user:"Elena Rodriguez",         role:"General Manager", action:"Approve",       module:"Approvals",   desc:"Approved purchase request PRQ-2026-088",        ip:"192.168.1.22", status:"Success", ts:"2026-08-11T09:00:00" },
      { id:"log-006", user:"Mohammed Al-Hassan",      role:"Branch Manager",  action:"Update",        module:"Menu",        desc:"Updated price for Chicken Shawarma to BD 2.80", ip:"192.168.1.15", status:"Success", ts:"2026-08-11T09:10:00" },
      { id:"log-007", user:"Layla Mahmoud",           role:"Accountant",      action:"Create",        module:"Finance",     desc:"Journal entry JE-2026-0811 — BD 2,400",        ip:"192.168.1.40", status:"Success", ts:"2026-08-11T09:15:00" },
      { id:"log-008", user:"Ahmed K. Al-Rashidi",    role:"Super Admin",     action:"Update",        module:"Settings",    desc:"Updated company tax rate to 10%",               ip:"192.168.1.10", status:"Success", ts:"2026-08-11T09:30:00" },
      { id:"log-009", user:"Noura Al-Buainain",       role:"Kitchen Staff",   action:"Login",         module:"Auth",        desc:"Successful login from Kitchen Display",         ip:"192.168.1.50", status:"Success", ts:"2026-08-11T07:30:00" },
      { id:"log-010", user:"Unknown",                 role:"—",               action:"Login",         module:"Auth",        desc:"Failed login attempt for admin@example.com",    ip:"41.33.12.88",  status:"Failed",  ts:"2026-08-11T09:45:00" },
      { id:"log-011", user:"Omar Abdulrahman",        role:"HR Manager",      action:"Create",        module:"HR",          desc:"New attendance record for EMP-007",             ip:"192.168.1.28", status:"Success", ts:"2026-08-10T16:40:00" },
      { id:"log-012", user:"Fatima Al-Dosari",        role:"Branch Manager",  action:"Approve",       module:"HR",          desc:"Approved leave request for James Kim",          ip:"192.168.1.18", status:"Success", ts:"2026-08-10T17:20:00" },
      { id:"log-013", user:"Yusuf Al-Musawi",         role:"Cashier",         action:"Create",        module:"POS",         desc:"New order #ORD-2474 — BD 31.00",               ip:"192.168.1.35", status:"Success", ts:"2026-08-09T21:00:00" },
      { id:"log-014", user:"Elena Rodriguez",         role:"General Manager", action:"Export",        module:"Analytics",   desc:"Exported executive sales report — Aug 2026",   ip:"192.168.1.22", status:"Success", ts:"2026-08-10T11:00:00" },
      { id:"log-015", user:"Khalid Al-Zain",          role:"Branch Manager",  action:"Login",         module:"Auth",        desc:"Successful login from Firefox/Windows",         ip:"192.168.1.20", status:"Success", ts:"2026-08-11T07:55:00" },
      { id:"log-016", user:"Ahmed K. Al-Rashidi",    role:"Super Admin",     action:"Create",        module:"Admin",       desc:"Added new user hessa.n@alzain-group.bh",        ip:"192.168.1.10", status:"Success", ts:"2026-08-09T10:00:00" },
      { id:"log-017", user:"Layla Mahmoud",           role:"Accountant",      action:"Update",        module:"Finance",     desc:"Bank reconciliation submitted for July 2026",   ip:"192.168.1.40", status:"Success", ts:"2026-08-09T14:30:00" },
      { id:"log-018", user:"Sarah Al-Khalifa",        role:"Cashier",         action:"Refund",        module:"POS",         desc:"Order #ORD-2441 refund — BD 12.00",            ip:"192.168.1.31", status:"Success", ts:"2026-08-09T15:10:00" },
      { id:"log-019", user:"Mohammed Al-Hassan",      role:"Branch Manager",  action:"Reject",        module:"Procurement", desc:"Rejected vendor invoice INV-0088 — over budget",ip:"192.168.1.15", status:"Success", ts:"2026-08-08T11:45:00" },
      { id:"log-020", user:"Unknown",                 role:"—",               action:"Login",         module:"Auth",        desc:"Failed login attempt for omar.a@alzain-group.bh",ip:"212.44.19.3", status:"Failed",  ts:"2026-08-08T02:11:00" },
      { id:"log-021", user:"Omar Abdulrahman",        role:"HR Manager",      action:"Update",        module:"HR",          desc:"Updated performance review for EMP-006",        ip:"192.168.1.28", status:"Success", ts:"2026-08-08T10:20:00" },
      { id:"log-022", user:"Elena Rodriguez",         role:"General Manager", action:"Update",        module:"Settings",    desc:"Updated delivery webhook URL for Jahez",         ip:"192.168.1.22", status:"Success", ts:"2026-08-07T16:00:00" },
      { id:"log-023", user:"Hessa Al-Najjar",         role:"Cashier",         action:"Create",        module:"POS",         desc:"New order #ORD-2468 — BD 22.75",               ip:"192.168.1.38", status:"Success", ts:"2026-08-11T10:00:00" },
      { id:"log-024", user:"Khalid Al-Zain",          role:"Branch Manager",  action:"Create",        module:"Inventory",   desc:"Stock adjustment for Chicken Breast +50 kg",   ip:"192.168.1.20", status:"Success", ts:"2026-08-07T09:00:00" },
      { id:"log-025", user:"Layla Mahmoud",           role:"Accountant",      action:"Delete",        module:"Finance",     desc:"Deleted duplicate journal entry JE-2026-0799",  ip:"192.168.1.40", status:"Success", ts:"2026-08-06T13:00:00" },
      { id:"log-026", user:"Ahmed K. Al-Rashidi",    role:"Super Admin",     action:"Update",        module:"Admin",       desc:"Updated role permissions for Branch Manager",    ip:"192.168.1.10", status:"Success", ts:"2026-08-06T10:00:00" },
      { id:"log-027", user:"Fatima Al-Dosari",        role:"Branch Manager",  action:"Login",         module:"Auth",        desc:"Successful login from Chrome/Android",          ip:"192.168.1.18", status:"Success", ts:"2026-08-06T08:00:00" },
      { id:"log-028", user:"Sarah Al-Khalifa",        role:"Cashier",         action:"Logout",        module:"Auth",        desc:"Session ended after shift",                     ip:"192.168.1.31", status:"Success", ts:"2026-08-05T22:00:00" },
      { id:"log-029", user:"Omar Abdulrahman",        role:"HR Manager",      action:"Export",        module:"HR",          desc:"Exported payroll report for July 2026",         ip:"192.168.1.28", status:"Success", ts:"2026-08-05T12:00:00" },
      { id:"log-030", user:"Mohammed Al-Hassan",      role:"Branch Manager",  action:"Update",        module:"Inventory",   desc:"Updated minimum stock level for Rice (10 kg)",  ip:"192.168.1.15", status:"Success", ts:"2026-08-04T11:00:00" },
    ];
    for (const l of logs) {
      await q(
        `INSERT INTO admin_activity_logs (id,user_name,user_role,action,module,description,ip_address,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [l.id,l.user,l.role,l.action,l.module,l.desc,l.ip,l.status,`${l.ts}+03:00`]
      );
    }
  }

  /* ─── SEED SYSTEM SETTINGS ─── */
  const { rows: sc } = await q(`SELECT COUNT(*) FROM admin_system_settings`);
  if (Number(sc[0].count) === 0) {
    await q(
      `INSERT INTO admin_system_settings (id,general,pos,notifications,security) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      ["main",
        JSON.stringify({ restaurantName:"Mohammed Noor Bukhari Restaurant", legalName:"Al-Zain Group W.L.L", timezone:"Asia/Bahrain", currency:"BHD", currencySymbol:"BD", language:"English", dateFormat:"DD/MM/YYYY", country:"Bahrain", address:"Building 22, Road 383, Block 318, Riffa, Bahrain", phone:"+973-1777-2200", email:"info@alzain-group.bh", taxNumber:"BH-VAT-20241001", crNumber:"CR-12345-2010", website:"www.alzain-group.bh" }),
        JSON.stringify({ receiptHeader:"Thank you for dining with us!", receiptFooter:"Visit us again soon — follow us @AlZainGroup", taxRate:10, serviceCharge:5, enableTips:true, tipOptions:[10,15,20], printReceipt:true, defaultTableSection:"Main Hall", orderTimeout:30, splitBillEnabled:true }),
        JSON.stringify({ emailAlerts:true, smsAlerts:false, lowStockAlert:true, lowStockThreshold:10, dailyReportEmail:true, reportEmailTime:"08:00", orderNotifications:true, approvalReminders:true, payrollReminders:true, maintenanceAlerts:false }),
        JSON.stringify({ sessionTimeout:60, maxLoginAttempts:5, lockoutDuration:15, passwordMinLength:8, requireMixedCase:true, requireSpecialChar:true, twoFactorEnabled:false, auditLogRetention:90, ipWhitelist:"", autoLogout:true })
      ]
    );
  }
}

/* ─── MAPPERS ─── */
const mapUser = (r: any) => ({
  id:r.id,
  name:r.name,
  username:r.username,
  email:r.email,
  role:r.role,
  department:r.department,
  branch:r.branch,
  outletAccess:Array.isArray(r.outlet_access) ? r.outlet_access : null,
  moduleAccess:Array.isArray(r.module_access) ? r.module_access : null,
  status:r.status,
  phone:r.phone,
  lastLogin:r.last_login,
  createdAt:r.created_at,
});
const mapRole = (r: any) => ({ id:r.id, name:r.name, description:r.description, permissions:r.permissions, userCount:r.user_count, color:r.color });
const mapLog  = (r: any) => ({ id:r.id, userName:r.user_name, userRole:r.user_role, action:r.action, module:r.module, description:r.description, ipAddress:r.ip_address, status:r.status, createdAt:r.created_at });

/* ─── USER ENDPOINTS ─── */
router.get("/admin/users", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM admin_users ORDER BY created_at`);
    const stats = await q(`SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status='Active') as active, COUNT(*) FILTER (WHERE status='Inactive') as inactive FROM admin_users`);
    res.json({ users: rows.map(mapUser), stats: stats.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/admin/users", async (req, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name ?? "").trim();
    const username = String(b.username ?? "").trim().toLowerCase();
    const password = String(b.password ?? "");
    const email = String(b.email ?? "").trim() || null;
    if (!name || !username || !password) return res.status(400).json({ error:"Name, username, and password are required." });
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(username)) return res.status(400).json({ error:"Username may use lowercase letters, numbers, dots, underscores, and hyphens." });
    if (password.length < 8 || password.length > 128) return res.status(400).json({ error:"Password must be between 8 and 128 characters." });
    const id = `usr-${Date.now()}`;
    const outletAccess = Array.isArray(b.outletAccess)
      ? b.outletAccess.filter((outlet: unknown): outlet is string => typeof outlet === "string" && RESTAURANT_OUTLETS.includes(outlet as any))
      : null;
    const moduleAccess = normalizeModuleAccess(b.moduleAccess);
    const branch = outletAccess === null
      ? (b.branch || "All Branches")
      : outletAccess.length === RESTAURANT_OUTLETS.length
        ? "All Branches"
        : outletAccess.length === 1
          ? outletAccess[0]
          : outletAccess.length > 1 ? "Multiple Outlets" : "No Outlet Access";
    const { rows } = await q(
      `INSERT INTO admin_users (id,name,email,username,password_hash,role,department,branch,status,phone,outlet_access,module_access) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [id,name,email,username,hashPassword(password),b.role,b.department||"",branch,b.status||"Active",b.phone||"",serializeJsonArray(outletAccess),serializeJsonArray(moduleAccess)]
    );
    return res.status(201).json(mapUser(rows[0]));
  } catch (e: any) {
    if (e?.code === "23505") return res.status(409).json({ error:"Username or email already exists." });
    return res.status(500).json({ error: e.message });
  }
});

router.patch("/admin/users/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const { rows } = await q(`UPDATE admin_users SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *`, [status, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    return res.json(mapUser(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/admin/users/:id", async (req, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name ?? "").trim();
    const username = String(b.username ?? "").trim().toLowerCase();
    const password = String(b.password ?? "");
    if (!name || !username) return res.status(400).json({ error:"Name and username are required." });
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(username)) return res.status(400).json({ error:"Username may use lowercase letters, numbers, dots, underscores, and hyphens." });
    if (password && (password.length < 8 || password.length > 128)) return res.status(400).json({ error:"Password must be between 8 and 128 characters." });
    const existing = await q(`SELECT outlet_access FROM admin_users WHERE id=$1`, [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: "User not found" });
    const existingOutlets: string[] = Array.isArray(existing.rows[0].outlet_access) ? existing.rows[0].outlet_access : [];
    const outletAccess = Array.isArray(b.outletAccess)
      ? b.outletAccess.filter((outlet: unknown): outlet is string =>
          typeof outlet === "string" && (RESTAURANT_OUTLETS.includes(outlet as any) || existingOutlets.includes(outlet)))
      : null;
    const branch = outletAccess === null
      ? (b.branch || "All Branches")
      : RESTAURANT_OUTLETS.every(outlet => outletAccess.includes(outlet))
        ? "All Branches"
        : outletAccess.length === 1
          ? outletAccess[0]
          : outletAccess.length > 1 ? "Multiple Outlets" : "No Outlet Access";
    const updates = ["name=$1", "username=$2", "role=$3", "department=$4", "branch=$5", "status=$6", "phone=$7", "outlet_access=$8"];
    const params: any[] = [name,username,b.role,b.department||"",branch,b.status||"Active",b.phone||"",serializeJsonArray(outletAccess)];
    if (Object.prototype.hasOwnProperty.call(b, "email")) {
      updates.push(`email=$${params.length + 1}`);
      params.push(String(b.email ?? "").trim() || null);
    }
    if (Object.prototype.hasOwnProperty.call(b, "moduleAccess")) {
      updates.push(`module_access=$${params.length + 1}`);
      params.push(serializeJsonArray(normalizeModuleAccess(b.moduleAccess)));
    }
    if (password) {
      updates.push(`password_hash=$${params.length + 1}`);
      params.push(hashPassword(password));
    }
    params.push(req.params.id);
    const { rows } = await q(
      `UPDATE admin_users SET ${updates.join(",")},updated_at=NOW() WHERE id=$${params.length} RETURNING *`,
      params
    );
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapUser(rows[0]));
  } catch (e: any) {
    if (e?.code === "23505") return res.status(409).json({ error:"Username or email already exists." });
    return res.status(500).json({ error: e.message });
  }
});

/* ─── ROLES ENDPOINTS ─── */
router.post("/admin/roles", async (req, res) => {
  try {
    const body = req.body ?? {};
    const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
    const description = String(body.description ?? "").trim();
    const color = String(body.color ?? "bg-blue-600");

    if (!name) return res.status(400).json({ error: "Role name is required." });
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: "Role name must be between 2 and 80 characters." });
    }
    if (description.length > 240) {
      return res.status(400).json({ error: "Role description must be 240 characters or fewer." });
    }
    if (!ROLE_COLORS.has(color)) {
      return res.status(400).json({ error: "Please choose a valid role color." });
    }

    const duplicate = await q(`SELECT id FROM admin_roles WHERE LOWER(name) = LOWER($1) LIMIT 1`, [name]);
    if (duplicate.rows[0]) {
      return res.status(409).json({ error: "A role with this name already exists." });
    }

    const id = `role-${Date.now()}`;
    const permissions = normalizeRolePermissions(body.permissions);
    const { rows } = await q(
      `INSERT INTO admin_roles (id,name,description,permissions,user_count,color)
       VALUES ($1,$2,$3,$4,0,$5)
       RETURNING *`,
      [id, name, description, JSON.stringify(permissions), color],
    );
    return res.status(201).json(mapRole(rows[0]));
  } catch (e: any) {
    if (e?.code === "23505") return res.status(409).json({ error: "A role with this name already exists." });
    return res.status(500).json({ error: e.message });
  }
});

router.put("/admin/roles/:id", async (req, res) => {
  try {
    const body = req.body ?? {};
    const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
    const description = String(body.description ?? "").trim();
    const color = String(body.color ?? "bg-blue-600");
    if (!name) return res.status(400).json({ error: "Role name is required." });
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: "Role name must be between 2 and 80 characters." });
    }
    if (description.length > 240) {
      return res.status(400).json({ error: "Role description must be 240 characters or fewer." });
    }
    if (!ROLE_COLORS.has(color)) {
      return res.status(400).json({ error: "Please choose a valid role color." });
    }

    const existing = await q(`SELECT * FROM admin_roles WHERE id=$1 LIMIT 1`, [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: "Role not found." });
    const currentRole = existing.rows[0];
    const duplicate = await q(
      `SELECT id FROM admin_roles WHERE LOWER(name)=LOWER($1) AND id<>$2 LIMIT 1`,
      [name, req.params.id],
    );
    if (duplicate.rows[0]) return res.status(409).json({ error: "A role with this name already exists." });

    if (name !== currentRole.name) {
      const assigned = await q(`SELECT COUNT(*) FROM admin_users WHERE role=$1`, [currentRole.name]);
      if (Number(assigned.rows[0]?.count ?? 0) > 0) {
        return res.status(409).json({ error: "This role name cannot change while users are assigned to it." });
      }
    }

    const permissions = body.permissions === undefined
      ? currentRole.permissions
      : normalizeRolePermissions(body.permissions);
    const { rows } = await q(
      `UPDATE admin_roles
       SET name=$1,description=$2,color=$3,permissions=$4,updated_at=NOW()
       WHERE id=$5
       RETURNING *`,
      [name, description, color, JSON.stringify(permissions), req.params.id],
    );
    return res.json(mapRole(rows[0]));
  } catch (e: any) {
    if (e?.code === "23505") return res.status(409).json({ error: "A role with this name already exists." });
    return res.status(500).json({ error: e.message });
  }
});

router.delete("/admin/roles/:id", async (req, res) => {
  try {
    const existing = await q(`SELECT id,name FROM admin_roles WHERE id=$1 LIMIT 1`, [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: "Role not found." });
    const role = existing.rows[0];
    if (SYSTEM_ROLE_NAMES.has(role.name)) {
      return res.status(409).json({ error: "System roles cannot be deleted." });
    }

    const assigned = await q(`SELECT COUNT(*) FROM admin_users WHERE role=$1`, [role.name]);
    if (Number(assigned.rows[0]?.count ?? 0) > 0) {
      return res.status(409).json({ error: "This role cannot be deleted while users are assigned to it." });
    }

    await q(`DELETE FROM admin_roles WHERE id=$1`, [req.params.id]);
    return res.json({ id: req.params.id, deleted: true });
  } catch (e: any) {
    return res.status(500).json({ error: e.message });
  }
});

router.get("/admin/roles", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM admin_roles ORDER BY created_at`);
    res.json(rows.map(mapRole));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/admin/roles/:id/permissions", async (req, res) => {
  try {
    const permissions = normalizeRolePermissions(req.body?.permissions);
    const { rows } = await q(`UPDATE admin_roles SET permissions=$1,updated_at=NOW() WHERE id=$2 RETURNING *`, [JSON.stringify(permissions), req.params.id]);
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapRole(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── LOGS ENDPOINTS ─── */
router.get("/admin/logs", async (req, res) => {
  try {
    const { module, action, status, user } = req.query as Record<string,string>;
    const conds: string[] = []; const params: any[] = []; let idx = 1;
    if (module && module !== "all") { conds.push(`module=$${idx++}`); params.push(module); }
    if (action && action !== "all") { conds.push(`action=$${idx++}`); params.push(action); }
    if (status && status !== "all") { conds.push(`status=$${idx++}`); params.push(status); }
    if (user && user !== "all")   { conds.push(`user_name ILIKE $${idx++}`); params.push(`%${user}%`); }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const { rows } = await q(`SELECT * FROM admin_activity_logs ${where} ORDER BY created_at DESC LIMIT 100`, params);
    const stats = await q(`SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status='Success') as success, COUNT(*) FILTER (WHERE status='Failed') as failed FROM admin_activity_logs`);
    res.json({ logs: rows.map(mapLog), stats: stats.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/admin/logs", async (req, res) => {
  try {
    const b = req.body; const id = `log-${Date.now()}`;
    const { rows } = await q(
      `INSERT INTO admin_activity_logs (id,user_name,user_role,action,module,description,ip_address,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [id,b.userName||"System",b.userRole||"",b.action,b.module,b.description||"",b.ipAddress||"",b.status||"Success"]
    );
    res.status(201).json(mapLog(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── SYSTEM SETTINGS ENDPOINTS ─── */
router.get("/admin/settings", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM admin_system_settings WHERE id='main'`);
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    const r = rows[0];
    res.json({ general:r.general, pos:r.pos, notifications:r.notifications, security:r.security });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/admin/settings/:section", async (req, res) => {
  try {
    const { section } = req.params;
    const allowed = ["general","pos","notifications","security"];
    if (!allowed.includes(section)) return res.status(400).json({ error:"Invalid section" });
    const { rows } = await q(
      `UPDATE admin_system_settings SET ${section}=$1,updated_at=NOW() WHERE id='main' RETURNING *`,
      [JSON.stringify(req.body)]
    );
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    const r = rows[0];
    res.json({ general:r.general, pos:r.pos, notifications:r.notifications, security:r.security });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
