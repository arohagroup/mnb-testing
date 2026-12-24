import { useState } from "react";
import { Search, Plus, History, Wrench, PackageX, CheckCircle2, Printer } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { dateValueFormatter } from "@/lib/table-formatters";
import { bahrainToday } from "@/lib/dashboard-date-ranges";
import { exportAssetRegister, printAssetLabel } from "@/lib/fixed-asset-output";
import { AssetCodesDialog, RenumberAsset } from "@/components/fixed-asset-numbering";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

const CATEGORIES = ["Laptop","Printer","Refrigerator","Freezer","POS Machine","Kitchen Equipment","Furniture","Security Equipment","Other"];
const STATUSES   = ["Active","Under Maintenance","Disposed"];

const STATUS_COLORS: Record<string,string> = {
  Active:              "bg-emerald-100 text-emerald-700 border-emerald-200",
  "Under Maintenance": "bg-amber-100 text-amber-700 border-amber-200",
  Disposed:            "bg-slate-100 text-slate-700 border-slate-200",
};
const APPROVAL_COLORS: Record<string,string> = {
  Pending: "bg-amber-100 text-amber-700 border-amber-200",
  Approved: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Rejected: "bg-red-100 text-red-700 border-red-200",
  Returned: "bg-blue-100 text-blue-700 border-blue-200",
};

export default function FixedAssets() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [viewAsset, setViewAsset] = useState<any|null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [statusDialog, setStatusDialog] = useState<{ asset:any; status:string }|null>(null);
  const [form, setForm] = useState({ name:"", category:"Laptop", vendor:"", branch:"", purchaseDate:"", purchaseValue:"", warrantyExpiry:"", assignedTo:"", department:"", capitalisationDate:"" });
  const [codesOpen, setCodesOpen] = useState(false);
  const [statusNote, setStatusNote] = useState("");

  const { data: raw, isLoading, isError } = useQuery({ queryKey: ["fixed-assets"], queryFn: api.fixedAssets.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const assets: any[] = Array.isArray(raw) ? raw : [];
  const numbering = useQuery({ queryKey: ["fixed-asset-numbering"], queryFn: api.fixedAssets.numbering, retry: false });
  const codes: any[] = numbering.data?.codes ?? [];
  const activeNames = (kind: string): string[] => codes.filter(c => c.kind === kind && c.active).map(c => c.name);
  const departments = activeNames("department");
  const categories = codes.length ? activeNames("category") : CATEGORIES;
  const filterCategories = [...new Set([...categories, ...assets.map(a => a.category)])];

  const createMutation = useMutation({
    mutationFn: api.fixedAssets.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["fixed-assets"] }); toast({ title: "Asset Submitted", description: "The purchase is awaiting approval." }); setCreateOpen(false); setForm({ name:"", category:"Laptop", vendor:"", branch:"", purchaseDate:"", purchaseValue:"", warrantyExpiry:"", assignedTo:"", department:"", capitalisationDate:"" }); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, data }:{ id:string; data:any }) => api.fixedAssets.updateStatus(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["fixed-assets"] }); toast({ title: "Status Updated" }); setStatusDialog(null); setStatusNote(""); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = assets.filter(a => {
    const q = search.toLowerCase();
    const matchQ = (a.code||"").toLowerCase().includes(q)||(a.legacyCode ?? a.legacy_code ?? "").toLowerCase().includes(q)||(a.name||"").toLowerCase().includes(q)||(a.branch||"").toLowerCase().includes(q);
    return matchQ && (!catFilter||a.category===catFilter) && (!statusFilter||a.status===statusFilter);
  });

  const totalValue = assets.reduce((s,a)=>s+Number(a.purchaseValue ?? a.purchase_value ?? 0),0);
  const getHistory = (a:any): any[] => Array.isArray(a.history) ? a.history : (a.history ? JSON.parse(a.history) : []);

  // Grid rows use one field name per value, whichever casing the API returned.
  const rows = filtered.map(a => ({
    ...a,
    legacyNo: a.legacyCode ?? a.legacy_code ?? "",
    purchased: a.purchaseDate ?? a.purchase_date ?? "",
    capitalised: a.capitalisationDate ?? a.capitalisation_date ?? "",
    cost: Number(a.purchaseValue ?? a.purchase_value ?? 0),
    warranty: a.warrantyExpiry ?? a.warranty_expiry ?? "",
    assigned: a.assignedTo ?? a.assigned_to ?? "",
    approval: a.approvalStatus ?? a.approval_status ?? "Approved",
  }));
  const shownCost = rows.reduce((sum, row) => sum + Math.round(row.cost * 1000), 0) / 1000;

  const printLabel = (asset: any) => {
    if (!printAssetLabel(asset)) toast({ title: "Label blocked", description: "Allow pop-ups to print the label.", variant: "destructive" });
  };
  const action = (label: string, testId: string, Icon: typeof History, onClick: () => void, tone = "") => (
    <Button size="icon" variant="ghost" className={`h-7 w-7 ${tone}`} aria-label={label} title={label} data-testid={testId} onClick={onClick}>
      <Icon className="h-3.5 w-3.5" />
    </Button>
  );

  // The total row has no dates, so it stays blank rather than showing a dash.
  const formatDate = ({ value, node }: any) => node?.rowPinned ? "" : dateValueFormatter()({ value } as any);
  const columns: DataTableColumn<any>[] = [
    { field: "code", headerName: "Asset No.", pinned: "left", flex: 0, width: 215, cellClass: "font-mono text-xs" },
    { field: "name", headerName: "Asset Name", minWidth: 160 },
    { field: "cost", headerName: "Cost", dataType: "currency", minWidth: 125 },
    {
      field: "status", headerName: "Status", minWidth: 145,
      cellRenderer: ({ data, node }) => !data || node.rowPinned ? null : (
        <Badge variant="outline" className={`text-[10px] ${STATUS_COLORS[data.status] ?? ""}`}>{data.status}</Badge>
      ),
    },
    {
      field: "approval", headerName: "Purchase Approval", minWidth: 140,
      cellRenderer: ({ data, node }) => !data || node.rowPinned ? null : (
        <Badge variant="outline" className={`text-[10px] ${APPROVAL_COLORS[data.approval] ?? ""}`}>{data.approval}</Badge>
      ),
    },
    { field: "category", headerName: "Category", minWidth: 120 },
    { field: "department", headerName: "Department", minWidth: 115 },
    { field: "branch", headerName: "Branch", minWidth: 105 },
    { field: "capitalised", headerName: "Capitalised", dataType: "date", valueFormatter: formatDate, minWidth: 115 },
    { field: "purchased", headerName: "Purchase Date", dataType: "date", valueFormatter: formatDate, minWidth: 120 },
    { field: "legacyNo", headerName: "Legacy No.", minWidth: 100 },
    { field: "assigned", headerName: "Assigned To", minWidth: 120 },
    { field: "vendor", headerName: "Vendor", minWidth: 130 },
    { field: "warranty", headerName: "Warranty Expiry", dataType: "date", valueFormatter: formatDate, minWidth: 130 },
    {
      colId: "actions", headerName: "Actions", pinned: "right", flex: 0, width: 140, sortable: false, excludeFromExport: true,
      cellRenderer: ({ data: a, node }) => !a || node.rowPinned ? null : (
        <div className="flex h-full items-center">
          {action(`History of ${a.name}`, `button-fixed-asset-history-${a.id}`, History, () => setViewAsset(a))}
          {action(`Print label for ${a.name}`, `button-fixed-asset-label-${a.id}`, Printer, () => printLabel(a))}
          {a.status === "Active" && action(`Send ${a.name} to maintenance`, `button-fixed-asset-maintenance-${a.id}`, Wrench,
            () => setStatusDialog({ asset: a, status: "Under Maintenance" }), "text-amber-600")}
          {a.status === "Under Maintenance" && action(`Activate ${a.name}`, `button-fixed-asset-activate-${a.id}`, CheckCircle2,
            () => statusMutation.mutate({ id: a.id, data: { status: "Active", note: "Returned to active after maintenance" } }), "text-emerald-600")}
          {a.status !== "Disposed" && action(`Dispose ${a.name}`, `button-fixed-asset-dispose-${a.id}`, PackageX,
            () => setStatusDialog({ asset: a, status: "Disposed" }), "text-destructive")}
        </div>
      ),
    },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Fixed Assets</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Asset register with depreciation and lifecycle tracking</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="rounded-xl" disabled={!filtered.length} onClick={()=>exportAssetRegister(filtered, bahrainToday())}>Export Excel</Button>
          {numbering.data?.canAdmin && <Button variant="outline" className="rounded-xl" onClick={()=>setCodesOpen(true)}>Numbering Codes</Button>}
          <Button onClick={()=>setCreateOpen(true)} className="rounded-xl gap-2"><Plus className="w-4 h-4"/>Add Asset</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Assets</p>
          <p className="text-2xl font-bold mt-1">{assets.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Active</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{assets.filter(a=>a.status==="Active").length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">Under Maintenance</p>
          <p className="text-2xl font-bold text-amber-700 mt-1">{assets.filter(a=>a.status==="Under Maintenance").length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-indigo-50 dark:bg-indigo-900/20">
          <p className="text-sm text-muted-foreground">Total Purchase Value</p>
          <p className="text-xl font-bold text-indigo-700 mt-1">{fmtBHD(totalValue)}</p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-52 flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
          <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search number, name or branch…" aria-label="Search assets" className="pl-9 rounded-xl"/>
        </div>
        <div className="w-48">
          <select aria-label="Category filter" className="w-full border rounded-xl px-3 py-2 text-sm bg-background" value={catFilter} onChange={e=>setCatFilter(e.target.value)}>
            <option value="">All Categories</option>
            {filterCategories.map(c=><option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="w-48">
          <select aria-label="Status filter" className="w-full border rounded-xl px-3 py-2 text-sm bg-background" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {STATUSES.map(s=><option key={s}>{s}</option>)}
          </select>
        </div>
        {(search||catFilter||statusFilter) && <button onClick={()=>{setSearch("");setCatFilter("");setStatusFilter("");}} className="text-sm text-muted-foreground underline">Clear</button>}
        <span className="text-sm text-muted-foreground ml-auto">{filtered.length} {filtered.length === 1 ? "asset" : "assets"}</span>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading assets…</div>
      ) : isError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load fixed assets. Please try again.
        </Card>
      ) : (
        <DataTable
          gridId="fixed-asset-register"
          ariaLabel="Fixed asset register"
          data={rows}
          columns={columns}
          enableExport={false}
          pinnedBottomRowData={rows.length ? [{ name: "Total shown", cost: shownCost }] : undefined}
          emptyMessage="No assets found"
          getRowId={row => String(row.id)}
        />
      )}
      {isError && raw !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh fixed assets. Showing the last loaded data.</p>
      )}

      <AssetCodesDialog open={codesOpen} onOpenChange={setCodesOpen} codes={codes} branches={numbering.data?.branches ?? []}/>

      {/* History / detail dialog */}
      <Dialog open={!!viewAsset} onOpenChange={o=>!o&&setViewAsset(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewAsset?.code} — {viewAsset?.name}</DialogTitle>
            <DialogDescription>
              {(viewAsset?.legacyCode ?? viewAsset?.legacy_code) ? `Legacy No. ${viewAsset.legacyCode ?? viewAsset.legacy_code} · ` : ""}Asset history and lifecycle events
            </DialogDescription>
          </DialogHeader>
          {viewAsset && (
            <div className="space-y-3">
              {getHistory(viewAsset).length === 0 ? (
                <p className="text-muted-foreground text-sm">No history events recorded.</p>
              ) : getHistory(viewAsset).map((h:any,i:number) => (
                <div key={i} className="flex gap-3 text-sm">
                  <div className="w-2 h-2 rounded-full bg-primary mt-1.5 flex-shrink-0"/>
                  <div>
                    <p className="font-medium">{h.description}</p>
                    <p className="text-xs text-muted-foreground">{h.date} · {h.user}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          {viewAsset && numbering.data?.canAdmin && (
            <RenumberAsset key={viewAsset.id} asset={viewAsset} departments={departments} categories={categories} onDone={()=>setViewAsset(null)}/>
          )}
          <DialogFooter><Button variant="outline" onClick={()=>setViewAsset(null)} className="rounded-xl">Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Status change dialog */}
      <Dialog open={!!statusDialog} onOpenChange={o=>!o&&setStatusDialog(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] rounded-2xl sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Change Status to "{statusDialog?.status}"</DialogTitle>
            <DialogDescription>{statusDialog?.asset?.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-2">
            <Label>Reason / Note</Label>
            <Input value={statusNote} onChange={e=>setStatusNote(e.target.value)} placeholder="Describe the reason…" className="rounded-xl"/>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setStatusDialog(null)} className="rounded-xl">Cancel</Button>
            <Button onClick={()=>statusDialog&&statusMutation.mutate({id:statusDialog.asset.id,data:{status:statusDialog.status,note:statusNote||`Status changed to ${statusDialog.status}`}})}
              disabled={statusMutation.isPending} className="rounded-xl">
              {statusMutation.isPending?"Updating…":"Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add asset dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Register New Asset</DialogTitle>
            <DialogDescription info>Add a new fixed asset to the register.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4 py-2 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Asset Name *</Label>
              <Input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="e.g. Dell XPS 15 Laptop" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}>
                {categories.map(c=><option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Department *</Label>
              <select aria-label="Department" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.department} onChange={e=>setForm(f=>({...f,department:e.target.value}))}>
                <option value="">Select department…</option>
                {departments.map(d=><option key={d}>{d}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Branch *</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e=>setForm(f=>({...f,branch:e.target.value}))}>
                <option value="">Select branch…</option>
                {(Array.isArray(branches)?branches:[]).map((b:string)=><option key={b}>{b}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Vendor *</Label>
              <Input value={form.vendor} onChange={e=>setForm(f=>({...f,vendor:e.target.value}))} placeholder="Supplier name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Purchase Value (BHD) *</Label>
              <Input type="number" step="0.001" value={form.purchaseValue} onChange={e=>setForm(f=>({...f,purchaseValue:e.target.value}))} placeholder="0.000" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Purchase Date *</Label>
              <Input type="date" value={form.purchaseDate} onChange={e=>setForm(f=>({...f,purchaseDate:e.target.value}))} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Capitalisation Date *</Label>
              <Input type="date" aria-label="Capitalisation Date" value={form.capitalisationDate || form.purchaseDate} min={form.purchaseDate || undefined} onChange={e=>setForm(f=>({...f,capitalisationDate:e.target.value}))} className="rounded-xl"/>
              <p className="text-xs text-muted-foreground">Date ready for use. Sets the year and month in the asset number.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Warranty Expiry</Label>
              <Input type="date" value={form.warrantyExpiry} onChange={e=>setForm(f=>({...f,warrantyExpiry:e.target.value}))} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Assigned To</Label>
              <Input value={form.assignedTo} onChange={e=>setForm(f=>({...f,assignedTo:e.target.value}))} placeholder="Person or department" className="rounded-xl"/>
            </div>
          </div>
          {numbering.isError && <p role="alert" className="text-sm text-destructive">{(numbering.error as Error).message}</p>}
          <p className="text-xs text-muted-foreground">The asset number is generated automatically when you submit.</p>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={()=>{
              if(!form.name||!form.branch||!form.vendor||!form.purchaseValue||!form.purchaseDate||!form.department){
                toast({title:"Validation Error",description:"Name, department, branch, vendor, value and date are required.",variant:"destructive"});return;
              }
              createMutation.mutate({...form,capitalisationDate:form.capitalisationDate||form.purchaseDate,purchaseValue:Number(form.purchaseValue)});
            }} disabled={createMutation.isPending} className="rounded-xl">
              {createMutation.isPending?"Submitting…":"Submit Asset Purchase"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
