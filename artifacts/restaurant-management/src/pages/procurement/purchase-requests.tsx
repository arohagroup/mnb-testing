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
  "Manama Branch","Seef Branch","Riffa Branch","Muharraq Branch",
  "Hoora Branch","Zallaq Branch","Isa Town Branch","Central Kitchen",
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
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Request No","Date","Requested By","Branch","Category","Priority","Items","Est. Value","Status",""].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i}><td colSpan={10} className="px-4 py-3">
                    <div className="h-4 bg-muted animate-pulse rounded" />
                  </td></tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-12 text-center text-muted-foreground">
                  No purchase requests found
                </td></tr>
              ) : filtered.map(pr => {
                const scfg = STATUS_CFG[pr.status];
                const SIcon = scfg.icon;
                const lines = pr.lines ?? [];
                const est = lineTotal(lines);
                const actions = ACTIONS[pr.status] ?? [];
                const isExpanded = expandedId === pr.id;
                return (
                  <React.Fragment key={pr.id}>
                    <tr className="border-b hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono font-semibold text-primary text-xs">{pr.no}</td>
                      <td className="px-4 py-3 text-muted-foreground text-xs whitespace-nowrap">{fmtDate(pr.date)}</td>
                      <td className="px-4 py-3 font-medium">{pr.requestedBy}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{pr.branch}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{pr.category}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={`text-[10px] ${PRIORITY_CFG[pr.priority] ?? ""}`}>
                          {pr.priority === "High" || pr.priority === "Urgent"
                            ? <AlertTriangle className="h-2.5 w-2.5 mr-1" /> : null}
                          {pr.priority}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center">{lines.length}</td>
                      <td className="px-4 py-3 font-semibold text-xs">BHD {est.toFixed(3)}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={`text-[10px] gap-1 ${scfg.color}`}>
                          <SIcon className="h-2.5 w-2.5" /> {scfg.label}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0"
                            onClick={() => setViewPR(pr)}>
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0"
                            onClick={() => setExpandedId(isExpanded ? null : pr.id)}>
                            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="border-b bg-muted/10">
                        <td colSpan={10} className="px-6 py-3">
                          <div className="rounded-lg border overflow-hidden mb-2">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b bg-muted/40">
                                  {["Item","Unit","Qty","Est. Unit Cost","Line Total"].map(h =>
                                    <th key={h} className="px-3 py-2 text-left text-muted-foreground">{h}</th>)}
                                </tr>
                              </thead>
                              <tbody className="divide-y">
                                {lines.map((l, i) => (
                                  <tr key={i} className="hover:bg-muted/10">
                                    <td className="px-3 py-1.5 font-medium">{l.item}</td>
                                    <td className="px-3 py-1.5 text-muted-foreground">{l.unit}</td>
                                    <td className="px-3 py-1.5">{l.qty}</td>
                                    <td className="px-3 py-1.5">BHD {(l.estimatedCost ?? 0).toFixed(3)}</td>
                                    <td className="px-3 py-1.5 font-semibold">BHD {((l.qty ?? 0) * (l.estimatedCost ?? 0)).toFixed(3)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {pr.notes && <p className="text-xs text-muted-foreground mb-2">📝 {pr.notes}</p>}
                          {actions.length > 0 && (
                            <div className="flex gap-2 justify-end">
                              {actions.map(a => (
                                <Button key={a.next} size="sm" variant={a.variant}
                                  className="h-7 text-xs gap-1"
                                  disabled={statusMutation.isPending}
                                  onClick={() => statusMutation.mutate({ id: pr.id, status: a.next })}>
                                  {a.next === "Approved" && <CheckCircle2 className="h-3 w-3" />}
                                  {a.next === "Rejected" && <XCircle className="h-3 w-3" />}
                                  {a.next === "Pending"  && <ArrowUpRight className="h-3 w-3" />}
                                  {a.next === "Converted" && <ArrowUpRight className="h-3 w-3" />}
                                  {a.label}
                                </Button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          {filtered.length > 0 && (
            <div className="px-4 py-2 text-xs text-muted-foreground border-t">
              Showing {filtered.length} of {prs.length} requests
            </div>
          )}
        </div>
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
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/40">
                    {["Item","Unit","Qty","Est. Unit Cost","Line Total"].map(h =>
                      <th key={h} className="px-3 py-2 text-left text-muted-foreground">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(viewPR.lines ?? []).map((l, i) => (
                    <tr key={i} className="hover:bg-muted/10">
                      <td className="px-3 py-2 font-medium">{l.item}</td>
                      <td className="px-3 py-2">{l.unit}</td>
                      <td className="px-3 py-2">{l.qty}</td>
                      <td className="px-3 py-2">BHD {(l.estimatedCost ?? 0).toFixed(3)}</td>
                      <td className="px-3 py-2 font-semibold">BHD {((l.qty ?? 0) * (l.estimatedCost ?? 0)).toFixed(3)}</td>
                    </tr>
                  ))}
                  <tr className="border-t bg-muted/20">
                    <td colSpan={4} className="px-3 py-2 text-right font-semibold">Total Estimate</td>
                    <td className="px-3 py-2 font-bold">BHD {lineTotal(viewPR.lines ?? []).toFixed(3)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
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
