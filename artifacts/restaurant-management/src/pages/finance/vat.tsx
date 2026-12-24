import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { bahrainToday } from "@/lib/dashboard-date-ranges";
import {
  buildStatement, fiscalStartMonth, formatFils, formatPercent, formatVatDate, inRange, lastMonthRange,
  lastYearRange, periodLabel, priorRange, summarizeVat, toFils, variancePercent,
  type VatLine, type VatQuickPeriod, type VatStatementRow,
} from "@/lib/vat-report";
import { downloadVatExcel, downloadVatPdf, type VatExport } from "@/lib/vat-report-export";

const toLine = (line: any): VatLine => ({
  date: String(line.date ?? ""),
  reference: String(line.reference ?? ""),
  party: String(line.party ?? ""),
  source: String(line.source ?? "Other"),
  netAmount: Number(line.netAmount ?? line.net_amount) || 0,
  vatAmount: Number(line.vatAmount ?? line.vat_amount) || 0,
});

export default function VatReports() {
  const { data, isLoading, isError } = useQuery({ queryKey: ["vat-reports"], queryFn: api.finance.vatReports });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [quick, setQuick] = useState<VatQuickPeriod | null>(null);
  const [compareOn, setCompareOn] = useState(false);

  const d = data as any;
  const rawVatRate = d?.vatRate ?? d?.vat_rate;
  const vatRate: number | null = rawVatRate !== null && rawVatRate !== undefined && Number.isFinite(Number(rawVatRate))
    ? Number(rawVatRate)
    : null;
  const vatRegistered: boolean | null = typeof d?.vat_registered === "boolean" ? d.vat_registered : null;
  const company = d?.company ?? {};
  const fiscalSetting: string = company.fiscalYear ?? "";
  const configuredStart = fiscalStartMonth(fiscalSetting);
  const startMonth = configuredStart ?? 1;

  // A half-entered or reversed range must never be reported as a period.
  const rangeError = (from || to) && !(from && to)
    ? "Select both From and To dates."
    : from && to && from > to
      ? "From date must be on or before To date."
      : null;
  const period = from && to && !rangeError ? { from, to } : null;
  const comparing = Boolean(compareOn && quick && period);
  const priorPeriod = comparing ? priorRange(quick!, period!) : null;

  const allOutput: VatLine[] = (d?.outputLines ?? d?.output_lines ?? []).map(toLine);
  const allInput: VatLine[] = (d?.inputLines ?? d?.input_lines ?? []).map(toLine);
  const outputLines = allOutput.filter(line => inRange(line.date, period));
  const inputLines = allInput.filter(line => inRange(line.date, period));
  const priorOutput = priorPeriod ? allOutput.filter(line => inRange(line.date, priorPeriod)) : [];
  const priorInput = priorPeriod ? allInput.filter(line => inRange(line.date, priorPeriod)) : [];
  const summary = summarizeVat(outputLines, inputLines);
  const statement = buildStatement(summary, priorPeriod ? summarizeVat(priorOutput, priorInput) : undefined);

  const excludedDates: (string | null)[] = d?.unclassified_pos_dates ?? [];
  const excluded = excludedDates.length
    ? excludedDates.filter(date => date === null || inRange(date, period) || (priorPeriod && inRange(date, priorPeriod))).length
    : Number(d?.unclassified_pos_count) || 0;
  const notes = excluded
    ? [`${excluded} POS sale${excluded === 1 ? "" : "s"} without an itemized tax snapshot ${excluded === 1 ? "is" : "are"} excluded from VAT totals.`]
    : [];

  const applyQuick = (next: VatQuickPeriod) => {
    const today = bahrainToday();
    const range = next === "lastMonth" ? lastMonthRange(today) : lastYearRange(today, startMonth);
    setFrom(range.from);
    setTo(range.to);
    setQuick(next);
  };
  const editDates = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setQuick(null);
    setCompareOn(false);
  };
  const clearPeriod = () => { setFrom(""); setTo(""); setQuick(null); setCompareOn(false); };

  const report: VatExport = {
    companyName: company.name ?? "",
    vatNumber: company.vatNumber ?? "",
    period,
    priorPeriod,
    notes,
    statement,
    lines: [
      ...outputLines.map(line => ({ ...line, type: "Output" as const })),
      ...inputLines.map(line => ({ ...line, type: "Input" as const })),
    ],
    priorLines: [
      ...priorOutput.map(line => ({ ...line, type: "Output" as const })),
      ...priorInput.map(line => ({ ...line, type: "Input" as const })),
    ],
  };
  const ready = !isLoading && data !== undefined && !rangeError;
  const periodFile = period ? `_${period.from}_to_${period.to}` : "";

  return (
    <div className="p-4 md:p-8 max-w-[1100px] mx-auto space-y-4 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">VAT Report</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {vatRegistered === false ? "Not registered for VAT" : vatRate === null ? "VAT totals use stored transaction amounts" : `Standard rate ${(vatRate * 100).toFixed(0)}% · totals use stored transaction amounts`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!ready} onClick={() => downloadVatPdf(report)}>
            <FileText className="mr-1.5 h-4 w-4" />Export PDF
          </Button>
          <Button variant="outline" size="sm" disabled={!ready} onClick={() => downloadVatExcel(report)}>
            <FileSpreadsheet className="mr-1.5 h-4 w-4" />Export Excel
          </Button>
        </div>
      </div>

      <Card className="rounded-xl border p-4 space-y-2">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            From
            <Input type="date" value={from} onChange={event => editDates(setFrom)(event.target.value)} className="h-9 w-40" />
          </label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            To
            <Input type="date" value={to} onChange={event => editDates(setTo)(event.target.value)} className="h-9 w-40" />
          </label>
          <div className="flex gap-2" role="group" aria-label="Quick period filters">
            {([["lastMonth", "Last Month"], ["lastYear", "Last Year"]] as const).map(([value, label]) => (
              <Button key={value} size="sm" className="h-9" variant={quick === value ? "default" : "outline"}
                aria-pressed={quick === value} disabled={isLoading} onClick={() => applyQuick(value)}>
                {label}
              </Button>
            ))}
            <Button size="sm" variant="ghost" className="h-9" disabled={!from && !to} onClick={clearPeriod}>Clear</Button>
          </div>
          <label className={`ml-auto flex h-9 items-center gap-2 text-sm ${quick ? "" : "text-muted-foreground"}`}>
            <input type="checkbox" className="h-4 w-4" checked={comparing} disabled={!quick}
              onChange={event => setCompareOn(event.target.checked)} />
            Compare with prior period
          </label>
        </div>
        {!quick && <p className="text-xs text-muted-foreground">Choose Last Month or Last Year to enable comparison.</p>}
        {quick === "lastYear" && (
          <p className="text-xs text-muted-foreground">
            {configuredStart === null
              ? "Company fiscal year could not be read; calendar year is used."
              : `Last Year follows the company fiscal year (${fiscalSetting}).`}
          </p>
        )}
        {rangeError && <p role="alert" className="text-sm text-destructive">{rangeError}</p>}
      </Card>

      {notes.length > 0 && !rangeError && (
        <Card role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{notes[0]}</Card>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading VAT data…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load VAT data. Please try again.
        </Card>
      ) : rangeError ? null : (
        <>
          <Card className="rounded-xl border overflow-hidden">
            <div className="border-b px-5 py-3">
              {company.name && <p className="text-sm font-semibold">{company.name}{company.vatNumber ? ` · VAT ${company.vatNumber}` : ""}</p>}
              <h2 className="font-semibold" data-testid="vat-period">Period: {periodLabel(period)}</h2>
              {priorPeriod && <p className="text-sm text-muted-foreground">Compared with: {periodLabel(priorPeriod)}</p>}
              <p className="text-xs text-muted-foreground">All branches · Amounts in BHD · Brackets show negative values</p>
            </div>
            <Statement rows={statement} comparing={comparing} />
          </Card>

          {([
            ["Output VAT — Sales", outputLines, "output_vat_sales", "Output VAT transactions"],
            ["Input VAT — Purchases", inputLines, "input_vat_purchases", "Input VAT transactions"],
          ] as const).map(([title, lines, file, label]) => (
            <Card key={title} className="rounded-xl border overflow-hidden">
              <div className="border-b px-5 py-3">
                <h2 className="font-semibold">{title} ({lines.length} transactions)</h2>
              </div>
              <div className="p-4">
                <DataTable
                  data={lines.map((line, i) => ({
                    ...line,
                    id: `${line.reference}-${line.date}-${i}`,
                    netAmount: toFils(line.netAmount) / 1000,
                    vatAmount: toFils(line.vatAmount) / 1000,
                  }))}
                  columns={[
                    { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105, valueFormatter: params => formatVatDate(String(params.value ?? "")) },
                    { field: "reference", headerName: "Reference", filterable: true, minWidth: 115, cellClass: "font-mono text-xs text-primary" },
                    { field: "party", headerName: "Party", filterable: true, minWidth: 130, flex: 1.3 },
                    { field: "source", headerName: "Source", filterable: true, minWidth: 120 },
                    { field: "netAmount", headerName: "Taxable Value", dataType: "currency", filterable: true, minWidth: 115 },
                    { field: "vatAmount", headerName: "VAT", dataType: "currency", filterable: true, minWidth: 110, cellClass: "font-semibold" },
                  ]}
                  exportFilename={`${file}${periodFile}`}
                  emptyMessage="No transactions in this period"
                  ariaLabel={label}
                  getRowId={row => String(row.id)}
                />
              </div>
            </Card>
          ))}
        </>
      )}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh VAT data. Showing the last loaded data.</p>
      )}
    </div>
  );
}

function Statement({ rows, comparing }: { rows: VatStatementRow[]; comparing: boolean }) {
  const headings = comparing ? ["Current Period", "Prior Period", "Variance", "Variance %"] : ["Taxable Value", "VAT"];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" aria-label="VAT statement">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-5 py-2 text-left font-medium">VAT line</th>
            {headings.map(heading => <th key={heading} scope="col" className="px-5 py-2 text-right font-medium">{heading}</th>)}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.flatMap(row => {
            if (row.kind === "section") {
              return [(
                <tr key={row.label} className="border-t">
                  <th scope="colgroup" colSpan={headings.length + 1} className="px-5 pb-1 pt-3 text-left font-semibold">{row.label}</th>
                </tr>
              )];
            }
            const emphasis = row.kind === "net" ? "border-t-2 bg-muted/40 text-base font-bold" : row.kind === "total" ? "border-t font-semibold" : "";
            const indent = row.kind === "line" ? "pl-9" : "pl-5";
            if (!comparing) {
              return [(
                <tr key={row.label} className={emphasis}>
                  <th scope="row" className={`py-1.5 pr-5 text-left font-[inherit] ${indent}`}>{row.label}</th>
                  <td className="px-5 py-1.5 text-right">{row.net === undefined ? "" : formatFils(row.net)}</td>
                  <td className="px-5 py-1.5 text-right">{formatFils(row.vat ?? 0)}</td>
                </tr>
              )];
            }
            const bases = [
              ["taxable value", row.net, row.priorNet],
              ["VAT", row.vat, row.priorVat],
            ] as const;
            return bases.filter(([, now]) => now !== undefined).map(([basis, now, before]) => (
              <tr key={`${row.label}-${basis}`} className={basis === "VAT" ? emphasis : "text-muted-foreground"}>
                <th scope="row" className={`py-1.5 pr-5 text-left font-[inherit] ${indent}`}>
                  {row.label}{row.kind === "net" ? "" : ` · ${basis}`}
                </th>
                <td className="px-5 py-1.5 text-right">{formatFils(now!)}</td>
                <td className="px-5 py-1.5 text-right">{formatFils(before!)}</td>
                <td className="px-5 py-1.5 text-right">{formatFils(now! - before!)}</td>
                <td className="px-5 py-1.5 text-right">{formatPercent(variancePercent(now!, before!))}</td>
              </tr>
            ));
          })}
        </tbody>
      </table>
    </div>
  );
}
