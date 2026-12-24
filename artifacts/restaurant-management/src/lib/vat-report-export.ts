import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import {
  formatFils, formatPercent, formatVatDate, periodLabel, toFils, variancePercent,
  type VatLine, type VatRange, type VatStatementRow,
} from "./vat-report";

export type VatExport = {
  companyName: string;
  vatNumber: string;
  period: VatRange | null;
  priorPeriod: VatRange | null;
  notes: string[];
  statement: VatStatementRow[];
  lines: (VatLine & { type: "Output" | "Input" })[];
  priorLines: (VatLine & { type: "Output" | "Input" })[];
};

function headerLines(report: VatExport) {
  return [
    report.companyName,
    report.vatNumber ? `VAT registration: ${report.vatNumber}` : "",
    `Period: ${periodLabel(report.period)}`,
    report.priorPeriod ? `Compared with: ${periodLabel(report.priorPeriod)}` : "",
    "Scope: all branches · Currency: BHD",
    ...report.notes,
  ].filter(Boolean);
}

/** Statement table: numbers stay as fils/percent until each format renders them. */
function statementTable(report: VatExport) {
  const compare = Boolean(report.priorPeriod);
  const head = compare
    ? ["VAT line", "Basis", "Current period", "Prior period", "Variance", "Variance %"]
    : ["VAT line", "Taxable value", "VAT"];
  const body: (string | { fils: number } | { percent: number | null })[][] = [];
  const money = (fils: number) => ({ fils });
  for (const row of report.statement) {
    if (row.kind === "section") { body.push([row.label]); continue; }
    if (!compare) {
      body.push([row.label, row.net === undefined ? "" : money(row.net), money(row.vat ?? 0)]);
      continue;
    }
    for (const [basis, now, before] of [
      ["Taxable value", row.net, row.priorNet],
      ["VAT", row.vat, row.priorVat],
    ] as const) {
      if (now === undefined || before === undefined) continue;
      body.push([row.label, basis, money(now), money(before), money(now - before), { percent: variancePercent(now, before) }]);
    }
  }
  return { head, body };
}

const allLines = (report: VatExport) => [
  ...report.lines.map(line => ({ ...line, window: "Current" })),
  ...report.priorLines.map(line => ({ ...line, window: "Prior" })),
];
const lineHead = ["Period", "VAT type", "Source", "Date", "Reference", "Party", "Taxable value", "VAT"];

function fileName(report: VatExport, extension: string) {
  const period = report.period ? `${report.period.from}_to_${report.period.to}` : "all";
  return `vat-report_${period}${report.priorPeriod ? "_comparison" : ""}.${extension}`;
}

export function buildVatWorkbook(report: VatExport) {
  const { head, body } = statementTable(report);
  const top = [["VAT Report"], ...headerLines(report).map(line => [line]), []];
  const summary = XLSX.utils.aoa_to_sheet([
    ...top,
    head,
    ...body.map(row => row.map(cell => typeof cell === "string" ? cell
      : "fils" in cell ? cell.fils / 1000
      : cell.percent === null ? "N/A" : cell.percent / 100)),
  ]);
  body.forEach((row, r) => row.forEach((cell, c) => {
    if (typeof cell === "string") return;
    const target = summary[XLSX.utils.encode_cell({ r: top.length + 1 + r, c })];
    if (target?.t === "n") target.z = "fils" in cell ? "#,##0.000;(#,##0.000)" : "0.00%";
  }));
  summary["!cols"] = head.map((_, index) => ({ wch: index === 0 ? 34 : 18 }));

  const detail = XLSX.utils.aoa_to_sheet([
    ...top,
    lineHead,
    ...allLines(report).map(line => [
      line.window, line.type, line.source, formatVatDate(line.date), line.reference, line.party,
      toFils(line.netAmount) / 1000, toFils(line.vatAmount) / 1000,
    ]),
  ]);
  allLines(report).forEach((_, r) => [6, 7].forEach(c => {
    const target = detail[XLSX.utils.encode_cell({ r: top.length + 1 + r, c })];
    if (target) target.z = "#,##0.000;(#,##0.000)";
  }));
  detail["!cols"] = [10, 10, 20, 13, 24, 30, 15, 12].map(wch => ({ wch }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summary, "VAT Summary");
  XLSX.utils.book_append_sheet(workbook, detail, "Transactions");
  return workbook;
}

export function downloadVatExcel(report: VatExport) {
  XLSX.writeFile(buildVatWorkbook(report), fileName(report, "xlsx"));
}

export function createVatPdf(report: VatExport) {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("VAT Report", 36, 40);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  let y = 56;
  for (const line of headerLines(report)) {
    const wrapped: string[] = doc.splitTextToSize(line, 520);
    doc.text(wrapped, 36, y);
    y += wrapped.length * 13;
  }

  const { head, body } = statementTable(report);
  const amountFrom = report.priorPeriod ? 2 : 1;
  autoTable(doc, {
    startY: y + 4,
    head: [head],
    body: body.map(row => row.length === 1
      ? [{ content: row[0] as string, colSpan: head.length, styles: { fontStyle: "bold" as const, fillColor: [239, 242, 247] as [number, number, number] } }]
      : row.map(cell => typeof cell === "string" ? cell
        : "fils" in cell ? formatFils(cell.fils) : formatPercent(cell.percent))),
    margin: { left: 36, right: 36 },
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [51, 65, 85] },
    didParseCell: data => {
      if (data.column.index >= amountFrom && data.cell.colSpan === 1) data.cell.styles.halign = "right";
      const label = String((data.row.raw as unknown[])[0]);
      if (label.startsWith("Total") || label.startsWith("Net VAT")) data.cell.styles.fontStyle = "bold";
    },
  });

  autoTable(doc, {
    head: [lineHead],
    body: allLines(report).map(line => [
      line.window, line.type, line.source, formatVatDate(line.date), line.reference, line.party,
      formatFils(toFils(line.netAmount)), formatFils(toFils(line.vatAmount)),
    ]),
    margin: { left: 36, right: 36 },
    styles: { fontSize: 7, cellPadding: 3 },
    headStyles: { fillColor: [51, 65, 85] },
    columnStyles: { 6: { halign: "right" }, 7: { halign: "right" } },
  });
  return doc;
}

export function downloadVatPdf(report: VatExport) {
  createVatPdf(report).save(fileName(report, "pdf"));
}
