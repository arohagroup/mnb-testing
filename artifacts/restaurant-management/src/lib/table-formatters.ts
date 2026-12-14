import type { ValueFormatterParams } from "ag-grid-community";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export interface CurrencyFormatOptions {
  currency?: string;
  decimals?: number;
  empty?: string;
  showZero?: boolean;
}

export function formatCurrency(
  value: unknown,
  options: CurrencyFormatOptions = {},
): string {
  const { currency = "BHD", decimals = 3, empty = "—", showZero = true } = options;
  if (value === null || value === undefined || value === "") return empty;
  const num = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(num)) return empty;
  if (!showZero && Math.abs(num) < 1e-9) return empty;
  const absFormatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(num));
  const prefix = currency === "$" ? "$" : `${currency} `;
  return num < 0 ? `-${prefix}${absFormatted}` : `${prefix}${absFormatted}`;
}

export function formatPercent(value: unknown, decimals = 1, empty = "—"): string {
  if (value === null || value === undefined || value === "") return empty;
  const num = typeof value === "number" ? value : Number(String(value).replace(/%/g, "").trim());
  if (!Number.isFinite(num)) return empty;
  return `${num.toFixed(decimals)}%`;
}

export function formatNumber(value: unknown, decimals = 0, empty = "—"): string {
  if (value === null || value === undefined || value === "") return empty;
  const num = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(num)) return empty;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function parseFinanceDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = String(value).trim();
  if (!raw) return null;
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (isoDateOnly) {
    const [, y, m, d] = isoDateOnly;
    return new Date(Number(y), Number(m) - 1, Number(d));
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatFinanceDate(value: unknown, empty = "—"): string {
  if (value === null || value === undefined || value === "") return empty;
  const date = parseFinanceDate(value);
  if (!date) return String(value);
  const dd = String(date.getDate()).padStart(2, "0");
  const mmm = MONTHS[date.getMonth()];
  const yyyy = date.getFullYear();
  return `${dd}-${mmm}-${yyyy}`;
}

export function currencyValueFormatter(
  options: CurrencyFormatOptions = {},
) {
  return (params: ValueFormatterParams): string => formatCurrency(params.value, options);
}

export function percentValueFormatter(decimals = 1, empty = "—") {
  return (params: ValueFormatterParams): string => formatPercent(params.value, decimals, empty);
}

export function numberValueFormatter(decimals = 0, empty = "—") {
  return (params: ValueFormatterParams): string => formatNumber(params.value, decimals, empty);
}

export function dateValueFormatter(empty = "—") {
  return (params: ValueFormatterParams): string => formatFinanceDate(params.value, empty);
}

export function financeDateFilterComparator(filterLocalDateAtMidnight: Date, cellValue: unknown): number {
  const date = parseFinanceDate(cellValue);
  if (!date) return -1;
  const cellMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const filterTime = filterLocalDateAtMidnight.getTime();
  if (cellMidnight === filterTime) return 0;
  return cellMidnight < filterTime ? -1 : 1;
}

export function buildCsvFilename(baseName: string, date: Date = new Date()): string {
  const slug = baseName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "export";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${slug}_${yyyy}-${mm}-${dd}.csv`;
}
