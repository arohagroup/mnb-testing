import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

export default function VatReports() {
  const { data, isLoading, isError } = useQuery({ queryKey: ["vat-reports"], queryFn: api.finance.vatReports });

  const d = data as any;
  const rawVatRate = d?.vatRate ?? d?.vat_rate;
  const vatRate: number | null = rawVatRate !== null && rawVatRate !== undefined && Number.isFinite(Number(rawVatRate))
    ? Number(rawVatRate)
    : null;
  const vatRegistered: boolean | null = typeof d?.vat_registered === "boolean" ? d.vat_registered : null;
  const unclassifiedPosCount: number = Number(d?.unclassified_pos_count) || 0;
  const outputLines: any[] = d?.outputLines ?? d?.output_lines ?? [];
  const inputLines: any[]  = d?.inputLines  ?? d?.input_lines  ?? [];
  const totalOutput: number = d?.totalOutput ?? d?.total_output ?? 0;
  const totalInput: number  = d?.totalInput  ?? d?.total_input  ?? 0;
  const netPayable: number  = d?.netPayable  ?? d?.net_payable  ?? 0;

  const nm = (l: any) => Number(l.netAmount ?? l.net_amount) || 0;
  const va = (l: any) => Number(l.vatAmount ?? l.vat_amount) || 0;
  const totalNetOutput = outputLines.reduce((s,l)=>s+nm(l),0);
  const totalNetInput  = inputLines.reduce((s,l)=>s+nm(l),0);
  const backOfficeOutput: any = d?.sources?.back_office ?? d?.backOffice ?? d?.back_office ?? {};
  const backOfficeVat = Number(backOfficeOutput.vat ?? backOfficeOutput.totalVat ?? backOfficeOutput.total_vat ?? 0);
  const backOfficeCount = Number(backOfficeOutput.count ?? backOfficeOutput.invoiceCount ?? (backOfficeOutput.lines ?? backOfficeOutput.invoices ?? []).length);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">VAT Reports</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          VAT totals use stored transaction amounts{vatRate === null ? "" : ` · ${vatRate * 100}% configured standard rate`}
        </p>
        <p className="text-xs text-muted-foreground mt-2">Source integrity: Back-office invoice VAT is identified separately; combined output and input behavior is unchanged and records are not deduplicated.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
          <p className="text-sm text-muted-foreground">Output VAT (Sales)</p>
          <p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalOutput)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">On {fmtBHD(totalNetOutput)} net sales</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">Input VAT (Purchases)</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalInput)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">On {fmtBHD(totalNetInput)} net purchases</p>
        </Card>
        <Card className={`rounded-2xl border p-5 ${netPayable>=0?"bg-amber-50 dark:bg-amber-900/20":"bg-emerald-50 dark:bg-emerald-900/20"}`}>
          <p className="text-sm text-muted-foreground">Net VAT {netPayable>=0?"Payable":"Reclaimable"}</p>
          <p className={`text-xl font-bold mt-1 ${netPayable>=0?"text-amber-700 dark:text-amber-400":"text-emerald-700 dark:text-emerald-400"}`}>{fmtBHD(Math.abs(netPayable))}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{netPayable>=0?"Due to NBR":"Refund from NBR"}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Configured VAT Rate</p>
          <p className="text-xl font-bold mt-1">
            {vatRegistered === false ? "Not registered" : vatRate === null ? "—" : `${(vatRate * 100).toFixed(0)}%`}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">Display only; transaction VAT comes from saved source values</p>
        </Card>
      </div>
      <Card className="rounded-2xl border border-blue-200 bg-blue-50/60 dark:bg-blue-900/20 p-5">
        <div className="flex items-center justify-between gap-4">
          <div><p className="text-sm font-semibold">Back-office invoice source total</p><p className="text-xs text-muted-foreground mt-1">{backOfficeCount} source records</p></div>
          <p className="text-lg font-bold text-blue-700 dark:text-blue-300">{fmtBHD(backOfficeVat)}</p>
        </div>
      </Card>

      {!isLoading && unclassifiedPosCount > 0 && (
        <Card role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          {unclassifiedPosCount} POS sale{unclassifiedPosCount === 1 ? "" : "s"} lack an itemized tax snapshot and are excluded from VAT totals.
        </Card>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading VAT data…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load VAT data. Please try again.
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Output VAT */}
          <Card className="rounded-2xl border overflow-hidden">
            <div className="px-6 py-4 border-b bg-blue-50 dark:bg-blue-900/20">
              <h2 className="font-semibold text-blue-700 dark:text-blue-400">Output VAT — Sales ({outputLines.length} transactions)</h2>
            </div>
            <div className="p-4">
              <DataTable
                data={outputLines.map((l: any, i: number) => ({
                  id: `${l.reference ?? i}-${i}`,
                  date: l.date,
                  reference: l.reference,
                  party: l.party,
                  netAmount: nm(l),
                  vatAmount: va(l),
                }))}
                columns={[
                  { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
                  { field: "reference", headerName: "Reference", filterable: true, minWidth: 115, cellClass: "font-mono text-xs text-primary" },
                  { field: "party", headerName: "Party", filterable: true, minWidth: 130, flex: 1.3 },
                  { field: "netAmount", headerName: "Net Amount", dataType: "currency", filterable: true, minWidth: 115 },
                  { field: "vatAmount", headerName: "VAT", dataType: "currency", filterable: true, minWidth: 110, cellClass: "font-semibold text-blue-700" },
                ]}
                pinnedBottomRowData={[{ party: "Total Output VAT", netAmount: totalNetOutput, vatAmount: totalOutput }]}
                exportFilename="output_vat_sales"
                emptyMessage="No output VAT transactions"
                ariaLabel="Output VAT transactions"
                getRowId={(row) => String(row.id)}
              />
            </div>
          </Card>

          {/* Input VAT */}
          <Card className="rounded-2xl border overflow-hidden">
            <div className="px-6 py-4 border-b bg-emerald-50 dark:bg-emerald-900/20">
              <h2 className="font-semibold text-emerald-700 dark:text-emerald-400">Input VAT — Purchases ({inputLines.length} transactions)</h2>
            </div>
            <div className="p-4">
              <DataTable
                data={inputLines.map((l: any, i: number) => ({
                  id: `${l.reference ?? i}-${i}`,
                  date: l.date,
                  reference: l.reference,
                  party: l.party,
                  netAmount: nm(l),
                  vatAmount: va(l),
                }))}
                columns={[
                  { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
                  { field: "reference", headerName: "Reference", filterable: true, minWidth: 115, cellClass: "font-mono text-xs text-primary" },
                  { field: "party", headerName: "Party", filterable: true, minWidth: 130, flex: 1.3 },
                  { field: "netAmount", headerName: "Net Amount", dataType: "currency", filterable: true, minWidth: 115 },
                  { field: "vatAmount", headerName: "VAT", dataType: "currency", filterable: true, minWidth: 110, cellClass: "font-semibold text-emerald-700" },
                ]}
                pinnedBottomRowData={[{ party: "Total Input VAT", netAmount: totalNetInput, vatAmount: totalInput }]}
                exportFilename="input_vat_purchases"
                emptyMessage="No input VAT transactions"
                ariaLabel="Input VAT transactions"
                getRowId={(row) => String(row.id)}
              />
            </div>
          </Card>
        </div>
      )}

      {/* Net payable */}
      {!isLoading && !isError && (
        <Card className={`rounded-2xl border p-6 ${netPayable>=0?"bg-amber-50 dark:bg-amber-900/20":"bg-emerald-50 dark:bg-emerald-900/20"}`}>
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold">Net VAT {netPayable>=0?"Payable to NBR":"Reclaimable from NBR"}</h2>
              <p className="text-sm text-muted-foreground">Output VAT − Input VAT = {fmtBHD(totalOutput)} − {fmtBHD(totalInput)}</p>
            </div>
            <p className={`text-3xl font-bold ${netPayable>=0?"text-amber-700 dark:text-amber-400":"text-emerald-700 dark:text-emerald-400"}`}>{fmtBHD(Math.abs(netPayable))}</p>
          </div>
        </Card>
      )}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh VAT data. Showing the last loaded data.</p>
      )}
    </div>
  );
}
