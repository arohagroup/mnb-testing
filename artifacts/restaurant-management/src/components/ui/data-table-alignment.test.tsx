import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable, type DataTableColumn } from "./data-table";

vi.mock("ag-grid-react", () => ({
  AgGridReact: ({ columnDefs }: { columnDefs: Array<Record<string, any>> }) => (
    <div role="grid">
      {columnDefs.map(column => {
        const cellClass = typeof column.cellClass === "function"
          ? column.cellClass({ data: { id: "row-1" } })
          : column.cellClass;
        const cell = typeof column.cellRenderer === "function"
          ? column.cellRenderer({ data: { id: "row-1" }, value: "Open" })
          : null;
        return (
          <div
            key={column.colId ?? column.field}
            data-testid={`column-${column.colId ?? column.field}`}
            className={`${column.headerClass ?? ""} ${cellClass ?? ""}`}
          >
            {cell}
          </div>
        );
      })}
    </div>
  ),
}));

describe("DataTable alignment", () => {
  it("aligns action headings and button groups to the same edge", () => {
    const columns: DataTableColumn<{ id: string }>[] = [
      {
        colId: "actions",
        headerName: "Actions",
        cellRenderer: () => <button type="button">Open</button>,
      },
    ];

    render(<DataTable data={[{ id: "row-1" }]} columns={columns} enableExport={false} />);

    const actionColumn = screen.getByTestId("column-actions");
    expect(actionColumn.className).toContain("ag-right-aligned-header");
    expect(actionColumn.className).toContain("ag-right-aligned-cell");
    expect(actionColumn.querySelector("div")?.className).toContain("justify-end");
  });

  it("aligns a text-right value and its heading together", () => {
    const columns: DataTableColumn<{ amount: string }>[] = [
      { field: "amount", headerName: "Amount", cellClass: "text-right tabular-nums" },
    ];

    render(<DataTable data={[{ amount: "10.00" }]} columns={columns} enableExport={false} />);

    const amountColumn = screen.getByTestId("column-amount");
    expect(amountColumn.className).toContain("ag-right-aligned-header");
    expect(amountColumn.className).toContain("ag-right-aligned-cell");
  });
});
