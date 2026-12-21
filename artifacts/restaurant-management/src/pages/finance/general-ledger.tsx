import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { PopupDetailRow } from "@/components/ui/popup-detail-row";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { formatFinanceCreator } from "@/lib/finance-display";
import { financeSourceLabel, voucherTypeLabel } from "@/lib/finance-voucher-label";
import { FinanceListPagination } from "@/components/finance-list-pagination";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { accountPaths, ledgerOptions, newCodeLabel } from "@/lib/account-hierarchy";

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
  const query = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const [filterBranch, setFilterBranch] = useState(query.get("branch") ?? "");
  const [filterVoucherType, setFilterVoucherType] = useState("");
  const [dateFrom, setDateFrom] = useState(query.get("dateFrom") ?? "");
  const [dateTo, setDateTo] = useState(query.get("dateTo") ?? "");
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
  const paths = accountPaths(accounts);
  const accountById = new Map(accounts.map(account => [String(account.id), account]));
  const accountCodeFor = (id: unknown, line?: any) =>
    newCodeLabel(accountById.get(String(id))) || String(line?.account_new_code ?? line?.accountNewCode ?? "");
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
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-10">
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground xl:col-span-2">
          <span>From date</span>
          <Input aria-label="From date" type="date" value={dateFrom} onChange={e=>{setPage(1);setDateFrom(e.target.value);}} className="h-9 w-full rounded-xl"/>
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground xl:col-span-2">
          <span>To date</span>
          <Input aria-label="To date" type="date" min={dateFrom} value={dateTo} onChange={e=>{setPage(1);setDateTo(e.target.value);}} className="h-9 w-full rounded-xl"/>
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground sm:col-span-2 xl:col-span-4">
          <span>Search</span>
          <span className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input aria-label="Search General Ledger" value={search} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Search voucher, reference, account, description…" className="h-9 w-full rounded-xl pl-9"/>
          </span>
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground xl:col-span-2">
          <span>Voucher type</span>
          <select aria-label="Filter by voucher type" className="h-9 w-full border rounded-xl px-3 text-sm font-normal text-foreground bg-background" value={filterVoucherType} onChange={e=>{setPage(1);setFilterVoucherType(e.target.value);}}>
            <option value="">All Types</option>
            {voucherTypes.map((type) => <option key={type} value={type}>{voucherTypeLabel(type)}</option>)}
            {(unspecifiedVoucherTypeCount > 0 || filterVoucherType === UNSPECIFIED_VOUCHER_TYPE) && (
              <option value={UNSPECIFIED_VOUCHER_TYPE}>Unspecified / Legacy</option>
            )}
          </select>
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground sm:col-span-2 xl:col-span-3">
          <span>Account</span>
          <SearchableSelect
            aria-label="Filter by account"
            value={filterAccount}
            onValueChange={value=>{setPage(1);setFilterAccount(value);}}
            options={[
              { value: "", label: "All Accounts" },
              ...ledgerOptions(accounts),
            ]}
            placeholder="All Accounts"
            searchPlaceholder="Search account code or name…"
            className="h-9 rounded-xl font-normal"
          />
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground xl:col-span-2">
          <span>Branch</span>
          <select aria-label="Filter by branch" className="h-9 w-full border rounded-xl px-3 text-sm font-normal text-foreground bg-background" value={filterBranch} onChange={e=>{setPage(1);setFilterBranch(e.target.value);}}>
            <option value="">All Branches</option>
            {(Array.isArray(branches) ? branches : []).map((b:string) => <option key={b}>{b}</option>)}
          </select>
        </label>
        {(search||filterAccount||filterBranch||filterVoucherType||dateFrom||dateTo) && (
          <button onClick={()=>{setPage(1);setSearch("");setFilterAccount("");setFilterBranch("");setFilterVoucherType("");setDateFrom("");setDateTo("");}} className="justify-self-start self-end pb-2 text-sm text-muted-foreground underline xl:col-span-1">Clear filters</button>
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
        <Card className="rounded-2xl border overflow-hidden p-4">
          <DataTable
            data={filtered.map((l: any) => ({
              ...l,
              rowKey: l.id ?? `${l.voucher}:${l.account_id}:${l.date}`,
              typeDisplay: voucherTypeLabel(String(l.voucherType ?? l.voucher_type ?? "")),
              sourceDisplay: financeSourceLabel(String(l.source_type ?? ""), String(l.source_event_type ?? "")) || "—",
              relatedDisplay: l.source_reference || l.source_id || "—",
              refDisplay: l.source_related_reference || l.reference_no || "—",
              hierarchy: paths.get(String(l.accountId ?? l.account_id)),
              accountDisplay: [accountCodeFor(l.accountId ?? l.account_id, l), l.accountName ?? l.account_name]
                .filter(Boolean).join(" — "),
              costCenterDisplay: l.cost_center || l.costCenter || "Not specified",
              debitNum: Number(l.debit ?? 0),
              creditNum: Number(l.credit ?? 0),
              balanceNum: Number(l.balance ?? 0),
            }))}
            columns={[
              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
              {
                field: "voucher",
                headerName: "Voucher",
                filterable: true,
                minWidth: 115,
                cellRenderer: ({ data: l }: { data?: any }) =>
                  l ? (
                    <button type="button" className="font-mono text-xs text-primary hover:underline" onClick={() => setSelectedLine(l)}>
                      {l.voucher}
                    </button>
                  ) : null,
              },
              {
                field: "typeDisplay",
                headerName: "Type",
                filterable: true,
                minWidth: 105,
                cellRenderer: ({ value }: { value?: string }) => <Badge variant="outline" className="text-xs">{value}</Badge>,
              },
              { field: "sourceDisplay", headerName: "Source", filterable: true, minWidth: 115, cellClass: "text-xs text-muted-foreground" },
              {
                field: "relatedDisplay",
                headerName: "Related record",
                minWidth: 120,
                cellRenderer: ({ data: l }: { data?: any }) => {
                  if (!l) return null;
                  if (l.source_type === "expense" && (l.source_reference || l.source_id)) {
                    return (
                      <a
                        className="font-mono text-xs text-primary hover:underline"
                        href={`${basePath}/finance/expenses?search=${encodeURIComponent(String(l.source_reference || l.source_id))}`}
                      >
                        {l.source_reference || l.source_id}
                      </a>
                    );
                  }
                  return <span className="font-mono text-xs">{l.relatedDisplay}</span>;
                },
              },
              { field: "refDisplay", headerName: "Reference", minWidth: 115, cellClass: "text-xs",
                cellRenderer: ({ data, value }) => data?.source_type === "expense" && data.source_related_reference
                  ? <a className="text-primary hover:underline" href={`${basePath}/finance/expenses?search=${encodeURIComponent(data.source_related_reference)}`}>{value}</a>
                  : value,
              },
              { field: "hierarchy", tooltipField: "hierarchy", headerName: "Class / Group / Head", filterable: true, minWidth: 210, flex: 1.5 },
              { field: "accountDisplay", headerName: "Account", filterable: true, minWidth: 185, flex: 1.5, cellClass: "text-xs font-medium" },
              { field: "description", headerName: "Description", filterable: true, minWidth: 165, flex: 1.4, cellClass: "text-xs" },
              { field: "branch", headerName: "Branch", filterable: true, minWidth: 110, cellClass: "text-xs text-muted-foreground" },
              { field: "costCenterDisplay", headerName: "Cost center", minWidth: 110, cellClass: "text-xs text-muted-foreground" },
              { field: "debitNum", headerName: "Debit", dataType: "currency", filterable: true, minWidth: 115, cellClass: "text-blue-700 font-medium", valueFormatter: ({ value }) => (Number(value) > 0 ? fmtBHD(Number(value)) : "—") },
              { field: "creditNum", headerName: "Credit", dataType: "currency", filterable: true, minWidth: 115, cellClass: "text-emerald-700 font-medium", valueFormatter: ({ value }) => (Number(value) > 0 ? fmtBHD(Number(value)) : "—") },
              { field: "balanceNum", headerName: "Balance", dataType: "currency", minWidth: 120, cellClass: "font-semibold" },
            ]}
            pinnedBottomRowData={[{ costCenterDisplay: "Totals", debitNum: totalDebit, creditNum: totalCredit }]}
            exportFilename="general_ledger"
            emptyMessage="No entries match your filters"
            ariaLabel="General ledger"
            getRowId={(row) => String(row.rowKey)}
          />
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
        <DialogContent className="popup-detail-dialog min-w-0 w-[calc(100vw-2rem)] max-w-6xl max-h-[90vh] overflow-x-hidden overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedLine ? `Journal ${selectedLine.voucher}` : "Journal details"}</DialogTitle>
          </DialogHeader>
          {selectedLine && (
            <div className="min-w-0 max-w-full space-y-5">
              <PopupDetailRow
                ariaLabel="Journal details"
                fields={[
                  { label: "Voucher Type", value: voucherTypeLabel(String(selectedLine.voucher_type ?? selectedLine.voucherType ?? "")) },
                  ...(selectedLine.stored_voucher_type && selectedLine.stored_voucher_type !== selectedLine.voucher_type
                    ? [{ label: "Originally stored type", value: voucherTypeLabel(String(selectedLine.stored_voucher_type)) }]
                    : []),
                  ...(financeSourceLabel(String(selectedLine.source_type ?? ""), String(selectedLine.source_event_type ?? ""))
                    ? [{ label: "Auto-posted from", value: financeSourceLabel(String(selectedLine.source_type ?? ""), String(selectedLine.source_event_type ?? "")) }]
                    : []),
                  { label: "Date", value: selectedLine.date },
                  { label: "Reference", value: selectedLine.reference_no || "—" },
                  { label: "Status", value: selectedLine.status || "—" },
                  { label: "Branch", value: selectedLine.branch || "—" },
                  { label: "Created By", value: formatFinanceCreator(selectedLine.created_by) },
                  { label: "Created At", value: selectedLine.created_at ? new Date(selectedLine.created_at).toLocaleString() : "—" },
                  { label: "Account", value: [accountCodeFor(selectedLine.account_id ?? selectedLine.accountId, selectedLine), selectedLine.account_name ?? selectedLine.accountName].filter(Boolean).join(" — ") },
                  { label: "Opening Balance", value: fmtBHD(Number(selectedLine.opening_balance ?? 0)) },
                ]}
              />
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
                <DataTable
                  data={journalLines.map((line, index) => ({
                    id: `${line.accountId}:${index}`,
                    account: [
                      accountCodeFor(line.accountId ?? line.account_id, line),
                      line.accountName ?? line.account_name,
                    ].filter(Boolean).join(" — "),
                    description: line.description || selectedLine.source_description || "Not specified",
                    branch: line.branch || selectedLine.branch || "Not specified",
                    costCenter: line.costCenter || line.cost_center || "Not specified",
                    debit: Number(line.debit ?? 0),
                    credit: Number(line.credit ?? 0),
                  }))}
                  columns={[
                    { field: "account", headerName: "Account", filterable: true, minWidth: 170, flex: 1.4, cellClass: "font-medium" },
                    { field: "description", headerName: "Line description", minWidth: 160, flex: 1.4, cellClass: "text-muted-foreground" },
                    { field: "branch", headerName: "Branch", minWidth: 110, cellClass: "text-muted-foreground" },
                    { field: "costCenter", headerName: "Cost center", minWidth: 110, cellClass: "text-muted-foreground" },
                    { field: "debit", headerName: "Debit", dataType: "currency", minWidth: 110, valueFormatter: ({ value }) => (Number(value) > 0 ? fmtBHD(Number(value)) : "—") },
                    { field: "credit", headerName: "Credit", dataType: "currency", minWidth: 110, valueFormatter: ({ value }) => (Number(value) > 0 ? fmtBHD(Number(value)) : "—") },
                  ]}
                  enableExport={false}
                  showToolbar={false}
                  emptyMessage="No journal line details are available."
                  ariaLabel="Voucher accounts"
                  getRowId={(row) => String(row.id)}
                />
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
