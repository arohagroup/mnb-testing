import { useState, useMemo, useEffect } from "react";
import { Search, Plus, Edit2, Trash2, Power, Eye, Download } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

const ACCOUNT_TYPES = ["Assets","Liabilities","Equity","Revenue","Cost of Goods Sold","Expenses","Other Income","Other Expenses"];

const TYPE_COLORS: Record<string,string> = {
  Assets:               "bg-blue-100 text-blue-700 border-blue-200",
  Liabilities:          "bg-rose-100 text-rose-700 border-rose-200",
  Equity:               "bg-indigo-100 text-indigo-700 border-indigo-200",
  Revenue:              "bg-emerald-100 text-emerald-700 border-emerald-200",
  "Cost of Goods Sold": "bg-amber-100 text-amber-700 border-amber-200",
  Expenses:             "bg-orange-100 text-orange-700 border-orange-200",
  "Other Income":       "bg-teal-100 text-teal-700 border-teal-200",
  "Other Expenses":     "bg-red-100 text-red-700 border-red-200",
};

const emptyForm = () => ({ code:"", name:"", type:"Assets", classification:"", isGroupAccount:false, status:"Active", parentId:"", branch:"Head Office" });
const MAPPING_TYPES: Record<string, string> = {
  accountsReceivable:"Assets", accountsPayable:"Liabilities", cashOnHand:"Assets", pettyCash:"Assets",
  vatControl:"Liabilities", salesRevenue:"Revenue", serviceChargeRevenue:"Revenue", operatingExpense:"Expenses", payrollExpense:"Expenses", fixedAssets:"Assets",
  cashOverage:"Other Income", cashShortage:"Other Expenses",
};
const MAPPING_LABELS: Record<string, string> = {
  accountsReceivable:"Accounts receivable", accountsPayable:"Accounts payable", cashOnHand:"Cash on hand",
  pettyCash:"Petty cash", vatControl:"VAT control", salesRevenue:"Sales revenue", serviceChargeRevenue:"Service-charge revenue",
  operatingExpense:"Operating expense", payrollExpense:"Payroll expense",
  fixedAssets:"Fixed assets", cashOverage:"Cash overage",
  cashShortage:"Cash shortage",
};
const PAYMENT_METHOD_FALLBACKS = [
  ["pm-1", "Cash"], ["pm-2", "Credit / Debit Card"], ["pm-3", "Benefit Pay"],
  ["pm-4", "Online Payment"], ["pm-5", "Corporate Account"], ["pm-6", "Voucher / Gift Card"],
];
const EXPENSE_CATEGORY_FALLBACKS = ["HR & Training", "Insurance", "Maintenance", "Marketing", "Office", "Utilities"];
const PURCHASE_CATEGORY_FALLBACKS = ["Dairy", "Dry Goods", "Meat & Poultry", "Packaging", "Produce", "Seafood"];

interface GoodsReceiptLine {
  item?: string;
  orderedQty?: number;
  receivedQty?: number;
  unit?: string;
  unitCost?: number;
  ordered_qty?: number;
  received_qty?: number;
  unit_cost?: number;
}

interface GoodsReceiptNote {
  id: string | number;
  no: string;
  date?: string;
  poRef?: string;
  vendor?: string;
  branch?: string;
  accountId?: string | number | null;
  status?: string;
  lines?: GoodsReceiptLine[] | string | null;
  remarks?: string;
}

function goodsReceiptLines(note: GoodsReceiptNote): GoodsReceiptLine[] {
  if (Array.isArray(note.lines)) return note.lines;
  if (typeof note.lines !== "string") return [];
  try {
    const parsed = JSON.parse(note.lines);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function goodsReceiptTotal(note: GoodsReceiptNote): number {
  return goodsReceiptLines(note).reduce((total, line) => {
    const quantity = Number(line.receivedQty ?? line.received_qty ?? 0);
    const unitCost = Number(line.unitCost ?? line.unit_cost ?? 0);
    return total + (Number.isFinite(quantity) && Number.isFinite(unitCost) ? quantity * unitCost : 0);
  }, 0);
}

function formatGoodsReceiptDate(date?: string): string {
  if (!date) return "—";
  const value = date.slice(0, 10);
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

const mappingTypesFor = (field: string) => {
  if (field === "expenseCategoryAccounts") return ["Expenses"];
  if (field === "payrollExpense" || field === "operatingExpense") return ["Expenses"];
  if (field === "paymentMethodAccounts") return ["Assets", "Liabilities"];
  if (field === "purchaseCategoryAccounts") return ["Assets", "Cost of Goods Sold", "Expenses"];
  return ["Assets"];
};

export default function ChartOfAccounts() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [typeCardFilter, setTypeCardFilter] = useState<string|null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editAccount, setEditAccount] = useState<any|null>(null);
  const [deleteId, setDeleteId] = useState<string|null>(null);
  const [selectedAccountForNotes, setSelectedAccountForNotes] = useState<any|null>(null);
  const [form, setForm] = useState(emptyForm());

  const { data: raw, isLoading, isError: accountsError } = useQuery({ queryKey: ["accounts"], queryFn: api.accounts.list });
  const { data: classifications = {} } = useQuery({ queryKey: ["account-classifications"], queryFn: api.accounts.classifications });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const { data: mappingData, isLoading: mappingsLoading, isError: mappingsError } = useQuery({
    queryKey: ["finance-account-mappings"], queryFn: api.finance.accountMappings,
  });
  const { data: bankAccounts = [] } = useQuery({ queryKey: ["bank-accounts"], queryFn: api.finance.bankAccounts });
  const { data: paymentMethods = [] } = useQuery({ queryKey: ["payment-methods"], queryFn: api.paymentMethods.list });
  const { data: expenses = [] } = useQuery({ queryKey: ["expenses"], queryFn: api.expenses.list });
  const { data: purchaseEntries = [] } = useQuery({ queryKey: ["purchase-entries"], queryFn: api.purchaseEntries.list });
  const goodsReceivingQuery = useQuery<GoodsReceiptNote[]>({
    queryKey: ["goodsReceiving"],
    queryFn: api.goodsReceiving.list,
  });
  const goodsReceiving = Array.isArray(goodsReceivingQuery.data) ? goodsReceivingQuery.data : [];
  const linkedGoodsReceipts = useMemo(() => {
    if (!selectedAccountForNotes) return [];
    return goodsReceiving.filter(note => String(note.accountId ?? "") === String(selectedAccountForNotes.id));
  }, [goodsReceiving, selectedAccountForNotes]);
  const postingEventsQuery = useQuery({ queryKey: ["finance-posting-events"], queryFn: api.finance.postingEvents });
  const accounts: any[] = Array.isArray(raw) ? raw : [];
  const [mappingForm, setMappingForm] = useState<Record<string, any>>({});
  const [mappingError, setMappingError] = useState("");
  const postingRetry = useMutation({
    mutationFn: api.finance.retryPostingEvent,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["finance-posting-events"] }); toast({ title: "Posting retry submitted" }); },
    onError: (e: any) => toast({ title: "Retry failed", description: e.message, variant: "destructive" }),
  });
  useEffect(() => { if (!mappingsLoading) setMappingForm(mappingData || {}); }, [mappingsLoading, mappingData]);
  const leafAccounts = useMemo(() => {
    const parentIds = new Set(accounts.map(a => a.parentId ?? a.parent_id).filter(Boolean));
    return accounts.filter(a => a.status === "Active" && !a.is_group_account && !parentIds.has(a.id));
  }, [accounts]);
  const mappingMutation = useMutation({
    mutationFn: api.finance.updateAccountMappings,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["finance-account-mappings"] });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      setMappingError(""); toast({ title: "Account mappings saved" });
    },
    onError: (e: any) => {
      let message = e.message;
      try { message = JSON.parse(message)?.error || message; } catch { /* plain response */ }
      setMappingError(message); toast({ title: "Mapping validation failed", description: message, variant: "destructive" });
    },
  });

  const createMutation = useMutation({
    mutationFn: api.accounts.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast({ title: "Account Created" }); setCreateOpen(false); setForm(emptyForm()); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id:string; data:any }) => api.accounts.update(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast({ title: "Account Updated" }); setEditAccount(null); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id:string; status:string }) => api.accounts.updateStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["accounts"] }),
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const deleteMutation = useMutation({
    mutationFn: api.accounts.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast({ title: "Account deactivated; history retained" }); setDeleteId(null); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = useMemo(() => accounts.filter(a => {
    const q = search.toLowerCase();
    if (q && !(a.code||"").toLowerCase().includes(q) && !(a.name||"").toLowerCase().includes(q)) return false;
    if (typeCardFilter && a.type !== typeCardFilter) return false;
    if (filterType   && a.type   !== filterType)   return false;
    if (filterStatus && a.status !== filterStatus) return false;
    return true;
  }).sort((a,b)=>(a.code||"").localeCompare(b.code)), [accounts, search, typeCardFilter, filterType, filterStatus]);

  const stats = {
    total: accounts.length,
    active: accounts.filter(a=>a.status==="Active").length,
    assets: accounts.filter(a=>a.type==="Assets").length,
    liabilities: accounts.filter(a=>a.type==="Liabilities").length,
    revenue: accounts.filter(a=>a.type==="Revenue").length,
    expenses: accounts.filter(a=>a.type==="Expenses").length,
  };

  const openCreate = () => { setForm(emptyForm()); setCreateOpen(true); };
  const openEdit   = (acc:any) => {
    setForm({ code:acc.code, name:acc.name, type:acc.type, classification:acc.classification||"", isGroupAccount:!!acc.is_group_account, status:acc.status, parentId:getParentId(acc)||"", branch:acc.branch });
    setEditAccount(acc);
  };

  const handleSave = () => {
    if (!form.code.trim() || !form.name.trim() || !form.classification) {
      toast({ title: "Validation Error", description: "Account Code, Name and Classification are required.", variant: "destructive" }); return;
    }
    if (editAccount) {
      updateMutation.mutate({ id: editAccount.id, data: { ...form, parentId: form.parentId || null } });
    } else {
      createMutation.mutate({ ...form, parentId: form.parentId || null, createdDate: new Date().toISOString().slice(0,10) });
    }
  };

  const handleDelete = () => {
    if (!deleteId) return;
    if (accounts.some(a => getParentId(a) === deleteId)) {
      toast({ title: "Cannot Delete", description: "Remove sub-accounts first.", variant: "destructive" });
      setDeleteId(null); return;
    }
    deleteMutation.mutate(deleteId);
  };

  const getParentId = (acc: any) => acc.parentId ?? acc.parent_id ?? null;
  const getParentName = (parentId?: string|null) =>
    parentId ? (accounts.find(a=>a.id===parentId)?.name ?? parentId) : "—";
  const levelFor = (parentId: string|null) => {
    let level = 1;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId); level++;
      parentId = getParentId(accounts.find(a=>a.id===parentId) || {});
    }
    return level;
  };

  const summaryCards = [
    { label:"Total Accounts", value:stats.total,      filter:null,         color:"text-foreground" },
    { label:"Active",         value:stats.active,     filter:null,         color:"text-emerald-600" },
    { label:"Assets",         value:stats.assets,     filter:"Assets",     color:"text-blue-600" },
    { label:"Liabilities",    value:stats.liabilities,filter:"Liabilities",color:"text-rose-600" },
    { label:"Revenue",        value:stats.revenue,    filter:"Revenue",    color:"text-emerald-600" },
    { label:"Expenses",       value:stats.expenses,   filter:"Expenses",   color:"text-orange-600" },
  ];
  const paymentOptions = (Array.isArray(paymentMethods) && paymentMethods.length
    ? paymentMethods.map((m: any) => [String(m.id), m.name || m.label || String(m.id)])
    : PAYMENT_METHOD_FALLBACKS);
  const expenseCategories = Array.from(new Set((Array.isArray(expenses) ? expenses : []).map((e: any) => e.category).filter(Boolean)));
  const purchaseCategories = Array.from(new Set((Array.isArray(purchaseEntries) ? purchaseEntries : []).flatMap((p: any) => {
    const lines = typeof p.lines === "string" ? (() => { try { return JSON.parse(p.lines); } catch { return []; } })() : (p.lines || []);
    return [p.category, ...lines.map((l: any) => l.category)].filter(Boolean);
  })));
  const configuredExpenseCategories = expenseCategories.length ? expenseCategories : EXPENSE_CATEGORY_FALLBACKS;
  const configuredPurchaseCategories = purchaseCategories.length ? purchaseCategories : PURCHASE_CATEGORY_FALLBACKS;
  const accountSelect = (field: string, value: string, onChange: (value: string) => void, allowedTypes = mappingTypesFor(field)) => (
    <select className="w-full border rounded-lg px-3 py-2 bg-background" value={value || ""} onChange={e => onChange(e.target.value)}>
      <option value="">Not configured</option>
      {leafAccounts.filter(a => allowedTypes.includes(a.type)).map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
    </select>
  );
  const setNestedMapping = (group: string, key: string, value: string) =>
    setMappingForm(prev => ({ ...prev, [group]: { ...(prev[group] || {}), [key]: value || undefined } }));

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Chart of Accounts</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Account hierarchy and balance management</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search accounts…" className="pl-9 rounded-xl"/>
          </div>
          <Button onClick={openCreate} className="rounded-xl gap-2"><Plus className="w-4 h-4"/>Add Account</Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
        {summaryCards.map(c => (
          <Card
            key={c.label}
            className={`rounded-2xl border p-4 cursor-pointer transition-all hover:shadow-sm ${typeCardFilter===c.filter&&c.filter?"ring-2 ring-primary":""}`}
            onClick={() => setTypeCardFilter(typeCardFilter===c.filter?null:c.filter)}
          >
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className={`text-2xl font-bold mt-1 ${c.color}`}>{c.value}</p>
          </Card>
        ))}
      </div>

      <Card className="rounded-2xl border p-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="font-semibold">Finance account mappings</h2>
            <p className="text-sm text-muted-foreground">Choose active leaf accounts for automated finance postings. No defaults are assumed.</p>
          </div>
          <Button onClick={() => {
            const { __loaded, ...payload } = mappingForm;
            mappingMutation.mutate({
              ...payload,
              bankAccounts: Object.fromEntries(Object.entries(payload.bankAccounts || {}).filter(([, value]) => value)),
              paymentMethodAccounts: Object.fromEntries(Object.entries(payload.paymentMethodAccounts || {}).filter(([, value]) => value)),
              expenseCategoryAccounts: Object.fromEntries(Object.entries(payload.expenseCategoryAccounts || {}).filter(([, value]) => value)),
              purchaseCategoryAccounts: Object.fromEntries(Object.entries(payload.purchaseCategoryAccounts || {}).filter(([, value]) => value)),
            });
          }} disabled={mappingMutation.isPending || mappingsLoading} className="rounded-xl">
            {mappingMutation.isPending ? "Saving…" : "Save mappings"}
          </Button>
        </div>
        {mappingError && <p className="text-sm text-destructive mb-3">{mappingError}</p>}
        {mappingsError && <p role="alert" className="text-sm text-destructive mb-3">Unable to load account mappings. Please try again.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(MAPPING_TYPES).map(([field, type]) => (
            <label key={field} className="space-y-1.5 text-sm">
              <span className="font-medium">{MAPPING_LABELS[field]} <span className="text-muted-foreground">({type})</span></span>
              <select className="w-full border rounded-lg px-3 py-2 bg-background" value={mappingForm[field] || ""}
                onChange={e => setMappingForm(prev => ({ ...prev, [field]: e.target.value || undefined }))}>
                <option value="">Not configured</option>
                {leafAccounts.filter(a => a.type === type).map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </label>
          ))}
        </div>
        {Array.isArray(bankAccounts) && bankAccounts.length > 0 && (
          <div className="mt-5 pt-4 border-t">
            <h3 className="font-medium text-sm mb-3">Bank account mappings (Assets)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {bankAccounts.map((bank: any) => (
                <label key={bank.id} className="space-y-1.5 text-sm">
                  <span className="font-medium">{bank.code || bank.id} — {bank.name || "Bank account"}</span>
                  <select className="w-full border rounded-lg px-3 py-2 bg-background" value={(mappingForm.bankAccounts || {})[bank.id] || ""}
                    onChange={e => setMappingForm(prev => ({ ...prev, bankAccounts: { ...(prev.bankAccounts || {}), [bank.id]: e.target.value } }))}>
                    <option value="">Not configured</option>
                    {leafAccounts.filter(a => a.type === "Assets").map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="mt-5 pt-4 border-t space-y-5">
          <div>
            <h3 className="font-medium text-sm mb-3">Payment method mappings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {paymentOptions.map(([id, label]) => <label key={id} className="space-y-1.5 text-sm">
                <span className="font-medium">{label} <span className="text-muted-foreground">({id})</span></span>
                {accountSelect(
                  "paymentMethodAccounts",
                  mappingForm.paymentMethodAccounts?.[id],
                  value => setNestedMapping("paymentMethodAccounts", id, value),
                  id === "pm-6" ? ["Assets", "Liabilities"] : ["Assets"],
                )}
              </label>)}
            </div>
          </div>
          <div>
            <h3 className="font-medium text-sm mb-3">Expense category mappings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {configuredExpenseCategories.map(category => <label key={category} className="space-y-1.5 text-sm">
                <span className="font-medium">{category}</span>
                {accountSelect("expenseCategoryAccounts", mappingForm.expenseCategoryAccounts?.[category], value => setNestedMapping("expenseCategoryAccounts", category, value))}
              </label>)}
            </div>
          </div>
          <div>
            <h3 className="font-medium text-sm mb-3">Purchase category mappings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {configuredPurchaseCategories.map(category => <label key={category} className="space-y-1.5 text-sm">
                <span className="font-medium">{category}</span>
                {accountSelect("purchaseCategoryAccounts", mappingForm.purchaseCategoryAccounts?.[category], value => setNestedMapping("purchaseCategoryAccounts", category, value))}
              </label>)}
            </div>
          </div>
          <label className="block max-w-md space-y-1.5 text-sm">
            <span className="font-medium">Input VAT control <span className="text-muted-foreground">(Assets)</span></span>
            {accountSelect("vatInputControl", mappingForm.vatInputControl, value => setMappingForm(prev => ({ ...prev, vatInputControl: value || undefined })))}
          </label>
        </div>
      </Card>

      <Card className="rounded-2xl border p-5">
        <div className="mb-4">
          <h2 className="font-semibold">Posting review</h2>
          <p className="text-sm text-muted-foreground">Events requiring review before they can affect the ledger.</p>
        </div>
        {postingEventsQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading posting events…</p>
          : postingEventsQuery.isError ? <p className="text-sm text-destructive">Unable to load posting events. Please try again.</p>
          : !postingEventsQuery.data?.events?.length ? <p className="text-sm text-muted-foreground">No posting review events.</p>
          : <div className="space-y-3">
            {postingEventsQuery.data.events.map((event: any) => <div key={event.id} className="rounded-xl border p-3 flex flex-col md:flex-row md:items-start md:justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{event.status}</Badge>
                  <span className="font-medium">{event.eventType || event.event_type}</span>
                  <span className="text-xs text-muted-foreground">{event.sourceType || event.source_type}: {event.sourceNo || event.source_id || event.sourceId}</span>
                </div>
                <p className="text-sm text-muted-foreground mt-1">{event.reason || "No reason provided."}</p>
                {event.journalEntryId && <p className="text-xs text-muted-foreground mt-1">Journal: {event.journalEntryId}</p>}
              </div>
              {(event.status === "NeedsReview" || event.status === "needs_review") && event.retryable && <Button size="sm" variant="outline" className="rounded-lg shrink-0" disabled={postingRetry.isPending} onClick={() => postingRetry.mutate(String(event.id))}>
                {postingRetry.isPending ? "Retrying…" : "Retry"}
              </Button>}
            </div>)}
          </div>}
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterType} onChange={e=>setFilterType(e.target.value)}>
          <option value="">All Types</option>
          {ACCOUNT_TYPES.map(t=><option key={t}>{t}</option>)}
        </select>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option>Active</option><option>Inactive</option>
        </select>
        {(filterType||filterStatus||typeCardFilter) && (
          <button onClick={()=>{setFilterType("");setFilterStatus("");setTypeCardFilter(null);}} className="text-sm text-muted-foreground underline">Clear</button>
        )}
        <span className="text-sm text-muted-foreground ml-auto">{filtered.length} account{filtered.length!==1?"s":""}</span>
      </div>
      <p className="text-xs text-muted-foreground -mt-4">Select an account name to see the Goods Receipt Notes assigned to it.</p>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading accounts…</div>
      ) : accountsError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the chart of accounts. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Code","Account Name","Type","Classification","Parent Account","Branch","Balance","Status","Actions"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                  <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No accounts found</td></tr>
                ) : filtered.map((acc:any) => (
                  <tr key={acc.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-primary">{acc.code}</td>
                    <td className="px-4 py-3 font-medium" style={{paddingLeft:16+12*(levelFor(getParentId(acc))-1)}}>
                      <button
                        type="button"
                        aria-label={`View goods receipt notes for ${acc.name}`}
                        onClick={() => setSelectedAccountForNotes(acc)}
                        className="text-left hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
                      >
                        {acc.name}
                      </button>
                      <p className="text-xs text-muted-foreground">{acc.is_group_account ? "Group" : "Posting"} · Level {levelFor(getParentId(acc))} · Created {acc.created_date}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-xs ${TYPE_COLORS[acc.type]||""}`}>{acc.type}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">{acc.classification || "Needs classification review"}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{getParentName(getParentId(acc))}</td>
                    <td className="px-4 py-3 text-xs">{acc.branch}</td>
                    <td className="px-4 py-3 font-semibold">BHD {Number(acc.balance).toFixed(3)}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-xs ${acc.status==="Active"?"bg-emerald-100 text-emerald-700 border-emerald-200":"bg-slate-100 text-slate-600"}`}>
                        {acc.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" onClick={()=>openEdit(acc)} className="h-7 w-7"><Edit2 className="w-3.5 h-3.5"/></Button>
                        <Button size="icon" variant="ghost" onClick={()=>statusMutation.mutate({id:acc.id,status:acc.status==="Active"?"Inactive":"Active"})} className="h-7 w-7">
                          <Power className="w-3.5 h-3.5"/>
                        </Button>
                        <Button size="icon" variant="ghost" onClick={()=>setDeleteId(acc.id)} className="h-7 w-7 text-destructive hover:text-destructive"><Trash2 className="w-3.5 h-3.5"/></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {accountsError && raw !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the chart of accounts. Showing the last loaded data.</p>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={createOpen || !!editAccount} onOpenChange={o => { if(!o){setCreateOpen(false);setEditAccount(null);} }}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editAccount ? "Edit Account" : "Add Account"}</DialogTitle>
            <DialogDescription>{editAccount ? `Editing ${editAccount.code} — ${editAccount.name}` : "Create a new account in the chart of accounts."}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Account Code *</Label>
              <Input value={form.code} onChange={e=>setForm(f=>({...f,code:e.target.value}))} placeholder="e.g. 1001" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Account Name *</Label>
              <Input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="Account name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value,classification:"",parentId:""}))}>
                {ACCOUNT_TYPES.map(t=><option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Classification *</Label>
              <select aria-label="Classification" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.classification} onChange={e=>setForm(f=>({...f,classification:e.target.value}))}>
                <option value="">Select classification</option>
                {(classifications[form.type] || []).map(c=><option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Account role *</Label>
              <select aria-label="Account role" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={String(form.isGroupAccount)} onChange={e=>setForm(f=>({...f,isGroupAccount:e.target.value==="true"}))}>
                <option value="false">Posting / Leaf account</option><option value="true">Group account</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <select aria-label="Account status" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}><option>Active</option><option>Inactive</option></select>
            </div>
            <div className="space-y-1.5">
              <Label>Parent Account</Label>
              <p className="text-xs text-muted-foreground">Account Level: {levelFor(form.parentId || null)} (from parent)</p>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.parentId} onChange={e=>setForm(f=>({...f,parentId:e.target.value}))}>
                <option value="">None (top-level)</option>
                {accounts.filter(a=>a.id!==editAccount?.id && a.is_group_account && a.status==="Active" && a.type===form.type && [form.branch,"All Branches"].includes(a.branch)).map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label>Branch</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e=>setForm(f=>({...f,branch:e.target.value}))}>
                <option>Head Office</option>
                {(Array.isArray(branches)?branches:[]).map((b:string)=><option key={b}>{b}</option>)}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>{setCreateOpen(false);setEditAccount(null);}} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending||updateMutation.isPending} className="rounded-xl">
              {createMutation.isPending||updateMutation.isPending?"Saving…":editAccount?"Update Account":"Create Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteId} onOpenChange={o=>!o&&setDeleteId(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Deactivate Account</DialogTitle>
            <DialogDescription>The account and its history will be retained. Inactive accounts cannot receive new postings.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setDeleteId(null)} className="rounded-xl">Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending} className="rounded-xl">
              {deleteMutation.isPending?"Deactivating…":"Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedAccountForNotes} onOpenChange={open => !open && setSelectedAccountForNotes(null)}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              Goods Receipt Notes — {selectedAccountForNotes?.code} {selectedAccountForNotes?.name}
            </DialogTitle>
            <DialogDescription>
              Notes are listed here when this account was selected on the GRN. This reference does not change the account balance or post a journal entry.
            </DialogDescription>
          </DialogHeader>

          {goodsReceivingQuery.isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading linked goods receipt notes…</p>
          ) : goodsReceivingQuery.isError ? (
            <div className="py-8 text-center space-y-3">
              <p role="alert" className="text-sm text-destructive">Unable to load goods receipt notes.</p>
              <Button variant="outline" className="rounded-xl" onClick={() => goodsReceivingQuery.refetch()}>Try again</Button>
            </div>
          ) : linkedGoodsReceipts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No goods receipt notes are assigned to this account yet. Select it in the Account field when creating a GRN.
            </p>
          ) : (
            <div className="space-y-3">
              {linkedGoodsReceipts.map(note => {
                const lines = goodsReceiptLines(note);
                return (
                  <Card key={note.id} className="rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-primary">{note.no || `GRN #${note.id}`}</h3>
                        <p className="text-xs text-muted-foreground">{formatGoodsReceiptDate(note.date)}</p>
                      </div>
                      {note.status && <Badge variant="outline">{note.status}</Badge>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
                      <p><span className="text-muted-foreground">Vendor: </span>{note.vendor || "—"}</p>
                      <p><span className="text-muted-foreground">Branch: </span>{note.branch || "—"}</p>
                      <p><span className="text-muted-foreground">PO Ref: </span>{note.poRef || "—"}</p>
                    </div>
                    {lines.length > 0 && (
                      <div className="rounded-lg border divide-y">
                        {lines.map((line, index) => {
                          const received = Number(line.receivedQty ?? line.received_qty ?? 0);
                          const unitCost = Number(line.unitCost ?? line.unit_cost ?? 0);
                          return (
                            <div key={`${note.id}-line-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                              <span className="font-medium">{line.item || "Item"}</span>
                              <span className="text-muted-foreground">
                                {Number.isFinite(received) ? received : 0} {line.unit || ""}
                                {Number.isFinite(unitCost) && ` × BHD ${unitCost.toFixed(3)}`}
                              </span>
                              <span className="font-medium">BHD {(Number.isFinite(received) && Number.isFinite(unitCost) ? received * unitCost : 0).toFixed(3)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {note.remarks && <p className="text-sm text-muted-foreground">Remarks: {note.remarks}</p>}
                    <div className="border-t pt-2 flex justify-between text-sm font-semibold">
                      <span>Total received</span>
                      <span>BHD {goodsReceiptTotal(note).toFixed(3)}</span>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="rounded-xl" onClick={() => setSelectedAccountForNotes(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
