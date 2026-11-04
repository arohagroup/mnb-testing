export type DashboardPreset = "today" | "7d" | "30d" | "wtd" | "mtd" | "ytd" | "fytd" | "custom";
export type DashboardDateRange = { from: string; to: string };

const pad = (value: number) => String(value).padStart(2, "0");
export const toIso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const parseDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};

export const addDays = (value: string, amount: number) => {
  const date = parseDate(value);
  date.setDate(date.getDate() + amount);
  return toIso(date);
};

export const rangeDays = (range: DashboardDateRange) =>
  Math.max(1, Math.round((parseDate(range.to).getTime() - parseDate(range.from).getTime()) / 86400000) + 1);

export const bahrainToday = () => {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Bahrain",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

export function periodRange(preset: Exclude<DashboardPreset, "custom">, today = bahrainToday()): DashboardDateRange {
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "30d") return { from: addDays(today, -29), to: today };
  const date = parseDate(today);
  if (preset === "wtd") {
    const daysSinceMonday = (date.getDay() + 6) % 7;
    return { from: addDays(today, -daysSinceMonday), to: today };
  }
  if (preset === "mtd") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "ytd") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  const financialYear = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return { from: `${financialYear}-04-01`, to: today };
}

function previousRange(range: DashboardDateRange): DashboardDateRange {
  const days = rangeDays(range);
  return { from: addDays(range.from, -days), to: addDays(range.to, -days) };
}

function priorCalendarYearRange(range: DashboardDateRange): DashboardDateRange {
  const currentEnd = parseDate(range.to);
  const priorYear = currentEnd.getFullYear() - 1;
  const lastDayOfPriorMonth = new Date(priorYear, currentEnd.getMonth() + 1, 0).getDate();
  const priorEnd = toIso(new Date(priorYear, currentEnd.getMonth(), Math.min(currentEnd.getDate(), lastDayOfPriorMonth)));
  return { from: `${priorYear}-01-01`, to: priorEnd };
}

export function priorEquivalentRange(preset: DashboardPreset, range: DashboardDateRange): DashboardDateRange {
  if (preset === "today") {
    return { from: addDays(range.from, -7), to: addDays(range.to, -7) };
  }
  if (preset === "mtd") {
    const currentStart = parseDate(range.from);
    const priorMonthStart = new Date(currentStart.getFullYear(), currentStart.getMonth() - 1, 1);
    const priorMonthLength = new Date(priorMonthStart.getFullYear(), priorMonthStart.getMonth() + 1, 0).getDate();
    const elapsedDays = Math.min(rangeDays(range), priorMonthLength);
    return { from: toIso(priorMonthStart), to: addDays(toIso(priorMonthStart), elapsedDays - 1) };
  }
  if (preset === "fytd") {
    const priorStart = `${parseDate(range.from).getFullYear() - 1}-04-01`;
    const elapsedDays = rangeDays(range);
    return { from: priorStart, to: addDays(priorStart, elapsedDays - 1) };
  }
  if (preset === "ytd") return priorCalendarYearRange(range);
  return previousRange(range);
}

export function comparisonLabel(preset: DashboardPreset, custom: boolean): string {
  if (custom) return "Custom comparison";
  if (preset === "today") return "Same day last week";
  if (preset === "7d") return "Previous 7 days";
  if (preset === "30d") return "Previous 30 days";
  if (preset === "wtd") return "Same elapsed days last week";
  if (preset === "mtd") return "Same elapsed days prior month";
  if (preset === "ytd") return "Same calendar dates last year";
  if (preset === "fytd") return "Same elapsed days prior financial year";
  return "Previous equal-length period";
}
