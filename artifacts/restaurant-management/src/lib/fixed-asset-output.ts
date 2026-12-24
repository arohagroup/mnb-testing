import JsBarcode from "jsbarcode";
import * as XLSX from "xlsx";

const legacy = (asset: any): string => asset.legacyCode ?? asset.legacy_code ?? "";

export function assetRegisterRows(assets: any[]) {
  return [
    ["Asset No.", "Legacy No.", "Name", "Category", "Department", "Branch", "Purchase Date",
      "Capitalisation Date", "Purchase Value (BHD)", "Vendor", "Assigned To", "Status", "Purchase Approval"],
    ...assets.map(a => [
      a.code, legacy(a), a.name, a.category, a.department ?? "", a.branch,
      a.purchaseDate ?? a.purchase_date ?? "", a.capitalisationDate ?? a.capitalisation_date ?? "",
      Number(a.purchaseValue ?? a.purchase_value ?? 0), a.vendor ?? "", a.assignedTo ?? a.assigned_to ?? "",
      a.status, a.approvalStatus ?? a.approval_status ?? "Approved",
    ]),
  ];
}

export function exportAssetRegister(assets: any[], date: string) {
  const sheet = XLSX.utils.aoa_to_sheet(assetRegisterRows(assets));
  for (let row = 2; row <= assets.length + 1; row += 1) {
    if (sheet[`I${row}`]) sheet[`I${row}`].z = "#,##0.000";
  }
  sheet["!cols"] = [32, 12, 28, 18, 18, 14, 14, 18, 20, 24, 18, 18, 18].map(wch => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Fixed Asset Register");
  XLSX.writeFile(book, `fixed-asset-register_${date}.xlsx`);
}

/** Code 128 barcode of the asset number on a 90 × 40 mm label. Returns false if the pop-up is blocked. */
export function printAssetLabel(asset: any) {
  const popup = window.open("", "_blank", "width=480,height=320");
  if (!popup) return false;
  const doc = popup.document;
  doc.title = String(asset.code);
  const style = doc.createElement("style");
  style.textContent = "@page{size:90mm 40mm;margin:2mm}body{margin:0;text-align:center;font-family:Arial,sans-serif;font-size:9pt}svg{width:100%;height:20mm}p{margin:1mm 0}";
  doc.head.appendChild(style);
  const line = (text: string) => {
    const paragraph = doc.createElement("p");
    paragraph.textContent = text;
    doc.body.appendChild(paragraph);
  };
  line(String(asset.name ?? ""));
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  doc.body.appendChild(svg);
  JsBarcode(svg, String(asset.code), { format: "CODE128", displayValue: false, height: 60, margin: 0 });
  line(String(asset.code));
  if (legacy(asset)) line(`Legacy No. ${legacy(asset)}`);
  popup.focus();
  popup.print();
  return true;
}
