// Create a new completed QA workbook with the original six sheets plus a before/after comparison.
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const XLSX = createRequire(
  new URL("../artifacts/restaurant-management/package.json", import.meta.url),
)("xlsx");

const BASELINE_PATH = "deliverables/MNB_ERP_Manual_QA_Test_Plan.xlsx";
const WORKBOOK_PATH = "deliverables/MNB_ERP_Manual_QA_Test_Plan_After_Fixes_2026-12-18.xlsx";
const RESULTS_PATH = "/tmp/qa-results.json";
const TESTER = "Senior QA Lead";
const EXECUTION_DATE = "2026-12-18";

const baseline = XLSX.readFile(BASELINE_PATH, { cellFormula: true });
const baselineStatuses = new Map();
const baselineDefects = [];

for (const row of XLSX.utils.sheet_to_json(baseline.Sheets["E2E Test Cases"], { header: 1, defval: "" }).slice(1)) {
  if (row[0]) baselineStatuses.set(String(row[0]), { module: row[1], status: row[9], actual: row[10] });
}
for (const row of XLSX.utils.sheet_to_json(baseline.Sheets["Reconciliation Checks"], { header: 1, defval: "" }).slice(1)) {
  if (row[0]) baselineStatuses.set(String(row[0]), { module: "G. Cross-Module Reconciliation", status: row[5], actual: row[6] });
}
for (const row of XLSX.utils.sheet_to_json(baseline.Sheets["Negative & Multi-Outlet"], { header: 1, defval: "" }).slice(1)) {
  if (row[0]) baselineStatuses.set(String(row[0]), { module: "H. Negative & Multi-Outlet", status: row[5], actual: row[4] });
}
for (const row of XLSX.utils.sheet_to_json(baseline.Sheets["Defect Log"], { header: 1, defval: "" }).slice(1)) {
  if (row[0] && row[1]) baselineDefects.push({
    defectId: row[0], testId: row[1], module: row[2], outlet: row[3], step: row[4],
    expected: row[5], actual: row[6], severity: row[8], assignedTo: row[9], evidence: row[10],
  });
}

// Start from the original template but write to a new file.
execFileSync("node", ["scripts/export-qa-manual-test-plan.mjs", WORKBOOK_PATH], { stdio: "inherit" });

const { results, defects = [] } = JSON.parse(await readFile(RESULTS_PATH, "utf8"));
const wb = XLSX.readFile(WORKBOOK_PATH, { cellFormula: true, cellNF: true });

function setStr(ws, r, c, value) {
  ws[XLSX.utils.encode_cell({ r, c })] = { t: "s", v: String(value ?? "") };
}
function setFormula(ws, r, c, f, v, z) {
  const cell = { t: "n", f, v };
  if (z) cell.z = z;
  ws[XLSX.utils.encode_cell({ r, c })] = cell;
}

// 1. E2E Test Cases (Sheet 3)
const moduleCounts = new Map();
const modulesOrder = [
  "A. Master Setup",
  "B. Vouchers & P2P",
  "C. Inventory & Transfers",
  "D. POS & Cash Closing",
  "E. Ledger Verification",
  "F. Financial & Stock Reports",
  "G. Cross-Module Reconciliation",
  "H. Negative & Multi-Outlet",
];
for (const m of modulesOrder) moduleCounts.set(m, { total: 0, pass: 0, fail: 0, blocked: 0, notRun: 0 });
function tally(mod, status) {
  const m = moduleCounts.get(mod);
  m.total++;
  if (status === "Pass") m.pass++;
  else if (status === "Fail") m.fail++;
  else if (status === "Blocked") m.blocked++;
  else m.notRun++;
}

{
  const ws = wb.Sheets["E2E Test Cases"];
  const range = XLSX.utils.decode_range(ws["!ref"]);
  for (let r = 1; r <= range.e.r; r++) {
    const testId = ws[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    const mod = ws[XLSX.utils.encode_cell({ r, c: 1 })]?.v;
    if (!testId || !results[testId]) continue;
    const entry = results[testId];
    setStr(ws, r, 9, entry.status);
    setStr(ws, r, 10, entry.actual);
    setStr(ws, r, 11, TESTER);
    setStr(ws, r, 12, EXECUTION_DATE);
    const prior = baselineStatuses.get(String(testId));
    const priorLabel = prior ? `; prior status ${prior.status}` : "";
    setStr(ws, r, 13, `${entry.defectId ? `${entry.defectId}; ` : ""}Retested through NEON_DATABASE_URL ${EXECUTION_DATE}${priorLabel}`);
    tally(mod, entry.status);
  }
}

// 2. Reconciliation Checks (Sheet 4)
{
  const ws = wb.Sheets["Reconciliation Checks"];
  const range = XLSX.utils.decode_range(ws["!ref"]);
  for (let r = 1; r <= range.e.r; r++) {
    const testId = ws[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    if (!testId || !results[testId]) continue;
    const entry = results[testId];
    setStr(ws, r, 4, entry.status === "Pass" ? "BHD 0.000" : entry.status === "Blocked" ? "N/A (Blocked)" : "Variance / Failed");
    setStr(ws, r, 5, entry.status);
    setStr(ws, r, 6, `${entry.actual} [Tester: ${TESTER}, Date: ${EXECUTION_DATE}]`);
    tally("G. Cross-Module Reconciliation", entry.status);
  }
}

// 3. Negative & Multi-Outlet (Sheet 5)
{
  const ws = wb.Sheets["Negative & Multi-Outlet"];
  const range = XLSX.utils.decode_range(ws["!ref"]);
  for (let r = 1; r <= range.e.r; r++) {
    const testId = ws[XLSX.utils.encode_cell({ r, c: 0 })]?.v;
    if (!testId || !results[testId]) continue;
    const entry = results[testId];
    setStr(ws, r, 4, entry.actual);
    setStr(ws, r, 5, entry.status);
    setStr(ws, r, 7, entry.defectId ? `${entry.defectId} (${TESTER}, ${EXECUTION_DATE})` : `Verified via NEON_DATABASE_URL (${TESTER}, ${EXECUTION_DATE})`);
    tally("H. Negative & Multi-Outlet", entry.status);
  }
}

// 4. Defect Log (Sheet 6): preserve and close prior defects when their rerun passes.
{
  const ws = wb.Sheets["Defect Log"];
  const closedIds = new Set();
  baselineDefects.forEach((d, idx) => {
    const r = idx + 1;
    const retest = results[d.testId];
    const verified = retest?.status === "Pass";
    if (verified) closedIds.add(String(d.defectId));
    setStr(ws, r, 0, d.defectId);
    setStr(ws, r, 1, d.testId);
    setStr(ws, r, 2, d.module);
    setStr(ws, r, 3, d.outlet);
    setStr(ws, r, 4, d.step);
    setStr(ws, r, 5, d.expected);
    setStr(ws, r, 6, `Prior failure: ${d.actual}\nRerun: ${retest?.actual ?? "Not rerun"}`);
    setStr(ws, r, 7, verified ? "Verified/Closed" : "Open");
    setStr(ws, r, 8, d.severity);
    setStr(ws, r, 9, d.assignedTo || "Engineering Team");
    setStr(ws, r, 10, `Prior evidence: ${d.evidence}\nRerun evidence: full suite via NEON_DATABASE_URL on ${EXECUTION_DATE}; ${d.testId} ${retest?.status ?? "Not rerun"}.`);
    setStr(ws, r, 11, verified ? `Verified (${EXECUTION_DATE})` : "Pending Fix");
  });
  defects.forEach((d, idx) => {
    const r = baselineDefects.length + idx + 1;
    setStr(ws, r, 0, d.defectId);
    setStr(ws, r, 1, d.testId);
    setStr(ws, r, 2, d.module);
    setStr(ws, r, 3, d.outlet);
    setStr(ws, r, 4, d.step);
    setStr(ws, r, 5, d.expected);
    setStr(ws, r, 6, d.actual);
    setStr(ws, r, 7, d.status);
    setStr(ws, r, 8, d.severity);
    setStr(ws, r, 9, "Engineering Team");
    setStr(ws, r, 10, d.evidence);
    setStr(ws, r, 11, "Pending Fix");
  });
  for (let r = baselineDefects.length + defects.length + 1; r <= 15; r++) {
    for (let c = 0; c < 12; c++) setStr(ws, r, c, "");
  }
}

// Before/After comparison sheet. Original six sheets retain the same names and columns.
{
  const rows = [
    ["Before vs After QA Status", "", "", "", `Rerun date: ${EXECUTION_DATE}`, `Tester: ${TESTER}`],
    ["Test ID", "Module", "Before Fixes", "After Fixes", "Result", "Rerun Evidence"],
  ];
  for (const [testId, current] of Object.entries(results)) {
    const prior = baselineStatuses.get(testId) ?? {};
    const wasFailed = prior.status === "Fail" || prior.status === "Blocked";
    rows.push([
      testId,
      current.module ?? prior.module ?? "",
      prior.status || "Not Run",
      current.status,
      wasFailed && current.status === "Pass" ? "Fixed and verified" : current.status === "Pass" ? "Passed" : current.status,
      current.actual,
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 14 }, { wch: 34 }, { wch: 16 }, { wch: 16 }, { wch: 22 }, { wch: 90 }];
  ws["!autofilter"] = { ref: ws["!ref"] };
  ws["!freeze"] = { xSplit: 0, ySplit: 2 };
  XLSX.utils.book_append_sheet(wb, ws, "Before vs After");
}

// 5. Execution Summary (Sheet 2) — restore ALL live dynamic formulas + cached numeric values
{
  const ws = wb.Sheets["Execution Summary"];
  let tot = { total: 0, pass: 0, fail: 0, blocked: 0, notRun: 0 };
  modulesOrder.forEach((mod, i) => {
    const r = 4 + i; // 0-based row 4 = Excel row 5
    const rowNum = r + 1;
    const m = moduleCounts.get(mod);
    tot.total += m.total; tot.pass += m.pass; tot.fail += m.fail; tot.blocked += m.blocked; tot.notRun += m.notRun;
    if (i < 6) {
      setFormula(ws, r, 1, `COUNTIF('E2E Test Cases'!B2:B100,"${mod}")`, m.total);
      setFormula(ws, r, 2, `COUNTIFS('E2E Test Cases'!B2:B100,"${mod}",'E2E Test Cases'!J2:J100,"Pass")`, m.pass);
      setFormula(ws, r, 3, `COUNTIFS('E2E Test Cases'!B2:B100,"${mod}",'E2E Test Cases'!J2:J100,"Fail")`, m.fail);
      setFormula(ws, r, 4, `COUNTIFS('E2E Test Cases'!B2:B100,"${mod}",'E2E Test Cases'!J2:J100,"Blocked")`, m.blocked);
    } else if (i === 6) {
      setFormula(ws, r, 1, `COUNTA('Reconciliation Checks'!A2:A50)`, m.total);
      setFormula(ws, r, 2, `COUNTIF('Reconciliation Checks'!F2:F50,"Pass")`, m.pass);
      setFormula(ws, r, 3, `COUNTIF('Reconciliation Checks'!F2:F50,"Fail")`, m.fail);
      setFormula(ws, r, 4, `COUNTIF('Reconciliation Checks'!F2:F50,"Blocked")`, m.blocked);
    } else {
      setFormula(ws, r, 1, `COUNTA('Negative & Multi-Outlet'!A2:A50)`, m.total);
      setFormula(ws, r, 2, `COUNTIF('Negative & Multi-Outlet'!F2:F50,"Pass")`, m.pass);
      setFormula(ws, r, 3, `COUNTIF('Negative & Multi-Outlet'!F2:F50,"Fail")`, m.fail);
      setFormula(ws, r, 4, `COUNTIF('Negative & Multi-Outlet'!F2:F50,"Blocked")`, m.blocked);
    }
    setFormula(ws, r, 5, `B${rowNum}-C${rowNum}-D${rowNum}-E${rowNum}`, m.notRun);
    setFormula(ws, r, 6, `IF(B${rowNum}=0,0,C${rowNum}/B${rowNum})`, m.total ? m.pass / m.total : 0, "0.0%");
  });

  // Row 13 (0-based 12): TOTAL
  setFormula(ws, 12, 1, "SUM(B5:B12)", tot.total);
  setFormula(ws, 12, 2, "SUM(C5:C12)", tot.pass);
  setFormula(ws, 12, 3, "SUM(D5:D12)", tot.fail);
  setFormula(ws, 12, 4, "SUM(E5:E12)", tot.blocked);
  setFormula(ws, 12, 5, "SUM(F5:F12)", tot.notRun);
  setFormula(ws, 12, 6, "IF(B13=0,0,C13/B13)", tot.total ? tot.pass / tot.total : 0, "0.0%");

  // Open Defects by Severity (Excel rows 16-20 => 0-based 15-19)
  const sevs = ["Sev-1", "Sev-2", "Sev-3", "Sev-4"];
  sevs.forEach((s, idx) => {
    const priorOpen = baselineDefects.filter(d => results[d.testId]?.status !== "Pass" && d.severity === s).length;
    const cnt = priorOpen + defects.filter(d => d.status === "Open" && d.severity === s).length;
    setFormula(ws, 15 + idx, 1, `COUNTIFS('Defect Log'!H2:H200,"Open",'Defect Log'!I2:I200,"${s}")`, cnt);
  });
  const openPrior = baselineDefects.filter(d => results[d.testId]?.status !== "Pass").length;
  setFormula(ws, 19, 1, "SUM(B16:B19)", openPrior + defects.filter(d => d.status === "Open").length);
}

XLSX.writeFile(wb, WORKBOOK_PATH);

// Verify formulas + cached values survived write
const verify = XLSX.readFile(WORKBOOK_PATH, { cellFormula: true });
const s = verify.Sheets["Execution Summary"];
console.log("VERIFIED SUMMARY TOTAL:", {
  total: { f: s.B13?.f, v: s.B13?.v },
  pass: { f: s.C13?.f, v: s.C13?.v },
  fail: { f: s.D13?.f, v: s.D13?.v },
  blocked: { f: s.E13?.f, v: s.E13?.v },
  notRun: { f: s.F13?.f, v: s.F13?.v },
  passRate: { f: s.G13?.f, v: s.G13?.v },
  sev1: { f: s.B16?.f, v: s.B16?.v },
  sev3: { f: s.B18?.f, v: s.B18?.v },
  totalDefects: { f: s.B20?.f, v: s.B20?.v },
  sheets: verify.SheetNames,
  closedPriorDefects: baselineDefects.filter(d => results[d.testId]?.status === "Pass").length,
  output: WORKBOOK_PATH,
});
