import assert from "node:assert/strict";
import { connect } from "./database.mjs";
import { loadEngine } from "./build-engine.mjs";

const expectedRange = ["2026-08-28", "2026-10-28"];
const actor = { id: "sample-data-system", name: "System" };
const locations = [
  { name: "Hoora", slug: "HOORA", extraOrdersPerDay: 7 },
  { name: "Muharraq", slug: "MUHARRAQ", extraOrdersPerDay: 5 },
  { name: "Juffair", slug: "JUFFAIR", extraOrdersPerDay: 6 },
  { name: "Isa Town", slug: "ISA-TOWN", extraOrdersPerDay: 3 },
  { name: "Zallaq", slug: "ZALLAQ", extraOrdersPerDay: 0 },
  { name: "Riffa", slug: "RIFFA", extraOrdersPerDay: 4 },
  { name: "Nuwaidrat", slug: "NUWAIDRAT", extraOrdersPerDay: 1 },
  { name: "Budaiya", slug: "BUDAIYA", extraOrdersPerDay: 2 },
];
const dishes = [
  {
    id: "MI-005",
    name: "Chicken Tikka",
    price: 4.5,
    recipeCost: 0.71,
    ingredients: { chicken: 0.3, spice: 0.02, oil: 0.015 },
  },
  {
    id: "MI-011",
    name: "Biryani",
    price: 3.75,
    recipeCost: 0.82,
    ingredients: { chicken: 0.25, rice: 0.2, oil: 0.03, spice: 0.015 },
  },
  {
    id: "MI-002",
    name: "Grilled Hammour",
    price: 6,
    recipeCost: 0.955,
    ingredients: { fish: 0.25, oil: 0.02, spice: 0.01 },
  },
];
const ingredientItems = {
  chicken: "Chicken Breast",
  rice: "Basmati Rice",
  oil: "Cooking Oil",
  spice: "Spice Blend",
  fish: "Hammour Fish",
};
const allowedTables = new Set([
  "cash_closings",
  "delivery_orders",
  "finance_posting_events",
  "inventory_items",
  "order_items",
  "order_payments",
  "orders",
  "product_mix_data",
]);
const money = value => Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
const dayName = date => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${date}T12:00:00Z`).getUTCDay()];
const orderId = (date, location, slot) =>
  `H26-VAR-POS-${date.replaceAll("-", "")}-${location.slug}-${String(slot + 1).padStart(2, "0")}`;
const orderNo = (date, location, slot) =>
  `POS-ORD-${date.replaceAll("-", "")}-${location.slug}-V${String(slot + 1).padStart(2, "0")}`;

async function insert(client, table, row) {
  assert(allowedTables.has(table), `Table is not allowed: ${table}`);
  const columns = Object.keys(row);
  const result = await client.query(
    `INSERT INTO "${table}" (${columns.map(column => `"${column}"`).join(",")})
     VALUES (${columns.map((_, index) => `$${index + 1}`).join(",")})`,
    Object.values(row).map(value => value !== null && typeof value === "object" ? JSON.stringify(value) : value),
  );
  return result;
}

const { client } = await connect();
try {
  const marker = await client.query("SELECT value FROM company_settings WHERE key='demo_dataset'");
  assert.equal(marker.rowCount, 1, "The approved local demo history marker is required.");
  const reportingRange = JSON.parse(marker.rows[0].value);
  assert.deepEqual([reportingRange.from, reportingRange.to], expectedRange,
    "This script only applies to the approved two-month local history.");

  const baseOrders = Number((await client.query(
    "SELECT count(*)::int AS count FROM orders WHERE id LIKE 'H26-POS-%'",
  )).rows[0].count);
  assert.equal(baseOrders, 1984, "The original eight-location history is incomplete or changed.");

  const mappingRow = await client.query(
    "SELECT value FROM company_settings WHERE key='finance_account_mappings'",
  );
  assert.equal(mappingRow.rowCount, 1, "Finance mappings are required.");
  const mappings = JSON.parse(mappingRow.rows[0].value);
  const branchMaps = mappings.branchMappings ?? {};

  const methods = (await client.query(
    "SELECT id,name,type FROM payment_methods WHERE enabled AND type=ANY($1::text[]) ORDER BY id",
    [["cash", "card", "benefit", "online"]],
  )).rows;
  assert.equal(methods.length, 4, "Four enabled POS tender methods are required.");

  const menuRows = (await client.query(
    "SELECT id,name,price,available FROM menu_items WHERE id=ANY($1::text[])",
    [dishes.map(dish => dish.id)],
  )).rows;
  assert.equal(menuRows.length, dishes.length, "The expected menu items are required.");
  for (const dish of dishes) {
    const menu = menuRows.find(row => row.id === dish.id);
    assert.equal(menu.name, dish.name);
    assert.equal(Number(menu.price), dish.price, `Menu price changed for ${dish.name}.`);
    assert.equal(menu.available, true, `${dish.name} is unavailable.`);
  }

  const engine = await loadEngine();
  const taxSettings = await engine.loadTaxSettings(client);
  assert(taxSettings.vat.vatRegistered, "Registered VAT settings are required.");
  const days = [];
  for (let date = new Date(`${expectedRange[0]}T12:00:00Z`);
    date <= new Date(`${expectedRange[1]}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1)) {
    days.push(date.toISOString().slice(0, 10));
  }

  const existingRows = (await client.query(
    "SELECT id,date,location,status FROM orders WHERE id LIKE 'H26-VAR-POS-%'",
  )).rows;
  const existingByGroup = new Map();
  for (const row of existingRows) {
    const key = `${row.date}|${row.location}`;
    const group = existingByGroup.get(key) ?? [];
    group.push(row);
    existingByGroup.set(key, group);
  }

  const plannedGroups = [];
  const expectedSourceIds = [];
  for (const [dayIndex, date] of days.entries()) {
    for (const [branchIndex, location] of locations.entries()) {
      const expectedCount = location.extraOrdersPerDay;
      if (!expectedCount) continue;
      const key = `${date}|${location.name}`;
      const existing = existingByGroup.get(key) ?? [];
      assert(existing.length === 0 || existing.length === expectedCount,
        `Partial variation data exists for ${location.name} on ${date}; refusing to continue.`);
      if (existing.length === expectedCount) {
        assert(existing.every(row => row.status === "Served"), `Existing extra orders are incomplete for ${key}.`);
        for (let slot = 0; slot < expectedCount; slot++) {
          expectedSourceIds.push(orderId(date, location, slot));
        }
      }
      plannedGroups.push({ date, dayIndex, branchIndex, location, expectedCount, completed: existing.length > 0 });
    }
  }

  if (expectedSourceIds.length) {
    const posted = await client.query(
      `SELECT source_type,source_id,status FROM finance_posting_events
       WHERE source_id=ANY($1::text[]) AND source_type=ANY($2::text[])`,
      [expectedSourceIds, ["pos_order", "pos_order_cost"]],
    );
    const postMap = new Map(posted.rows.map(row => [`${row.source_type}|${row.source_id}`, row.status]));
    for (const id of expectedSourceIds) {
      assert.equal(postMap.get(`pos_order|${id}`), "Posted", `Sales posting is missing for ${id}.`);
      assert.equal(postMap.get(`pos_order_cost|${id}`), "Posted", `Cost posting is missing for ${id}.`);
    }
  }

  const stockRows = (await client.query(
    `SELECT id,location,item,current_stock,min_stock FROM inventory_items
     WHERE id LIKE 'H26-INV-%'`,
  )).rows;
  const stockById = new Map(stockRows.map(row => [row.id, row]));
  const remainingUse = new Map();
  for (const group of plannedGroups.filter(row => !row.completed)) {
    for (let slot = 0; slot < group.expectedCount; slot++) {
      const dish = dishes[(group.dayIndex + group.branchIndex + slot) % dishes.length];
      for (const [ingredientKey, quantity] of Object.entries(dish.ingredients)) {
        const id = `H26-INV-${group.location.slug}-${ingredientKey}`;
        remainingUse.set(id, (remainingUse.get(id) ?? 0) + quantity);
      }
    }
  }
  for (const [id, quantity] of remainingUse) {
    const stock = stockById.get(id);
    assert(stock, `Missing ingredient stock ${id}.`);
    assert(Number.isFinite(Number(stock.current_stock)), `Invalid stock quantity for ${id}.`);
    assert(Number(stock.current_stock) - quantity >= Number(stock.min_stock),
      `The varied order plan would push ${stock.location} ${stock.item} below its minimum.`);
  }

  const ordersToAdd = plannedGroups
    .filter(row => !row.completed)
    .reduce((sum, group) => sum + group.expectedCount, 0);
  if (process.argv.includes("--preflight-only")) {
    console.log(JSON.stringify({
      preflight: "passed",
      dateRange: expectedRange,
      ordersToAdd,
      completedGroups: plannedGroups.filter(row => row.completed).length,
      branchOrderProfilesPerDay: Object.fromEntries(locations.map(location =>
        [location.name, location.extraOrdersPerDay])),
    }, null, 2));
  } else {
    let addedOrders = 0;
    for (const group of plannedGroups.filter(row => !row.completed)) {
    const { date, dayIndex, branchIndex, location, expectedCount } = group;
    const map = branchMaps[location.name];
    assert(map, `Missing branch mapping for ${location.name}.`);
    assert(map.inventoryAsset && map.costOfSales && map.vatControl && map.salesRevenue,
      `Required finance mappings are missing for ${location.name}.`);

    await client.query("BEGIN");
    try {
      const tenderTotals = { cash: 0, card: 0, benefit: 0, online: 0 };
      const locationSales = [];
      for (let slot = 0; slot < expectedCount; slot++) {
        const id = orderId(date, location, slot);
        const no = orderNo(date, location, slot);
        const dish = dishes[(dayIndex + branchIndex + slot) % dishes.length];
        const orderType = ["Dine-in", "Takeaway", "Delivery"][(dayIndex + branchIndex + slot) % 3];
        const tax = engine.calculatePosTax(taxSettings, {
          orderType,
          discountPercent: 0,
          items: [{
            itemId: dish.id,
            name: dish.name,
            category: "Food",
            quantity: 1,
            unitPrice: dish.price,
          }],
        });
        tax.amount = tax.total;
        const method = methods[(dayIndex + branchIndex + slot) % methods.length];
        const tender = {
          paymentMethodId: method.id,
          methodType: method.type,
          methodName: method.name,
          amount: tax.total,
          tenderedAmount: tax.total,
          changeAmount: 0,
          reference: no,
        };
        const payload = { ...tax, branch: location.name, payments: [tender] };
        const proposal = await engine.buildPosOrderLines(client, payload);
        assert(proposal.lines, `${no}: ${proposal.reason}`);

        await insert(client, "orders", {
          id,
          order_no: no,
          date,
          day_of_week: dayName(date),
          location: location.name,
          table_no: orderType === "Dine-in" ? `T${1 + (slot % 8)}` : orderType,
          amount: tax.total,
          status: "Served",
          created_at: `${date}T${String(8 + slot).padStart(2, "0")}:00:00Z`,
        });
        for (const item of tax.items) {
          await insert(client, "order_items", {
            id: `${id}-LINE-${item.itemId}`,
            order_id: id,
            item_name: item.name,
            quantity: item.quantity,
            unit_price: item.unitPrice,
          });
        }
        await insert(client, "order_payments", {
          id: `${id}-PAY`,
          order_id: id,
          payment_method_id: method.id,
          method_type: method.type,
          method_name: method.name,
          amount: tax.total,
          tendered_amount: tax.total,
          change_amount: 0,
          reference: no,
          created_at: `${date}T20:00:00Z`,
        });

        const sale = await engine.createFinancePostingEvent(client, {
          sourceType: "pos_order",
          sourceId: id,
          eventType: "served",
          date,
          branch: location.name,
          description: `POS sale ${no}`,
          createdBy: actor.name,
          sourcePayload: { ...payload, isDemo: true, dataset: "branch-sales-variation" },
          lines: proposal.lines,
        }, actor);
        assert.equal(sale.status, "Posted", `${no}: ${sale.reason}`);

        const cost = await engine.postPosConsumption(client, {
          id,
          branch: location.name,
          date,
          items: tax.items,
          createdBy: actor.name,
        });
        assert.equal(cost.status, "Posted", `${no} ingredient cost: ${cost.reason}`);
        await client.query(
          `UPDATE inventory_transactions
           SET created_at=$1::date + interval '18 hours',
               updated_at=$1::date + interval '18 hours'
           WHERE source_type='pos_order' AND source_id=$2`,
          [date, id],
        );
        tenderTotals[method.type] = money(tenderTotals[method.type] + Number(tax.total));
        locationSales.push({ amount: Number(tax.total), dish, orderType });

        if (orderType === "Delivery") {
          await insert(client, "delivery_orders", {
            id: `${id}-DELIVERY`,
            platform: "Direct",
            order_number: no,
            customer_name: "Walk-in customer",
            customer_address: "",
            items: tax.items,
            subtotal: tax.subtotal,
            delivery_fee: 0,
            total: tax.total,
            status: "Delivered",
            branch: location.name,
            notes: `Fulfillment of ${no}; not a second sale.`,
            created_at: `${date}T18:00:00Z`,
          });
        }
        await insert(client, "product_mix_data", {
          id: `H26-VAR-MIX-${date.replaceAll("-", "")}-${location.slug}-${String(slot + 1).padStart(2, "0")}`,
          name: dish.name,
          category: "Food",
          branch: location.name,
          qty_sold: 1,
          selling_price: dish.price,
          recipe_cost: dish.recipeCost,
          shift: "Day Shift",
          channel: orderType,
          platform: orderType === "Delivery" ? "Direct" : null,
        });
      }

      const closeId = `H26-CLOSE-${date.replaceAll("-", "")}-${location.slug}`;
      const closingResult = await client.query(
        "SELECT * FROM cash_closings WHERE id=$1 FOR UPDATE",
        [closeId],
      );
      assert.equal(closingResult.rowCount, 1, `Missing original cash closing ${closeId}.`);
      const closing = closingResult.rows[0];
      assert.equal(closing.status, "Balanced", `Original cash closing ${closeId} is not balanced.`);
      assert.equal(Number(closing.difference), 0, `Original cash closing ${closeId} has a variance.`);
      const snapshot = typeof closing.payment_totals_snapshot === "string"
        ? JSON.parse(closing.payment_totals_snapshot)
        : { ...(closing.payment_totals_snapshot ?? {}) };
      for (const type of Object.keys(tenderTotals)) {
        snapshot[type] = money(Number(snapshot[type] ?? 0) + tenderTotals[type]);
      }
      const extraTotal = money(Object.values(tenderTotals).reduce((sum, amount) => sum + amount, 0));
      await client.query(
        `UPDATE cash_closings
         SET cash_sales=$1,card_sales=$2,benefit_pay_sales=$3,total_sales=$4,
             expected_cash=$5,closing_cash=$6,payment_totals_snapshot=$7::jsonb
         WHERE id=$8`,
        [
          money(Number(closing.cash_sales) + tenderTotals.cash),
          money(Number(closing.card_sales) + tenderTotals.card),
          money(Number(closing.benefit_pay_sales) + tenderTotals.benefit),
          money(Number(closing.total_sales) + extraTotal),
          money(Number(closing.expected_cash) + tenderTotals.cash),
          money(Number(closing.closing_cash) + tenderTotals.cash),
          JSON.stringify(snapshot),
          closeId,
        ],
      );
      await client.query("COMMIT");
      addedOrders += expectedCount;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    }

    const verification = await client.query(
    `SELECT
       (SELECT count(*)::int FROM orders WHERE id LIKE 'H26-VAR-POS-%') AS orders,
       (SELECT count(*)::int FROM finance_posting_events
         WHERE source_type='pos_order' AND source_id LIKE 'H26-VAR-POS-%' AND status='Posted') AS sales_posts,
       (SELECT count(*)::int FROM finance_posting_events
         WHERE source_type='pos_order_cost' AND source_id LIKE 'H26-VAR-POS-%' AND status='Posted') AS cost_posts,
       (SELECT count(*)::int FROM product_mix_data WHERE id LIKE 'H26-VAR-MIX-%') AS mix_rows,
       (SELECT count(*)::int FROM delivery_orders WHERE id LIKE 'H26-VAR-POS-%-DELIVERY') AS delivery_rows,
       (SELECT count(*)::int FROM cash_closings
         WHERE id LIKE 'H26-CLOSE-%' AND (status<>'Balanced' OR abs(difference::numeric)>0.001)) AS unbalanced_closings`,
    );
    const summary = verification.rows[0];
    const expectedOrders = days.length * locations.reduce((sum, location) => sum + location.extraOrdersPerDay, 0);
    assert.equal(Number(summary.orders), expectedOrders);
    assert.equal(Number(summary.sales_posts), expectedOrders);
    assert.equal(Number(summary.cost_posts), expectedOrders);
    assert.equal(Number(summary.mix_rows), expectedOrders);
    assert.equal(Number(summary.unbalanced_closings), 0);
    console.log(JSON.stringify({
      dateRange: expectedRange,
      ordersAddedThisRun: addedOrders,
      branchOrderProfilesPerDay: Object.fromEntries(locations.map(location =>
        [location.name, location.extraOrdersPerDay])),
      ...summary,
    }, null, 2));
  }
} finally {
  await client.end();
}
