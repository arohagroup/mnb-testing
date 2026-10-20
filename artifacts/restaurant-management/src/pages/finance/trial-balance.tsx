import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => v === 0 ? "—" : `${Number(v).toFixed(3)}`;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const TYPE_ORDER = ["Assets","Liabilities","Equity","Revenue","Cost of Goods Sold","Expenses","Other Income","Other Expenses"];

export default function TrialBalance() {
  const { data: rows, isLoading, isError } = useQuery({ queryKey: ["trial-balance"], queryFn: api.finance.trialBalance });
  const [expandedTypes, setExpandedTypes] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(TYPE_ORDER.map((type) => [type, true])),
  );

  const items: any[] = Array.isArray(rows) ? rows : [];

  const groupedByType: Record<string,any[]> = {};
  for (const r of items) {
    if (!groupedByType[r.type]) groupedByType[r.type] = [];
    groupedByType[r.type].push(r);
  }

  const cd = (r: any) => Number(r.closingDebit  ?? r.closing_debit)  || 0;
  const cc = (r: any) => Number(r.closingCredit ?? r.closing_credit) || 0;
  const pd = (r: any) => Number(r.periodDebit   ?? r.period_debit)   || 0;
  const pc = (r: any) => Number(r.periodCredit  ?? r.period_credit)  || 0;
  const od = (r: any) => Number(r.openingDebit  ?? r.opening_debit)  || 0;
  const oc = (r: any) => Number(r.openingCredit ?? r.opening_credit) || 0;
  const totalDebit  = items.reduce((s,r) => s + cd(r), 0);
  const totalCredit = items.reduce((s,r) => s + cc(r), 0);
  const totalOpeningDebit = items.reduce((s,r) => s + od(r), 0);
  const totalOpeningCredit = items.reduce((s,r) => s + oc(r), 0);
  const isBalanced  = Math.abs(totalDebit - totalCredit) < 0.01;

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Trial Balance</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Opening balances plus posted journal activity. Select a section to expand it, or an account to open its ledger.</p>
        </div>
        {!isLoading && items.length > 0 && (
          <div className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium ${isBalanced ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
            {isBalanced ? "✓ Balanced" : "⚠ Out of Balance"}
          </div>
        )}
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

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading trial balance…</div>
      ) : isError && rows === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the trial balance. Please try again.
        </Card>
      ) : items.length === 0 ? (
        <Card className="rounded-2xl border p-12 text-center text-muted-foreground">
          No posted journal entries found. Post journal entries to generate the trial balance.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Code</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Account Name</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Type</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Opening Debit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Opening Credit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Period Debit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Period Credit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Closing Debit</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Closing Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {TYPE_ORDER.filter(t => groupedByType[t]).map(type => (
                  <React.Fragment key={type}>
                    <tr className="bg-muted/20">
                      <td colSpan={9} className="px-4 py-2">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                          aria-expanded={expandedTypes[type] ?? true}
                          onClick={() => setExpandedTypes((current) => ({ ...current, [type]: !(current[type] ?? true) }))}
                        >
                          {(expandedTypes[type] ?? true) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          <span>{type}</span>
                          <span className="font-normal normal-case tracking-normal">({groupedByType[type].length} accounts)</span>
                        </button>
                      </td>
                    </tr>
                    {(expandedTypes[type] ?? true) && groupedByType[type].map((r: any) => (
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
                        <td className="px-4 py-2.5 text-muted-foreground text-xs">{r.type}</td>
                        <td className="px-4 py-2.5 text-right text-blue-700 dark:text-blue-400">{fmtBHD(od(r))}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{fmtBHD(oc(r))}</td>
                        <td className="px-4 py-2.5 text-right text-blue-700 dark:text-blue-400">{fmtBHD(pd(r))}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{fmtBHD(pc(r))}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{fmtBHD(cd(r))}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{fmtBHD(cc(r))}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 border-t-2 font-bold">
                <tr>
                  <td colSpan={3} className="px-4 py-3">TOTAL</td>
                  <td className="px-4 py-3 text-right text-blue-700">{totalOpeningDebit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">{totalOpeningCredit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right text-blue-700">{items.reduce((s,r) => s + pd(r), 0).toFixed(3)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">{items.reduce((s,r) => s + pc(r), 0).toFixed(3)}</td>
                  <td className="px-4 py-3 text-right">{totalDebit.toFixed(3)}</td>
                  <td className="px-4 py-3 text-right">{totalCredit.toFixed(3)}</td>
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
