import { useEffect, useState } from "react";
import type { GridApi } from "ag-grid-community";

/**
 * Returns the rows that pass the grid's column filters, or all of `rows` when
 * none is active. `rows` must be memoised and be the data given to the grid.
 */
export function useGridFilteredRows<T>(rows: T[]) {
  const [api, setApi] = useState<GridApi<any> | null>(null);
  const [matched, setMatched] = useState<T[] | null>(null);

  useEffect(() => {
    if (!api || api.isDestroyed()) return;
    const sync = () => {
      // Queued grid events can arrive after the grid has been destroyed.
      if (api.isDestroyed()) return;
      if (Object.keys(api.getFilterModel()).length === 0) {
        setMatched(null);
        return;
      }
      const next: T[] = [];
      api.forEachNodeAfterFilter(node => {
        // DataTable's synthetic group headers are not records.
        if (node.data && !node.data.__isGroupRow) next.push(node.data);
      });
      // Grid updates follow every page render; keep the same array to avoid a render loop.
      setMatched(previous => previous && previous.length === next.length && previous.every((row, index) => row === next[index])
        ? previous
        : next);
    };
    sync();
    api.addEventListener("modelUpdated", sync);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener("modelUpdated", sync);
    };
  }, [api]);

  return { filteredRows: matched ?? rows, onGridApiReady: setApi };
}
