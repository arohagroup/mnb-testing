import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { change, pctText } from "@/lib/dashboard-metrics";

export function Panel({ title, subtitle, action, children, className = "" }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`dash-panel rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0"><h2 className="text-lg font-semibold tracking-tight text-slate-800">{title}</h2>{subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}</div>
      {action}
    </div>
    {children}
  </section>;
}

export function ChangeChip({ current, previous, inverse = false }: { current: number; previous: number | null | undefined; inverse?: boolean }) {
  const c = change(current, previous);
  if (c.direction === "none") return <span className="text-[10px] font-semibold text-slate-400">No comparison</span>;
  const good = c.direction === "flat" ? null : inverse ? c.direction === "down" : c.direction === "up";
  const tone = good == null ? "bg-slate-100 text-slate-600" : good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700";
  const Icon = c.direction === "up" ? ArrowUpRight : c.direction === "down" ? ArrowDownRight : Minus;
  const word = c.direction === "up" ? "Increase" : c.direction === "down" ? "Decrease" : "No change";
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`} title={word}><Icon className="h-3 w-3" aria-hidden="true" /><span className="sr-only">{word}: </span>{pctText(c.pct)}</span>;
}

export function EmptyState({ title, detail, height = "h-44" }: { title: string; detail: string; height?: string }) {
  return <div className={`flex ${height} flex-col items-center justify-center rounded-lg bg-slate-50 px-4 text-center`}><p className="text-sm font-semibold text-slate-600">{title}</p><p className="mt-1 text-xs text-slate-400">{detail}</p></div>;
}

export function Segmented<T extends string>({ value, options, onChange, label, testId }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string; testId?: string }) {
  return <div role="group" aria-label={label} className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1">
    {options.map(([id, text]) => <button type="button" key={id} aria-pressed={value === id} data-testid={testId ? `${testId}-${id}` : undefined} onClick={() => onChange(id)} className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${value === id ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}>{text}</button>)}
  </div>;
}

export const tooltipStyle = { contentStyle: { border: "1px solid #e1e5ee", borderRadius: 10, boxShadow: "0 8px 30px rgba(37,48,74,.10)", fontSize: 12 }, labelStyle: { color: "#526075", fontWeight: 700 } };
export const compactNumber = (v: number) => Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("en-BH", { maximumFractionDigits: 1 })}k` : v.toLocaleString("en-BH", { maximumFractionDigits: 0 });
