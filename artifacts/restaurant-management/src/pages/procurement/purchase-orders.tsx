import { useEffect, useRef, useState } from "react";
import { Search, Plus, Eye, ShoppingCart } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { fmtBHD, type PurchaseOrder, type POStatus } from "@/data/shared-data";
import { api } from "@/lib/api";
import { NavigationContextBreadcrumb } from "@/components/navigation-context-breadcrumb";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { purchaseOrderImportDefinition } from "@/lib/excel-import-transactions";
import { RESTAURANT_BRANCH_OPTIONS } from "@/lib/restaurant-branches";
import { getGetInventoryCatalogQueryKey, useGetInventoryCatalog } from "@workspace/api-client-react";

const STATUS_COLORS: Record<POStatus, string> = {
  Draft:     "bg-slate-100 text-slate-600 border-slate-200",
  Pending:   "bg-amber-100 text-amber-700 border-amber-200",
  Approved:  "bg-blue-100 text-blue-700 border-blue-200",
  Sent:      "bg-indigo-100 text-indigo-700 border-indigo-200",
  Received:  "bg-emerald-100 text-emerald-700 border-emerald-200",
  Closed:    "bg-slate-100 text-slate-600 border-slate-200",
  Partially: "bg-amber-100 text-amber-700 border-amber-200",
  Cancelled: "bg-red-100 text-red-600 border-red-200",
};
const receiptStatusLabel = (status: string) => status === "Partially" ? "Partially Received" : status === "Received" ? "Fully Received" : status;

type POLine = { catalogItemId?: string; description: string; qty: number; unit: string; unitPrice: number };
const emptyPOLine = (): POLine => ({ catalogItemId: undefined, description: "", qty: 1, unit: "kg", unitPrice: 0 });

export default function PurchaseOrders() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [statusFilter, setStatusFilter] = useState<POStatus | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewPO, setViewPO]         = useState<PurchaseOrder | null>(null);

  const { data: orders = [], isLoading: ordersLoading } = useQuery({ queryKey: ["purchase-orders"], queryFn: api.purchaseOrders.list });
  const sourceLinkHandled = useRef(false);
  useEffect(() => {
    if (sourceLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("poId");
    const requestedNo = params.get("poNo");
    if (!requestedId && !requestedNo) {
      sourceLinkHandled.current = true;
      return;
    }
    if (ordersLoading) return;
    sourceLinkHandled.current = true;
    const requested = (orders as PurchaseOrder[]).find(order =>
      (requestedId && String(order.id) === requestedId)
      || (requestedNo && (order.poNumber === requestedNo || order.no === requestedNo)),
    );
    if (requested) setViewPO(requested);
    else setSearch(requestedNo || requestedId || "");
  }, [orders, ordersLoading]);
  const { data: vendors = [], isLoading: vendorsLoading, isError: vendorsError } = useQuery<any[]>({ queryKey: ["vendors"], queryFn: api.vendors.list });
  const branchOptions = [...RESTAURANT_BRANCH_OPTIONS];
  const approvedVendors = vendors.filter(vendor => vendor.status === "Active");
  const {
    data: catalogData,
    isLoading: inventoryItemsLoading,
    isError: inventoryItemsError,
  } = useGetInventoryCatalog({
    query: {
      queryKey: getGetInventoryCatalogQueryKey(),
      enabled: createOpen,
      staleTime: 0,
      refetchOnMount: "always",
      refetchInterval: createOpen ? 20000 : false,
    },
  });
  const inventoryItemOptions = [...(catalogData?.items ?? [])].sort((a, b) => a.item.localeCompare(b.item));
  const { data: taxSettings, isLoading: taxLoading, isError: taxError } = useQuery({
    queryKey: ["tax-settings"], queryFn: api.settings.tax, enabled: createOpen, staleTime: 60_000,
  });
  const vatRegistered = taxSettings?.vat?.vatRegistered === true;
  const standardRate = Number(taxSettings?.vat?.vatRate);
  const defaultVatRate = vatRegistered && Number.isFinite(standardRate) ? standardRate : 0;

  const createMutation = useMutation({
    mutationFn: (data: any) => api.purchaseOrders.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries();
      toast({ title: "Purchase Order Created", description: `${saved.poNumber} submitted as Draft.` });
      setCreateOpen(false);
      setForm({ vendorId: "", branch: "", deliveryDate: "", notes: "", vatRate: "", lines: [emptyPOLine()] });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.purchaseOrders.updateStatus(id, status),
    onSuccess: (saved) => {
      queryClient.invalidateQueries();
      setViewPO(previous => previous && previous.id === saved.id ? { ...previous, status: saved.status } : previous);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const [form, setForm] = useState<{
    vendorId: string; branch: string; deliveryDate: string; notes: string; vatRate: string;
    lines: POLine[];
  }>({
    vendorId: "",
    branch: "",
    deliveryDate: "",
    notes: "",
    vatRate: "",
    lines: [emptyPOLine()],
  });

  const filtered = (orders as PurchaseOrder[]).filter(o => {
    const q = search.toLowerCase();
    const matchQ = (o.poNumber ?? "").toLowerCase().includes(q) || (o.vendorName ?? "").toLowerCase().includes(q);
    return matchQ && (!statusFilter || o.status === statusFilter);
  });

  const updateLine = (i: number, field: string, value: string | number) => {
    setForm(p => ({
      ...p,
      lines: p.lines.map((l, idx) => idx === i ? { ...l, [field]: value } : l),
    }));
  };
  const selectInventoryItem = (i: number, catalogItemId: string) => {
    const selected = inventoryItemOptions.find(option => option.id === catalogItemId);
    setForm(p => ({
      ...p,
      lines: p.lines.map((line, idx) => idx === i
        ? { ...line, catalogItemId: selected?.id, description: selected?.item ?? "", ...(selected?.unit ? { unit: selected.unit } : {}) }
        : line),
    }));
  };
  const addLine    = () => setForm(p => ({ ...p, lines: [...p.lines, emptyPOLine()] }));
  const removeLine = (i: number) => setForm(p => ({ ...p, lines: p.lines.filter((_, idx) => idx !== i) }));

  const formTotal = Math.round(form.lines.reduce((s, l) =>
    s + Math.round(l.qty * l.unitPrice * 1000) / 1000, 0) * 1000) / 1000;
  const selectedVatRate = vatRegistered ? (form.vatRate === "" ? defaultVatRate : Number(form.vatRate)) : 0;
  const estimatedVat = Math.round(formTotal * selectedVatRate / 100 * 1000) / 1000;
  const vatRates = [...new Set([0, 5, 10, defaultVatRate])].sort((a, b) => a - b);

  const handleCreate = () => {
    if (inventoryItemsLoading || inventoryItemsError) {
      toast({ title: "Inventory catalog unavailable", description: "Load the shared inventory catalog before creating the order.", variant: "destructive" });
      return;
    }
    if (taxLoading || taxError || !taxSettings) {
      toast({ title: "VAT settings unavailable", description: "Load VAT settings before saving the order.", variant: "destructive" });
      return;
    }
    if (!(branchOptions as readonly string[]).includes(form.branch)) {
      toast({ title: "Branch required", description: "Choose the outlet receiving this order.", variant: "destructive" });
      return;
    }
    if (vendorsLoading || vendorsError || !approvedVendors.some(vendor => vendor.id === form.vendorId)) {
      toast({ title: "Supplier required", description: "Choose an approved, active supplier.", variant: "destructive" });
      return;
    }
    if (!form.lines.length || form.lines.some(line => !line.catalogItemId || !line.description.trim() || !line.unit.trim() ||
      !Number.isFinite(line.qty) || line.qty <= 0 || !Number.isFinite(line.unitPrice) || line.unitPrice < 0)) {
      toast({ title: "Validation Error", description: "Every order line needs an item, unit, positive quantity, and non-negative price.", variant: "destructive" });
      return;
    }
    const vendor = (vendors as any[]).find(v => v.id === form.vendorId);
    createMutation.mutate({
      vendorId:     form.vendorId,
      vendorName:   vendor?.name ?? "",
      branch:       form.branch,
      deliveryDate: form.deliveryDate,
      status:       "Draft",
      notes:        form.notes,
      vatRate:      selectedVatRate,
      lines:        form.lines.map(l => ({ catalogItemId: l.catalogItemId, item: l.description, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice })),
    });
  };

  const advanceStatus = (id: string) => {
    const o = (orders as PurchaseOrder[]).find(x => x.id === id);
    if (!o) return;
    const sequence: POStatus[] = ["Draft", "Pending", "Approved", "Sent"];
    const idx = sequence.indexOf(o.status as POStatus);
    const next = idx >= 0 && idx < sequence.length - 1 ? sequence[idx + 1] : o.status;
    statusMutation.mutate({ id, status: next });
  };

  const totalValue   = (orders as PurchaseOrder[]).reduce((s, o) => s + Number(o.total), 0);
  const pendingValue = (orders as PurchaseOrder[]).filter(o => ["Draft", "Approved", "Sent"].includes(o.status)).reduce((s, o) => s + Number(o.total), 0);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <NavigationContextBreadcrumb destination="Purchase Order" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Purchase Order - LPO</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Supplier orders and estimated goods value — no finance posting until receipt or invoice finalization</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search POs…" className="pl-9 rounded-xl" />
          </div>
          <ExcelBulkImport
            {...purchaseOrderImportDefinition(vendors, branchOptions)}
            title="Import Purchase Orders"
            description="Use one Import Group value for all lines belonging to the same purchase order."
            filename="purchase-orders-sample"
            notice="Imported purchase orders are Draft only. They are not submitted for approval, sent to a vendor, or received into stock."
            disabled={vendorsLoading}
            onImport={data => api.purchaseOrders.create(data)}
            onComplete={() => queryClient.invalidateQueries({ queryKey: ["purchase-orders"] })}
          />
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 flex-1 sm:flex-none"><Plus className="w-4 h-4" /> New PO</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30"><p className="text-sm text-muted-foreground">Total POs</p><p className="text-2xl font-bold mt-1">{orders.length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60"><p className="text-sm text-muted-foreground">Received</p><p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{orders.filter(o => o.status === "Received").length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20 border-amber-200/60"><p className="text-sm text-muted-foreground">Pending Value</p><p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{fmtBHD(pendingValue)}</p></Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60"><p className="text-sm text-muted-foreground">Total Ordered Value</p><p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalValue)}</p></Card>
      </div>

      {/* Status filter */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setStatusFilter(null)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${!statusFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All ({orders.length})</button>
        {(["Draft","Pending","Approved","Sent","Received","Partially","Cancelled"] as POStatus[]).map(s => (
          <button key={s} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s} ({orders.filter(o => o.status === s).length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>PO No.</span><span>Vendor</span><span>Issued</span><span>Delivery</span><span className="text-right">Goods Value</span><span>Status</span><span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground"><ShoppingCart className="w-12 h-12 opacity-20" /><p className="text-sm">No purchase orders found</p></div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(o => (
              <div key={o.id} onClick={() => setViewPO(o)} className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3.5 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="text-sm font-mono font-semibold text-primary">{o.poNumber}</span>
                <span className="text-sm font-medium text-foreground">{o.vendorName}</span>
                <span className="text-sm text-muted-foreground">{o.issueDate}</span>
                <span className="text-sm text-muted-foreground">{o.deliveryDate || "—"}</span>
                <span className="text-sm font-semibold font-mono text-right">{fmtBHD(o.total)}
                  {o.estimatedGrossTotal != null && <span className="block text-[10px] text-muted-foreground font-normal">Est. incl. VAT {fmtBHD(o.estimatedGrossTotal)}</span>}
                </span>
                <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${STATUS_COLORS[o.status as POStatus] ?? ""}`}>{receiptStatusLabel(o.status)}</Badge>
                <div className="flex items-center justify-end gap-1 opacity-60 hover:opacity-100">
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={ev => { ev.stopPropagation(); setViewPO(o); }}><Eye className="w-4 h-4" /></Button>
                  {(["Draft","Approved"] as POStatus[]).includes(o.status as POStatus) && (
                    <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs px-2" onClick={ev => { ev.stopPropagation(); advanceStatus(o.id); }}>
                      {o.status === "Draft" ? "Submit →" : "Advance →"}
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {filtered.map(o => (
              <div key={`m-${o.id}`} onClick={() => setViewPO(o)} className="md:hidden px-4 py-3 cursor-pointer active:bg-muted/30 space-y-1.5">
                <div className="flex items-start justify-between">
                  <div><p className="text-sm font-mono font-semibold text-primary">{o.poNumber}</p><p className="text-xs text-muted-foreground">{o.vendorName}</p></div>
                  <Badge variant="outline" className={`text-[9px] font-semibold border ${STATUS_COLORS[o.status as POStatus] ?? ""}`}>{receiptStatusLabel(o.status)}</Badge>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{o.issueDate}</span>
                  <span className="font-semibold text-foreground">{fmtBHD(o.total)}</span>
                </div>
                {o.estimatedGrossTotal != null && <p className="text-xs text-muted-foreground text-right">Est. incl. VAT {fmtBHD(o.estimatedGrossTotal)}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View PO dialog */}
      <Dialog open={!!viewPO} onOpenChange={v => !v && setViewPO(null)}>
        <DialogContent className="sm:max-w-[660px] rounded-2xl max-h-[90vh] overflow-y-auto">
          {viewPO && (
            <>
              <DialogHeader>
                <NavigationContextBreadcrumb destination="Purchase Order" />
                <DialogTitle className="flex items-center gap-3">{viewPO.poNumber}<Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[viewPO.status as POStatus] ?? ""}`}>{receiptStatusLabel(viewPO.status)}</Badge></DialogTitle>
                <DialogDescription>{viewPO.vendorName} · Issued {viewPO.issueDate}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-3 text-sm py-2">
                {[
                  { label: "Vendor",        value: viewPO.vendorName      },
                  { label: "Receiving Branch", value: "branch" in viewPO ? String(viewPO.branch || "Unassigned") : "Unassigned" },
                  { label: "Issue Date",    value: viewPO.issueDate       },
                  { label: "Delivery Date", value: viewPO.deliveryDate || "—" },
                  { label: "Total",         value: fmtBHD(viewPO.total)   },
                  { label: "Received at PO prices", value: viewPO.receivedAmount == null ? "Needs review" : fmtBHD(viewPO.receivedAmount) },
                  { label: "Unreceived commitment", value: viewPO.remainingCommitment == null ? "Needs review" : fmtBHD(viewPO.remainingCommitment) },
                ].map(f => (
                  <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                    <p className="text-xs text-muted-foreground">{f.label}</p>
                    <p className="font-semibold mt-0.5">{f.value}</p>
                  </div>
                ))}
              </div>
              {viewPO.recordedStatus && viewPO.recordedStatus !== viewPO.status && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Receipt-derived status shown. The saved historical status is {viewPO.recordedStatus}; it has not been overwritten.
              </p>}
              {/* Items */}
              <div>
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr_1fr] gap-3 px-3 py-2 bg-muted/40 rounded-t-xl text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span className="text-right">Qty</span><span>Unit</span><span className="text-right">Unit Price</span><span className="text-right">Total</span>
                </div>
                <Card className="rounded-t-none rounded-b-xl border-border/50 overflow-hidden divide-y divide-border/50">
                  {viewPO.items.map(item => (
                    <div key={item.id} className="grid grid-cols-[3fr_1fr_1fr_1fr_1fr] gap-3 px-3 py-2.5 text-sm">
                      <span className="font-medium">{item.description}</span>
                      <span className="text-right font-mono">{item.qty}</span>
                      <span className="text-muted-foreground">{item.unit}</span>
                      <span className="text-right font-mono">{fmtBHD(item.unitPrice)}</span>
                      <span className="text-right font-mono font-semibold">{fmtBHD(item.total ?? item.qty * item.unitPrice)}</span>
                    </div>
                  ))}
                  <div className="grid grid-cols-[3fr_1fr_1fr_1fr_1fr] gap-3 px-3 py-2.5 font-bold text-sm bg-muted/20">
                    <span className="col-span-4 text-right text-primary">Goods value before VAT</span>
                    <span className="text-right font-mono">{fmtBHD(viewPO.total)}</span>
                  </div>
                  {viewPO.vatRate != null && <>
                    <div className="flex justify-between px-3 py-2 text-sm"><span>Estimated VAT ({viewPO.vatRate}%) — not posted</span><span>{fmtBHD(viewPO.estimatedVat ?? 0)}</span></div>
                    <div className="flex justify-between px-3 py-2 text-sm font-semibold"><span>Estimated total including VAT</span><span>{fmtBHD(viewPO.estimatedGrossTotal ?? viewPO.total)}</span></div>
                  </>}
                </Card>
                <p className="mt-2 text-xs text-muted-foreground">{viewPO.vatRate == null
                  ? "No VAT estimate was saved on this older order. Its original value is unchanged."
                  : "VAT is an estimate only. This order does not post to finance; actual VAT is recorded from the finalized supplier invoice."}</p>
              </div>
              {viewPO.notes && <p className="text-sm text-muted-foreground bg-muted/30 rounded-xl px-4 py-3"><span className="font-semibold">Notes: </span>{viewPO.notes}</p>}
              <DialogFooter className="gap-2 border-t pt-4">
                <Button variant="outline" onClick={() => setViewPO(null)} className="rounded-xl">Close</Button>
                {(["Draft","Approved"] as POStatus[]).includes(viewPO.status as POStatus) && (
                  <Button onClick={() => { advanceStatus(viewPO.id); setViewPO(null); }} className="rounded-xl">
                    {viewPO.status === "Draft" ? "Submit for Approval" : "Advance Status →"}
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Create PO dialog */}
      <Dialog open={createOpen} onOpenChange={v => !v && setCreateOpen(false)}>
        <DialogContent className="sm:max-w-[680px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Purchase Order - LPO</DialogTitle><DialogDescription>Create a purchase order for a vendor.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2"><Label htmlFor="po-vendor">Vendor *</Label>
                <SearchableSelect
                  id="po-vendor"
                  value={form.vendorId}
                  onValueChange={value => setForm(p => ({ ...p, vendorId: value }))}
                  options={[
                    { value: "", label: "Select vendor…" },
                    ...approvedVendors.map(v => ({ value: String(v.id), label: v.name, searchText: `${v.name} ${v.code ?? ""}` })),
                  ]}
                  placeholder="Select vendor…"
                  searchPlaceholder="Search vendors…"
                  className="h-10 rounded-xl text-left"
                  aria-label="Vendor"
                />
              </div>
              <div className="space-y-2 col-span-2"><Label htmlFor="po-branch">Branch *</Label>
                <select id="po-branch" value={form.branch}
                  onChange={event => setForm(previous => ({ ...previous, branch: event.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select receiving branch…</option>
                  {branchOptions.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Expected Delivery</Label><Input type="date" value={form.deliveryDate} onChange={e => setForm(p => ({ ...p, deliveryDate: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Notes</Label><Input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional notes…" className="rounded-xl" /></div>
              <div className="space-y-2 col-span-2">
                <Label htmlFor="po-vat-rate">VAT Rate (estimate)</Label>
                <select id="po-vat-rate" value={String(selectedVatRate)}
                  disabled={taxLoading || taxError || !vatRegistered}
                  onChange={e => setForm(p => ({ ...p, vatRate: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                  {vatRates.map(rate => <option key={rate} value={rate}>{rate}%</option>)}
                </select>
                <p className={`text-xs ${taxError ? "text-destructive" : "text-muted-foreground"}`} role={taxError ? "alert" : undefined}>
                  {taxError ? "Could not load VAT settings. Saving is disabled." : vatRegistered
                    ? "Estimate only. The rate carries to the GRN; actual VAT is recorded from the supplier invoice. No finance entry is created by this order."
                    : "VAT is not enabled in tax settings, so the estimate is 0%."}
                </p>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <Label>Order Lines</Label>
                <Button variant="ghost" size="sm" onClick={addLine} className="text-xs rounded-lg">+ Add Line</Button>
              </div>
              <div className="space-y-2">
                {form.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[2.5fr_0.8fr_0.8fr_1fr_0.4fr] gap-2 items-end">
                    <div className="space-y-1">
                      <Label className="text-xs">Item</Label>
                      <SearchableSelect
                        value={l.catalogItemId ?? ""}
                        disabled={inventoryItemsLoading || inventoryItemsError || inventoryItemOptions.length === 0}
                        onValueChange={value => selectInventoryItem(i, value)}
                        aria-label={`Item ${i + 1}`}
                        data-testid={`select-po-item-${i}`}
                        options={[
                          { value: "", label: inventoryItemsLoading ? "Loading catalog…" : inventoryItemsError ? "Catalog unavailable" : inventoryItemOptions.length ? "Select catalog item" : "No catalog items" },
                          ...inventoryItemOptions.map(option => ({ value: String(option.id), label: `${option.item} (${option.unit})`, searchText: `${option.item} ${option.unit}` })),
                        ]}
                        placeholder={inventoryItemsLoading ? "Loading catalog…" : inventoryItemsError ? "Catalog unavailable" : inventoryItemOptions.length ? "Select catalog item" : "No catalog items"}
                        searchPlaceholder="Search catalog items…"
                        className="h-10 rounded-xl text-left"
                      />
                    </div>
                    <div className="space-y-1"><Label className="text-xs">Qty</Label><Input type="number" min="1" value={l.qty} onChange={e => updateLine(i, "qty", Number(e.target.value))} className="rounded-xl text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">Unit</Label><Input value={l.unit} onChange={e => updateLine(i, "unit", e.target.value)} placeholder="kg" className="rounded-xl text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">Unit Price</Label><Input type="number" min="0" step="0.001" value={l.unitPrice} onChange={e => updateLine(i, "unitPrice", Number(e.target.value))} className="rounded-xl text-sm" /></div>
                    <Button variant="ghost" size="icon" onClick={() => removeLine(i)} className="h-9 w-9 text-red-500 rounded-xl">×</Button>
                  </div>
                ))}
                {inventoryItemsError && <p role="alert" className="mt-2 text-xs text-destructive">The shared inventory catalog could not be loaded. Close and reopen to retry.</p>}
                {!inventoryItemsLoading && !inventoryItemsError && inventoryItemOptions.length === 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">Add items to the shared catalog in Inventory Management before creating a purchase order.</p>
                )}
              </div>
              {form.lines.length > 0 && <div className="space-y-1 text-sm text-right mt-3">
                <p>Goods value before VAT: <strong>{fmtBHD(formTotal)}</strong></p>
                <p>Estimated VAT ({selectedVatRate}%) — not posted: <strong>{fmtBHD(estimatedVat)}</strong></p>
                <p className="font-semibold text-primary">Estimated total including VAT: {fmtBHD(formTotal + estimatedVat)}</p>
              </div>}
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending || taxLoading || taxError || !taxSettings || vendorsLoading || vendorsError || !form.branch || !form.vendorId} className="rounded-xl bg-primary hover:bg-primary/90">Create PO</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
