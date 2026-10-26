import { parseDate, rangeDays, toIso, type DashboardDateRange } from "./dashboard-date-ranges";

export type CompareMode = "previous" | "year" | "custom";

export const money = (value: number | null | undefined, digits = 3) =>
  value == null ? "Not available" : `BHD ${value.toLocaleString("en-BH", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const count = (value: number | null | undefined) => value == null ? "Not available" : value.toLocaleString("en-BH");
export const dateLabel = (value: string) => parseDate(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function previousYearRange(range: DashboardDateRange): DashboardDateRange {
  const shift = (value: string) => {
    const d = parseDate(value);
    const y = d.getFullYear() - 1;
    const last = new Date(y, d.getMonth() + 1, 0).getDate();
    return toIso(new Date(y, d.getMonth(), Math.min(d.getDate(), last)));
  };
  return { from: shift(range.from), to: shift(range.to) };
}

export function validRange(range: DashboardDateRange) {
  const isDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  return isDate(range.from) && isDate(range.to) && range.from <= range.to
    && (Date.parse(range.to) - Date.parse(range.from)) / 86400000 <= 3660;
}

export function change(current: number, previous: number | null | undefined) {
  if (previous == null) return { delta: null as number | null, pct: null as number | null, direction: "none" as const };
  const delta = current - previous;
  const pct = previous === 0 ? (current === 0 ? 0 : null) : (delta / Math.abs(previous)) * 100;
  return { delta, pct, direction: delta > 0 ? ("up" as const) : delta < 0 ? ("down" as const) : ("flat" as const) };
}

export const pctText = (pct: number | null) => pct == null ? "No base" : `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
export const signedMoney = (v: number | null) => v == null ? "Not available" : `${v > 0 ? "+" : v < 0 ? "-" : ""}BHD ${Math.abs(v).toLocaleString("en-BH", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;

export const dailyAverage = (total: number, range: DashboardDateRange) => total / rangeDays(range);

type Point = { key: string; label: string };
/** Align by relative bucket index. Missing positions stay undefined (no stretching or fabrication). */
export function alignTrend<T extends Point>(current: T[], previous: T[], fields: string[]) {
  const length = Math.max(current.length, previous.length);
  return Array.from({ length }, (_, i) => {
    const c = current[i];
    const p = previous[i];
    const row: Record<string, unknown> = { index: i, label: c?.label ?? `Prior ${p?.label ?? ""}`, priorLabel: p?.label ?? null, currentLabel: c?.label ?? null };
    for (const f of fields) {
      row[f] = c ? (c as unknown as Record<string, unknown>)[f] : undefined;
      row[`prev_${f}`] = p ? (p as unknown as Record<string, unknown>)[f] : undefined;
    }
    return row;
  });
}
