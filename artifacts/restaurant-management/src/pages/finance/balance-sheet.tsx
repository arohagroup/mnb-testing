import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import * as XLSX from "xlsx";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

export default function BalanceSheet() {
  const { data: rows, isLoading, isError } = useQuery({ queryKey: ["balance-sheet"], queryFn: api.finance.balanceSheet });
  const items: any[] = Array.isArray(rows) ? rows : [];

  const assets      = items.filter(r => r.type === "Assets");
  const liabilities = items.filter(r => r.type === "Liabilities");
  const equity      = items.filter(r => r.type === "Equity");

  const statementBalance = (r: any) => Number(r.statement_balance) || 0;
  const totalAssets      = assets.reduce((s,r)      => s + statementBalance(r), 0);
  const totalLiabilities = liabilities.reduce((s,r) => s + statementBalance(r), 0);
  const totalEquity      = equity.reduce((s,r)      => s + statementBalance(r), 0);
  const isBalanced       = Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.001;
  const downloadBalanceSheet = () => {
    const sections = [
      { title: "Assets", rows: assets, total: totalAssets },
      { title: "Liabilities", rows: liabilities, total: totalLiabilities },
      { title: "Equity", rows: equity, total: totalEquity },
    ];
    const worksheet = XLSX.utils.aoa_to_sheet([
      ["Balance Sheet"],
      ["Statement of financial position"],
      ["Balance Check", isBalanced ? "Balanced" : "Check figures"],
      [],
      ["Section", "Account Code", "Account Name", "Balance (BHD)"],
      ...sections.flatMap((section) => [
        [section.title],
        ...section.rows.map((row) => [
          section.title,
          row.code ?? "",
          row.name ?? "",
          statementBalance(row),
        ]),
        [`Total ${section.title}`, "", "", section.total],
        [],
      ]),
      ["Balance Check", "", "", isBalanced ? "Balanced" : "Check figures"],
      ["Total Assets", "", "", totalAssets],
      ["Total Liabilities", "", "", totalLiabilities],
      ["Total Equity", "", "", totalEquity],
      ["Liabilities + Equity", "", "", totalLiabilities + totalEquity],
      ["Difference", "", "", totalAssets - totalLiabilities - totalEquity],
    ]);
    worksheet["!cols"] = [{ wch: 22 }, { wch: 18 }, { wch: 48 }, { wch: 22 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Balance Sheet");
    XLSX.writeFile(workbook, "balance-sheet.xlsx");
  };

  const Section = ({ title, rows, total, colorClass }: { title: string; rows: any[]; total: number; colorClass: string }) => (
    <Card className="rounded-2xl border overflow-hidden">
      <div className={`px-6 py-4 border-b ${colorClass}`}>
        <h2 className="font-semibold">{title}</h2>
      </div>
      <div className="divide-y">
        {rows.map((r: any) => (
          <div key={r.id} className="flex justify-between px-6 py-3 text-sm hover:bg-muted/20">
            <div>
              <p className="font-medium">{r.name}</p>
              <p className="text-xs text-muted-foreground">{r.code}{r.parent_id ? " (sub)" : ""}</p>
            </div>
            <p className="font-semibold">{fmtBHD(statementBalance(r))}</p>
          </div>
        ))}
        <div className="flex justify-between px-6 py-3 bg-muted/20 font-bold text-sm border-t">
          <span>Total {title}</span>
          <span>{fmtBHD(total)}</span>
        </div>
      </div>
    </Card>
  );

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Balance Sheet</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Statement of financial position</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={downloadBalanceSheet}
            disabled={isLoading || items.length === 0}
            data-testid="button-download-balance-sheet"
          >
            <Download className="mr-2 h-4 w-4" />
            Download Excel
          </Button>
          {!isLoading && items.length > 0 && (
            <div className={`px-4 py-2 rounded-xl text-sm font-medium ${isBalanced?"bg-emerald-100 text-emerald-700":"bg-amber-100 text-amber-700"}`}>
              {isBalanced ? "✓ Balanced" : "⚠ Check figures"}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
          <p className="text-sm text-muted-foreground">Total Assets</p>
          <p className="text-xl font-bold text-blue-700 mt-1">{fmtBHD(totalAssets)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-rose-50 dark:bg-rose-900/20">
          <p className="text-sm text-muted-foreground">Total Liabilities</p>
          <p className="text-xl font-bold text-rose-700 mt-1">{fmtBHD(totalLiabilities)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-indigo-50 dark:bg-indigo-900/20">
          <p className="text-sm text-muted-foreground">Total Equity</p>
          <p className="text-xl font-bold text-indigo-700 mt-1">{fmtBHD(totalEquity)}</p>
        </Card>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading balance sheet…</div>
      ) : isError && rows === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the balance sheet. Please try again.
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Section title="Assets" rows={assets} total={totalAssets} colorClass="bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400"/>
          <div className="space-y-6">
            <Section title="Liabilities" rows={liabilities} total={totalLiabilities} colorClass="bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-400"/>
            <Section title="Equity" rows={equity} total={totalEquity} colorClass="bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400"/>
          </div>
        </div>
      )}

      {!isLoading && !isError && items.length > 0 && (
        <Card className="rounded-2xl border p-6 bg-muted/20">
          <div className="flex justify-between items-center">
            <p className="font-bold text-lg">Assets = Liabilities + Equity</p>
            <div className="text-right">
              <p className="font-bold text-lg">{fmtBHD(totalAssets)} = {fmtBHD(totalLiabilities + totalEquity)}</p>
              {!isBalanced && <p className="text-xs text-amber-600">Difference: {fmtBHD(Math.abs(totalAssets - totalLiabilities - totalEquity))}</p>}
            </div>
          </div>
        </Card>
      )}
      {isError && rows !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the balance sheet. Showing the last loaded data.</p>
      )}
    </div>
  );
}
