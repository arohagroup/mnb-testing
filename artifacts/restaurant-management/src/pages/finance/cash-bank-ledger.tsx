import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

export default function CashBankLedger() {
  const [selectedAccount, setSelectedAccount] = useState<string>("");

  const { data: accounts, isLoading: loadingAccs, isError: accountsError } = useQuery({ queryKey: ["bank-accounts"], queryFn: api.finance.bankAccounts });
  const { data: txns, isLoading: loadingTxns, isError: transactionsError } = useQuery({
    queryKey: ["bank-transactions", selectedAccount],
    queryFn: () => api.finance.bankTransactions(selectedAccount || undefined),
  });

  const accs: any[] = Array.isArray(accounts) ? accounts : [];
  const transactions: any[] = Array.isArray(txns) ? txns : [];

  const activeAcc = accs.find(a => a.id === selectedAccount) || accs[0];
  const displayTxns = selectedAccount
    ? transactions
    : transactions.filter(t => (t.bankAccountId ?? t.bank_account_id) === (accs[0]?.id ?? ""));

  const accBal = (a: any) => Number(a.currentBalance ?? a.current_balance ?? a.balance) || 0;
  const totalBalance = accs.reduce((s, a) => s + accBal(a), 0);

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Cash & Bank Ledger</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Transaction history by cash/bank account</p>
      </div>

      {/* Account cards */}
      {loadingAccs ? (
        <div className="text-center py-8 text-muted-foreground">Loading accounts…</div>
      ) : accountsError && accounts === undefined ? (
        <div role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load cash and bank accounts. Please try again.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {accs.map(acc => (
            <button
              key={acc.id}
              onClick={() => setSelectedAccount(acc.id === selectedAccount ? "" : acc.id)}
              className={`rounded-2xl border p-5 text-left transition-all ${acc.id === (selectedAccount || accs[0]?.id)
                ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                : "border-border bg-muted/20 hover:bg-muted/40"}`}
            >
              <p className="text-xs text-muted-foreground font-mono">{acc.code}</p>
              <p className="font-semibold text-sm mt-0.5 truncate">{acc.name}</p>
              <p className="text-xs text-muted-foreground">{acc.bankName ?? acc.bank_name}</p>
              <p className="text-lg font-bold mt-2">{fmtBHD(accBal(acc))}</p>
              <Badge variant="outline" className="text-xs mt-1">{acc.type}</Badge>
            </button>
          ))}
          <div className="rounded-2xl border p-5 bg-indigo-50 dark:bg-indigo-900/20">
            <p className="text-xs text-muted-foreground">Total Cash & Bank</p>
            <p className="text-lg font-bold text-indigo-700 dark:text-indigo-400 mt-2">{fmtBHD(totalBalance)}</p>
          </div>
        </div>
      )}

      {/* Transaction table */}
      {loadingTxns ? (
        <div className="text-center py-8 text-muted-foreground">Loading transactions…</div>
      ) : transactionsError && txns === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load cash and bank transactions. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-muted/20 flex items-center justify-between">
            <h2 className="font-semibold">{activeAcc ? `Transactions — ${activeAcc.name}` : "All Transactions"}</h2>
            <span className="text-sm text-muted-foreground">{displayTxns.length} entries</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Date","Reference","Description","Type","Debit","Credit","Balance","Reconciled"].map(h => (
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {displayTxns.length === 0 ? (
                  <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No transactions found</td></tr>
                ) : displayTxns.map((t: any) => (
                  <tr key={t.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 text-muted-foreground">{t.date}</td>
                    <td className="px-4 py-3 font-mono text-xs text-primary">{t.reference||"—"}</td>
                    <td className="px-4 py-3 max-w-xs truncate">{t.description}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="text-xs">{t.type}</Badge>
                    </td>
                    <td className="px-4 py-3 text-red-600 font-medium">{Number(t.debit) > 0 ? fmtBHD(Number(t.debit)) : "—"}</td>
                    <td className="px-4 py-3 text-emerald-600 font-medium">{Number(t.credit) > 0 ? fmtBHD(Number(t.credit)) : "—"}</td>
                    <td className="px-4 py-3 font-semibold">{fmtBHD(Number(t.balance))}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-xs ${t.reconciled==="Yes" ? "bg-emerald-100 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
                        {t.reconciled}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {(accountsError && accounts !== undefined) || (transactionsError && txns !== undefined) ? (
        <p role="status" className="text-sm text-amber-700">Could not refresh cash and bank data. Showing the last loaded data.</p>
      ) : null}
    </div>
  );
}
