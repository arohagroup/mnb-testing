import { useState, useEffect } from "react";
import { Search, Plus, Building2, Store, Edit2, CheckCircle2, Power, PowerOff, MapPin, Building, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { LOCATION_NAMES } from "@/context/location-context";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";

type BranchStatus = "Active" | "Inactive";
type BranchType = "Restaurant";

interface Branch {
  id: string;
  code: string;
  name: string;
  type: BranchType;
  manager: string;
  address: string;
  contact: string;
  vat: string;
  status: BranchStatus;
}

interface CompanyInfo {
  name: string;
  crNumber: string;
  vatNumber: string;
  address: string;
  contact: string;
  email: string;
  currency: string;
  fiscalYear: string;
}

const DEFAULT_COMPANY: CompanyInfo = {
  name: "", crNumber: "", vatNumber: "", address: "",
  contact: "", email: "", currency: "BHD - Bahraini Dinar", fiscalYear: "January - December",
};

// Some saved values already start with "VAT:", which the column header makes redundant.
const vatNumber = (value?: string) => (value ?? "").replace(/^(\s*VAT\s*:)+\s*/i, "").trim().replace(/^-$/, "") || "—";

// Icon and colour describe what the button will do: red deactivates, green activates.
const statusAction = (status: BranchStatus) => status === "Active"
  ? { label: "Deactivate", Icon: PowerOff, tone: "text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950" }
  : { label: "Activate", Icon: Power, tone: "text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950" };

export default function CompanyBranches() {
  const { toast } = useToast();

  // Company Info State
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo>(DEFAULT_COMPANY);
  const [companyLoading, setCompanyLoading] = useState(true);
  const [companySaving, setCompanySaving] = useState(false);

  // Branch Management State
  const [search, setSearch] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);

  // Dialog State
  const [createOpen, setCreateOpen] = useState(false);
  const [editBranch, setEditBranch] = useState<Branch | null>(null);
  const [saving, setSaving] = useState(false);

  // Form State
  const [form, setForm] = useState({
    code: "", name: "", type: "Restaurant" as BranchType,
    manager: "", address: "", contact: "", vat: ""
  });

  // ── Load data ────────────────────────────────────────────────────────────────
  useEffect(() => {
    api.settings.getCompany()
      .then(data => setCompanyInfo({ ...DEFAULT_COMPANY, ...data }))
      .catch(() => toast({ title: "Error", description: "Failed to load company info.", variant: "destructive" }))
      .finally(() => setCompanyLoading(false));

    api.settings.getBranches()
      .then(data => setBranches(data))
      .catch(() => toast({ title: "Error", description: "Failed to load branches.", variant: "destructive" }))
      .finally(() => setBranchesLoading(false));
  }, []);

  const restaurantBranches = branches.filter(b =>
    (LOCATION_NAMES as readonly string[]).includes(b.name)
  );
  const availableBranchNames = LOCATION_NAMES.filter(name =>
    !branches.some(branch => branch.name === name && branch.id !== editBranch?.id)
  );
  const filtered = restaurantBranches.filter(b =>
    b.name.toLowerCase().includes(search.toLowerCase()) ||
    b.code.toLowerCase().includes(search.toLowerCase()) ||
    b.manager.toLowerCase().includes(search.toLowerCase())
  );
  // One value per column: stacked cell text is cut off at the grid's row height.
  // Every cell is vertically centred so rows stay aligned when an address wraps.
  const cell = "!flex items-center";
  const wrapped = { wrapText: true, autoHeight: true, cellClass: `${cell} !leading-5 py-1.5 break-words` };
  const branchColumns: DataTableColumn<Branch>[] = [
    { field: "code", headerName: "Code", minWidth: 75, maxWidth: 90, cellClass: `${cell} font-mono font-semibold text-muted-foreground` },
    { field: "name", headerName: "Branch Name", minWidth: 125, cellClass: `${cell} font-bold` },
    { field: "address", headerName: "Address", minWidth: 180, flex: 1.8, ...wrapped },
    { field: "manager", headerName: "Manager", minWidth: 125, ...wrapped },
    { field: "contact", headerName: "Contact", minWidth: 140, cellClass: cell, valueGetter: params => params.data?.contact || "—" },
    { colId: "vat", headerName: "VAT Number", minWidth: 155, cellClass: cell, valueGetter: params => vatNumber(params.data?.vat) },
    {
      field: "status",
      headerName: "Status",
      minWidth: 95,
      maxWidth: 120,
      cellClass: cell,
      cellRenderer: params => params.data ? (
        <Badge variant="outline" className={`text-[10px] font-semibold uppercase tracking-wider border ${params.data.status === "Active"
          ? "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400"
          : "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400"}`}>
          {params.data.status}
        </Badge>
      ) : null,
    },
    {
      colId: "actions",
      headerName: "Actions",
      pinned: "right",
      lockPinned: true,
      lockPosition: "right",
      cellClass: cell,
      flex: 0,
      width: 96,
      sortable: false,
      excludeFromExport: true,
      cellRenderer: params => {
        const branch = params.data as Branch | undefined;
        if (!branch) return null;
        const { label, Icon, tone } = statusAction(branch.status);
        return (
          <div className="flex h-full items-center justify-end gap-1">
            <Button variant="ghost" size="icon" className={`h-8 w-8 rounded-lg ${tone}`} title={label} aria-label={`${label} ${branch.name}`} onClick={event => { event.stopPropagation(); toggleStatus(branch.id); }}>
              <Icon className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg" title="Edit" aria-label={`Edit ${branch.name}`} onClick={event => { event.stopPropagation(); openEdit(branch); }}>
              <Edit2 className="h-4 w-4" />
            </Button>
          </div>
        );
      },
    },
  ];

  // ── Company save ─────────────────────────────────────────────────────────────
  const handleSaveCompany = async () => {
    setCompanySaving(true);
    try {
      const updated = await api.settings.updateCompany(companyInfo);
      setCompanyInfo({ ...DEFAULT_COMPANY, ...updated });
      toast({ title: "Settings Saved", description: "Company information has been updated successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to save company info.", variant: "destructive" });
    } finally {
      setCompanySaving(false);
    }
  };

  // ── Branch helpers ───────────────────────────────────────────────────────────
  const openCreate = () => {
    setForm({
      code: `BR-${String(branches.length).padStart(3, "0")}`,
      name: "", type: "Restaurant", manager: "", address: "", contact: "", vat: ""
    });
    setCreateOpen(true);
  };

  const openEdit = (branch: Branch) => {
    setForm({
      code: branch.code, name: branch.name, type: branch.type,
      manager: branch.manager, address: branch.address,
      contact: branch.contact, vat: branch.vat === "-" ? "" : branch.vat
    });
    setEditBranch(branch);
  };

  const handleSaveBranch = async () => {
    if (!form.code.trim() || !form.name.trim() || !form.address.trim()) {
      toast({ title: "Validation Error", description: "Please fill in all required fields.", variant: "destructive" });
      return;
    }
    if (!(LOCATION_NAMES as readonly string[]).includes(form.name)) {
      toast({ title: "Validation Error", description: "Choose one of the configured restaurant outlets.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, vat: form.vat.trim() || "-" };
      if (editBranch) {
        const updated = await api.settings.updateBranch(editBranch.id, payload);
        setBranches(prev => prev.map(b => b.id === editBranch.id ? updated : b));
        toast({ title: "Branch Updated", description: `${form.name} has been updated.` });
        setEditBranch(null);
      } else {
        const created = await api.settings.createBranch(payload);
        setBranches(prev => [...prev, created]);
        toast({ title: "Branch Added", description: `${form.name} has been created successfully.` });
        setCreateOpen(false);
      }
    } catch {
      toast({ title: "Error", description: "Failed to save branch.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (id: string) => {
    const branch = branches.find(b => b.id === id);
    if (!branch) return;
    try {
      const updated = await api.settings.toggleStatus(id);
      setBranches(prev => prev.map(b => b.id === id ? updated : b));
      toast({
        title: "Status Changed",
        description: `${branch.name} is now ${updated.status}.`
      });
    } catch {
      toast({ title: "Error", description: "Failed to toggle branch status.", variant: "destructive" });
    }
  };

  const stats = {
    total:       restaurantBranches.length,
    active:      restaurantBranches.filter(b => b.status === "Active").length,
    inactive:    restaurantBranches.filter(b => b.status === "Inactive").length,
    restaurants: restaurantBranches.filter(b => b.type === "Restaurant" && b.status === "Active").length,
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Company & Branches</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Manage organizational details and locations</p>
        </div>
      </div>

      <Tabs defaultValue="company" className="space-y-6">
        <TabsList className="bg-muted/50 rounded-xl p-1 w-full sm:w-auto overflow-x-auto flex flex-nowrap shrink-0">
          <TabsTrigger value="company" className="rounded-lg flex-1 sm:flex-none">Company Information</TabsTrigger>
          <TabsTrigger value="branches" className="rounded-lg flex-1 sm:flex-none">Branch Management</TabsTrigger>
        </TabsList>

        {/* ── Company Info Tab ── */}
        <TabsContent value="company" className="m-0 focus-visible:outline-none animate-in fade-in slide-in-from-bottom-2 duration-300">
          <Card className="rounded-2xl border-border/50 p-6 md:p-8">
            <div className="flex items-center gap-4 mb-6 pb-6 border-b border-border/50">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Building className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Organizational Profile</h2>
                <p className="text-sm text-muted-foreground mt-1">Official details used for invoicing, VAT, and official reports.</p>
              </div>
            </div>

            {companyLoading ? (
              <div className="flex items-center justify-center h-40">
                <Loader2 className="w-7 h-7 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                  <div className="space-y-2">
                    <Label>Company Name</Label>
                    <Input value={companyInfo.name} onChange={e => setCompanyInfo(p => ({ ...p, name: e.target.value }))} className="rounded-xl bg-muted/30" />
                  </div>
                  <div className="space-y-2">
                    <Label>Commercial Registration (CR) Number</Label>
                    <Input value={companyInfo.crNumber} onChange={e => setCompanyInfo(p => ({ ...p, crNumber: e.target.value }))} className="rounded-xl bg-muted/30" />
                  </div>

                  <div className="space-y-2">
                    <Label>VAT Registration Number</Label>
                    <Input value={companyInfo.vatNumber} onChange={e => setCompanyInfo(p => ({ ...p, vatNumber: e.target.value }))} className="rounded-xl bg-muted/30" />
                  </div>
                  <div className="space-y-2">
                    <Label>Contact Number</Label>
                    <Input value={companyInfo.contact} onChange={e => setCompanyInfo(p => ({ ...p, contact: e.target.value }))} className="rounded-xl bg-muted/30" />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label>Company Address</Label>
                    <Input value={companyInfo.address} onChange={e => setCompanyInfo(p => ({ ...p, address: e.target.value }))} className="rounded-xl bg-muted/30" />
                  </div>

                  <div className="space-y-2">
                    <Label>Email Address</Label>
                    <Input type="email" value={companyInfo.email} onChange={e => setCompanyInfo(p => ({ ...p, email: e.target.value }))} className="rounded-xl bg-muted/30" />
                  </div>
                  <div className="space-y-2">
                    <Label>Base Currency</Label>
                    <Input value={companyInfo.currency} readOnly disabled className="rounded-xl bg-muted/50 cursor-not-allowed text-muted-foreground font-medium" />
                    <p className="text-[10px] text-muted-foreground px-1">System currency cannot be changed after setup.</p>
                  </div>

                  <div className="space-y-2">
                    <Label>Fiscal Year</Label>
                    <select
                      value={companyInfo.fiscalYear}
                      onChange={e => setCompanyInfo(p => ({ ...p, fiscalYear: e.target.value }))}
                      className="w-full rounded-xl border border-input bg-muted/30 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option>January - December</option>
                      <option>April - March</option>
                      <option>July - June</option>
                      <option>October - September</option>
                    </select>
                  </div>
                </div>

                <div className="mt-8 pt-6 border-t border-border/50 flex justify-end">
                  <Button onClick={handleSaveCompany} disabled={companySaving} className="rounded-xl bg-primary hover:bg-primary/90 px-8">
                    {companySaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
                    Save Changes
                  </Button>
                </div>
              </>
            )}
          </Card>
        </TabsContent>

        {/* ── Branch Management Tab ── */}
        <TabsContent value="branches" className="m-0 space-y-6 focus-visible:outline-none animate-in fade-in slide-in-from-bottom-2 duration-300">
          {/* Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="rounded-2xl border p-4 bg-muted/30 border-border/60">
              <p className="text-sm font-medium text-muted-foreground">Total Locations</p>
              <p className="text-2xl font-bold mt-1 text-foreground">{stats.total}</p>
            </Card>
            <Card className="rounded-2xl border p-4 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60 dark:border-blue-800/40">
              <p className="text-sm font-medium text-muted-foreground">Restaurants</p>
              <p className="text-2xl font-bold mt-1 text-blue-600 dark:text-blue-400">{stats.restaurants}</p>
            </Card>
            <Card className="rounded-2xl border p-4 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60 dark:border-emerald-800/40">
              <p className="text-sm font-medium text-muted-foreground">Active Branches</p>
              <p className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{stats.active}</p>
            </Card>
            <Card className="rounded-2xl border p-4 bg-slate-50 dark:bg-slate-800/40 border-slate-200/60 dark:border-slate-700/40">
              <p className="text-sm font-medium text-muted-foreground">Inactive</p>
              <p className="text-2xl font-bold mt-1 text-slate-600 dark:text-slate-400">{stats.inactive}</p>
            </Card>
          </div>

          {/* Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search branches..."
                className="pl-9 w-full rounded-xl"
              />
            </div>
            <Button onClick={openCreate} className="rounded-xl gap-2 bg-primary hover:bg-primary/90 w-full sm:w-auto">
              <Plus className="w-4 h-4" />
              Add Branch
            </Button>
          </div>

          <DataTable
            // New id: layouts saved for the earlier stacked-cell columns no longer apply.
            gridId="company-branches-v2"
            data={filtered}
            columns={branchColumns}
            loading={branchesLoading}
            getRowId={branch => branch.id}
            exportFilename="company-branches"
            emptyMessage="No branches found."
            ariaLabel="Company branches"
            className="hidden md:block"
          />

          {/* List — mobile */}
          <div className="md:hidden space-y-3">
            {branchesLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="w-7 h-7 animate-spin text-muted-foreground" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
                <Store className="w-12 h-12 opacity-20" />
                <p className="text-sm">No branches found</p>
              </div>
            ) : filtered.map(branch => (
              <Card key={branch.id} className={`rounded-2xl border-border/50 shadow-sm px-4 py-3 ${branch.status === "Inactive" ? "opacity-60 grayscale-[0.3]" : ""}`}>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded">{branch.code}</span>
                    </div>
                    <p className="text-sm font-bold text-foreground mt-1.5">{branch.name}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 break-words">
                      <MapPin className="w-3 h-3 shrink-0" /> {branch.address}
                    </p>
                  </div>
                  <Badge variant="outline" className={`text-[10px] font-semibold uppercase border ${
                    branch.status === "Active"
                      ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                      : "bg-slate-100 text-slate-500 border-slate-200"
                  }`}>
                    {branch.status}
                  </Badge>
                </div>
                <div className="text-xs space-y-1 mb-3 text-muted-foreground">
                  <p><span className="font-medium text-foreground">Manager:</span> {branch.manager}</p>
                  <p><span className="font-medium text-foreground">Contact:</span> {branch.contact}</p>
                  <p><span className="font-medium text-foreground">VAT Number:</span> {vatNumber(branch.vat)}</p>
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-border/50 pt-2 -mx-2 px-2">
                  {(() => {
                    const { label, Icon, tone } = statusAction(branch.status);
                    return (
                      <Button variant="ghost" size="sm" className={`h-8 text-xs rounded-lg ${tone}`} onClick={() => toggleStatus(branch.id)}>
                        <Icon className="w-3.5 h-3.5 mr-1" /> {label}
                      </Button>
                    );
                  })()}
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-lg" onClick={() => openEdit(branch)}>
                    <Edit2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Create/Edit Branch Dialog */}
      <Dialog open={createOpen || !!editBranch} onOpenChange={v => { if (!v) { setCreateOpen(false); setEditBranch(null); } }}>
        <DialogContent className="sm:max-w-[600px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="w-5 h-5 text-primary" />
              {editBranch ? "Edit Branch" : "Add New Branch"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {editBranch ? "Update details for this restaurant outlet." : "Create a restaurant outlet record."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 grid grid-cols-[9rem_minmax(0,1fr)] gap-4">
                <div className="space-y-2">
                  <Label>Branch Code *</Label>
                  <Input placeholder="BR-000" value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} className="rounded-xl font-mono uppercase" />
                </div>
                <div className="space-y-2">
                  <Label>Branch Name *</Label>
                  <select required value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                    <option value="" disabled>Select outlet…</option>
                    {(editBranch && !availableBranchNames.includes(editBranch.name as any) ? [editBranch.name, ...availableBranchNames] : availableBranchNames).map(name => <option key={name}>{name}</option>)}
                  </select>
                </div>
              </div>

              <div className="col-span-2 space-y-2">
                <Label>Address *</Label>
                <Input placeholder="Area, Building, Street" value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className="rounded-xl" />
              </div>

              <div className="space-y-2">
                <Label>Contact Number</Label>
                <Input placeholder="+973 ..." value={form.contact} onChange={e => setForm(p => ({ ...p, contact: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>VAT Number (Optional)</Label>
                <Input placeholder="Leave blank to use company VAT" value={form.vat} onChange={e => setForm(p => ({ ...p, vat: e.target.value }))} className="rounded-xl" />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setCreateOpen(false); setEditBranch(null); }} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSaveBranch} disabled={saving} className="rounded-xl bg-primary hover:bg-primary/90">
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editBranch ? "Save Changes" : "Create Branch"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
