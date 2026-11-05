import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

export default function BankReconciliation() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [selectedAccount, setSelectedAccount] = useState<string>("");

  const { data, isLoading, isError } = useQuery({ queryKey: ["bank-reconciliation"], queryFn: api.finance.bankReconciliation });
  const accounts: any[]     = (data as any)?.accounts     ?? [];
  const transactions: any[] = (data as any)?.transactions ?? [];

  const reconMutation = useMutation({
    mutationFn: ({ id, reconciled }: { id: string; reconciled: string }) =>
      api.finance.reconcileTxn(id, reconciled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bank-reconciliation"] }),
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const activeId = selectedAccount || (accounts[0]?.id ?? "");
  const activeAcc = accounts.find(a => a.id === activeId);
  const acctTxns = transactions.filter(t => (t.bankAccountId ?? t.bank_account_id) === activeId);

  const reconciledTxns    = acctTxns.filter(t => t.reconciled === "Yes");
  const unreconciledTxns  = acctTxns.filter(t => t.reconciled === "No");
  const accBal = (a: any) => Number(a?.currentBalance ?? a?.current_balance ?? a?.balance) || 0;
  const bookBalance       = accBal(activeAcc);
  const reconciledAmount  = reconciledTxns.reduce((s,t) => s + Number(t.credit) - Number(t.debit), 0);
  const unreconciledAmount= unreconciledTxns.reduce((s,t) => s + Number(t.credit) - Number(t.debit), 0);
  const adjustedBalance   = bookBalance + unreconciledAmount;

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Bank Reconciliation</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Reconcile bank statement transactions with book balance</p>
      </div>

      {/* Account selector */}
      <div className="flex flex-wrap gap-3">
        {accounts.map(acc => (
          <button
            key={acc.id}
            onClick={() => setSelectedAccount(acc.id)}
            className={`rounded-xl border px-4 py-3 text-left transition-all ${acc.id === activeId ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "border-border bg-muted/20 hover:bg-muted/40"}`}
          >
            <p className="text-xs text-muted-foreground">{acc.code}</p>
            <p className="font-semibold text-sm">{acc.name}</p>
            <p className="text-xs text-muted-foreground">{acc.branch}</p>
            <p className="text-xs font-bold mt-0.5">{fmtBHD(accBal(acc))}</p>
          </button>
        ))}
      </div>

      {isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load bank reconciliation data. Please try again.
        </Card>
      ) : activeAcc && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20">
              <p className="text-sm text-muted-foreground">Book Balance</p>
              <p className="text-xl font-bold text-blue-700 mt-1">{fmtBHD(bookBalance)}</p>
            </Card>
            <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
              <p className="text-sm text-muted-foreground">Reconciled</p>
              <p className="text-xl font-bold text-emerald-700 mt-1">{reconciledTxns.length} txns</p>
            </Card>
            <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
              <p className="text-sm text-muted-foreground">Unreconciled</p>
              <p className="text-xl font-bold text-amber-700 mt-1">{unreconciledTxns.length} txns</p>
              <p className="text-xs text-muted-foreground mt-0.5">{fmtBHD(Math.abs(unreconciledAmount))}</p>
            </Card>
            <Card className={`rounded-2xl border p-5 ${Math.abs(adjustedBalance-bookBalance)<0.01?"bg-emerald-50 dark:bg-emerald-900/20":"bg-amber-50 dark:bg-amber-900/20"}`}>
              <p className="text-sm text-muted-foreground">Adjusted Balance</p>
              <p className="text-xl font-bold mt-1">{fmtBHD(adjustedBalance)}</p>
            </Card>
          </div>

          {isLoading ? (
            <div className="text-center py-12 text-muted-foreground">Loading…</div>
          ) : (
            <Card className="rounded-2xl border overflow-hidden">
              <div className="px-6 py-4 border-b bg-muted/20 flex items-center justify-between">
                <h2 className="font-semibold">Transactions — {activeAcc.name}</h2>
                <span className="text-sm text-muted-foreground">{acctTxns.length} total · {reconciledTxns.length} reconciled</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 border-b">
                    <tr>
                      <th className="w-10"/>
                      {["Date","Reference","Description","Type","Debit","Credit","Balance","Status"].map(h=>(
                        <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {acctTxns.length===0 ? (
                      <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No transactions for this account</td></tr>
                    ) : acctTxns.map((t:any)=>(
                      <tr key={t.id} className={`hover:bg-muted/20 ${t.reconciled==="Yes"?"opacity-60":""}`}>
                        <td className="px-3 py-3 text-center">
                          <button
                            onClick={() => reconMutation.mutate({ id: t.id, reconciled: t.reconciled==="Yes"?"No":"Yes" })}
                            className="text-muted-foreground hover:text-primary transition-colors"
                          >
                            {t.reconciled==="Yes"
                              ? <CheckCircle2 className="w-4 h-4 text-emerald-500"/>
                              : <Circle className="w-4 h-4"/>}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{t.date}</td>
                        <td className="px-4 py-3 font-mono text-xs text-primary">{t.reference||"—"}</td>
                        <td className="px-4 py-3 max-w-xs truncate">{t.description}</td>
                        <td className="px-4 py-3"><Badge variant="outline" className="text-xs">{t.type}</Badge></td>
                        <td className="px-4 py-3 text-red-600">{Number(t.debit)>0?fmtBHD(Number(t.debit)):"—"}</td>
                        <td className="px-4 py-3 text-emerald-600">{Number(t.credit)>0?fmtBHD(Number(t.credit)):"—"}</td>
                        <td className="px-4 py-3 font-semibold">{fmtBHD(Number(t.balance))}</td>
                        <td className="px-4 py-3">
                          <Badge variant="outline" className={`text-xs ${t.reconciled==="Yes"?"bg-emerald-100 text-emerald-700 border-emerald-200":"bg-slate-100 text-slate-600"}`}>
                            {t.reconciled==="Yes"?"Reconciled":"Pending"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh bank reconciliation data. Showing the last loaded data.</p>
      )}
    </div>
  );
}
