import { useState, useEffect } from "react";
import { Search, CheckCircle, XCircle, Undo2, FileText, ExternalLink } from "lucide-react";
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
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/api";

type ApprovalType = "Purchase Request" | "Purchase Order" | "Expense" | "Leave Request" | "Stock Adjustment" | "Wastage" | "Vendor Creation" | "Asset Purchase" | "Journal Entry" | "Petty Cash Voucher" | "Employee Change" | "Opening Balance" | "Opening Balance Settlement";
type ApprovalStatus = "Pending" | "Approved" | "Rejected" | "Returned";

interface ApprovalRequest {
  id: string;
  type: ApprovalType;
  submittedBy: string;
  date: string;
  amount: number | null;
  description: string;
  status: ApprovalStatus;
  comment?: string;
  sourceNo?: string | null;
  sourcePath?: string | null;
  decidedBy?: string | null;
  supplierName?: string | null;
}

const STATUS_COLORS: Record<ApprovalStatus, string> = {
  Approved: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
  Pending: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  Rejected: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
  Returned: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400",
};

const TYPE_COLORS: Record<ApprovalType, string> = {
  "Purchase Request": "bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-400",
  "Purchase Order": "bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-900/30 dark:text-violet-400",
  "Expense": "bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400",
  "Leave Request": "bg-pink-100 text-pink-700 border-pink-200 dark:bg-pink-900/30 dark:text-pink-400",
  "Stock Adjustment": "bg-cyan-100 text-cyan-700 border-cyan-200 dark:bg-cyan-900/30 dark:text-cyan-400",
  "Wastage": "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
  "Vendor Creation": "bg-teal-100 text-teal-700 border-teal-200 dark:bg-teal-900/30 dark:text-teal-400",
  "Asset Purchase": "bg-fuchsia-100 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-900/30 dark:text-fuchsia-400",
  "Journal Entry": "bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-400",
  "Petty Cash Voucher": "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  "Employee Change": "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400",
  "Opening Balance": "bg-lime-100 text-lime-800 border-lime-200 dark:bg-lime-900/30 dark:text-lime-400",
  "Opening Balance Settlement": "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
};

const ALL_TYPES: ApprovalType[] = ["Purchase Request", "Purchase Order", "Expense", "Leave Request", "Stock Adjustment", "Wastage", "Vendor Creation", "Asset Purchase", "Journal Entry", "Petty Cash Voucher", "Employee Change", "Opening Balance", "Opening Balance Settlement"];

export default function Approvals() {
  const { toast } = useToast();
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ApprovalStatus | null>(null);
  const [typeFilter, setTypeFilter] = useState<ApprovalType | null>(null);
  const [selected, setSelected] = useState<ApprovalRequest | null>(null);
  const [actionDialog, setActionDialog] = useState<{ open: boolean; type: "Approve" | "Reject" | "Return"; request: ApprovalRequest | null }>({ open: false, type: "Approve", request: null });
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.approvals.list()
      .then(data => setApprovals(data))
      .catch(err => toast({ title: "Error loading approvals", description: err.message, variant: "destructive" }))
      .finally(() => setLoading(false));
  }, []);

  const filtered = approvals.filter(req => {
    const matchSearch =
      req.id.toLowerCase().includes(search.toLowerCase()) ||
      req.submittedBy.toLowerCase().includes(search.toLowerCase()) ||
      (req.supplierName ?? "").toLowerCase().includes(search.toLowerCase()) ||
      req.description.toLowerCase().includes(search.toLowerCase());
    const matchStatus = !statusFilter || req.status === statusFilter;
    const matchType = !typeFilter || req.type === typeFilter;
    return matchSearch && matchStatus && matchType;
  });

  const totals = {
    pending:  approvals.filter(i => i.status === "Pending").length,
    approved: approvals.filter(i => i.status === "Approved").length,
    rejected: approvals.filter(i => i.status === "Rejected").length,
    returned: approvals.filter(i => i.status === "Returned").length,
  };

  const handleAction = async () => {
    if (!actionDialog.request) return;
    const newStatus = actionDialog.type === "Approve" ? "Approved" : actionDialog.type === "Reject" ? "Rejected" : "Returned";
    setSaving(true);
    try {
      const updated = await api.approvals.updateStatus(actionDialog.request.id, newStatus, comment);
      setApprovals(prev => prev.map(a => a.id === updated.id ? updated : a));
      if (selected?.id === updated.id) setSelected(updated);
      toast({ title: `Request ${actionDialog.type}d`, description: `${actionDialog.request.id} has been marked as ${newStatus}.` });
      setActionDialog({ open: false, type: "Approve", request: null });
      setComment("");
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleResubmit = async (request: ApprovalRequest) => {
    setSaving(true);
    try {
      const updated = await api.approvals.resubmit(request.id);
      setApprovals(prev => prev.map(a => a.id === updated.id ? updated : a));
      setSelected(updated);
      toast({ title: "Request Resubmitted", description: `${request.sourceNo || request.id} is pending approval again.` });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-8 flex items-center justify-center"><div className="text-muted-foreground text-sm">Loading approvals…</div></div>;
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Approval Workflow</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Centralized inbox for multi-module approvals</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by ID, name, or description..." className="pl-9 w-full rounded-xl" />
          </div>
          <select value={typeFilter || ""} onChange={e => setTypeFilter(e.target.value ? e.target.value as ApprovalType : null)} className="rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring min-w-[160px]">
            <option value="">All Types</option>
            {ALL_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <Card onClick={() => setStatusFilter(null)} className={`rounded-2xl border p-4 cursor-pointer transition-all select-none bg-muted/30 border-border/60 ${!statusFilter ? "ring-2 ring-primary scale-[1.02]" : "hover:scale-[1.01] hover:shadow-md"}`}>
          <p className="text-sm font-medium text-muted-foreground">All Requests</p>
          <p className="text-2xl font-bold mt-1 text-foreground">{approvals.length}</p>
        </Card>
        {([
          { label: "Pending" as ApprovalStatus, amount: totals.pending, color: "text-amber-600", bg: "bg-amber-50 dark:bg-amber-900/20 border-amber-200/60 dark:border-amber-800/40", ring: "ring-2 ring-amber-400" },
          { label: "Approved" as ApprovalStatus, amount: totals.approved, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60 dark:border-emerald-800/40", ring: "ring-2 ring-emerald-400" },
          { label: "Returned" as ApprovalStatus, amount: totals.returned, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-900/20 border-blue-200/60 dark:border-blue-800/40", ring: "ring-2 ring-blue-400" },
          { label: "Rejected" as ApprovalStatus, amount: totals.rejected, color: "text-red-600", bg: "bg-red-50 dark:bg-red-900/20 border-red-200/60 dark:border-red-800/40", ring: "ring-2 ring-red-400" },
        ] as const).map(s => (
          <Card key={s.label} onClick={() => setStatusFilter(f => f === s.label ? null : s.label)} className={`rounded-2xl border p-4 cursor-pointer transition-all select-none ${s.bg} ${statusFilter === s.label ? s.ring + " scale-[1.02]" : "hover:scale-[1.01] hover:shadow-md"}`}>
            <p className="text-sm font-medium text-muted-foreground">{s.label}</p>
            <p className={`text-2xl font-bold mt-1 ${s.color}`}>{s.amount}</p>
          </Card>
        ))}
      </div>

      <Card className="hidden md:block rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="grid grid-cols-[1fr_1.5fr_1.5fr_1fr_minmax(8.5rem,1fr)_2fr_5rem_9rem] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Request ID</span><span>Type</span><span>Submitted By</span><span>Date</span><span>Amount</span><span>Summary</span><span className="text-right">Status</span><span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
            <FileText className="w-12 h-12 opacity-20" />
            <p className="text-sm">{search ? "No requests match your search" : "No pending approvals"}</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(req => (
              <div key={req.id} onClick={() => setSelected(req)} className="grid grid-cols-[1fr_1.5fr_1.5fr_1fr_minmax(8.5rem,1fr)_2fr_5rem_9rem] gap-4 px-6 py-4 items-center hover:bg-muted/30 transition-colors cursor-pointer">
                <span className="font-semibold text-primary text-sm">{req.id}</span>
                <span><Badge variant="outline" className={`text-[10px] uppercase font-bold tracking-wider border ${TYPE_COLORS[req.type]}`}>{req.type}</Badge></span>
                <span className="text-sm font-medium text-foreground truncate">{req.submittedBy}</span>
                <span className="text-sm text-muted-foreground">{req.date}</span>
                <span className="text-left text-sm font-semibold tabular-nums text-foreground whitespace-nowrap">{req.amount !== null ? `BHD ${req.amount.toFixed(3)}` : <span className="text-muted-foreground font-normal">-</span>}</span>
                <span className="min-w-0">
                  {req.type === "Vendor Creation" && req.supplierName && (
                    <span className="block text-sm font-semibold break-words">{req.supplierName}</span>
                  )}
                  <span className="block text-sm text-muted-foreground truncate" title={req.description}>{req.description}</span>
                </span>
                <span className="text-right"><Badge variant="outline" className={`text-xs font-semibold border ${STATUS_COLORS[req.status]}`}>{req.status}</Badge></span>
                <span className="flex items-center justify-end gap-1" onClick={e => e.stopPropagation()}>
                  {req.type === "Employee Change" ? (
                    <a href={req.sourcePath ?? "/hr/employees"} onClick={event => event.stopPropagation()} className="text-xs font-medium text-primary hover:underline">Review in HR</a>
                  ) : req.status === "Pending" ? (
                    <>
                      <Button
                        size="sm"
                        className="h-7 rounded-lg bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700"
                        onClick={() => setActionDialog({ open: true, type: "Approve", request: req })}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-lg border-red-200 px-2 text-[11px] text-red-600 hover:bg-red-50"
                        onClick={() => setActionDialog({ open: true, type: "Reject", request: req })}
                      >
                        Reject
                      </Button>
                    </>
                  ) : <span className="text-xs text-muted-foreground">—</span>}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="md:hidden space-y-3">
        {filtered.map(req => (
          <Card key={req.id} onClick={() => setSelected(req)} className="rounded-2xl border-border/50 shadow-sm px-4 py-3 cursor-pointer active:bg-muted/40 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <p className="font-semibold text-primary text-sm">{req.id}</p>
                  <Badge variant="outline" className={`text-[9px] uppercase font-bold tracking-wider px-1.5 py-0 border ${TYPE_COLORS[req.type]}`}>{req.type}</Badge>
                </div>
                <p className="text-sm font-medium text-foreground truncate">{req.submittedBy}</p>
              </div>
              <Badge variant="outline" className={`text-[10px] font-semibold border shrink-0 ${STATUS_COLORS[req.status]}`}>{req.status}</Badge>
            </div>
            {req.type === "Vendor Creation" && req.supplierName && (
              <p className="text-sm font-semibold break-words mb-1">{req.supplierName}</p>
            )}
            <p className="text-xs text-muted-foreground line-clamp-2 mb-2">{req.description}</p>
            <div className="flex justify-between items-center text-xs pt-2 border-t border-border/50">
              <span className="text-muted-foreground">{req.date}</span>
              <span className="font-bold text-foreground">{req.amount !== null ? `BHD ${req.amount.toFixed(3)}` : "-"}</span>
            </div>
            {req.type === "Employee Change" && req.status === "Pending" ? (
              <a href={req.sourcePath ?? "/hr/employees"} className="mt-2 block text-center text-xs font-medium text-primary hover:underline" onClick={event => event.stopPropagation()}>Review this change in HR</a>
            ) : req.status === "Pending" && (
              <div className="flex gap-2 pt-2" onClick={e => e.stopPropagation()}>
                <Button size="sm" className="h-8 flex-1 rounded-lg bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                  onClick={() => setActionDialog({ open: true, type: "Approve", request: req })}>
                  Approve
                </Button>
                <Button size="sm" variant="outline" className="h-8 flex-1 rounded-lg border-red-200 text-xs text-red-600 hover:bg-red-50"
                  onClick={() => setActionDialog({ open: true, type: "Reject", request: req })}>
                  Reject
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>

      {/* Details & Actions Dialog */}
      <Dialog open={!!selected} onOpenChange={v => !v && setSelected(null)}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between mr-4">
              <span>{selected?.id}</span>
              <Badge variant="outline" className={`text-xs font-semibold border ${selected ? STATUS_COLORS[selected.status] : ""}`}>{selected?.status}</Badge>
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-5 py-2">
              <div className="grid grid-cols-2 gap-y-4 gap-x-3 text-sm bg-muted/30 p-4 rounded-xl border border-border/50">
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground mb-1 uppercase font-bold tracking-wider">Request Type</p>
                  <Badge variant="outline" className={`text-xs font-semibold border ${TYPE_COLORS[selected.type]}`}>{selected.type}</Badge>
                </div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Submitted By</p><p className="font-medium text-base">{selected.submittedBy}</p></div>
                <div><p className="text-xs text-muted-foreground mb-0.5">Date Submitted</p><p className="font-medium text-base">{selected.date}</p></div>
                {selected.type === "Vendor Creation" && (
                  <div className="col-span-2">
                    <p className="text-xs text-muted-foreground mb-0.5">Supplier Name</p>
                    <p className="font-semibold text-base break-words">
                      {selected.supplierName || "Supplier not linked or no longer available"}
                    </p>
                  </div>
                )}
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground mb-0.5">Summary / Description</p>
                  <p className="font-medium">{selected.description}</p>
                </div>
                {selected.amount !== null && (
                  <div className="col-span-2 pt-2 border-t border-border/50">
                    <p className="text-xs text-muted-foreground mb-0.5">Amount</p>
                    <p className="text-2xl font-bold text-primary">BHD {selected.amount.toFixed(3)}</p>
                  </div>
                )}
                {selected.sourcePath && (
                  <div className="col-span-2 pt-2 border-t border-border/50">
                    <a href={selected.sourcePath} className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
                      <ExternalLink className="h-4 w-4" />
                      Open {selected.sourceNo || "source record"}
                    </a>
                  </div>
                )}
                {selected.decidedBy && (
                  <div className="col-span-2 text-xs text-muted-foreground">Decision by {selected.decidedBy}</div>
                )}
              </div>
              {selected.status === "Pending" && selected.type !== "Employee Change" && (
                <div className="border-t border-border pt-4 space-y-3">
                  <Label className="text-sm font-semibold">Take Action</Label>
                  <div className="grid grid-cols-3 gap-2">
                    <Button variant="outline" className="rounded-xl border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-emerald-900/20" onClick={() => setActionDialog({ open: true, type: "Approve", request: selected })}>
                      <CheckCircle className="w-4 h-4 mr-2" /> Approve
                    </Button>
                    <Button variant="outline" className="rounded-xl border-blue-200 text-blue-700 hover:bg-blue-50 hover:text-blue-800 dark:hover:bg-blue-900/20" onClick={() => setActionDialog({ open: true, type: "Return", request: selected })}>
                      <Undo2 className="w-4 h-4 mr-2" /> Return
                    </Button>
                    <Button variant="outline" className="rounded-xl border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:hover:bg-red-900/20" onClick={() => setActionDialog({ open: true, type: "Reject", request: selected })}>
                      <XCircle className="w-4 h-4 mr-2" /> Reject
                    </Button>
                  </div>
                </div>
              )}
              {selected.sourcePath && selected.type !== "Petty Cash Voucher" && selected.type !== "Employee Change" && (selected.status === "Returned" || selected.status === "Rejected") && (
                <div className="border-t border-border pt-4">
                  <Button className="w-full rounded-xl" disabled={saving} onClick={() => handleResubmit(selected)}>
                    <Undo2 className="w-4 h-4 mr-2" /> {saving ? "Resubmitting…" : "Resubmit for Approval"}
                  </Button>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)} className="rounded-xl">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Action Confirmation Dialog */}
      <Dialog open={actionDialog.open} onOpenChange={v => !v && setActionDialog({ ...actionDialog, open: false })}>
        <DialogContent className="sm:max-w-[400px] rounded-2xl">
          <DialogHeader><DialogTitle>{actionDialog.type} Request</DialogTitle></DialogHeader>
          <div className="space-y-4 py-3">
            <p className="text-sm text-muted-foreground">You are about to {actionDialog.type.toLowerCase()} request <strong className="text-foreground">{actionDialog.request?.id}</strong>.</p>
            {actionDialog.request?.type === "Vendor Creation" && (
              <div className="text-sm">
                <p className="text-xs text-muted-foreground mb-0.5">Supplier Name</p>
                <p className="font-semibold break-words">{actionDialog.request.supplierName || "Supplier not linked or no longer available"}</p>
              </div>
            )}
            <div className="space-y-2">
              <Label>Comments (Optional)</Label>
              <Textarea placeholder={`Reason for ${actionDialog.type.toLowerCase()}...`} value={comment} onChange={e => setComment(e.target.value)} className="rounded-xl min-h-[100px]" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setActionDialog({ ...actionDialog, open: false })} className="rounded-xl">Cancel</Button>
            <Button onClick={handleAction} disabled={saving} className={`rounded-xl text-white ${actionDialog.type === "Approve" ? "bg-emerald-600 hover:bg-emerald-700" : actionDialog.type === "Reject" ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}>
              {saving ? "Saving…" : `Confirm ${actionDialog.type}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
