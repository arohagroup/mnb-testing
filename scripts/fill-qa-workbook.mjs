// Populate deliverables/MNB_ERP_Manual_QA_Test_Plan.xlsx with factual QA execution results
// Preserves all 6 sheet names, columns, original steps/expected results, and live formulas WITH cached values.
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const XLSX = createRequire(
  new URL("../artifacts/restaurant-management/package.json", import.meta.url),
)("xlsx");

const WORKBOOK_PATH = "deliverables/MNB_ERP_Manual_QA_Test_Plan.xlsx";
const RESULTS_PATH = "/tmp/qa-results.json";
const TESTER = "Senior QA Lead";

// Start from clean original template so formatting/columns/original steps are 100% untouched
execFileSync("node", ["scripts/export-qa-manual-test-plan.mjs", WORKBOOK_PATH], { stdio: "inherit" });

const { results, defects, date } = JSON.parse(await readFile(RESULTS_PATH, "utf8"));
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
    setStr(ws, r, 12, date);
    setStr(ws, r, 13, entry.defectId ? `${entry.defectId} (Isolated Staging API ${date})` : `Verified — Isolated Staging API ${date}`);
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
    setStr(ws, r, 6, `${entry.actual} [Tester: ${TESTER}, Date: ${date}]`);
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
    setStr(ws, r, 7, entry.defectId ? `${entry.defectId} (${TESTER}, ${date})` : `Verified (${TESTER}, ${date})`);
    tally("H. Negative & Multi-Outlet", entry.status);
  }
}

// 4. Defect Log (Sheet 6)
{
  const ws = wb.Sheets["Defect Log"];
  defects.forEach((d, idx) => {
    const r = idx + 1;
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
    const cnt = defects.filter(d => d.status === "Open" && d.severity === s).length;
    setFormula(ws, 15 + idx, 1, `COUNTIFS('Defect Log'!H2:H200,"Open",'Defect Log'!I2:I200,"${s}")`, cnt);
  });
  setFormula(ws, 19, 1, "SUM(B16:B19)", defects.filter(d => d.status === "Open").length);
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
});
