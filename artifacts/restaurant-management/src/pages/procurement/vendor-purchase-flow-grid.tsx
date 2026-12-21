import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GridApi, ICellRendererParams, PostSortRows } from "ag-grid-community";
import { ChevronDown, ChevronRight, Download, ExternalLink, Eye, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { downloadCsv, fmtBHD, fmtDate, statusClass, type LedgerRow } from "@/lib/procurement-utils";

export const ACTIVITY_LABELS: Record<string, string> = {
  PurchaseOrder: "Purchase order",
  Receipt: "Goods receipt (GRN)",
  GoodsReturn: "Goods return",
  Invoice: "Supplier invoice",
  Payment: "Vendor payment",
  PurchaseReturn: "Purchase return / credit",
};

export type VendorFlow = {
  key: string;
  label: string;
  type: "Purchase flow" | "Receipt flow" | "Invoice flow" | "Standalone activity";
  branch: string;
  rows: LedgerRow[];
};

type FlowPosition = { commitment: number | null; grni: number; ap: number; paid: number };
type FlowDetailLine = {
  row: LedgerRow;
  stepLabel: string;
  dateLabel: string;
  refDisplay: string;
  statusDisplay: string;
  amountDisplay: string;
  journalDebitDisplay: string;
  journalCreditDisplay: string;
  poOpenDisplay: string;
  grniDisplay: string;
  apDisplay: string;
  paidDisplay: string;
  journalHref: string | null;
  journalLabel: string;
  sourceHref: string | undefined;
};

type PurchaseFlowGridRow = {
  gridId: string;
  parentGridId?: string;
  isDetailRow?: boolean;
  flowKey: string;
  flow: VendorFlow;
  flowLabel: string;
  branchLabel: string;
  transactionCount: number;
  documentApImpact: number;
  searchText: string;
  detailRows: FlowDetailLine[];
  onSelect: (row: LedgerRow) => void;
};

type PurchaseFlowGridProps = {
  flows: VendorFlow[];
  positions: Map<string, FlowPosition>;
  onSelect: (row: LedgerRow) => void;
  readable: (value: string) => string;
  sourceHref: (row: LedgerRow) => string | undefined;
  linkedReferences: (row: LedgerRow) => string;
  searchTextForRow: (row: LedgerRow) => string;
};

const csvHeaders = [
  "Step",
  "Date",
  "Reference / description",
  "Status / posting",
  "Amount",
  "Journal debit",
  "Journal credit",
  "PO open",
  "GRNI balance",
  "AP balance",
  "Cash / bank paid",
];

const safeKey = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "-");

function PurchaseFlowDetailRenderer({ data }: ICellRendererParams<PurchaseFlowGridRow>) {
  if (!data?.isDetailRow) return null;

  return (
    <div
      className="w-full min-w-0 bg-muted/10 px-3 py-2 sm:px-4"
      data-testid={`vendor-flow-${safeKey(data.flowKey)}`}
    >
      <div className="w-full min-w-0 overflow-x-auto rounded-lg border border-border bg-card">
        <table
          aria-label={`${data.flow.label} transactions`}
          className="w-full min-w-[1580px] border-collapse text-xs"
          data-testid={`table-vendor-flow-${safeKey(data.flowKey)}`}
        >
          <colgroup>
            <col style={{ width: 150 }} />
            <col style={{ width: 105 }} />
            <col style={{ width: 200 }} />
            <col style={{ width: 120 }} />
            <col style={{ width: 115 }} />
            <col style={{ width: 115 }} />
            <col style={{ width: 115 }} />
            <col style={{ width: 110 }} />
            <col style={{ width: 115 }} />
            <col style={{ width: 115 }} />
            <col style={{ width: 120 }} />
            <col style={{ width: 110 }} />
            <col style={{ width: 95 }} />
          </colgroup>
          <thead className="h-[34px] bg-muted/50 text-muted-foreground">
            <tr>
              {[
                "Step", "Date", "Reference / description", "Status / posting", "Amount",
                "Journal debit", "Journal credit", "PO open", "GRNI balance", "AP balance",
                "Cash / bank paid", "Journal", "Actions",
              ].map((heading, index) => (
                <th
                  key={heading}
                  className={`border-b border-r border-border px-3 py-0 text-left font-semibold last:border-r-0 ${index >= 4 && index <= 10 ? "text-right" : ""}`}
                  scope="col"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.detailRows.map(detail => (
              <tr
                key={detail.row.id}
                className="h-8 border-b border-border last:border-b-0"
                data-testid={`row-vendor-flow-transaction-${safeKey(detail.row.id)}`}
              >
                <td className="whitespace-nowrap border-r border-border px-3 py-0 font-medium">
                  {detail.stepLabel}
                </td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0">{detail.dateLabel}</td>
                <td className="border-r border-border px-3 py-0">
                  <button
                    type="button"
                    className="block max-w-full truncate text-left font-semibold text-primary hover:underline"
                    onClick={() => data.onSelect(detail.row)}
                    data-testid={`button-transaction-details-${detail.row.id}`}
                  >
                    {detail.refDisplay}
                  </button>
                </td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0">
                  <Badge variant="outline" className={statusClass(detail.statusDisplay)}>{detail.statusDisplay}</Badge>
                </td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono tabular-nums">{detail.amountDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono tabular-nums">{detail.journalDebitDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono tabular-nums">{detail.journalCreditDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono tabular-nums">{detail.poOpenDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono tabular-nums">{detail.grniDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono font-semibold tabular-nums">{detail.apDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0 text-right font-mono tabular-nums">{detail.paidDisplay}</td>
                <td className="whitespace-nowrap border-r border-border px-3 py-0">
                  {detail.journalHref
                    ? <a href={detail.journalHref} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{detail.journalLabel}</a>
                    : <span className="text-muted-foreground">{detail.row.kind === "PurchaseOrder" ? "No GL entry" : "—"}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-0">
                  <div className="flex h-full items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 text-muted-foreground hover:text-primary"
                      onClick={() => data.onSelect(detail.row)}
                      aria-label={`Details for ${detail.row.reference}`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span className="sr-only">Details</span>
                    </Button>
                    {detail.row.sourcePath && detail.sourceHref && (
                      <a
                        href={detail.sourceHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Source for ${detail.row.reference}`}
                        title="Open source"
                        className="inline-flex h-6 items-center rounded-md px-1.5 text-primary hover:bg-primary/5 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PurchaseFlowGrid({
  flows,
  positions,
  onSelect,
  readable,
  sourceHref,
  linkedReferences,
  searchTextForRow,
}: PurchaseFlowGridProps) {
  const initialFlowIds = flows.map(flow => flow.key);
  const [expandedFlowIds, setExpandedFlowIds] = useState<Set<string>>(() => new Set(initialFlowIds));
  const [quickFilterText, setQuickFilterText] = useState("");
  const gridApiRef = useRef<GridApi<PurchaseFlowGridRow> | null>(null);
  const knownFlowIds = useRef(new Set(initialFlowIds));
  const flowIdSignature = JSON.stringify(initialFlowIds);

  useEffect(() => {
    const nextFlowIds = new Set(flows.map(flow => flow.key));
    setExpandedFlowIds(current => {
      const next = new Set([...current].filter(id => nextFlowIds.has(id)));
      for (const id of nextFlowIds) {
        if (!knownFlowIds.current.has(id)) next.add(id);
      }
      return next;
    });
    knownFlowIds.current = nextFlowIds;
  }, [flowIdSignature]);

  const parentRows = useMemo<PurchaseFlowGridRow[]>(() => flows.map(flow => {
    const detailRows = flow.rows.map((row, index): FlowDetailLine => {
      const position = positions.get(row.id);
      const posted = row.postingStatus === "Posted";
      const displayStatus = row.displayStatus || row.status;
      const journalHref = row.journalId && row.journalNo
        ? `/finance/journal-entries?journal=${encodeURIComponent(row.journalId)}&from=all-vendors`
        : null;
      const currency = row.currency || "BHD";
      const amountDisplay = currency !== "BHD"
        ? `${currency} ${Number(row.amount ?? 0).toFixed(3)}`
        : fmtBHD(Number(row.amount ?? 0));
      const journalDebit = posted ? (row.journalDebit ?? 0) : null;
      const journalCredit = posted ? (row.journalCredit ?? 0) : null;
      const poOpen = position?.commitment ?? null;
      const grni = position ? position.grni : null;
      const ap = position ? position.ap : null;
      const paid = position ? position.paid : null;
      return {
        row,
        stepLabel: `Step ${index + 1} · ${ACTIVITY_LABELS[row.kind] ?? row.kind}`,
        dateLabel: fmtDate(row.date),
        refDisplay: readable(row.reference),
        statusDisplay: displayStatus,
        amountDisplay,
        journalDebitDisplay: journalDebit == null ? "—" : fmtBHD(Number(journalDebit)),
        journalCreditDisplay: journalCredit == null ? "—" : fmtBHD(Number(journalCredit)),
        poOpenDisplay: poOpen == null ? "Review" : fmtBHD(Number(poOpen)),
        grniDisplay: grni == null ? "—" : fmtBHD(Number(grni)),
        apDisplay: ap == null ? "—" : fmtBHD(Number(ap)),
        paidDisplay: paid == null ? "—" : fmtBHD(Number(paid)),
        journalHref,
        journalLabel: readable(row.journalNo || ""),
        sourceHref: sourceHref(row),
      };
    });
    const flowImpact = flow.rows.reduce((sum, row) => sum + row.balanceImpact, 0);
    const searchText = [
      flow.label,
      flow.type,
      flow.branch || "Branch not assigned",
      ...flow.rows.map(row => [
        searchTextForRow(row),
        linkedReferences(row),
        row.reference,
        row.description,
        row.status,
        row.displayStatus,
        row.kind,
        row.vendorName,
        row.branch,
        row.journalNo,
      ].join(" ")),
    ].join(" ");
    return {
      gridId: flow.key,
      flowKey: flow.key,
      flow,
      flowLabel: flow.label,
      branchLabel: flow.branch || "Branch not assigned",
      transactionCount: flow.rows.length,
      documentApImpact: flowImpact,
      searchText,
      detailRows,
      onSelect,
    };
  }), [flows, positions, readable, sourceHref, linkedReferences, searchTextForRow, onSelect]);

  const rowData = useMemo<PurchaseFlowGridRow[]>(() => parentRows.flatMap(parent => {
    if (!expandedFlowIds.has(parent.flowKey)) return [parent];
    return [
      parent,
      {
        ...parent,
        gridId: `detail:${parent.gridId}`,
        parentGridId: parent.gridId,
        isDetailRow: true,
      },
    ];
  }), [expandedFlowIds, parentRows]);

  const toggleFlow = useCallback((flowKey: string) => {
    setExpandedFlowIds(current => {
      const next = new Set(current);
      if (next.has(flowKey)) next.delete(flowKey);
      else next.add(flowKey);
      return next;
    });
  }, []);

  const columns = useMemo<DataTableColumn<PurchaseFlowGridRow>[]>(() => [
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
        const expanded = expandedFlowIds.has(data.flowKey);
        return (
          <button
            type="button"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${data.flowLabel}`}
            aria-expanded={expanded}
            data-testid={`button-toggle-vendor-flow-${safeKey(data.flowKey)}`}
            onClick={event => {
              event.stopPropagation();
              toggleFlow(data.flowKey);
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
      field: "flowLabel",
      headerName: "Flow / Document #",
      minWidth: 190,
      flex: 1.4,
      filterable: true,
      cellClass: "font-semibold text-primary",
      cellRenderer: ({ data }) => data && !data.isDetailRow
        ? <span title={`${data.flow.type} · ${data.flowLabel}`} className="block truncate">{data.flow.type.toUpperCase()} · {data.flowLabel}</span>
        : null,
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "branchLabel",
      headerName: "Branch",
      minWidth: 125,
      filterable: true,
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "transactionCount",
      headerName: "Transactions",
      minWidth: 125,
      dataType: "number",
      decimals: 0,
      filterable: "number",
      valueFormatter: ({ value }) => `${Number(value) || 0} transaction${Number(value) === 1 ? "" : "s"}`,
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
    {
      field: "documentApImpact",
      headerName: "Document AP Impact",
      minWidth: 175,
      dataType: "currency",
      filterable: "number",
      cellClass: ({ value }) => Number(value) < 0
        ? "font-semibold text-emerald-700"
        : Number(value) > 0 ? "font-semibold text-amber-700" : "font-semibold",
      valueFormatter: ({ value }) => {
        const amount = Number(value ?? 0);
        return `${amount > 0 ? "+" : amount < 0 ? "−" : ""}${fmtBHD(Math.abs(amount))}`;
      },
      getQuickFilterText: params => params.data?.searchText ?? "",
    },
  ], [expandedFlowIds, toggleFlow]);

  const isFullWidthRow = useCallback(
    (params: { rowNode: { data?: PurchaseFlowGridRow } }) => Boolean(params.rowNode.data?.isDetailRow),
    [],
  );
  const getRowHeight = useCallback(
    (params: { data?: PurchaseFlowGridRow }) => params.data?.isDetailRow
      ? 54 + Math.max(1, params.data.detailRows.length) * 32
      : undefined,
    [],
  );
  const keepDetailsWithParents: PostSortRows<PurchaseFlowGridRow> = params => {
    const detailsByParent = new Map<string, typeof params.nodes[number]>();
    const parentNodes: typeof params.nodes = [];
    const otherNodes: typeof params.nodes = [];
    for (const node of params.nodes) {
      if (node.data?.isDetailRow && node.data.parentGridId) detailsByParent.set(node.data.parentGridId, node);
      else if (node.data && !node.data.isDetailRow) parentNodes.push(node);
      else otherNodes.push(node);
    }
    const ordered: typeof params.nodes = [];
    for (const parent of parentNodes) {
      ordered.push(parent);
      const detail = parent.data ? detailsByParent.get(parent.data.gridId) : undefined;
      if (detail) ordered.push(detail);
    }
    ordered.push(...otherNodes);
    params.nodes.splice(0, params.nodes.length, ...ordered);
  };
  const captureGridApi = useCallback((api: GridApi<PurchaseFlowGridRow>) => {
    gridApiRef.current = api;
  }, []);
  const exportVisibleFlows = () => {
    const api = gridApiRef.current;
    if (!api) return;
    const visibleRows: PurchaseFlowGridRow[] = [];
    api.forEachNodeAfterFilterAndSort(node => {
      if (node.data && !node.data.isDetailRow) visibleRows.push(node.data);
    });
    downloadCsv("vendor-purchase-flows", [
      csvHeaders,
      ...visibleRows.flatMap(parent => parent.detailRows.map(detail => [
        detail.stepLabel,
        detail.dateLabel,
        detail.refDisplay,
        detail.statusDisplay,
        detail.amountDisplay,
        detail.journalDebitDisplay,
        detail.journalCreditDisplay,
        detail.poOpenDisplay,
        detail.grniDisplay,
        detail.apDisplay,
        detail.paidDisplay,
      ])),
    ]);
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-xs tabular-nums text-muted-foreground">
          {flows.length} {flows.length === 1 ? "purchase flow" : "purchase flows"}
        </span>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search purchase flows"
              data-testid="input-purchase-flow-search"
              value={quickFilterText}
              onChange={event => setQuickFilterText(event.target.value)}
              placeholder="Search documents, branch, status…"
              className="h-9 rounded-xl pl-9"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 shrink-0 gap-1.5"
            onClick={exportVisibleFlows}
            disabled={flows.length === 0}
            data-testid="button-export-purchase-flows"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>
      <DataTable
        data={rowData}
        columns={columns}
        quickFilterText={quickFilterText}
        floatingFilter
        showToolbar={false}
        enableExport={false}
        height="auto"
        maxHeight={560}
        autoHeightThreshold={8}
        emptyMessage={quickFilterText.trim() ? "No purchase flows match your search." : "No purchase flows found."}
        ariaLabel="Purchase flows"
        data-testid="table-purchase-flows"
        getRowId={row => row.gridId}
        isFullWidthRow={isFullWidthRow}
        fullWidthCellRenderer={PurchaseFlowDetailRenderer}
        getRowHeight={getRowHeight}
        postSortRows={keepDetailsWithParents}
        onGridApiReady={captureGridApi}
      />
    </div>
  );
}
