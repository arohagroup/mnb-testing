import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const root = process.env.FINANCE_REPO_ROOT;
const pagesDir = path.join(root, "artifacts/restaurant-management/src/pages/finance");

test("all finance menu pages read through the API, not static finance fixtures", async () => {
  const pageFiles = (await readdir(pagesDir))
    .filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
    .sort();

  assert.equal(pageFiles.length, 24, "finance screen/component inventory changed; review this audit");
  assert(pageFiles.includes("posted-cash-bank-ledger.tsx"), "The posted bank ledger must remain in the API-data audit");

  for (const file of pageFiles) {
    const source = await readFile(path.join(pagesDir, file), "utf8");
    // Readiness is a pure projection of the saved accounts/mappings fetched by its parent.
    if (file === "pos-accounting-readiness.tsx") {
      const parent = await readFile(path.join(pagesDir, "chart-of-accounts.tsx"), "utf8");
      assert.match(parent, /mappings=\{mappingData/);
      assert.match(parent, /accounts=\{accounts\}/);
    } else if (file === "petty-cash.tsx") {
      const component = await readFile(path.join(pagesDir, "petty-cash-bulk.tsx"), "utf8");
      assert.match(component, /\buseQuery(?:<[^>]+>)?\s*\(/);
      assert.match(component, /\bapi\./);
      assert.doesNotMatch(
        component,
        /MOCK_(?:ACCOUNTS|JOURNAL_ENTRIES|LEDGER_ENTRIES)|@\/data\/(?:accounts|finance-data)/,
        "petty-cash-bulk.tsx must not render the legacy static finance fixtures",
      );
    } else {
      assert.match(source, /\buseQuery(?:<[^>]+>)?\s*\(/, `${file} should load server data`);
      assert.match(source, /\bapi\./, `${file} should use the shared API client`);
    }
    assert.doesNotMatch(
      source,
      /MOCK_(?:ACCOUNTS|JOURNAL_ENTRIES|LEDGER_ENTRIES)|@\/data\/(?:accounts|finance-data)/,
      `${file} must not render the legacy static finance fixtures`,
    );
  }
});

test("startup does not repopulate retired sample branches", async () => {
  const settings = await readFile(path.join(root, "artifacts/api-server/src/routes/settings.ts"), "utf8");
  assert.match(settings, /SELECT 1 FROM branches LIMIT 1/);
  assert.match(settings, /if \(!existingBranches\.rows\.length\)/);
  assert.match(settings, /RESTAURANT_OUTLETS\.entries\(\)/);
  assert.doesNotMatch(settings, /Al Zain Head Office|Seef Mall Branch|Adliya Block 338|Amwaj Lagoon|Sitra Mall/);
});

test("Chart of Accounts displays saved finance mappings that need repair", async () => {
  const source = await readFile(path.join(pagesDir, "chart-of-accounts.tsx"), "utf8");
  assert.match(source, /Saved mappings loaded\./);
  assert.match(source, /Missing account record/);
  assert.match(source, /not eligible for this mapping/);
  assert.match(source, /No accounts or mappings were changed automatically/);
});

test("finance API client endpoints are present in the server routes", async () => {
  const client = await readFile(
    path.join(root, "artifacts/restaurant-management/src/lib/api.ts"),
    "utf8",
  );
  const financeRoutes = await readFile(
    path.join(root, "artifacts/api-server/src/routes/finance.ts"),
    "utf8",
  );
  const bankRoutes = await readFile(
    path.join(root, "artifacts/api-server/src/routes/bank-reconciliation.ts"),
    "utf8",
  );
  const expenseRoutes = await readFile(
    path.join(root, "artifacts/api-server/src/routes/expenses.ts"),
    "utf8",
  );

  const endpoints = [
    "/accounts",
    "/journal-entries",
    "/general-ledger",
    "/journal-register",
    "/trial-balance",
    "/pnl",
    "/year-end-close/draft",
    "/balance-sheet",
    "/accounts-payable",
    "/accounts-receivable",
    "/bank-accounts",
    "/bank-transactions",
    "/cashier-adjustments",
    "/revenue-management",
    "/bank-reconciliation",
    "/vat-reports",
    "/cash-closings",
    "/petty-cash",
    "/fixed-assets",
    "/expenses",
  ];

  for (const endpoint of endpoints) {
    assert.ok(client.includes(`"${endpoint}"`) || client.includes(`\`${endpoint}`),
      `shared API client is missing ${endpoint}`);
    assert.ok(
      financeRoutes.includes(`"${endpoint}"`) ||
        bankRoutes.includes(`"${endpoint}"`) ||
        expenseRoutes.includes(`"${endpoint}"`),
      `server route is missing ${endpoint}`,
    );
  }
});