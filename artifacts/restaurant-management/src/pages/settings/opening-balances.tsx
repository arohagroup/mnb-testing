import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpenCheck, CheckCircle, Pencil, Plus, Send, Trash2, Undo2, XCircle, Wallet, AlertTriangle, RefreshCw } from "lucide-react";
import {
  createOpeningBalanceBatch, updateOpeningBalanceBatch, deleteOpeningBalanceBatch, submitOpeningBalanceBatch,
  decideOpeningBalanceBatch, createOpeningBalanceSettlement, decideOpeningBalanceSettlement,
  useGetOpeningBalanceWorkspace, getGetOpeningBalanceWorkspaceQueryKey,
  type OpeningBalanceBatch, type OpeningBalanceDecisionStatus, type OpeningBalanceKind, type OpeningBalanceLine,
  type OpeningBalanceSettlement, type OpeningBalanceWorkspace,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { broadcastFinancePostingUpdate, refreshFinancePostingQueries } from "@/lib/finance-query-sync";
import {
  OPENING_KIND_LABELS, accountsForBranch, canDeleteBatch, canEditBatch, emptyLine, fmtBHD, isExactIsoDate, parseBhd,
  settlementLabel, toInput, type DraftHeader,
} from "@/lib/opening-balance-validation";
import { BatchEditor } from "./opening-balance-editor";
import { accountDisplayLabel } from "@/lib/account-hierarchy";

const KINDS: OpeningBalanceKind[] = ["vendor", "customer", "gl"];
export const STATUS_STYLE: Record<string, string> = {
  Draft: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300",
  Pending: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  Posted: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400",
  Rejected: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400",
  Returned: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400",
};

function errorMessage(err: unknown) {
  const e = err as { data?: { error?: unknown; message?: unknown }; message?: string };
  if (typeof e?.data?.error === "string") return e.data.error;
  if (typeof e?.data?.message === "string") return e.data.message;
  return e?.message ?? "Request failed";
}

const linesOf = (b: OpeningBalanceBatch) => (b.lines ?? []) as OpeningBalanceLine[];
const sum = (lines: OpeningBalanceLine[] | undefined, f: "debit" | "credit") => (lines ?? []).reduce((s, l) => s + Number(l[f] || 0), 0);
const journalHref = (id: string) => `/finance/journal-entries?journal=${encodeURIComponent(id)}`;

function batchToDraft(b: OpeningBalanceBatch): DraftHeader {
  return {
    kind: b.kind, branch: b.branch, controlAccountId: b.controlAccountId ?? "", offsetAccountId: b.offsetAccountId,
    lines: linesOf(b).map(l => ({
      ...emptyLine(), date: l.date, division: l.division, entityId: l.entityId, transactionNo: l.transactionNo,
      reference: l.reference ?? "", description: l.description ?? "",
      debit: l.debit ? String(l.debit) : "", credit: l.credit ? String(l.credit) : "",
    })),
  };
}

type Decision = { target: "batch" | "settlement"; id: string; label: string; status: OpeningBalanceDecisionStatus };

export default function OpeningBalances() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const wsKey = getGetOpeningBalanceWorkspaceQueryKey();
  const { data: ws, isLoading, isError, error, refetch, isFetching } = useGetOpeningBalanceWorkspace();
  const [kind, setKind] = useState<OpeningBalanceKind>("vendor");
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("batch"));
  const [editing, setEditing] = useState<{ batch?: OpeningBalanceBatch; draft: DraftHeader } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OpeningBalanceBatch | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [comment, setComment] = useState("");
  const [settleLine, setSettleLine] = useState<{ batch: OpeningBalanceBatch; line: OpeningBalanceLine } | null>(null);

  // Deep link (?batch=id) switches to that batch's section once loaded.
  useEffect(() => {
    if (!ws || !selectedId) return;
    const b = ws.batches.find(x => x.id === selectedId);
    if (b) setKind(b.kind);
  }, [ws, selectedId]);

  const afterChange = async (res: OpeningBalanceBatch | void, message: string) => {
    if (res && typeof res === "object" && "id" in res) {
      qc.setQueryData<OpeningBalanceWorkspace>(wsKey, old => old ? { ...old, batches: old.batches.some(b => b.id === res.id) ? old.batches.map(b => b.id === res.id ? res : b) : [res, ...old.batches] } : old);
    }
    await qc.invalidateQueries({ queryKey: wsKey, refetchType: "all" });
    await qc.invalidateQueries({ queryKey: ["accounts-payable"], refetchType: "all" });
    await refreshFinancePostingQueries(qc);
    broadcastFinancePostingUpdate();
    toast({ title: message });
  };
  const onError = (err: unknown) => toast({ title: "Action failed", description: errorMessage(err), variant: "destructive" });

  const createM = useMutation({ mutationFn: (d: DraftHeader) => createOpeningBalanceBatch(toInput(d)), onSuccess: r => { setEditing(null); setSelectedId(r.id); return afterChange(r, `Draft ${r.no} saved`); }, onError });
  const updateM = useMutation({ mutationFn: (v: { id: string; d: DraftHeader }) => updateOpeningBalanceBatch(v.id, toInput(v.d)), onSuccess: r => { setEditing(null); return afterChange(r, `Draft ${r.no} updated`); }, onError });
  const deleteM = useMutation({ mutationFn: (id: string) => deleteOpeningBalanceBatch(id), onSuccess: (_r, id) => { setDeleteTarget(null); if (selectedId === id) setSelectedId(null); qc.setQueryData<OpeningBalanceWorkspace>(wsKey, old => old ? { ...old, batches: old.batches.filter(b => b.id !== id) } : old); return afterChange(undefined, "Batch deleted"); }, onError });
  const submitM = useMutation({ mutationFn: (id: string) => submitOpeningBalanceBatch(id), onSuccess: r => afterChange(r, `${r.no} submitted for finance approval`), onError });
  const decideM = useMutation({ mutationFn: (v: { id: string; status: OpeningBalanceDecisionStatus; comment: string }) => decideOpeningBalanceBatch(v.id, { status: v.status, ...(v.comment ? { comment: v.comment } : {}) }), onSuccess: r => { setDecision(null); setComment(""); return afterChange(r, `${r.no} is now ${r.status}`); }, onError });
  const settleM = useMutation({ mutationFn: (v: { batchId: string; lineId: string; date: string; amount: number; cashAccountId: string; reference: string }) => createOpeningBalanceSettlement(v.batchId, { lineId: v.lineId, date: v.date, amount: v.amount, cashAccountId: v.cashAccountId, reference: v.reference }), onSuccess: r => { setSettleLine(null); return afterChange(r, "Settlement submitted for approval"); }, onError });
  const decideSettleM = useMutation({ mutationFn: (v: { id: string; status: OpeningBalanceDecisionStatus; comment: string }) => decideOpeningBalanceSettlement(v.id, { status: v.status, ...(v.comment ? { comment: v.comment } : {}) }), onSuccess: r => { setDecision(null); setComment(""); return afterChange(r, "Settlement decision recorded"); }, onError });

  const batches = useMemo(() => (ws?.batches ?? []).filter(b => b.kind === kind), [ws, kind]);
  const selected = ws?.batches.find(b => b.id === selectedId) ?? null;
  const accountLabel = (id?: string | null) => { const a = ws?.accounts.find(x => x.id === id); return a ? `${accountDisplayLabel(a)}` : id ? "Unavailable account" : "-"; };
  const mayDecide = (createdById: string) => !!ws?.canApprove && createdById !== ws.staffId;

  const startNew = () => { setSelectedId(null); setEditing({ draft: { kind, branch: "", controlAccountId: "", offsetAccountId: "", lines: [emptyLine()] } }); };

  if (isLoading) {
    return (
      <div className="p-4 md:p-8 max-w-[1500px] mx-auto space-y-4" data-testid="status-loading">
        <Skeleton className="h-10 w-72" /><Skeleton className="h-12 w-full rounded-2xl" /><Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (isError || !ws) {
    return (
      <div className="p-4 md:p-8 max-w-[900px] mx-auto">
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 space-y-3">
          <p className="font-semibold text-destructive flex items-center gap-2"><AlertTriangle className="w-4 h-4" />Unable to load opening balances</p>
          <p className="text-sm text-muted-foreground">{errorMessage(error)}</p>
          <Button variant="outline" className="rounded-xl" onClick={() => void refetch()} data-testid="button-retry"><RefreshCw className="w-4 h-4 mr-1" />Retry</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[1500px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Settings / Finance</p>
          <h1 className="text-3xl font-bold tracking-tight">Opening Balances</h1>
          <p className="text-muted-foreground text-sm mt-0.5 max-w-2xl">Brought-forward BHD balances entered per branch, reviewed by a second finance approver, and posted against an explicit equity offset. Posted batches cannot be changed.</p>
        </div>
        <div className="flex items-center gap-2">
          {isFetching && <span className="text-xs text-muted-foreground">Refreshing...</span>}
          <Button className="rounded-xl" onClick={startNew} disabled={!!editing} data-testid="button-new-batch"><Plus className="w-4 h-4 mr-1" />New {OPENING_KIND_LABELS[kind].replace(" Opening Balance", "")} batch</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="tablist">
        {KINDS.map(k => {
          const list = ws.batches.filter(b => b.kind === k);
          const active = k === kind;
          return (
            <button key={k} role="tab" aria-selected={active} onClick={() => { setKind(k); setSelectedId(null); setEditing(null); }} data-testid={`tab-kind-${k}`}
              className={`text-left rounded-2xl border p-4 transition-all ${active ? "border-primary ring-2 ring-primary/30 bg-primary/5" : "bg-card hover:bg-muted/40"}`}>
              <p className="text-sm font-semibold">{OPENING_KIND_LABELS[k]}</p>
              <p className="text-xs text-muted-foreground mt-1">{list.length} batches · {list.filter(b => b.status === "Pending").length} pending · {list.filter(b => b.status === "Posted").length} posted</p>
            </button>
          );
        })}
      </div>

      {editing && (
        <BatchEditor
          key={editing.batch?.id ?? `new-${kind}`}
          workspace={ws}
          initial={editing.draft}
          batchNo={editing.batch?.no}
          saving={createM.isPending || updateM.isPending}
          onCancel={() => setEditing(null)}
          onSave={d => editing.batch ? updateM.mutate({ id: editing.batch.id, d }) : createM.mutate(d)}
        />
      )}

      <Card className="rounded-2xl border overflow-hidden">
        <div className="px-5 py-3 border-b bg-muted/20 flex justify-between items-center">
          <h2 className="font-semibold">{OPENING_KIND_LABELS[kind]} batches</h2>
          {ws.canApprove ? <span className="text-xs text-muted-foreground">You can decide batches created by other staff.</span> : <span className="text-xs text-muted-foreground">Finance approval is performed by another approver.</span>}
        </div>
        {batches.length === 0 ? (
          <div className="py-14 text-center space-y-2" data-testid="status-empty">
            <BookOpenCheck className="w-10 h-10 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium">No {OPENING_KIND_LABELS[kind].toLowerCase()} batches yet</p>
            <p className="text-xs text-muted-foreground">Start a draft, choose the branch and accounts explicitly, then enter each brought-forward row.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b"><tr>{["Batch", "Branch", kind === "gl" ? "Rows" : "Control account", "Equity offset", "Debit", "Credit", "Created by", "Status", ""].map(h => <th key={h} className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">{h}</th>)}</tr></thead>
              <tbody className="divide-y">
                {batches.map(b => (
                  <tr key={b.id} className={`hover:bg-muted/20 cursor-pointer ${selectedId === b.id ? "bg-primary/5" : ""}`} onClick={() => setSelectedId(b.id)} data-testid={`row-batch-${b.id}`}>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-primary">{b.no}</td>
                    <td className="px-4 py-2.5">{b.branch}</td>
                    <td className="px-4 py-2.5 text-xs">{kind === "gl" ? `${b.lines?.length ?? 0} rows` : accountLabel(b.controlAccountId)}</td>
                    <td className="px-4 py-2.5 text-xs">{accountLabel(b.offsetAccountId)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtBHD(sum(linesOf(b), "debit"))}</td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtBHD(sum(linesOf(b), "credit"))}</td>
                    <td className="px-4 py-2.5 text-xs">{b.createdBy}</td>
                    <td className="px-4 py-2.5"><Badge variant="outline" className={`text-xs ${STATUS_STYLE[b.status]}`} data-testid={`status-batch-${b.id}`}>{b.status}</Badge></td>
                    <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                      <div className="flex gap-1 justify-end">
                        {b.createdById === ws.staffId && canEditBatch(b.status) && <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => { setSelectedId(b.id); setEditing({ batch: b, draft: batchToDraft(b) }); }} data-testid={`button-edit-${b.id}`}><Pencil className="w-3.5 h-3.5" /></Button>}
                        {b.createdById === ws.staffId && canEditBatch(b.status) && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={submitM.isPending} onClick={() => submitM.mutate(b.id)} data-testid={`button-submit-${b.id}`}><Send className="w-3.5 h-3.5 mr-1" />Submit</Button>}
                        {b.createdById === ws.staffId && canDeleteBatch(b.status) && <Button size="sm" variant="ghost" className="h-7 px-2 text-red-600" onClick={() => setDeleteTarget(b)} data-testid={`button-delete-${b.id}`}><Trash2 className="w-3.5 h-3.5" /></Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && !editing && (
        <BatchDetail
          batch={selected} ws={ws} accountLabel={accountLabel} canDecide={mayDecide(selected.createdById)} mayDecide={mayDecide}
          onDecide={(status) => setDecision({ target: "batch", id: selected.id, label: selected.no, status })}
          onDecideSettlement={(s, status) => setDecision({ target: "settlement", id: s.id, label: s.reference, status })}
          onSettle={line => setSettleLine({ batch: selected, line })}
        />
      )}

      <Dialog open={!!deleteTarget} onOpenChange={o => !o && setDeleteTarget(null)}>
        <DialogContent className="rounded-2xl sm:max-w-[420px]">
          <DialogHeader><DialogTitle>Delete {deleteTarget?.no}?</DialogTitle><DialogDescription>This {deleteTarget?.status.toLowerCase()} batch has never posted. Deleting removes it permanently.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button><Button className="bg-red-600 hover:bg-red-700 text-white" disabled={deleteM.isPending} onClick={() => deleteTarget && deleteM.mutate(deleteTarget.id)} data-testid="button-confirm-delete">{deleteM.isPending ? "Deleting..." : "Delete batch"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!decision} onOpenChange={o => { if (!o) { setDecision(null); setComment(""); } }}>
        <DialogContent className="rounded-2xl sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>{decision?.status === "Approved" ? "Approve and post" : decision?.status === "Rejected" ? "Reject" : "Return"} {decision?.target === "settlement" ? "settlement" : "batch"} {decision?.label}</DialogTitle>
            <DialogDescription>
              {decision?.status === "Approved"
                ? "Approval posts the journal immediately and atomically. Posted entries cannot be edited or deleted afterwards."
                : decision?.status === "Returned" ? "The preparer can edit and resubmit after it is returned." : "A rejected item will not post. The preparer may delete it."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2"><Label htmlFor="decision-comment">Comment (optional)</Label><Textarea id="decision-comment" maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} className="rounded-xl" data-testid="input-decision-comment" /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecision(null)}>Cancel</Button>
            <Button disabled={decideM.isPending || decideSettleM.isPending} data-testid="button-confirm-decision"
              className={`text-white ${decision?.status === "Approved" ? "bg-emerald-600 hover:bg-emerald-700" : decision?.status === "Rejected" ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}
              onClick={() => { if (!decision) return; const v = { id: decision.id, status: decision.status, comment: comment.trim() }; if (decision.target === "batch") decideM.mutate(v); else decideSettleM.mutate(v); }}>
              {decideM.isPending || decideSettleM.isPending ? "Saving..." : `Confirm ${decision?.status === "Approved" ? "approve and post" : decision?.status?.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {settleLine && (
        <SettlementDialog ws={ws} batch={settleLine.batch} line={settleLine.line} saving={settleM.isPending}
          onClose={() => setSettleLine(null)}
          onSubmit={v => settleM.mutate({ batchId: settleLine.batch.id, lineId: settleLine.line.id, ...v })} />
      )}
    </div>
  );
}

function BatchDetail({ batch, ws, accountLabel, canDecide, mayDecide, onDecide, onDecideSettlement, onSettle }: {
  batch: OpeningBalanceBatch; ws: OpeningBalanceWorkspace; accountLabel: (id?: string | null) => string; canDecide: boolean;
  mayDecide: (createdById: string) => boolean;
  onDecide: (s: OpeningBalanceDecisionStatus) => void; onDecideSettlement: (s: OpeningBalanceSettlement, st: OpeningBalanceDecisionStatus) => void;
  onSettle: (l: OpeningBalanceLine) => void;
}) {
  const lines = linesOf(batch);
  const debit = sum(lines, "debit"), credit = sum(lines, "credit");
  const lineById = new Map(lines.map(l => [l.id, l]));
  const settleable = batch.status === "Posted" && batch.kind !== "gl";
  return (
    <Card className="rounded-2xl border overflow-hidden" data-testid={`card-batch-detail-${batch.id}`}>
      <div className="px-5 py-4 border-b bg-muted/20 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h2 className="font-semibold text-lg font-mono">{batch.no}</h2><Badge variant="outline" className={STATUS_STYLE[batch.status]}>{batch.status}</Badge></div>
          <p className="text-xs text-muted-foreground mt-1">{OPENING_KIND_LABELS[batch.kind]} · Branch {batch.branch} · {batch.kind !== "gl" && <>Control {accountLabel(batch.controlAccountId)} · </>}Equity offset {accountLabel(batch.offsetAccountId)} · Prepared by {batch.createdBy}</p>
          {batch.comment && <p className="text-xs mt-1">Approver note: {batch.comment}</p>}
        </div>
        {batch.status === "Pending" && (canDecide ? (
          <div className="flex gap-2">
            <Button size="sm" className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => onDecide("Approved")} data-testid="button-approve-batch"><CheckCircle className="w-4 h-4 mr-1" />Approve</Button>
            <Button size="sm" variant="outline" className="rounded-lg text-blue-700 border-blue-200" onClick={() => onDecide("Returned")} data-testid="button-return-batch"><Undo2 className="w-4 h-4 mr-1" />Return</Button>
            <Button size="sm" variant="outline" className="rounded-lg text-red-700 border-red-200" onClick={() => onDecide("Rejected")} data-testid="button-reject-batch"><XCircle className="w-4 h-4 mr-1" />Reject</Button>
          </div>
        ) : <p className="text-xs text-muted-foreground max-w-xs text-right">{ws.canApprove ? "You prepared this batch, so another approver must decide it." : "Awaiting a finance approver."}</p>)}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs min-w-[1200px]">
          <thead className="bg-muted/40 border-b"><tr>{["Date", "Div.", "A/C Code", "Account Name", "Trans#", "Ref", "Description", "Forward Debit", "Forward Credit", ...(batch.status === "Posted" ? ["Settled", "Outstanding", "Journal"] : []), ...(settleable ? [""] : [])].map(h => <th key={h} className="px-3 py-2 text-left font-semibold text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {lines.map(l => (
              <tr key={l.id} data-testid={`row-detail-line-${l.id}`}>
                <td className="px-3 py-2 tabular-nums">{l.date}</td>
                <td className="px-3 py-2">{l.division}</td>
                <td className="px-3 py-2 font-mono">{l.accountCode}</td>
                <td className="px-3 py-2 font-medium">{l.accountName}</td>
                <td className="px-3 py-2 font-mono">{l.transactionNo}</td>
                <td className="px-3 py-2">{l.reference || "-"}</td>
                <td className="px-3 py-2 max-w-[240px] truncate" title={l.description}>{l.description || "-"}</td>
                <td className="px-3 py-2 tabular-nums text-right">{l.debit ? fmtBHD(l.debit) : ""}</td>
                <td className="px-3 py-2 tabular-nums text-right">{l.credit ? fmtBHD(l.credit) : ""}</td>
                {batch.status === "Posted" && <>
                  <td className="px-3 py-2 tabular-nums">{fmtBHD(l.settledAmount)}</td>
                  <td className="px-3 py-2 tabular-nums font-semibold">{fmtBHD(l.outstandingAmount)}</td>
                  <td className="px-3 py-2">{l.journalId ? <Link href={journalHref(l.journalId)} className="text-primary hover:underline">View journal</Link> : "-"}</td>
                </>}
                {settleable && <td className="px-3 py-2">{l.outstandingAmount > 0 && <Button size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => onSettle(l)} data-testid={`button-settle-${l.id}`}><Wallet className="w-3.5 h-3.5 mr-1" />{settlementLabel(batch.kind, l)}</Button>}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-muted/30 border-t font-semibold"><tr><td colSpan={7} className="px-3 py-2 text-right">Totals · net {debit - credit >= 0 ? "debit" : "credit"} {fmtBHD(Math.abs(debit - credit))} offset to equity</td><td className="px-3 py-2 text-right tabular-nums">{fmtBHD(debit)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtBHD(credit)}</td>{batch.status === "Posted" && <td colSpan={3} />}{settleable && <td />}</tr></tfoot>
        </table>
      </div>
      {batch.kind !== "gl" && (
        <div className="border-t">
          <div className="px-5 py-3 text-sm font-semibold">Settlements against opening rows</div>
          {batch.settlements.length === 0 ? <p className="px-5 pb-4 text-xs text-muted-foreground">No payments, receipts, or refunds recorded against these opening rows.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-xs">
              <thead className="bg-muted/40 border-y"><tr>{["Date", "Opening row", "Type", "Cash / bank", "Reference", "Amount", "By", "Status", "Journal", ""].map(h => <th key={h} className="px-3 py-2 text-left font-semibold text-muted-foreground">{h}</th>)}</tr></thead>
              <tbody className="divide-y">{batch.settlements.map(s => { const l = lineById.get(s.lineId); return (
                <tr key={s.id} data-testid={`row-settlement-${s.id}`}>
                  <td className="px-3 py-2">{s.date}</td>
                  <td className="px-3 py-2">{l ? `${l.transactionNo} · ${l.accountCode} - ${l.accountName}` : s.lineId}</td>
                  <td className="px-3 py-2">{l ? settlementLabel(batch.kind, l) : "-"}</td>
                  <td className="px-3 py-2">{accountLabel(s.cashAccountId)}</td>
                  <td className="px-3 py-2">{s.reference}</td>
                  <td className="px-3 py-2 tabular-nums font-semibold">{fmtBHD(s.amount)}</td>
                  <td className="px-3 py-2">{s.createdBy}</td>
                  <td className="px-3 py-2"><Badge variant="outline" className={`text-[10px] ${STATUS_STYLE[s.status]}`}>{s.status}</Badge>{s.comment && <span className="block text-muted-foreground mt-0.5">{s.comment}</span>}</td>
                  <td className="px-3 py-2">{s.journalId ? <Link href={journalHref(s.journalId)} className="text-primary hover:underline">View journal</Link> : "-"}</td>
                  <td className="px-3 py-2">{s.status === "Pending" && mayDecide(s.createdById) && <div className="flex gap-1">
                    <Button size="sm" className="h-6 px-2 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => onDecideSettlement(s, "Approved")} data-testid={`button-approve-settlement-${s.id}`}>Approve</Button>
                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => onDecideSettlement(s, "Returned")}>Return</Button>
                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] text-red-600" onClick={() => onDecideSettlement(s, "Rejected")}>Reject</Button>
                  </div>}</td>
                </tr>); })}</tbody>
            </table></div>
          )}
        </div>
      )}
      {batch.history.length > 0 && (
        <div className="border-t px-5 py-3">
          <p className="text-sm font-semibold mb-2">Audit trail</p>
          <ol className="space-y-1 text-xs">{batch.history.map((h, i) => <li key={i} className="flex gap-2"><span className="text-muted-foreground tabular-nums w-40 shrink-0">{h.at}</span><span className="font-medium">{h.action}</span><span>by {h.by}</span>{h.comment && <span className="text-muted-foreground">- {h.comment}</span>}</li>)}</ol>
        </div>
      )}
    </Card>
  );
}

function SettlementDialog({ ws, batch, line, saving, onClose, onSubmit }: {
  ws: OpeningBalanceWorkspace; batch: OpeningBalanceBatch; line: OpeningBalanceLine; saving: boolean;
  onClose: () => void; onSubmit: (v: { date: string; amount: number; cashAccountId: string; reference: string }) => void;
}) {
  const [form, setForm] = useState({ date: "", amount: "", cashAccountId: "", reference: "" });
  const [err, setErr] = useState<string[]>([]);
  const cashAccounts = accountsForBranch(ws.accounts, batch.branch).filter(a => a.type === "Assets" && a.id !== batch.controlAccountId && a.id !== line.ledgerAccountId);
  const label = settlementLabel(batch.kind, line);
  const save = () => {
    const e: string[] = [];
    if (!isExactIsoDate(form.date)) e.push("Valid calendar date required");
    else if (form.date < line.date) e.push(`Date cannot be before the opening date ${line.date}`);
    const amt = parseBhd(form.amount);
    if (amt === null || amt <= 0) e.push("Amount must be positive BHD with max 3 decimals");
    else if (amt > line.outstandingAmount + 1e-9) e.push(`Amount cannot exceed outstanding ${fmtBHD(line.outstandingAmount)}`);
    if (!form.cashAccountId) e.push("Select a cash or bank posting account");
    if (!form.reference.trim()) e.push("Reference required");
    setErr(e);
    if (!e.length) onSubmit({ date: form.date, amount: amt as number, cashAccountId: form.cashAccountId, reference: form.reference.trim() });
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>Against opening row {line.transactionNo} ({line.accountCode} - {line.accountName}), {line.debit > 0 ? "debit" : "credit"} position. Outstanding {fmtBHD(line.outstandingAmount)}. This is an opening balance settlement, not an invoice; it posts only after independent approval.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div><Label htmlFor="settle-date">Date</Label><Input id="settle-date" type="date" min={line.date} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} data-testid="input-settle-date" /></div>
          <div><Label htmlFor="settle-amount">Amount (BHD)</Label><Input id="settle-amount" inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} data-testid="input-settle-amount" /></div>
          <div><Label htmlFor="settle-cash">Cash / bank posting account</Label>
            <SearchableSelect
              id="settle-cash"
              value={form.cashAccountId}
              onValueChange={value => setForm(f => ({ ...f, cashAccountId: value }))}
              options={[
                { value: "", label: "Select account" },
                ...cashAccounts.map(a => ({ value: String(a.id), label: `${accountDisplayLabel(a)}`, searchText: `${(a as any).new_code ?? ""} ${a.code} ${a.name}` })),
              ]}
              placeholder="Select account"
              searchPlaceholder="Search account code or name…"
              className="h-10 rounded-lg px-2 text-left"
              data-testid="select-settle-cash"
            />
          </div>
          <div><Label htmlFor="settle-ref">Reference</Label><Input id="settle-ref" maxLength={200} value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} data-testid="input-settle-ref" /></div>
          {err.length > 0 && <p role="alert" className="text-xs text-destructive">{err.join(" · ")}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={saving} data-testid="button-save-settlement">{saving ? "Submitting..." : "Submit for approval"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
