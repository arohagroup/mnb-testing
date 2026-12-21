import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Download, ExternalLink, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import * as XLSX from "xlsx";
import { groupReportRows } from "@/lib/account-hierarchy";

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
  const [branch, setBranch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [group, setGroup] = useState("");
  const { data: branches = [], isError: branchesError } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const { data: rows, isLoading, isError } = useQuery({
    queryKey: ["trial-balance", reportMonth, branch, dateFrom, dateTo],
    enabled: !invalidRange,
    queryFn: () => branch || dateFrom || dateTo
      ? api.finance.trialBalance(reportMonth, { branch, dateFrom, dateTo })
      : api.finance.trialBalance(reportMonth),
  });
  const [expandedTypes, setExpandedTypes] = useState<Record<string, boolean>>({});

  const report: any[] = Array.isArray(rows) ? rows : [];
  const groups = groupReportRows(report, TYPE_ORDER);
  const options = groups.flatMap(category => [category, ...category.classifications.flatMap(c => [c, ...c.heads.filter(head => head.name)])]);
  const items = group ? options.find(option => option.key === group)?.rows ?? [] : report;
  const ledgerFilters = new URLSearchParams();
  if (branch) ledgerFilters.set("branch", branch);
  if (dateFrom) ledgerFilters.set("dateFrom", dateFrom);
  if (dateTo) ledgerFilters.set("dateTo", dateTo);
  const showLevel = (depth: number) => setExpandedTypes(Object.fromEntries(groups.flatMap(category => [
    [category.key, depth > 1], ...category.classifications.flatMap(c => [[c.key, depth > 2], ...c.heads.map(h => [h.key, depth > 3])]),
  ])));
  const searchQuery = accountSearch.trim().toLowerCase();
  const hasSearch = searchQuery.length > 0;
  const [selectedYear, selectedMonth] = reportMonth.split("-").map(Number);
  const selectedMonthName = new Intl.DateTimeFormat(undefined, { month: "long" })
    .format(new Date(selectedYear, selectedMonth - 1, 1));
  const selectedMonthEnd = new Date(selectedYear, selectedMonth, 0).getDate();
  const fiscalYearStart = selectedMonth >= 4 ? selectedYear : selectedYear - 1;
  const ptdRangeLabel = `1–${selectedMonthEnd} ${selectedMonthName} ${selectedYear}`;
  const ytdRangeLabel = `1 April ${fiscalYearStart}–${selectedMonthEnd} ${selectedMonthName} ${selectedYear}`;

  // Subtotals use the underlying leaves, never other subtotal rows.
  const allGroups = groupReportRows(items, TYPE_ORDER);
  const visibleRows = hasSearch
    ? items.filter((account) =>
        [account.code, account.new_code, account.name, account.branch, account.type, account.category_code, account.category_name, account.classification_group_code, account.classification_group_name, account.account_head_code, account.account_head_name]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(searchQuery)))
    : items;
  const visibleGroups = groupReportRows(visibleRows, TYPE_ORDER);
  const visibleAccountCount = visibleRows.length;
  const exportAccounts = allGroups.flatMap((category) => category.classifications.flatMap((classification) => classification.rows));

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
  const equal = (dr: number, cr: number) => Math.round(dr * 1000) === Math.round(cr * 1000);
  const isBalanced = equal(totalDebit, totalCredit) && equal(totalOpeningDebit, totalOpeningCredit) &&
    equal(items.reduce((s,r) => s + pd(r), 0), items.reduce((s,r) => s + pc(r), 0));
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
      ["Trial Balance", branch || "All Branches", dateFrom || "Inception", dateTo || "Latest", options.find(o => o.key === group)?.name ?? "All groups"],
      ["Report Month", reportMonth],
      ["PTD Range", ptdRangeLabel],
      ["YTD Range", ytdRangeLabel],
      [],
      [
        "Category",
        "Classification",
        "New Code",
        "Existing Code",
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
        "YTD Net (BHD)", "Account Head", "Class Code", "Group Code", "Head Code",
      ],
      ...exportAccounts.map((row) => [
        row.category_name ?? row.type ?? "",
        row.classification_group_name ?? row.classification ?? "",
        row.new_code ?? "",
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
        ytd(row), row.account_head_name ?? "", row.category_code ?? "", row.classification_group_code ?? "", row.account_head_code ?? "",
      ]),
      [
        "TOTAL",
        "",
        "",
        "",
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
      { wch: 22 }, { wch: 24 }, { wch: 12 }, { wch: 14 }, { wch: 34 }, { wch: 20 }, { wch: 22 },
      ...Array.from({ length: 8 }, () => ({ wch: 20 })), { wch: 34 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    ];
    worksheet["!autofilter"] = { ref: `A6:S${6 + exportAccounts.length}` };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Trial Balance");
    XLSX.writeFile(workbook, `trial-balance-${reportMonth}.xlsx`);
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Trial Balance</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Amounts in BHD. Dates filter opening, period and closing balances. PTD and YTD use the selected month independently.</p>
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
          {!isLoading && !group && items.length > 0 && (
            <div className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${isBalanced ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
              {isBalanced ? "✓ Balanced" : "⚠ Out of Balance"}
            </div>
          )}
          </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3">
        <label className="text-sm">Outlet <select className="rounded-lg border bg-background p-2" value={branch} onChange={e => { setBranch(e.target.value); setGroup(""); }}>
          <option value="">All Branches</option>
          {branches.filter(b => b !== "All Branches").map(b => <option key={b} value={b}>{b}</option>)}
        </select></label>
        {branchesError && <span role="alert">Outlet list unavailable</span>}
        <label className="text-sm">From <input type="date" className="rounded-lg border bg-background p-2" value={dateFrom} onChange={e => {setDateFrom(e.target.value); setGroup("");}} /></label>
        <label className="text-sm">To <input type="date" className="rounded-lg border bg-background p-2" value={dateTo} onChange={e => {setDateTo(e.target.value); setGroup("");}} /></label>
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

      {branch && <p className="text-xs text-muted-foreground">Shared accounts include only posted outlet activity. Unallocated opening balances remain consolidated.</p>}
      {invalidRange && <p role="alert">From date must not follow To date.</p>}
      {!invalidRange && !isError && !isLoading && <>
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
            placeholder="Search by new or existing code, name, category…"
            value={accountSearch}
            onChange={(event) => {
              setAccountSearch(event.target.value);
              setExpandedTypes({});
            }}
            className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select aria-label="Filter account group" className="h-9 max-w-full rounded-lg border bg-background px-2 text-sm sm:max-w-56" value={group} onChange={e => { setGroup(e.target.value); showLevel(4); }}>
            <option value="">All groups</option>
            {options.map(o => <option key={o.key} value={o.key}>{o.code} {o.name}</option>)}
          </select>
          <select aria-label="Show through level" className="h-9 rounded-lg border bg-background px-2 text-sm" value="" onChange={e => showLevel(Number(e.target.value))}>
            <option value="" disabled>Show through…</option>
            {["Class", "Group", "Account head", "Posting account"].map((name,i) => <option key={name} value={i+1}>L{i+1} · {name}</option>)}
          </select>
          <Button type="button" variant="outline" size="sm" className="h-8"
            onClick={() => showLevel(4)}>
            Expand all
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-8"
            onClick={() => showLevel(1)}>
            Collapse all
          </Button>
        </div>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {hasSearch
            ? `${visibleAccountCount} matching account${visibleAccountCount === 1 ? "" : "s"}`
            : `${items.length} accounts`}
        </p>
      </div>

      </>}
      {invalidRange ? null : isLoading ? (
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
          <div className="native-table-scroll overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">New Code</th>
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
                {visibleGroups.map((category) => {
                  const categoryOpen = expandedTypes[category.key] ?? hasSearch;
                  return (
                  <React.Fragment key={category.key}>
                    <SubtotalRow
                      level={1}
                      label={category.name}
                      code={category.code}
                      count={category.rows.length}
                      rows={category.rows}
                      open={categoryOpen}
                      testId={`button-trial-balance-group-${category.name.toLowerCase().replaceAll(" ", "-")}`}
                      onToggle={() => setExpandedTypes((current) => ({ ...current, [category.key]: !categoryOpen }))}
                      totals={{ od, oc, pd, pc, cd, cc, ptd, ytd }}
                    />
                    {categoryOpen && category.classifications.map((classification) => {
                      const classificationOpen = expandedTypes[classification.key] ?? true;
                      return (
                        <React.Fragment key={classification.key}>
                          <SubtotalRow
                            level={2}
                            label={classification.name}
                            code={classification.code}
                            count={classification.rows.length}
                            rows={classification.rows}
                            open={classificationOpen}
                            onToggle={() => setExpandedTypes((current) => ({ ...current, [classification.key]: !classificationOpen }))}
                            totals={{ od, oc, pd, pc, cd, cc, ptd, ytd }}
                          />
                          {classificationOpen && classification.heads.map(head => {
                            const headOpen = !head.name || (expandedTypes[head.key] ?? true);
                            return <React.Fragment key={head.key}>
                            {head.name && <SubtotalRow level={3} label={head.name} code={head.code} count={head.rows.length}
                              rows={head.rows} open={headOpen} totals={{ od, oc, pd, pc, cd, cc, ptd, ytd }}
                              onToggle={() => setExpandedTypes(current => ({ ...current, [head.key]: !headOpen }))} />}
                            {headOpen && head.rows.map((r: any) => (
                            <tr key={r.id} className="hover:bg-muted/10">
                              <td className="py-2.5 pl-20 pr-4 font-mono text-xs">
                                <span className="font-semibold text-foreground">{r.new_code || r.code}</span>
                                {r.new_code && <span className="block text-[11px] text-muted-foreground">Old {r.code}</span>}
                              </td>
                              <td className="px-4 py-2.5 font-medium">
                                <a
                                  href={`${basePath}/finance/general-ledger?accountId=${encodeURIComponent(String(r.id))}${ledgerFilters.size ? `&${ledgerFilters}` : ""}`}
                                  className="inline-flex items-center gap-1.5 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                                  aria-label={`Open general ledger for ${r.new_code || r.code} ${r.name}`}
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
                            </React.Fragment>;
                          })}
                        </React.Fragment>
                      );
                    })}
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

type Totals = Record<"od" | "oc" | "pd" | "pc" | "cd" | "cc" | "ptd" | "ytd", (row: any) => number>;

function SubtotalRow({ level, label, code, count, rows, open, onToggle, totals, testId }: {
  level: 1 | 2 | 3; label: string; code: string; count: number; rows: any[]; open: boolean;
  onToggle: () => void; totals: Totals; testId?: string;
}) {
  const sum = (select: (row: any) => number) => rows.reduce((total, row) => total + select(row), 0);
  return (
    <tr className={level === 1 ? "bg-muted/30" : "bg-muted/10"}>
      <td colSpan={4} className={`py-2 pr-4 ${level === 1 ? "pl-4" : level === 2 ? "pl-9" : "pl-14"}`}>
        <button
          type="button"
          className={`flex w-full items-center gap-2 text-left text-xs ${level === 1 ? "font-bold uppercase tracking-wide" : "font-semibold"} text-foreground/80`}
          aria-expanded={open}
          data-testid={testId}
          onClick={onToggle}
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          {code && <span className="font-mono font-normal text-muted-foreground">{code}</span>}
          <span>{label}</span>
          <span className="font-normal normal-case tracking-normal text-muted-foreground">
            ({count} {count === 1 ? "account" : "accounts"})
          </span>
        </button>
      </td>
      <td className="px-4 py-2 text-right text-xs font-semibold text-blue-700 dark:text-blue-400">{fmtBHD(sum(totals.od))}</td>
      <td className="px-4 py-2 text-right text-xs font-semibold text-emerald-700 dark:text-emerald-400">{fmtBHD(sum(totals.oc))}</td>
      <td className="px-4 py-2 text-right text-xs font-semibold text-blue-700 dark:text-blue-400">{fmtBHD(sum(totals.pd))}</td>
      <td className="px-4 py-2 text-right text-xs font-semibold text-emerald-700 dark:text-emerald-400">{fmtBHD(sum(totals.pc))}</td>
      <td className="px-4 py-2 text-right text-xs font-bold">{fmtBHD(sum(totals.cd))}</td>
      <td className="px-4 py-2 text-right text-xs font-bold">{fmtBHD(sum(totals.cc))}</td>
      <td className="px-4 py-2 text-right text-xs font-semibold whitespace-nowrap">{fmtMovement(sum(totals.ptd))}</td>
      <td className="px-4 py-2 text-right text-xs font-semibold whitespace-nowrap">{fmtMovement(sum(totals.ytd))}</td>
    </tr>
  );
}
