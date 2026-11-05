import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Download, ExternalLink, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import * as XLSX from "xlsx";

const fmtBHD = (v: number) => v === 0 ? "—" : `${Number(v).toFixed(3)}`;
const fmtMovement = (value: number) => {
  if (Math.abs(value) < 0.0005) return "—";
  return `${Math.abs(value).toFixed(3)} ${value > 0 ? "Dr" : "Cr"}`;
};
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const TYPE_ORDER = ["Assets","Liabilities","Equity","Revenue","Cost of Goods Sold","Expenses","Other Income","Other Expenses"];

function currentReportMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function TrialBalance() {
  const [reportMonth, setReportMonth] = useState(currentReportMonth);
  const [accountSearch, setAccountSearch] = useState("");
  const { data: rows, isLoading, isError } = useQuery({
    queryKey: ["trial-balance", reportMonth],
    queryFn: () => api.finance.trialBalance(reportMonth),
  });
  const [expandedTypes, setExpandedTypes] = useState<Record<string, boolean>>({});

  const items: any[] = Array.isArray(rows) ? rows : [];
  const searchQuery = accountSearch.trim().toLowerCase();
  const hasSearch = searchQuery.length > 0;
  const [selectedYear, selectedMonth] = reportMonth.split("-").map(Number);
  const selectedMonthName = new Intl.DateTimeFormat(undefined, { month: "long" })
    .format(new Date(selectedYear, selectedMonth - 1, 1));
  const selectedMonthEnd = new Date(selectedYear, selectedMonth, 0).getDate();
  const fiscalYearStart = selectedMonth >= 4 ? selectedYear : selectedYear - 1;
  const ptdRangeLabel = `1–${selectedMonthEnd} ${selectedMonthName} ${selectedYear}`;
  const ytdRangeLabel = `1 April ${fiscalYearStart}–${selectedMonthEnd} ${selectedMonthName} ${selectedYear}`;

  const groupedByType: Record<string,any[]> = {};
  for (const r of items) {
    if (!groupedByType[r.type]) groupedByType[r.type] = [];
    groupedByType[r.type].push(r);
  }
  const filteredByType: Record<string, any[]> = {};
  for (const type of TYPE_ORDER) {
    const accounts = groupedByType[type] ?? [];
    const matches = hasSearch
      ? accounts.filter((account) =>
          [account.code, account.name, account.branch, account.type]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(searchQuery)),
        )
      : accounts;
    if (matches.length) filteredByType[type] = matches;
  }
  const visibleAccountCount = Object.values(filteredByType).reduce((count, accounts) => count + accounts.length, 0);
  const exportAccounts = TYPE_ORDER.flatMap((type) => groupedByType[type] ?? []);

  const cd = (r: any) => Number(r.closingDebit  ?? r.closing_debit)  || 0;
  const cc = (r: any) => Number(r.closingCredit ?? r.closing_credit) || 0;
  const pd = (r: any) => Number(r.periodDebit   ?? r.period_debit)   || 0;
  const pc = (r: any) => Number(r.periodCredit  ?? r.period_credit)  || 0;
  const od = (r: any) => Number(r.openingDebit  ?? r.opening_debit)  || 0;
  const oc = (r: any) => Number(r.openingCredit ?? r.opening_credit) || 0;
  const ptd = (r: any) => Number(r.ptdNet ?? r.ptd_net) || 0;
  const ytd = (r: any) => Number(r.ytdNet ?? r.ytd_net) || 0;
  const totalDebit  = items.reduce((s,r) => s + cd(r), 0);
  const totalCredit = items.reduce((s,r) => s + cc(r), 0);
  const totalOpeningDebit = items.reduce((s,r) => s + od(r), 0);
  const totalOpeningCredit = items.reduce((s,r) => s + oc(r), 0);
  const isBalanced  = Math.abs(totalDebit - totalCredit) < 0.01;
  const downloadTrialBalance = () => {
    const exportOpeningDebit = exportAccounts.reduce((sum, row) => sum + od(row), 0);
    const exportOpeningCredit = exportAccounts.reduce((sum, row) => sum + oc(row), 0);
    const exportPeriodDebit = exportAccounts.reduce((sum, row) => sum + pd(row), 0);
    const exportPeriodCredit = exportAccounts.reduce((sum, row) => sum + pc(row), 0);
    const exportClosingDebit = exportAccounts.reduce((sum, row) => sum + cd(row), 0);
    const exportClosingCredit = exportAccounts.reduce((sum, row) => sum + cc(row), 0);
    const exportPtd = exportAccounts.reduce((sum, row) => sum + ptd(row), 0);
    const exportYtd = exportAccounts.reduce((sum, row) => sum + ytd(row), 0);
    const worksheet = XLSX.utils.aoa_to_sheet([
      ["Trial Balance", ""],
      ["Report Month", reportMonth],
      ["PTD Range", ptdRangeLabel],
      ["YTD Range", ytdRangeLabel],
      [],
      [
        "Code",
        "Account Name",
        "Branch",
        "Type",
        "Opening Debit (BHD)",
        "Opening Credit (BHD)",
        "Period Debit (BHD)",
        "Period Credit (BHD)",
        "Closing Debit (BHD)",
        "Closing Credit (BHD)",
        "PTD Net (BHD)",
        "YTD Net (BHD)",
      ],
      ...exportAccounts.map((row) => [
        row.code ?? "",
        row.name ?? "",
        row.branch ?? "All Branches",
        row.type ?? "",
        od(row),
        oc(row),
        pd(row),
        pc(row),
        cd(row),
        cc(row),
        ptd(row),
        ytd(row),
      ]),
      [
        "TOTAL",
        "",
        "",
        "",
        exportOpeningDebit,
        exportOpeningCredit,
        exportPeriodDebit,
        exportPeriodCredit,
        exportClosingDebit,
        exportClosingCredit,
        exportPtd,
        exportYtd,
      ],
    ]);
    worksheet["!cols"] = [
      { wch: 14 }, { wch: 34 }, { wch: 20 }, { wch: 22 },
      ...Array.from({ length: 8 }, () => ({ wch: 20 })),
    ];
    worksheet["!autofilter"] = { ref: `A6:L${6 + exportAccounts.length}` };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Trial Balance");
    XLSX.writeFile(workbook, `trial-balance-${reportMonth}.xlsx`);
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Trial Balance</h1>
          <p className="text-muted-foreground text-sm mt-0.5">The six existing balance columns are unchanged. PTD and YTD show net posted movement for the selected month and financial year.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={downloadTrialBalance}
            disabled={isLoading || exportAccounts.length === 0}
            data-testid="button-download-trial-balance"
          >
            <Download className="mr-2 h-4 w-4" />
            Download Excel
          </Button>
          {!isLoading && items.length > 0 && (
            <div className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${isBalanced ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
              {isBalanced ? "✓ Balanced" : "⚠ Out of Balance"}
            </div>
          )}
          </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3">
        <label htmlFor="trial-balance-month" className="text-sm font-medium">Month for PTD and YTD</label>
        <input
          id="trial-balance-month"
          type="month"
          value={reportMonth}
          onChange={event => {
            if (/^\d{4}-\d{2}$/.test(event.target.value)) setReportMonth(event.target.value);
          }}
          className="rounded-lg border bg-background px-3 py-2 text-sm"
        />
        <p className="text-xs text-muted-foreground">
          PTD: {ptdRangeLabel} · YTD: {ytdRangeLabel}
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Accounts</p>
          <p className="text-2xl font-bold mt-1">{items.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
          <p className="text-sm text-muted-foreground">Closing Debit</p>
          <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1">BHD {totalDebit.toFixed(3)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Closing Credit</p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">BHD {totalCredit.toFixed(3)}</p>
        </Card>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-background p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            aria-label="Search accounts"
            data-testid="input-trial-balance-search"
            placeholder="Search by account code, name, or type..."
            value={accountSearch}
            onChange={(event) => {
              setAccountSearch(event.target.value);
              setExpandedTypes({});
            }}
            className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {hasSearch
            ? `${visibleAccountCount} matching account${visibleAccountCount === 1 ? "" : "s"}`
            : `${items.length} accounts`}
        </p>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading trial balance…</div>
      ) : isError && rows === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the trial balance. Please try again.
        </Card>
      ) : items.length === 0 ? (
        <Card className="rounded-2xl border p-12 text-center text-muted-foreground">
          No active posting accounts or account balances were found.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Code</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Account Name</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Branch</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Type</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Opening Debit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Opening Credit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Period Debit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Period Credit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Closing Debit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Closing Credit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground" title={`Net posted movement for ${ptdRangeLabel}`}>PTD</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground" title={`Net posted movement from ${ytdRangeLabel}`}>YTD</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {TYPE_ORDER.filter((type) => filteredByType[type]).map((type) => {
                  const isExpanded = expandedTypes[type] ?? hasSearch;
                  const typeAccounts = filteredByType[type];
                  const groupTotal = (select: (row: any) => number) =>
                    typeAccounts.reduce((sum, row) => sum + select(row), 0);
                  return (
                  <React.Fragment key={type}>
                    <tr className="bg-muted/20">
                      <td colSpan={4} className="px-4 py-2">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                          aria-expanded={isExpanded}
                          data-testid={`button-trial-balance-group-${type.toLowerCase().replaceAll(" ", "-")}`}
                          onClick={() => setExpandedTypes((current) => ({ ...current, [type]: !isExpanded }))}
                        >
                          {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          <span>{type}</span>
                          <span className="font-normal normal-case tracking-normal">
                            ({filteredByType[type].length} {filteredByType[type].length === 1 ? "account" : "accounts"})
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-2 text-right text-xs font-semibold text-blue-700 dark:text-blue-400">{fmtBHD(groupTotal(od))}</td>
                      <td className="px-4 py-2 text-right text-xs font-semibold text-emerald-700 dark:text-emerald-400">{fmtBHD(groupTotal(oc))}</td>
                      <td className="px-4 py-2 text-right text-xs font-semibold text-blue-700 dark:text-blue-400">{fmtBHD(groupTotal(pd))}</td>
                      <td className="px-4 py-2 text-right text-xs font-semibold text-emerald-700 dark:text-emerald-400">{fmtBHD(groupTotal(pc))}</td>
                      <td className="px-4 py-2 text-right text-xs font-bold">{fmtBHD(groupTotal(cd))}</td>
                      <td className="px-4 py-2 text-right text-xs font-bold">{fmtBHD(groupTotal(cc))}</td>
                      <td className="px-4 py-2 text-right text-xs font-semibold whitespace-nowrap">{fmtMovement(groupTotal(ptd))}</td>
                      <td className="px-4 py-2 text-right text-xs font-semibold whitespace-nowrap">{fmtMovement(groupTotal(ytd))}</td>
                    </tr>
                    {isExpanded && typeAccounts.map((r: any) => (
                      <tr key={r.id} className="hover:bg-muted/10">
                        <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{r.code}</td>
                        <td className="px-4 py-2.5 font-medium">
                          <a
                            href={`${basePath}/finance/general-ledger?accountId=${encodeURIComponent(String(r.id))}`}
                            className="inline-flex items-center gap-1.5 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                            aria-label={`Open general ledger for ${r.code} ${r.name}`}
                          >
                            {r.name}<ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground text-xs">{r.branch || "All Branches"}</td>
                        <td className="px-4 py-2.5 text-muted-foreground text-xs">{r.type}</td>
                        <td className="px-4 py-2.5 text-right text-blue-700 dark:text-blue-400">{fmtBHD(od(r))}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{fmtBHD(oc(r))}</td>
                        <td className="px-4 py-2.5 text-right text-blue-700 dark:text-blue-400">{fmtBHD(pd(r))}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{fmtBHD(pc(r))}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{fmtBHD(cd(r))}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{fmtBHD(cc(r))}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">{fmtMovement(ptd(r))}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">{fmtMovement(ytd(r))}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                );})}
                {hasSearch && visibleAccountCount === 0 && (
                  <tr><td colSpan={12} className="py-10 text-center text-muted-foreground">No accounts match “{accountSearch.trim()}”.</td></tr>
                )}
              </tbody>
              <tfoot className="bg-muted/30 border-t-2 font-bold">
                <tr>
                  <td colSpan={4} className="px-4 py-3">TOTAL</td>
                  <td className="px-4 py-3 text-right text-blue-700">{totalOpeningDebit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">{totalOpeningCredit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right text-blue-700">{items.reduce((s,r) => s + pd(r), 0).toFixed(3)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">{items.reduce((s,r) => s + pc(r), 0).toFixed(3)}</td>
                  <td className="px-4 py-3 text-right">{totalDebit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right">{totalCredit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right">{fmtMovement(items.reduce((sum, row) => sum + ptd(row), 0))}</td>
                  <td className="px-4 py-3 text-right">{fmtMovement(items.reduce((sum, row) => sum + ytd(row), 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
      {isError && rows !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the trial balance. Showing the last loaded data.</p>
      )}
    </div>
  );
}
