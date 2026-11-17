import { useState, useEffect } from "react";
import { Plus, FileText, Check, Save, ArrowLeft, Trash2, Search, AlertCircle, Eye, Edit2, Copy, ChevronDown, ChevronUp, ChevronRight, Download } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { journalImportDefinition } from "@/lib/excel-import-transactions";
import { useStaffAuth } from "@/context/auth-context";
import { formatFinanceCreator } from "@/lib/finance-display";
import { FinanceListPagination } from "@/components/finance-list-pagination";
import { SearchableSelect } from "@/components/ui/searchable-select";
import * as XLSX from "xlsx";
import { buildJournalEntryExportSheets } from "@/lib/journal-entry-export";

type JournalStatus = "Draft"|"Pending Approval"|"Approved"|"Posted"|"Cancelled"|"Returned"|"Rejected";
type View = "list"|"create"|"detail";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const VOUCHER_TYPES = ["JV","PV","RV","BPV","BRV","CN","DN"];
const REPORT_KEYS = ["journal-register", "general-ledger", "trial-balance", "pnl", "balance-sheet", "accounts", "journal-approvals"];

const STATUS_COLORS: Record<string,string> = {
  Posted:            "bg-emerald-100 text-emerald-700 border-emerald-200",
  Approved:          "bg-blue-100 text-blue-700 border-blue-200",
  "Pending Approval":"bg-amber-100 text-amber-700 border-amber-200",
  Draft:             "bg-slate-100 text-slate-700 border-slate-200",
  Returned:          "bg-blue-100 text-blue-700 border-blue-200",
  Cancelled:         "bg-red-100 text-red-700 border-red-200",
  Rejected:          "bg-red-100 text-red-700 border-red-200",
};

const STATUS_NEXT: Partial<Record<JournalStatus,JournalStatus>> = {
  Draft: "Pending Approval", Returned: "Pending Approval",
  Approved: "Posted",
};

function emptyLine(idx=0, branch="") {
  return { id: String(Date.now()+idx), accountId:"", description:"", debit:"", credit:"", costCenter:"", branch };
}

export default function JournalEntries() {
  const { staff } = useStaffAuth();
  const canDecide = staff?.role === "Super Admin" || staff?.permissions?.admin === true;
  const { toast } = useToast();
  const qc = useQueryClient();
  const [view, setView] = useState<View>("list");
  const [selectedEntry, setSelectedEntry] = useState<any|null>(null);
  const [editingEntry, setEditingEntry] = useState<any|null>(null);

  // List filters
  const linkedJournalId = new URLSearchParams(window.location.search).get("journal") || "";
  const openedFromAccountActivity = new URLSearchParams(window.location.search).get("from") === "account-activity";
  const [openedLinkedJournal, setOpenedLinkedJournal] = useState("");
  const [search, setSearch] = useState(linkedJournalId);
  const [appliedSearch, setAppliedSearch] = useState(linkedJournalId);
  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState<JournalStatus|"">("");
  const [filterType, setFilterType] = useState("");
  const [filterBranch, setFilterBranch] = useState("");
  const [filterDateFrom, setFilterDateFrom] = useState("");
  const [filterDateTo, setFilterDateTo] = useState("");

  // Create/edit form
  const [formBranch, setFormBranch] = useState("");
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0,10));
  const [formVoucherType, setFormVoucherType] = useState("JV");
  const [formRef, setFormRef] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formLines, setFormLines] = useState([emptyLine(0), emptyLine(1)]);
  const [approvalAction, setApprovalAction] = useState<{ id:string; status:"Approved"|"Rejected"|"Returned" }|null>(null);
  const [approvalComment, setApprovalComment] = useState("");
  const [reverseTarget, setReverseTarget] = useState<any|null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Queries
  const pageParams = {
    page,
    search: appliedSearch || undefined,
    status: filterStatus || undefined,
    voucherType: filterType || undefined,
    branch: filterBranch || undefined,
    dateFrom: filterDateFrom || undefined,
    dateTo: filterDateTo || undefined,
  };
  const {
    data: raw,
    isLoading,
    isFetching,
    isError: entriesQueryError,
    error: entriesQueryFailure,
    refetch: refetchEntries,
  } = useQuery({
    queryKey: ["journal-entries", pageParams],
    queryFn: () => api.journalEntries.list(pageParams),
    refetchInterval: 30000,
    placeholderData: previous => previous,
  });
  const { data: accounts = [] } = useQuery({ queryKey: ["accounts"], queryFn: api.accounts.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const branchOptions: string[] = Array.isArray(branches) ? branches : [];
  const { data: approvalRows = [] } = useQuery({ queryKey: ["journal-approvals"], queryFn: api.finance.journalApprovals });
  const approvalMutation = useMutation({
    mutationFn: ({ id, status, comment }:{ id:string; status:string; comment:string }) => api.finance.decideJournalApproval(id, status, comment),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["journal-approvals"] });
      qc.invalidateQueries({ queryKey: ["journal-entries"] });
      REPORT_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] }));
      setApprovalAction(null); setApprovalComment("");
      toast({ title: "Journal approval updated" });
    },
    onError: (e:any) => toast({ title: "Approval error", description: e.message, variant: "destructive" }),
  });
  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }:{ id:string; reason:string }) => api.journalEntries.reverse(id, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["journal-entries"] });
      REPORT_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] }));
      setReverseTarget(null); setReverseReason("");
      toast({ title: "Reversal draft created", description: "Submit the new draft for normal approval." });
    },
    onError: (e:any) => toast({ title: "Reversal error", description: e.message, variant: "destructive" }),
  });

  const pageData = raw as any;
  const entries: any[] = Array.isArray(pageData?.entries) ? pageData.entries : Array.isArray(raw) ? raw : [];
  useEffect(() => {
    if (!linkedJournalId || openedLinkedJournal === linkedJournalId) return;
    const linked = entries.find(entry => String(entry.id) === linkedJournalId);
    if (linked) {
      setSelectedEntry(linked);
      setView("detail");
      setOpenedLinkedJournal(linkedJournalId);
    }
  }, [entries, linkedJournalId, openedLinkedJournal]);
  const entriesError = entriesQueryError && raw === undefined;
  const accs: any[] = Array.isArray(accounts) ? accounts : [];
  const totalCount = Number(pageData?.totalCount ?? entries.length);
  const totalPages = Number(pageData?.totalPages ?? (totalCount ? 1 : 0));
  const pageSize = Number(pageData?.pageSize ?? 50);

  // Mutations
  const createMutation = useMutation({
    mutationFn: async ({ data, submit }:{ data:any; submit:boolean }) => {
      const entry = await api.journalEntries.create(data);
      return submit ? api.journalEntries.updateStatus(entry.id, { status: "Pending Approval" }) : entry;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journal-entries"] }); REPORT_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] })); toast({ title: "Journal Entry Saved" }); setView("list"); resetForm(); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: async ({ id, data, submit }:{ id:string; data:any; submit:boolean }) => {
      const entry = await api.journalEntries.update(id, data);
      return submit ? api.journalEntries.updateStatus(id, { status: "Pending Approval" }) : entry;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journal-entries"] }); REPORT_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] })); toast({ title: "Journal Entry Updated" }); setView("list"); setEditingEntry(null); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, data }:{ id:string; data:any }) => api.journalEntries.updateStatus(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journal-entries"] }); REPORT_KEYS.forEach(key => qc.invalidateQueries({ queryKey: [key] })); toast({ title: "Status Updated" }); setView("list"); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const deleteMutation = useMutation({
    mutationFn: api.journalEntries.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journal-entries"] }); toast({ title: "Deleted" }); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const resetForm = () => {
    setFormBranch(""); setFormDate(new Date().toISOString().slice(0,10));
    setFormVoucherType("JV"); setFormRef(""); setFormDesc(""); setFormLines([emptyLine(0), emptyLine(1)]);
  };

  const filtered = entries;
  const openEntryDetail = (entry: any) => {
    setSelectedEntry(entry);
    setView("detail");
  };

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // Line helpers
  const updateLine = (id:string, field:string, value:string) =>
    setFormLines(prev => prev.map(l => l.id===id ? {...l,[field]:value} : l));
  const addLine = () => setFormLines(prev => [...prev, emptyLine(prev.length, formBranch)]);
  const removeLine = (id:string) => { if (formLines.length > 1) setFormLines(prev => prev.filter(l=>l.id!==id)); };

  const totalDebit  = formLines.reduce((s,l)=>s+(parseFloat(l.debit)||0),0);
  const totalCredit = formLines.reduce((s,l)=>s+(parseFloat(l.credit)||0),0);
  const diff        = Math.abs(totalDebit - totalCredit);
  const isBalanced  = diff < 0.001 && totalDebit > 0;

  const getLines = (e:any): any[] => Array.isArray(e.lines) ? e.lines : (e.lines ? JSON.parse(e.lines) : []);
  const getHistory = (e:any): any[] => Array.isArray(e.approval_history) ? e.approval_history : (e.approval_history ? JSON.parse(e.approval_history) : []);
  const downloadAllJournalEntries = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      // Omitting page/filter parameters asks the API for the complete journal history.
      const result = await api.journalEntries.list();
      const allEntries = Array.isArray(result)
        ? result
        : Array.isArray((result as any)?.entries) ? (result as any).entries : [];
      const exportAccounts = accs.length ? accs : await api.accounts.list();
      const sheets = buildJournalEntryExportSheets(
        allEntries.map((entry: any) => ({
          ...entry,
          created_by: formatFinanceCreator(entry.created_by ?? entry.createdBy),
        })),
        exportAccounts as any[],
      );
      const workbook = XLSX.utils.book_new();
      const entriesSheet = XLSX.utils.aoa_to_sheet(sheets.entries);
      const linesSheet = XLSX.utils.aoa_to_sheet(sheets.lines);
      const approvalsSheet = XLSX.utils.aoa_to_sheet(sheets.approvals);
      entriesSheet["!cols"] = [
        { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 22 }, { wch: 42 }, { wch: 22 },
        { wch: 18 }, { wch: 24 }, { wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 22 },
      ];
      linesSheet["!cols"] = [
        { wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 22 }, { wch: 9 },
        { wch: 24 }, { wch: 16 }, { wch: 32 }, { wch: 40 }, { wch: 22 }, { wch: 22 },
        { wch: 18 }, { wch: 18 },
      ];
      approvalsSheet["!cols"] = [
        { wch: 18 }, { wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 24 }, { wch: 24 }, { wch: 48 },
      ];
      entriesSheet["!autofilter"] = { ref: `A1:L${sheets.entries.length}` };
      linesSheet["!autofilter"] = { ref: `A1:N${sheets.lines.length}` };
      approvalsSheet["!autofilter"] = { ref: `A1:H${sheets.approvals.length}` };
      XLSX.utils.book_append_sheet(workbook, entriesSheet, "Journal Entries");
      XLSX.utils.book_append_sheet(workbook, linesSheet, "Journal Lines");
      XLSX.utils.book_append_sheet(workbook, approvalsSheet, "Approval History");
      XLSX.writeFile(workbook, "journal-entries-all.xlsx");
      toast({ title: "Journal entries exported", description: `${allEntries.length} journal entries included.` });
    } catch (error) {
      toast({
        title: "Excel export failed",
        description: error instanceof Error ? error.message : "Journal entries could not be downloaded.",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  const openCreate = (template?: any) => {
    setEditingEntry(null);
    setFormBranch(branchOptions.includes(template?.branch) ? template.branch : "");
    setFormDate(new Date().toISOString().slice(0,10));
    setFormVoucherType(template?.voucher_type ?? "JV");
    setFormRef(template ? `COPY-${template.reference_no}` : "");
    setFormDesc(template ? `Copy of ${template.description}` : "");
    setFormLines(template ? getLines(template).map((l:any)=>({...l,id:String(Date.now()+Math.random()),branch:branchOptions.includes(l.branch)?l.branch:""})) : [emptyLine(0),emptyLine(1)]);
    setView("create");
  };

  const openEdit = (entry:any) => {
    if (!["Draft","Returned"].includes(entry.status)) {
      toast({ title: "Cannot Edit", description: `${entry.status} entries cannot be modified.`, variant: "destructive" }); return;
    }
    setEditingEntry(entry);
    setFormBranch(branchOptions.includes(entry.branch) ? entry.branch : ""); setFormDate(entry.date); setFormVoucherType(entry.voucher_type);
    setFormRef(entry.reference_no); setFormDesc(entry.description);
    setFormLines(getLines(entry).length ? getLines(entry).map((line:any)=>({...line,branch:branchOptions.includes(line.branch)?line.branch:""})) : [emptyLine(0),emptyLine(1)]);
    setView("create");
  };

  const handleSave = (targetStatus: JournalStatus) => {
    if (!formDate || !formDesc.trim()) {
      toast({ title: "Validation Error", description: "Date and description are required.", variant: "destructive" }); return;
    }
    if (!branchOptions.includes(formBranch) || formLines.some(line => !branchOptions.includes(line.branch))) {
      toast({ title: "Validation Error", description: "Choose an active configured branch for the journal and every line.", variant: "destructive" }); return;
    }
    if (formLines.some(l=>!l.accountId)) {
      toast({ title: "Validation Error", description: "All lines must have an account.", variant: "destructive" }); return;
    }
    if (formLines.some(l => {
      const debit=Number(l.debit||0), credit=Number(l.credit||0);
      return !Number.isFinite(debit)||!Number.isFinite(credit)||debit<0||credit<0||
        ((debit>0)===(credit>0))||Math.abs(debit*1000-Math.round(debit*1000))>1e-8||
        Math.abs(credit*1000-Math.round(credit*1000))>1e-8;
    })) {
      toast({title:"Invalid journal line",description:"Each line needs exactly one positive debit or credit, with at most three decimal places.",variant:"destructive"}); return;
    }
    if (!isBalanced) {
      toast({ title: "Unbalanced Entry", description: `Difference: ${fmtBHD(diff)}`, variant: "destructive" }); return;
    }
    const payload = { date:formDate, branch:formBranch, voucherType:formVoucherType, referenceNo:formRef, description:formDesc, lines:formLines };
    if (editingEntry) { updateMutation.mutate({ id:editingEntry.id, data:payload, submit: targetStatus === "Pending Approval" }); }
    else              { createMutation.mutate({ data: payload, submit: targetStatus === "Pending Approval" }); }
  };

  const advanceStatus = (entry:any) => {
    const next = STATUS_NEXT[entry.status as JournalStatus];
    if (!next) return;
    statusMutation.mutate({ id:entry.id, data:{ status:next } });
  };

  const stats = {
    posted: Number(pageData?.statusCounts?.Posted ?? entries.filter(e=>e.status==="Posted").length),
    approved: Number(pageData?.statusCounts?.Approved ?? entries.filter(e=>e.status==="Approved").length),
    pending: Number(pageData?.statusCounts?.["Pending Approval"] ?? entries.filter(e=>e.status==="Pending Approval").length),
    draft: Number(pageData?.statusCounts?.Draft ?? entries.filter(e=>e.status==="Draft").length),
  };

  // ── Detail view ────────────────────────────────────────────────────────
  if (view === "detail" && selectedEntry) {
    const lines   = getLines(selectedEntry);
    const history = getHistory(selectedEntry);
    const dr = lines.reduce((s:number,l:any)=>s+Number(l.debit||0),0);
    const cr = lines.reduce((s:number,l:any)=>s+Number(l.credit||0),0);
    return (
      <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
        {openedFromAccountActivity && (
          <nav
            aria-label="Navigation path"
            data-testid="account-activity-breadcrumb"
            className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
          >
            <span>Accounts &amp; Finance</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span aria-current="page" className="text-foreground">Journal Entry</span>
          </nav>
        )}
        <div className="flex items-center gap-3">
          <Button variant="ghost" onClick={()=>setView("list")} className="gap-2"><ArrowLeft className="w-4 h-4"/>Back</Button>
          <h1 className="text-2xl font-bold">{selectedEntry.no}</h1>
          <Badge variant="outline" className={`${STATUS_COLORS[selectedEntry.status]||""}`}>{selectedEntry.status}</Badge>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          {[["Date",selectedEntry.date],["Branch",selectedEntry.branch],["Type",selectedEntry.voucher_type],["Reference",selectedEntry.reference_no||"—"],["Created By",formatFinanceCreator(selectedEntry.created_by)],["Description",selectedEntry.source_description || selectedEntry.description]].map(([k,v])=>(
            <Card key={k} className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">{k}</p><p className="font-medium mt-0.5">{v}</p></Card>
          ))}
        </div>
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-3 border-b bg-muted/20"><h2 className="font-semibold">Journal Lines</h2></div>
          <table className="w-full text-sm">
            <thead className="bg-muted/30 border-b"><tr>
              {["Account","Description","Branch","Debit","Credit"].map(h=><th key={h} className="px-4 py-2 text-left font-medium text-muted-foreground">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y">
              {lines.map((l:any,i:number)=>{
                const acc = accs.find(a=>a.id===l.accountId);
                return <tr key={i} className="hover:bg-muted/20">
                  <td className="px-4 py-2.5"><p className="font-medium text-xs">{acc?.name||l.accountId}</p><p className="text-xs text-muted-foreground font-mono">{acc?.code||""}</p></td>
                  <td className="px-4 py-2.5 text-sm">{l.description || selectedEntry.source_description || selectedEntry.description || "—"}</td>
                  <td className="px-4 py-2.5 text-sm text-muted-foreground">{l.branch || selectedEntry.branch || "—"}</td>
                  <td className="px-4 py-2.5 text-blue-700 font-medium">{Number(l.debit||0)>0?fmtBHD(Number(l.debit)):"—"}</td>
                  <td className="px-4 py-2.5 text-emerald-700 font-medium">{Number(l.credit||0)>0?fmtBHD(Number(l.credit)):"—"}</td>
                </tr>;
              })}
            </tbody>
            <tfoot className="border-t bg-muted/20 font-bold">
              <tr>
                <td colSpan={3} className="px-4 py-2.5 text-right">Total</td>
                <td className="px-4 py-2.5 text-blue-700">{fmtBHD(dr)}</td>
                <td className="px-4 py-2.5 text-emerald-700">{fmtBHD(cr)}</td>
              </tr>
            </tfoot>
          </table>
        </Card>
        {history.length > 0 && (
          <Card className="rounded-2xl border p-5">
            <h2 className="font-semibold mb-3">Approval History</h2>
            <div className="space-y-2">
              {history.map((h:any,i:number)=>(
                <div key={i} className="flex gap-3 text-sm">
                  <div className="w-2 h-2 rounded-full bg-primary mt-1.5 flex-shrink-0"/>
                  <div><span className="font-medium">{h.action}</span> <span className="text-muted-foreground">by {h.by} on {h.date}</span></div>
                </div>
              ))}
            </div>
          </Card>
        )}
        {STATUS_NEXT[selectedEntry.status as JournalStatus] && (selectedEntry.status!=="Approved" || canDecide) && (
          <div className="flex gap-2">
            <Button onClick={()=>advanceStatus(selectedEntry)} disabled={statusMutation.isPending} className="rounded-xl gap-2">
              <Check className="w-4 h-4"/>{statusMutation.isPending?"Updating…":`Advance to ${STATUS_NEXT[selectedEntry.status as JournalStatus]}`}
            </Button>
          </div>
        )}
        {selectedEntry.status === "Posted" && (
          <Button variant="outline" onClick={()=>setReverseTarget(selectedEntry)} className="rounded-xl">Reverse posted entry</Button>
        )}
      </div>
    );
  }

  // ── Create / Edit view ─────────────────────────────────────────────────
  if (view === "create") {
    return (
      <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
        <div className="flex items-center gap-3">
          <Button variant="ghost" onClick={()=>{setView("list");setEditingEntry(null);}} className="gap-2"><ArrowLeft className="w-4 h-4"/>Back</Button>
          <h1 className="text-2xl font-bold">{editingEntry ? `Edit ${editingEntry.no}` : "New Journal Entry"}</h1>
        </div>
        <Card className="rounded-2xl border p-6 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label>Date *</Label>
              <Input type="date" value={formDate} onChange={e=>setFormDate(e.target.value)} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Branch *</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={formBranch} onChange={e=>{
                const branch=e.target.value; setFormBranch(branch);
                setFormLines(previous=>previous.map(line=>line.branch ? line : {...line,branch}));
              }}>
                <option value="">Select branch…</option>
                {branchOptions.map((b:string)=><option key={b}>{b}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Voucher Type</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={formVoucherType} onChange={e=>setFormVoucherType(e.target.value)}>
                {VOUCHER_TYPES.map(t=><option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Reference No</Label>
              <Input value={formRef} onChange={e=>setFormRef(e.target.value)} placeholder="REF-XXXX" className="rounded-xl"/>
            </div>
            <div className="col-span-2 md:col-span-4 space-y-1.5">
              <Label>Description *</Label>
              <Input value={formDesc} onChange={e=>setFormDesc(e.target.value)} placeholder="Describe this journal entry…" className="rounded-xl"/>
            </div>
          </div>

          {/* Lines */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Journal Lines</Label>
              <Button size="sm" variant="outline" onClick={addLine} className="rounded-lg gap-1 text-xs"><Plus className="w-3.5 h-3.5"/>Add Line</Button>
            </div>
            <div className="rounded-xl border overflow-hidden overflow-x-auto">
              <table className="w-full text-sm min-w-[700px]">
                <thead className="bg-muted/40 border-b"><tr>
                  {["Account","Description","Branch","Debit (BHD)","Credit (BHD)",""].map(h=>(
                    <th key={h} className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">{h}</th>
                  ))}
                </tr></thead>
                <tbody className="divide-y">
                  {formLines.map(l=>(
                    <tr key={l.id}>
                      <td className="px-3 py-2 min-w-[200px]">
                        <SearchableSelect
                          value={l.accountId}
                          onValueChange={value=>updateLine(l.id,"accountId",value)}
                          options={[
                            { value: "", label: "Select account…" },
                            ...accs.filter(a=>a.status==="Active" && !a.is_group_account && !accs.some(child=>(child.parent_id ?? child.parentId)===a.id) && [formBranch,"All Branches"].includes(a.branch)).map(a=>({ value: String(a.id), label: `${a.code} — ${a.name}`, searchText: `${a.code} ${a.name}` })),
                          ]}
                          placeholder="Select account…"
                          searchPlaceholder="Search account code or name…"
                          className="h-8 rounded-lg px-2 py-1.5 text-xs"
                          aria-label="Journal line account"
                        />
                      </td>
                      <td className="px-3 py-2 min-w-[160px]">
                        <Input value={l.description} onChange={e=>updateLine(l.id,"description",e.target.value)} placeholder="Line description" className="rounded-lg h-8 text-xs"/>
                      </td>
                      <td className="px-3 py-2 min-w-[120px]">
                        <select className="w-full border rounded-lg px-2 py-1.5 text-xs bg-background" value={l.branch} onChange={e=>updateLine(l.id,"branch",e.target.value)}>
                          <option value="">Select branch…</option>
                          {branchOptions.map((b:string)=><option key={b}>{b}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-2 min-w-[110px]">
                        <Input type="number" step="0.001" value={l.debit} onChange={e=>updateLine(l.id,"debit",e.target.value)} placeholder="0.000" className="rounded-lg h-8 text-xs text-blue-700"/>
                      </td>
                      <td className="px-3 py-2 min-w-[110px]">
                        <Input type="number" step="0.001" value={l.credit} onChange={e=>updateLine(l.id,"credit",e.target.value)} placeholder="0.000" className="rounded-lg h-8 text-xs text-emerald-700"/>
                      </td>
                      <td className="px-3 py-2">
                        <Button size="icon" variant="ghost" onClick={()=>removeLine(l.id)} className="h-7 w-7 text-destructive"><Trash2 className="w-3.5 h-3.5"/></Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t bg-muted/20">
                  <tr>
                    <td colSpan={3} className="px-3 py-2 text-right text-xs font-semibold">Totals</td>
                    <td className="px-3 py-2 text-xs font-bold text-blue-700">{fmtBHD(totalDebit)}</td>
                    <td className="px-3 py-2 text-xs font-bold text-emerald-700">{fmtBHD(totalCredit)}</td>
                    <td/>
                  </tr>
                </tfoot>
              </table>
            </div>
            {!isBalanced && totalDebit > 0 && (
              <div className="flex items-center gap-2 text-amber-600 text-xs">
                <AlertCircle className="w-3.5 h-3.5"/><span>Entry is unbalanced by {fmtBHD(diff)}</span>
              </div>
            )}
            {isBalanced && <div className="flex items-center gap-2 text-emerald-600 text-xs"><Check className="w-3.5 h-3.5"/><span>Entry is balanced</span></div>}
          </div>
        </Card>

        <div className="flex gap-3">
          <Button variant="outline" onClick={()=>handleSave("Draft")} disabled={createMutation.isPending||updateMutation.isPending} className="rounded-xl gap-2">
            <Save className="w-4 h-4"/>Save as Draft
          </Button>
          <Button onClick={()=>handleSave("Pending Approval")} disabled={createMutation.isPending||updateMutation.isPending} className="rounded-xl gap-2">
            <Check className="w-4 h-4"/>Submit for Approval
          </Button>
        </div>
      </div>
    );
  }

  // ── List view ──────────────────────────────────────────────────────────
  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Journal Entries</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Double-entry bookkeeping with approval workflow</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Search journal entries…" className="pl-9 rounded-xl"/>
          </div>
          <ExcelBulkImport
            {...journalImportDefinition(accs, branches as string[])}
            title="Import Journal Entries"
            description="Use one Import Group value for each balanced journal entry. Account codes must match active posting-level accounts."
            filename="journal-entries-sample"
            notice="Every imported journal entry is saved as Draft. It will not be submitted for approval or posted to the ledger."
            onImport={data => api.journalEntries.create(data)}
            onComplete={() => qc.invalidateQueries({ queryKey: ["journal-entries"] })}
          />
          <Button
            type="button"
            variant="outline"
            className="rounded-xl gap-2"
            data-testid="button-download-journal-entries"
            disabled={exporting}
            onClick={() => void downloadAllJournalEntries()}
          >
            <Download className="h-4 w-4" />
            {exporting ? "Preparing Excel…" : "Download Excel"}
          </Button>
          <Button onClick={()=>openCreate()} className="rounded-xl gap-2"><Plus className="w-4 h-4"/>New Entry</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[["Posted",entriesError?"—":stats.posted,"bg-emerald-50 dark:bg-emerald-900/20","text-emerald-700"],
          ["Approved",entriesError?"—":stats.approved,"bg-blue-50 dark:bg-blue-900/20","text-blue-700"],
          ["Pending Approval",entriesError?"—":stats.pending,"bg-amber-50 dark:bg-amber-900/20","text-amber-700"],
          ["Draft",entriesError?"—":stats.draft,"bg-muted/30","text-foreground"]].map(([label,val,bg,color])=>(
          <Card key={label} className={`rounded-2xl border p-5 ${bg} cursor-pointer transition-all ${filterStatus===label?"ring-2 ring-primary":""}`}
            onClick={()=>{setPage(1);setFilterStatus(filterStatus===label?"":label as JournalStatus);}}>
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className={`text-2xl font-bold mt-1 ${color}`}>{val}</p>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1.5 text-xs text-muted-foreground">
          <span>From date</span>
          <Input
            aria-label="Journal entries from date"
            type="date"
            value={filterDateFrom}
            onChange={e=>{setPage(1);setFilterDateFrom(e.target.value);}}
            className="w-40 rounded-xl"
          />
        </label>
        <label className="grid gap-1.5 text-xs text-muted-foreground">
          <span>To date</span>
          <Input
            aria-label="Journal entries to date"
            type="date"
            value={filterDateTo}
            onChange={e=>{setPage(1);setFilterDateTo(e.target.value);}}
            className="w-40 rounded-xl"
          />
        </label>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterType} onChange={e=>{setPage(1);setFilterType(e.target.value);}}>
          <option value="">All Types</option>
          {VOUCHER_TYPES.map(t=><option key={t}>{t}</option>)}
        </select>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterBranch} onChange={e=>{setPage(1);setFilterBranch(e.target.value);}}>
          <option value="">All Branches</option>
          {(Array.isArray(branches)?branches:[]).map((b:string)=><option key={b}>{b}</option>)}
        </select>
        {(filterType||filterBranch||filterStatus||filterDateFrom||filterDateTo) && <button onClick={()=>{setPage(1);setFilterType("");setFilterBranch("");setFilterStatus("");setFilterDateFrom("");setFilterDateTo("");}} className="text-sm text-muted-foreground underline">Clear</button>}
      </div>

      {entriesQueryError && raw !== undefined && (
        <div role="status" className="text-sm text-amber-700">
          Could not refresh journal entries. Showing the last loaded data.
        </div>
      )}

      {canDecide && Array.isArray(approvalRows) && approvalRows.filter((row:any)=>row.status==="Pending").length > 0 && (
        <Card className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 dark:bg-amber-950/10">
          <h2 className="font-semibold mb-3">Pending journal approvals</h2>
          <div className="space-y-2">
            {approvalRows.filter((row:any)=>row.status==="Pending").map((row:any)=>(
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3">
                <div><p className="font-medium">{row.sourceNo || row.id}</p><p className="text-xs text-muted-foreground">{row.description} · submitted by {row.submittedBy}</p></div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={()=>setApprovalAction({ id:row.id, status:"Approved" })}>Approve</Button>
                  <Button size="sm" variant="outline" onClick={()=>setApprovalAction({ id:row.id, status:"Returned" })}>Return</Button>
                  <Button size="sm" variant="destructive" onClick={()=>setApprovalAction({ id:row.id, status:"Rejected" })}>Reject</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading journal entries…</div>
      ) : entriesError ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive space-y-3" data-testid="error-journal-entries">
          <div>
            <p className="font-semibold">Unable to load journal entries.</p>
            <p className="mt-1" data-testid="text-journal-entries-error">
              {entriesQueryFailure instanceof Error
                ? entriesQueryFailure.message
                : "The request failed. Check your connection and finance access, then try again."}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetchEntries()}
            disabled={isFetching}
            data-testid="button-retry-journal-entries"
          >
            {isFetching ? "Retrying..." : "Retry"}
          </Button>
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["No","Date","Type","Description","Branch","Debit","Credit","Status","Created By","Actions"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                  <tr><td colSpan={10} className="text-center py-8 text-muted-foreground">No journal entries found</td></tr>
                ) : filtered.map((e:any)=>{
                  const lines = getLines(e);
                  const dr = lines.reduce((s:number,l:any)=>s+Number(l.debit||0),0);
                  const cr = lines.reduce((s:number,l:any)=>s+Number(l.credit||0),0);
                  const next = e.status==="Approved" && !canDecide ? undefined : STATUS_NEXT[e.status as JournalStatus];
                  return (
                    <tr
                      key={e.id}
                      tabIndex={0}
                      aria-label={`Open journal entry ${e.no}`}
                      data-testid={`row-journal-entry-${e.id}`}
                      onClick={() => openEntryDetail(e)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openEntryDetail(e);
                        }
                      }}
                      className="cursor-pointer hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{e.no}</td>
                      <td className="px-4 py-3 text-muted-foreground">{e.date}</td>
                      <td className="px-4 py-3"><Badge variant="outline" className="text-xs">{e.voucher_type}</Badge></td>
                      <td className="px-4 py-3 max-w-[200px] truncate">{e.source_description || e.description}</td>
                      <td className="px-4 py-3 text-xs">{e.branch}</td>
                      <td className="px-4 py-3 font-semibold text-blue-700">{fmtBHD(dr)}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-700">{fmtBHD(cr)}</td>
                      <td className="px-4 py-3"><Badge variant="outline" className={`text-xs ${STATUS_COLORS[e.status]||""}`}>{e.status}</Badge></td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{formatFinanceCreator(e.created_by)}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1" onClick={(event) => event.stopPropagation()}>
                          <Button size="icon" variant="ghost" onClick={()=>openEntryDetail(e)} className="h-7 w-7"><Eye className="w-3.5 h-3.5"/></Button>
                          {["Draft","Returned"].includes(e.status) && (
                            <Button size="icon" variant="ghost" onClick={()=>openEdit(e)} className="h-7 w-7"><Edit2 className="w-3.5 h-3.5"/></Button>
                          )}
                          <Button size="icon" variant="ghost" onClick={()=>openCreate(e)} className="h-7 w-7"><Copy className="w-3.5 h-3.5"/></Button>
                          {e.status === "Posted" && <Button size="sm" variant="outline" onClick={()=>setReverseTarget(e)} className="h-7 text-xs rounded-lg px-2">Reverse</Button>}
                          {next && (
                            <Button size="sm" variant="outline" onClick={()=>advanceStatus(e)} disabled={statusMutation.isPending} className="h-7 text-xs rounded-lg px-2">
                              → {next}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {!isLoading && !entriesError && (
        <FinanceListPagination
          page={Number(pageData?.page ?? page)}
          pageSize={pageSize}
          totalCount={totalCount}
          totalPages={totalPages}
          isLoading={isFetching}
          onPageChange={setPage}
        />
      )}
      <Dialog open={!!approvalAction} onOpenChange={(open)=>{ if (!open) { setApprovalAction(null); setApprovalComment(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{approvalAction?.status} journal entry</DialogTitle></DialogHeader>
          <Textarea value={approvalComment} onChange={e=>setApprovalComment(e.target.value)} placeholder="Comment (optional)" />
          <DialogFooter>
            <Button variant="outline" onClick={()=>setApprovalAction(null)}>Cancel</Button>
            <Button disabled={approvalMutation.isPending} variant={approvalAction?.status==="Rejected"?"destructive":"default"} onClick={()=>{
              if (approvalAction) approvalMutation.mutate({ id:approvalAction.id, status:approvalAction.status, comment:approvalComment });
            }}>{approvalMutation.isPending?"Saving…":"Confirm"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!reverseTarget} onOpenChange={(open)=>{ if (!open) { setReverseTarget(null); setReverseReason(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reverse {reverseTarget?.no}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This creates a new balanced Draft with debits and credits swapped. It must pass normal approval before posting.</p>
          <Textarea value={reverseReason} onChange={e=>setReverseReason(e.target.value)} placeholder="Reason for reversal (required)" />
          <DialogFooter>
            <Button variant="outline" onClick={()=>setReverseTarget(null)}>Cancel</Button>
            <Button disabled={reverseMutation.isPending || !reverseReason.trim()} onClick={()=>{
              if (reverseTarget) reverseMutation.mutate({ id: reverseTarget.id, reason: reverseReason.trim() });
            }}>{reverseMutation.isPending ? "Creating…" : "Create reversal draft"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
