import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ChevronDown, ChevronUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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
    const codeMatches = (accounts as any[]).filter(account => String(account.code) === reference);
    const branchMatches = codeMatches.filter(account => String(account.branch).toLowerCase() === branch.toLowerCase());
    const sharedMatches = codeMatches.filter(account => String(account.branch).toLowerCase() === "all branches");
    const account = accountById.get(reference) ??
      (branchMatches.length === 1 ? branchMatches[0] : branchMatches.length === 0 && sharedMatches.length === 1 ? sharedMatches[0] : undefined);
    const code = account?.code ?? line.accountCode ?? line.account_code;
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

      <div className="flex flex-wrap gap-3">
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
          <Input value={search} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Search vouchers…" className="pl-9 rounded-xl"/>
        </div>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterStatus} onChange={e=>{setPage(1);setFilterStatus(e.target.value);}}>
          <option value="">All Statuses</option>
          {["Draft","Pending Approval","Approved","Posted","Cancelled"].map(s=><option key={s}>{s}</option>)}
        </select>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterType} onChange={e=>{setPage(1);setFilterType(e.target.value);}}>
          <option value="">All Types</option>
          {types.map(t=><option key={t}>{t}</option>)}
        </select>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading journal register…</div>
      ) : isError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the journal register. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  <th className="w-8"/>
                  {["Voucher No","Date","Type","Description","Branch","Debit","Credit","Status","Created By"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                  <tr><td colSpan={10} className="text-center py-8 text-muted-foreground">No journal entries found</td></tr>
                ) : filtered.map((e:any) => {
                  const lines = getLines(e);
                  const dr = totalDebit(e);
                  const cr = totalCredit(e);
                  const expanded = expandedId === e.id;
                  return (
                    <>
                      <tr key={e.id} className="hover:bg-muted/20 cursor-pointer" onClick={()=>setExpandedId(expanded?null:e.id)}>
                        <td className="px-2 py-3 text-center text-muted-foreground">
                          {expanded ? <ChevronUp className="w-4 h-4 inline"/> : <ChevronDown className="w-4 h-4 inline"/>}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{e.no}</td>
                        <td className="px-4 py-3 text-muted-foreground">{e.date}</td>
                        <td className="px-4 py-3"><Badge variant="outline" className="text-xs">{e.voucher_type}</Badge></td>
                        <td className="px-4 py-3 max-w-xs truncate">{e.source_description || e.description}</td>
                        <td className="px-4 py-3 text-muted-foreground">{e.branch}</td>
                        <td className="px-4 py-3 font-semibold text-blue-700">{fmtBHD(dr)}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">{fmtBHD(cr)}</td>
                        <td className="px-4 py-3"><Badge variant="outline" className={`text-xs ${STATUS_COLORS[e.status]||""}`}>{e.status}</Badge></td>
                        <td className="px-4 py-3 text-muted-foreground text-xs">{formatFinanceCreator(e.created_by)}</td>
                      </tr>
                      {expanded && lines.length > 0 && (
                        <tr key={`${e.id}-lines`}>
                          <td colSpan={10} className="bg-muted/10 px-8 py-3">
                            <table className="w-full text-xs">
                              <thead><tr className="text-muted-foreground">
                                <th className="text-left pb-1 pr-4">Account</th>
                                <th className="text-left pb-1 pr-4">Description</th>
                                <th className="text-left pb-1 pr-4">Branch</th>
                                <th className="text-right pb-1 pr-4">Debit</th>
                                <th className="text-right pb-1">Credit</th>
                              </tr></thead>
                              <tbody className="divide-y divide-border/50">
                                {lines.map((l:any,i:number) => (
                                  <tr key={i}>
                                    <td className="py-1 pr-4" data-testid="journal-register-line-account">{lineAccountLabel(l, e)}</td>
                                    <td className="py-1 pr-4">{l.description||e.source_description||e.description||"—"}</td>
                                    <td className="py-1 pr-4">{l.branch||e.branch||"—"}</td>
                                    <td className="py-1 pr-4 text-right text-blue-700">{Number(l.debit||0)>0?fmtBHD(Number(l.debit)):"—"}</td>
                                    <td className="py-1 text-right text-emerald-700">{Number(l.credit||0)>0?fmtBHD(Number(l.credit)):"—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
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
