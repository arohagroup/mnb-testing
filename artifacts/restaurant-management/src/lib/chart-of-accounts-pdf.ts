import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export type ChartOfAccountsPdfRow = {
  accountCode: string;
  name: string;
  type: string;
  classification: string;
  parent: string;
  branch: string;
  balance: number;
  status: string;
  role: string;
  level: number;
};

export function createChartOfAccountsPdf(
  rows: ChartOfAccountsPdfRow[],
  scopeLabel: string,
  generatedAt = new Date(),
) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a3" });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(19);
  doc.setTextColor(23, 32, 51);
  doc.text("Chart of Accounts", 34, 38);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(85, 96, 113);
  doc.text(scopeLabel, 34, 55);
  doc.text(`Generated ${generatedAt.toLocaleString()}`, pageWidth - 34, 38, { align: "right" });
  doc.text(`${rows.length} account${rows.length === 1 ? "" : "s"}`, pageWidth - 34, 55, { align: "right" });

  autoTable(doc, {
    startY: 72,
    head: [["Account code", "Account name", "Type", "Classification", "Parent account", "Branch", "Balance (BHD)", "Status"]],
    body: rows.map(row => [
      row.accountCode || "—",
      `${"  ".repeat(Math.max(0, row.level - 1))}${row.name || "Unnamed account"}\n${row.role} · Level ${row.level}`,
      row.type || "—",
      row.classification || "Needs classification review",
      row.parent || "—",
      row.branch || "—",
      Number.isFinite(Number(row.balance)) ? Number(row.balance).toFixed(3) : "0.000",
      row.status || "—",
    ]),
    theme: "grid",
    margin: { left: 34, right: 34, top: 72, bottom: 34 },
    styles: {
      font: "helvetica",
      fontSize: 9,
      cellPadding: 6,
      overflow: "linebreak",
      textColor: [37, 46, 61],
      lineColor: [220, 225, 232],
      lineWidth: 0.5,
      valign: "middle",
    },
    headStyles: {
      fillColor: [239, 242, 247],
      textColor: [50, 60, 76],
      fontStyle: "bold",
    },
    columnStyles: {
      0: { cellWidth: 90 },
      1: { cellWidth: 255 },
      2: { cellWidth: 120 },
      3: { cellWidth: 145 },
      4: { cellWidth: 145 },
      5: { cellWidth: 105 },
      6: { cellWidth: 130, halign: "right" },
      7: { cellWidth: 90 },
    },
    didDrawPage: data => {
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(110, 119, 132);
      doc.text(
        `Chart of Accounts · Page ${data.pageNumber}`,
        pageWidth - 34,
        pageHeight - 16,
        { align: "right" },
      );
    },
  });

  return doc;
}

export function chartOfAccountsPdfFilename(date = new Date()) {
  const datePart = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  return `chart-of-accounts_${datePart}.pdf`;
}
