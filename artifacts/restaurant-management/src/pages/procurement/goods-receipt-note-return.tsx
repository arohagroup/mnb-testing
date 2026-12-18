import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, FileCheck, Package, Plus, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { PopupDetailRow } from "@/components/ui/popup-detail-row";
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
import type { ICellRendererParams, PostSortRowsParams } from "ag-grid-community";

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

interface GRNGridLine extends GRNLine {
  previouslyReturnedQty: number;
  returnableQty: number;
  receivedValue: number;
}

type GRNGridRow = Record<string, any> & {
  gridId: string;
  grnId: number | string;
  no: string;
  status: string;
  vendor: string;
  branch: string;
  date: string;
  poRef: string;
  lineItemCount: number;
  returnableCount: number;
  receivedValue: number;
  searchText: string;
  grn: GRN;
  detailLines: GRNGridLine[];
  isDetailRow?: boolean;
  parentGridId?: string;
};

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

function GRNDetailRowRenderer({ data }: ICellRendererParams<GRNGridRow>) {
  if (!data?.isDetailRow || !data.grn) return null;
  const { grn, detailLines } = data;
  const receivedValue = detailLines.reduce((total, line) => total + line.receivedValue, 0);

  return (
    <div className="w-full min-w-0 bg-muted/10 px-4 py-3 pl-8">
      <div className="overflow-x-auto rounded-lg border border-border/70 bg-card">
        <table className="w-full min-w-[900px] border-collapse text-xs">
          <thead className="bg-muted/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border/70">
              <th className="w-[24%] px-3 py-2 text-left">Item</th>
              <th className="px-2 py-2 text-right">Ordered</th>
              <th className="px-2 py-2 text-right">Received</th>
              <th className="px-2 py-2 text-right">Returned</th>
              <th className="px-2 py-2 text-right">Returnable</th>
              <th className="px-2 py-2 text-left">Unit</th>
              <th className="px-2 py-2 text-right">Unit Cost</th>
              <th className="px-3 py-2 text-right">Received Value</th>
            </tr>
          </thead>
          <tbody>
            {detailLines.map((line, index) => (
              <tr key={`${grn.id}-${index}`} className="border-b border-border/50 last:border-b-0">
                <td className="whitespace-nowrap px-3 py-2 font-medium">{line.item || "—"}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{fmtQty(line.orderedQty)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums">{fmtQty(line.receivedQty)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{fmtQty(line.previouslyReturnedQty)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-semibold text-emerald-700 tabular-nums">{fmtQty(line.returnableQty)}</td>
                <td className="whitespace-nowrap px-2 py-2">{line.unit || "—"}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{fmtBHD(line.unitCost)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">{fmtBHD(line.receivedValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-1 pt-2 text-xs text-muted-foreground">
        <span>{grn.poRef ? `PO: ${grn.poRef}` : "No purchase order reference"}</span>
        <span>{detailLines.length} item line{detailLines.length === 1 ? "" : "s"} · Received value {fmtBHD(receivedValue)}</span>
      </div>
    </div>
  );
}

export default function GoodsReceiptNoteReturn() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [expandedGrnIds, setExpandedGrnIds] = useState<Set<string>>(() => new Set());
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
  const gridRows = useMemo<GRNGridRow[]>(() => {
    const rows: GRNGridRow[] = [];
    for (const grn of grns) {
      const detailLines = (grn.lines ?? []).map((line, index) => {
        const receivedQty = numeric(line.receivedQty);
        const previouslyReturnedQty = returnedByLine.get(returnLineKey(grn.id, index)) ?? 0;
        const unitCost = numeric(line.unitCost);
        return {
          ...line,
          item: line.item || "—",
          orderedQty: numeric(line.orderedQty),
          receivedQty,
          previouslyReturnedQty,
          returnableQty: Math.max(0, receivedQty - previouslyReturnedQty),
          unit: line.unit || "—",
          unitCost,
          receivedValue: receivedQty * unitCost,
        };
      });
      const gridId = `grn-${grn.id}`;
      const row: GRNGridRow = {
        gridId,
        grnId: grn.id,
        no: grn.no,
        status: grn.status,
        vendor: grn.vendor,
        branch: grn.branch,
        date: grn.date,
        poRef: grn.poRef ?? "",
        lineItemCount: detailLines.length,
        returnableCount: detailLines.filter(line => line.returnableQty > 0.000001).length,
        receivedValue: detailLines.reduce((total, line) => total + line.receivedValue, 0),
        searchText: [
          grn.no,
          grn.status,
          grn.vendor,
          grn.branch,
          grn.date,
          fmtDate(grn.date),
          grn.poRef,
          ...detailLines.map(line => line.item),
        ].filter(Boolean).join(" "),
        grn,
        detailLines,
      };
      rows.push(row);
      if (expandedGrnIds.has(String(grn.id))) {
        rows.push({
          ...row,
          gridId: `detail-${grn.id}`,
          isDetailRow: true,
          parentGridId: row.gridId,
        });
      }
    }
    return rows;
  }, [expandedGrnIds, grns, returnedByLine]);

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

  const openReturnDialog = useCallback((grn: GRN) => {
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
  }, [returnedByLine]);

  const toggleExpandedGrn = useCallback((grnId: number | string) => {
    const id = String(grnId);
    setExpandedGrnIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const parentColumns = useMemo<DataTableColumn<GRNGridRow>[]>(() => [
    {
      colId: "expand",
      headerName: "",
      pinned: "left",
      width: 48,
      minWidth: 48,
      maxWidth: 48,
      sortable: false,
      filter: false,
      cellRenderer: ({ data }) => {
        if (!data || data.isDetailRow) return null;
        const expanded = expandedGrnIds.has(String(data.grnId));
        return (
          <button
            type="button"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${data.no}`}
            aria-expanded={expanded}
            data-testid={`button-toggle-grn-${data.grnId}`}
            onClick={event => {
              event.stopPropagation();
              toggleExpandedGrn(data.grnId);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        );
      },
      getQuickFilterText: () => "",
    },
    {
      field: "no",
      headerName: "GRN #",
      minWidth: 135,
      filterable: true,
      cellClass: "font-semibold text-primary",
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "status",
      headerName: "Status",
      minWidth: 110,
      filterable: "text",
      cellRenderer: ({ value, data }) => data?.isDetailRow ? null : (
        <Badge
          variant="outline"
          className={value === "Posted"
            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
            : "border-slate-200 bg-slate-50 text-slate-600"}
        >
          {value}
        </Badge>
      ),
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "vendor",
      headerName: "Vendor",
      minWidth: 165,
      flex: 1.1,
      filterable: true,
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "branch",
      headerName: "Branch",
      minWidth: 110,
      filterable: true,
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "date",
      headerName: "Date",
      minWidth: 125,
      dataType: "date",
      filterable: "date",
      valueFormatter: params => fmtDate(String(params.value ?? "")),
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "poRef",
      headerName: "PO #",
      minWidth: 135,
      filterable: true,
      valueFormatter: params => params.value || "—",
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "lineItemCount",
      headerName: "Line Items",
      minWidth: 105,
      dataType: "number",
      decimals: 0,
      filterable: "number",
      valueFormatter: params => `${Number(params.value) || 0} item${Number(params.value) === 1 ? "" : "s"}`,
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "receivedValue",
      headerName: "Received Value",
      minWidth: 150,
      dataType: "currency",
      decimals: 3,
      filterable: "number",
      cellClass: "font-semibold",
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      colId: "actions",
      headerName: "Action",
      pinned: "right",
      width: 176,
      minWidth: 176,
      maxWidth: 176,
      sortable: false,
      filter: false,
      cellRenderer: ({ data }) => {
        if (!data || data.isDetailRow) return null;
        const canReturn = data.status === "Posted" && data.returnableCount > 0;
        const label = data.status !== "Posted"
          ? "Post receipt first"
          : data.returnableCount === 0
            ? "Fully returned"
            : "Record Return";
        return (
          <Button
            size="sm"
            className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
            disabled={!canReturn}
            data-testid={`button-record-return-${data.grnId}`}
            onClick={event => {
              event.stopPropagation();
              openReturnDialog(data.grn);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {label}
          </Button>
        );
      },
      getQuickFilterText: () => "",
    },
  ], [expandedGrnIds, openReturnDialog, toggleExpandedGrn]);

  const isFullWidthRow = useCallback(
    (params: { rowNode: { data?: GRNGridRow } }) => Boolean(params.rowNode.data?.isDetailRow),
    [],
  );
  const getGrnRowHeight = useCallback((params: { data?: GRNGridRow }) => {
    if (!params.data?.isDetailRow) return undefined;
    return 78 + Math.max(1, params.data.detailLines.length) * 32;
  }, []);
  const keepDetailsWithParents = useCallback((params: PostSortRowsParams<GRNGridRow>) => {
    const detailByParent = new Map<string, (typeof params.nodes)[number]>();
    const parentRows: typeof params.nodes = [];
    const orphanDetails: typeof params.nodes = [];
    for (const node of params.nodes) {
      const row = node.data;
      if (row?.isDetailRow && row.parentGridId) detailByParent.set(row.parentGridId, node);
      else if (!row?.isDetailRow) parentRows.push(node);
      else orphanDetails.push(node);
    }
    const ordered: typeof params.nodes = [];
    for (const parent of parentRows) {
      ordered.push(parent);
      const detail = parent.data?.gridId ? detailByParent.get(parent.data.gridId) : undefined;
      if (detail) ordered.push(detail);
    }
    ordered.push(...orphanDetails);
    params.nodes.splice(0, params.nodes.length, ...ordered);
  }, []);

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
            data-testid="input-grn-search"
          />
        </div>
      </div>

      {grnQuery.isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading goods receipt notes…</Card>
      ) : grnQuery.isError ? (
        <Card className="p-8 text-center text-sm text-destructive">Could not load goods receipt notes. Refresh the page and try again.</Card>
      ) : grns.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          No goods receipt notes found.
        </Card>
      ) : (
        <DataTable
          data={gridRows}
          columns={parentColumns}
          quickFilterText={search.trim()}
          floatingFilter
          showToolbar={false}
          enableExport={false}
          emptyMessage={search.trim() ? "No receipt notes match your search." : "No goods receipt notes found."}
          ariaLabel="Goods receipt notes"
          data-testid="table-goods-receipt-notes"
          getRowId={row => row.gridId}
          isFullWidthRow={isFullWidthRow}
          fullWidthCellRenderer={GRNDetailRowRenderer}
          getRowHeight={getGrnRowHeight}
          postSortRows={keepDetailsWithParents}
        />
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
          <Card className="p-4">
            <DataTable
              data={returns.map(note => ({
                ...note,
                itemsSummary: (note.lines ?? []).map(line => `${line.item} × ${fmtQty(numeric(line.returnedQty))} ${line.unit}`).join(", "),
                totalValueNum: numeric(note.totalValue),
              }))}
              columns={[
                { field: "no", headerName: "Return Note", filterable: true, minWidth: 120, cellClass: "font-semibold" },
                {
                  field: "status",
                  headerName: "Status",
                  filterable: true,
                  minWidth: 100,
                  cellRenderer: ({ value }: { value?: string }) =>
                    value ? <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">{value}</Badge> : null,
                },
                { field: "sourceGrnNo", headerName: "Source GRN", filterable: true, minWidth: 120, cellClass: "font-medium text-primary" },
                { field: "vendor", headerName: "Supplier", filterable: true, minWidth: 145, flex: 1.2 },
                { field: "branch", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-xs text-muted-foreground" },
                { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
                { field: "reason", headerName: "Reason", minWidth: 140 },
                { field: "itemsSummary", headerName: "Items", minWidth: 170, flex: 1.4, cellClass: "text-xs text-muted-foreground" },
                { field: "totalValueNum", headerName: "Value", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
              ]}
              exportFilename="grn_return_notes"
              ariaLabel="Recorded return notes"
              getRowId={(row) => String(row.id)}
            />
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

          <div className="native-table-scroll overflow-x-auto rounded-xl border">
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
        <DialogContent className="popup-detail-dialog min-w-0 w-[calc(100vw-2rem)] max-w-6xl max-h-[90vh] overflow-x-hidden overflow-y-auto rounded-2xl">
          <DialogHeader>
            <NavigationContextBreadcrumb destination="Goods Receipt Note Return" />
            <DialogTitle>{selectedReturn?.no}</DialogTitle>
            <DialogDescription>Supplier return note · {selectedReturn?.vendor}</DialogDescription>
          </DialogHeader>
          {selectedReturn && (
            <div className="space-y-4 py-2">
              <PopupDetailRow
                ariaLabel="Goods receipt return details"
                fields={[
                  { label: "Source GRN", value: selectedReturn.sourceGrnNo },
                  { label: "Branch", value: selectedReturn.branch },
                  { label: "Date", value: fmtDate(selectedReturn.date) },
                  { label: "Reason", value: selectedReturn.reason || "—" },
                  { label: "Notes", value: selectedReturn.remarks || "—" },
                  { label: "Status", value: selectedReturn.status },
                ]}
              />
              <div className="native-table-scroll overflow-x-auto rounded-lg border">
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
