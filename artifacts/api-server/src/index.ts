import app from "./app";
import { assertApiTestDatabaseReady, isApiTestMode, pool } from "@workspace/db";
import { logger } from "./lib/logger";
import { ensureAdminTables } from "./routes/admin";
import { ensureInventoryUnitSettingsTable } from "./routes/inventory-units";
import { ensureInventoryCategorySettingsTable } from "./routes/inventory-categories";
import { ensurePosPaymentSchema } from "./lib/pos-payments";
import { ensureRestaurantFlowSchema } from "./lib/restaurant-flow-schema";
import { ensurePaymentMethodsTable } from "./routes/settings-extended";
import { runSeed } from "./seed";
import { ensurePurchaseOrderVatSchema } from "./lib/purchase-order-vat";
import { ensurePettyCashVoucherSchema } from "./lib/petty-cash-vouchers";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function startServer() {
  if (isApiTestMode) {
    // Test requests must never bootstrap, seed, or migrate a database implicitly.
    await assertApiTestDatabaseReady();
  } else if (process.env.SKIP_DATABASE_BOOTSTRAP !== "true") {
    // The opt-out covers schema helpers as well as seeds: they issue DDL.
    if (process.env.NODE_ENV !== "production") {
      // Payment schema initialization depends on the base orders table.
      await runSeed();
      await ensureAdminTables();
      await ensureInventoryUnitSettingsTable();
      await ensureInventoryCategorySettingsTable();
      await ensurePaymentMethodsTable();
      await ensurePosPaymentSchema();
    }
    await ensureRestaurantFlowSchema(pool);
    await ensurePurchaseOrderVatSchema(pool);
    await ensurePettyCashVoucherSchema(pool);
  }
  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
  });
}

startServer().catch((err) => {
  logger.error({ err }, "Unable to initialize API database tables");
  process.exit(1);
});
