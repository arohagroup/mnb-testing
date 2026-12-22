import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { api } from "@/lib/api";
import { newCodeLabel } from "@/lib/account-hierarchy";
import { fmtBHD } from "@/lib/opening-balance-validation";

export type OpeningBalanceSummaryLine = {
  id: string; batchId: string; batchNo: string; journalNo?: string | null; branch: string; division: string; code: string; name: string;
  currentAccountCode?: string;
  date: string; transactionNo: string; reference?: string | null; description?: string | null;
  debit: number; credit: number; settledAmount: number; outstandingAmount: number; netBalance: number;
  ledgerAccountId?: string | null; journalId?: string | null;
};

/** Opening balances shown separately from invoices. Positive net = debt owed, negative = credit position. */
export function OpeningBalanceSummary({ lines, party, search = "" }: { lines: OpeningBalanceSummaryLine[] | undefined | null; party: "vendor" | "customer"; search?: string }) {
  const { data: accounts = [] } = useQuery({ queryKey: ["accounts"], queryFn: api.accounts.list });
  const accountCodeById = new Map((accounts as any[]).map(account => [String(account.id), newCodeLabel(account)]));
  const q = search.trim().toLowerCase();
  const rows = (lines ?? []).filter(l => !q || `${l.name} ${l.transactionNo} ${l.journalNo ?? ""} ${l.reference ?? ""} ${l.branch}`.toLowerCase().includes(q))
    .map(line => ({ ...line, currentAccountCode: accountCodeById.get(String(line.ledgerAccountId ?? "")) ?? "" }));
  const debt = rows.filter(l => Number(l.netBalance) > 0).reduce((s, l) => s + Number(l.netBalance), 0);
  const creditPos = rows.filter(l => Number(l.netBalance) < 0).reduce((s, l) => s + Math.abs(Number(l.netBalance)), 0);
  return (
    <Card className="rounded-2xl border overflow-hidden" data-testid="card-opening-balance-summary">
      <div className="px-6 py-4 border-b bg-muted/20 flex flex-wrap justify-between gap-3">
        <div>
          <h2 className="font-semibold">Opening Balances (brought forward)</h2>
          <p className="text-xs text-muted-foreground">Posted {party} opening rows. These are not invoices and are listed separately.</p>
        </div>
        <div className="flex gap-4 text-sm">
          <div><p className="text-xs text-muted-foreground">{party === "vendor" ? "Owed to suppliers" : "Owed by customers"}</p><p className="font-bold tabular-nums" data-testid="text-opening-debt">{fmtBHD(debt)}</p></div>
          <div><p className="text-xs text-muted-foreground">{party === "vendor" ? "Supplier credit / advances" : "Customer credit / advances"}</p><p className="font-bold tabular-nums text-emerald-700" data-testid="text-opening-credit">{fmtBHD(creditPos)}</p></div>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-6 py-6 text-sm text-muted-foreground" data-testid="status-opening-empty">No posted {party} opening balances{q ? " match this search" : ""}.</p>
      ) : (
        <div className="p-4">
          <DataTable
            data={rows}
            columns={[
              {
                field: "journalNo",
                headerName: "Voucher No.",
                filterable: true,
                minWidth: 110,
                cellRenderer: ({ data: l }: { data?: OpeningBalanceSummaryLine }) =>
                  l ? <Link href={`/finance/opening-balances?batch=${encodeURIComponent(l.batchId)}`} className="font-mono text-xs text-primary hover:underline">{l.journalNo || "—"}</Link> : null,
              },
              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
              { field: "branch", headerName: "Branch", filterable: true, minWidth: 115 },
              { field: "division", headerName: "Div.", minWidth: 75 },
              { field: "currentAccountCode", headerName: "Account Code", filterable: true, minWidth: 105, cellClass: "font-mono text-xs" },
              { field: "name", headerName: "Name", filterable: true, minWidth: 155, flex: 1.4, cellClass: "font-medium" },
              { field: "transactionNo", headerName: "Trans#", filterable: true, minWidth: 105, cellClass: "font-mono text-xs" },
              { field: "reference", headerName: "Ref", minWidth: 95, valueFormatter: ({ value }) => value || "-" },
              { field: "debit", headerName: "Debit", dataType: "currency", minWidth: 110 },
              { field: "credit", headerName: "Credit", dataType: "currency", minWidth: 110 },
              { field: "settledAmount", headerName: "Settled", dataType: "currency", minWidth: 110 },
              { field: "outstandingAmount", headerName: "Outstanding", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
              {
                field: "netBalance",
                headerName: "Position",
                dataType: "currency",
                minWidth: 130,
                cellRenderer: ({ value }: { value?: number }) => {
                  const net = Number(value ?? 0);
                  if (net > 0) return <span className="text-amber-700 text-xs">Debt {fmtBHD(net)}</span>;
                  if (net < 0) return <span className="text-emerald-700 text-xs">Credit {fmtBHD(Math.abs(net))}</span>;
                  return <span className="text-xs">Settled</span>;
                },
              },
            ]}
            exportFilename={`opening_balance_${party}`}
            ariaLabel={`Posted ${party} opening balances`}
            getRowId={(row) => String(row.id)}
          />
        </div>
      )}
    </Card>
  );
}
