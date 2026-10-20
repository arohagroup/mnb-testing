import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import React from "react";
import {
  Warehouse, Search, Plus, Eye, CheckCircle2, Clock,
  FileText, X, ChevronDown, ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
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
const VENDORS = [
  "Al-Mawashi Livestock Co.","Gulf Fresh Produce LLC","Arabian Sea Fisheries",
  "Bahrain Dairy Company","International Spice Traders","Gulf Packaging Solutions",
  "Al Waha Beverages","National Bakery Supplies",
];
const UNITS = ["kg","g","L","mL","pcs","rolls","boxes","cans","bags"];

type GRNStatus = "Draft" | "Verified" | "Posted";
const STATUS_CFG: Record<GRNStatus, string> = {
  Draft:    "bg-slate-100 text-slate-600 border-slate-200",
  Verified: "bg-blue-100 text-blue-700 border-blue-200",
  Posted:   "bg-emerald-100 text-emerald-700 border-emerald-200",
};
const STATUS_NEXT: Record<GRNStatus, GRNStatus | null> = {
  Draft: "Verified", Verified: "Posted", Posted: null,
};

interface GRNLine { item: string; unit: string; orderedQty: number; receivedQty: number; unitCost: number; }
interface GRN {
  id: number; no: string; date: string; po_ref: string;
  vendor: string; branch: string; status: GRNStatus;
  lines: GRNLine[]; remarks: string;
}

const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

const EMPTY_FORM = {
  date: "", vendor: VENDORS[0], branch: BRANCHES[0], poRef: "", remarks: "",
  lines: [{ item: "", unit: UNITS[0], orderedQty: "", receivedQty: "", unitCost: "" }],
};

export default function WarehouseManagement() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [statusFilter, setStatusFilter] = useState("all");
  const [search,       setSearch]       = useState("");
  const [viewGRN,      setViewGRN]      = useState<GRN | null>(null);
  const [createOpen,   setCreateOpen]   = useState(false);
  const [form,         setForm]         = useState(EMPTY_FORM);
  const [expandedId,   setExpandedId]   = useState<number | null>(null);

  const { data: grns = [], isLoading } = useQuery<GRN[]>({
    queryKey: ["grns"],
    queryFn: () => req("/goods-receiving"),
    staleTime: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => req("/goods-receiving", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: (g) => {
      qc.invalidateQueries({ queryKey: ["grns"] });
      setCreateOpen(false); setForm(EMPTY_FORM);
      toast({ title: "GRN Created", description: `${g.no} saved as Draft.` });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      req(`/goods-receiving/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["grns"] });
      setViewGRN(null);
      toast({ title: "Status Updated" });
    },
  });

  const filtered = grns.filter(g => {
    if (statusFilter !== "all" && g.status !== statusFilter) return false;
    if (search && !g.no.toLowerCase().includes(search.toLowerCase()) &&
        !g.vendor.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const totalLines = grns.reduce((s, g) => s + (g.lines?.length ?? 0), 0);
  const totalValue = grns.reduce((s, g) =>
    s + (g.lines ?? []).reduce((ls, l) => ls + l.receivedQty * (l.unitCost ?? 0), 0), 0);

  function addLine() {
    setForm(p => ({ ...p, lines: [...p.lines, { item: "", unit: UNITS[0], orderedQty: "", receivedQty: "", unitCost: "" }] }));
  }
  function removeLine(i: number) {
    setForm(p => ({ ...p, lines: p.lines.filter((_, idx) => idx !== i) }));
  }
  function updateLine(i: number, key: string, val: string) {
    setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, [key]: val } : l) }));
  }

  function handleCreate() {
    const payload = {
      date: form.date, vendor: form.vendor, branch: form.branch,
      po_ref: form.poRef, remarks: form.remarks,
      lines: form.lines.map(l => ({
        item: l.item, unit: l.unit,
        orderedQty: parseFloat(l.orderedQty) || 0,
        receivedQty: parseFloat(l.receivedQty) || 0,
        unitCost: parseFloat(l.unitCost) || 0,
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
            <Warehouse className="h-6 w-6 text-primary" /> Warehouse Management
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Goods Receiving Notes — track all incoming stock deliveries
          </p>
        </div>
        <Button onClick={() => { setForm(EMPTY_FORM); setCreateOpen(true); }} className="gap-1.5">
          <Plus className="h-4 w-4" /> New GRN
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total GRNs",   value: grns.length,                                    color: "text-primary" },
          { label: "Draft",        value: grns.filter(g => g.status === "Draft").length,   color: "text-slate-600" },
          { label: "Verified",     value: grns.filter(g => g.status === "Verified").length,color: "text-blue-600" },
          { label: "Total Value",  value: `BHD ${totalValue.toFixed(3)}`,                  color: "text-emerald-600" },
        ].map(s => (
          <Card key={s.label} className="p-4">
            <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
            <div className="text-xs text-muted-foreground mt-0.5">{s.label}</div>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative w-full sm:flex-1 sm:min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search GRN / vendor…" className="pl-9 h-9" value={search}
            onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-36 text-xs"><SelectValue placeholder="All Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">All Status</SelectItem>
            {(["Draft","Verified","Posted"] as GRNStatus[]).map(s =>
              <SelectItem key={s} value={s} className="text-xs">{s}</SelectItem>)}
          </SelectContent>
        </Select>
        {(statusFilter !== "all" || search) && (
          <Button variant="ghost" size="sm" className="h-9 gap-1 text-xs"
            onClick={() => { setStatusFilter("all"); setSearch(""); }}>
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>

      {/* GRN List */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/30">
                {["GRN No","Date","Vendor","Branch","Lines","Value","Status",""].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i}><td colSpan={8} className="px-4 py-3">
                    <div className="h-4 bg-muted animate-pulse rounded w-full" />
                  </td></tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                  No receiving notes found
                </td></tr>
              ) : filtered.map(grn => {
                const lines = grn.lines ?? [];
                const val = lines.reduce((s, l) => s + l.receivedQty * (l.unitCost ?? 0), 0);
                const next = STATUS_NEXT[grn.status];
                return (
                  <React.Fragment key={grn.id}>
                    <tr className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono font-semibold text-primary">{grn.no}</td>
                      <td className="px-4 py-3 text-muted-foreground">{fmtDate(grn.date)}</td>
                      <td className="px-4 py-3">{grn.vendor}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{grn.branch}</td>
                      <td className="px-4 py-3">{lines.length}</td>
                      <td className="px-4 py-3 font-semibold">BHD {val.toFixed(3)}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={`text-[10px] ${STATUS_CFG[grn.status]}`}>
                          {grn.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0"
                            onClick={() => setViewGRN(grn)}>
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0"
                            onClick={() => setExpandedId(expandedId === grn.id ? null : grn.id)}>
                            {expandedId === grn.id
                              ? <ChevronUp className="h-3.5 w-3.5" />
                              : <ChevronDown className="h-3.5 w-3.5" />}
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {expandedId === grn.id && (
                      <tr key={`exp-${grn.id}`}>
                        <td colSpan={8} className="px-6 pb-3">
                          <div className="rounded-lg border bg-muted/20 overflow-hidden">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b bg-muted/40">
                                  {["Item","Unit","Ordered","Received","Unit Cost","Line Value"].map(h =>
                                    <th key={h} className="px-3 py-2 text-left text-muted-foreground">{h}</th>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y">
                                {lines.map((l, li) => (
                                  <tr key={li}>
                                    <td className="px-3 py-1.5 font-medium">{l.item}</td>
                                    <td className="px-3 py-1.5 text-muted-foreground">{l.unit}</td>
                                    <td className="px-3 py-1.5">{l.orderedQty}</td>
                                    <td className={`px-3 py-1.5 font-semibold ${l.receivedQty < l.orderedQty ? "text-amber-600" : ""}`}>
                                      {l.receivedQty}
                                    </td>
                                    <td className="px-3 py-1.5">BHD {(l.unitCost ?? 0).toFixed(3)}</td>
                                    <td className="px-3 py-1.5">BHD {(l.receivedQty * (l.unitCost ?? 0)).toFixed(3)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {grn.remarks && (
                            <p className="text-xs text-muted-foreground mt-2 px-1">📝 {grn.remarks}</p>
                          )}
                          {next && (
                            <div className="mt-2 flex justify-end">
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                                disabled={statusMutation.isPending}
                                onClick={() => statusMutation.mutate({ id: grn.id, status: next })}>
                                <CheckCircle2 className="h-3 w-3" /> Mark {next}
                              </Button>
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
        </div>
      </Card>

      {/* View GRN Dialog */}
      {viewGRN && (
        <Dialog open onOpenChange={() => setViewGRN(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" /> {viewGRN.no}
                <Badge variant="outline" className={`text-[10px] ml-1 ${STATUS_CFG[viewGRN.status]}`}>
                  {viewGRN.status}
                </Badge>
              </DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3 text-sm py-2">
              {[
                ["Date", fmtDate(viewGRN.date)],
                ["Vendor", viewGRN.vendor],
                ["Branch", viewGRN.branch],
                ["PO Reference", viewGRN.po_ref || "—"],
              ].map(([k,v]) => (
                <div key={k}>
                  <span className="text-muted-foreground text-xs">{k}</span>
                  <p className="font-medium">{v}</p>
                </div>
              ))}
            </div>
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/40">
                    {["Item","Unit","Ordered","Received","Unit Cost","Value"].map(h =>
                      <th key={h} className="px-3 py-2 text-left text-muted-foreground">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(viewGRN.lines ?? []).map((l, i) => (
                    <tr key={i} className="hover:bg-muted/10">
                      <td className="px-3 py-2 font-medium">{l.item}</td>
                      <td className="px-3 py-2">{l.unit}</td>
                      <td className="px-3 py-2">{l.orderedQty}</td>
                      <td className={`px-3 py-2 font-semibold ${l.receivedQty < l.orderedQty ? "text-amber-600" : "text-emerald-600"}`}>
                        {l.receivedQty}
                      </td>
                      <td className="px-3 py-2">BHD {(l.unitCost ?? 0).toFixed(3)}</td>
                      <td className="px-3 py-2">BHD {(l.receivedQty * (l.unitCost ?? 0)).toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {viewGRN.remarks && <p className="text-xs text-muted-foreground">📝 {viewGRN.remarks}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setViewGRN(null)}>Close</Button>
              {STATUS_NEXT[viewGRN.status] && (
                <Button disabled={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ id: viewGRN.id, status: STATUS_NEXT[viewGRN.status]! })}>
                  <CheckCircle2 className="h-4 w-4 mr-1" /> Mark {STATUS_NEXT[viewGRN.status]}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Create GRN Dialog */}
      {createOpen && (
        <Dialog open onOpenChange={() => setCreateOpen(false)}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>New Goods Receiving Note</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3 py-2">
              <div className="space-y-1">
                <Label className="text-xs">Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">PO Reference</Label>
                <Input value={form.poRef} onChange={e => setForm(p => ({ ...p, poRef: e.target.value }))} placeholder="PO-2026-XXX" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Vendor</Label>
                <Select value={form.vendor} onValueChange={v => setForm(p => ({ ...p, vendor: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{VENDORS.map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Branch</Label>
                <Select value={form.branch} onValueChange={v => setForm(p => ({ ...p, branch: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{BRANCHES.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Remarks</Label>
                <Input value={form.remarks} onChange={e => setForm(p => ({ ...p, remarks: e.target.value }))} placeholder="Optional notes" />
              </div>
            </div>

            {/* Lines */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Line Items</Label>
                <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={addLine}>
                  <Plus className="h-3 w-3" /> Add Line
                </Button>
              </div>
              <div className="rounded-lg border overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40">
                      {["Item","Unit","Ordered","Received","Unit Cost",""].map(h =>
                        <th key={h} className="px-2 py-2 text-left text-muted-foreground">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {form.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="px-2 py-1.5">
                          <Input className="h-7 text-xs" value={l.item}
                            onChange={e => updateLine(i, "item", e.target.value)} placeholder="Item name" />
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <Select value={l.unit} onValueChange={v => updateLine(i, "unit", v)}>
                            <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>{UNITS.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <Input className="h-7 text-xs" type="number" value={l.orderedQty}
                            onChange={e => updateLine(i, "orderedQty", e.target.value)} placeholder="0" />
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <Input className="h-7 text-xs" type="number" value={l.receivedQty}
                            onChange={e => updateLine(i, "receivedQty", e.target.value)} placeholder="0" />
                        </td>
                        <td className="px-2 py-1.5 w-24">
                          <Input className="h-7 text-xs" type="number" step="0.001" value={l.unitCost}
                            onChange={e => updateLine(i, "unitCost", e.target.value)} placeholder="0.000" />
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
              <Button disabled={!form.date || !form.vendor || createMutation.isPending} onClick={handleCreate}>
                Create GRN
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
