import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { formatFinanceCreator } from "@/lib/finance-display";
import { financeSourceLabel, voucherTypeLabel } from "@/lib/finance-voucher-label";
import { FinanceListPagination } from "@/components/finance-list-pagination";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { accountDisplayLabel } from "@/lib/account-hierarchy";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const SUPPORTED_VOUCHER_TYPES = ["JV", "PV", "RV", "BPV", "BRV", "CN", "DN"];
const UNSPECIFIED_VOUCHER_TYPE = "__UNSPECIFIED__";
export default function GeneralLedger() {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [filterAccount, setFilterAccount] = useState(() =>
    typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("accountId") ?? "",
  );
  const [filterBranch, setFilterBranch] = useState("");
  const [filterVoucherType, setFilterVoucherType] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedLine, setSelectedLine] = useState<any | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const pageParams = {
    page,
    search: appliedSearch || undefined,
    accountId: filterAccount || undefined,
    branch: filterBranch || undefined,
    voucherType: filterVoucherType || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  };
  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ["general-ledger", pageParams],
    queryFn: () => api.finance.generalLedger(pageParams),
    placeholderData: previous => previous,
  });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });

  const accounts: any[] = (data as any)?.accounts ?? [];
  const allLines: any[] = (data as any)?.lines ?? [];
  const filtered = allLines;
  const voucherTypes: string[] = (data as any)?.voucherTypes ?? SUPPORTED_VOUCHER_TYPES;
  const unspecifiedVoucherTypeCount = Number((data as any)?.unspecifiedVoucherTypeCount ?? 0);
  const totalCount = Number((data as any)?.totalCount ?? allLines.length);
  const totalPages = Number((data as any)?.totalPages ?? (totalCount ? 1 : 0));
  const pageSize = Number((data as any)?.pageSize ?? 50);
  const totalDebit = Number((data as any)?.totalDebit ?? allLines.reduce((sum, line) => sum + Number(line.debit ?? 0), 0));
  const totalCredit = Number((data as any)?.totalCredit ?? allLines.reduce((sum, line) => sum + Number(line.credit ?? 0), 0));
  const selectedAccount = accounts.find((account) => String(account.id) === filterAccount);
  const selectedSummary = (data as any)?.selectedAccountSummary;
  const opening = Number(selectedSummary?.openingBalance ?? 0);
  const closing = Number(selectedSummary?.closingBalance ?? opening);
  const selectedAccountDebit = Number(selectedSummary?.periodDebit ?? 0);
  const selectedAccountCredit = Number(selectedSummary?.periodCredit ?? 0);
  const hasFilters = Boolean(search || filterAccount || filterBranch || filterVoucherType || dateFrom || dateTo);
  const journalLines: any[] = Array.isArray(selectedLine?.journal_lines) ? selectedLine.journal_lines : [];
  const approvalHistory: any[] = Array.isArray(selectedLine?.approval_history) ? selectedLine.approval_history : [];

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">General Ledger</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          All posted journal entry lines by account. Auto-posted entries use standard voucher codes; the source column identifies the originating workflow.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">{appliedSearch ? "Matching Lines" : "Filtered Lines"}</p>
          <p className="text-2xl font-bold mt-1">{totalCount}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
          <p className="text-sm text-muted-foreground">{appliedSearch ? "Matching Debit" : "Filtered Debit"}</p>
          <p className="text-2xl font-bold text-blue-700 mt-1">{fmtBHD(totalDebit)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">{appliedSearch ? "Matching Credit" : "Filtered Credit"}</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{fmtBHD(totalCredit)}</p>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid w-40 gap-1.5 text-xs font-medium text-muted-foreground">
          <span>From date</span>
          <Input aria-label="From date" type="date" value={dateFrom} onChange={e=>{setPage(1);setDateFrom(e.target.value);}} className="h-9 w-full rounded-xl"/>
        </label>
        <label className="grid w-40 gap-1.5 text-xs font-medium text-muted-foreground">
          <span>To date</span>
          <Input aria-label="To date" type="date" min={dateFrom} value={dateTo} onChange={e=>{setPage(1);setDateTo(e.target.value);}} className="h-9 w-full rounded-xl"/>
        </label>
        <label className="grid min-w-[220px] flex-1 gap-1.5 text-xs font-medium text-muted-foreground">
          <span>Search</span>
          <span className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input aria-label="Search General Ledger" value={search} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Search voucher, reference, account, description…" className="h-9 w-full rounded-xl pl-9"/>
          </span>
        </label>
        <label className="grid w-[190px] gap-1.5 text-xs font-medium text-muted-foreground">
          <span>Voucher type</span>
          <select aria-label="Filter by voucher type" className="h-9 w-full border rounded-xl px-3 text-sm font-normal text-foreground bg-background" value={filterVoucherType} onChange={e=>{setPage(1);setFilterVoucherType(e.target.value);}}>
            <option value="">All Types</option>
            {voucherTypes.map((type) => <option key={type} value={type}>{voucherTypeLabel(type)}</option>)}
            {(unspecifiedVoucherTypeCount > 0 || filterVoucherType === UNSPECIFIED_VOUCHER_TYPE) && (
              <option value={UNSPECIFIED_VOUCHER_TYPE}>Unspecified / Legacy</option>
            )}
          </select>
        </label>
        <label className="grid w-[220px] gap-1.5 text-xs font-medium text-muted-foreground">
          <span>Account</span>
          <SearchableSelect
            aria-label="Filter by account"
            value={filterAccount}
            onValueChange={value=>{setPage(1);setFilterAccount(value);}}
            options={[
              { value: "", label: "All Accounts" },
              ...accounts.map((a:any) => ({ value: String(a.id), label: `${accountDisplayLabel(a)}`, searchText: `${a.new_code ?? ""} ${a.code} ${a.name}` })),
            ]}
            placeholder="All Accounts"
            searchPlaceholder="Search account code or name…"
            className="h-9 rounded-xl font-normal"
          />
        </label>
        <label className="grid w-[170px] gap-1.5 text-xs font-medium text-muted-foreground">
          <span>Branch</span>
          <select aria-label="Filter by branch" className="h-9 w-full border rounded-xl px-3 text-sm font-normal text-foreground bg-background" value={filterBranch} onChange={e=>{setPage(1);setFilterBranch(e.target.value);}}>
            <option value="">All Branches</option>
            {(Array.isArray(branches) ? branches : []).map((b:string) => <option key={b}>{b}</option>)}
          </select>
        </label>
        {(search||filterAccount||filterBranch||filterVoucherType||dateFrom||dateTo) && (
          <button onClick={()=>{setPage(1);setSearch("");setFilterAccount("");setFilterBranch("");setFilterVoucherType("");setDateFrom("");setDateTo("");}} className="self-end pb-2 text-sm text-muted-foreground underline">Clear filters</button>
        )}
      </div>

      {unspecifiedVoucherTypeCount > 0 && (
        <p role="note" className="text-xs rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-amber-900">
          {unspecifiedVoucherTypeCount} posted journal {unspecifiedVoucherTypeCount === 1 ? "entry has" : "entries have"} no voucher type. They remain included in All Types and can be viewed under Unspecified / Legacy.
        </p>
      )}

      {selectedAccount && selectedSummary && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ["Opening Balance", opening],
              ["Period Debit", selectedAccountDebit],
              ["Period Credit", selectedAccountCredit],
              ["Filtered Closing Balance", closing],
            ].map(([label, value]) => (
              <Card key={String(label)} className="rounded-xl border p-4">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-1 font-semibold tabular-nums">{fmtBHD(Number(value))}</p>
              </Card>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Opening includes all posted voucher types before the start date; period debit, credit, and closing use the selected branch and voucher type. Text search narrows listed rows and matching totals only.
          </p>
          {selectedSummary.balanceScope === "branch_activity" && filterBranch && (
            <p role="note" className="text-xs rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-amber-900">
              This is {filterBranch}’s posted movement on a shared or other-branch account. No branch-specific opening allocation is stored, so this view does not claim to show that branch’s share of the consolidated opening balance.
            </p>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading general ledger…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the general ledger. Please try again.
        </Card>
      ) : totalCount === 0 && !hasFilters ? (
        <Card className="rounded-2xl border p-12 text-center text-muted-foreground">
          No posted journal entries yet. Post journal entries to populate the general ledger.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Date","Voucher","Type","Source","Related record","Reference","Account","Description","Branch","Cost center","Debit","Credit","Balance"].map(h => (
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length === 0 ? (
                  <tr><td colSpan={13} className="text-center py-8 text-muted-foreground">No entries match your filters</td></tr>
                ) : filtered.map((l: any) => (
                  <tr key={l.id ?? `${l.voucher}:${l.account_id}:${l.date}`} className="hover:bg-muted/20">
                    <td className="px-4 py-2.5 text-muted-foreground">{l.date}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-primary">
                      <button type="button" className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm" onClick={() => setSelectedLine(l)}>
                        {l.voucher}
                      </button>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant="outline" className="text-xs">
                        {voucherTypeLabel(String(l.voucherType ?? l.voucher_type ?? ""))}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                      {financeSourceLabel(String(l.source_type ?? ""), String(l.source_event_type ?? "")) || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {l.source_type === "expense" && (l.source_reference || l.source_id) ? (
                        <a
                          className="font-mono text-primary hover:underline"
                          href={`${basePath}/finance/expenses?search=${encodeURIComponent(String(l.source_reference || l.source_id))}`}
                          title={l.source_id ? `Expense record ID: ${l.source_id}` : undefined}
                        >
                          {l.source_reference || l.source_id}
                        </a>
                      ) : l.source_reference || l.source_id ? (
                        <span className="font-mono" title={l.source_id ? `Source record ID: ${l.source_id}` : undefined}>
                          {l.source_reference || l.source_id}
                        </span>
                      ) : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {l.source_type === "expense" && l.source_related_reference ? (
                        <a
                          className="font-mono text-primary hover:underline"
                          href={`${basePath}/finance/expenses?search=${encodeURIComponent(String(l.source_related_reference))}`}
                        >
                          {l.source_related_reference}
                        </a>
                      ) : l.source_related_reference || l.reference_no || "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-xs">{l.accountName ?? l.account_name}</p>
                      <p className="text-xs text-muted-foreground font-mono">
                        {l.account_new_code ? <><span className="font-semibold text-foreground/80">{l.account_new_code}</span> · old {l.accountCode ?? l.account_code}</> : (l.accountCode ?? l.account_code)}
                      </p>
                      {(() => {
                        const account = accounts.find((a: any) => String(a.id) === String(l.account_id ?? l.accountId));
                        return account?.classification_group_name ? (
                          <p className="text-[11px] text-muted-foreground">{account.category_name} › {account.classification_group_name}</p>
                        ) : null;
                      })()}
                    </td>
                    <td className="px-4 py-2.5 max-w-xs truncate text-xs">{l.description}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">{l.branch}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">{l.cost_center || l.costCenter || "Not specified"}</td>
                    <td className="px-4 py-2.5 text-blue-700 font-medium">{Number(l.debit) > 0 ? fmtBHD(Number(l.debit)) : "—"}</td>
                    <td className="px-4 py-2.5 text-emerald-700 font-medium">{Number(l.credit) > 0 ? fmtBHD(Number(l.credit)) : "—"}</td>
                    <td className="px-4 py-2.5 font-semibold">{fmtBHD(Number(l.balance))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/20 border-t font-bold">
                <tr>
                  <td colSpan={10} className="px-4 py-3 text-right">Totals</td>
                  <td className="px-4 py-3 text-blue-700">{fmtBHD(totalDebit)}</td>
                  <td className="px-4 py-3 text-emerald-700">{fmtBHD(totalCredit)}</td>
                  <td/>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
      {!isLoading && data !== undefined && (
        <FinanceListPagination
          page={Number((data as any)?.page ?? page)}
          pageSize={pageSize}
          totalCount={totalCount}
          totalPages={totalPages}
          isLoading={isFetching}
          onPageChange={setPage}
        />
      )}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the general ledger. Showing the last loaded data.</p>
      )}
      <Dialog open={!!selectedLine} onOpenChange={(open) => { if (!open) setSelectedLine(null); }}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedLine ? `Journal ${selectedLine.voucher}` : "Journal details"}</DialogTitle>
          </DialogHeader>
          {selectedLine && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                {[
                  ["Voucher Type", voucherTypeLabel(String(selectedLine.voucher_type ?? selectedLine.voucherType ?? ""))],
                  ...(selectedLine.stored_voucher_type && selectedLine.stored_voucher_type !== selectedLine.voucher_type
                    ? [["Originally stored type", voucherTypeLabel(String(selectedLine.stored_voucher_type))]]
                    : []),
                  ...(financeSourceLabel(String(selectedLine.source_type ?? ""), String(selectedLine.source_event_type ?? ""))
                    ? [["Auto-posted from", financeSourceLabel(String(selectedLine.source_type ?? ""), String(selectedLine.source_event_type ?? ""))]]
                    : []),
                  ["Date", selectedLine.date],
                  ["Reference", selectedLine.reference_no || "—"],
                  ["Status", selectedLine.status || "—"],
                  ["Branch", selectedLine.branch || "—"],
                  ["Created By", formatFinanceCreator(selectedLine.created_by)],
                  ["Created At", selectedLine.created_at ? new Date(selectedLine.created_at).toLocaleString() : "—"],
                  ["Account", `${selectedLine.account_new_code || selectedLine.account_code || ""} ${selectedLine.account_name ?? ""}`.trim()],
                  ["Opening Balance", fmtBHD(Number(selectedLine.opening_balance ?? 0))],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-1 font-medium break-words">{String(value ?? "—")}</p>
                  </div>
                ))}
              </div>
              {selectedLine.source_id && (
                <div className="rounded-lg border p-3 text-sm">
                  <h3 className="font-semibold">Related source record</h3>
                  <p className="mt-1 text-muted-foreground">
                    {selectedLine.source_type === "expense" ? "Expense" : selectedLine.source_type || "Source"}{" "}
                    {selectedLine.source_type === "expense" && (selectedLine.source_reference || selectedLine.source_id) ? (
                      <a
                        className="font-medium text-primary hover:underline"
                        href={`${basePath}/finance/expenses?search=${encodeURIComponent(String(selectedLine.source_reference || selectedLine.source_id))}`}
                      >
                        {selectedLine.source_reference || selectedLine.source_id}
                      </a>
                    ) : (
                      <span className="font-mono">{selectedLine.source_reference || selectedLine.source_id}</span>
                    )}
                    <span className="ml-2 text-xs">Record ID: {selectedLine.source_id}</span>
                  </p>
                  {(selectedLine.source_related_reference || selectedLine.reference_no) && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Related reference:{" "}
                      {selectedLine.source_type === "expense" && selectedLine.source_related_reference ? (
                        <a
                          className="font-medium text-primary hover:underline"
                          href={`${basePath}/finance/expenses?search=${encodeURIComponent(String(selectedLine.source_related_reference))}`}
                        >
                          {selectedLine.source_related_reference}
                        </a>
                      ) : selectedLine.source_related_reference || selectedLine.reference_no}
                    </p>
                  )}
                </div>
              )}
              <div>
                <h3 className="text-sm font-semibold mb-1">Journal description</h3>
                <p className="text-sm text-muted-foreground">{selectedLine.journal_description || selectedLine.description || "—"}</p>
              </div>
              <div>
                <h3 className="text-sm font-semibold mb-2">All accounts in this voucher</h3>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40">
                      <tr>
                        <th className="px-3 py-2 text-left">Account</th>
                        <th className="px-3 py-2 text-left">Line description</th>
                        <th className="px-3 py-2 text-left">Branch</th>
                        <th className="px-3 py-2 text-left">Cost center</th>
                        <th className="px-3 py-2 text-right">Debit</th>
                        <th className="px-3 py-2 text-right">Credit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {journalLines.length === 0 ? (
                        <tr><td colSpan={6} className="px-3 py-5 text-center text-muted-foreground">No journal line details are available.</td></tr>
                      ) : journalLines.map((line, index) => (
                        <tr key={`${line.accountId}:${index}`} className={line.accountId === selectedLine.account_id ? "bg-primary/5" : ""}>
                          <td className="px-3 py-2">
                            <div className="font-medium">{line.accountName}</div>
                            <div className="font-mono text-xs text-muted-foreground">{line.accountCode}</div>
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{line.description || selectedLine.source_description || "Not specified"}</td>
                          <td className="px-3 py-2 text-muted-foreground">{line.branch || selectedLine.branch || "Not specified"}</td>
                          <td className="px-3 py-2 text-muted-foreground">{line.costCenter || line.cost_center || "Not specified"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{Number(line.debit) > 0 ? fmtBHD(Number(line.debit)) : "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{Number(line.credit) > 0 ? fmtBHD(Number(line.credit)) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {approvalHistory.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-2">Approval history</h3>
                  <div className="space-y-2">
                    {approvalHistory.map((item, index) => (
                      <div key={`${item.action ?? "action"}:${index}`} className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg border p-3 text-sm">
                        <span className="font-medium">{item.action || "Update"}</span>
                        <span className="text-muted-foreground">{item.by || "—"}</span>
                        <span className="text-muted-foreground">{item.date || "—"}</span>
                        {item.reference && <span className="text-muted-foreground">Reference: {item.reference}</span>}
                        {item.comment && <span className="w-full text-muted-foreground">{item.comment}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex justify-end text-sm font-semibold">
                Running balance after this line: {fmtBHD(Number(selectedLine.balance))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
