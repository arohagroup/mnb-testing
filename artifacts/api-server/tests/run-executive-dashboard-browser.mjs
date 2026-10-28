/**
 * Isolated source-component browser test against the real read-only analytics route.
 * This does NOT sign in to or bypass authentication in the running application.
 * Requires the frontend build's CSS, Chromium, and the existing ws dependency.
 */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const tests = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(tests, "../../..");
const web = path.join(root, "artifacts/restaurant-management");
const temp = await mkdtemp(path.join(tests, ".dashboard-browser-"));
const require = createRequire(path.join(root, "lib/db/package.json"));
const { Client } = require("pg");
const express = createRequire(path.join(tests, "../package.json"))("express");
const wsPackage = (await readdir(path.join(root, "node_modules/.pnpm"))).find(p => p.startsWith("ws@"));
const WebSocket = require(path.join(root, "node_modules/.pnpm", wsPackage, "node_modules/ws"));
const client = new Client({ connectionString: process.env.PRODUCTION_NEON_DATABASE_URL });
if (!process.env.PRODUCTION_NEON_DATABASE_URL) throw Error("Read-only target is not configured");
let server, chrome, socket;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  await client.query("SET LOCAL statement_timeout='30s'");
  const backend = path.join(temp, "route.mjs");
  await build({
    stdin: { contents: `export {default as router} from ${JSON.stringify(path.join(root, "artifacts/api-server/src/routes/analytics.ts"))}; export {setFinanceTestQueryHandler} from ${JSON.stringify(path.join(tests, "finance/finance-test-db.ts"))};`, resolveDir: root },
    outfile: backend, bundle: true, platform: "node", format: "esm", logLevel: "silent",
    alias: { "@workspace/db": path.join(tests, "finance/finance-test-db.ts") }, external: ["express"],
  });
  const module = await import(pathToFileURL(backend).href);
  let queue = Promise.resolve();
  module.setFinanceTestQueryHandler((sql, params) => {
    assert.match(sql.trim(), /^(SELECT|WITH)\b/i);
    const result = queue.then(() => client.query(sql, params));
    queue = result.then(() => {}, () => {});
    return result;
  });
  const browser = path.join(temp, "browser.js");
  await build({
    stdin: {
      contents: `import React from "react"; import {createRoot} from "react-dom/client"; import {QueryClient,QueryClientProvider} from "@tanstack/react-query"; import Dashboard from ${JSON.stringify(path.join(web, "src/pages/dashboard.tsx"))}; import {LocationProvider} from ${JSON.stringify(path.join(web, "src/context/location-context.tsx"))}; createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><LocationProvider><Dashboard/></LocationProvider></QueryClientProvider>);`,
      resolveDir: web, loader: "tsx",
    },
    outfile: browser, bundle: true, platform: "browser", format: "esm", jsx: "automatic", logLevel: "silent",
    alias: { "@": path.join(web, "src") },
    define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "false", "import.meta.env.PROD": "true", "process.env.NODE_ENV": '"production"' },
  });
  const assets = path.join(web, "dist/public/assets");
  const css = (await readdir(assets)).filter(p => p.endsWith(".css"));
  assert.ok(css.length, "Build frontend CSS before running this test");
  const app = express();
  let fail = false, delay = 0, requests = 0;
  app.get("/", (_req, res) => res.type("html").send('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="/styles.css"/></head><body><div id="root"></div><script type="module" src="/browser.js"></script></body></html>'));
  app.get("/browser.js", async (_req, res) => res.type("js").send(await readFile(browser, "utf8")));
  app.get("/styles.css", async (_req, res) => res.type("css").send((await Promise.all(css.map(p => readFile(path.join(assets, p), "utf8")))).join("\n")));
  app.get("/api/branches", async (_req, res) => {
    const rows = await client.query("SELECT DISTINCT name FROM branches WHERE status='Active' ORDER BY name");
    res.json(rows.rows.map(r => r.name));
  });
  app.use("/api", async (req, res, next) => {
    req.log = { error: value => console.error("Read-only test API error:", value.err?.message) };
    // Authorization is exercised separately by the API tests. This private test server has no app session.
    if (req.path === "/analytics/executive-overview") {
      requests++;
      if (delay) await pause(delay);
      if (fail) { res.status(503).json({ error: "Intentional browser-test failure" }); return; }
    }
    next();
  }, module.router);
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  chrome = spawn("/repl/tools/bin/chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${path.join(temp, "profile")}`, "about:blank"], { stdio: "ignore" });
  let debugPort;
  for (let i = 0; i < 100; i++) {
    try { debugPort = (await readFile(path.join(temp, "profile/DevToolsActivePort"), "utf8")).split("\n")[0]; break; } catch { await pause(100); }
  }
  assert.ok(debugPort, "Chromium did not start");
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(resolve => socket.once("open", resolve));
  let id = 0;
  const pending = new Map(), runtimeErrors = [];
  socket.on("message", raw => {
    const message = JSON.parse(raw);
    if (message.id) {
      const p = pending.get(message.id);
      if (p) { pending.delete(message.id); message.error ? p.reject(message.error) : p.resolve(message.result); }
    } else if (message.method === "Runtime.exceptionThrown") runtimeErrors.push(message.params.exceptionDetails);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const wait = async (expression, label) => {
    for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await pause(100); }
    throw Error(`Browser assertion timed out: ${label}\n${await evaluate("document.body.innerText.slice(0,1000)")}\n${JSON.stringify(runtimeErrors)}`);
  };
  const click = async testId => evaluate(`document.querySelector('[data-testid="${testId}"]').click()`);
  const input = async (testId, value) => evaluate(`(()=>{const e=document.querySelector('[data-testid="${testId}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__lastOverview=null;const fetchOriginal=window.fetch.bind(window);window.fetch=async(...args)=>{const r=await fetchOriginal(...args);if(String(args[0]).includes("/analytics/executive-overview")&&r.ok){r.clone().json().then(data=>window.__lastOverview={url:String(args[0]),data});}return r;};` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  delay = 600;
  await send("Page.navigate", { url });
  await wait(`!!document.querySelector('[aria-label="Loading executive overview"]')`, "loading skeleton");
  await wait(`!!document.querySelector('[data-testid="comparison-revenue"]')`, "initial dashboard");
  delay = 0;
  assert.equal(await evaluate(`document.querySelectorAll(".overview-kpi").length`), 5, "Five KPI cards");
  assert.ok(await evaluate(`document.querySelectorAll(".recharts-surface").length>=4`), "Charts render");
  assert.deepEqual(
    await evaluate(`[...document.querySelector('[data-testid="select-dashboard-location"]').options].map(option=>option.textContent)`),
    ["All locations", "Hoora", "Muharraq", "Juffair", "Isa Town", "Zallaq", "Riffa", "Nuwaidrat", "Budaiya"],
    "Restaurant selector contains only the eight confirmed branches",
  );
  assert.ok(await evaluate(`document.querySelectorAll('[data-testid="table-location-performance"] tbody tr').length<=8`), "Only confirmed branches are ranked");
  assert.ok(await evaluate(`document.body.innerText.includes("historical or support locations")`), "Other posted locations are disclosed, not silently reclassified");
  await evaluate(`(()=>{const e=document.querySelector('[data-testid="select-dashboard-location"]');e.value="Hoora";e.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await wait(`window.__lastOverview?.data.location==="Hoora" && document.querySelector("footer")?.innerText.includes("Hoora")`, "location refresh");
  assert.equal(await evaluate(`document.querySelector('[data-testid="grid-floor-tables"]').children.length`), await evaluate("window.__lastOverview.data.operations.totalTables"), "Table occupancy grid consumes actual rows");
  const monthStart = await evaluate('window.__lastOverview.data.businessDate.slice(0,7)+"-01"');
  await click("button-period-mtd");
  await wait(`window.__lastOverview?.data.range.from===${JSON.stringify(monthStart)} && !!document.querySelector('[data-testid="comparison-revenue"]')`, "month filter");
  assert.ok(await evaluate(`document.querySelector('[data-testid="comparison-revenue"]').innerText.includes(window.__lastOverview.data.summary.revenue.toLocaleString("en-BH",{minimumFractionDigits:3,maximumFractionDigits:3}))`), "Rendered revenue matches the live route response");
  assert.equal(await evaluate(`document.querySelectorAll('[data-testid^="button-compare-"]').length`), 0, "Comparison selector is removed");
  assert.equal(await evaluate(`document.querySelectorAll('[data-testid^="input-compare-"]').length`), 0, "Custom comparison date inputs are removed");
  assert.equal(await evaluate(`document.querySelectorAll('[data-testid^="button-granularity-"]').length`), 0, "Trend granularity controls are removed");
  assert.ok(await evaluate(`window.__lastOverview?.url.includes("granularity=day")`), "Charts retain daily granularity without the removed controls");
  await click("button-pnl-view-time");
  await click("button-pnl-metric-cogs");
  await click("button-location-metric-orders");
  await click("row-location-performance-0");
  await wait(`!!document.querySelector('[data-testid="location-drilldown"]')`, "location drilldown");
  await click("button-location-back");
  await input("input-range-from", "2030-01-01");
  await wait(`document.body.innerText.includes("Results are paused")`, "invalid range warning");
  const pausedRequests = requests;
  await pause(250);
  assert.equal(requests, pausedRequests, "Invalid ranges must not issue API requests");
  assert.equal(await evaluate(`document.querySelector('[data-testid="button-refresh-overview"]').disabled`), true);
  await input("input-range-from", "2026-10-01");
  await input("input-range-to", "2026-10-26");
  await wait(`window.__lastOverview?.data.range.from==="2026-10-01" && window.__lastOverview?.data.range.to==="2026-10-26" && document.body.innerText.includes("Previous equal-length period")`, "fixed previous-period comparison");
  // Capture settled charts, not intermediate Recharts animation frames.
  await pause(1800);
  for (const width of [1440, 1024, 768]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await pause(300);
    assert.ok(await evaluate(`document.documentElement.scrollWidth<=window.innerWidth+1`), `No page overflow at ${width}px`);
    await evaluate("window.scrollTo(0,0)");
    const shot = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(`/tmp/executive-dashboard-${width}.png`, Buffer.from(shot.data, "base64"));
    for (const [name, position] of [["charts", 1100], ["operations", "document.body.scrollHeight"]]) {
      await evaluate(`window.scrollTo(0,${position})`);
      await pause(150);
      const section = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(`/tmp/executive-dashboard-${width}-${name}.png`, Buffer.from(section.data, "base64"));
    }
  }
  await input("input-range-from", "2020-01-01");
  await input("input-range-to", "2020-01-07");
  await wait(`document.body.innerText.includes("No posted revenue in this range") && document.body.innerText.includes("No posted P&L activity")`, "empty chart states");
  fail = true;
  await click("button-refresh-overview");
  await wait(`document.body.innerText.includes("Overview data unavailable")`, "API error state");
  fail = false;
  await click("button-refresh-overview");
  await wait(`!document.body.innerText.includes("Overview data unavailable")`, "API recovery");
  assert.equal(runtimeErrors.length, 0, JSON.stringify(runtimeErrors));
  console.log("PASS: isolated browser checks — loading, 5 KPIs, charts, actual Hoora month figures, location/date updates, fixed daily grouping and previous-period comparison, removed comparison controls, chart controls, drilldown, invalid dates, empty/error/recovery states and desktop/tablet overflow.");
  console.log("Signed-in application verification remains separate; app authentication was not bypassed.");
} finally {
  socket?.close();
  chrome?.kill("SIGTERM");
  if (chrome) await new Promise(resolve => chrome.once("exit", resolve));
  if (server) await new Promise(resolve => server.close(resolve));
  await client.query("ROLLBACK").catch(() => {});
  await client.end().catch(() => {});
  await rm(temp, { recursive: true, force: true });
}
