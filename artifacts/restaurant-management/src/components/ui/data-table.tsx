import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  ModuleRegistry,
  themeQuartz,
  colorSchemeDark,
  type ColDef,
  type GridApi,
  type GridReadyEvent,
  type ICellRendererParams,
  type GetRowHeight,
  type IsFullWidthRow,
  type PostSortRows,
  type RowClickedEvent,
  type ValueFormatterParams,
} from "ag-grid-community";
import { ChevronDown, ChevronRight, Download, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GridColumnChooser } from "@/components/ui/grid-column-chooser";
import { useGridColumnManager } from "@/hooks/use-grid-column-preferences";
import { deriveGridId, extractColumnDescriptors } from "@/lib/grid-column-preferences";
import { cn } from "@/lib/utils";
import {
  buildCsvFilename,
  currencyValueFormatter,
  dateValueFormatter,
  financeDateFilterComparator,
  numberValueFormatter,
  percentValueFormatter,
} from "@/lib/table-formatters";

ModuleRegistry.registerModules([AllCommunityModule]);

export type DataTableDataType = "text" | "currency" | "number" | "percent" | "date";
export type GroupAggregationType = "sum" | "avg" | "count";

export interface DataTableColumn<T = any> extends ColDef<T> {
  /** Typed renderer props so custom cells retain row/value inference. */
  cellRenderer?: (params: ICellRendererParams<T>) => React.ReactNode;
  /** Semantic finance type: sets alignment, formatter, and default filter type. */
  dataType?: DataTableDataType;
  /** Enable filtering only on primary columns (false by default). */
  filterable?: boolean | "text" | "number" | "date";
  /** Currency code override when dataType === "currency" (defaults to "BHD"). */
  currencyCode?: string;
  /** Decimal places override for currency/number/percent columns. */
  decimals?: number;
  /** Exclude column (such as action buttons) from CSV export. */
  excludeFromExport?: boolean;
}

export interface DataTableProps<T extends Record<string, any> = Record<string, any>> {
  data: T[];
  columns: DataTableColumn<T>[];
  /** Base filename for CSV export (dated automatically as `<name>_YYYY-MM-DD.csv`). */
  exportFilename?: string;
  /** Show the built-in Export CSV button in the toolbar (default: true). */
  enableExport?: boolean;
  /** Show the top toolbar (default: true when export, grouping, or custom toolbar content is present). */
  showToolbar?: boolean;
  /** Optional custom content on the left side of the toolbar. */
  toolbarLeft?: React.ReactNode;
  /** Optional custom content on the right side of the toolbar (next to Export CSV). */
  toolbarRight?: React.ReactNode;
  /** Compact finance density by default. */
  density?: "compact" | "comfortable";
  /** Fixed CSS height (e.g. "520px") or "auto" to auto-size up to maxRowsBeforeScroll. */
  height?: string | number;
  /** Max height when height is "auto" and row count exceeds autoHeightThreshold. */
  maxHeight?: number;
  /** Row count above which auto height switches to scrollable sticky-header mode (default: 15). */
  autoHeightThreshold?: number;
  /** Optional field name or extractor to enable collapsible row grouping (Community-compatible). */
  groupBy?: (keyof T & string) | ((row: T) => string);
  /** Display header for the synthetic group column (default: "Group"). */
  groupByLabel?: string;
  /** Numeric aggregations computed for each group row: field -> "sum" | "avg" | "count". */
  groupAggregations?: Record<string, GroupAggregationType>;
  /** Whether groups start expanded (default: true). */
  defaultGroupsExpanded?: boolean;
  /** Pinned bottom summary/total rows. */
  pinnedBottomRowData?: Record<string, any>[];
  /** Enable floating filter inputs under primary column headers (default: false). */
  floatingFilter?: boolean;
  /** AG Grid quick filter text for the current row set. */
  quickFilterText?: string;
  /** Render selected rows as Community-compatible full-width rows. */
  isFullWidthRow?: IsFullWidthRow<T>;
  /** Custom renderer used for rows accepted by isFullWidthRow. */
  fullWidthCellRenderer?: React.ComponentType<ICellRendererParams<T>>;
  /** Optional variable row height callback. */
  getRowHeight?: GetRowHeight<T>;
  /** Optional post-sort ordering, for example keeping detail rows with their parent. */
  postSortRows?: PostSortRows<T>;
  /** Loading indicator state. */
  loading?: boolean;
  /** Message shown when data is empty. */
  emptyMessage?: string;
  /** Accessible label for the grid container. */
  ariaLabel?: string;
  /** Optional row click handler (ignored on synthetic group header rows). */
  onRowClicked?: (row: T, event: RowClickedEvent<any>) => void;
  /** Optional stable row ID extractor. */
  getRowId?: (row: T) => string;
  /** Expose the Community Grid API for page-specific filtered exports. */
  onGridApiReady?: (api: GridApi<T>) => void;
  /** Enable built-in AG Grid pagination (default: false). */
  pagination?: boolean;
  /** Number of rows per page when pagination is enabled (default: 20). */
  paginationPageSize?: number;
  /** Optional stable identifier for persisting per-user column preferences. */
  gridId?: string;
  /** Show the built-in Columns chooser and persist column layout per signed-in user (default: true). */
  enableColumnCustomization?: boolean;
  /** Additional CSS class on the outer container. */
  className?: string;
  /** Optional test ID on the outer container. */
  "data-testid"?: string;
}

interface InternalGroupRow {
  __isGroupRow: true;
  __groupKey: string;
  __groupLabel: string;
  __groupCount: number;
  [key: string]: any;
}

function isGroupRow(row: unknown): row is InternalGroupRow {
  return Boolean(row && typeof row === "object" && (row as InternalGroupRow).__isGroupRow === true);
}

export const financeLightTheme = themeQuartz.withParams({
  backgroundColor: "#ffffff",
  foregroundColor: "#0f172a",
  headerBackgroundColor: "#f8fafc",
  headerTextColor: "#334155",
  headerFontWeight: 600,
  headerFontSize: 12,
  fontSize: 12,
  fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
  borderColor: "#e2e8f0",
  rowBorder: { color: "#eef2f6", width: 1, style: "solid" },
  columnBorder: false,
  headerRowBorder: { color: "#cbd5e1", width: 1, style: "solid" },
  rowHoverColor: "#f1f5f9",
  selectedRowBackgroundColor: "#eff6ff",
  accentColor: "#2563eb",
  autoHeightMinBodyHeight: "0px",
  spacing: 4,
  cellHorizontalPaddingScale: 0.75,
  wrapperBorderRadius: 10,
});

export const financeDarkTheme = themeQuartz.withPart(colorSchemeDark).withParams({
  backgroundColor: "#0f172a",
  foregroundColor: "#e2e8f0",
  headerBackgroundColor: "#1e293b",
  headerTextColor: "#cbd5e1",
  headerFontWeight: 600,
  headerFontSize: 12,
  fontSize: 12,
  fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
  borderColor: "#334155",
  rowBorder: { color: "#1e293b", width: 1, style: "solid" },
  columnBorder: false,
  headerRowBorder: { color: "#334155", width: 1, style: "solid" },
  rowHoverColor: "#1e293b",
  selectedRowBackgroundColor: "#1e3a5f",
  accentColor: "#60a5fa",
  autoHeightMinBodyHeight: "0px",
  spacing: 4,
  cellHorizontalPaddingScale: 0.75,
  wrapperBorderRadius: 10,
});

export function useIsDarkMode(): boolean {
  const [dark, setDark] = useState(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark"),
  );
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      setDark(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

function resolveFilterConfig<T>(col: DataTableColumn<T>): Pick<ColDef<T>, "filter" | "filterParams"> {
  if (!col.filterable) {
    return { filter: col.filter ?? false, filterParams: col.filterParams };
  }
  const kind =
    typeof col.filterable === "string"
      ? col.filterable
      : col.dataType === "currency" || col.dataType === "number" || col.dataType === "percent"
        ? "number"
        : col.dataType === "date"
          ? "date"
          : "text";

  if (kind === "number") {
    return {
      filter: "agNumberColumnFilter",
      filterParams: col.filterParams ?? { buttons: ["reset"], closeOnApply: true },
    };
  }
  if (kind === "date") {
    return {
      filter: "agDateColumnFilter",
      filterParams: col.filterParams ?? {
        comparator: financeDateFilterComparator,
        buttons: ["reset"],
        closeOnApply: true,
      },
    };
  }
  return {
    filter: "agTextColumnFilter",
    filterParams: col.filterParams ?? { buttons: ["reset"], closeOnApply: true },
  };
}

function getNumericValue(row: Record<string, any>, field: string): number | null {
  const raw = row[field];
  if (raw === null || raw === undefined || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(num) ? num : null;
}

export function buildGroupedRows<T extends Record<string, any>>(
  rows: T[],
  groupBy: (keyof T & string) | ((row: T) => string),
  expandedGroups: Record<string, boolean>,
  defaultExpanded: boolean,
  aggregations?: Record<string, GroupAggregationType>,
): Array<T | InternalGroupRow> {
  const extract = typeof groupBy === "function" ? groupBy : (row: T) => String(row[groupBy] ?? "Uncategorized");
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const label = extract(row) || "Uncategorized";
    const list = buckets.get(label);
    if (list) list.push(row);
    else buckets.set(label, [row]);
  }

  const result: Array<T | InternalGroupRow> = [];
  for (const [label, groupRows] of buckets.entries()) {
    const groupKey = `group::${label}`;
    const groupRow: InternalGroupRow = {
      __isGroupRow: true,
      __groupKey: groupKey,
      __groupLabel: label,
      __groupCount: groupRows.length,
    };

    if (aggregations) {
      for (const [field, agg] of Object.entries(aggregations)) {
        if (agg === "count") {
          groupRow[field] = groupRows.length;
        } else {
          let sum = 0;
          let validCount = 0;
          for (const item of groupRows) {
            const val = getNumericValue(item, field);
            if (val !== null) {
              sum += val;
              validCount += 1;
            }
          }
          groupRow[field] = agg === "avg" ? (validCount > 0 ? sum / validCount : 0) : sum;
        }
      }
    }

    result.push(groupRow);
    const isExpanded = expandedGroups[groupKey] ?? defaultExpanded;
    if (isExpanded) {
      for (const item of groupRows) {
        result.push(item);
      }
    }
  }
  return result;
}

export function DataTable<T extends Record<string, any> = Record<string, any>>({
  data,
  columns,
  exportFilename = "table_export",
  enableExport = true,
  showToolbar,
  toolbarLeft,
  toolbarRight,
  density = "compact",
  height = "auto",
  maxHeight = 560,
  autoHeightThreshold = 15,
  groupBy,
  groupByLabel = "Group",
  groupAggregations,
  defaultGroupsExpanded = true,
  pinnedBottomRowData,
  floatingFilter = false,
  quickFilterText,
  isFullWidthRow,
  fullWidthCellRenderer,
  getRowHeight,
  postSortRows,
  loading = false,
  emptyMessage = "No records found.",
  ariaLabel = "Data table",
  onRowClicked,
  getRowId,
  onGridApiReady,
  pagination = false,
  paginationPageSize = 20,
  gridId,
  enableColumnCustomization = true,
  className,
  "data-testid": testId,
}: DataTableProps<T>) {
  const isDark = useIsDarkMode();
  const gridApiRef = useRef<GridApi | null>(null);
  const [visibleRowCount, setVisibleRowCount] = useState<number>(data.length);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = useCallback(
    (groupKey: string) => {
      setExpandedGroups((prev) => ({
        ...prev,
        [groupKey]: !(prev[groupKey] ?? defaultGroupsExpanded),
      }));
    },
    [defaultGroupsExpanded],
  );

  const allGroupKeys = useMemo(() => {
    if (!groupBy) return [];
    const extract = typeof groupBy === "function" ? groupBy : (row: T) => String(row[groupBy] ?? "Uncategorized");
    const keys = new Set<string>();
    for (const row of data) {
      keys.add(`group::${extract(row) || "Uncategorized"}`);
    }
    return Array.from(keys);
  }, [data, groupBy]);

  const setAllGroupsExpanded = useCallback(
    (expanded: boolean) => {
      const next: Record<string, boolean> = {};
      for (const key of allGroupKeys) next[key] = expanded;
      setExpandedGroups(next);
    },
    [allGroupKeys],
  );

  // Column filters hide group headers, so keep every group open while one is active.
  const [hasColumnFilter, setHasColumnFilter] = useState(false);
  const rowData = useMemo(() => {
    if (!groupBy) return data;
    return buildGroupedRows(data, groupBy, hasColumnFilter ? {} : expandedGroups, hasColumnFilter || defaultGroupsExpanded, groupAggregations);
  }, [data, groupBy, expandedGroups, defaultGroupsExpanded, groupAggregations, hasColumnFilter]);

  const gridTheme = useMemo(() => {
    const baseTheme = isDark ? financeDarkTheme : financeLightTheme;
    return rowData.length === 0
      ? baseTheme.withParams({ autoHeightMinBodyHeight: "48px" })
      : baseTheme;
  }, [isDark, rowData.length]);

  useEffect(() => {
    if (!gridApiRef.current) {
      setVisibleRowCount(data.length);
    }
  }, [data.length]);

  const normalizedColumns = useMemo<ColDef[]>(() => {
    const mapped: ColDef[] = columns.map((col) => {
      const {
        dataType,
        filterable,
        currencyCode,
        decimals,
        excludeFromExport,
        cellRenderer,
        valueFormatter,
        cellClass,
        headerClass,
        ...rest
      } = col;

      const isNumeric = dataType === "currency" || dataType === "number" || dataType === "percent";
      const isActionColumn = ["action", "actions"].includes(String(rest.colId ?? "").toLowerCase());
      const cellClassNames = Array.isArray(cellClass) ? cellClass.join(" ") : String(cellClass ?? "");
      const headerClassNames = Array.isArray(headerClass) ? headerClass.join(" ") : String(headerClass ?? "");
      const hasRightAlignedCellClass =
        /\btext-right\b|\bag-right-aligned-cell\b/.test(cellClassNames);
      const hasRightAlignedHeaderClass =
        /\bag-right-aligned-header\b/.test(headerClassNames);
      const isRightAligned =
        isNumeric ||
        rest.type === "rightAligned" ||
        rest.type === "numericColumn" ||
        hasRightAlignedCellClass ||
        hasRightAlignedHeaderClass;
      const filterConfig = resolveFilterConfig(col);

      let resolvedFormatter = valueFormatter;
      if (!resolvedFormatter) {
        if (dataType === "currency") {
          resolvedFormatter = currencyValueFormatter({
            currency: currencyCode ?? "BHD",
            decimals: decimals ?? 3,
          });
        } else if (dataType === "percent") {
          resolvedFormatter = percentValueFormatter(decimals ?? 1);
        } else if (dataType === "number") {
          resolvedFormatter = numberValueFormatter(decimals ?? 0);
        } else if (dataType === "date") {
          resolvedFormatter = dateValueFormatter();
        }
      }

      // Wrap custom cellRenderer when groupBy is active so group header rows render aggregated values cleanly
      const wrappedRenderer =
        groupBy && cellRenderer
          ? (params: ICellRendererParams) => {
              if (isGroupRow(params.data)) {
                const field = col.field as string | undefined;
                if (field && groupAggregations && field in groupAggregations) {
                  if (typeof resolvedFormatter === "function") {
                    return resolvedFormatter(params as unknown as ValueFormatterParams);
                  }
                  return params.value ?? "";
                }
                return null;
              }
              return typeof cellRenderer === "function" ? cellRenderer(params) : null;
            }
          : cellRenderer;

      const wrappedFormatter =
        groupBy && typeof resolvedFormatter === "function"
          ? (params: ValueFormatterParams) => {
              if (isGroupRow(params.data)) {
                const field = col.field as string | undefined;
                if (!field || !groupAggregations || !(field in groupAggregations)) return "";
                if (groupAggregations[field] === "count") {
                  return `${params.value ?? 0}`;
                }
              }
              return resolvedFormatter(params);
            }
          : resolvedFormatter;

      const resolvedCellRenderer = isActionColumn && typeof wrappedRenderer === "function"
        ? (params: ICellRendererParams) => {
            const content = wrappedRenderer(params);
            return content == null ? null : (
              <div className="flex h-full w-full min-w-0 items-center justify-end">
                {content}
              </div>
            );
          }
        : wrappedRenderer;

      return {
        ...rest,
        ...filterConfig,
        sortable: rest.sortable ?? !groupBy,
        valueFormatter: wrappedFormatter,
        cellRenderer: resolvedCellRenderer,
        type: isNumeric ? "numericColumn" : rest.type,
        headerClass: cn(
          (isRightAligned || isActionColumn) && "ag-right-aligned-header",
          headerClassNames,
        ),
        cellClass: (params) => {
          const base = typeof cellClass === "function" ? cellClass(params) : cellClass;
          return cn(
            isNumeric && "text-right font-mono tabular-nums",
            (isRightAligned || isActionColumn) && "ag-right-aligned-cell",
            isGroupRow(params.data) && "font-semibold",
            Array.isArray(base) ? base.join(" ") : base,
          );
        },
        // Store export flag in colDef context via headerComponentParams-free check using colId/field
        ...(excludeFromExport ? { suppressHeaderMenuButton: true } : {}),
      };
    });

    if (groupBy) {
      const groupCol: ColDef = {
        colId: "__group",
        headerName: groupByLabel,
        minWidth: 180,
        flex: 1.2,
        sortable: false,
        filter: false,
        pinned: "left",
        valueGetter: (params) => (isGroupRow(params.data) ? params.data.__groupLabel : ""),
        cellRenderer: (params: ICellRendererParams) => {
          if (!isGroupRow(params.data)) return null;
          const groupKey = params.data.__groupKey;
          const open = expandedGroups[groupKey] ?? defaultGroupsExpanded;
          return (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggleGroup(groupKey);
              }}
              aria-expanded={open}
              className="flex w-full items-center gap-1.5 text-left font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
            >
              {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{params.data.__groupLabel}</span>
              <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {params.data.__groupCount}
              </span>
            </button>
          );
        },
      };
      return [groupCol, ...mapped];
    }

    return mapped;
  }, [columns, groupBy, groupByLabel, groupAggregations, expandedGroups, defaultGroupsExpanded, toggleGroup]);

  const columnDescriptors = useMemo(
    () => extractColumnDescriptors(normalizedColumns),
    [normalizedColumns],
  );

  const resolvedGridId = useMemo(
    () =>
      deriveGridId({
        explicitGridId: gridId,
        ariaLabel,
        columnIds: columnDescriptors.map((col) => col.colId),
      }),
    [ariaLabel, columnDescriptors, gridId],
  );

  const columnManager = useGridColumnManager({
    gridId: resolvedGridId,
    descriptors: columnDescriptors,
    apiRef: gridApiRef,
    enabled: enableColumnCustomization,
  });

  const exportableColumnKeys = useMemo(() => {
    const keys: string[] = [];
    if (groupBy) keys.push("__group");
    for (const col of columns) {
      if (col.excludeFromExport || col.colId === "actions") continue;
      const key = col.colId ?? (typeof col.field === "string" ? col.field : undefined);
      if (key) keys.push(key);
    }
    return keys;
  }, [columns, groupBy]);

  const defaultColDef = useMemo<ColDef>(
    () => ({
      sortable: !groupBy,
      resizable: true,
      filter: false,
      floatingFilter,
      minWidth: 85,
      flex: 1,
    }),
    [floatingFilter, groupBy],
  );

  const syncVisibleCount = useCallback((api: GridApi) => {
    let count = 0;
    api.forEachNodeAfterFilter((node) => {
      if (!isGroupRow(node.data)) count += 1;
    });
    setVisibleRowCount(count);
  }, []);

  const handleGridReady = useCallback(
    (event: GridReadyEvent) => {
      gridApiRef.current = event.api;
      columnManager.onGridReady(event.api);
      syncVisibleCount(event.api);
      onGridApiReady?.(event.api as GridApi<T>);
      if (ariaLabel && containerRef.current) {
        const gridEl = containerRef.current.querySelector('[role="grid"]');
        if (gridEl) gridEl.setAttribute("aria-label", ariaLabel);
      }
    },
    [syncVisibleCount, ariaLabel, onGridApiReady, columnManager],
  );

  const handleExportCsv = useCallback(() => {
    const api = gridApiRef.current;
    if (!api) return;
    api.exportDataAsCsv({
      fileName: buildCsvFilename(exportFilename),
      columnKeys: exportableColumnKeys.length > 0 ? exportableColumnKeys : undefined,
      onlySelected: false,
      skipPinnedBottom: false,
      processCellCallback: (params) => {
        if (params.formatValue) {
          const formatted = params.formatValue(params.value);
          if (formatted !== null && formatted !== undefined) return formatted;
        }
        return params.value ?? "";
      },
    });
  }, [exportFilename, exportableColumnKeys]);

  const handleRowClicked = useCallback(
    (event: RowClickedEvent<any>) => {
      if (!event.data) return;
      if (isGroupRow(event.data)) {
        toggleGroup(event.data.__groupKey);
        return;
      }
      onRowClicked?.(event.data as T, event);
    },
    [onRowClicked, toggleGroup],
  );

  const useAutoHeight = height === "auto" && rowData.length <= autoHeightThreshold;
  const resolvedHeight =
    height !== "auto"
      ? typeof height === "number"
        ? `${height}px`
        : height
      : useAutoHeight
        ? undefined
        : `${maxHeight}px`;

  const rowHeight = density === "compact" ? 32 : 40;
  const headerHeight = density === "compact" ? 34 : 40;

  const shouldShowToolbar =
    showToolbar ?? Boolean(enableExport || groupBy || toolbarLeft || toolbarRight || enableColumnCustomization);

  const anyGroupCollapsed =
    groupBy && allGroupKeys.some((key) => !(expandedGroups[key] ?? defaultGroupsExpanded));

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ariaLabel || !containerRef.current) return;
    const gridEl = containerRef.current.querySelector('[role="grid"]');
    if (gridEl) gridEl.setAttribute("aria-label", ariaLabel);
  });

  return (
    <div
      ref={containerRef}
      className={cn("w-full min-w-0 max-w-full space-y-2", className)}
      data-testid={testId}
      aria-label={ariaLabel}
    >
      {shouldShowToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {toolbarLeft}
            <span className="tabular-nums">
              {visibleRowCount === data.length
                ? `${data.length} ${data.length === 1 ? "row" : "rows"}`
                : `${visibleRowCount} of ${data.length} rows`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {groupBy && allGroupKeys.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => setAllGroupsExpanded(Boolean(anyGroupCollapsed))}
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
                {anyGroupCollapsed ? "Expand all" : "Collapse all"}
              </Button>
            )}
            {toolbarRight}
            {enableColumnCustomization && (
              <GridColumnChooser
                columns={columnDescriptors}
                visibility={columnManager.visibility}
                onToggleColumn={columnManager.toggleColumn}
                onShowAll={columnManager.showAll}
                onHideAll={columnManager.hideAll}
                onResetToDefault={columnManager.resetToDefault}
              />
            )}
            {enableExport && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 px-2.5 text-xs"
                onClick={handleExportCsv}
                disabled={data.length === 0}
                data-testid="button-export-csv"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            )}
          </div>
        </div>
      )}

      <div
        className="data-table-scroll-region ag-row-scroll-region w-full min-w-0 max-w-full overscroll-contain rounded-xl border border-border bg-card"
        style={resolvedHeight ? { height: resolvedHeight } : undefined}
      >
        <AgGridReact
          theme={gridTheme}
          rowData={rowData}
          columnDefs={normalizedColumns}
          defaultColDef={defaultColDef}
          quickFilterText={quickFilterText}
          isFullWidthRow={isFullWidthRow}
          fullWidthCellRenderer={fullWidthCellRenderer}
          getRowHeight={getRowHeight}
          postSortRows={postSortRows}
          domLayout={useAutoHeight ? "autoHeight" : "normal"}
          rowHeight={rowHeight}
          headerHeight={headerHeight}
          pinnedBottomRowData={pinnedBottomRowData}
          {...(pagination
            ? {
                pagination: true,
                paginationPageSize,
                paginationPageSizeSelector: [10, 20, 50, 100],
              }
            : {})}
          loading={loading}
          animateRows={false}
          suppressCellFocus={false}
          enableCellTextSelection
          ensureDomOrder
          overlayNoRowsTemplate={`<span class="text-xs text-muted-foreground">${emptyMessage}</span>`}
          onGridReady={handleGridReady}
          onColumnVisible={() => columnManager.onColumnStateChanged(true)}
          onColumnMoved={() => columnManager.onColumnStateChanged(false)}
          onColumnResized={(e) => {
            if (e.finished) columnManager.onColumnStateChanged(false);
          }}
          onColumnPinned={() => columnManager.onColumnStateChanged(true)}
          onFilterChanged={(e) => {
            setHasColumnFilter(Object.keys(e.api.getFilterModel()).length > 0);
            syncVisibleCount(e.api);
          }}
          onModelUpdated={(e) => syncVisibleCount(e.api)}
          onRowClicked={handleRowClicked}
          getRowId={
            getRowId
              ? (params) => (isGroupRow(params.data) ? params.data.__groupKey : getRowId(params.data as T))
              : undefined
          }
          getRowStyle={(params) => {
            if (isGroupRow(params.data)) {
              return {
                backgroundColor: isDark ? "#1e293b" : "#f8fafc",
                fontWeight: 600,
              };
            }
            if (params.node.rowPinned === "bottom") {
              return {
                backgroundColor: isDark ? "#1e293b" : "#f1f5f9",
                fontWeight: 700,
              };
            }
            return undefined;
          }}
        />
      </div>
    </div>
  );
}
