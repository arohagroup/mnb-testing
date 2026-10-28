import assert from "node:assert/strict";
import { connect } from "./database.mjs";
import { loadEngine } from "./build-engine.mjs";

const START = "2026-08-28";
const END = "2026-10-28";
const STOCK_DATE = "2026-08-27";
const MARKER_LABEL = "DEMO DATA — NOT REAL BUSINESS PERFORMANCE";
const ACTOR = { id: "sample-data-system", name: "System" };
const locations = [
  { name: "Hoora", slug: "HOORA" },
  { name: "Muharraq", slug: "MUHARRAQ" },
  { name: "Juffair", slug: "JUFFAIR" },
  { name: "Isa Town", slug: "ISA-TOWN" },
  { name: "Zallaq", slug: "ZALLAQ" },
  { name: "Riffa", slug: "RIFFA" },
  { name: "Nuwaidrat", slug: "NUWAIDRAT" },
  { name: "Budaiya", slug: "BUDAIYA" },
];
const ingredients = [
  { key: "chicken", item: "Chicken Breast", unit: "kg", unitCost: 2, openingQty: 300, min: 10 },
  { key: "rice", item: "Basmati Rice", unit: "kg", unitCost: 1, openingQty: 110, min: 5 },
  { key: "oil", item: "Cooking Oil", unit: "l", unitCost: 2, openingQty: 40, min: 5 },
  { key: "spice", item: "Spice Blend", unit: "kg", unitCost: 4, openingQty: 30, min: 3 },
  { key: "fish", item: "Hammour Fish", unit: "kg", unitCost: 3.5, openingQty: 140, min: 5 },
];
const dishes = [
  { id: "MI-005", name: "Chicken Tikka", price: 4.5, ingredients: { chicken: 0.3, spice: 0.02, oil: 0.015 } },
  { id: "MI-011", name: "Biryani", price: 3.75, ingredients: { chicken: 0.25, rice: 0.2, oil: 0.03, spice: 0.015 } },
  { id: "MI-002", name: "Grilled Hammour", price: 6, ingredients: { fish: 0.25, oil: 0.02, spice: 0.01 } },
];
const safeTables = new Set([
  "accounts", "approvals", "branches", "cash_closings", "company_settings", "delivery_orders",
  "finance_posting_events", "inventory_items", "menu_items", "order_items",
  "order_payments", "orders", "product_mix_data", "recipes", "stock_adjustments",
]);
const money = value => Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
const dayName = date => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${date}T12:00:00Z`).getUTCDay()];
const itemId = (location, material) => `H26-INV-${location.slug}-${material.key}`;
const orderId = (date, location, slot) => `H26-POS-${date.replaceAll("-", "")}-${location.slug}-${slot + 1}`;
const orderNo = (date, location, slot) => `POS-ORD-${date.replaceAll("-", "")}-${location.slug}-${String(slot + 1).padStart(2, "0")}`;

async function insert(client, table, row) {
  assert(safeTables.has(table), `Table is not allowed: ${table}`);
  const columns = Object.keys(row);
  const values = Object.values(row);
  const result = await client.query(
    `INSERT INTO "${table}" (${columns.map(column => `"${column}"`).join(",")})
     VALUES (${columns.map((_, index) => `$${index + 1}`).join(",")}) RETURNING *`,
    values.map(value => value !== null && typeof value === "object" ? JSON.stringify(value) : value),
  );
  return result.rows[0];
}

function accountSpec(branch) {
  const prefix = `H26-${branch.slug}`;
  return [
    ["cashOnHand", `${prefix}-CASH`, `POS-${branch.slug}-CASH`, `Cash on Hand — ${branch.name}`, "Assets"],
    ["pettyCash", `${prefix}-PETTY`, `12000-${branch.slug}-PC`, `Petty Cash — ${branch.name}`, "Assets"],
    ["cardClearing", `${prefix}-CARD`, `POS-${branch.slug}-CARD`, `Card Settlement Clearing — ${branch.name}`, "Assets"],
    ["benefitClearing", `${prefix}-BENEFIT`, `POS-${branch.slug}-BENEFIT`, `Benefit Pay Clearing — ${branch.name}`, "Assets"],
    ["onlineClearing", `${prefix}-ONLINE`, `POS-${branch.slug}-ONLINE`, `Online Payment Clearing — ${branch.name}`, "Assets"],
    ["inventoryAsset", `${prefix}-STOCK`, `POS-${branch.slug}-STOCK`, `Ingredient Inventory — ${branch.name}`, "Assets"],
    ["accountsReceivable", `${prefix}-AR`, `12080-${branch.slug}`, `Accounts Receivable — ${branch.name}`, "Assets"],
    ["vatControl", `${prefix}-VAT`, `POS-${branch.slug}-VAT`, `Output VAT — ${branch.name}`, "Liabilities"],
    ["accountsPayable", `${prefix}-AP`, `13040-${branch.slug}`, `Accounts Payable — ${branch.name}`, "Liabilities"],
    ["salesRevenue", `${prefix}-SALES`, `POS-${branch.slug}-SALES`, `Sales Revenue — ${branch.name}`, "Revenue"],
    ["serviceChargeRevenue", `${prefix}-SERVICE`, `POS-${branch.slug}-SERVICE`, `Service-charge Revenue — ${branch.name}`, "Revenue"],
    ["costOfSales", `${prefix}-COGS`, `POS-${branch.slug}-COGS`, `Cost of Sales — ${branch.name}`, "Cost of Goods Sold"],
    ["openingBalanceEquity", `${prefix}-OBE`, `STKADJ-${branch.slug}-OBE`, `Opening Balance Equity — ${branch.name}`, "Equity"],
    ["inventoryAdjustmentGain", `${prefix}-GAIN`, `STKADJ-${branch.slug}-GAIN`, `Stock Adjustment Gain — ${branch.name}`, "Other Income"],
    ["inventoryAdjustmentLoss", `${prefix}-LOSS`, `STKADJ-${branch.slug}-LOSS`, `Stock Adjustment Loss — ${branch.name}`, "Other Expenses"],
  ];
}

const { client } = await connect();
try {
  const engine = await loadEngine();
  const existingMarker = await client.query("SELECT value FROM company_settings WHERE key='demo_dataset'");
  assert.equal(existingMarker.rowCount, 0, "A demo reporting marker already exists; refusing to overwrite it.");
  const existingSeedRows = await client.query("SELECT count(*)::int AS count FROM orders WHERE id LIKE 'H26-POS-%'");
  assert.equal(existingSeedRows.rows[0].count, 0, "History rows already exist; refusing to duplicate them.");

  const mappingResult = await client.query("SELECT value FROM company_settings WHERE key='finance_account_mappings'");
  assert.equal(mappingResult.rowCount, 1, "Finance account mappings must exist.");
  const mappings = JSON.parse(mappingResult.rows[0].value);
  mappings.branchMappings ??= {};
  const accounts = (await client.query("SELECT id,code,name,type,branch,status,is_group_account,parent_id FROM accounts")).rows;
  const accountsById = new Map(accounts.map(account => [String(account.id), account]));
  const methodRows = (await client.query(
    "SELECT id,name,type FROM payment_methods WHERE enabled AND type=ANY($1::text[]) ORDER BY id",
    [["cash", "card", "benefit", "online"]],
  )).rows;
  assert.equal(methodRows.length, 4, "Four enabled cash/card/Benefit/online methods are required.");
  const methodByType = new Map(methodRows.map(method => [method.type, method]));
  const taxSettings = await engine.loadTaxSettings(client);
  assert(taxSettings.vat.vatRegistered, "A registered VAT setup is required for this sample history.");

  // The seven existing branch mappings are preserved and validated. Budaiya is added
  // only because the user-confirmed location currently has no posting map.
  const budaiya = locations.find(location => location.name === "Budaiya");
  const existingBudaiyaBranch = await client.query(
    "SELECT id FROM branches WHERE lower(trim(name))=lower($1)",
    [budaiya.name],
  );
  assert.equal(existingBudaiyaBranch.rowCount, 0, "Budaiya already exists in the branch master.");
  const newAccounts = accountSpec(budaiya);
  const ids = newAccounts.map(([, id]) => id);
  const codes = newAccounts.map(([, , code]) => code);
  const collision = await client.query(
    "SELECT id,code FROM accounts WHERE id=ANY($1::text[]) OR code=ANY($2::text[])",
    [ids, codes],
  );
  assert.equal(collision.rowCount, 0, "Budaiya sample account identifiers already exist.");
  const budaiyaMap = {};
  for (const [role, id] of newAccounts) budaiyaMap[role] = id;
  budaiyaMap.paymentMethodAccounts = {
    [methodByType.get("cash").id]: budaiyaMap.cashOnHand,
    [methodByType.get("card").id]: budaiyaMap.cardClearing,
    [methodByType.get("benefit").id]: budaiyaMap.benefitClearing,
    [methodByType.get("online").id]: budaiyaMap.onlineClearing,
  };
  mappings.branchMappings.Budaiya = budaiyaMap;

  for (const location of locations.filter(location => location.name !== "Budaiya")) {
    const map = mappings.branchMappings[location.name];
    assert(map, `Missing finance map for ${location.name}.`);
    for (const role of ["cashOnHand", "inventoryAsset", "vatControl",
      "salesRevenue", "serviceChargeRevenue", "costOfSales", "openingBalanceEquity"]) {
      const account = accountsById.get(String(map[role]));
      assert(account && account.status === "Active" && !account.is_group_account,
        `${location.name} has no active posting account for ${role}.`);
      assert(account.branch === location.name, `${location.name} has a cross-branch mapping for ${role}.`);
    }
    for (const method of methodRows) {
      assert(map.paymentMethodAccounts?.[method.id], `${location.name} has no ${method.type} tender account.`);
    }
  }

  const menuIds = dishes.map(dish => dish.id);
  const menuRows = (await client.query(
    "SELECT id,name,price FROM menu_items WHERE id=ANY($1::text[])",
    [menuIds],
  )).rows;
  assert.equal(menuRows.length, dishes.length, "Required menu items are missing.");
  for (const dish of dishes) {
    const menu = menuRows.find(row => row.id === dish.id);
    assert.equal(Number(menu.price), dish.price, `Menu price changed for ${dish.name}; no history was added.`);
  }
  const recipeCheck = await client.query(
    "SELECT menu_item FROM recipes WHERE lower(trim(menu_item))=ANY($1::text[])",
    [dishes.map(dish => dish.name.toLowerCase())],
  );
  assert.equal(recipeCheck.rowCount, 0, "A sample recipe already exists for a selected menu item.");
  for (const location of locations) {
    const inv = await client.query(
      "SELECT item FROM inventory_items WHERE location=$1 AND item=ANY($2::text[])",
      [location.name, ingredients.map(item => item.item)],
    );
    assert.equal(inv.rowCount, 0, `Ingredient inventory already exists for ${location.name}.`);
  }
  if (process.argv.includes("--preflight-only")) {
    console.log("Preflight passed: development target, mappings, payment methods, tax, menus, recipes, and inventory are ready.");
    process.exit(0);
  }

  // Setup rows are written as balanced opening stock, not as manual account edits.
  await client.query("BEGIN");
  try {
    for (const [role, id, code, name, type] of newAccounts) {
      await insert(client, "accounts", {
        id, code, name, type, branch: budaiya.name, status: "Active",
        created_by: ACTOR.name, created_date: STOCK_DATE, balance: 0, is_group_account: false,
      });
    }
    await insert(client, "branches", {
      id: "branch-budaiya-restaurant", code: "BR-BUD-001", name: budaiya.name,
      type: "Restaurant", manager: "", address: "", contact: "", vat: "-", status: "Active",
    });
    for (const dish of dishes) {
      await insert(client, "recipes", {
        name: `Standard recipe — ${dish.name}`, menu_item: dish.name, yield_portions: 1,
        selling_price: dish.price,
        ingredients: Object.entries(dish.ingredients).map(([key, quantity]) => {
          const ingredient = ingredients.find(row => row.key === key);
          return { name: ingredient.item, quantity, unit: ingredient.unit,
            unitCost: ingredient.unitCost, cost: money(quantity * ingredient.unitCost) };
        }),
      });
    }
    for (const location of locations) {
      const map = location.name === "Budaiya" ? budaiyaMap : mappings.branchMappings[location.name];
      for (const ingredient of ingredients) {
        await insert(client, "inventory_items", {
          id: itemId(location, ingredient), item: ingredient.item, category: "Food Ingredients",
          current_stock: "0", min_stock: String(ingredient.min), unit: ingredient.unit,
          location: location.name, status: "Critical", unit_cost: ingredient.unitCost,
        });
      }
      const lines = ingredients.map(ingredient => ({
        itemId: itemId(location, ingredient), item: ingredient.item, unit: ingredient.unit,
        systemQty: 0, actualQty: ingredient.openingQty, unitCost: ingredient.unitCost,
        value: money(ingredient.openingQty * ingredient.unitCost),
      }));
      const totalValue = money(lines.reduce((sum, line) => sum + line.value, 0));
      const adjustment = await insert(client, "stock_adjustments", {
        no: `STK-OPEN-${location.slug}-20260827`, date: STOCK_DATE, branch: location.name,
        type: "Opening Stock", status: "Draft", reason: "Opening ingredient stock for sales period",
        lines,
      });
      await insert(client, "approvals", {
        id: `H26-APPROVAL-${location.slug}`, type: "stock adjustment",
        submitted_by: "Inventory Operations", submitted_by_id: "sample-data-system",
        date: STOCK_DATE, amount: totalValue, description: `Opening stock ${adjustment.no}`,
        status: "Approved", source_type: "stock_adjustment", source_id: String(adjustment.id),
        source_no: adjustment.no, source_path: "/warehouse/stock-adjustments",
        decided_by_id: "sample-data-system", decided_by: "System",
        decided_at: `${STOCK_DATE}T10:00:00Z`,
      });
      await client.query("UPDATE stock_adjustments SET status='Posted' WHERE id=$1", [adjustment.id]);
      const movement = await engine.postInventoryMovement(client, {
        sourceType: "stock_adjustment", sourceId: String(adjustment.id), eventType: "posted",
        branch: location.name, createdBy: ACTOR.name,
        lines: ingredients.map(ingredient => ({
          itemName: ingredient.item, inventoryItemId: itemId(location, ingredient),
          quantity: ingredient.openingQty, unit: ingredient.unit, unitCost: ingredient.unitCost,
        })),
      });
      assert(movement.every(row => row.status === "Posted"), `Opening stock review for ${location.name}.`);
      await client.query(
        "UPDATE inventory_transactions SET created_at=$1::date + interval '10 hours',updated_at=$1::date + interval '10 hours' WHERE source_type='stock_adjustment' AND source_id=$2",
        [STOCK_DATE, String(adjustment.id)],
      );
      const posting = await engine.createFinancePostingEvent(client, {
        sourceType: "stock_adjustment", sourceId: String(adjustment.id), eventType: "posted",
        date: STOCK_DATE, branch: location.name, description: `Opening stock — ${location.name}`,
        createdBy: ACTOR.name,
        sourcePayload: { inventoryValue: totalValue, lines, isDemo: true, dataset: "two-month-location-history" },
        lines: [
          { accountId: map.inventoryAsset, debit: totalValue, credit: 0 },
          { accountId: map.openingBalanceEquity, debit: 0, credit: totalValue },
        ],
      }, ACTOR);
      assert.equal(posting.status, "Posted", `Opening stock journal for ${location.name} did not post.`);
    }
    await client.query(
      "UPDATE company_settings SET value=$1 WHERE key='finance_account_mappings'",
      [JSON.stringify(mappings)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }

  const days = [];
  for (let date = new Date(`${START}T12:00:00Z`); date <= new Date(`${END}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + 1)) {
    days.push(date.toISOString().slice(0, 10));
  }
  let addedOrders = 0;
  for (const [dayIndex, date] of days.entries()) {
    const prefix = `H26-POS-${date.replaceAll("-", "")}-`;
  for (const [branchIndex, location] of locations.entries()) {
    const branchPrefix = `${prefix}${location.slug}-`;
    const existing = Number((await client.query(
      "SELECT count(*)::int AS count FROM orders WHERE id LIKE $1",
      [`${branchPrefix}%`],
    )).rows[0].count);
    if (existing === 4) continue;
    assert.equal(existing, 0, `Partial branch/day ${location.name} ${date} exists; refusing to duplicate it.`);
    await client.query("BEGIN");
    try {
        const cash = { cash: 0, card: 0, benefit: 0, online: 0 };
        const mix = new Map();
        for (let slot = 0; slot < 4; slot++) {
          const id = orderId(date, location, slot);
          const no = orderNo(date, location, slot);
          const orderType = slot < 2 ? "Dine-in" : slot === 2 ? "Takeaway" : "Delivery";
          const quantities = dishes.map((_, itemIndex) => 1 + ((dayIndex + branchIndex + slot + itemIndex) % 2));
          const tax = engine.calculatePosTax(taxSettings, {
            orderType, discountPercent: 0,
            items: dishes.map((dish, index) => ({
              itemId: dish.id, name: dish.name, category: "Food",
              quantity: quantities[index], unitPrice: dish.price,
            })),
          });
          tax.amount = tax.total;
          const method = methodRows[(slot + branchIndex + dayIndex) % methodRows.length];
          const tender = {
            paymentMethodId: method.id, methodType: method.type, methodName: method.name,
            amount: tax.total, tenderedAmount: tax.total, changeAmount: 0, reference: no,
          };
          const payload = { ...tax, branch: location.name, payments: [tender] };
          const proposal = await engine.buildPosOrderLines(client, payload);
          assert(proposal.lines, `${no}: ${proposal.reason}`);

          await insert(client, "orders", {
            id, order_no: no, date, day_of_week: dayName(date), location: location.name,
            table_no: slot < 2 ? `T${slot + 1}` : orderType, amount: tax.total, status: "Served",
            created_at: `${date}T${String(12 + slot * 2).padStart(2, "0")}:00:00`,
          });
          for (const item of tax.items) {
            await insert(client, "order_items", {
              id: `${id}-LINE-${item.itemId}`, order_id: id, item_name: item.name,
              quantity: item.quantity, unit_price: item.unitPrice,
            });
            const dish = dishes.find(row => row.id === item.itemId);
            const recipeCost = money(Object.entries(dish.ingredients).reduce((sum, [key, qty]) =>
              sum + qty * item.quantity * ingredients.find(row => row.key === key).unitCost, 0));
            const mixKey = `${dish.id}-${orderType}`;
            const current = mix.get(mixKey) ?? { dish, orderType, quantity: 0, cost: 0 };
            current.quantity += item.quantity;
            current.cost += recipeCost;
            mix.set(mixKey, current);
          }
          await insert(client, "order_payments", {
            id: `${id}-PAY`, order_id: id, payment_method_id: method.id,
            method_type: method.type, method_name: method.name, amount: tax.total,
            tendered_amount: tax.total, change_amount: 0, reference: no,
            created_at: `${date}T20:00:00Z`,
          });
          const sale = await engine.createFinancePostingEvent(client, {
            sourceType: "pos_order", sourceId: id, eventType: "served",
            date, branch: location.name, description: `POS sale ${no}`, createdBy: ACTOR.name,
            sourcePayload: { ...payload, isDemo: true, dataset: "two-month-location-history" },
            lines: proposal.lines,
          }, ACTOR);
          assert.equal(sale.status, "Posted", `${no}: ${sale.reason}`);
          const cost = await engine.postPosConsumption(client, {
            id, branch: location.name, date, items: tax.items, createdBy: ACTOR.name,
          });
          assert.equal(cost.status, "Posted", `${no} ingredient cost: ${cost.reason}`);
          await client.query(
            "UPDATE inventory_transactions SET created_at=$1::date + interval '18 hours',updated_at=$1::date + interval '18 hours' WHERE source_type='pos_order' AND source_id=$2",
            [date, id],
          );
          cash[method.type] += Number(tax.total);
          if (orderType === "Delivery" && dayIndex % 7 === 0) {
            await insert(client, "delivery_orders", {
              id: `${id}-DELIVERY`, platform: "Direct", order_number: no,
              customer_name: "Walk-in customer", customer_address: "",
              items: tax.items, subtotal: tax.subtotal, delivery_fee: 0,
              total: tax.total, status: "Delivered", branch: location.name,
              notes: `Fulfillment of ${no}; not a second sale.`,
              created_at: `${date}T18:00:00Z`,
            });
          }
        }
        for (const row of mix.values()) {
          const dishCost = money(Object.entries(row.dish.ingredients).reduce((sum, [key, qty]) =>
            sum + qty * ingredients.find(item => item.key === key).unitCost, 0));
          await insert(client, "product_mix_data", {
            id: `H26-MIX-${date.replaceAll("-", "")}-${location.slug}-${row.dish.id}-${row.orderType.replaceAll(" ", "")}`,
            name: row.dish.name, category: "Food", branch: location.name, qty_sold: row.quantity,
            selling_price: row.dish.price, recipe_cost: dishCost,
            shift: "Day Shift", channel: row.orderType, platform: row.orderType === "Delivery" ? "Direct" : null,
          });
        }
        await insert(client, "cash_closings", {
          id: `H26-CLOSE-${date.replaceAll("-", "")}-${location.slug}`,
          no: `CC-${date.replaceAll("-", "")}-${location.slug}`,
          date, cashier: `Main Cash Counter — ${location.name}`, branch: location.name,
          shift: "Day Shift", cash_sales: money(cash.cash), card_sales: money(cash.card),
          benefit_pay_sales: money(cash.benefit), total_sales: money(cash.cash + cash.card + cash.benefit + cash.online),
          expected_cash: money(cash.cash), closing_cash: money(cash.cash), difference: 0,
          status: "Balanced", notes: "Tender totals reconciled to served POS orders.",
          payment_totals_snapshot: cash, declared_payment_totals: [],
          created_at: `${date}T22:00:00`,
        });
      await client.query("COMMIT");
      addedOrders += 4;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
    if (dayIndex % 7 === 6) console.log(`Posted history through ${date}; added orders: ${addedOrders}.`);
}

  await client.query(
    `INSERT INTO company_settings(key,value) VALUES ('demo_dataset',$1)
     ON CONFLICT(key) DO NOTHING`,
    [JSON.stringify({
      label: MARKER_LABEL, from: START, to: END,
    })],
  );
  const verify = await client.query(
    `SELECT
       (SELECT count(*)::int FROM orders WHERE id LIKE 'H26-POS-%') AS orders,
       (SELECT count(*)::int FROM finance_posting_events WHERE source_type='pos_order' AND source_id LIKE 'H26-POS-%' AND status='Posted') AS sales_posts,
       (SELECT count(*)::int FROM finance_posting_events WHERE source_type='pos_order_cost' AND source_id LIKE 'H26-POS-%' AND status='Posted') AS cost_posts,
       (SELECT count(*)::int FROM cash_closings WHERE id LIKE 'H26-CLOSE-%') AS cash_closings,
       (SELECT count(*)::int FROM product_mix_data WHERE id LIKE 'H26-MIX-%') AS product_mix_rows`,
  );
  const summary = verify.rows[0];
  assert.equal(Number(summary.orders), days.length * locations.length * 4, "Unexpected POS order count.");
  assert.equal(Number(summary.sales_posts), Number(summary.orders), "A POS sale did not post.");
  assert.equal(Number(summary.cost_posts), Number(summary.orders), "A POS cost did not post.");
  assert.equal(Number(summary.cash_closings), days.length * locations.length, "Cash closing rows are incomplete.");
  console.log(JSON.stringify({ dateRange: [START, END], locations: locations.length, ...summary }, null, 2));
} finally {
  await client.end();
}
