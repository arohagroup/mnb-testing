import { pool, assertNonProductionDatabase } from "@workspace/db";
import {
  buildPosOrderLines,
  createFinancePostingEvent,
} from "./lib/finance-posting";
import { postPosConsumption } from "./lib/pos-consumption";
import {
  calculatePosTax,
  loadTaxSettings,
} from "./lib/tax-calculations";
import { validatePaymentAllocations } from "./lib/pos-payments";

const DEMO_BRANCH = "Muharraq";
const DEMO_FIXTURES = [
  { id: "DEMO-POS-20261019", date: "2026-10-19", menuItemId: "MI-001" },
  { id: "DEMO-POS-20261020", date: "2026-10-20", menuItemId: "MI-002" },
  { id: "DEMO-POS-20261021", date: "2026-10-21", menuItemId: "MI-003" },
  { id: "DEMO-POS-20261022", date: "2026-10-22", menuItemId: "MI-004" },
  { id: "DEMO-POS-20261023", date: "2026-10-23", menuItemId: "MI-005" },
  { id: "DEMO-POS-20261024", date: "2026-10-24", menuItemId: "MI-006" },
  { id: "DEMO-POS-20261025", date: "2026-10-25", menuItemId: "MI-007" },
] as const;

const weekdayFor = (date: string) =>
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
    new Date(`${date}T12:00:00.000Z`).getUTCDay()
  ];

async function seedDemoSales() {
  if (process.env.NODE_ENV !== "development" ||
      process.env.USE_PRODUCTION_DATABASE !== "false") {
    throw new Error("Run demo sales seeding with NODE_ENV=development and USE_PRODUCTION_DATABASE=false.");
  }
  assertNonProductionDatabase();

  const dbInfo = await pool.query("SELECT current_database() AS database_name");
  const databaseName = String(dbInfo.rows[0]?.database_name ?? "");
  if (!databaseName) throw new Error("Unable to identify the selected development database.");

  const { rows: menuRows } = await pool.query(
    `SELECT id, name, category_name, price::float AS price, vat_treatment
     FROM menu_items
     WHERE id = ANY($1::text[]) AND available = TRUE`,
    [DEMO_FIXTURES.map((fixture) => fixture.menuItemId)],
  );
  const menuById = new Map(menuRows.map((row: any) => [String(row.id), row]));
  const missingMenuItems = DEMO_FIXTURES
    .filter((fixture) => !menuById.has(fixture.menuItemId))
    .map((fixture) => fixture.menuItemId);
  if (missingMenuItems.length) {
    throw new Error(`Required demo menu items are unavailable: ${missingMenuItems.join(", ")}`);
  }

  const { rows: paymentRows } = await pool.query(
    `SELECT id, name, type, enabled
     FROM payment_methods
     WHERE type = 'cash' AND enabled = TRUE
     ORDER BY sort_order
     LIMIT 1`,
  );
  const cashMethod = paymentRows[0];
  if (!cashMethod) throw new Error("An enabled cash payment method is required for demo POS sales.");

  const client = await pool.connect();
  let created = 0;
  let skipped = 0;
  const financeStatuses: string[] = [];
  const costStatuses: string[] = [];
  try {
    const taxSettings = await loadTaxSettings(client);

    for (const fixture of DEMO_FIXTURES) {
      const existing = await client.query("SELECT id FROM orders WHERE id = $1", [fixture.id]);
      if (existing.rows.length) {
        skipped++;
        continue;
      }

      const menuItem = menuById.get(fixture.menuItemId) as {
        id: string;
        name: string;
        category_name: string;
        price: number;
        vat_treatment: string | null;
      };
      let vatTreatment: "standard" | "zero";
      if (menuItem.vat_treatment === "standard") {
        vatTreatment = "standard";
      } else if (menuItem.vat_treatment === "zero") {
        vatTreatment = "zero";
      } else {
        throw new Error(`Menu item ${menuItem.id} needs a tax rate choice before it can be used in demo sales.`);
      }
      const cart = [{
        itemId: String(menuItem.id),
        name: String(menuItem.name),
        category: String(menuItem.category_name ?? ""),
        vatTreatment,
        quantity: 1,
        unitPrice: Number(menuItem.price),
        lineTotal: Number(menuItem.price),
      }];
      const tax = calculatePosTax(taxSettings, {
        items: cart,
        discountPercent: 0,
        orderType: "dine-in",
      });
      const paymentResult = validatePaymentAllocations(
        "single",
        tax.total,
        [{
          paymentMethodId: String(cashMethod.id),
          amount: tax.total,
          tenderedAmount: tax.total,
        }],
        paymentRows,
      );
      if (!paymentResult.valid) throw new Error(paymentResult.error);

      await client.query("BEGIN");
      try {
        await client.query("SELECT pg_advisory_xact_lock(6283740291)");
        const doubleCheck = await client.query("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [fixture.id]);
        if (doubleCheck.rows.length) {
          await client.query("ROLLBACK");
          skipped++;
          continue;
        }

        const amount = (Math.round(tax.total * 1000) / 1000).toFixed(3);
        await client.query(
          `INSERT INTO orders
             (id, order_no, date, day_of_week, location, table_no, amount, status)
           VALUES ($1,$1,$2,$3,$4,'DEMO',$5,'Served')`,
          [fixture.id, fixture.date, weekdayFor(fixture.date), DEMO_BRANCH, amount],
        );

        for (const payment of paymentResult.payments) {
          await client.query(
            `INSERT INTO order_payments
               (id, order_id, payment_method_id, method_type, method_name,
                amount, tendered_amount, change_amount, reference)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              `${fixture.id}-PAY-1`,
              fixture.id,
              payment.paymentMethodId,
              payment.methodType,
              payment.methodName,
              payment.amount.toFixed(3),
              payment.tenderedAmount.toFixed(3),
              payment.changeAmount.toFixed(3),
              payment.reference,
            ],
          );
        }

        const sourcePayload = {
          branch: DEMO_BRANCH,
          amount: Number(amount),
          items: tax.items,
          subtotal: tax.subtotal,
          discount: tax.discount,
          discountPercent: tax.discountPercent,
          vat: tax.vat,
          itemVat: tax.itemVat,
          serviceCharge: tax.serviceCharge,
          serviceChargeVat: tax.serviceChargeVat,
          netItems: tax.netItems,
          vatInclusive: tax.vatInclusive,
          taxSnapshot: tax.taxSnapshot,
          orderType: tax.orderType,
          payments: paymentResult.payments.map((payment) => ({
            paymentMethodId: payment.paymentMethodId,
            methodType: payment.methodType,
            methodName: payment.methodName,
            amount: payment.amount,
            tenderedAmount: payment.tenderedAmount,
            reference: payment.reference,
          })),
        };

        const posPosting = await buildPosOrderLines(client, sourcePayload);
        const financePosting = await createFinancePostingEvent(client, {
          sourceType: "pos_order",
          sourceId: fixture.id,
          eventType: "served",
          sourcePayload,
          lines: posPosting.lines,
          reason: posPosting.reason ?? "Required POS accounting mapping or detail is missing",
          description: `Demo POS order ${fixture.id}`,
          date: fixture.date,
          branch: DEMO_BRANCH,
          createdBy: "Demo sales seeder",
        });
        const costPosting = await postPosConsumption(client, {
          id: fixture.id,
          branch: DEMO_BRANCH,
          date: fixture.date,
          items: sourcePayload.items,
          createdBy: "Demo sales seeder",
        });

        await client.query("COMMIT");
        financeStatuses.push(String(financePosting.status));
        costStatuses.push(String(costPosting.status));
        created++;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    client.release();
  }

  console.log(JSON.stringify({
    environment: "development",
    databaseName,
    created,
    skipped,
    financeStatuses,
    costStatuses,
  }));
}

seedDemoSales()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Demo POS seeding failed.");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
