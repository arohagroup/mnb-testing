import { describe, expect, it } from "vitest";
import {
  buildDefaultColumnState,
  captureColumnState,
  deriveGridId,
  extractColumnDescriptors,
  mergeSavedColumnState,
  visibilityMapFromState,
  type SavedGridColumnState,
} from "./grid-column-preferences";

describe("grid-column-preferences", () => {
  const sampleDefs = [
    { field: "date", headerName: "Date", width: 110 },
    { field: "hierarchy", headerName: "Class / Group / Head", hide: true },
    { field: "account", headerName: "Account", flex: 1.5 },
    { colId: "actions", headerName: "", pinned: "right" as const, width: 140 },
  ];

  it("extracts descriptors with default visibility, pinning, and friendly fallback labels", () => {
    const descriptors = extractColumnDescriptors(sampleDefs);
    expect(descriptors).toEqual([
      { colId: "date", headerName: "Date", defaultHide: false, defaultPinned: null, defaultWidth: 110, defaultFlex: undefined },
      { colId: "hierarchy", headerName: "Class / Group / Head", defaultHide: true, defaultPinned: null, defaultWidth: undefined, defaultFlex: undefined },
      { colId: "account", headerName: "Account", defaultHide: false, defaultPinned: null, defaultWidth: undefined, defaultFlex: 1.5 },
      { colId: "actions", headerName: "Actions", defaultHide: false, defaultPinned: "right", defaultWidth: 140, defaultFlex: undefined },
    ]);
  });

  it("falls back to grid defaults when no saved preference exists", () => {
    const descriptors = extractColumnDescriptors(sampleDefs);
    const merged = mergeSavedColumnState(descriptors, null);
    expect(merged).toEqual(buildDefaultColumnState(descriptors));
    expect(visibilityMapFromState(descriptors, merged)).toEqual({
      date: true,
      hierarchy: false,
      account: true,
      actions: true,
    });
  });

  it("silently drops removed columns and inserts newly added columns using their grid defaults", () => {
    const descriptors = extractColumnDescriptors([
      ...sampleDefs,
      { field: "branch", headerName: "Branch" },
      { field: "internalCode", headerName: "Internal Code", hide: true },
    ]);

    const saved: SavedGridColumnState = {
      version: 1,
      columns: [
        { colId: "account", hide: false, width: 220, pinned: "left" },
        { colId: "removed_legacy_col", hide: false, width: 100 },
        { colId: "date", hide: true, width: 110 },
        { colId: "hierarchy", hide: false },
        { colId: "actions", hide: false, pinned: "right", width: 140 },
      ],
    };

    const merged = mergeSavedColumnState(descriptors, saved);
    expect(merged.map((c) => c.colId)).toEqual([
      "account",
      "date",
      "hierarchy",
      "branch",
      "internalCode",
      "actions",
    ]);

    const byId = Object.fromEntries(merged.map((c) => [c.colId, c]));
    expect(byId.account.pinned).toBe("left");
    expect(byId.account.width).toBe(220);
    expect(byId.date.hide).toBe(true);
    expect(byId.hierarchy.hide).toBe(false);
    // Newly added columns follow their grid default visibility
    expect(byId.branch.hide).toBe(false);
    expect(byId.internalCode.hide).toBe(true);
    // Sort fields must never be injected
    expect("sort" in byId.account).toBe(false);
    expect("sortIndex" in byId.account).toBe(false);
  });

  it("captures column order, visibility, width, flex, and pinning without sort metadata", () => {
    const descriptors = extractColumnDescriptors(sampleDefs);
    const captured = captureColumnState(
      [
        { colId: "account", hide: false, width: 240.4, flex: null, pinned: "left", sort: "asc", sortIndex: 0 },
        { colId: "date", hide: true, width: 110, pinned: null },
        { colId: "unknown_col", hide: false },
      ],
      descriptors,
    );

    expect(captured).toEqual({
      version: 1,
      columns: [
        { colId: "account", hide: false, width: 240, flex: null, pinned: "left" },
        { colId: "date", hide: true, width: 110, pinned: null },
      ],
    });
  });

  it("derives stable slash-free grid identifiers stripping record IDs from routes", () => {
    expect(
      deriveGridId({
        pathname: "/finance/journal-entries/5a063a3a-c3ba-4b4d-a6bc-fe01e4f06315",
        ariaLabel: "Journal lines",
        columnIds: ["date", "account"],
      }),
    ).toBe("finance.journal-entries::journal-lines");

    expect(
      deriveGridId({
        explicitGridId: "finance.general-ledger",
        pathname: "/finance/general-ledger",
        ariaLabel: "General ledger",
        columnIds: ["date"],
      }),
    ).toBe("finance.general-ledger");
  });
});

describe("row actions column", () => {
  it("stays last and pinned even when an older saved layout placed it mid-table", () => {
    const descriptors = extractColumnDescriptors([
      { field: "name" }, { field: "address" }, { colId: "actions", pinned: "right" },
    ]);
    const merged = mergeSavedColumnState(descriptors, {
      version: 1,
      columns: [{ colId: "name" }, { colId: "actions", pinned: null }],
    });
    expect(merged.map(column => column.colId)).toEqual(["name", "address", "actions"]);
    expect(merged.at(-1)?.pinned).toBe("right");
  });
});
