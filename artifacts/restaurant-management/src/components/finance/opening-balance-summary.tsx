import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { fmtBHD } from "@/lib/opening-balance-validation";

export type OpeningBalanceSummaryLine = {
  id: string; batchId: string; batchNo: string; branch: string; division: string; code: string; name: string;
  date: string; transactionNo: string; reference?: string | null; description?: string | null;
  debit: number; credit: number; settledAmount: number; outstandingAmount: number; netBalance: number;
  ledgerAccountId?: string | null; journalId?: string | null;
};

/** Opening balances shown separately from invoices. Positive net = debt owed, negative = credit position. */
export function OpeningBalanceSummary({ lines, party, search = "" }: { lines: OpeningBalanceSummaryLine[] | undefined | null; party: "vendor" | "customer"; search?: string }) {
  const q = search.trim().toLowerCase();
  const rows = (lines ?? []).filter(l => !q || `${l.code} ${l.name} ${l.transactionNo} ${l.batchNo}`.toLowerCase().includes(q));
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
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 border-b"><tr>{["Batch", "Date", "Branch", "Div.", "Code", "Name", "Trans#", "Ref", "Debit", "Credit", "Settled", "Outstanding", "Position"].map(h => <th key={h} className="px-3 py-2.5 text-left font-medium text-muted-foreground text-xs">{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {rows.map(l => {
                const net = Number(l.netBalance);
                return (
                  <tr key={l.id} className="hover:bg-muted/20" data-testid={`row-opening-${l.id}`}>
                    <td className="px-3 py-2"><Link href={`/finance/opening-balances?batch=${encodeURIComponent(l.batchId)}`} className="font-mono text-xs text-primary hover:underline">{l.batchNo}</Link></td>
                    <td className="px-3 py-2 text-muted-foreground">{l.date}</td>
                    <td className="px-3 py-2">{l.branch}</td>
                    <td className="px-3 py-2">{l.division}</td>
                    <td className="px-3 py-2 font-mono text-xs">{l.code}</td>
                    <td className="px-3 py-2 font-medium">{l.name}</td>
                    <td className="px-3 py-2 font-mono text-xs">{l.transactionNo}</td>
                    <td className="px-3 py-2 text-xs">{l.reference || "-"}</td>
                    <td className="px-3 py-2 tabular-nums">{l.debit ? fmtBHD(l.debit) : ""}</td>
                    <td className="px-3 py-2 tabular-nums">{l.credit ? fmtBHD(l.credit) : ""}</td>
                    <td className="px-3 py-2 tabular-nums">{fmtBHD(l.settledAmount)}</td>
                    <td className="px-3 py-2 tabular-nums font-semibold">{fmtBHD(l.outstandingAmount)}</td>
                    <td className="px-3 py-2 text-xs">{net > 0 ? <span className="text-amber-700">Debt {fmtBHD(net)}</span> : net < 0 ? <span className="text-emerald-700">Credit {fmtBHD(Math.abs(net))}</span> : "Settled"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
