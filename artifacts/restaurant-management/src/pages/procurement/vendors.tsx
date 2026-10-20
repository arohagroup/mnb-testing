import { useState } from "react";
import { Search, Plus, Edit2, Eye, Building2, Truck } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { fmtBHD, type Vendor, type VendorCategory } from "@/data/shared-data";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { vendorImportDefinition } from "@/lib/excel-import-master-data";

const CATEGORIES: VendorCategory[] = [
  "Produce", "Meat & Poultry", "Seafood", "Dairy & Eggs", "Beverages",
  "Dry Goods", "Packaging", "Cleaning Supplies", "Equipment",
];
const STATUS_COLORS: Record<string, string> = {
  Active:   "bg-emerald-100 text-emerald-700 border-emerald-200",
  Inactive: "bg-slate-100 text-slate-600 border-slate-200",
  Pending:  "bg-amber-100 text-amber-700 border-amber-200",
};
const CAT_COLORS: Partial<Record<VendorCategory, string>> = {
  "Produce":          "bg-green-100 text-green-700 border-green-200",
  "Meat & Poultry":   "bg-red-100 text-red-700 border-red-200",
  "Seafood":          "bg-blue-100 text-blue-700 border-blue-200",
  "Dairy & Eggs":     "bg-yellow-100 text-yellow-700 border-yellow-200",
  "Beverages":        "bg-sky-100 text-sky-700 border-sky-200",
  "Dry Goods":        "bg-orange-100 text-orange-700 border-orange-200",
  "Packaging":        "bg-slate-100 text-slate-700 border-slate-200",
  "Cleaning Supplies":"bg-purple-100 text-purple-700 border-purple-200",
  "Equipment":        "bg-indigo-100 text-indigo-700 border-indigo-200",
};

const DATE_FILTERS = [
  { value: "all", label: "All Time" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "This Week" },
  { value: "month", label: "This Month" },
  { value: "year", label: "This Year" },
] as const;
type DateFilter = (typeof DATE_FILTERS)[number]["value"];

function parseBusinessDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }

  const text = String(value ?? "").trim();
  if (!text) return null;

  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) {
    const date = new Date(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]));
    return date.getFullYear() === Number(isoDate[1]) &&
      date.getMonth() === Number(isoDate[2]) - 1 &&
      date.getDate() === Number(isoDate[3]) ? date : null;
  }

  const dayFirstDate = text.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (dayFirstDate) {
    const date = new Date(Number(dayFirstDate[3]), Number(dayFirstDate[2]) - 1, Number(dayFirstDate[1]));
    if (
      date.getFullYear() === Number(dayFirstDate[3]) &&
      date.getMonth() === Number(dayFirstDate[2]) - 1 &&
      date.getDate() === Number(dayFirstDate[1])
    ) return date;
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime())
    ? null
    : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function getDateRange(filter: DateFilter, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  if (filter === "today") return { start: today, end: tomorrow };
  if (filter === "yesterday") {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    return { start: yesterday, end: today };
  }
  if (filter === "week") {
    const monday = new Date(today);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return { start: monday, end: tomorrow };
  }
  if (filter === "month") return { start: new Date(today.getFullYear(), today.getMonth(), 1), end: tomorrow };
  if (filter === "year") return { start: new Date(today.getFullYear(), 0, 1), end: tomorrow };
  return null;
}

export default function Vendors() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [catFilter, setCatFilter] = useState<VendorCategory | null>(null);
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [editVendor, setEditVendor] = useState<Vendor | null>(null);
  const [viewVendor, setViewVendor] = useState<Vendor | null>(null);
  const [form, setForm] = useState<Partial<Vendor>>({
    category: "Produce", status: "Active", paymentTerms: "Net 30",
  });

  const { data: vendors = [] } = useQuery({ queryKey: ["vendors"], queryFn: api.vendors.list });
  const {
    data: purchaseOrders = [],
    isLoading: purchaseOrdersLoading,
    isError: purchaseOrdersError,
  } = useQuery({ queryKey: ["purchase-orders"], queryFn: api.purchaseOrders.list });

  const saveMutation = useMutation({
    mutationFn: (data: Partial<Vendor>) =>
      editVendor ? api.vendors.update(editVendor.id, data) : api.vendors.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["vendors"] });
      toast({ title: editVendor ? "Supplier Updated" : "Supplier Submitted", description: editVendor ? `${saved.name} saved.` : `${saved.name} is awaiting approval.` });
      setCreateOpen(false);
      setEditVendor(null);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = (vendors as Vendor[]).filter(v => {
    const q = search.toLowerCase();
    const matchQ =
      v.name.toLowerCase().includes(q) ||
      v.contactPerson.toLowerCase().includes(q) ||
      v.phone.toLowerCase().includes(q);
    return matchQ && (!catFilter || v.category === catFilter);
  });
  const dateRange = getDateRange(dateFilter);
  const purchaseOrdersInPeriod = purchaseOrders.filter(order => {
    const status = String(order.status ?? "").toLowerCase();
    if (status === "draft" || status === "cancelled") return false;
    if (!dateRange) return true;
    const orderDate = parseBusinessDate(order.issueDate ?? order.date);
    return Boolean(orderDate && orderDate >= dateRange.start && orderDate < dateRange.end);
  });
  const getSupplierMetrics = (supplier: Vendor) => {
    const matchingOrders = purchaseOrdersInPeriod.filter(order =>
      String(order.vendorId ?? "") === String(supplier.id) ||
      String(order.vendorName ?? order.vendor ?? "").trim().toLowerCase() === supplier.name.trim().toLowerCase(),
    );
    const calculatedOrders = matchingOrders.length;
    const calculatedSpend = matchingOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    if (dateFilter === "all") {
      return {
        orderCount: Number(supplier.totalOrders ?? calculatedOrders),
        spend: Number(supplier.totalSpend ?? calculatedSpend),
      };
    }
    return { orderCount: calculatedOrders, spend: calculatedSpend };
  };
  const totalSpend = (vendors as Vendor[]).reduce((sum, supplier) => sum + getSupplierMetrics(supplier).spend, 0);
  const selectedDateFilterLabel = DATE_FILTERS.find(option => option.value === dateFilter)?.label ?? "All Time";
  const viewVendorMetrics = viewVendor ? getSupplierMetrics(viewVendor) : null;

  const openCreate = () => {
    setForm({ category: "Produce", status: "Active", paymentTerms: "Net 30" });
    setCreateOpen(true);
  };
  const openEdit = (v: Vendor, e: React.MouseEvent) => {
    e.stopPropagation();
    setForm({ ...v });
    setEditVendor(v);
  };
  const handleSave = () => {
    if (!form.name || !form.contactPerson) {
      toast({ title: "Validation Error", description: "Name and Contact Person are required.", variant: "destructive" });
      return;
    }
    saveMutation.mutate(form);
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Supplier Master</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Supplier directory and relationship management</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Select value={dateFilter} onValueChange={value => setDateFilter(value as DateFilter)}>
            <SelectTrigger className="w-full sm:w-[150px] rounded-xl" aria-label="Filter purchase activity by date">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DATE_FILTERS.map(option => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search suppliers…" className="pl-9 w-full rounded-xl" />
          </div>
          <ExcelBulkImport
            {...vendorImportDefinition(vendors as any[])}
            title="Import Suppliers"
            description="Upload supplier records. Required fields, categories, payment terms, and duplicate suppliers are checked before saving."
            filename="suppliers-sample"
            notice="Each imported supplier is created as Pending and immediately submitted through the existing supplier-approval workflow."
            confirmationText="I reviewed these suppliers and want each accepted row to create a Pending supplier and an approval request."
            onImport={data => api.vendors.create(data)}
            onComplete={async () => {
              await queryClient.invalidateQueries({ queryKey: ["vendors"] });
              await queryClient.invalidateQueries({ queryKey: ["approvals"] });
            }}
          />
          <Button onClick={openCreate} className="rounded-xl gap-2 flex-1 sm:flex-none">
            <Plus className="w-4 h-4" /> Add Supplier
          </Button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30"><p className="text-sm text-muted-foreground">Total Suppliers</p><p className="text-2xl font-bold mt-1">{vendors.length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60"><p className="text-sm text-muted-foreground">Active</p><p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{vendors.filter(v => v.status === "Active").length}</p></Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60"><p className="text-sm text-muted-foreground">Categories</p><p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1">{new Set(vendors.map(v => v.category)).size}</p></Card>
        <Card className="rounded-2xl border p-5 bg-purple-50 dark:bg-purple-900/20 border-purple-200/60">
          <p className="text-sm text-muted-foreground">Total Spend ({selectedDateFilterLabel})</p>
          <p className="text-xl font-bold text-purple-700 dark:text-purple-400 mt-1">
            {dateFilter !== "all" && purchaseOrdersLoading ? "Loading…" :
              dateFilter !== "all" && purchaseOrdersError ? "Unavailable" : fmtBHD(totalSpend)}
          </p>
        </Card>
      </div>
      {dateFilter !== "all" && purchaseOrdersError && (
        <p role="alert" className="text-sm text-destructive">
          Purchase activity could not be loaded, so period totals are unavailable. The supplier directory is still shown.
        </p>
      )}

      {/* Category filter */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setCatFilter(null)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${!catFilter ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>All ({vendors.length})</button>
        {CATEGORIES.filter(c => vendors.some(v => v.category === c)).map(c => (
          <button key={c} onClick={() => setCatFilter(c)} className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${catFilter === c ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {c} ({vendors.filter(v => v.category === c).length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[2fr_1.5fr_1fr_1.2fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Supplier</span><span>Category</span><span>Contact</span><span>Phone</span><span>Orders</span><span>Total Spend</span><span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground"><Truck className="w-12 h-12 opacity-20" /><p className="text-sm">No suppliers found</p></div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(v => {
              const metrics = getSupplierMetrics(v);
              return (
                <div key={v.id} onClick={() => setViewVendor(v)} className="hidden md:grid grid-cols-[2fr_1.5fr_1fr_1.2fr_1fr_1fr_auto] gap-4 px-6 py-3.5 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                  <div>
                    <p className="text-sm font-semibold text-primary">{v.name}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <Badge variant="outline" className={`text-[9px] px-1.5 py-0 font-semibold border ${STATUS_COLORS[v.status] ?? ""}`}>{v.status}</Badge>
                      <span className="text-xs text-muted-foreground">{v.paymentTerms}</span>
                    </div>
                  </div>
                  <Badge variant="outline" className={`text-[10px] font-semibold border w-fit ${CAT_COLORS[v.category] ?? "bg-muted"}`}>{v.category}</Badge>
                  <span className="text-sm text-muted-foreground">{v.contactPerson}</span>
                  <span className="text-sm text-muted-foreground">{v.phone}</span>
                  <span className="text-sm">{dateFilter !== "all" && purchaseOrdersLoading ? "…" : dateFilter !== "all" && purchaseOrdersError ? "—" : `${metrics.orderCount} orders`}</span>
                  <span className="text-sm font-semibold">{dateFilter !== "all" && purchaseOrdersLoading ? "…" : dateFilter !== "all" && purchaseOrdersError ? "—" : fmtBHD(metrics.spend)}</span>
                  <div className="flex items-center justify-end gap-1 opacity-60 hover:opacity-100">
                    <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={e => { e.stopPropagation(); setViewVendor(v); }}><Eye className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={e => openEdit(v, e)}><Edit2 className="w-4 h-4" /></Button>
                  </div>
                </div>
              );
            })}
            {filtered.map(v => (
              <div key={`m-${v.id}`} onClick={() => setViewVendor(v)} className="md:hidden px-4 py-3 cursor-pointer active:bg-muted/30 space-y-1.5">
                <div className="flex items-start justify-between">
                  <p className="text-sm font-semibold text-primary">{v.name}</p>
                  <Badge variant="outline" className={`text-[9px] font-semibold border ${STATUS_COLORS[v.status] ?? ""}`}>{v.status}</Badge>
                </div>
                <div className="flex gap-2 items-center text-xs text-muted-foreground">
                  <Badge variant="outline" className={`text-[9px] py-0 border ${CAT_COLORS[v.category] ?? ""}`}>{v.category}</Badge>
                  <span>{v.contactPerson}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{dateFilter !== "all" && purchaseOrdersLoading ? "…" : dateFilter !== "all" && purchaseOrdersError ? "—" : `${getSupplierMetrics(v).orderCount} orders`}</span>
                  <span className="font-semibold">{dateFilter !== "all" && purchaseOrdersLoading ? "…" : dateFilter !== "all" && purchaseOrdersError ? "—" : fmtBHD(getSupplierMetrics(v).spend)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View Dialog */}
      <Dialog open={!!viewVendor} onOpenChange={v => !v && setViewVendor(null)}>
        <DialogContent className="sm:max-w-[540px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Building2 className="w-5 h-5 text-primary" />{viewVendor?.name}</DialogTitle>
            <DialogDescription>{viewVendor?.category} Supplier</DialogDescription>
          </DialogHeader>
          {viewVendor && (
            <div className="grid grid-cols-2 gap-3 text-sm py-2">
              {[
                { label: "Contact Person",  value: viewVendor.contactPerson },
                { label: "Phone",           value: viewVendor.phone },
                { label: "Email",           value: viewVendor.email },
                { label: "Payment Terms",   value: viewVendor.paymentTerms },
                { label: "Status",          value: viewVendor.status },
                { label: `Orders (${selectedDateFilterLabel})`, value: dateFilter !== "all" && purchaseOrdersLoading ? "Loading…" : dateFilter !== "all" && purchaseOrdersError ? "Unavailable" : String(viewVendorMetrics?.orderCount ?? 0) },
                { label: `Spend (${selectedDateFilterLabel})`,  value: dateFilter !== "all" && purchaseOrdersLoading ? "Loading…" : dateFilter !== "all" && purchaseOrdersError ? "Unavailable" : fmtBHD(viewVendorMetrics?.spend ?? 0) },
                ...(viewVendor.crNumber  ? [{ label: "CR No.", value: viewVendor.crNumber }]  : []),
                ...(viewVendor.vatNumber ? [{ label: "VAT No.", value: viewVendor.vatNumber }] : []),
                ...(viewVendor.address   ? [{ label: "Address", value: viewVendor.address }]  : []),
              ].map(f => (
                <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                  <p className="text-xs text-muted-foreground">{f.label}</p>
                  <p className="font-semibold mt-0.5 text-sm">{f.value}</p>
                </div>
              ))}
            </div>
          )}
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setViewVendor(null)} className="rounded-xl">Close</Button>
            <Button onClick={() => { const v = viewVendor; setViewVendor(null); if (v) setTimeout(() => { setForm({ ...v }); setEditVendor(v); }, 100); }} className="rounded-xl">Edit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit */}
      <Dialog open={createOpen || !!editVendor} onOpenChange={v => { if (!v) { setCreateOpen(false); setEditVendor(null); } }}>
        <DialogContent className="sm:max-w-[560px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editVendor ? "Edit Supplier" : "Add Supplier"}</DialogTitle>
            <DialogDescription>{editVendor ? "Update vendor details." : "Register a new supplier."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2"><Label>Company Name *</Label><Input value={form.name ?? ""} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Bahrain Fresh Produce Co." className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Category *</Label>
                <select value={form.category} onChange={e => setForm(p => ({ ...p, category: e.target.value as VendorCategory }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Payment Terms</Label>
                <select value={form.paymentTerms} onChange={e => setForm(p => ({ ...p, paymentTerms: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {["Net 7", "Net 15", "Net 30", "Net 45", "Net 60", "Cash on Delivery"].map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div className="space-y-2"><Label>Contact Person *</Label><Input value={form.contactPerson ?? ""} onChange={e => setForm(p => ({ ...p, contactPerson: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Phone</Label><Input value={form.phone ?? ""} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2 col-span-2"><Label>Email</Label><Input type="email" value={form.email ?? ""} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>CR Number</Label><Input value={form.crNumber ?? ""} onChange={e => setForm(p => ({ ...p, crNumber: e.target.value }))} className="rounded-xl font-mono text-sm" /></div>
              <div className="space-y-2"><Label>VAT Number</Label><Input value={form.vatNumber ?? ""} onChange={e => setForm(p => ({ ...p, vatNumber: e.target.value }))} className="rounded-xl font-mono text-sm" /></div>
              <div className="space-y-2 col-span-2"><Label>Address</Label><Input value={form.address ?? ""} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className="rounded-xl" /></div>
              <div className="space-y-2"><Label>Status</Label>
                <select value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as Vendor["status"] }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Pending">Pending</option>
                </select>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditVendor(null); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} className="rounded-xl bg-primary hover:bg-primary/90">{editVendor ? "Save Changes" : "Add Supplier"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
