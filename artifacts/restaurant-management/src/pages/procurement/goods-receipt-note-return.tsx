import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck, Package, Plus, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { NavigationContextBreadcrumb } from "@/components/navigation-context-breadcrumb";
import type { GoodsReceiptReturn, GoodsReceiptReturnInput } from "@workspace/api-client-react";

interface GRNLine {
  item: string;
  orderedQty: number;
  receivedQty: number;
  unit: string;
  unitCost: number;
}

interface GRN {
  id: number | string;
  no: string;
  date: string;
  poRef?: string;
  vendor: string;
  branch: string;
  status: string;
  lines: GRNLine[];
  remarks?: string;
}

interface ReturnDraftLine extends GRNLine {
  sourceLineIndex: number;
  previouslyReturnedQty: number;
  returnableQty: number;
  returnQty: number;
}

const fmtBHD = (value: number) => `BHD ${Number(value || 0).toFixed(3)}`;
const fmtQty = (value: number) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });

function fmtDate(value: string) {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-");
  const monthName = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(month) - 1];
  return `${day} ${monthName ?? ""} ${year}`;
}

function todayDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function numeric(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function returnLineKey(grnId: number | string, lineIndex: number) {
  return `${grnId}:${lineIndex}`;
}

export default function GoodsReceiptNoteReturn() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedGrn, setSelectedGrn] = useState<GRN | null>(null);
  const [selectedReturn, setSelectedReturn] = useState<GoodsReceiptReturn | null>(null);
  const [returnDate, setReturnDate] = useState(todayDate());
  const [reason, setReason] = useState("");
  const [remarks, setRemarks] = useState("");
  const [draftLines, setDraftLines] = useState<ReturnDraftLine[]>([]);

  const grnQuery = useQuery<GRN[]>({
    queryKey: ["goodsReceiving"],
    queryFn: () => api.goodsReceiving.list(),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const returnQuery = useQuery<GoodsReceiptReturn[]>({
    queryKey: ["goodsReceiptReturns"],
    queryFn: () => api.goodsReceiving.returns.list(),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const grns = grnQuery.data ?? [];
  const returns = returnQuery.data ?? [];
  const sourceLinkHandled = useRef(false);
  useEffect(() => {
    if (sourceLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("returnId");
    const requestedNo = params.get("returnNo");
    if (!requestedId && !requestedNo) {
      sourceLinkHandled.current = true;
      return;
    }
    if (returnQuery.isLoading) return;
    sourceLinkHandled.current = true;
    const requested = returns.find(note =>
      (requestedId && String(note.id) === requestedId)
      || (requestedNo && note.no === requestedNo),
    );
    if (requested) setSelectedReturn(requested);
    else setSearch(requestedNo || requestedId || "");
  }, [returnQuery.isLoading, returns]);

  const returnedByLine = useMemo(() => {
    const totals = new Map<string, number>();
    for (const note of returns) {
      for (const line of note.lines ?? []) {
        const key = returnLineKey(note.sourceGrnId, Number(line.sourceLineIndex));
        totals.set(key, (totals.get(key) ?? 0) + numeric(line.returnedQty));
      }
    }
    return totals;
  }, [returns]);

  const returnedValue = returns.reduce((total, note) => total + numeric(note.totalValue), 0);
  const eligibleGrnCount = grns.filter(grn =>
    grn.status === "Posted" && (grn.lines ?? []).some((line, index) =>
      numeric(line.receivedQty) - (returnedByLine.get(returnLineKey(grn.id, index)) ?? 0) > 0.000001,
    ),
  ).length;
  const normalizedSearch = search.trim().toLowerCase();
  const filteredGrns = grns.filter(grn => {
    if (!normalizedSearch) return true;
    const haystack = [
      grn.no, grn.vendor, grn.branch, grn.poRef,
      ...(grn.lines ?? []).map(line => line.item),
    ].join(" ").toLowerCase();
    return haystack.includes(normalizedSearch);
  });

  const createMutation = useMutation({
    mutationFn: (data: GoodsReceiptReturnInput) => api.goodsReceiving.returns.create(data),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["goodsReceiptReturns"] }),
        queryClient.invalidateQueries({ queryKey: ["goodsReceiving"] }),
      ]);
      setSelectedGrn(null);
      queryClient.invalidateQueries();
      toast({ title: "Return recorded", description: "Inventory was reduced at the original receipt cost. Check Finance Review for any blocked GRNI reversal; supplier credit is recorded separately." });
    },
    onError: (error: Error) => {
      toast({ title: "Could not record return", description: error.message, variant: "destructive" });
    },
  });

  const openReturnDialog = (grn: GRN) => {
    setSelectedGrn(grn);
    setReturnDate(todayDate());
    setReason("");
    setRemarks("");
    setDraftLines((grn.lines ?? []).map((line, sourceLineIndex) => {
      const previouslyReturnedQty = returnedByLine.get(returnLineKey(grn.id, sourceLineIndex)) ?? 0;
      const returnableQty = Math.max(0, numeric(line.receivedQty) - previouslyReturnedQty);
      return {
        ...line,
        orderedQty: numeric(line.orderedQty),
        receivedQty: numeric(line.receivedQty),
        unitCost: numeric(line.unitCost),
        sourceLineIndex,
        previouslyReturnedQty,
        returnableQty,
        returnQty: 0,
      };
    }));
  };

  const updateDraftLine = (sourceLineIndex: number, returnQty: number) => {
    setDraftLines(current => current.map(line => line.sourceLineIndex === sourceLineIndex
      ? { ...line, returnQty: Number.isFinite(returnQty) ? Math.min(line.returnableQty, Math.max(0, returnQty)) : 0 }
      : line,
    ));
  };

  const totalReturnValue = draftLines.reduce(
    (total, line) => total + Math.min(line.returnQty, line.returnableQty) * line.unitCost,
    0,
  );
  const hasReturnQuantity = draftLines.some(line => line.returnQty > 0);

  const submitReturn = () => {
    if (!selectedGrn || !reason.trim() || !hasReturnQuantity) return;
    createMutation.mutate({
      sourceGrnId: Number(selectedGrn.id),
      date: returnDate,
      reason: reason.trim(),
      remarks: remarks.trim(),
      lines: draftLines
        .filter(line => line.returnQty > 0)
        .map(line => ({ sourceLineIndex: line.sourceLineIndex, returnQty: line.returnQty })),
    });
  };

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <NavigationContextBreadcrumb destination="Goods Receipt Note Return" />
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Local Purchase - Goods Receipt Note Return</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review received goods and record supplier returns against posted receipt notes.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <RotateCcw className="h-4 w-4" />
          Receipt and return data refresh every 30 seconds
        </div>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
        Recording a physical return reduces inventory at the original receipt cost. Eligible new-flow receipts also reverse their original GRNI accounting; blocked finance postings need review. Supplier credit and any cash refund are separate transactions.
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-50 p-2 text-blue-600"><Package className="h-5 w-5" /></div>
            <div><div className="text-2xl font-bold">{eligibleGrnCount}</div><div className="text-xs text-muted-foreground">Posted receipts with returnable stock</div></div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-violet-50 p-2 text-violet-600"><FileCheck className="h-5 w-5" /></div>
            <div><div className="text-2xl font-bold">{returns.length}</div><div className="text-xs text-muted-foreground">Recorded return notes</div></div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-amber-50 p-2 text-amber-600"><RotateCcw className="h-5 w-5" /></div>
            <div><div className="text-lg font-bold">{fmtBHD(returnedValue)}</div><div className="text-xs text-muted-foreground">Recorded return value</div></div>
          </div>
        </Card>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold">Goods Receipt Notes</h2>
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search receipt, supplier, or item…"
            className="h-10 rounded-xl pl-9"
          />
        </div>
      </div>

      {grnQuery.isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading goods receipt notes…</Card>
      ) : grnQuery.isError ? (
        <Card className="p-8 text-center text-sm text-destructive">Could not load goods receipt notes. Refresh the page and try again.</Card>
      ) : filteredGrns.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {search ? "No receipt notes match your search." : "No goods receipt notes found."}
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredGrns.map(grn => {
            const lines = grn.lines ?? [];
            const receiptValue = lines.reduce(
              (total, line) => total + numeric(line.receivedQty) * numeric(line.unitCost),
              0,
            );
            const returnableCount = lines.filter((line, index) =>
              numeric(line.receivedQty) - (returnedByLine.get(returnLineKey(grn.id, index)) ?? 0) > 0.000001,
            ).length;
            const canReturn = grn.status === "Posted" && returnableCount > 0;
            return (
              <Card key={grn.id} className="overflow-hidden">
                <div className="flex flex-col gap-3 border-b border-border/60 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold text-primary">{grn.no}</span>
                    <Badge variant="outline" className={grn.status === "Posted"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"}>
                      {grn.status}
                    </Badge>
                    <span className="text-sm text-muted-foreground">{grn.vendor}</span>
                    <span className="text-sm text-muted-foreground">{grn.branch}</span>
                    <span className="text-sm text-muted-foreground">{fmtDate(grn.date)}</span>
                  </div>
                  <Button
                    size="sm"
                    className="gap-2 rounded-lg"
                    disabled={!canReturn}
                    onClick={() => openReturnDialog(grn)}
                  >
                    <Plus className="h-4 w-4" />
                    {grn.status !== "Posted" ? "Post receipt first" : returnableCount === 0 ? "Fully returned" : "Record Return"}
                  </Button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[880px] text-sm">
                    <thead className="bg-muted/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2 text-left">Item</th>
                        <th className="px-3 py-2 text-right">Ordered</th>
                        <th className="px-3 py-2 text-right">Received</th>
                        <th className="px-3 py-2 text-right">Returned</th>
                        <th className="px-3 py-2 text-right">Returnable</th>
                        <th className="px-3 py-2 text-left">Unit</th>
                        <th className="px-3 py-2 text-right">Unit Cost</th>
                        <th className="px-4 py-2 text-right">Received Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.length ? lines.map((line, index) => {
                        const previouslyReturned = returnedByLine.get(returnLineKey(grn.id, index)) ?? 0;
                        const received = numeric(line.receivedQty);
                        const returnable = Math.max(0, received - previouslyReturned);
                        return (
                          <tr key={`${grn.id}-${index}`} className="border-t border-border/50">
                            <td className="px-4 py-2.5 font-medium">{line.item || "—"}</td>
                            <td className="px-3 py-2.5 text-right">{fmtQty(numeric(line.orderedQty))}</td>
                            <td className="px-3 py-2.5 text-right font-semibold">{fmtQty(received)}</td>
                            <td className="px-3 py-2.5 text-right">{fmtQty(previouslyReturned)}</td>
                            <td className="px-3 py-2.5 text-right font-semibold text-emerald-700">{fmtQty(returnable)}</td>
                            <td className="px-3 py-2.5">{line.unit || "—"}</td>
                            <td className="px-3 py-2.5 text-right">{fmtBHD(numeric(line.unitCost))}</td>
                            <td className="px-4 py-2.5 text-right font-medium">{fmtBHD(received * numeric(line.unitCost))}</td>
                          </tr>
                        );
                      }) : (
                        <tr><td colSpan={8} className="px-4 py-5 text-center text-muted-foreground">This receipt has no item lines.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-t border-border/50 bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
                  <span>{grn.poRef ? `PO: ${grn.poRef}` : "No purchase order reference"}</span>
                  <span>{lines.length} item line{lines.length === 1 ? "" : "s"} · Received value {fmtBHD(receiptValue)}</span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="space-y-3 pt-2">
        <h2 className="text-lg font-semibold">Recorded Return Notes</h2>
        {returnQuery.isLoading ? (
          <Card className="p-6 text-center text-sm text-muted-foreground">Loading return notes…</Card>
        ) : returnQuery.isError ? (
          <Card className="p-6 text-center text-sm text-destructive">Could not load return history.</Card>
        ) : returns.length === 0 ? (
          <Card className="p-6 text-center text-sm text-muted-foreground">No supplier returns have been recorded yet.</Card>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-sm">
              <thead className="bg-muted/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-left">Return Note</th>
                  <th className="px-3 py-3 text-left">Source GRN</th>
                  <th className="px-3 py-3 text-left">Supplier / Branch</th>
                  <th className="px-3 py-3 text-left">Date</th>
                  <th className="px-3 py-3 text-left">Reason / Items</th>
                  <th className="px-4 py-3 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {returns.map(note => (
                  <tr key={note.id} className="border-t border-border/50 align-top">
                    <td className="px-4 py-3">
                      <div className="font-semibold">{note.no}</div>
                      <Badge variant="outline" className="mt-1 border-blue-200 bg-blue-50 text-blue-700">{note.status}</Badge>
                    </td>
                    <td className="px-3 py-3 font-medium text-primary">{note.sourceGrnNo}</td>
                    <td className="px-3 py-3">
                      <div>{note.vendor}</div>
                      <div className="text-xs text-muted-foreground">{note.branch}</div>
                    </td>
                    <td className="px-3 py-3">{fmtDate(note.date)}</td>
                    <td className="px-3 py-3">
                      <div>{note.reason}</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {(note.lines ?? []).map(line => `${line.item} × ${fmtQty(numeric(line.returnedQty))} ${line.unit}`).join(", ")}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{fmtBHD(numeric(note.totalValue))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      <Dialog open={!!selectedGrn} onOpenChange={open => { if (!open) setSelectedGrn(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Record Supplier Return</DialogTitle>
            <DialogDescription>
              {selectedGrn
                ? `${selectedGrn.no} · ${selectedGrn.vendor} · ${selectedGrn.branch}`
                : "Choose quantities to return from this receipt."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="return-date">Return Date</Label>
              <Input id="return-date" type="date" value={returnDate} onChange={event => setReturnDate(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="return-reason">Reason for Return</Label>
              <Input
                id="return-reason"
                value={reason}
                onChange={event => setReason(event.target.value)}
                maxLength={200}
                placeholder="Damaged, expired, wrong item…"
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="return-remarks">Notes (optional)</Label>
              <Textarea
                id="return-remarks"
                value={remarks}
                onChange={event => setRemarks(event.target.value)}
                maxLength={2000}
                rows={2}
                placeholder="Add any supplier or inspection details"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[840px] text-sm">
              <thead className="bg-muted/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Item</th>
                  <th className="px-2 py-2 text-right">Ordered</th>
                  <th className="px-2 py-2 text-right">Received</th>
                  <th className="px-2 py-2 text-right">Already Returned</th>
                  <th className="px-2 py-2 text-right">Returnable</th>
                  <th className="px-2 py-2 text-left">Unit</th>
                  <th className="px-2 py-2 text-right">Unit Cost</th>
                  <th className="px-3 py-2 text-right">Return Now</th>
                </tr>
              </thead>
              <tbody>
                {draftLines.map(line => (
                  <tr key={line.sourceLineIndex} className="border-t border-border/50">
                    <td className="px-3 py-2 font-medium">{line.item}</td>
                    <td className="px-2 py-2 text-right">{fmtQty(line.orderedQty)}</td>
                    <td className="px-2 py-2 text-right">{fmtQty(line.receivedQty)}</td>
                    <td className="px-2 py-2 text-right">{fmtQty(line.previouslyReturnedQty)}</td>
                    <td className="px-2 py-2 text-right font-semibold text-emerald-700">{fmtQty(line.returnableQty)}</td>
                    <td className="px-2 py-2">{line.unit}</td>
                    <td className="px-2 py-2 text-right">{fmtBHD(line.unitCost)}</td>
                    <td className="px-3 py-2">
                      <Input
                        type="number"
                        min="0"
                        max={line.returnableQty}
                        step="0.001"
                        disabled={line.returnableQty <= 0}
                        value={line.returnQty}
                        onChange={event => updateDraftLine(line.sourceLineIndex, Number(event.target.value))}
                        className="h-8 min-w-24 text-right"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-900 sm:flex-row sm:items-center sm:justify-between">
            <span>Estimated return value (reference only)</span>
            <span className="font-bold">{fmtBHD(totalReturnValue)}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Only posted receipts can be returned. Each return quantity is limited to the amount received less prior recorded returns.
          </p>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedGrn(null)} disabled={createMutation.isPending}>Cancel</Button>
            <Button
              onClick={submitReturn}
              disabled={!reason.trim() || !returnDate || !hasReturnQuantity || createMutation.isPending}
              className="gap-2"
            >
              <FileCheck className="h-4 w-4" />
              {createMutation.isPending ? "Saving…" : "Record Return"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!selectedReturn} onOpenChange={open => { if (!open) setSelectedReturn(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-xl">
          <DialogHeader>
            <NavigationContextBreadcrumb destination="Goods Receipt Note Return" />
            <DialogTitle>{selectedReturn?.no}</DialogTitle>
            <DialogDescription>Supplier return note · {selectedReturn?.vendor}</DialogDescription>
          </DialogHeader>
          {selectedReturn && (
            <div className="space-y-4 py-2">
              <dl className="grid grid-cols-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Source GRN</dt><dd className="col-span-2">{selectedReturn.sourceGrnNo}</dd>
                <dt className="text-muted-foreground">Branch</dt><dd className="col-span-2">{selectedReturn.branch}</dd>
                <dt className="text-muted-foreground">Date</dt><dd className="col-span-2">{fmtDate(selectedReturn.date)}</dd>
                <dt className="text-muted-foreground">Reason</dt><dd className="col-span-2">{selectedReturn.reason || "—"}</dd>
                <dt className="text-muted-foreground">Notes</dt><dd className="col-span-2">{selectedReturn.remarks || "—"}</dd>
                <dt className="text-muted-foreground">Status</dt><dd className="col-span-2">{selectedReturn.status}</dd>
              </dl>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left"><tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Returned</th>
                    <th className="px-3 py-2 text-right">Unit cost</th>
                    <th className="px-3 py-2 text-right">Value</th>
                  </tr></thead>
                  <tbody>{selectedReturn.lines.map((line, index) => (
                    <tr key={`${line.sourceLineIndex}-${index}`} className="border-t">
                      <td className="px-3 py-2">{line.item}</td>
                      <td className="px-3 py-2 text-right">{fmtQty(numeric(line.returnedQty))} {line.unit}</td>
                      <td className="px-3 py-2 text-right">{fmtBHD(numeric(line.unitCost))}</td>
                      <td className="px-3 py-2 text-right">{fmtBHD(numeric(line.returnValue))}</td>
                    </tr>
                  ))}</tbody>
                  <tfoot><tr className="border-t font-semibold">
                    <td className="px-3 py-2" colSpan={3}>Total return value</td>
                    <td className="px-3 py-2 text-right">{fmtBHD(numeric(selectedReturn.totalValue))}</td>
                  </tr></tfoot>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">This physical goods return is separate from any supplier invoice credit or cash refund.</p>
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setSelectedReturn(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
