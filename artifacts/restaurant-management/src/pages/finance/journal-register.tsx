import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ChevronDown, ChevronUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { api } from "@/lib/api";
import { formatFinanceCreator } from "@/lib/finance-display";
import { FinanceListPagination } from "@/components/finance-list-pagination";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const STATUS_COLORS: Record<string,string> = {
  Posted:            "bg-emerald-100 text-emerald-700 border-emerald-200",
  Approved:          "bg-blue-100 text-blue-700 border-blue-200",
  "Pending Approval":"bg-amber-100 text-amber-700 border-amber-200",
  Draft:             "bg-slate-100 text-slate-700 border-slate-200",
  Cancelled:         "bg-red-100 text-red-700 border-red-200",
};

export default function JournalRegister() {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState("");
  const [filterType, setFilterType] = useState("");
  const [expandedId, setExpandedId] = useState<string|null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const pageParams = {
    page,
    search: appliedSearch || undefined,
    status: filterStatus || undefined,
    voucherType: filterType || undefined,
  };
  const { data: raw, isLoading, isFetching, isError } = useQuery({
    queryKey: ["journal-register", pageParams],
    queryFn: () => api.finance.journalRegister(pageParams),
    placeholderData: previous => previous,
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
  });
  const pageData = raw as any;
  const entries: any[] = Array.isArray(pageData?.entries) ? pageData.entries : Array.isArray(raw) ? raw : [];
  const accountById = new Map((accounts as any[]).map(account => [String(account.id), account]));
  const types: string[] = Array.isArray(pageData?.voucherTypes)
    ? pageData.voucherTypes
    : [...new Set(entries.map(e => e.voucher_type).filter(Boolean))];
  const totalCount = Number(pageData?.totalCount ?? entries.length);
  const totalPages = Number(pageData?.totalPages ?? (totalCount ? 1 : 0));
  const pageSize = Number(pageData?.pageSize ?? 50);

  const filtered = entries;

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const getLines = (e: any): any[] => Array.isArray(e.lines) ? e.lines : (e.lines ? JSON.parse(e.lines) : []);
  const lineAccountLabel = (line: any, journal: any) => {
    const reference = String(line.accountId ?? line.account_id ?? "");
    const branch = String(line.branch ?? journal.branch ?? "");
    const codeMatches = (accounts as any[]).filter(account => String(account.code) === reference || (account.newCode ?? account.new_code) === reference);
    const branchMatches = codeMatches.filter(account => String(account.branch).toLowerCase() === branch.toLowerCase());
    const sharedMatches = codeMatches.filter(account => String(account.branch).toLowerCase() === "all branches");
    const account = accountById.get(reference) ??
      (branchMatches.length === 1 ? branchMatches[0] : branchMatches.length === 0 && sharedMatches.length === 1 ? sharedMatches[0] : undefined);
    const code = account?.newCode ?? account?.new_code ?? account?.code ?? line.accountCode ?? line.account_code;
    const name = account?.name ?? line.accountName ?? line.account_name;
    const label = [code, name]
      .filter(value => value !== undefined && value !== null && String(value).trim() !== "")
      .map(String)
      .join(" — ");
    return label || "Account unavailable";
  };
  const totalDebit  = (e: any) => getLines(e).reduce((s:number,l:any)=>s+Number(l.debit||0),0);
  const totalCredit = (e: any) => getLines(e).reduce((s:number,l:any)=>s+Number(l.credit||0),0);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Journal Register</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Complete register of all journal vouchers</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {["Posted","Approved","Pending Approval","Draft"].map(s => (
          <Card key={s} className={`rounded-2xl border p-5 cursor-pointer transition-all hover:shadow-sm ${filterStatus===s?"ring-2 ring-primary":""}`} onClick={()=>{setPage(1);setFilterStatus(filterStatus===s?"":s);}}>
            <p className="text-sm text-muted-foreground">{s}</p>
            <p className="text-2xl font-bold mt-1">{Number(pageData?.statusCounts?.[s] ?? entries.filter(e=>e.status===s).length)}</p>
          </Card>
        ))}
      </div>

      <div className="grid min-w-0 max-w-full grid-cols-[minmax(12rem,2fr)_minmax(11rem,1fr)_minmax(9rem,1fr)] items-end gap-3 overflow-x-auto p-1">
        <div className="relative min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
          <Input value={search} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Search vouchers…" className="pl-9 rounded-xl"/>
        </div>
        <div className="min-w-0">
          <select aria-label="Status" className="h-9 w-full min-w-0 border rounded-xl px-3 py-2 text-sm bg-background" value={filterStatus} onChange={e=>{setPage(1);setFilterStatus(e.target.value);}}>
            <option value="">All Statuses</option>
            {["Draft","Pending Approval","Approved","Posted","Cancelled"].map(s=><option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="min-w-0">
          <select aria-label="Voucher type" className="h-9 w-full min-w-0 border rounded-xl px-3 py-2 text-sm bg-background" value={filterType} onChange={e=>{setPage(1);setFilterType(e.target.value);}}>
            <option value="">All Types</option>
            {types.map(t=><option key={t}>{t}</option>)}
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading journal register…</div>
      ) : isError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the journal register. Please try again.
        </Card>
      ) : (
        <div className="space-y-4">
          <Card className="rounded-2xl border overflow-hidden p-4">
            <DataTable
              data={filtered.map((e: any) => ({
                ...e,
                displayDesc: e.source_description || e.description || "",
                debitTotal: totalDebit(e),
                creditTotal: totalCredit(e),
                creatorDisplay: formatFinanceCreator(e.created_by),
              }))}
              columns={[
                { field: "no", headerName: "Voucher No", filterable: true, minWidth: 120, cellClass: "font-mono text-xs font-medium text-primary" },
                { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
                {
                  field: "voucher_type",
                  headerName: "Type",
                  filterable: true,
                  minWidth: 110,
                  cellRenderer: ({ value }: { value?: string }) => <Badge variant="outline" className="text-xs">{value}</Badge>,
                },
                { field: "displayDesc", headerName: "Description", filterable: true, minWidth: 180, flex: 1.6 },
                { field: "branch", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-muted-foreground" },
                { field: "debitTotal", headerName: "Debit", dataType: "currency", filterable: true, minWidth: 115, cellClass: "font-semibold text-blue-700" },
                { field: "creditTotal", headerName: "Credit", dataType: "currency", filterable: true, minWidth: 115, cellClass: "font-semibold text-emerald-700" },
                {
                  field: "status",
                  headerName: "Status",
                  filterable: true,
                  minWidth: 125,
                  cellRenderer: ({ value }: { value?: string }) => (
                    <Badge variant="outline" className={`text-xs ${STATUS_COLORS[value ?? ""] || ""}`}>{value}</Badge>
                  ),
                },
                { field: "creatorDisplay", headerName: "Created By", minWidth: 120, cellClass: "text-muted-foreground text-xs" },
              ]}
              exportFilename="journal_register"
              emptyMessage="No journal entries found"
              ariaLabel="Journal register"
              onRowClicked={(e) => setExpandedId(expandedId === e.id ? null : e.id)}
              getRowId={(row) => String(row.id)}
            />
          </Card>
          {(() => {
            const expandedEntry = filtered.find((e: any) => e.id === expandedId);
            if (!expandedEntry) return null;
            const lines = getLines(expandedEntry);
            return (
              <Card className="rounded-2xl border overflow-hidden p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Voucher Lines — {expandedEntry.no}</h2>
                  <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setExpandedId(null)}>Close</button>
                </div>
                <DataTable
                  data={lines.map((l: any, i: number) => ({
                    id: `${expandedEntry.id}-${i}`,
                    account: lineAccountLabel(l, expandedEntry),
                    description: l.description || expandedEntry.source_description || expandedEntry.description || "—",
                    branch: l.branch || expandedEntry.branch || "—",
                    debit: Number(l.debit || 0),
                    credit: Number(l.credit || 0),
                  }))}
                  columns={[
                    {
                      field: "account",
                      headerName: "Account",
                      filterable: true,
                      minWidth: 180,
                      flex: 1.5,
                      cellRenderer: ({ value }: { value?: string }) => <span data-testid="journal-register-line-account">{value}</span>,
                    },
                    { field: "description", headerName: "Description", minWidth: 180, flex: 1.5 },
                    { field: "branch", headerName: "Branch", minWidth: 115 },
                    { field: "debit", headerName: "Debit", dataType: "currency", minWidth: 115, cellClass: "text-blue-700", valueFormatter: ({ value }) => (Number(value) > 0 ? fmtBHD(Number(value)) : "—") },
                    { field: "credit", headerName: "Credit", dataType: "currency", minWidth: 115, cellClass: "text-emerald-700", valueFormatter: ({ value }) => (Number(value) > 0 ? fmtBHD(Number(value)) : "—") },
                  ]}
                  exportFilename={`journal_${expandedEntry.no}_lines`}
                  ariaLabel={`Lines for ${expandedEntry.no}`}
                  getRowId={(row) => String(row.id)}
                />
              </Card>
            );
          })()}
        </div>
      )}
      {!isLoading && !isError && (
        <FinanceListPagination
          page={Number(pageData?.page ?? page)}
          pageSize={pageSize}
          totalCount={totalCount}
          totalPages={totalPages}
          isLoading={isFetching}
          onPageChange={setPage}
        />
      )}
      {isError && raw !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the journal register. Showing the last loaded data.</p>
      )}
    </div>
  );
}
