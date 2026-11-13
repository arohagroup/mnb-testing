import type { ReactNode } from "react";
import { useMemo } from "react";
import { Download, Printer, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export const selectCls =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5 min-w-[9rem]">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

export function Stat({ label, value, tone, note }: { label: string; value: string; tone?: string; note?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${tone ?? ""}`}>{value}</div>
      {note && <div className="mt-1 text-[11px] text-muted-foreground">{note}</div>}
    </Card>
  );
}

interface Props {
  title: string;
  description: string;
  loading: boolean;
  error: boolean;
  fetching?: boolean;
  generatedAt?: string;
  empty: boolean;
  emptyText?: string;
  filters?: ReactNode;
  notice?: ReactNode;
  range?: { from: string; to: string };
  context?: string[];
  summary?: ReactNode;
  showPrint?: boolean;
  showExport?: boolean;
  onRefresh: () => void;
  onReset: () => void;
  onExport: () => void;
  children: ReactNode;
}

export function ReportShell(p: Props) {
  const badRange = !!p.range && !!p.range.from && !!p.range.to && p.range.from > p.range.to;
  const blocked = badRange;
  return (
    <div className="print-root p-4 sm:p-6 space-y-5" data-testid={`page-${p.title.toLowerCase().replace(/\W+/g, "-")}`}>
      <style>{`@media print{*{overflow:visible!important;max-height:none!important}body *{visibility:hidden}.print-root,.print-root *{visibility:visible}.print-root{position:absolute;left:0;top:0;width:100%}.print-hide{display:none!important}.print-only{display:block!important}}`}</style>
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{p.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground max-w-3xl">{p.description}</p>
          {p.generatedAt && (
            <p className="mt-1 text-xs text-muted-foreground">
              Server snapshot {new Date(p.generatedAt).toLocaleString()} - refreshes every 30 seconds
            </p>
          )}
        </div>
        <div className="print-hide flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={p.onRefresh} disabled={p.fetching} data-testid="button-refresh">
            <RefreshCw className={`h-4 w-4 ${p.fetching ? "animate-spin" : ""}`} />Refresh
          </Button>
          <Button variant="outline" size="sm" className="gap-2" onClick={p.onReset} data-testid="button-reset">
            <RotateCcw className="h-4 w-4" />Reset filters
          </Button>
          {p.showExport !== false && (
            <Button variant="outline" size="sm" className="gap-2" onClick={p.onExport} disabled={p.loading || p.error || p.empty || blocked} data-testid="button-export-csv">
              <Download className="h-4 w-4" />Export CSV
            </Button>
          )}
          {p.showPrint !== false && (
            <Button variant="outline" size="sm" className="gap-2" onClick={() => window.print()} disabled={p.loading || p.error || blocked} data-testid="button-print">
              <Printer className="h-4 w-4" />Print
            </Button>
          )}
        </div>
      </header>

      <div className="print-only hidden text-sm" data-testid="print-context">
        <p>Period: {p.range?.from || "start"} to {p.range?.to || "latest"}</p>
        {p.context && p.context.length > 0 ? <p>Filters: {p.context.join("; ")}</p> : <p>Filters: none</p>}
        <p>Printed {new Date().toLocaleString()}</p>
      </div>

      {badRange && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" data-testid="error-date-range">The From date is after the To date. Correct the range to see results.</div>}

      {p.notice && <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{p.notice}</div>}

      {p.filters && (
        <Card className="print-hide p-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => e.preventDefault()} aria-label="Filters">{p.filters}</form>
        </Card>
      )}

      {p.loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading report">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-20" />)}</div>
          <Skeleton className="h-64" />
        </div>
      ) : p.error ? (
        <Card className="p-8 text-center" role="alert">
          <p className="text-sm text-destructive">Could not load this report. No figures are shown.</p>
          <Button className="mt-4" onClick={p.onRefresh}>Retry</Button>
        </Card>
      ) : blocked ? null : (
        <>
          {p.summary}
          {p.empty ? (
            <Card className="p-10 text-center">
              <p className="font-medium">Nothing to show</p>
              <p className="mt-1 text-sm text-muted-foreground">{p.emptyText ?? "No records match the current filters."}</p>
              <Button variant="outline" className="mt-4" onClick={p.onReset}>Reset filters</Button>
            </Card>
          ) : (
            <Card className="print-area overflow-x-auto">{p.children}</Card>
          )}
        </>
      )}
    </div>
  );
}

export const thCls = "px-3 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground";

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function presetRange(k: string): [string, string] {
  const n = new Date();
  const t = iso(n);
  if (k === "today") return [t, t];
  if (k === "yesterday") { const y = new Date(n); y.setDate(n.getDate() - 1); return [iso(y), iso(y)]; }
  if (k === "week") { const s = new Date(n); s.setDate(n.getDate() - ((n.getDay() + 6) % 7)); return [iso(s), t]; }
  if (k === "month") return [iso(new Date(n.getFullYear(), n.getMonth(), 1)), t];
  if (k === "year") return [iso(new Date(n.getFullYear(), 0, 1)), t];
  return ["", ""];
}

export function DatePresets({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const current = useMemo(() => {
    if (!from && !to) return "all";
    for (const k of ["today", "yesterday", "week", "month", "year"]) {
      const [a, b] = presetRange(k);
      if (a === from && b === to) return k;
    }
    return "custom";
  }, [from, to]);
  return (
    <Field label="Period" id="period-preset">
      <select id="period-preset" className={selectCls} value={current}
        onChange={e => { if (e.target.value !== "custom") { const [a, b] = presetRange(e.target.value); onChange(a, b); } }}>
        <option value="all">All dates</option>
        <option value="today">Today</option><option value="yesterday">Yesterday</option>
        <option value="week">This week</option><option value="month">This month</option>
        <option value="year">This year</option><option value="custom">Custom</option>
      </select>
    </Field>
  );
}
