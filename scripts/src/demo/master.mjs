import assert from "node:assert/strict";
import { materials, dishes, itemId, openingDate, actor } from "./context.mjs";
export const protectedTables = [
  "admin_users", "admin_roles", "admin_system_settings", "admin_activity_logs",
  "notification_settings", "restaurant_config", "tax_settings", "payment_methods",
  "delivery_platforms", "inventory_category_settings", "inventory_unit_settings",
  "account_classifications", "crm_membership_plans",
];
// Explicit allowlist, children first. No CASCADE, no TRUNCATE, no schema recreation.
export const resetTables = [
  "sales_return_refunds", "sales_return_lines", "invoice_dispatch_lines", "invoice_dispatches", "invoice_lines",
  "order_payments", "order_items", "purchase_order_lines", "petty_cash_voucher_lines",
  "goods_receiving_returns", "purchase_returns", "inventory_transactions", "finance_posting_events",
  "approvals", "journal_entries", "bank_transactions", "sales_returns", "back_office_invoices", "invoices",
  "vendor_payments", "purchase_entries", "goods_receiving", "purchase_orders", "purchase_requests",
  "stock_transfers", "production_entries", "stock_adjustments", "wastage",
  "cash_closings", "cashier_adjustments", "petty_cash_vouchers", "expenses", "fixed_assets",
  "delivery_orders", "qr_order_requests", "orders", "product_mix_data", "quotations",
  "crm_loyalty_transactions", "crm_memberships", "crm_loyalty", "crm_feedback",
  "hr_attendance", "hr_leaves", "hr_performance", "timesheets", "payroll_entries", "shifts",
  "employees", "customers", "vendors", "recipes", "inventory_items", "delivery_menu_items",
  "menu_items", "menu_categories", "restaurant_tables",
];
const roles = {
  cashOnHand: ["Assets", "Cash on Hand"], bankLedger: ["Assets", "Bank"],
  pettyCash: ["Assets", "Petty Cash"], accountsReceivable: ["Assets", "Accounts Receivable"],
  inventoryAsset: ["Assets", "Inventory"], vatInputControl: ["Assets", "Input VAT"],
  interbranchReceivable: ["Assets", "Due from Branches"], interbranchPayable: ["Liabilities", "Due to Branches"],
  accountsPayable: ["Liabilities", "Accounts Payable"], grniClearing: ["Liabilities", "GRNI Clearing"],
  vatControl: ["Liabilities", "Output VAT"], salesRevenue: ["Revenue", "Food Sales"],
  serviceChargeRevenue: ["Revenue", "Service Charges"], costOfSales: ["Cost of Goods Sold", "Food Cost"],
  payrollExpense: ["Expenses", "Payroll"], operatingExpense: ["Expenses", "Operating Expenses"],
  inventoryAdjustmentLoss: ["Other Expenses", "Stock Loss"], inventoryAdjustmentGain: ["Other Income", "Stock Gain"],
  openingBalanceEquity: ["Equity", "Demo Opening Capital"],
};
export async function buildMaster(ctx) {
  const { client, insert } = ctx;
  ctx.branches = (await client.query("SELECT id,name,type FROM branches ORDER BY code")).rows;
  assert.equal(ctx.branches.filter(b => b.type === "Restaurant").length, 8);
  ctx.restaurants = ctx.branches.filter(b => b.type === "Restaurant");
  ctx.warehouse = ctx.branches.find(b => b.type === "Warehouse");
  ctx.office = ctx.branches.find(b => b.type === "Head Office");
  assert(ctx.warehouse && ctx.office && ctx.branches.length === 10);
  // Activate the eighth pre-existing restaurant for the demo; names and staff grants remain unchanged.
  await client.query("UPDATE branches SET status='Active'");
  await client.query("UPDATE accounts SET balance=0");
  await client.query("UPDATE bank_accounts SET opening_balance=0,current_balance=0");
  const mappingRow = (await client.query("SELECT value FROM company_settings WHERE key='finance_account_mappings'")).rows[0];
  assert(mappingRow, "Finance mappings must already exist.");
  const stored = JSON.parse(mappingRow.value);
  const accounts = (await client.query("SELECT * FROM accounts")).rows;
  const mappings = structuredClone(stored);
  mappings.branchMappings ??= {};
  for (const branch of ctx.branches) {
    const map = { ...(mappings.branchMappings[branch.name] ?? {}) };
    for (const [role, [type, name]] of Object.entries(roles)) {
      let account = accounts.find(a => a.id === map[role] && a.branch === branch.name && a.type === type &&
        a.status === "Active" && !a.is_group_account && !accounts.some(c => c.parent_id === a.id));
      if (!account) {
        account = await insert("accounts", { id: `DEMO-ACC-${branch.id}-${role}`, code: `DEMO-${branch.id}-${role}`,
          name: `DEMO ${name}`, type, branch: branch.name, created_by: actor.name,
          created_date: openingDate, balance: 0, status: "Active", is_group_account: false });
        accounts.push(account);
      }
      map[role] = account.id;
    }
    const bank = await insert("bank_accounts", { id: `DEMO-BANK-${branch.id}`, code: `DEMO-BANK-${branch.id}`,
      name: `DEMO Operating Bank — ${branch.name}`, bank_name: "DEMO Bahrain Bank",
      account_number: "DEMO-NOT-A-REAL-ACCOUNT", branch: branch.name, opening_balance: 0, current_balance: 0 });
    ctx.bank[branch.id] = bank;
    map.bankAccounts = { ...(map.bankAccounts ?? {}), [bank.id]: map.bankLedger };
    map.paymentMethodAccounts = { ...(map.paymentMethodAccounts ?? {}),
      "pm-1": map.cashOnHand, "pm-2": map.bankLedger, "pm-3": map.bankLedger, "pm-4": map.bankLedger, "pm-5": map.accountsReceivable };
    map.expenseCategoryAccounts = { ...(map.expenseCategoryAccounts ?? {}),
      Rent: map.operatingExpense, Utilities: map.operatingExpense, Maintenance: map.operatingExpense, Fuel: map.operatingExpense };
    map.purchaseCategoryAccounts = { ...(map.purchaseCategoryAccounts ?? {}), "Raw Materials": map.inventoryAsset };
    mappings.branchMappings[branch.name] = map;
    ctx.maps[branch.id] = map;
    if (branch.type !== "Head Office") {
      for (const material of materials) await insert("inventory_items", {
        id: itemId(branch, material.key), item: material.name, category: material.category,
        current_stock: "0", min_stock: material.key === "pack" ? "10" : "5", unit: material.unit,
        location: branch.name, status: "Critical", unit_cost: material.cost,
      });
    }
    // Demo staff are distinct from preserved authentication users.
    for (const [i, title] of ["Cashier", "Chef", "Supervisor"].entries()) {
      await insert("employees", { id: `DEMO-EMP-${branch.id}-${i}`, emp_id: `DEMO-${branch.id}-${i}`,
        full_name: `DEMO ${title} ${branch.name}`, cpr_number: "DEMO-NOT-A-REAL-CPR",
        nationality: "Demo", department: branch.type === "Head Office" ? "Administration" : "Operations",
        branch: branch.name, job_title: `DEMO ${title}`, date_of_joining: "2025-09-01",
        basic_salary: [450, 700, 850][i], status: "Active" });
    }
    if (branch.type === "Restaurant") for (let number = 1; number <= 8; number++) await insert("restaurant_tables", {
      id: `DEMO-TABLE-${branch.id}-${number}`, number: String(number), zone: "DEMO Dining",
      location: branch.name, capacity: number <= 4 ? 4 : 6, status: "Available",
    });
  }
  // Keep unrelated configuration, replacing only the demo's explicit accounting bindings.
  await client.query("UPDATE company_settings SET value=$1 WHERE key='finance_account_mappings'", [JSON.stringify(mappings)]);
  await client.query(`INSERT INTO company_settings(key,value) VALUES ('demo_dataset',$1)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`, [JSON.stringify({
    label: "DEMO DATA — NOT REAL BUSINESS PERFORMANCE", from: "2025-10-01", to: "2026-10-27",
    includeSyntheticPayroll: true, administratorOptIn: "Explicit development reset approval",
  })]);
  const category = await insert("menu_categories", { name: "DEMO Food", sort_order: 0 });
  for (const dish of dishes) {
    await insert("menu_items", { id: `DEMO-MENU-${dish.key}`, category_id: category.id,
      category_name: "Food", name: dish.name, price: dish.price, available: true });
    await insert("recipes", { name: `${dish.name} recipe`, menu_item: dish.name, yield_portions: 1,
      selling_price: dish.price, ingredients: Object.entries(dish.ingredients).map(([key, quantity]) => {
        const material = materials.find(m => m.key === key);
        return { name: material.name, quantity, unit: material.unit, unitCost: material.cost, cost: quantity * material.cost };
      }) });
  }
  for (const [key, ingredients] of [["base", { rice: 1, oil: .1, spice: .025 }],
    ["pack", { chicken: .2, base: .3, spice: .005 }]]) {
    const product = materials.find(m => m.key === key);
    await insert("recipes", { name: `${product.name} BOM`, menu_item: product.name,
      yield_portions: 1, selling_price: key === "pack" ? 5 : 0,
      ingredients: Object.entries(ingredients).map(([key, quantity]) => {
        const m = materials.find(m => m.key === key);
        return { name: m.name, quantity, unit: m.unit, unitCost: m.cost, cost: quantity * m.cost };
      }) });
  }
  ctx.vendors = [];
  for (const [i, material] of materials.slice(0, 4).entries()) ctx.vendors.push(await insert("vendors", {
    id: `DEMO-VENDOR-${i}`, name: `DEMO ${material.key.toUpperCase()} Supplier`, contact_person: "DEMO supplier contact",
    phone: "DEMO", email: `supplier${i}@example.invalid`, category: material.category, payment_terms: "Net 30",
    credit_limit: 100000, status: "Active",
  }));
  for (const branch of ctx.restaurants) await insert("customers", {
    id: `DEMO-CUSTOMER-${branch.id}`, type: "Corporate", name: `DEMO Catering Client ${branch.name}`,
    phone: "DEMO", email: `client${branch.id}@example.invalid`, billing_address: "DEMO Bahrain", status: "Active",
  });
  await insert("shifts", { id: "DEMO-SHIFT-DAY", name: "DEMO Day Shift", start_time: "08:00",
    end_time: "16:00", assigned_employees: ctx.branches.flatMap(b => [0, 1, 2].map(i => `DEMO-EMP-${b.id}-${i}`)) });
}
