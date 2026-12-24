import { addDays, parseDate, toIso, type DashboardDateRange } from "./dashboard-date-ranges";

export type VatRange = DashboardDateRange;
export type VatQuickPeriod = "lastMonth" | "lastYear";

export type VatLine = {
  date: string;
  reference: string;
  party: string;
  source: string;
  netAmount: number;
  vatAmount: number;
};

export const OUTPUT_SOURCES = [
  { source: "POS", label: "POS sales" },
  { source: "Back-office invoice", label: "Back-office invoices" },
  { source: "Legacy invoice", label: "Legacy invoices" },
];
export const INPUT_SOURCES = [
  { source: "Purchase entry", label: "Purchase entries" },
  { source: "Petty cash", label: "Petty cash" },
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Start month (1-12) of a setting such as "April - March"; null when unreadable. */
export function fiscalStartMonth(setting?: string | null): number | null {
  const index = MONTHS.indexOf(String(setting ?? "").trim().slice(0, 3).toLowerCase());
  return index < 0 ? null : index + 1;
}

export function lastMonthRange(today: string): VatRange {
  const date = parseDate(today);
  return {
    from: toIso(new Date(date.getFullYear(), date.getMonth() - 1, 1)),
    to: toIso(new Date(date.getFullYear(), date.getMonth(), 0)),
  };
}

/** The last completed fiscal year (the calendar year when startMonth is 1). */
export function lastYearRange(today: string, startMonth = 1): VatRange {
  const date = parseDate(today);
  const currentStartYear = date.getMonth() + 1 >= startMonth ? date.getFullYear() : date.getFullYear() - 1;
  return {
    from: toIso(new Date(currentStartYear - 1, startMonth - 1, 1)),
    to: toIso(new Date(currentStartYear, startMonth - 1, 0)),
  };
}

/** The whole month, or whole year, immediately before a quick-filter range. */
export function priorRange(period: VatQuickPeriod, range: VatRange): VatRange {
  const to = addDays(range.from, -1);
  const from = parseDate(range.from);
  return {
    from: toIso(period === "lastMonth"
      ? new Date(from.getFullYear(), from.getMonth() - 1, 1)
      : new Date(from.getFullYear() - 1, from.getMonth(), 1)),
    to,
  };
}

export function formatVatDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}-${MONTH_LABELS[Number(match[2]) - 1]}-${match[1]}` : value;
}

export function periodLabel(range: VatRange | null) {
  return range ? `${formatVatDate(range.from)} to ${formatVatDate(range.to)}` : "All recorded transactions";
}

export function inRange(date: unknown, range: VatRange | null) {
  if (!range) return true;
  const day = String(date ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= range.from && day <= range.to;
}

// Amounts are summed as whole fils (BHD has 3 decimals) to avoid floating-point drift.
export const toFils = (value: number) => Math.sign(value) * Math.round(Math.abs(value) * 1000 + 1e-7);

export type VatAmounts = { net: number; vat: number; count: number };

function total(lines: VatLine[]): VatAmounts {
  return lines.reduce<VatAmounts>(
    (sum, line) => ({
      net: sum.net + toFils(line.netAmount),
      vat: sum.vat + toFils(line.vatAmount),
      count: sum.count + 1,
    }),
    { net: 0, vat: 0, count: 0 },
  );
}

/** All amounts in the result are fils. */
export function summarizeVat(output: VatLine[], input: VatLine[]) {
  const section = (lines: VatLine[], sources: typeof OUTPUT_SOURCES) => {
    const known = new Set(sources.map(item => item.source));
    const rows = sources.map(item => ({ label: item.label, ...total(lines.filter(line => line.source === item.source)) }));
    const other = lines.filter(line => !known.has(line.source));
    if (other.length) rows.push({ label: "Other", ...total(other) });
    return { rows, total: total(lines) };
  };
  const outputSection = section(output, OUTPUT_SOURCES);
  const inputSection = section(input, INPUT_SOURCES);
  return { output: outputSection, input: inputSection, netVat: outputSection.total.vat - inputSection.total.vat };
}

export type VatStatementRow = {
  label: string;
  kind: "section" | "line" | "total" | "net";
  net?: number;
  vat?: number;
  priorNet?: number;
  priorVat?: number;
};

export function buildStatement(
  current: ReturnType<typeof summarizeVat>,
  prior?: ReturnType<typeof summarizeVat>,
): VatStatementRow[] {
  const rows: VatStatementRow[] = [];
  const add = (title: string, totalLabel: string, key: "output" | "input") => {
    rows.push({ label: title, kind: "section" });
    const labels = [...new Set([...current[key].rows, ...(prior?.[key].rows ?? [])].map(row => row.label))];
    for (const label of labels) {
      const now = current[key].rows.find(row => row.label === label);
      const before = prior?.[key].rows.find(row => row.label === label);
      rows.push({
        label, kind: "line", net: now?.net ?? 0, vat: now?.vat ?? 0,
        ...(prior ? { priorNet: before?.net ?? 0, priorVat: before?.vat ?? 0 } : {}),
      });
    }
    rows.push({
      label: totalLabel, kind: "total", net: current[key].total.net, vat: current[key].total.vat,
      ...(prior ? { priorNet: prior[key].total.net, priorVat: prior[key].total.vat } : {}),
    });
  };
  add("Output VAT — Sales", "Total Output VAT", "output");
  add("Input VAT — Purchases", "Total Input VAT", "input");
  rows.push({
    label: "Net VAT payable / (reclaimable)", kind: "net", vat: current.netVat,
    ...(prior ? { priorVat: prior.netVat } : {}),
  });
  return rows;
}

/** Percentage to 2 decimals against the size of the prior amount; null when prior is zero. */
export function variancePercent(current: number, prior: number) {
  return prior === 0 ? null : Math.round(((current - prior) / Math.abs(prior)) * 10000) / 100;
}

/** Fils to accounting text; negatives are shown in brackets. */
export function formatFils(fils: number) {
  const text = (Math.abs(fils) / 1000).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return fils < 0 ? `(${text})` : text;
}

export const formatPercent = (value: number | null) => (value === null ? "N/A" : `${value.toFixed(2)}%`);
