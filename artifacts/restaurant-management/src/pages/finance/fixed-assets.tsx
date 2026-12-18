import { useState } from "react";
import { Search, Plus, History, Wrench, PackageX, Eye, Edit2, Monitor, ThermometerSnowflake, Armchair, CheckCircle2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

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

const CAT_ICON = (cat: string) => {
  if (["Laptop","POS Machine","Security Equipment"].includes(cat)) return Monitor;
  if (["Refrigerator","Freezer"].includes(cat)) return ThermometerSnowflake;
  if (cat === "Furniture") return Armchair;
  return Wrench;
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
  const [form, setForm] = useState({ name:"", category:"Laptop", vendor:"", branch:"", purchaseDate:"", purchaseValue:"", warrantyExpiry:"", assignedTo:"" });
  const [statusNote, setStatusNote] = useState("");

  const { data: raw, isLoading, isError } = useQuery({ queryKey: ["fixed-assets"], queryFn: api.fixedAssets.list });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const assets: any[] = Array.isArray(raw) ? raw : [];

  const createMutation = useMutation({
    mutationFn: api.fixedAssets.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["fixed-assets"] }); toast({ title: "Asset Submitted", description: "The purchase is awaiting approval." }); setCreateOpen(false); setForm({ name:"", category:"Laptop", vendor:"", branch:"", purchaseDate:"", purchaseValue:"", warrantyExpiry:"", assignedTo:"" }); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, data }:{ id:string; data:any }) => api.fixedAssets.updateStatus(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["fixed-assets"] }); toast({ title: "Status Updated" }); setStatusDialog(null); setStatusNote(""); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = assets.filter(a => {
    const q = search.toLowerCase();
    const matchQ = (a.code||"").toLowerCase().includes(q)||(a.name||"").toLowerCase().includes(q)||(a.branch||"").toLowerCase().includes(q);
    return matchQ && (!catFilter||a.category===catFilter) && (!statusFilter||a.status===statusFilter);
  });

  const totalValue = assets.reduce((s,a)=>s+Number(a.purchaseValue ?? a.purchase_value ?? 0),0);
  const getHistory = (a:any): any[] => Array.isArray(a.history) ? a.history : (a.history ? JSON.parse(a.history) : []);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Fixed Assets</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Asset register with depreciation and lifecycle tracking</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search assets…" className="pl-9 rounded-xl"/>
          </div>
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

      <div className="flex flex-wrap gap-3">
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={catFilter} onChange={e=>setCatFilter(e.target.value)}>
          <option value="">All Categories</option>
          {CATEGORIES.map(c=><option key={c}>{c}</option>)}
        </select>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {STATUSES.map(s=><option key={s}>{s}</option>)}
        </select>
        {(catFilter||statusFilter) && <button onClick={()=>{setCatFilter("");setStatusFilter("");}} className="text-sm text-muted-foreground underline">Clear</button>}
        <span className="text-sm text-muted-foreground ml-auto">{filtered.length} assets</span>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading assets…</div>
      ) : isError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load fixed assets. Please try again.
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.length===0 ? (
            <div className="col-span-3 text-center py-12 text-muted-foreground">No assets found</div>
          ) : filtered.map((a:any) => {
            const Icon = CAT_ICON(a.category);
            const history = getHistory(a);
            return (
              <Card key={a.id} data-testid={`card-fixed-asset-${a.id}`} className="flex h-full flex-col rounded-2xl border p-5 transition-shadow hover:shadow-md">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                      <Icon className="w-5 h-5 text-muted-foreground"/>
                    </div>
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted-foreground">{a.code}</p>
                      <p className="break-words text-sm font-semibold">{a.name}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className={`shrink-0 text-xs ${STATUS_COLORS[a.status]||""}`}>{a.status}</Badge>
                </div>
                <Badge variant="outline" className={`mb-3 w-fit text-[10px] ${APPROVAL_COLORS[a.approvalStatus] ?? ""}`}>
                  Purchase: {a.approvalStatus ?? "Approved"}
                </Badge>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">Category</span>
                    <span className="min-w-0 break-words text-right">{a.category}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">Branch</span>
                    <span className="min-w-0 break-words text-right">{a.branch}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">Vendor</span>
                    <span className="max-w-[65%] min-w-0 break-words text-right">{a.vendor}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">Purchase Date</span>
                    <span className="min-w-0 break-words text-right">{a.purchaseDate ?? a.purchase_date}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3 font-semibold">
                    <span className="shrink-0 text-muted-foreground">Value</span>
                    <span className="min-w-0 text-right">{fmtBHD(Number(a.purchaseValue ?? a.purchase_value ?? 0))}</span>
                  </div>
                  {(a.warrantyExpiry ?? a.warranty_expiry) && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-muted-foreground">Warranty</span>
                      <span className="min-w-0 break-words text-right text-xs">{a.warrantyExpiry ?? a.warranty_expiry}</span>
                    </div>
                  )}
                  {(a.assignedTo ?? a.assigned_to) && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-muted-foreground">Assigned To</span>
                      <span className="min-w-0 break-words text-right text-xs">{a.assignedTo ?? a.assigned_to}</span>
                    </div>
                  )}
                </div>
                <div className="mt-auto grid grid-cols-2 gap-2 border-t pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid={`button-fixed-asset-history-${a.id}`}
                    onClick={()=>setViewAsset(a)}
                    className={`h-9 w-full min-w-0 justify-center rounded-lg text-xs ${a.status === "Disposed" ? "col-span-2" : ""}`}
                  >
                    <History className="w-3.5 h-3.5"/>History ({history.length})
                  </Button>
                  {a.status === "Active" && (
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid={`button-fixed-asset-maintenance-${a.id}`}
                      onClick={()=>setStatusDialog({asset:a,status:"Under Maintenance"})}
                      className="h-9 w-full min-w-0 justify-center gap-1 rounded-lg text-xs text-amber-600"
                    >
                      <Wrench className="w-3.5 h-3.5"/>Maintenance
                    </Button>
                  )}
                  {a.status !== "Disposed" && (
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid={`button-fixed-asset-dispose-${a.id}`}
                      aria-label={`Dispose ${a.name}`}
                      onClick={()=>setStatusDialog({asset:a,status:"Disposed"})}
                      className="h-9 w-full min-w-0 justify-center gap-1 rounded-lg text-xs text-destructive"
                    >
                      <PackageX className="w-3.5 h-3.5"/>Dispose
                    </Button>
                  )}
                  {a.status === "Under Maintenance" && (
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid={`button-fixed-asset-activate-${a.id}`}
                      onClick={()=>statusMutation.mutate({id:a.id,data:{status:"Active",note:"Returned to active after maintenance"}})}
                      className="h-9 w-full min-w-0 justify-center gap-1 rounded-lg text-xs text-emerald-600"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5"/>Activate
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {isError && raw !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh fixed assets. Showing the last loaded data.</p>
      )}

      {/* History / detail dialog */}
      <Dialog open={!!viewAsset} onOpenChange={o=>!o&&setViewAsset(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewAsset?.code} — {viewAsset?.name}</DialogTitle>
            <DialogDescription>Asset history and lifecycle events</DialogDescription>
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
                {CATEGORIES.map(c=><option key={c}>{c}</option>)}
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
              <Label>Warranty Expiry</Label>
              <Input type="date" value={form.warrantyExpiry} onChange={e=>setForm(f=>({...f,warrantyExpiry:e.target.value}))} className="rounded-xl"/>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Assigned To</Label>
              <Input value={form.assignedTo} onChange={e=>setForm(f=>({...f,assignedTo:e.target.value}))} placeholder="Person or department" className="rounded-xl"/>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={()=>{
              if(!form.name||!form.branch||!form.vendor||!form.purchaseValue||!form.purchaseDate){
                toast({title:"Validation Error",description:"Name, branch, vendor, value and date are required.",variant:"destructive"});return;
              }
              createMutation.mutate({...form,purchaseValue:Number(form.purchaseValue)});
            }} disabled={createMutation.isPending} className="rounded-xl">
              {createMutation.isPending?"Submitting…":"Submit Asset Purchase"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
