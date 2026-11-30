import type { ProcurementActivity, ProcurementOrder, ProcurementPayment, PurchaseCredit } from "@workspace/api-client-react";

export const fmtBHD = (v: number) => `BHD ${Number(v || 0).toFixed(3)}`;
export const fmtQty = (v: number) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
export const day = (v: string) => (v || "").slice(0, 10);
export const norm = (v: string | null | undefined) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
export const round3 = (v: number) => Math.round((v + Number.EPSILON) * 1000) / 1000;

export function fmtDate(value: string) {
  if (!value) return "-";
  const [y, m, d] = day(value).split("-");
  const mn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1];
  return `${d} ${mn ?? ""} ${y}`;
}

export function todayDate() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

export function statusClass(status: string) {
  const s = norm(status);
  if (["confirmed", "received", "paid", "completed", "active", "posted"].includes(s)) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (["cancelled", "rejected", "inactive", "failed"].includes(s)) return "border-slate-200 bg-slate-100 text-slate-600";
  if (s.includes("review")) return "border-red-200 bg-red-50 text-red-700";
  return "border-amber-200 bg-amber-50 text-amber-800";
}

/** Stable supplier identity: id when present, otherwise normalized name. */
export const supplierKey = (id: string | null | undefined, name: string) => (id ? `id:${id}` : `name:${norm(name)}`);

export function sameSupplier(a: { id?: string | null; name: string }, b: { id?: string | null; name: string }) {
  if (a.id && b.id) return a.id === b.id;
  return norm(a.name) === norm(b.name);
}

export const ctx = (pairs: Array<[string, string | undefined]>) =>
  pairs.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);

export function activeFor(order: ProcurementOrder, payments: ProcurementPayment[], credits: PurchaseCredit[], asOf = "") {
  const paid = payments
    .filter(p => (!asOf || day(p.date) <= asOf) && norm(p.status) === "completed" && (p.currency || "").toUpperCase() === "BHD"
      && (p.poRef === order.no || p.poRef === order.id)
      && sameSupplier({ id: p.vendorId, name: p.vendorName }, { id: order.vendorId, name: order.vendorName }))
    .reduce((t, p) => t + Number(p.amount || 0), 0);
  const credited = credits
    .filter(c => (!asOf || day(c.date) <= asOf) && c.status === "Confirmed" && (c.purchaseOrderId === order.id || c.purchaseOrderNo === order.no)
      && sameSupplier({ id: c.vendorId, name: c.vendorName }, { id: order.vendorId, name: order.vendorName }))
    .reduce((t, c) => t + Number(c.total || 0), 0);
  return { paid: round3(paid), credited: round3(credited) };
}

export type LedgerRow = ProcurementActivity & { running: number };
const stageOrder: Record<string, number> = { PurchaseOrder: 0, Receipt: 1, GoodsReturn: 2, Invoice: 3, PurchaseReturn: 4, Payment: 5 };
export const compareActivity = (a: ProcurementActivity, b: ProcurementActivity) =>
  day(a.date).localeCompare(day(b.date))
  || Number(a.id.startsWith("Reversal:")) - Number(b.id.startsWith("Reversal:"))
  || (stageOrder[a.kind] ?? 99) - (stageOrder[b.kind] ?? 99)
  || a.id.localeCompare(b.id);

/** Per-purchase-flow posted balances include pre-period history; display filters must not change them. */
export function buildP2PPositions(activity: ProcurementActivity[]) {
  type Position = { commitment: number | null; grni: number; ap: number; paid: number };
  const byFlow = new Map<string, Position>();
  const positions = new Map<string, Position>();
  for (const row of [...activity].sort(compareActivity)) {
    if (!row.flowReference) continue;
    const flowKey = `${supplierKey(row.vendorId, row.vendorName)}|${row.branch}|${row.flowReference}`;
    const previous = byFlow.get(flowKey) ?? { commitment: 0, grni: 0, ap: 0, paid: 0 };
    const position = {
      commitment: previous.commitment === null || row.commitmentImpact === null ? null
        : round3(previous.commitment + (row.commitmentImpact ?? 0)),
      grni: round3(previous.grni + (row.grniImpact ?? 0)),
      ap: round3(previous.ap + (row.postedApImpact ?? 0)),
      paid: round3(previous.paid + (row.paymentImpact ?? 0)),
    };
    byFlow.set(flowKey, position);
    positions.set(row.id, position);
  }
  return positions;
}

/** Opening from all pre-from history; running balance over every in-range row (filters applied later for display only). */
export function buildLedger(
  activity: ProcurementActivity[],
  o: { from: string; to: string; supplier: string; branch: string },
) {
  const scoped = activity
    .filter(a => (!o.supplier || supplierKey(a.vendorId, a.vendorName) === o.supplier) && (!o.branch || a.branch === o.branch))
    .sort(compareActivity);
  const opening = scoped.filter(a => o.from && day(a.date) < o.from).reduce((t, a) => t + a.balanceImpact, 0);
  let run = opening;
  const rows: LedgerRow[] = scoped
    .filter(a => (!o.from || day(a.date) >= o.from) && (!o.to || day(a.date) <= o.to))
    .map(a => { run = round3(run + a.balanceImpact); return { ...a, running: run }; });
  return { opening: round3(opening), closing: round3(run), rows };
}

function csvCell(v: string | number | null | undefined) {
  if (typeof v === "number") return String(v);
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, rows: Array<Array<string | number | null | undefined>>) {
  const text = "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}-${todayDate()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
