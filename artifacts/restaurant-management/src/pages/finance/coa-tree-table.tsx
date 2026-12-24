import { useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { AgGridReact } from "ag-grid-react";
import type { ColDef, GridApi, GridReadyEvent, ICellRendererParams, RowClassParams, RowStyle } from "ag-grid-community";
import { ChevronDown, ChevronRight, Edit2, FolderTree, History, Plus, Power, SlidersHorizontal, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { financeDarkTheme, financeLightTheme, useIsDarkMode } from "@/components/ui/data-table";
import { GridColumnChooser } from "@/components/ui/grid-column-chooser";
import { useGridColumnManager } from "@/hooks/use-grid-column-preferences";
import { extractColumnDescriptors } from "@/lib/grid-column-preferences";
import { type AccountNode, LEVEL_NAMES, isGroupNode, newCodeLabel } from "@/lib/account-hierarchy";

type Props = {
  nodes: AccountNode[];
  expanded: Record<string, boolean>;
  forceExpanded: boolean;
  toolbarDescription: string;
  toolbarActions: ReactNode;
  onToggle: (id: string, open: boolean) => void;
  typeColors: Record<string, string>;
  onOpenDetails: (account: any) => void;
  onEdit: (account: any) => void;
  onToggleStatus: (account: any) => void;
  onDeactivate: (account: any) => void;
  onAddChild: (account: any) => void;
  onHistory: (account: any) => void;
  onDimensions: (account: any) => void;
};

type TreeRow = {
  id: string;
  account: any;
  node: AccountNode;
  depth: number;
  level: number;
  group: boolean;
  open: boolean;
  balance: number;
};

const LEVEL_TINT: Record<number, string> = {
  1: "bg-indigo-100 text-indigo-700 border-indigo-200",
  2: "bg-sky-100 text-sky-700 border-sky-200",
  3: "bg-amber-100 text-amber-800 border-amber-200",
  4: "bg-emerald-100 text-emerald-700 border-emerald-200",
};

/** Group balances roll up the posting accounts beneath them. */
function rolledBalance(node: AccountNode): number {
  if (!isGroupNode(node.account)) return Number(node.account.balance ?? 0);
  return node.children.reduce((sum, child) => sum + rolledBalance(child), 0);
}

const formatBalance = (value: number) =>
  `BHD ${value.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;

/**
 * Four-level Chart of Accounts tree (Class → Group → Account Head → Posting account)
 * rendered with AG Grid. Rows are flattened from the stored tree so expand/collapse
 * state stays with the page and works in AG Grid Community.
 */
export function CoaTreeTable(props: Props) {
  const isDark = useIsDarkMode();
  const gridApiRef = useRef<GridApi | null>(null);
  const rows = useMemo(() => {
    const result: TreeRow[] = [];
    const walk = (nodes: AccountNode[], depth: number) => {
      for (const node of nodes) {
        const account = node.account;
        const id = String(account.id);
        const group = isGroupNode(account);
        const open = props.forceExpanded || (props.expanded[id] ?? false);
        result.push({ id, account, node, depth, group, open, level: Number(account.hierarchy_level ?? depth + 1), balance: rolledBalance(node) });
        if (open && node.children.length) walk(node.children, depth + 1);
      }
    };
    walk(props.nodes, 0);
    return result;
  }, [props.nodes, props.expanded, props.forceExpanded]);

  const columns = useMemo<ColDef<TreeRow>[]>(() => [
    {
      headerName: "Account",
      colId: "account",
      pinned: "left",
      minWidth: 360,
      flex: 2,
      valueGetter: params => params.data?.account.name,
      cellRenderer: ({ data }: ICellRendererParams<TreeRow>) => {
        if (!data) return null;
        const { account, node, group, open, level, depth, id } = data;
        return (
          <div className="flex h-full items-center gap-1.5" style={{ paddingLeft: depth * 20 }} data-testid={`row-account-${id}`}>
            {group ? (
              <button
                type="button"
                aria-label={`${open ? "Collapse" : "Expand"} ${account.name}`}
                aria-expanded={open}
                data-testid={`button-toggle-${id}`}
                disabled={props.forceExpanded || node.children.length === 0}
                onClick={() => props.onToggle(id, !open)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-muted disabled:opacity-40"
              >
                {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
            ) : <span className="w-6 shrink-0" />}
            {group && <FolderTree className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
            <div className="min-w-0 leading-tight">
              {group ? (
                <span className={`block truncate ${level === 1 ? "font-bold uppercase tracking-wide" : "font-semibold"}`}>{account.name}</span>
              ) : (
                <button
                  type="button"
                  aria-label={`View account activity and linked goods receipt notes for ${account.name}`}
                  data-testid={`button-account-details-${id}`}
                  onClick={() => props.onOpenDetails(account)}
                  className="block max-w-full truncate rounded-sm text-left font-medium hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {account.name}
                </button>
              )}
              {group && (
                <span className="block text-[11px] text-muted-foreground">
                  {node.postingCount} posting account{node.postingCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      headerName: "Level",
      colId: "level",
      width: 128,
      valueGetter: params => params.data ? `L${params.data.level} ${LEVEL_NAMES[params.data.level] ?? "Group"}` : "",
      cellRenderer: ({ data }: ICellRendererParams<TreeRow>) => data ? (
        <Badge variant="outline" className={`text-[11px] font-medium ${LEVEL_TINT[data.level] ?? ""}`}>
          L{data.level} · {LEVEL_NAMES[data.level] ?? "Group"}
        </Badge>
      ) : null,
    },
    {
      headerName: "Account Code",
      colId: "newCode",
      width: 104,
      valueGetter: params => params.data ? newCodeLabel(params.data.account) : "",
      cellClass: params => `font-mono ${params.data?.group ? "text-muted-foreground" : "font-semibold text-primary"}`,
    },
    {
      headerName: "Type",
      colId: "type",
      width: 150,
      valueGetter: params => params.data?.account.type,
      cellRenderer: ({ data }: ICellRendererParams<TreeRow>) => data ? (
        <Badge variant="outline" className={`text-xs ${props.typeColors[data.account.type] || ""}`}>{data.account.type}</Badge>
      ) : null,
    },
    {
      headerName: "Classification",
      colId: "classification",
      minWidth: 150,
      flex: 1,
      valueGetter: params => params.data?.group ? "" : params.data?.account.classification || "Needs review",
      valueFormatter: params => params.value || "—",
    },
    { headerName: "Branch", colId: "branch", width: 130, valueGetter: params => params.data?.account.branch },
    {
      headerName: "Balance",
      colId: "balance",
      width: 140,
      type: "rightAligned",
      headerClass: "ag-right-aligned-header",
      valueGetter: params => params.data?.balance ?? 0,
      valueFormatter: params => formatBalance(Number(params.value ?? 0)),
      cellClass: params => params.data?.group ? "font-bold" : "font-semibold",
      cellStyle: { justifyContent: "flex-end", textAlign: "right" },
    },
    {
      headerName: "Status",
      colId: "status",
      width: 104,
      valueGetter: params => params.data?.account.status,
      cellRenderer: ({ data }: ICellRendererParams<TreeRow>) => data ? (
        <Badge variant="outline" className={`text-xs ${data.account.status === "Active" ? "bg-emerald-100 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
          {data.account.status}
        </Badge>
      ) : null,
    },
    {
      headerName: "Actions",
      colId: "actions",
      pinned: "right",
      width: 196,
      headerClass: "ag-right-aligned-header",
      cellClass: "ag-right-aligned-cell",
      cellRenderer: ({ data }: ICellRendererParams<TreeRow>) => {
        if (!data) return null;
        const { account: acc, group, level } = data;
        const childLabel = LEVEL_NAMES[level + 1]?.toLowerCase() ?? "account";
        return (
          <div className="flex h-full w-full items-center justify-end gap-1">
            {group && level < 4 && (
              <Button size="icon" variant="ghost" title={`Add ${childLabel}`} aria-label={`Add account under ${acc.name}`} onClick={() => props.onAddChild(acc)} className="h-7 w-7"><Plus className="w-3.5 h-3.5" /></Button>
            )}
            <Button size="icon" variant="ghost" title="Edit or move" aria-label={`Edit ${acc.name}`} onClick={() => props.onEdit(acc)} className="h-7 w-7"><Edit2 className="w-3.5 h-3.5" /></Button>
            {!group && (
              <Button size="icon" variant="ghost" title="Financial dimensions" aria-label={`Financial dimensions for ${acc.name}`} onClick={() => props.onDimensions(acc)} className="h-7 w-7"><SlidersHorizontal className="w-3.5 h-3.5" /></Button>
            )}
            <Button size="icon" variant="ghost" title="Change history" aria-label={`Change history for ${acc.name}`} onClick={() => props.onHistory(acc)} className="h-7 w-7"><History className="w-3.5 h-3.5" /></Button>
            <Button size="icon" variant="ghost" title={acc.status === "Active" ? "Deactivate" : "Activate"} aria-label={`${acc.status === "Active" ? "Deactivate" : "Activate"} ${acc.name}`} onClick={() => props.onToggleStatus(acc)} className="h-7 w-7">
              <Power className="w-3.5 h-3.5" />
            </Button>
            <Button size="icon" variant="ghost" title="Delete (deactivates and keeps history)" aria-label={`Delete ${acc.name}`} onClick={() => props.onDeactivate(acc)} className="h-7 w-7 text-destructive hover:text-destructive"><Trash2 className="w-3.5 h-3.5" /></Button>
          </div>
        );
      },
    },
  ], [props]);

  const rowStyle = (params: RowClassParams<TreeRow>): RowStyle | undefined => {
    const data = params.data;
    if (!data?.group) return undefined;
    const light: Record<number, string> = { 1: "#eef2ff", 2: "#f8fafc", 3: "#fcfcfd" };
    const dark: Record<number, string> = { 1: "#1e1b4b", 2: "#1e293b", 3: "#172033" };
    return { backgroundColor: (isDark ? dark : light)[data.level] };
  };
  const useAutoHeight = rows.length <= 15;
  const gridTheme = useMemo(() => {
    const baseTheme = isDark ? financeDarkTheme : financeLightTheme;
    return rows.length === 0
      ? baseTheme.withParams({ autoHeightMinBodyHeight: "48px" })
      : baseTheme;
  }, [isDark, rows.length]);

  const columnDescriptors = useMemo(() => extractColumnDescriptors(columns as ColDef[]), [columns]);
  const columnManager = useGridColumnManager({
    gridId: "finance.coa-tree",
    descriptors: columnDescriptors,
    apiRef: gridApiRef,
    enabled: true,
  });

  const handleGridReady = (event: GridReadyEvent) => {
    gridApiRef.current = event.api;
    columnManager.onGridReady(event.api);
  };

  return (
    <div className="w-full min-w-0 max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted/20 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 basis-[22rem] items-center gap-3">
          <p
            className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
            title={props.toolbarDescription}
          >
            {props.toolbarDescription}
          </p>
          <span className="shrink-0 border-l border-border pl-3 text-xs tabular-nums text-muted-foreground">
            {rows.length} {rows.length === 1 ? "row" : "rows"}
          </span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {props.toolbarActions}
          <GridColumnChooser
            columns={columnDescriptors}
            visibility={columnManager.visibility}
            onToggleColumn={columnManager.toggleColumn}
            onShowAll={columnManager.showAll}
            onHideAll={columnManager.hideAll}
            onResetToDefault={columnManager.resetToDefault}
          />
        </div>
      </div>
      <div
        className="ag-row-scroll-region w-full min-w-0 max-w-full overscroll-contain"
        role="region"
        aria-label="Chart of accounts hierarchy"
        style={useAutoHeight ? undefined : { height: "min(70vh, 560px)" }}
      >
        <AgGridReact
          theme={gridTheme}
          rowData={rows}
          columnDefs={columns}
          defaultColDef={{ sortable: false, resizable: true, suppressHeaderMenuButton: true }}
          getRowId={params => (params.data as TreeRow).id}
          getRowStyle={rowStyle}
          domLayout={useAutoHeight ? "autoHeight" : "normal"}
          rowHeight={44}
          headerHeight={38}
          suppressColumnVirtualisation
          suppressCellFocus
          enableCellTextSelection
          ensureDomOrder
          animateRows={false}
          onGridReady={handleGridReady}
          onColumnVisible={() => columnManager.onColumnStateChanged(true)}
          onColumnMoved={() => columnManager.onColumnStateChanged(false)}
          onColumnResized={(e) => {
            if (e.finished) columnManager.onColumnStateChanged(false);
          }}
          onColumnPinned={() => columnManager.onColumnStateChanged(true)}
          overlayNoRowsTemplate='<span class="text-xs text-muted-foreground">No accounts found</span>'
        />
      </div>
    </div>
  );
}
