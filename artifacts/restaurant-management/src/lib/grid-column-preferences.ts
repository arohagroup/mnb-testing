import type { ColDef, ColumnState } from "ag-grid-community";

export interface SavedGridColumnEntry {
  colId: string;
  hide?: boolean;
  width?: number | null;
  flex?: number | null;
  pinned?: "left" | "right" | null;
}

export interface SavedGridColumnState {
  version: 1;
  columns: SavedGridColumnEntry[];
}

export interface GridColumnDescriptor {
  colId: string;
  headerName: string;
  defaultHide: boolean;
  defaultPinned: "left" | "right" | null;
  defaultWidth?: number;
  defaultFlex?: number;
}

function slugifySegment(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function normalizePathname(pathname: string): string {
  const cleaned = pathname
    .split("?")[0]
    .split("#")[0]
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "root";
  const segments = cleaned
    .split("/")
    .filter((segment) => {
      if (!segment) return false;
      // Drop UUIDs or purely numeric record IDs so detail routes share one grid preference
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return false;
      if (/^\d+$/.test(segment)) return false;
      return true;
    })
    .map(slugifySegment)
    .filter(Boolean);
  return segments.join(".") || "root";
}

export function deriveGridId(options: {
  explicitGridId?: string;
  pathname?: string;
  ariaLabel?: string;
  columnIds: string[];
}): string {
  if (options.explicitGridId?.trim()) {
    return options.explicitGridId.trim().replace(/[^a-zA-Z0-9._:-]+/g, "-").slice(0, 180);
  }
  const routeKey = normalizePathname(
    options.pathname ?? (typeof window !== "undefined" ? window.location.pathname : ""),
  );
  const labelSlug = options.ariaLabel && options.ariaLabel !== "Data table"
    ? slugifySegment(options.ariaLabel)
    : "";
  const suffix = labelSlug || slugifySegment(options.columnIds.slice(0, 6).join("-")) || "grid";
  return `${routeKey}::${suffix}`.slice(0, 180);
}

function friendlyColumnLabel(colId: string, headerName?: string): string {
  const trimmed = String(headerName ?? "").trim();
  if (trimmed) return trimmed;
  if (colId.toLowerCase() === "actions" || colId.toLowerCase() === "action") return "Actions";
  if (colId === "__group") return "Group";
  return colId
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function extractColumnDescriptors(colDefs: ColDef[]): GridColumnDescriptor[] {
  const descriptors: GridColumnDescriptor[] = [];
  const seen = new Set<string>();

  for (const col of colDefs) {
    const rawId = col.colId ?? (typeof col.field === "string" ? col.field : undefined);
    if (!rawId) continue;
    const colId = String(rawId);
    if (seen.has(colId)) continue;
    seen.add(colId);

    const pinned = col.pinned === "left" || col.pinned === "right" ? col.pinned : null;
    descriptors.push({
      colId,
      headerName: friendlyColumnLabel(colId, col.headerName),
      defaultHide: Boolean(col.hide),
      defaultPinned: pinned,
      defaultWidth: typeof col.width === "number" ? col.width : undefined,
      defaultFlex: typeof col.flex === "number" ? col.flex : undefined,
    });
  }

  return descriptors;
}

export function buildDefaultColumnState(descriptors: GridColumnDescriptor[]): ColumnState[] {
  return descriptors.map((col) => ({
    colId: col.colId,
    hide: col.defaultHide,
    pinned: col.defaultPinned,
    width: col.defaultWidth ?? null,
    flex: col.defaultFlex ?? null,
  }));
}

/**
 * Merges a user's saved column state with the grid's current column definitions:
 * - Removed columns are silently dropped.
 * - Newly added columns follow their grid default (`defaultHide`, `defaultPinned`).
 * - Sort and filter fields are intentionally omitted so column visibility never disturbs them.
 */
export function mergeSavedColumnState(
  descriptors: GridColumnDescriptor[],
  savedState: SavedGridColumnState | null | undefined,
): ColumnState[] {
  if (!savedState || !Array.isArray(savedState.columns) || savedState.columns.length === 0) {
    return buildDefaultColumnState(descriptors);
  }

  const descriptorById = new Map(descriptors.map((d) => [d.colId, d]));
  const merged: ColumnState[] = [];
  const seen = new Set<string>();

  for (const entry of savedState.columns) {
    const desc = descriptorById.get(entry.colId);
    if (!desc || seen.has(entry.colId)) continue;
    seen.add(entry.colId);

    const stateItem: ColumnState = {
      colId: desc.colId,
      hide: typeof entry.hide === "boolean" ? entry.hide : desc.defaultHide,
    };
    if (entry.pinned === "left" || entry.pinned === "right" || entry.pinned === null) {
      stateItem.pinned = entry.pinned;
    } else {
      stateItem.pinned = desc.defaultPinned;
    }
    if (typeof entry.width === "number" && Number.isFinite(entry.width) && entry.width > 0) {
      stateItem.width = entry.width;
    }
    if (typeof entry.flex === "number" && Number.isFinite(entry.flex)) {
      stateItem.flex = entry.flex;
    } else if (entry.flex === null) {
      stateItem.flex = null;
    }
    merged.push(stateItem);
  }

  // Insert newly added columns using their grid defaults, placing non-right-pinned columns before trailing right-pinned actions.
  const trailingRightIndex = merged.findIndex((item) => item.pinned === "right");
  let insertCursor = trailingRightIndex === -1 ? merged.length : trailingRightIndex;

  for (const desc of descriptors) {
    if (seen.has(desc.colId)) continue;
    const newItem: ColumnState = {
      colId: desc.colId,
      hide: desc.defaultHide,
      pinned: desc.defaultPinned,
      ...(desc.defaultWidth !== undefined ? { width: desc.defaultWidth } : {}),
      ...(desc.defaultFlex !== undefined ? { flex: desc.defaultFlex } : {}),
    };
    if (desc.defaultPinned === "right") {
      merged.push(newItem);
    } else {
      merged.splice(insertCursor, 0, newItem);
      insertCursor += 1;
    }
  }

  // The row-actions column is always last with its grid pinning, whatever an older layout saved.
  const actions = merged.findIndex((item) => item.colId === "actions");
  if (actions !== -1) {
    const [item] = merged.splice(actions, 1);
    merged.push({ ...item, pinned: descriptorById.get("actions")!.defaultPinned });
  }

  return merged;
}

export function captureColumnState(
  apiState: ColumnState[],
  descriptors: GridColumnDescriptor[],
): SavedGridColumnState {
  const validIds = new Set(descriptors.map((d) => d.colId));
  const columns: SavedGridColumnEntry[] = [];
  const seen = new Set<string>();

  for (const item of apiState) {
    if (!item.colId || !validIds.has(item.colId) || seen.has(item.colId)) continue;
    seen.add(item.colId);

    const entry: SavedGridColumnEntry = {
      colId: item.colId,
      hide: Boolean(item.hide),
      pinned: item.pinned === "left" || item.pinned === "right" ? item.pinned : null,
    };
    if (typeof item.width === "number" && Number.isFinite(item.width) && item.width > 0) {
      entry.width = Math.round(item.width);
    }
    if (typeof item.flex === "number" && Number.isFinite(item.flex)) {
      entry.flex = item.flex;
    } else if (item.flex === null) {
      entry.flex = null;
    }
    columns.push(entry);
  }

  return { version: 1, columns };
}

export function visibilityMapFromState(
  descriptors: GridColumnDescriptor[],
  state: ColumnState[],
): Record<string, boolean> {
  const stateById = new Map(state.map((s) => [s.colId, s]));
  const result: Record<string, boolean> = {};
  for (const desc of descriptors) {
    const item = stateById.get(desc.colId);
    result[desc.colId] = item ? !item.hide : !desc.defaultHide;
  }
  return result;
}
