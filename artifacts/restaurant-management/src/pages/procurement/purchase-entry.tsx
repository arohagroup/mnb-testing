import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, FileText, Printer, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { NavigationContextBreadcrumb } from "@/components/navigation-context-breadcrumb";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { purchaseEntryImportDefinition } from "@/lib/excel-import-transactions";
import { accountDisplayLabel } from "@/lib/account-hierarchy";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { PopupDetailRow } from "@/components/ui/popup-detail-row";

type PurchaseStatus = "Draft" | "Approved" | "Received" | "Paid";

interface PurchaseEntry {
  id: string; no: string; vendor: string; date: string;
  invoiceNo: string; item: string; category: string;
  quantity: number; unitPrice: number; vat: number; total: number;
  status: PurchaseStatus; accountId?: string | null;
  grniFlow?: boolean; goodsReceiptId?: number | null; goodsReceiptNo?: string | null;
  financeStatus?: string | null; financeReason?: string | null;
  paymentStatus?: string;
}
interface AccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  isGroupAccount: boolean;
}

const STATUS_COLORS: Record<PurchaseStatus, string> = {
  Paid:     "bg-emerald-100 text-emerald-700 border-emerald-200",
  Received: "bg-blue-100 text-blue-700 border-blue-200",
  Approved: "bg-amber-100 text-amber-700 border-amber-200",
  Draft:    "bg-muted text-muted-foreground border-border",
};

const ALL_STATUSES: PurchaseStatus[] = ["Draft", "Approved", "Received", "Paid"];
const CATEGORIES = ["Produce", "Meat & Poultry", "Beverages", "Dry Goods", "Packaging", "Other"];
const DIRECT_INVOICE_GRN_VALUE = "__direct_invoice__";

const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

const emptyForm = () => ({ vendor: "", date: "", invoiceNo: "", item: "", category: "", accountId: "", goodsReceiptId: "", quantity: "", unitPrice: "", vat: "" });

export default function PurchaseEntry() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<PurchaseStatus | null>(null);
  const [selected, setSelected] = useState<PurchaseEntry | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const { data: grnOptions = [], isLoading: grnLoading, isError: grnError } = useQuery<any[]>({
    queryKey: ["invoice-grn-options", editingId],
    queryFn: () => api.purchaseEntries.grnOptions(editingId),
    enabled: createOpen,
  });
  const selectedGrn = grnOptions.find(grn => String(grn.id) === form.goodsReceiptId);
  const categoryOptions = form.category && !CATEGORIES.includes(form.category)
    ? [form.category, ...CATEGORIES]
    : CATEGORIES;

  const { data: purchases = [], isLoading } = useQuery<PurchaseEntry[]>({
    queryKey: ["purchaseEntries"],
    queryFn: () => api.purchaseEntries.list(),
  });
  const sourceLinkHandled = useRef(false);
  useEffect(() => {
    if (sourceLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("purchaseId");
    const requestedNo = params.get("purchaseNo");
    if (!requestedId && !requestedNo) {
      sourceLinkHandled.current = true;
      return;
    }
    if (isLoading) return;
    sourceLinkHandled.current = true;
    const requested = purchases.find(purchase =>
      (requestedId && String(purchase.id) === requestedId)
      || (requestedNo && (purchase.no === requestedNo || purchase.invoiceNo === requestedNo)),
    );
    if (requested) setSelected(requested);
    else setSearch(requestedNo || requestedId || "");
  }, [isLoading, purchases]);

  const { data: vendors = [], isLoading: vendorsLoading } = useQuery<any[]>({
    queryKey: ["vendors"],
    queryFn: api.vendors.list,
  });
  const {
    data: accountOptions = [],
    isLoading: accountOptionsLoading,
    isError: accountOptionsError,
  } = useQuery<AccountOption[]>({
    queryKey: ["purchase-entry-account-options"],
    queryFn: api.purchaseEntries.accountOptions,
  });
  const accountById = new Map(accountOptions.map(account => [account.id, account]));
  const { data: taxSettings, isLoading: taxLoading, isError: taxError } = useQuery({
    queryKey: ["tax-settings"],
    queryFn: api.settings.tax,
    staleTime: 60_000,
  });
  const defaultVat = (() => {
    const categories = taxSettings?.categories ?? {};
    const key = form.category.toLowerCase().replace(/ & /g, "_").replace(/\s+/g, "_");
    const aliases: Record<string, string[]> = {
      produce: ["produce", "food"], "meat_poultry": ["meat_poultry", "food"],
      beverages: ["beverages", "beverage"], "dry_goods": ["dry_goods", "food"],
      packaging: ["packaging"], other: ["other"],
    };
    const categoryRate = Object.entries(categories).find(([name]) =>
      (aliases[key] ?? [key]).some(alias => name.toLowerCase() === alias),
    )?.[1];
    return Number(categoryRate ?? taxSettings?.vat?.vatRate ?? 0);
  })();
  const effectiveVat = form.vat === "" ? defaultVat : (parseFloat(form.vat) || 0);

  const createMutation = useMutation({
    mutationFn: (data: any) => editingId ? api.purchaseEntries.update(editingId, data) : api.purchaseEntries.create(data),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["purchaseEntries"] });
      qc.invalidateQueries({ queryKey: ["vat-reports"] });
      qc.invalidateQueries({ queryKey: ["accounts-payable"] });
      qc.invalidateQueries({ queryKey: ["invoice-grn-options"] });
      setCreateOpen(false);
      setForm(emptyForm());
      setEditingId(null);
      toast({ title: "Draft Saved", description: `${saved.no} saved. No ledger balance changed yet.` });
    },
    onError: (error: Error) => toast({ title: "Invoice not saved", description: error.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.purchaseEntries.updateStatus(id, status),
    onSuccess: (updated) => {
      qc.invalidateQueries();
      setSelected(prev => prev ? { ...prev, ...updated,
        financeStatus: updated.financePosting?.status ?? prev.financeStatus,
        financeReason: updated.financePosting?.reason ?? prev.financeReason,
      } : prev);
      toast({ title: updated.financePosting?.status === "NeedsReview" ? "Saved — finance review needed" : "Status Updated",
        description: updated.financePosting?.reason ?? `Marked as ${updated.status}.` });
    },
    onError: (error: Error) => toast({ title: "Status not changed", description: error.message, variant: "destructive" }),
  });

  const filtered = purchases.filter(p => {
    const q = search.toLowerCase();
    return (p.no.toLowerCase().includes(q) || p.vendor.toLowerCase().includes(q) || p.item.toLowerCase().includes(q) || p.invoiceNo.toLowerCase().includes(q))
      && (!statusFilter || p.status === statusFilter);
  });
  const purchaseColumns: DataTableColumn<PurchaseEntry>[] = [
    { field: "no", headerName: "Purchase No", minWidth: 130, flex: 0.9, cellClass: "font-semibold text-primary" },
    {
      field: "invoiceNo",
      headerName: "Supplier Invoice No",
      minWidth: 155,
      valueFormatter: params => params.value || "—",
    },
    { field: "vendor", headerName: "Vendor", minWidth: 190, flex: 1.1 },
    {
      field: "item",
      headerName: "Item",
      minWidth: 220,
      flex: 1.4,
      cellRenderer: params => {
        const purchase = params.data as PurchaseEntry | undefined;
        if (!purchase) return null;
        return (
          <div className="flex min-w-0 items-center gap-1">
            <span className="min-w-0 flex-1 truncate" title={purchase.item}>{purchase.item || "—"}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              aria-label={`More details for ${purchase.no}`}
              title="View full invoice details"
              onClick={event => {
                event.stopPropagation();
                setSelected(purchase);
              }}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </div>
        );
      },
    },
    { field: "category", headerName: "Category", minWidth: 140 },
    { field: "date", headerName: "Date", minWidth: 130, valueFormatter: params => fmtDate(String(params.value ?? "")) },
    {
      field: "goodsReceiptNo",
      headerName: "GRN Match",
      minWidth: 135,
      valueFormatter: params => params.value || "—",
    },
    { field: "quantity", headerName: "Quantity", minWidth: 105, dataType: "number", decimals: 3 },
    { field: "unitPrice", headerName: "Unit Price", minWidth: 125, dataType: "currency" },
    { field: "vat", headerName: "VAT %", minWidth: 90, dataType: "percent", decimals: 1 },
    {
      colId: "status",
      headerName: "Status",
      minWidth: 130,
      cellRenderer: params => {
        const purchase = params.data as PurchaseEntry | undefined;
        if (!purchase) return null;
        const label = purchase.paymentStatus || (purchase.status === "Received" ? "Posted" : purchase.status);
        return <Badge variant="outline" className={`text-xs font-semibold border ${STATUS_COLORS[purchase.status]}`}>{label}</Badge>;
      },
    },
    { field: "total", headerName: "Total", minWidth: 140, dataType: "currency", cellClass: "font-semibold" },
  ];

  const totals = {
    paid:     purchases.filter(p => p.status === "Paid").reduce((s, p) => s + Number(p.total), 0),
    received: purchases.filter(p => p.status === "Received").reduce((s, p) => s + Number(p.total), 0),
    approved: purchases.filter(p => p.status === "Approved").reduce((s, p) => s + Number(p.total), 0),
  };

  const handleCreate = () => {
    if (taxLoading || taxError || !taxSettings) {
      toast({ title: "Tax settings unavailable", description: "Load saved tax settings before creating a purchase entry.", variant: "destructive" });
      return;
    }
    const qty = parseFloat(form.quantity) || 0;
    const price = parseFloat(form.unitPrice) || 0;
    if (!form.vendor.trim() || !form.date || !form.item.trim() || !form.category || qty <= 0 || price <= 0) {
      toast({ title: "Validation Error", description: "Vendor, invoice date, item, category, quantity, and unit price are required.", variant: "destructive" });
      return;
    }
    createMutation.mutate({
      vendor: form.vendor,
      date: form.date || undefined,
      invoiceNo: form.invoiceNo,
      item: form.item,
      category: form.category,
      accountId: form.accountId || null,
      goodsReceiptId: form.goodsReceiptId ? Number(form.goodsReceiptId) : null,
      quantity: qty,
      unitPrice: price,
      vat: effectiveVat,
    });
  };

  const previewTotal = ((parseFloat(form.quantity) || 0) * (parseFloat(form.unitPrice) || 0) * (1 + effectiveVat / 100));

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <NavigationContextBreadcrumb destination="Vendor Invoice" />
      {taxLoading && <div data-testid="status-tax-loading" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">Loading tax settings…</div>}
      {taxError && <div data-testid="status-tax-error" role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Tax settings could not be loaded. Purchase entry creation is disabled until saved tax settings are available.</div>}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Vendor Invoice Register</h1>
          <p className="text-muted-foreground text-sm mt-0.5">{purchases.length} total purchases</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search purchases…" className="pl-9 w-full rounded-xl" />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" className="rounded-xl" onClick={() => window.print()}><Printer className="w-4 h-4" /></Button>
            <ExcelBulkImport
              {...purchaseEntryImportDefinition(vendors, purchases)}
              title="Import Purchase Entries"
              description="Upload one purchase line per row. Vendor names and purchase details are checked before saving."
              filename="purchase-entries-sample"
              notice="Every imported purchase entry is created as Draft. This does not receive stock, pay a supplier, or post finance entries."
              disabled={vendorsLoading || taxLoading || taxError || !taxSettings}
              onImport={data => api.purchaseEntries.create(data)}
              onComplete={() => qc.invalidateQueries({ queryKey: ["purchaseEntries"] })}
            />
            <Button onClick={() => setCreateOpen(true)} disabled={taxLoading || taxError || !taxSettings} className="rounded-xl gap-2 flex-1 sm:flex-none"><Plus className="w-4 h-4" /> New Purchase</Button>
          </div>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card onClick={() => setStatusFilter(null)} className={`rounded-2xl border p-5 cursor-pointer transition-all select-none bg-muted/30 border-border/60 ${!statusFilter ? "ring-2 ring-primary scale-[1.02]" : "hover:scale-[1.01] hover:shadow-md"}`}>
          <p className="text-sm font-medium text-muted-foreground">All</p>
          <p className="text-2xl font-bold mt-1">{purchases.length} orders</p>
        </Card>
        {[
          { label: "Paid" as PurchaseStatus,     amount: totals.paid,     color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60", ring: "ring-2 ring-emerald-400" },
          { label: "Received" as PurchaseStatus, amount: totals.received, color: "text-blue-600",    bg: "bg-blue-50 dark:bg-blue-900/20 border-blue-200/60",         ring: "ring-2 ring-blue-400" },
          { label: "Approved" as PurchaseStatus, amount: totals.approved, color: "text-amber-600",   bg: "bg-amber-50 dark:bg-amber-900/20 border-amber-200/60",       ring: "ring-2 ring-amber-400" },
        ].map(s => (
          <Card key={s.label} onClick={() => setStatusFilter(f => f === s.label ? null : s.label)}
            className={`rounded-2xl border p-5 cursor-pointer transition-all select-none ${s.bg} ${statusFilter === s.label ? s.ring + " scale-[1.02]" : "hover:scale-[1.01] hover:shadow-md"}`}>
            <p className="text-sm font-medium text-muted-foreground">{s.label}</p>
            <p className={`text-2xl font-bold mt-1 ${s.color}`}>BHD {Number(s.amount).toFixed(3)}</p>
          </Card>
        ))}
      </div>

      {/* Status pills */}
      <div className="flex flex-wrap gap-2">
        {([null, ...ALL_STATUSES] as (PurchaseStatus | null)[]).map(s => (
          <button key={s ?? "all"} onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s ?? "All"} ({s ? purchases.filter(p => p.status === s).length : purchases.length})
          </button>
        ))}
      </div>

      <DataTable
        data={filtered}
        columns={purchaseColumns}
        loading={isLoading}
        onRowClicked={purchase => setSelected(purchase)}
        getRowId={purchase => purchase.id}
        exportFilename="vendor-invoices"
        emptyMessage={search ? "No purchases match your search." : "No purchases yet."}
        ariaLabel="Vendor invoice register"
      />

      {/* Detail dialog */}
      <Dialog open={!!selected} onOpenChange={v => !v && setSelected(null)}>
          <DialogContent className="popup-detail-dialog min-w-0 w-[calc(100vw-2rem)] max-w-6xl rounded-2xl max-h-[90vh] overflow-x-hidden overflow-y-auto">
          <DialogHeader>
            <NavigationContextBreadcrumb destination="Vendor Invoice" />
            <DialogTitle className="flex items-center justify-between gap-2">
              <span>{selected?.no}</span>
              <Badge variant="outline" className={`text-xs font-semibold border ${selected ? STATUS_COLORS[selected.status] : ""}`}>{selected?.paymentStatus || (selected?.status === "Received" ? "Posted" : selected?.status)}</Badge>
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 py-1">
              <PopupDetailRow
                ariaLabel="Vendor invoice details"
                fields={[
                  { label: "Vendor", value: selected.vendor },
                  { label: "Category", value: selected.category },
                  { label: "Account", value: selected.accountId ? accountById.get(selected.accountId)?.name ?? "Account not found in chart" : "Not selected" },
                  { label: "Invoice Date", value: fmtDate(selected.date) },
                  { label: "Invoice No", value: selected.invoiceNo || "—" },
                  { label: "GRN Match", value: selected.goodsReceiptNo || (selected.goodsReceiptId ? `GRN #${selected.goodsReceiptId}` : "Direct invoice — no GRN match") },
                  { label: "Finance", value: `${selected.financeStatus ?? "Not posted"}${selected.financeReason ? ` — ${selected.financeReason}` : ""}` },
                  ...(selected.goodsReceiptId ? [{ label: "Stock Effect", value: "Receiving this invoice clears GRNI; it does not add stock again." }] : []),
                ]}
              />
              <section className="rounded-xl border border-border/70 bg-background px-3 py-2.5">
                <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Item description</h3>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm font-medium text-foreground">{selected.item || "—"}</p>
              </section>
              <div className="border-t border-border pt-3 mt-1">
                  <div className="flex justify-between mb-1 text-xs text-muted-foreground">
                    <span>{Number(selected.quantity)} × BHD {Number(selected.unitPrice).toFixed(3)}</span>
                    <span>BHD {(Number(selected.quantity) * Number(selected.unitPrice)).toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between mb-2 text-xs text-muted-foreground">
                    <span>VAT ({Number(selected.vat)}%)</span>
                    <span>BHD {(Number(selected.quantity) * Number(selected.unitPrice) * (Number(selected.vat) / 100)).toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-base text-primary">
                    <span>Total</span>
                    <span>BHD {Number(selected.total).toFixed(3)}</span>
                  </div>
                </div>
              <div className="border-t border-border pt-4 space-y-2">
                <Label className="text-sm font-semibold">Change Status</Label>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_STATUSES.map(s => (
                    <button key={s}
                      onClick={() => statusMutation.mutate({ id: selected.id, status: s })}
                       disabled={statusMutation.isPending || ALL_STATUSES.indexOf(s) !== ALL_STATUSES.indexOf(selected.status) + 1}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all ${selected.status === s ? `${STATUS_COLORS[s]} border-current scale-[1.02]` : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"}`}>
                      {selected.status === s && <div className="w-1.5 h-1.5 rounded-full bg-current" />}
                      {s === "Received" ? "Post Invoice" : s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            {selected?.grniFlow && selected.status === "Draft" && <Button variant="outline" onClick={() => {
              setEditingId(String(selected.id));
              setForm({ vendor: selected.vendor, date: selected.date, invoiceNo: selected.invoiceNo,
                item: selected.item, category: selected.category, accountId: selected.accountId ?? "",
                goodsReceiptId: selected.goodsReceiptId ? String(selected.goodsReceiptId) : "",
                quantity: String(selected.quantity), unitPrice: String(selected.unitPrice), vat: String(selected.vat) });
              setSelected(null); setCreateOpen(true);
            }}>Edit Draft</Button>}
            <Button variant="outline" onClick={() => setSelected(null)} className="rounded-xl">Close</Button>
            <Button className="rounded-xl" onClick={() => { window.print(); toast({ title: "Printing…" }); }}>
              <Printer className="w-4 h-4 mr-2" /> Print
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={open => { setCreateOpen(open); if (!open) { setEditingId(null); setForm(emptyForm()); } }}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editingId ? "Edit Draft Vendor Invoice" : "New Vendor Invoice"}</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <Label htmlFor="invoice-grn">Match Posted GRN (optional)</Label>
                <SearchableSelect
                  value={form.goodsReceiptId || DIRECT_INVOICE_GRN_VALUE}
                  disabled={grnLoading || grnError}
                  onValueChange={value => {
                    const id = value === DIRECT_INVOICE_GRN_VALUE ? "" : value;
                    const match = grnOptions.find(g => String(g.id) === id);
                    if (!match) {
                      setForm(p => ({ ...p, vendor: "", date: "", item: "", category: "", accountId: "", goodsReceiptId: "", quantity: "", unitPrice: "", vat: "" }));
                      return;
                    }
                    setForm(p => ({
                      ...p,
                      goodsReceiptId: id,
                      vendor: match.vendor,
                      date: match.date ?? "",
                      item: match.item,
                      category: match.category ?? "",
                      accountId: match.accountId,
                      quantity: String(match.quantity ?? 1),
                      unitPrice: Number(match.unitPrice ?? match.remainingValue).toFixed(3),
                      vat: match.vatRate != null ? String(match.vatRate) : "",
                    }));
                  }}
                  options={[
                    { value: DIRECT_INVOICE_GRN_VALUE, label: "Direct invoice — no GRN match" },
                    ...(form.goodsReceiptId && !grnOptions.some(g => String(g.id) === form.goodsReceiptId)
                      ? [{ value: form.goodsReceiptId, label: `Current GRN #${form.goodsReceiptId} — recheck matching eligibility` }]
                      : []),
                    ...grnOptions.map(g => {
                      const label = `${g.no} — ${g.vendor} — ${g.branch} — BHD ${Number(g.remainingValue).toFixed(3)}${g.vatRate != null ? ` · VAT est. ${Number(g.vatRate)}%` : ""}`;
                      return { value: String(g.id), label, searchText: `${g.no} ${g.vendor} ${g.branch}` };
                    }),
                  ]}
                  placeholder="Direct invoice — no GRN match"
                  searchPlaceholder="Search GRN number, vendor, or branch…"
                  className="h-10 rounded-xl"
                  aria-label="Match Posted GRN (optional)"
                  id="invoice-grn"
                />
                <p className="text-xs text-muted-foreground">One full-value invoice per GRN. Only new, unmatched GRNs with posted finance entries appear. Match the goods value before VAT; partial invoices and price differences need separate review.</p>
                {grnError && <p role="alert" className="text-xs text-destructive">Could not load GRNs. Refresh before choosing a match.</p>}
              </div>
              <div className="space-y-2 col-span-2">
                <Label>Vendor *</Label>
                {vendors.length > 0 ? (
                  <SearchableSelect
                    value={form.vendor}
                    disabled={!!form.goodsReceiptId}
                    onValueChange={value => setForm(p => ({ ...p, vendor: value }))}
                    options={[
                      { value: "", label: "— Select vendor —" },
                      ...(form.vendor && !vendors.some((v: any) => v.name === form.vendor) ? [{ value: form.vendor, label: form.vendor }] : []),
                      ...vendors.map((v: any) => ({ value: String(v.name), label: String(v.name), searchText: `${v.name} ${v.code ?? ""}` })),
                    ]}
                    placeholder="— Select vendor —"
                    searchPlaceholder="Search vendors…"
                    className="h-10 rounded-xl text-left"
                    aria-label="Vendor"
                  />
                ) : (
                  <Input placeholder="e.g. Gulf Fresh Produce" value={form.vendor} disabled={!!form.goodsReceiptId} onChange={e => setForm(p => ({ ...p, vendor: e.target.value }))} className="rounded-xl" />
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="vendor-invoice-date">Invoice Date *</Label>
                <Input id="vendor-invoice-date" type="date" required value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
                {form.goodsReceiptId && <p className="text-xs text-muted-foreground">Prefilled from the GRN; change it if the supplier invoice shows a different date.</p>}
              </div>
              <div className="space-y-2">
                <Label>Invoice No (optional)</Label>
                <Input placeholder="INV-0000" value={form.invoiceNo} onChange={e => setForm(p => ({ ...p, invoiceNo: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2 pt-2 border-t">
                <Label>Item Description *</Label>
                <Input placeholder="e.g. Tomatoes & Cucumbers" value={form.item} onChange={e => setForm(p => ({ ...p, item: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="vendor-invoice-category">Category *</Label>
                <select id="vendor-invoice-category" required value={form.category} disabled={!!form.goodsReceiptId && !!selectedGrn?.category} onChange={e => setForm(p => ({ ...p, category: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">Select category…</option>
                  {categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                {form.goodsReceiptId && !selectedGrn?.category && <p className="text-xs text-amber-700">No category is linked to this GRN item. Select the correct category before saving.</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="vendor-invoice-quantity">{selectedGrn?.unit ? `Quantity (${selectedGrn.unit}) *` : "Quantity *"}</Label>
                <Input id="vendor-invoice-quantity" type="number" min="0" step="0.001" placeholder="0" disabled={!!form.goodsReceiptId} value={form.quantity} onChange={e => setForm(p => ({ ...p, quantity: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Unit Price (BHD) *</Label>
                <Input type="number" min="0" step="0.001" placeholder="0.000" disabled={!!form.goodsReceiptId} value={form.unitPrice} onChange={e => setForm(p => ({ ...p, unitPrice: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="vendor-invoice-vat">VAT (%)</Label>
                 <select id="vendor-invoice-vat" value={form.vat || String(defaultVat)} onChange={e => setForm(p => ({ ...p, vat: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                   <option value="0">0%</option><option value="5">5%</option><option value="10">10%</option>
                </select>
                 <p className="text-xs text-muted-foreground">Default from saved category/VAT settings; choose a rate to override the supplier invoice.</p>
              </div>
              <div className="space-y-2 col-span-2">
                <Label htmlFor="vendor-invoice-account">Account</Label>
                 <SearchableSelect
                  id="vendor-invoice-account"
                  value={form.accountId}
                   disabled={!!form.goodsReceiptId || accountOptionsLoading || accountOptionsError || accountOptions.length === 0}
                   onValueChange={value => setForm(p => ({ ...p, accountId: value }))}
                   options={[
                     { value: "", label: accountOptionsLoading ? "Loading accounts…" : accountOptionsError ? "Accounts unavailable" : accountOptions.length ? "No account selected" : "No accounts found" },
                     ...accountOptions.map(account => {
                    const flags = [
                      account.status === "Inactive" ? "Inactive" : "",
                      account.isGroupAccount ? "Group" : "",
                    ].filter(Boolean);
                     return {
                       value: String(account.id),
                       label: `${accountDisplayLabel(account)}${flags.length ? ` (${flags.join(", ")})` : ""}`,
                       searchText: `${(account as any).new_code ?? (account as any).newCode ?? ""} ${account.name}`,
                     };
                   }),
                   ]}
                   placeholder={accountOptionsLoading ? "Loading accounts…" : accountOptionsError ? "Accounts unavailable" : accountOptions.length ? "No account selected" : "No accounts found"}
                   searchPlaceholder="Search account code or name…"
                   className="h-10 rounded-xl text-left"
                   aria-label="Account"
                 />
                {accountOptionsError && (
                  <p role="alert" className="text-xs text-destructive">Could not load chart accounts.</p>
                )}
                <p className="text-xs text-muted-foreground">{form.goodsReceiptId
                  ? "Inherited from the GRN. Invoice accounting clears its original GRNI account and records Input VAT and Accounts Payable."
                  : "For direct invoices this is a document reference. Finance posting uses the configured purchase-category mapping."}</p>
              </div>
            </div>
            <div className="bg-muted/50 p-4 rounded-xl flex items-center justify-between">
              <span className="font-medium text-sm text-muted-foreground">Estimated Total</span>
              <span className="font-bold text-primary text-lg">BHD {previewTotal.toFixed(3)}</span>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditingId(null); setForm(emptyForm()); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={taxLoading || taxError || !taxSettings || createMutation.isPending} className="rounded-xl">
              {createMutation.isPending ? "Saving…" : "Save Entry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
