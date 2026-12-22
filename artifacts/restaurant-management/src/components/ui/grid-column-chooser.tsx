import { useMemo, useState } from "react";
import { Columns3, Eye, EyeOff, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { GridColumnDescriptor } from "@/lib/grid-column-preferences";

interface GridColumnChooserProps {
  columns: GridColumnDescriptor[];
  visibility: Record<string, boolean>;
  onToggleColumn: (colId: string, visible: boolean) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onResetToDefault: () => void;
}

export function GridColumnChooser({
  columns,
  visibility,
  onToggleColumn,
  onShowAll,
  onHideAll,
  onResetToDefault,
}: GridColumnChooserProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const visibleCount = useMemo(
    () => columns.reduce((count, col) => count + (visibility[col.colId] !== false ? 1 : 0), 0),
    [columns, visibility],
  );

  const filteredColumns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return columns;
    return columns.filter(
      (col) => col.headerName.toLowerCase().includes(q) || col.colId.toLowerCase().includes(q),
    );
  }, [columns, query]);

  if (columns.length === 0) return null;

  const hasHidden = visibleCount < columns.length;

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 px-2.5 text-xs"
          data-testid="button-column-chooser"
          aria-label="Customize columns"
        >
          <Columns3 className="h-3.5 w-3.5" />
          <span>Columns</span>
          {hasHidden && (
            <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
              {visibleCount}/{columns.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0" data-testid="popover-column-chooser">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-xs font-semibold text-foreground">Columns</span>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {visibleCount} of {columns.length} visible
          </span>
        </div>

        <div className="flex items-center gap-1 border-b bg-muted/30 px-2 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 flex-1 gap-1 px-1.5 text-[11px]"
            onClick={onShowAll}
            data-testid="button-columns-show-all"
          >
            <Eye className="h-3 w-3" />
            Show All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 flex-1 gap-1 px-1.5 text-[11px]"
            onClick={onHideAll}
            data-testid="button-columns-hide-all"
          >
            <EyeOff className="h-3 w-3" />
            Hide All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 flex-1 gap-1 px-1.5 text-[11px]"
            onClick={onResetToDefault}
            data-testid="button-columns-reset"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </Button>
        </div>

        {columns.length > 8 && (
          <div className="border-b p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter columns..."
                className="h-7 pl-7 text-xs"
                aria-label="Filter columns"
              />
            </div>
          </div>
        )}

        <div className="max-h-64 overflow-y-auto p-1.5" role="group" aria-label="Toggle column visibility">
          {filteredColumns.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">No matching columns</p>
          ) : (
            filteredColumns.map((col) => {
              const checked = visibility[col.colId] !== false;
              return (
                <label
                  key={col.colId}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/60"
                  data-testid={`column-toggle-${col.colId}`}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(value) => onToggleColumn(col.colId, value === true)}
                    aria-label={col.headerName}
                  />
                  <span className="truncate text-foreground">{col.headerName}</span>
                </label>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
