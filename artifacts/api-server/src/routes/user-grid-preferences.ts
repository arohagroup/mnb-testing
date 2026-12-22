import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();

const MAX_GRID_ID_LENGTH = 180;
const MAX_COLUMNS_PER_GRID = 200;

interface SanitizedColumnEntry {
  colId: string;
  hide?: boolean;
  width?: number | null;
  flex?: number | null;
  pinned?: "left" | "right" | null;
}

interface SanitizedGridColumnState {
  version: 1;
  columns: SanitizedColumnEntry[];
}

let tableReadyPromise: Promise<void> | null = null;

function ensureUserGridPreferencesTable(): Promise<void> {
  if (!tableReadyPromise) {
    tableReadyPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS user_grid_preferences (
          staff_id TEXT NOT NULL,
          grid_id TEXT NOT NULL,
          column_state JSONB NOT NULL DEFAULT '{"version":1,"columns":[]}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (staff_id, grid_id)
        )
      `)
      .then(() => undefined)
      .catch((err) => {
        tableReadyPromise = null;
        throw err;
      });
  }
  return tableReadyPromise;
}

function normalizeGridId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_GRID_ID_LENGTH) return null;
  if (!/^[a-zA-Z0-9._:/-]+$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeColumnState(raw: unknown): SanitizedGridColumnState | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as { version?: unknown; columns?: unknown };
  if (!Array.isArray(candidate.columns)) return null;
  if (candidate.columns.length > MAX_COLUMNS_PER_GRID) return null;

  const seen = new Set<string>();
  const columns: SanitizedColumnEntry[] = [];

  for (const item of candidate.columns) {
    if (!item || typeof item !== "object") return null;
    const entry = item as Record<string, unknown>;
    const colId = typeof entry.colId === "string" ? entry.colId.trim() : "";
    if (!colId || colId.length > 120 || seen.has(colId)) continue;
    seen.add(colId);

    const sanitized: SanitizedColumnEntry = { colId };
    if (typeof entry.hide === "boolean") sanitized.hide = entry.hide;
    if (typeof entry.width === "number" && Number.isFinite(entry.width) && entry.width > 0 && entry.width <= 4000) {
      sanitized.width = Math.round(entry.width);
    } else if (entry.width === null) {
      sanitized.width = null;
    }
    if (typeof entry.flex === "number" && Number.isFinite(entry.flex) && entry.flex >= 0 && entry.flex <= 100) {
      sanitized.flex = entry.flex;
    } else if (entry.flex === null) {
      sanitized.flex = null;
    }
    if (entry.pinned === "left" || entry.pinned === "right" || entry.pinned === null) {
      sanitized.pinned = entry.pinned;
    }
    columns.push(sanitized);
  }

  return { version: 1, columns };
}

router.get("/user-preferences/grids", async (req, res) => {
  if (!req.staff?.id) {
    res.status(401).json({ error: "Authentication is required.", code: "UNAUTHENTICATED" });
    return;
  }

  try {
    await ensureUserGridPreferencesTable();
    const { rows } = await pool.query(
      `SELECT grid_id, column_state, updated_at
       FROM user_grid_preferences
       WHERE staff_id = $1`,
      [req.staff.id],
    );
    const preferences: Record<string, SanitizedGridColumnState> = {};
    for (const row of rows) {
      const parsed = sanitizeColumnState(row.column_state);
      if (parsed && typeof row.grid_id === "string") {
        preferences[row.grid_id] = parsed;
      }
    }
    res.json({ preferences });
  } catch (err) {
    req.log.error({ err }, "Failed to load user grid preferences");
    res.status(500).json({ error: "Failed to load grid preferences." });
  }
});

router.put("/user-preferences/grids/:gridId", async (req, res) => {
  if (!req.staff?.id) {
    res.status(401).json({ error: "Authentication is required.", code: "UNAUTHENTICATED" });
    return;
  }

  const gridId = normalizeGridId(req.params.gridId);
  if (!gridId) {
    res.status(400).json({ error: "Invalid grid identifier." });
    return;
  }

  const columnState = sanitizeColumnState(req.body?.columnState ?? req.body);
  if (!columnState) {
    res.status(400).json({ error: "Invalid grid column state payload." });
    return;
  }

  try {
    await ensureUserGridPreferencesTable();
    await pool.query(
      `INSERT INTO user_grid_preferences (staff_id, grid_id, column_state, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (staff_id, grid_id)
       DO UPDATE SET column_state = EXCLUDED.column_state, updated_at = NOW()`,
      [req.staff.id, gridId, JSON.stringify(columnState)],
    );
    res.json({ gridId, columnState });
  } catch (err) {
    req.log.error({ err, gridId }, "Failed to save user grid preferences");
    res.status(500).json({ error: "Failed to save grid preferences." });
  }
});

router.delete("/user-preferences/grids/:gridId", async (req, res) => {
  if (!req.staff?.id) {
    res.status(401).json({ error: "Authentication is required.", code: "UNAUTHENTICATED" });
    return;
  }

  const gridId = normalizeGridId(req.params.gridId);
  if (!gridId) {
    res.status(400).json({ error: "Invalid grid identifier." });
    return;
  }

  try {
    await ensureUserGridPreferencesTable();
    await pool.query(
      `DELETE FROM user_grid_preferences WHERE staff_id = $1 AND grid_id = $2`,
      [req.staff.id, gridId],
    );
    res.status(204).end();
  } catch (err) {
    req.log.error({ err, gridId }, "Failed to reset user grid preferences");
    res.status(500).json({ error: "Failed to reset grid preferences." });
  }
});

export default router;
