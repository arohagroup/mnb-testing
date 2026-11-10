import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { Search } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const INCOME_TYPES = ["Revenue","Other Income"];
const EXPENSE_TYPES = ["Cost of Goods Sold","Expenses","Other Expenses"];

function bahrainToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

function lastCompletedFinancialYearStart() {
  const today = bahrainToday();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return (month >= 4 ? year : year - 1) - 1;
}

export default function PnL() {
  const [accountSearch, setAccountSearch] = useState("");
  const [toDate, setToDate] = useState(bahrainToday);
  const [fromDate, setFromDate] = useState(() => `${bahrainToday().slice(0, 7)}-01`);
  const [reportBranch, setReportBranch] = useState("All Branches");
  const [financialYearStart, setFinancialYearStart] = useState(() => String(lastCompletedFinancialYearStart()));
  const [closeBranch, setCloseBranch] = useState("");
  const [retainedEarningsAccountId, setRetainedEarningsAccountId] = useState("");
  const [createdClose, setCreatedClose] = useState<any>(null);
  const queryClient = useQueryClient();
  const { data: rows, isLoading, isError } = useQuery({
    queryKey: ["pnl", fromDate, toDate, reportBranch],
    queryFn: () => api.finance.pnl(fromDate, toDate, reportBranch),
  });
  const { data: configuredBranches = [] } = useQuery({
    queryKey: ["config", "branches"],
    queryFn: api.config.branches,
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
  });
  const closeBranches = [...new Set(configuredBranches)];
  useEffect(() => {
    if (!closeBranch && closeBranches.length) setCloseBranch(closeBranches[0]);
  }, [closeBranch, configuredBranches]);
  const equityAccounts = accounts.filter((account: any) =>
    account.type === "Equity" &&
    account.status === "Active" &&
    account.is_group_account !== true &&
    account.isGroupAccount !== true &&
    [closeBranch, "All Branches"].includes(String(account.branch ?? "")),
  );
  const createCloseDraft = useMutation({
    mutationFn: api.finance.createYearEndCloseDraft,
    onSuccess: (journal) => {
      setCreatedClose(journal);
      queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
    },
  });
  const allItems: any[] = Array.isArray(rows) ? rows : [];
  const items = reportBranch === "All Branches"
    ? allItems
    : allItems.filter(row =>
        row.branch === reportBranch ||
        row.branch === "All Branches" ||
        Number(row.periodAmount ?? row.period_amount) !== 0
      );

  const income   = items.filter(r => INCOME_TYPES.includes(r.type));
  const expenses = items.filter(r => EXPENSE_TYPES.includes(r.type));
  const searchTerm = accountSearch.trim().toLocaleLowerCase();
  const matchesAccountSearch = (row: any) =>
    !searchTerm || [row.name, row.code, row.type].some(value => String(value ?? "").toLocaleLowerCase().includes(searchTerm));
  const visibleIncome = income.filter(matchesAccountSearch);
  const visibleExpenses = expenses.filter(matchesAccountSearch);

  const amt = (r: any) => Number(r.periodAmount ?? r.period_amount) || 0;
  const totalRevenue  = income.filter(r=>r.type==="Revenue").reduce((s,r)=>s+amt(r),0);
  const totalCOGS     = expenses.filter(r=>r.type==="Cost of Goods Sold").reduce((s,r)=>s+amt(r),0);
  const grossProfit   = totalRevenue - totalCOGS;
  const totalOpex     = expenses.filter(r=>r.type==="Expenses").reduce((s,r)=>s+amt(r),0);
  const totalOtherInc = income.filter(r=>r.type==="Other Income").reduce((s,r)=>s+amt(r),0);
  const totalOtherExp = expenses.filter(r=>r.type==="Other Expenses").reduce((s,r)=>s+amt(r),0);
  const netProfit     = grossProfit - totalOpex + totalOtherInc - totalOtherExp;

  const chartData = [
    { name: "Revenue", value: totalRevenue, fill: "#10b981" },
    { name: "COGS",    value: totalCOGS,    fill: "#f59e0b" },
    { name: "OpEx",    value: totalOpex,    fill: "#ef4444" },
    { name: "Net Profit", value: netProfit, fill: netProfit >= 0 ? "#6366f1" : "#ef4444" },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Profit & Loss</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Income and expenses from posted journal entries for the selected dates.</p>
      </div>

      <Card className="flex flex-wrap items-end gap-4 rounded-2xl border p-4">
        <div className="space-y-1.5">
          <label htmlFor="pnl-branch" className="text-sm font-medium">Branch</label>
          <Select
            value={reportBranch}
            onValueChange={setReportBranch}
          >
            <SelectTrigger
            id="pnl-branch"
            aria-label="P&L branch"
              className="h-9 w-[220px] rounded-lg border bg-background px-3 text-sm shadow-sm"
            >
              <SelectValue placeholder="Select a branch" />
            </SelectTrigger>
            <SelectContent align="start" className="max-h-72 w-[280px]">
              <SelectItem value="All Branches">All Branches</SelectItem>
              {closeBranches.map(branch => <SelectItem key={branch} value={branch}>{branch}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="pnl-from-date" className="text-sm font-medium">From</label>
          <input
            id="pnl-from-date"
            aria-label="P&L from date"
            type="date"
            value={fromDate}
            max={toDate}
            onChange={event => {
              if (!event.target.value) return;
              setFromDate(event.target.value);
              if (event.target.value > toDate) setToDate(event.target.value);
            }}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="pnl-to-date" className="text-sm font-medium">To</label>
          <input
            id="pnl-to-date"
            aria-label="P&L to date"
            type="date"
            value={toDate}
            min={fromDate}
            max={bahrainToday()}
            onChange={event => {
              if (event.target.value && event.target.value >= fromDate) setToDate(event.target.value);
            }}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
        </div>
        <div className="min-w-[240px] flex-1 space-y-1.5">
          <label htmlFor="pnl-account-search" className="text-sm font-medium">Search accounts</label>
          <div className="relative">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="pnl-account-search"
              aria-label="Search P&L accounts"
              type="search"
              value={accountSearch}
              onChange={event => setAccountSearch(event.target.value)}
              placeholder="Search by account name, code, or type…"
              className="h-9 rounded-lg pl-9"
            />
          </div>
        </div>
        <p className="pb-2 text-xs text-muted-foreground">Only posted entries dated in this range are included.</p>
      </Card>

      <Card className="rounded-2xl border p-5">
        <details>
          <summary className="cursor-pointer font-semibold">Prepare a year-end closing draft</summary>
          <p className="mt-3 max-w-3xl text-sm text-muted-foreground">
            Create one draft per branch for a completed April–March year, starting with the oldest unclosed year. It reverses that branch’s posted income and expense activity into an equity account. Creating a draft does not change balances; it must still be approved and posted.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="space-y-1.5 text-sm font-medium">
              <span>Financial year</span>
              <select
                aria-label="Financial year to close"
                value={financialYearStart}
                onChange={event => {
                  setFinancialYearStart(event.target.value);
                  setCreatedClose(null);
                  createCloseDraft.reset();
                }}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm font-normal"
              >
                {Array.from({ length: 10 }, (_, offset) => lastCompletedFinancialYearStart() - offset).map(year => (
                  <option key={year} value={year}>{year}–{year + 1} (Apr–Mar)</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              <span>Branch</span>
              <select
                aria-label="Branch to close"
                value={closeBranch}
                onChange={event => {
                  setCloseBranch(event.target.value);
                  setRetainedEarningsAccountId("");
                  setCreatedClose(null);
                  createCloseDraft.reset();
                }}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm font-normal"
              >
                {closeBranches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              <span>Equity account for retained profit/loss</span>
              <SearchableSelect
                aria-label="Equity account for closing entry"
                value={retainedEarningsAccountId}
                onValueChange={value => {
                  setRetainedEarningsAccountId(value);
                  setCreatedClose(null);
                  createCloseDraft.reset();
                }}
                options={[
                  { value: "", label: "Select an equity account…" },
                  ...equityAccounts.map((account: any) => ({ value: String(account.id), label: `${account.code} — ${account.name}`, searchText: `${account.code} ${account.name}` })),
                ]}
                placeholder="Select an equity account…"
                searchPlaceholder="Search account code or name…"
                className="h-10 rounded-lg font-normal"
              />
            </label>
          </div>
          {!equityAccounts.length && closeBranch && (
            <p className="mt-2 text-sm text-amber-700">
              No active posting Equity account is available for {closeBranch}. Add or activate a compatible Equity account in Chart of Accounts first.
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={!closeBranch || !retainedEarningsAccountId || createCloseDraft.isPending}
              onClick={() => {
                setCreatedClose(null);
                createCloseDraft.mutate({
                  financialYearStart: Number(financialYearStart),
                  branch: closeBranch,
                  retainedEarningsAccountId,
                });
              }}
            >
              {createCloseDraft.isPending ? "Creating draft…" : "Create closing JV draft"}
            </Button>
            <p className="text-xs text-muted-foreground">Create each branch’s draft separately, then submit it for approval and use the normal Post step.</p>
          </div>
          {createCloseDraft.isError && (
            <p role="alert" className="mt-3 text-sm text-destructive">{(createCloseDraft.error as Error).message}</p>
          )}
          {createdClose && (
            <p role="status" className="mt-3 text-sm text-emerald-700">
              Draft {createdClose.no} created for {createdClose.branch}. It has not changed account balances.
            </p>
          )}
        </details>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Total Revenue</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalRevenue)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Gross Profit</p>
          <p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{fmtBHD(grossProfit)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{totalRevenue > 0 ? ((grossProfit/totalRevenue)*100).toFixed(1) : 0}% margin</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">Operating Expenses</p>
          <p className="text-xl font-bold text-red-700 dark:text-red-400 mt-1">{fmtBHD(totalOpex)}</p>
        </Card>
        <Card className={`rounded-2xl border p-5 ${netProfit>=0?"bg-indigo-50 dark:bg-indigo-900/20":"bg-red-50 dark:bg-red-900/20"}`}>
          <p className="text-sm text-muted-foreground">Net Profit</p>
          <p className={`text-xl font-bold mt-1 ${netProfit>=0?"text-indigo-700 dark:text-indigo-400":"text-red-700 dark:text-red-400"}`}>{fmtBHD(netProfit)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{totalRevenue > 0 ? ((netProfit/totalRevenue)*100).toFixed(1) : 0}% net margin</p>
        </Card>
      </div>

      {!isLoading && items.length > 0 && (
        <Card className="rounded-2xl border p-6">
          <h2 className="text-lg font-semibold mb-4">P&L Overview</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border"/>
              <XAxis dataKey="name" className="text-xs"/>
              <YAxis className="text-xs" tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
              <Tooltip formatter={(v:any)=>[fmtBHD(Number(v)),"Amount"]}/>
              <Bar dataKey="value" fill="#6366f1" radius={[4,4,0,0]}>
                {chartData.map((d,i) => (
                  <rect key={i} fill={d.fill}/>
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading P&L…</div>
      ) : isError && rows === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the Profit &amp; Loss report. Please try again.
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Income */}
          <Card className="rounded-2xl border overflow-hidden">
            <div className="px-6 py-4 border-b bg-emerald-50 dark:bg-emerald-900/20">
              <h2 className="font-semibold text-emerald-700 dark:text-emerald-400">Income</h2>
            </div>
            <div className="divide-y">
              {visibleIncome.map((r:any) => (
                <div key={r.id} className="flex justify-between px-6 py-3 text-sm hover:bg-muted/20">
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.code} · {r.type}</p>
                  </div>
                  <p className="font-semibold text-emerald-700">{fmtBHD(amt(r))}</p>
                </div>
              ))}
              {!visibleIncome.length && (
                <p className="px-6 py-4 text-sm text-muted-foreground">
                  {searchTerm ? "No matching income accounts." : "No income accounts for this period."}
                </p>
              )}
              <div className="flex justify-between px-6 py-3 bg-emerald-50/50 font-bold text-sm">
                <span>Total Income</span>
                <span className="text-emerald-700">{fmtBHD(totalRevenue + totalOtherInc)}</span>
              </div>
            </div>
          </Card>

          {/* Expenses */}
          <Card className="rounded-2xl border overflow-hidden">
            <div className="px-6 py-4 border-b bg-red-50 dark:bg-red-900/20">
              <h2 className="font-semibold text-red-700 dark:text-red-400">Expenses</h2>
            </div>
            <div className="divide-y">
              {visibleExpenses.map((r:any) => (
                <div key={r.id} className="flex justify-between px-6 py-3 text-sm hover:bg-muted/20">
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.code} · {r.type}</p>
                  </div>
                  <p className="font-semibold text-red-700">{fmtBHD(amt(r))}</p>
                </div>
              ))}
              {!visibleExpenses.length && (
                <p className="px-6 py-4 text-sm text-muted-foreground">
                  {searchTerm ? "No matching expense accounts." : "No expense accounts for this period."}
                </p>
              )}
              <div className="flex justify-between px-6 py-3 bg-red-50/50 font-bold text-sm">
                <span>Total Expenses</span>
                <span className="text-red-700">{fmtBHD(totalCOGS + totalOpex + totalOtherExp)}</span>
              </div>
            </div>
          </Card>
        </div>
      )}
      {isError && rows !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the Profit &amp; Loss report. Showing the last loaded data.</p>
      )}

      {/* Net profit summary */}
      {!isLoading && items.length > 0 && (
        <Card className={`rounded-2xl border p-6 ${netProfit>=0?"bg-indigo-50 dark:bg-indigo-900/20":"bg-red-50 dark:bg-red-900/20"}`}>
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold">Net Profit / (Loss)</h2>
              <p className="text-sm text-muted-foreground">Revenue − COGS − Operating Expenses + Other Income − Other Expenses</p>
            </div>
            <p className={`text-3xl font-bold ${netProfit>=0?"text-indigo-700 dark:text-indigo-400":"text-red-700 dark:text-red-400"}`}>{fmtBHD(netProfit)}</p>
          </div>
        </Card>
      )}
    </div>
  );
}
