import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ClipboardList, Search, Plus, Eye, CheckCircle2, XCircle,
  Clock, ArrowUpRight, X, ChevronDown, ChevronUp, AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

const BASE = "/api";
const req = (url: string, opts?: RequestInit) =>
  fetch(`${BASE}${url}`, { headers: { "Content-Type": "application/json" }, ...opts }).then(r => r.json());

const BRANCHES = [
  "Hoora","Muharraq","Juffair","Isa Town",
  "Zallaq","Riffa","Nuwaidrat","Budaiya",
];
const CATEGORIES = [
  "Meat & Poultry","Seafood","Vegetables","Dairy","Dry Goods",
  "Spices","Oils & Sauces","Beverages","Bakery","Packaging",
];
const PRIORITIES = ["Low","Normal","High","Urgent"];
const UNITS = ["kg","g","L","mL","pcs","rolls","boxes","cans","bags"];

type PRStatus = "Draft" | "Pending" | "Approved" | "Rejected" | "Converted";

const STATUS_CFG: Record<PRStatus, { color: string; icon: any; label: string }> = {
  Draft:     { color: "bg-slate-100 text-slate-600 border-slate-200",     icon: Clock,         label: "Draft" },
  Pending:   { color: "bg-amber-100 text-amber-700 border-amber-200",     icon: Clock,         label: "Pending" },
  Approved:  { color: "bg-emerald-100 text-emerald-700 border-emerald-200",icon: CheckCircle2,  label: "Approved" },
  Rejected:  { color: "bg-red-100 text-red-600 border-red-200",           icon: XCircle,       label: "Rejected" },
  Converted: { color: "bg-blue-100 text-blue-700 border-blue-200",        icon: ArrowUpRight,  label: "Converted to PO" },
};

const PRIORITY_CFG: Record<string, string> = {
  Low:    "bg-slate-100 text-slate-500 border-slate-200",
  Normal: "bg-blue-50 text-blue-600 border-blue-200",
  High:   "bg-amber-100 text-amber-700 border-amber-200",
  Urgent: "bg-red-100 text-red-600 border-red-200",
};

// Status flow: what buttons appear for each status
const ACTIONS: Record<PRStatus, { label: string; next: PRStatus; variant: "default"|"outline"|"destructive" }[]> = {
  Draft:     [{ label: "Submit", next: "Pending", variant: "default" }],
  Pending:   [],
  Approved:  [{ label: "Convert to PO", next: "Converted", variant: "default" }],
  Rejected:  [{ label: "Resubmit", next: "Pending", variant: "default" }],
  Converted: [],
};

interface PRLine { item: string; unit: string; qty: number; estimatedCost: number; }
interface PurchaseRequest {
  id: string; no: string; date: string;
  requestedBy: string; branch: string; category: string;
  priority: string; status: PRStatus; notes: string; lines: PRLine[];
  itemCount?: number; estValue?: number;
}

const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

const lineTotal = (lines: PRLine[]) =>
  lines.reduce((s, l) => s + (l.qty ?? 0) * (l.estimatedCost ?? 0), 0);

const EMPTY_FORM = {
  requestedBy: "", branch: BRANCHES[0], category: CATEGORIES[0],
  priority: "Normal", notes: "",
  lines: [{ item: "", unit: UNITS[0], qty: "", estimatedCost: "" }],
};

export default function PurchaseRequests() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [search, setSearch]   = useState("");
  const [viewPR,  setViewPR]  = useState<PurchaseRequest | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const { data: prs = [], isLoading } = useQuery<PurchaseRequest[]>({
    queryKey: ["purchase-requests"],
    queryFn: () => req("/purchase-requests"),
    staleTime: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => req("/purchase-requests", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: (pr) => {
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
      setCreateOpen(false); setForm(EMPTY_FORM);
      toast({ title: "Request Created", description: `${pr.no} saved as Draft.` });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      req(`/purchase-requests/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
      // Update the view dialog if open
      if (viewPR && updated.id === viewPR.id) setViewPR(updated);
      toast({ title: "Status Updated", description: `Request is now ${updated.status}.` });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = prs.filter(pr => {
    if (statusFilter !== "all"   && pr.status   !== statusFilter)   return false;
    if (priorityFilter !== "all" && pr.priority  !== priorityFilter) return false;
    if (search && !pr.no.toLowerCase().includes(search.toLowerCase()) &&
        !pr.requestedBy.toLowerCase().includes(search.toLowerCase()) &&
        !pr.branch.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Summary counts
  const counts = { Draft: 0, Pending: 0, Approved: 0, Rejected: 0, Converted: 0 };
  prs.forEach(pr => { if (counts[pr.status] !== undefined) counts[pr.status]++; });
  const totalEst = prs.reduce((s, pr) => s + lineTotal(pr.lines ?? []), 0);

  function addLine() {
    setForm(p => ({ ...p, lines: [...p.lines, { item: "", unit: UNITS[0], qty: "", estimatedCost: "" }] }));
  }
  function removeLine(i: number) {
    setForm(p => ({ ...p, lines: p.lines.filter((_, idx) => idx !== i) }));
  }
  function updateLine(i: number, key: string, val: string) {
    setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, [key]: val } : l) }));
  }

  function handleCreate() {
    const payload = {
      requestedBy: form.requestedBy, branch: form.branch,
      category: form.category, priority: form.priority, notes: form.notes,
      lines: form.lines.map(l => ({
        item: l.item, unit: l.unit,
        qty: parseFloat(l.qty as any) || 0,
        estimatedCost: parseFloat(l.estimatedCost as any) || 0,
      })),
    };
    createMutation.mutate(payload);
  }

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ClipboardList className="h-6 w-6 text-primary" /> Purchase Requests
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Submit, review and approve purchasing requests across branches
          </p>
        </div>
        <Button onClick={() => { setForm(EMPTY_FORM); setCreateOpen(true); }} className="gap-1.5">
          <Plus className="h-4 w-4" /> New Request
        </Button>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {(["Draft","Pending","Approved","Rejected","Converted"] as PRStatus[]).map(s => {
          const cfg = STATUS_CFG[s];
          const Icon = cfg.icon;
          return (
            <Card key={s}
              className={`p-3 cursor-pointer transition-all hover:shadow-md ${statusFilter === s ? "ring-2 ring-primary" : ""}`}
              onClick={() => setStatusFilter(statusFilter === s ? "all" : s)}
            >
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-muted-foreground" />
                <span className="text-lg font-bold">{counts[s]}</span>
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{cfg.label}</div>
            </Card>
          );
        })}
      </div>

      {/* Total estimate */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>Total estimated value across all requests:</span>
        <span className="font-semibold text-foreground">BHD {totalEst.toFixed(3)}</span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search request / requester / branch…" className="pl-9 h-9"
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-36 text-xs"><SelectValue placeholder="All Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">All Status</SelectItem>
            {Object.keys(STATUS_CFG).map(s => <SelectItem key={s} value={s} className="text-xs">{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="h-9 w-36 text-xs"><SelectValue placeholder="All Priority" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">All Priority</SelectItem>
            {PRIORITIES.map(p => <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>)}
          </SelectContent>
        </Select>
        {(statusFilter !== "all" || priorityFilter !== "all" || search) && (
          <Button variant="ghost" size="sm" className="h-9 gap-1 text-xs"
            onClick={() => { setStatusFilter("all"); setPriorityFilter("all"); setSearch(""); }}>
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>

      {/* Table */}
      <Card className="p-4">
        <DataTable
          data={filtered.map(pr => ({
            ...pr,
            itemCount: (pr.lines ?? []).length,
            estValue: lineTotal(pr.lines ?? []),
          }))}
          loading={isLoading}
          columns={[
            { field: "no", headerName: "Request No", filterable: true, minWidth: 120, cellClass: "font-mono font-semibold text-primary text-xs" },
            { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
            { field: "requestedBy", headerName: "Requested By", filterable: true, minWidth: 140, flex: 1.2, cellClass: "font-medium" },
            { field: "branch", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-xs text-muted-foreground" },
            { field: "category", headerName: "Category", filterable: true, minWidth: 120, cellClass: "text-xs text-muted-foreground" },
            {
              field: "priority",
              headerName: "Priority",
              filterable: true,
              minWidth: 100,
              cellRenderer: ({ value }: { value?: string }) =>
                value ? (
                  <Badge variant="outline" className={`text-[10px] ${PRIORITY_CFG[value] ?? ""}`}>
                    {value === "High" || value === "Urgent" ? <AlertTriangle className="h-2.5 w-2.5 mr-1" /> : null}
                    {value}
                  </Badge>
                ) : null,
            },
            { field: "itemCount", headerName: "Items", dataType: "number", minWidth: 75 },
            { field: "estValue", headerName: "Est. Value", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
            {
              field: "status",
              headerName: "Status",
              filterable: true,
              minWidth: 120,
              cellRenderer: ({ data: pr }: { data?: PurchaseRequest }) => {
                if (!pr) return null;
                const scfg = STATUS_CFG[pr.status];
                const SIcon = scfg.icon;
                return (
                  <Badge variant="outline" className={`text-[10px] gap-1 ${scfg.color}`}>
                    <SIcon className="h-2.5 w-2.5" /> {scfg.label}
                  </Badge>
                );
              },
            },
            {
              colId: "actions",
              headerName: "",
              sortable: false,
              excludeFromExport: true,
              maxWidth: 70,
              headerClass: "ag-right-aligned-header",
              cellRenderer: ({ data: pr }: { data?: PurchaseRequest }) =>
                pr ? (
                  <div className="flex items-center justify-end h-full">
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => setViewPR(pr)} aria-label={`View ${pr.no}`}>
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null,
            },
          ]}
          toolbarLeft={
            filtered.length > 0 ? (
              <span className="text-xs text-muted-foreground">Showing {filtered.length} of {prs.length} requests</span>
            ) : undefined
          }
          exportFilename="purchase_requests"
          emptyMessage="No purchase requests found"
          ariaLabel="Purchase requests"
          onRowClicked={(pr) => setViewPR(pr)}
          getRowId={(row) => String(row.id)}
        />
      </Card>

      {/* View Dialog */}
      {viewPR && (
        <Dialog open onOpenChange={() => setViewPR(null)}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 flex-wrap">
                <ClipboardList className="h-5 w-5" /> {viewPR.no}
                <Badge variant="outline" className={`text-[10px] ml-1 ${STATUS_CFG[viewPR.status].color}`}>
                  {STATUS_CFG[viewPR.status].label}
                </Badge>
                <Badge variant="outline" className={`text-[10px] ${PRIORITY_CFG[viewPR.priority] ?? ""}`}>
                  {viewPR.priority} Priority
                </Badge>
              </DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3 text-sm py-2">
              {[
                ["Date",         fmtDate(viewPR.date)],
                ["Requested By", viewPR.requestedBy],
                ["Branch",       viewPR.branch],
                ["Category",     viewPR.category],
              ].map(([k,v]) => (
                <div key={k}>
                  <span className="text-muted-foreground text-xs">{k}</span>
                  <p className="font-medium">{v}</p>
                </div>
              ))}
              {viewPR.notes && (
                <div className="col-span-2">
                  <span className="text-muted-foreground text-xs">Notes</span>
                  <p className="text-sm mt-0.5">{viewPR.notes}</p>
                </div>
              )}
            </div>
            <DataTable
              data={(viewPR.lines ?? []).map((l, i) => ({
                id: i,
                item: l.item,
                unit: l.unit,
                qty: l.qty ?? 0,
                estimatedCost: l.estimatedCost ?? 0,
                lineTotal: (l.qty ?? 0) * (l.estimatedCost ?? 0),
              }))}
              columns={[
                { field: "item", headerName: "Item", filterable: true, minWidth: 160, flex: 1.5, cellClass: "font-medium" },
                { field: "unit", headerName: "Unit", minWidth: 80 },
                { field: "qty", headerName: "Qty", dataType: "number", decimals: 2, minWidth: 85 },
                { field: "estimatedCost", headerName: "Est. Unit Cost", dataType: "currency", minWidth: 120 },
                { field: "lineTotal", headerName: "Line Total", dataType: "currency", minWidth: 120, cellClass: "font-semibold" },
              ]}
              pinnedBottomRowData={[{ item: "Total Estimate", lineTotal: lineTotal(viewPR.lines ?? []) }]}
              exportFilename={`purchase_request_${viewPR.no}`}
              ariaLabel="Purchase request line items"
              getRowId={(row) => String(row.id)}
            />
            <DialogFooter className="flex-wrap gap-2">
              <Button variant="outline" onClick={() => setViewPR(null)}>Close</Button>
              {(ACTIONS[viewPR.status] ?? []).map(a => (
                <Button key={a.next} variant={a.variant}
                  disabled={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ id: viewPR.id, status: a.next })}>
                  {a.label}
                </Button>
              ))}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Create Dialog */}
      {createOpen && (
        <Dialog open onOpenChange={() => setCreateOpen(false)}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>New Purchase Request</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3 py-2">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Requested By</Label>
                <Input value={form.requestedBy} onChange={e => setForm(p => ({ ...p, requestedBy: e.target.value }))}
                  placeholder="Your name" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Branch</Label>
                <Select value={form.branch} onValueChange={v => setForm(p => ({ ...p, branch: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{BRANCHES.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select value={form.category} onValueChange={v => setForm(p => ({ ...p, category: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Priority</Label>
                <Select value={form.priority} onValueChange={v => setForm(p => ({ ...p, priority: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PRIORITIES.map(pr => <SelectItem key={pr} value={pr}>{pr}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Notes (optional)</Label>
                <Textarea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
                  placeholder="Reason for request, urgency details…" rows={2} />
              </div>
            </div>

            {/* Line items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Items Requested</Label>
                <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={addLine}>
                  <Plus className="h-3 w-3" /> Add Item
                </Button>
              </div>
              <div className="rounded-lg border overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40">
                      {["Item Name","Unit","Qty","Est. Cost (BHD)",""].map(h =>
                        <th key={h} className="px-2 py-2 text-left text-muted-foreground">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {form.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="px-2 py-1.5">
                          <Input className="h-7 text-xs" value={l.item}
                            onChange={e => updateLine(i, "item", e.target.value)} placeholder="e.g. Chicken Breast" />
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <Select value={l.unit} onValueChange={v => updateLine(i, "unit", v)}>
                            <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>{UNITS.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <Input className="h-7 text-xs" type="number" value={l.qty}
                            onChange={e => updateLine(i, "qty", e.target.value)} placeholder="0" />
                        </td>
                        <td className="px-2 py-1.5 w-28">
                          <Input className="h-7 text-xs" type="number" step="0.001" value={l.estimatedCost}
                            onChange={e => updateLine(i, "estimatedCost", e.target.value)} placeholder="0.000" />
                        </td>
                        <td className="px-2 py-1.5">
                          {form.lines.length > 1 && (
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-destructive"
                              onClick={() => removeLine(i)}>
                              <X className="h-3 w-3" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button
                disabled={!form.requestedBy || createMutation.isPending}
                onClick={handleCreate}
              >
                Create Request
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
