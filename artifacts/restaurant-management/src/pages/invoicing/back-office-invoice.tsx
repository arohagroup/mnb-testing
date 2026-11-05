import { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { Search, Plus, Eye, FileText, Download } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { fmtBHD, type BackOfficeInvoice, type InvoiceStatus } from "@/data/shared-data";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { invoiceImportDefinition } from "@/lib/excel-import-transactions";
import { LOCATION_NAMES, useLocationContext } from "@/context/location-context";

const STATUS_COLORS: Record<InvoiceStatus, string> = {
  Draft:    "bg-slate-100 text-slate-600 border-slate-200",
  Sent:     "bg-blue-100 text-blue-700 border-blue-200",
  Paid:     "bg-emerald-100 text-emerald-700 border-emerald-200",
  Overdue:  "bg-red-100 text-red-700 border-red-200",
  Partial:  "bg-amber-100 text-amber-700 border-amber-200",
  Cancelled:"bg-rose-100 text-rose-600 border-rose-200",
  Credited:"bg-violet-100 text-violet-700 border-violet-200",
};

const CUSTOM_INVOICE_LINE = "__custom_invoice_line__";

export default function BackOfficeInvoice() {
  const { selectedLocation } = useLocationContext();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewInv, setViewInv]       = useState<BackOfficeInvoice | null>(null);

  const { data: invoices = [], isError: invoicesError } = useQuery({
    queryKey: ["invoices", "BackOffice"],
    queryFn: () => api.invoices.listByType("BackOffice"),
  });
  const { data: importCustomers = [], isLoading: customersLoading } = useQuery({ queryKey: ["customers"], queryFn: api.customers.list });
  const { data: importBranches = [], isLoading: branchesLoading } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const branches = (importBranches as string[]).filter(branch => (LOCATION_NAMES as readonly string[]).includes(branch));
  const { data: taxSettings, isLoading: taxLoading, isError: taxError } = useQuery({
    queryKey: ["tax-settings"],
    queryFn: api.settings.tax,
    staleTime: 60_000,
  });
  const vatRegistered = taxSettings?.vat?.vatRegistered === true;
  const vatRate = Number(taxSettings?.vat?.vatRate ?? 0);
  const vatInclusive = taxSettings?.vat?.vatInclusive === true;

  const createMutation = useMutation({
    mutationFn: (data: any) => api.invoices.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      toast({ title: "Invoice Created", description: `${saved.invoiceNumber ?? ""} created.` });
      setCreateOpen(false);
      setForm({ customerId: "", branch: selectedLocation === "all" ? "" : selectedLocation, dueDate: "", notes: "", lines: [{ description: "", qty: 1, unit: "unit", unitPrice: 0, inventoryItemId: "" }] });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.invoices.updateStatus(id, status),
    onSuccess: async (saved, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["invoices"] }),
        queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] }),
        queryClient.invalidateQueries({ queryKey: ["finance-posting-events"] }),
        queryClient.invalidateQueries({ queryKey: ["trial-balance"] }),
        queryClient.invalidateQueries({ queryKey: ["balance-sheet"] }),
        queryClient.invalidateQueries({ queryKey: ["general-ledger"] }),
        queryClient.invalidateQueries({ queryKey: ["vat-reports"] }),
        queryClient.invalidateQueries({ queryKey: ["pnl"] }),
        queryClient.invalidateQueries({ queryKey: ["revenue-management"] }),
      ]);
      if (saved.financePosting?.status === "NeedsReview") {
        toast({
          title: "Invoice issued — finance review needed",
          description: saved.financePosting.reason ?? "The invoice was issued but its accounting entry needs review.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: variables.status === "Sent" ? "Invoice Issued" : "Invoice Updated",
        description: variables.status === "Sent"
          ? "The invoice is issued and finance reports have been refreshed."
          : "Invoice status updated.",
      });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const [form, setForm] = useState<{
    customerId: string; branch: string; dueDate: string; notes: string;
    lines: { description: string; qty: number; unit: string; unitPrice: number; inventoryItemId?: string }[];
  }>({
    customerId: (importCustomers as any[])[0]?.id ?? "",
    branch: selectedLocation === "all" ? "" : selectedLocation,
    dueDate: "",
    notes: "",
    lines: [{ description: "", qty: 1, unit: "unit", unitPrice: 0, inventoryItemId: "" }],
  });

  useEffect(() => {
    if (selectedLocation !== "all") {
      setForm(previous => ({
        ...previous,
        branch: selectedLocation,
        lines: previous.branch === selectedLocation ? previous.lines : previous.lines.map(line => line.inventoryItemId
          ? { ...line, inventoryItemId: "", description: "", unit: "unit", unitPrice: 0 }
          : line),
      }));
      setViewInv(previous => previous && previous.branch !== selectedLocation ? null : previous);
    }
  }, [selectedLocation]);

  const { data: branchStockItems = [], isLoading: stockItemsLoading, isError: stockItemsError } = useQuery({
    queryKey: ["back-office-invoice-stock-items", form.branch],
    queryFn: () => api.operations.inventoryAll(form.branch),
    enabled: createOpen && Boolean(form.branch),
    staleTime: 30_000,
  });
  const eligibleStockItems = (branchStockItems as any[]).filter(item =>
    String(item.id ?? "").trim() &&
    String(item.item ?? "").trim() &&
    String(item.unit ?? "").trim() &&
    String(item.location ?? "").trim().toLowerCase() === form.branch.trim().toLowerCase(),
  );
  const scopedInvoices = (invoices as BackOfficeInvoice[]).filter(inv => selectedLocation === "all" || inv.branch === selectedLocation);
  const filtered = scopedInvoices.filter(inv => {
    const q = search.toLowerCase();
    const matchQ =
      (inv.invoiceNo ?? inv.no ?? "").toLowerCase().includes(q) ||
      (inv.customerName ?? "").toLowerCase().includes(q);
    return matchQ && (!statusFilter || inv.status === statusFilter);
  });

  const updateLine = (i: number, field: string, value: string | number) =>
    setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, [field]: value } : l) }));
  const selectLineItem = (i: number, selectedId: string) => {
    if (selectedId === CUSTOM_INVOICE_LINE) {
      setForm(p => ({
        ...p,
        lines: p.lines.map((line, idx) => idx === i
          ? {
              ...line,
              inventoryItemId: "",
              description: line.inventoryItemId ? "" : line.description,
              unit: line.inventoryItemId ? "unit" : line.unit,
            }
          : line),
      }));
      return;
    }
    const item = eligibleStockItems.find(candidate => String(candidate.id) === selectedId);
    if (!item) return;
    setForm(p => ({
      ...p,
      lines: p.lines.map((line, idx) => idx === i
        ? { ...line, inventoryItemId: String(item.id), description: String(item.item), unit: String(item.unit) }
        : line),
    }));
  };
  const addLine    = () => setForm(p => ({ ...p, lines: [...p.lines, { description: "", qty: 1, unit: "unit", unitPrice: 0, inventoryItemId: "" }] }));
  const removeLine = (i: number) => setForm(p => ({ ...p, lines: p.lines.filter((_, idx) => idx !== i) }));
  const changeBranch = (branch: string) => setForm(p => ({
    ...p,
    branch,
    lines: p.lines.map(line => line.inventoryItemId
      ? { ...line, inventoryItemId: "", description: "", unit: "unit", unitPrice: 0 }
      : line),
  }));

  const roundMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
  const enteredTotal = roundMilli(form.lines.reduce((sum, line) => sum + roundMilli(line.qty * line.unitPrice), 0));
  const formVat = vatRegistered
    ? roundMilli(form.lines.reduce((sum, line) => {
        const lineTotal = roundMilli(line.qty * line.unitPrice);
        return sum + (vatInclusive
          ? roundMilli(lineTotal * vatRate / (100 + vatRate))
          : roundMilli(lineTotal * vatRate / 100));
      }, 0))
    : 0;
  const formSubtotal = vatInclusive ? roundMilli(enteredTotal - formVat) : enteredTotal;
  const formTotal = vatInclusive ? enteredTotal : roundMilli(formSubtotal + formVat);

  const handleCreate = () => {
    if (taxLoading || taxError || !taxSettings) {
      toast({ title: "Tax settings unavailable", description: "Load saved tax settings before creating an invoice.", variant: "destructive" });
      return;
    }
    if (!form.customerId || !branches.includes(form.branch) ||
        (selectedLocation !== "all" && form.branch !== selectedLocation) ||
        !form.lines.length || form.lines.some(l => !l.description.trim() || !Number.isFinite(l.qty) || l.qty <= 0 ||
          !Number.isFinite(l.unitPrice) || l.unitPrice < 0)) {
      toast({ title: "Validation Error", description: "Select a customer and branch, and complete every line with a positive quantity and valid price.", variant: "destructive" });
      return;
    }
    const customer = (importCustomers as any[]).find(c => String(c.id) === String(form.customerId));
    createMutation.mutate({
      customerId:   form.customerId,
      customerName: customer?.name ?? "",
      branch:       form.branch,
      documentType: "BackOffice",
      status:       "Draft",
      dueDate:      form.dueDate,
      notes:        form.notes,
      lines:        form.lines,
      vatRate,
      vat:          formVat,
      subtotal:     formSubtotal,
      total:        formTotal,
    });
  };

  const markAsSent = (id: string) => {
    statusMutation.mutate({ id, status: "Sent" });
  };

  const totalRevenue = scopedInvoices.filter(inv => inv.status === "Paid").reduce((s, inv) => s + Number(inv.total), 0);
  const totalPending = scopedInvoices.filter(inv => ["Sent","Partial","Overdue"].includes(inv.status)).reduce((s, inv) => s + Number(inv.amountDue), 0);
  const openCreate = () => {
    setForm({ customerId: "", branch: selectedLocation !== "all" && branches.includes(selectedLocation) ? selectedLocation : "",
      dueDate: "", notes: "", lines: [{ description: "", qty: 1, unit: "unit", unitPrice: 0 }] });
    setCreateOpen(true);
  };
  const exportInvoices = () => {
    const rows = filtered.map(invoice => ({
      "Invoice": invoice.invoiceNo ?? invoice.no, "Customer": invoice.customerName, "Branch": invoice.branch,
      "Issue date": invoice.issueDate, "Due date": invoice.dueDate, "Status": invoice.status,
      "Subtotal (BHD)": Number(invoice.subtotal), "VAT (BHD)": Number(invoice.vat),
      "Total (BHD)": Number(invoice.total), "Due (BHD)": Number(invoice.amountDue),
    }));
    const worksheet = XLSX.utils.json_to_sheet(rows, { header: ["Invoice", "Customer", "Branch", "Issue date", "Due date", "Status", "Subtotal (BHD)", "VAT (BHD)", "Total (BHD)", "Due (BHD)"] });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Back Office Invoices");
    XLSX.writeFile(workbook, "back-office-invoices.xlsx");
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      {invoicesError && <div role="alert" className="text-destructive">Invoices could not be loaded. Please retry.</div>}
      {taxLoading && <div data-testid="status-tax-loading" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">Loading tax settings…</div>}
      {taxError && <div data-testid="status-tax-error" role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Tax settings could not be loaded. Invoice creation is disabled until saved tax settings are available.</div>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Back-Office Invoices</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Corporate & catering invoice management</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search invoices…" className="pl-9 rounded-xl" />
          </div>
          <ExcelBulkImport
            {...invoiceImportDefinition(importCustomers as any[], selectedLocation === "all" ? branches : branches.filter(branch => branch === selectedLocation))}
            title="Import Back-Office Invoices"
            description="Use an Import Group value to combine spreadsheet lines into one invoice. Customer and branch names must match existing records."
            filename="back-office-invoices-sample"
            notice="All imported invoices are saved as Draft. The server calculates VAT and totals; importing does not issue invoices or create finance postings."
            disabled={taxLoading || taxError || !taxSettings || customersLoading || branchesLoading}
            onImport={data => api.invoices.create(data)}
            onComplete={() => queryClient.invalidateQueries({ queryKey: ["invoices"] })}
          />
          <Button onClick={openCreate} disabled={taxLoading || taxError || !taxSettings || branchesLoading} className="rounded-xl gap-2 flex-1 sm:flex-none"><Plus className="w-4 h-4" /> New Invoice</Button>
          <Button variant="outline" onClick={exportInvoices} disabled={invoicesError} className="rounded-xl gap-2"><Download className="w-4 h-4" /> Export</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30"><p className="text-sm text-muted-foreground">Total Invoices</p><p className="text-2xl font-bold mt-1">{scopedInvoices.length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60"><p className="text-sm text-muted-foreground">Collected</p><p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalRevenue)}</p></Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20 border-amber-200/60"><p className="text-sm text-muted-foreground">Outstanding</p><p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{fmtBHD(totalPending)}</p></Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60"><p className="text-sm text-muted-foreground">Total Value</p><p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(invoices.reduce((s, i) => s + i.total, 0))}</p></Card>
      </div>

      {/* Status filter */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setStatusFilter(null)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${!statusFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All ({scopedInvoices.length})</button>
        {(["Draft","Sent","Paid","Overdue","Partial","Cancelled"] as InvoiceStatus[]).map(s => (
          <button key={s} onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s} ({scopedInvoices.filter(inv => inv.status === s).length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Invoice No.</span><span>Customer</span><span>Issued</span><span>Due</span><span className="text-right">Subtotal</span><span className="text-right">VAT</span><span className="text-right">Total</span><span>Status</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground"><FileText className="w-12 h-12 opacity-20" /><p className="text-sm">No invoices found</p></div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(inv => (
              <div key={inv.id} onClick={() => setViewInv(inv)} className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3.5 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="text-sm font-mono font-semibold text-primary">{inv.invoiceNo}</span>
                <span className="text-sm font-medium text-foreground">{inv.customerName}</span>
                <span className="text-sm text-muted-foreground">{inv.issueDate}</span>
                <span className="text-sm text-muted-foreground">{inv.dueDate || "—"}</span>
                <span className="text-sm font-mono text-right">{fmtBHD(inv.subtotal)}</span>
                <span className="text-sm font-mono text-right text-muted-foreground">{fmtBHD(inv.vat)}</span>
                <span className="text-sm font-mono font-bold text-right">{fmtBHD(inv.total)}</span>
                <Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[inv.status]}`}>{inv.status}</Badge>
              </div>
            ))}
            {filtered.map(inv => (
              <div key={`m-${inv.id}`} onClick={() => setViewInv(inv)} className="md:hidden px-4 py-3 cursor-pointer active:bg-muted/30 space-y-1.5">
                <div className="flex items-start justify-between">
                  <div><p className="text-sm font-mono font-semibold text-primary">{inv.invoiceNo}</p><p className="text-xs text-muted-foreground">{inv.customerName}</p></div>
                  <Badge variant="outline" className={`text-[9px] font-semibold border ${STATUS_COLORS[inv.status]}`}>{inv.status}</Badge>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{inv.issueDate}</span>
                  <span className="font-bold text-foreground">{fmtBHD(inv.total)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        {/* Totals */}
        <div className="hidden md:grid grid-cols-[1.2fr_2fr_1fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/30 border-t-2 border-border font-bold text-sm">
          <span className="col-span-4 text-primary">TOTAL</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, inv) => s + inv.subtotal, 0))}</span>
          <span className="text-right font-mono text-muted-foreground">{fmtBHD(filtered.reduce((s, inv) => s + inv.vat, 0))}</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, inv) => s + inv.total, 0))}</span>
          <span />
        </div>
      </Card>

      {/* View Invoice dialog */}
      <Dialog open={!!viewInv} onOpenChange={v => !v && setViewInv(null)}>
        <DialogContent className="sm:max-w-[680px] rounded-2xl max-h-[90vh] overflow-y-auto">
          {viewInv && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-primary" />
                  {viewInv.invoiceNo}
                  <Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[viewInv.status]}`}>{viewInv.status}</Badge>
                </DialogTitle>
                <DialogDescription>{viewInv.customerName}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm py-2">
                {[
                  { label: "Customer",   value: viewInv.customerName },
                  { label: "Issue Date", value: viewInv.issueDate    },
                  { label: "Due Date",   value: viewInv.dueDate || "—" },
                  { label: "Amount Due", value: fmtBHD(viewInv.amountDue) },
                ].map(f => (
                  <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                    <p className="text-xs text-muted-foreground">{f.label}</p>
                    <p className="font-semibold mt-0.5 text-sm">{f.value}</p>
                  </div>
                ))}
              </div>
              {/* Items */}
              <div>
                <div className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-3 px-3 py-2 bg-muted/40 rounded-t-xl text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span className="text-right">Qty</span><span className="text-right">Unit Price</span><span className="text-right">Total</span>
                </div>
                <Card className="rounded-t-none rounded-b-xl border-border/50 overflow-hidden divide-y divide-border/50">
                  {viewInv.items.map(item => (
                    <div key={item.id} className="grid grid-cols-[3fr_1fr_1fr_1fr] gap-3 px-3 py-2.5 text-sm">
                      <span className="font-medium">{item.description}</span>
                      <span className="text-right font-mono">{item.qty}</span>
                      <span className="text-right font-mono">{fmtBHD(item.unitPrice)}</span>
                      <span className="text-right font-mono font-semibold">{fmtBHD(item.total ?? item.qty * item.unitPrice)}</span>
                    </div>
                  ))}
                  <div className="px-3 py-2 space-y-1 bg-muted/20">
                    <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span className="font-mono">{fmtBHD(viewInv.subtotal)}</span></div>
                     <div className="flex justify-between text-sm"><span className="text-muted-foreground">VAT ({vatRate}%)</span><span className="font-mono">{fmtBHD(viewInv.vat)}</span></div>
                    <div className="flex justify-between text-sm font-bold text-primary"><span>Total</span><span className="font-mono">{fmtBHD(viewInv.total)}</span></div>
                  </div>
                </Card>
              </div>
              {viewInv.notes && <p className="text-sm text-muted-foreground bg-muted/30 rounded-xl px-4 py-3"><span className="font-semibold">Notes: </span>{viewInv.notes}</p>}
              <DialogFooter className="gap-2 border-t pt-4 flex-wrap">
                <Button variant="outline" onClick={() => setViewInv(null)} className="rounded-xl">Close</Button>
                {viewInv.status === "Draft" && <Button variant="outline" onClick={() => { markAsSent(viewInv.id); setViewInv(null); }} className="rounded-xl">Mark as Sent</Button>}
                {["Sent","Partial","Overdue"].includes(viewInv.status) && <p className="text-xs text-muted-foreground">Record customer payments in Finance → Receivable.</p>}
                <Button variant="outline" className="rounded-xl gap-2"><Download className="w-4 h-4" /> Download PDF</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Create Invoice dialog */}
      <Dialog open={createOpen} onOpenChange={v => !v && setCreateOpen(false)}>
        <DialogContent className="sm:max-w-[680px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Back-Office Invoice</DialogTitle><DialogDescription>Create an invoice for a corporate or catering customer.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2"><Label htmlFor="boi-customer">Customer *</Label>
                <select id="boi-customer" value={form.customerId} onChange={e => setForm(p => ({ ...p, customerId: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">Select customer…</option>
                  {(importCustomers as any[]).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-2 col-span-2"><Label htmlFor="boi-branch">Branch *</Label>
                <select id="boi-branch" value={form.branch} disabled={branchesLoading || selectedLocation !== "all"} onChange={e => changeBranch(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select branch…</option>
                  {branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Due Date</Label><Input type="date" value={form.dueDate} onChange={e => setForm(p => ({ ...p, dueDate: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Notes</Label><Input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Optional notes…" className="rounded-xl" /></div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <Label>Line Items</Label>
                <Button variant="ghost" size="sm" onClick={addLine} className="text-xs rounded-lg">+ Add Line</Button>
              </div>
              <div className="space-y-2">
                {form.lines.map((l, i) => (
                  <div key={i} className="rounded-xl border border-border/60 p-3 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs" htmlFor={`boi-item-${i}`}>Catalog Item</Label>
                        <Select
                          value={l.inventoryItemId || CUSTOM_INVOICE_LINE}
                          onValueChange={value => selectLineItem(i, value)}
                          disabled={!form.branch || stockItemsLoading || stockItemsError}
                        >
                          <SelectTrigger
                            id={`boi-item-${i}`}
                            aria-label={`Catalog item for line ${i + 1}`}
                            className="w-full rounded-xl"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent
                            position="popper"
                            side="bottom"
                            align="start"
                            sideOffset={4}
                            avoidCollisions={false}
                            className="max-h-64 w-[var(--radix-select-trigger-width)]"
                            viewportClassName="!h-auto max-h-60 overflow-y-auto"
                          >
                            <SelectItem value={CUSTOM_INVOICE_LINE}>Custom / service line</SelectItem>
                          {eligibleStockItems.map((item: any) => (
                            <SelectItem key={item.id} value={String(item.id)}>
                              {item.item} · {item.unit} · stock {item.currentStock ?? item.current_stock ?? "—"}
                            </SelectItem>
                          ))}
                          </SelectContent>
                        </Select>
                        {!form.branch && <p className="text-[11px] text-muted-foreground">Select a branch to load its inventory items.</p>}
                        {stockItemsLoading && <p className="text-[11px] text-muted-foreground">Loading branch items…</p>}
                        {stockItemsError && <p role="alert" className="text-[11px] text-destructive">Branch inventory items could not be loaded.</p>}
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs" htmlFor={`boi-description-${i}`}>Description</Label>
                        <Input
                          id={`boi-description-${i}`}
                          value={l.description}
                          onChange={e => updateLine(i, "description", e.target.value)}
                          placeholder="Service/item name"
                          readOnly={Boolean(l.inventoryItemId)}
                          className="rounded-xl text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-[0.7fr_0.8fr_1fr_auto] gap-2 items-end">
                      <div className="space-y-1"><Label className="text-xs" htmlFor={`boi-qty-${i}`}>Qty</Label><Input id={`boi-qty-${i}`} type="number" min="1" value={l.qty} onChange={e => updateLine(i, "qty", Number(e.target.value))} className="rounded-xl text-sm" /></div>
                      <div className="space-y-1"><Label className="text-xs" htmlFor={`boi-unit-${i}`}>Unit</Label><Input id={`boi-unit-${i}`} value={l.unit} onChange={e => updateLine(i, "unit", e.target.value)} placeholder="unit" readOnly={Boolean(l.inventoryItemId)} className="rounded-xl text-sm" /></div>
                      <div className="space-y-1"><Label className="text-xs" htmlFor={`boi-price-${i}`}>Unit Price (BHD)</Label><Input id={`boi-price-${i}`} type="number" min="0" step="0.001" value={l.unitPrice} onChange={e => updateLine(i, "unitPrice", Number(e.target.value))} className="rounded-xl text-sm" /></div>
                      <Button variant="ghost" size="icon" aria-label={`Remove invoice line ${i + 1}`} onClick={() => removeLine(i)} className="h-9 w-9 text-red-500 rounded-xl">×</Button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Linked stock items are branch-specific. Enter the agreed selling price manually; inventory unit cost is not a selling price. Issuing this invoice does not deduct stock—record an actual dispatch separately.
              </p>
              {form.lines.length > 0 && (
                <div className="mt-3 space-y-1 text-sm text-right">
                  <p><span className="text-muted-foreground">Subtotal: </span><span className="font-mono">{fmtBHD(formSubtotal)}</span></p>
                   <p><span className="text-muted-foreground">VAT ({vatRegistered ? vatRate : 0}%): </span><span className="font-mono">{fmtBHD(formVat)}</span></p>
                  <p className="font-bold text-primary"><span>Total: </span><span className="font-mono">{fmtBHD(formTotal)}</span></p>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} disabled={taxLoading || taxError || !taxSettings || createMutation.isPending} className="rounded-xl bg-primary hover:bg-primary/90">Create Invoice</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
