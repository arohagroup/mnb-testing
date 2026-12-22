import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import type { GridApi } from "ag-grid-community";
import { useOptionalStaffAuth } from "@/context/auth-context";
import {
  buildDefaultColumnState,
  captureColumnState,
  mergeSavedColumnState,
  visibilityMapFromState,
  type GridColumnDescriptor,
  type SavedGridColumnState,
} from "@/lib/grid-column-preferences";

type GridPreferencesMap = Record<string, SavedGridColumnState>;

const PREFERENCES_QUERY_KEY = "user-grid-preferences";

async function fetchUserGridPreferences(): Promise<GridPreferencesMap> {
  const res = await fetch("/api/user-preferences/grids", {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) return {};
    throw new Error("Failed to fetch grid preferences");
  }
  const data = await res.json().catch(() => ({}));
  return data && typeof data.preferences === "object" && data.preferences !== null
    ? (data.preferences as GridPreferencesMap)
    : {};
}

async function putUserGridPreference(gridId: string, columnState: SavedGridColumnState): Promise<void> {
  const res = await fetch(`/api/user-preferences/grids/${encodeURIComponent(gridId)}`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ columnState }),
  });
  if (!res.ok) {
    throw new Error("Failed to save grid preference");
  }
}

async function deleteUserGridPreference(gridId: string): Promise<void> {
  const res = await fetch(`/api/user-preferences/grids/${encodeURIComponent(gridId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok && res.status !== 204 && res.status !== 404) {
    throw new Error("Failed to reset grid preference");
  }
}

function useServerGridPreferences(enabled: boolean) {
  const queryClient = useContext(QueryClientContext);
  const auth = useOptionalStaffAuth();
  const staffId = auth?.staff?.id ?? null;

  const canUseServer = Boolean(enabled && queryClient && staffId);

  // Only invoke useQuery when a QueryClientProvider is mounted (keeps isolated component tests safe).
  if (!queryClient) {
    return {
      staffId: null as string | null,
      preferences: {} as GridPreferencesMap,
      isLoaded: true,
      saveGridState: async (_gridId: string, _state: SavedGridColumnState) => {},
      deleteGridState: async (_gridId: string) => {},
    };
  }

  return useServerGridPreferencesWithQuery(canUseServer, staffId, queryClient);
}

function useServerGridPreferencesWithQuery(
  canUseServer: boolean,
  staffId: string | null,
  queryClient: NonNullable<React.ContextType<typeof QueryClientContext>>,
) {
  const queryKey = useMemo(() => [PREFERENCES_QUERY_KEY, staffId ?? "anonymous"], [staffId]);

  const query = useQuery<GridPreferencesMap>({
    queryKey,
    queryFn: fetchUserGridPreferences,
    enabled: canUseServer,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });

  const saveGridState = useCallback(
    async (gridId: string, columnState: SavedGridColumnState) => {
      if (!canUseServer) return;
      queryClient.setQueryData<GridPreferencesMap>(queryKey, (prev) => ({
        ...(prev ?? {}),
        [gridId]: columnState,
      }));
      try {
        await putUserGridPreference(gridId, columnState);
      } catch {
        // Degrade gracefully: keep local UI state active even if network fails.
      }
    },
    [canUseServer, queryClient, queryKey],
  );

  const deleteGridState = useCallback(
    async (gridId: string) => {
      if (!canUseServer) return;
      queryClient.setQueryData<GridPreferencesMap>(queryKey, (prev) => {
        if (!prev || !(gridId in prev)) return prev ?? {};
        const next = { ...prev };
        delete next[gridId];
        return next;
      });
      try {
        await deleteUserGridPreference(gridId);
      } catch {
        // Degrade gracefully: defaults remain applied in the grid.
      }
    },
    [canUseServer, queryClient, queryKey],
  );

  return {
    staffId,
    preferences: query.data ?? {},
    isLoaded: !canUseServer || query.isFetched || query.isError,
    saveGridState,
    deleteGridState,
  };
}

export interface GridColumnManagerResult {
  visibility: Record<string, boolean>;
  hasSavedPreference: boolean;
  onGridReady: (api: GridApi) => void;
  onColumnStateChanged: (immediate?: boolean) => void;
  toggleColumn: (colId: string, visible: boolean) => void;
  showAll: () => void;
  hideAll: () => void;
  resetToDefault: () => void;
}

export function useGridColumnManager(options: {
  gridId: string;
  descriptors: GridColumnDescriptor[];
  apiRef: React.MutableRefObject<GridApi | null>;
  enabled?: boolean;
}): GridColumnManagerResult {
  const { gridId, descriptors, apiRef, enabled = true } = options;
  const { staffId, preferences, isLoaded, saveGridState, deleteGridState } = useServerGridPreferences(enabled);
  const savedState = preferences[gridId] ?? null;

  const isApplyingRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedSignatureRef = useRef<string>("");

  const descriptorSignature = useMemo(
    () => descriptors.map((d) => `${d.colId}:${d.defaultHide ? 1 : 0}:${d.defaultPinned ?? ""}`).join("|"),
    [descriptors],
  );

  const [visibility, setVisibility] = useState<Record<string, boolean>>(() =>
    visibilityMapFromState(descriptors, mergeSavedColumnState(descriptors, savedState)),
  );

  const applyResolvedState = useCallback(
    (api: GridApi | null, stateSource: SavedGridColumnState | null) => {
      const merged = mergeSavedColumnState(descriptors, stateSource);
      setVisibility(visibilityMapFromState(descriptors, merged));
      if (!api || typeof api.applyColumnState !== "function") return;

      isApplyingRef.current = true;
      try {
        api.applyColumnState({
          state: merged,
          applyOrder: true,
        });
      } finally {
        // Release guard on microtask so synchronous AG Grid events emitted during applyColumnState are ignored.
        queueMicrotask(() => {
          isApplyingRef.current = false;
        });
      }
    },
    [descriptors],
  );

  const flushPersist = useCallback(
    (api: GridApi | null) => {
      if (!enabled || !api || typeof api.getColumnState !== "function") return;
      const captured = captureColumnState(api.getColumnState(), descriptors);
      setVisibility(visibilityMapFromState(descriptors, api.getColumnState()));
      void saveGridState(gridId, captured);
    },
    [descriptors, enabled, gridId, saveGridState],
  );

  const schedulePersist = useCallback(
    (immediate = false) => {
      if (!enabled || isApplyingRef.current) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (immediate) {
        flushPersist(apiRef.current);
      } else {
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          flushPersist(apiRef.current);
        }, 400);
      }
    },
    [apiRef, enabled, flushPersist],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  // Apply saved preferences once loaded or when the signed-in user / gridId / column set changes.
  useEffect(() => {
    if (!enabled || !isLoaded) return;
    const savedKey = savedState ? JSON.stringify(savedState) : "default";
    const signature = `${staffId ?? "anon"}::${gridId}::${descriptorSignature}::${savedKey}`;
    if (appliedSignatureRef.current === signature) return;
    appliedSignatureRef.current = signature;
    applyResolvedState(apiRef.current, savedState);
  }, [apiRef, applyResolvedState, descriptorSignature, enabled, gridId, isLoaded, savedState, staffId]);

  const onGridReady = useCallback(
    (api: GridApi) => {
      if (!enabled) return;
      applyResolvedState(api, savedState);
    },
    [applyResolvedState, enabled, savedState],
  );

  const onColumnStateChanged = useCallback(
    (immediate = false) => {
      if (!enabled || isApplyingRef.current) return;
      const api = apiRef.current;
      if (api && typeof api.getColumnState === "function") {
        setVisibility(visibilityMapFromState(descriptors, api.getColumnState()));
      }
      schedulePersist(immediate);
    },
    [apiRef, descriptors, enabled, schedulePersist],
  );

  const toggleColumn = useCallback(
    (colId: string, visible: boolean) => {
      const api = apiRef.current;
      setVisibility((prev) => ({ ...prev, [colId]: visible }));
      if (!api || typeof api.setColumnsVisible !== "function") return;
      isApplyingRef.current = true;
      try {
        api.setColumnsVisible([colId], visible);
      } finally {
        queueMicrotask(() => {
          isApplyingRef.current = false;
          flushPersist(api);
        });
      }
    },
    [apiRef, flushPersist],
  );

  const showAll = useCallback(() => {
    const api = apiRef.current;
    const allIds = descriptors.map((d) => d.colId);
    setVisibility(Object.fromEntries(allIds.map((id) => [id, true])));
    if (!api || typeof api.setColumnsVisible !== "function") return;
    isApplyingRef.current = true;
    try {
      api.setColumnsVisible(allIds, true);
    } finally {
      queueMicrotask(() => {
        isApplyingRef.current = false;
        flushPersist(api);
      });
    }
  }, [apiRef, descriptors, flushPersist]);

  const hideAll = useCallback(() => {
    const api = apiRef.current;
    const allIds = descriptors.map((d) => d.colId);
    setVisibility(Object.fromEntries(allIds.map((id) => [id, false])));
    if (!api || typeof api.setColumnsVisible !== "function") return;
    isApplyingRef.current = true;
    try {
      api.setColumnsVisible(allIds, false);
    } finally {
      queueMicrotask(() => {
        isApplyingRef.current = false;
        flushPersist(api);
      });
    }
  }, [apiRef, descriptors, flushPersist]);

  const resetToDefault = useCallback(() => {
    const api = apiRef.current;
    const defaultState = buildDefaultColumnState(descriptors);
    setVisibility(visibilityMapFromState(descriptors, defaultState));
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (api && typeof api.applyColumnState === "function") {
      isApplyingRef.current = true;
      try {
        api.applyColumnState({
          state: defaultState,
          applyOrder: true,
        });
      } finally {
        queueMicrotask(() => {
          isApplyingRef.current = false;
        });
      }
    }
    void deleteGridState(gridId);
  }, [apiRef, deleteGridState, descriptors, gridId]);

  return {
    visibility,
    hasSavedPreference: Boolean(savedState),
    onGridReady,
    onColumnStateChanged,
    toggleColumn,
    showAll,
    hideAll,
    resetToDefault,
  };
}
