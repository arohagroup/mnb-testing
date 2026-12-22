import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(testsDir, "..");
const repoRoot = path.resolve(artifactDir, "../..");
const tempDir = await mkdtemp(path.join(artifactDir, ".finance-tests-"));
const bundledApiTests = path.join(tempDir, "finance-api.test.mjs");

try {
  await build({
    entryPoints: [path.join(testsDir, "finance/finance-api.test.ts")],
    outfile: bundledApiTests,
    bundle: true,
    platform: "node",
    format: "esm",
    alias: {
      "@workspace/db": path.join(testsDir, "finance/finance-test-db.ts"),
    },
    external: ["express", "drizzle-orm"],
    logLevel: "silent",
  });

  const result = spawnSync(
    process.execPath,
    [
      "--test",
      bundledApiTests,
      path.join(testsDir, "finance/finance-ui-source.test.mjs"),
    ],
    {
      cwd: repoRoot,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "production",
        FINANCE_REPO_ROOT: repoRoot,
      },
    },
  );

  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  const pettyCashVoucherTest = path.join(tempDir, "petty-cash-vouchers.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/petty-cash-vouchers.test.ts")],
    outfile: pettyCashVoucherTest,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const pettyCashVoucherResult = spawnSync(process.execPath, ["--test", pettyCashVoucherTest], {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (pettyCashVoucherResult.error) throw pettyCashVoucherResult.error;
  if (pettyCashVoucherResult.status !== 0) process.exitCode = pettyCashVoucherResult.status ?? 1;
  const grnVatTest = path.join(tempDir, "grn-vat-api.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/grn-vat-api.test.ts")],
    outfile: grnVatTest,
    bundle: true,
    platform: "node",
    format: "esm",
    alias: { "@workspace/db": path.join(testsDir, "finance/finance-test-db.ts") },
    external: ["express"],
    logLevel: "silent",
  });
  const grnVatResult = spawnSync(process.execPath, ["--test", grnVatTest], {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (grnVatResult.error) throw grnVatResult.error;
  if (grnVatResult.status !== 0) process.exitCode = grnVatResult.status ?? 1;
  const controls = path.join(tempDir, "accounting-controls.test.mjs");
  const poVatTest = path.join(tempDir, "purchase-order-vat-api.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/purchase-order-vat-api.test.ts")],
    outfile: poVatTest, bundle: true, platform: "node", format: "esm",
    alias: { "@workspace/db": path.join(testsDir, "finance/purchase-order-vat-db.ts") },
    external: ["express", "drizzle-orm"], logLevel: "silent",
  });
  const poVatResult = spawnSync(process.execPath, ["--test", poVatTest], {
    cwd: repoRoot, stdio: "inherit", env: { ...process.env, NODE_ENV: "production" },
  });
  if (poVatResult.error) throw poVatResult.error;
  if (poVatResult.status !== 0) process.exitCode = poVatResult.status ?? 1;
  await build({
    entryPoints: [path.join(testsDir,"finance/accounting-controls.test.ts")],
    outfile: controls, bundle:true, platform:"node",format:"esm",
    alias: {"@workspace/db":path.join(testsDir,"finance/finance-test-db.ts")},
    external:["express","drizzle-orm"],logLevel:"silent",
  });
  const controlsResult = spawnSync(process.execPath,["--test",controls],{
    cwd:repoRoot,stdio:"inherit",env:{...process.env,NODE_ENV:"production"},
  });
  if (controlsResult.status !== 0) process.exitCode = controlsResult.status ?? 1;
  const cashControls = path.join(tempDir, "cash-controls.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/cash-controls.test.ts")],
    outfile: cashControls, bundle: true, platform: "node", format: "esm", logLevel: "silent",
  });
  const cashControlsResult = spawnSync(process.execPath, ["--test", cashControls], {
    cwd: repoRoot, stdio: "inherit", env: { ...process.env, NODE_ENV: "production" },
  });
  if (cashControlsResult.status !== 0) process.exitCode = cashControlsResult.status ?? 1;
  const stockTransferAccounting = path.join(tempDir,"stock-transfer-accounting.test.mjs");
  await build({
    entryPoints:[path.join(testsDir,"finance/stock-transfer-accounting.test.ts")],
    outfile:stockTransferAccounting,bundle:true,platform:"node",format:"esm",logLevel:"silent",
  });
  const stockTransferResult = spawnSync(process.execPath,["--test",stockTransferAccounting],{
    cwd:repoRoot,stdio:"inherit",env:{...process.env,NODE_ENV:"production"},
  });
  if (stockTransferResult.status !== 0) process.exitCode = stockTransferResult.status ?? 1;
  const expensePaymentTest = path.join(tempDir, "expense-payment-accounting.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/expense-payment-accounting.test.ts")],
    outfile: expensePaymentTest,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const expensePaymentResult = spawnSync(process.execPath, ["--test", expensePaymentTest], {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (expensePaymentResult.status !== 0) process.exitCode = expensePaymentResult.status ?? 1;
  const inventoryPostingTest = path.join(tempDir, "inventory-posting.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/inventory-posting.test.ts")],
    outfile: inventoryPostingTest,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const inventoryPostingResult = spawnSync(process.execPath, ["--test", inventoryPostingTest], {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (inventoryPostingResult.status !== 0) process.exitCode = inventoryPostingResult.status ?? 1;
  const voucherNumberingTest = path.join(tempDir, "voucher-numbering.test.mjs");
  await build({
    entryPoints: [path.join(testsDir, "finance/voucher-numbering.test.ts")],
    outfile: voucherNumberingTest,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const voucherNumberingResult = spawnSync(process.execPath, ["--test", voucherNumberingTest], {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (voucherNumberingResult.error) throw voucherNumberingResult.error;
  if (voucherNumberingResult.status !== 0) process.exitCode = voucherNumberingResult.status ?? 1;
  const clientBundle = path.join(tempDir,"finance-client.mjs");
  await build({
    entryPoints:[path.join(repoRoot,"artifacts/restaurant-management/src/lib/api.ts")],
    outfile:clientBundle,bundle:true,platform:"node",format:"esm",logLevel:"silent",
  });
  const originalFetch = globalThis.fetch;
  try {
    const { api } = await import(clientBundle);
    globalThis.fetch = async () => new Response(JSON.stringify([
      {id:"g",is_group_account:true,created_date:"2026-10-05",balance:0},
    ]),{status:200});
    const [group] = await api.accounts.list();
    assert.equal(group.is_group_account,true);
    assert.equal(group.isGroupAccount,true);
    assert.equal(group.created_date,"2026-10-05");
    globalThis.fetch = async () => new Response(JSON.stringify([
      {voucher_type:"RV",approval_history:[{action:"Approved"}]},
    ]),{status:200});
    const [journal] = await api.journalEntries.list();
    assert.equal(journal.voucher_type,"RV");
    assert.equal(journal.approval_history[0].action,"Approved");
    console.log("Finance API naming compatibility regression checks passed");
  } finally { globalThis.fetch = originalFetch; }
} finally {
  await rm(tempDir, { recursive: true, force: true });
}