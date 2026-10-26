export type PnlRow = { date: string; branch: string; type: string; movement: number };
export type OrderCounts = { location: string; orders: number; previous_orders: number; today_orders: number; yesterday_orders: number };
export const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const empty = () => ({ revenue: 0, cogs: 0, grossProfit: 0, operatingExpenses: 0, otherIncome: 0, otherExpenses: 0, netProfit: 0 });
type Profit = ReturnType<typeof empty>;

function add(summary: Profit, row: PnlRow) {
  const amount = ["Revenue", "Other Income"].includes(row.type) ? -row.movement : row.movement;
  if (row.type === "Revenue") summary.revenue += amount;
  else if (row.type === "Cost of Goods Sold") summary.cogs += amount;
  else if (row.type === "Expenses") summary.operatingExpenses += amount;
  else if (row.type === "Other Income") summary.otherIncome += amount;
  else if (row.type === "Other Expenses") summary.otherExpenses += amount;
}

function finish(raw: Profit): Profit {
  return {
    revenue: round3(raw.revenue), cogs: round3(raw.cogs),
    grossProfit: round3(raw.revenue - raw.cogs),
    operatingExpenses: round3(raw.operatingExpenses),
    otherIncome: round3(raw.otherIncome), otherExpenses: round3(raw.otherExpenses),
    netProfit: round3(raw.revenue - raw.cogs - raw.operatingExpenses + raw.otherIncome - raw.otherExpenses),
  };
}

export function summarizePnl(rows: PnlRow[]) {
  const raw = empty();
  for (const row of rows) add(raw, row);
  return finish(raw);
}

function bucket(date: string, unit: string) {
  const value = new Date(`${date}T00:00:00.000Z`);
  if (unit === "year") return { key: date.slice(0, 4), label: date.slice(0, 4) };
  if (unit === "month") return { key: date.slice(0, 7), label: value.toLocaleDateString("en", { month: "short", year: "numeric", timeZone: "UTC" }) };
  if (unit === "week") {
    value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
    const key = value.toISOString().slice(0, 10);
    return { key, label: `Week of ${key}` };
  }
  return { key: date, label: value.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" }) };
}

export function buildOverviewTrend(rows: PnlRow[], from: string, to: string, unit: string) {
  const buckets = new Map<string, Profit>();
  for (const row of rows) {
    const { key } = bucket(row.date.slice(0, 10), unit);
    const raw = buckets.get(key) ?? empty();
    add(raw, row);
    buckets.set(key, raw);
  }
  const first = bucket(from, unit).key;
  let cursor = new Date(`${first}${unit === "month" ? "-01" : unit === "year" ? "-01-01" : ""}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  const result = [];
  while (cursor <= end) {
    const info = bucket(cursor.toISOString().slice(0, 10), unit);
    result.push({ ...info, ...finish(buckets.get(info.key) ?? empty()) });
    if (unit === "year") cursor.setUTCFullYear(cursor.getUTCFullYear() + 1);
    else if (unit === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + (unit === "week" ? 7 : 1));
  }
  return result;
}

export function buildLocationPerformance(names: string[], rows: PnlRow[], priorRows: PnlRow[], counts: OrderCounts[]) {
  const current = new Map<string, PnlRow[]>(), previous = new Map<string, PnlRow[]>();
  for (const row of rows) current.set(row.branch, [...(current.get(row.branch) ?? []), row]);
  for (const row of priorRows) previous.set(row.branch, [...(previous.get(row.branch) ?? []), row]);
  const orderMap = new Map(counts.map(row => [row.location, row]));
  return [...new Set([...names, ...current.keys(), ...previous.keys(), ...orderMap.keys()])].filter(Boolean).map(name => {
    const summary = summarizePnl(current.get(name) ?? []);
    const prior = summarizePnl(previous.get(name) ?? []);
    return {
      name, revenue: summary.revenue, profit: summary.netProfit, grossProfit: summary.grossProfit,
      orders: Number(orderMap.get(name)?.orders ?? 0),
      previousRevenue: prior.revenue, previousProfit: prior.netProfit, previousGrossProfit: prior.grossProfit,
      previousOrders: Number(orderMap.get(name)?.previous_orders ?? 0),
    };
  }).sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
}

export function validOverviewRange(from: string, to: string) {
  const validDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  return validDate(from) && validDate(to) && from <= to
    && (Date.parse(to) - Date.parse(from)) / 86400000 <= 3660;
}
