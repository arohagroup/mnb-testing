import { useState } from "react";
import { Search, Plus, Edit2, Phone, Mail, Building2, UserCircle, Eye } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtBHD, type Customer, type CustomerType } from "@/data/shared-data";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { customerImportDefinition } from "@/lib/excel-import-master-data";

export default function Customers() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]         = useState("");
  const [typeFilter, setTypeFilter] = useState<"All" | CustomerType>("All");

  const [createOpen, setCreateOpen]     = useState(false);
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);
  const [viewCustomer, setViewCustomer] = useState<Customer | null>(null);

  const [form, setForm] = useState<Partial<Customer>>({
    type: "Individual", status: "Active",
  });

  const { data: customers = [] } = useQuery({ queryKey: ["customers"], queryFn: api.customers.list });

  const saveMutation = useMutation({
    mutationFn: (data: Partial<Customer>) =>
      editCustomer ? api.customers.update(editCustomer.id, data) : api.customers.create(data),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: editCustomer ? "Customer Updated" : "Customer Added", description: `${saved.name} saved.` });
      setCreateOpen(false);
      setEditCustomer(null);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = (customers as Customer[]).filter(c => {
    const q = search.toLowerCase();
    const matchQ =
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      (c.contactPerson ?? "").toLowerCase().includes(q);
    return matchQ && (typeFilter === "All" || c.type === typeFilter);
  });

  const openCreate = () => {
    setForm({ type: "Individual", status: "Active" });
    setCreateOpen(true);
  };
  const openEdit = (c: Customer, e: React.MouseEvent) => {
    e.stopPropagation();
    setForm({ ...c });
    setEditCustomer(c);
  };

  const handleSave = () => {
    if (!form.name || !form.phone) {
      toast({ title: "Validation Error", description: "Name and Phone are required.", variant: "destructive" });
      return;
    }
    saveMutation.mutate(form);
  };

  const stats = {
    total:       (customers as Customer[]).length,
    corporate:   (customers as Customer[]).filter(c => c.type === "Corporate").length,
    individual:  (customers as Customer[]).filter(c => c.type === "Individual").length,
    totalSpend:  (customers as Customer[]).reduce((s, c) => s + (c.totalSpend ?? 0), 0),
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Customers</h1>
          <p className="text-muted-foreground text-sm mt-0.5">CRM — manage individual and corporate customer accounts</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search customers…" className="pl-9 w-full rounded-xl" />
          </div>
          <ExcelBulkImport
            {...customerImportDefinition(customers as Customer[])}
            title="Import Customers"
            description="Upload customer records. Required fields and duplicate phone numbers are checked before saving."
            filename="customers-sample"
            onImport={data => api.customers.create(data)}
            onComplete={() => queryClient.invalidateQueries({ queryKey: ["customers"] })}
          />
          <Button onClick={openCreate} className="rounded-xl gap-2 flex-1 sm:flex-none">
            <Plus className="w-4 h-4" /> Add Customer
          </Button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30 border-border/60">
          <p className="text-sm font-medium text-muted-foreground">All Customers</p>
          <p className="text-2xl font-bold mt-1">{stats.total}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60">
          <p className="text-sm font-medium text-muted-foreground">Corporate</p>
          <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1">{stats.corporate}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200/60">
          <p className="text-sm font-medium text-muted-foreground">Individual</p>
          <p className="text-2xl font-bold text-indigo-700 dark:text-indigo-400 mt-1">{stats.individual}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60">
          <p className="text-sm font-medium text-muted-foreground">Total Lifetime Spend</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(stats.totalSpend)}</p>
        </Card>
      </div>

      {/* Type filter */}
      <Tabs value={typeFilter} onValueChange={v => setTypeFilter(v as "All" | CustomerType)}>
        <TabsList className="rounded-xl">
          <TabsTrigger value="All"        className="rounded-lg">All</TabsTrigger>
          <TabsTrigger value="Corporate"  className="rounded-lg">Corporate</TabsTrigger>
          <TabsTrigger value="Individual" className="rounded-lg">Individual</TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Table — desktop */}
      <Card className="hidden md:block rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="grid grid-cols-[0.4fr_2fr_1fr_1.5fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Type</span><span>Name</span><span>Contact</span><span>Email</span><span>Orders</span><span>Total Spend</span><span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
            <Building2 className="w-12 h-12 opacity-20" />
            <p className="text-sm">No customers found</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(c => (
              <div
                key={c.id}
                onClick={() => setViewCustomer(c)}
                className="grid grid-cols-[0.4fr_2fr_1fr_1.5fr_1fr_1fr_auto] gap-4 px-6 py-3.5 items-center hover:bg-muted/20 transition-colors cursor-pointer"
              >
                <span>
                  {c.type === "Corporate"
                    ? <Building2 className="w-4 h-4 text-blue-500" />
                    : <UserCircle className="w-4 h-4 text-indigo-500" />}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-primary truncate">{c.name}</p>
                  {c.contactPerson && <p className="text-xs text-muted-foreground truncate">{c.contactPerson}</p>}
                </div>
                <span className="text-sm text-muted-foreground">{c.phone}</span>
                <span className="text-sm text-muted-foreground truncate">{c.email}</span>
                <span className="text-sm font-medium">{c.totalOrders} orders</span>
                <span className="text-sm font-semibold">{fmtBHD(c.totalSpend)}</span>
                <div className="flex items-center justify-end gap-1 opacity-60 hover:opacity-100">
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={e => { e.stopPropagation(); setViewCustomer(c); }}><Eye className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" onClick={e => openEdit(c, e)}><Edit2 className="w-4 h-4" /></Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Mobile */}
      <div className="md:hidden space-y-3">
        {filtered.map(c => (
          <Card key={c.id} onClick={() => setViewCustomer(c)} className="rounded-2xl border-border/50 shadow-sm p-4 cursor-pointer active:bg-muted/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  {c.type === "Corporate" ? <Building2 className="w-3.5 h-3.5 text-blue-500 shrink-0" /> : <UserCircle className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
                  <p className="font-semibold text-sm text-primary truncate">{c.name}</p>
                </div>
                <p className="text-xs text-muted-foreground pl-5">{c.phone}</p>
              </div>
              <Badge variant="outline" className={`text-[9px] px-1.5 font-semibold uppercase tracking-wider shrink-0 ${c.status === "Active" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30" : "bg-slate-100 text-slate-600"}`}>{c.status}</Badge>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground pt-2 border-t border-border/50">
              <span>{c.totalOrders} orders</span>
              <span className="font-semibold text-foreground">{fmtBHD(c.totalSpend)}</span>
            </div>
          </Card>
        ))}
      </div>

      {/* View Dialog */}
      <Dialog open={!!viewCustomer} onOpenChange={v => !v && setViewCustomer(null)}>
        <DialogContent className="sm:max-w-[540px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              {viewCustomer?.type === "Corporate" ? <Building2 className="w-5 h-5 text-blue-500" /> : <UserCircle className="w-5 h-5 text-indigo-500" />}
              {viewCustomer?.name}
            </DialogTitle>
            <DialogDescription>{viewCustomer?.type} Customer · {viewCustomer?.status}</DialogDescription>
          </DialogHeader>
          {viewCustomer && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  { label: "Phone",    value: viewCustomer.phone },
                  { label: "Email",    value: viewCustomer.email },
                  { label: "Orders",   value: String(viewCustomer.totalOrders) },
                  { label: "Total Spend", value: fmtBHD(viewCustomer.totalSpend) },
                  ...(viewCustomer.contactPerson ? [{ label: "Contact",  value: viewCustomer.contactPerson }] : []),
                  ...(viewCustomer.crNumber     ? [{ label: "CR No.",    value: viewCustomer.crNumber }]     : []),
                  ...(viewCustomer.vatNumber    ? [{ label: "VAT No.",   value: viewCustomer.vatNumber }]    : []),
                  ...(viewCustomer.billingAddress ? [{ label: "Address", value: viewCustomer.billingAddress }] : []),
                ].map(f => (
                  <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                    <p className="text-xs text-muted-foreground">{f.label}</p>
                    <p className="font-semibold mt-0.5 text-sm">{f.value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setViewCustomer(null)} className="rounded-xl">Close</Button>
            <Button onClick={e => { const c = viewCustomer; setViewCustomer(null); if (c) setTimeout(() => openEdit(c, e as any), 100); }} className="rounded-xl">Edit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Dialog */}
      <Dialog open={createOpen || !!editCustomer} onOpenChange={v => { if (!v) { setCreateOpen(false); setEditCustomer(null); } }}>
        <DialogContent className="sm:max-w-[540px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editCustomer ? "Edit Customer" : "Add Customer"}</DialogTitle>
            <DialogDescription>{editCustomer ? "Update customer details." : "Enter new customer information."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <Label>Full Name / Company Name *</Label>
                <Input value={form.name ?? ""} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Gulf Catering Co." className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <select value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value as CustomerType }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="Individual">Individual</option>
                  <option value="Corporate">Corporate</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <select value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as Customer["status"] }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label>Phone *</Label>
                <Input value={form.phone ?? ""} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} placeholder="+973 ..." className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" value={form.email ?? ""} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="email@example.com" className="rounded-xl" />
              </div>
              {form.type === "Corporate" && <>
                <div className="space-y-2">
                  <Label>Contact Person</Label>
                  <Input value={form.contactPerson ?? ""} onChange={e => setForm(p => ({ ...p, contactPerson: e.target.value }))} placeholder="Full name" className="rounded-xl" />
                </div>
                <div className="space-y-2">
                  <Label>CR Number</Label>
                  <Input value={form.crNumber ?? ""} onChange={e => setForm(p => ({ ...p, crNumber: e.target.value }))} placeholder="123456-1" className="rounded-xl font-mono text-sm" />
                </div>
                <div className="space-y-2">
                  <Label>VAT Number</Label>
                  <Input value={form.vatNumber ?? ""} onChange={e => setForm(p => ({ ...p, vatNumber: e.target.value }))} className="rounded-xl font-mono text-sm" />
                </div>
                <div className="space-y-2 col-span-2">
                  <Label>Billing Address</Label>
                  <Input value={form.billingAddress ?? ""} onChange={e => setForm(p => ({ ...p, billingAddress: e.target.value }))} className="rounded-xl" />
                </div>
              </>}
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditCustomer(null); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} className="rounded-xl bg-primary hover:bg-primary/90">{editCustomer ? "Save Changes" : "Add Customer"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
