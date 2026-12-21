import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import * as XLSX from "xlsx";
import { HierarchyStatementRows } from "./hierarchy-statement-rows";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

function getBahrainDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

export default function BalanceSheet() {
  const [asOfDate, setAsOfDate] = useState(getBahrainDate);
  const [search, setSearch] = useState("");
  const { data: rows, isLoading, isError } = useQuery({
    queryKey: ["balance-sheet", asOfDate],
    queryFn: () => api.finance.balanceSheet(asOfDate),
  });
  const items: any[] = Array.isArray(rows) ? rows : [];

  const assets      = items.filter(r => r.type === "Assets");
  const liabilities = items.filter(r => r.type === "Liabilities");
  const equity      = items.filter(r => r.type === "Equity");
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matchesSearch = (row: any) => !normalizedSearch ||
    `${row.code ?? ""} ${row.new_code ?? ""} ${row.name ?? ""} ${row.branch ?? ""} ${row.category_name ?? ""} ${row.classification_group_name ?? ""} ${row.account_head_name ?? ""} ${row.account_head_code ?? ""}`.toLocaleLowerCase().includes(normalizedSearch);
  const visibleAssets = assets.filter(matchesSearch);
  const visibleLiabilities = liabilities.filter(matchesSearch);
  const visibleEquity = equity.filter(matchesSearch);
  const matchingCount = visibleAssets.length + visibleLiabilities.length + visibleEquity.length;

  const statementBalance = (r: any) => Number(r.statementBalance ?? r.statement_balance) || 0;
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
      ["Statement of financial position — full statement; text search affects screen rows only"],
      ["As of date", asOfDate],
      ["Balance Check", isBalanced ? "Balanced" : "Check figures"],
      [],
      ["Section", "Classification", "New Code", "Existing Code", "Account Name", "Branch", "Balance (BHD)", "Class", "Account Head", "Head Code"],
      ...sections.flatMap((section) => [
        [section.title],
        ...section.rows.map((row) => [
          section.title,
          row.classification_group_name ?? row.classification ?? "",
          row.new_code ?? "",
          row.code ?? "",
          row.name ?? "",
          row.branch ?? "All Branches",
          statementBalance(row), row.category_name ?? "", row.account_head_name ?? "", row.account_head_code ?? "",
        ]),
        [`Total ${section.title}`, "", "", "", "", "", section.total],
        [],
      ]),
      ["Balance Check", "", "", "", "", "", isBalanced ? "Balanced" : "Check figures"],
      ["Total Assets", "", "", "", "", "", totalAssets],
      ["Total Liabilities", "", "", "", "", "", totalLiabilities],
      ["Total Equity", "", "", "", "", "", totalEquity],
      ["Liabilities + Equity", "", "", "", "", "", totalLiabilities + totalEquity],
      ["Difference", "", "", "", "", "", totalAssets - totalLiabilities - totalEquity],
    ]);
    worksheet["!cols"] = [{ wch: 22 }, { wch: 26 }, { wch: 12 }, { wch: 18 }, { wch: 48 }, { wch: 22 }, { wch: 22 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Balance Sheet");
    XLSX.writeFile(workbook, `balance-sheet-as-of-${asOfDate}.xlsx`);
  };

  const Section = ({ title, rows, total, colorClass }: { title: string; rows: any[]; total: number; colorClass: string }) => (
    <Card className="rounded-2xl border overflow-hidden">
      <div className={`px-6 py-4 border-b ${colorClass}`}>
        <h2 className="font-semibold">{title}</h2>
      </div>
      <div className="divide-y">
        <HierarchyStatementRows
          rows={rows}
          amount={statementBalance}
          format={fmtBHD}
          emptyText={normalizedSearch ? "No matching accounts in this section." : "No accounts in this section."}
        />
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
          <p className="text-muted-foreground text-sm mt-0.5">Statement of financial position as of the selected date</p>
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
              {normalizedSearch
                ? isBalanced ? "Full statement · Balanced" : "Full statement · Difference"
                : isBalanced ? "✓ Balanced" : "⚠ Check figures"}
            </div>
          )}
        </div>
      </div>

      <Card className="rounded-2xl border p-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">As of date</span>
            <Input
              aria-label="Balance sheet as-of date"
              type="date"
              value={asOfDate}
              onChange={(event) => setAsOfDate(event.target.value)}
              className="w-48"
            />
          </label>
          <label className="grid min-w-[240px] flex-1 gap-1.5 text-sm">
            <span className="font-medium">Search accounts</span>
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search Balance Sheet accounts"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by account name or code"
                className="pl-9"
              />
            </span>
          </label>
          <p className="pb-2 text-xs text-muted-foreground">
            {normalizedSearch
              ? `${matchingCount} matching account${matchingCount === 1 ? "" : "s"}; totals remain for the full statement.`
              : `${items.length} accounts`}
          </p>
        </div>
      </Card>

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
          <Section title="Assets" rows={visibleAssets} total={totalAssets} colorClass="bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400"/>
          <div className="space-y-6">
            <Section title="Liabilities" rows={visibleLiabilities} total={totalLiabilities} colorClass="bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-400"/>
            <Section title="Equity" rows={visibleEquity} total={totalEquity} colorClass="bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400"/>
          </div>
        </div>
      )}

      {!isLoading && !isError && items.length > 0 && (
        <Card className="rounded-2xl border p-6 bg-muted/20">
          <div className="flex justify-between items-center">
            <p className="font-bold text-lg">
              Assets = Liabilities + Equity
            </p>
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
