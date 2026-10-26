import { useMemo, useState } from "react";
import { Search, Users, Download, CreditCard } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { netPay, fmtBHD, type PayrollEntry, type PayrollStatus } from "@/data/shared-data";
import { api } from "@/lib/api";

function monthKey(period: string) {
  const trimmed = period.trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) return trimmed.slice(0, 7);
  const parsed = new Date(`${trimmed} 1`);
  return Number.isNaN(parsed.getTime())
    ? trimmed.toLowerCase()
    : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}`;
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

const STATUS_COLORS: Record<PayrollStatus, string> = {
  Draft:    "bg-slate-100 text-slate-600 border-slate-200",
  Approved: "bg-blue-100 text-blue-700 border-blue-200",
  Paid:     "bg-emerald-100 text-emerald-700 border-emerald-200",
};

export default function Payroll() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [monthSelection, setMonthSelection] = useState("");
  const [viewEntry, setViewEntry] = useState<PayrollEntry | null>(null);
  const [statusFilter, setStatusFilter] = useState<PayrollStatus | null>(null);
  const [paymentEntry, setPaymentEntry] = useState<PayrollEntry | null>(null);
  const [paymentDate, setPaymentDate] = useState(todayIso);
  const [bankAccountId, setBankAccountId] = useState("");
  const [paymentReference, setPaymentReference] = useState("");

  const { data: payroll = [] } = useQuery({ queryKey: ["payroll"], queryFn: api.payroll.list });
  const monthOptions = useMemo(() => {
    const current = todayIso().slice(0, 7);
    return [...new Set([current, ...(payroll as PayrollEntry[]).map(e => monthKey(e.period ?? ""))])]
      .sort((a, b) => b.localeCompare(a));
  }, [payroll]);
  const month = monthSelection || monthOptions[0] || todayIso().slice(0, 7);
  const monthRows = (payroll as PayrollEntry[]).filter(e => monthKey(e.period ?? "") === month);

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.payroll.updateStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payroll"] }),
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const paymentOptionsQuery = useQuery({
    queryKey: ["payroll-payment-options", paymentEntry?.id],
    queryFn: () => api.payroll.paymentOptions(paymentEntry!.id),
    enabled: !!paymentEntry,
  });
  const paymentMutation = useMutation({
    mutationFn: () => api.payroll.recordPayment(paymentEntry!.id, {
      bankAccountId, paymentDate, reference: paymentReference,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["payroll"] });
      queryClient.invalidateQueries({ queryKey: ["general-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["finance-account-mappings"] });
      setPaymentEntry(null);
      setBankAccountId("");
      setPaymentReference("");
      toast({ title: "Payment journal posted", description: "Payroll is marked paid and the mapped bank account is credited. No bank transfer was sent." });
    },
    onError: (e: any) => toast({ title: "Payment not recorded", description: e.message, variant: "destructive" }),
  });

  const filtered = monthRows.filter(e => {
    const q = search.toLowerCase();
    const matchQ = e.name.toLowerCase().includes(q) || (e.employeeId ?? "").toLowerCase().includes(q) || e.department.toLowerCase().includes(q);
    return matchQ && (!statusFilter || e.status === statusFilter);
  });

  const totalGross = monthRows.reduce((s, e) => s + Number(e.basicSalary) + Number(e.allowances) + Number(e.overtime), 0);
  const totalDeductions = monthRows.reduce((s, e) => s + Number(e.deductions) + Number(e.socialInsurance), 0);
  const totalNet   = monthRows.reduce((s, e) => s + netPay(e), 0);

  const approveAll = async () => {
    const drafts = monthRows.filter(e => e.status === "Draft");
    const results = await Promise.all(drafts.map(e => statusMutation.mutateAsync({ id: e.id, status: "Approved" })));
    const needsReview = results.filter((entry: any) => entry.financePostingStatus !== "Posted").length;
    toast({
      title: "Payroll approved",
      description: needsReview
        ? `${results.length - needsReview} posted to Finance; ${needsReview} need account mapping review before payment.`
        : `${results.length} entries approved and posted to Finance.`,
    });
  };

  const exportPayrollCsv = () => {
    const rows = [
      ["Employee ID", "Employee", "Department", "Branch", "Period", "Basic Salary (BHD)", "Allowances (BHD)", "Overtime (BHD)", "Deductions (BHD)", "Social Insurance (BHD)", "Net Pay (BHD)", "Status"],
      ...monthRows.map(e => [
        e.employeeId, e.name, e.department, e.branch, e.period,
        e.basicSalary, e.allowances, e.overtime, e.deductions, e.socialInsurance, netPay(e), e.status,
      ]),
    ];
    const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `payroll-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payroll</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Review payroll, post approved amounts, and record payments against mapped bank accounts.</p>
        </div>
        <div className="flex gap-2 items-center">
          <select value={month} onChange={e => setMonthSelection(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
            {monthOptions.map(key => <option key={key} value={key}>{(() => {
              const [year, monthNumber] = key.split("-");
              return new Date(Number(year), Number(monthNumber) - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
            })()}</option>)}
          </select>
          <Button variant="outline" className="rounded-xl gap-2" onClick={approveAll} disabled={!monthRows.some(e => e.status === "Draft") || statusMutation.isPending}>
            <Users className="w-4 h-4" /> Approve All
          </Button>
          <Button variant="outline" className="rounded-xl gap-2" onClick={exportPayrollCsv} disabled={!monthRows.length}>
            <Download className="w-4 h-4" /> Export Payroll CSV
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Employees</p>
          <p className="text-2xl font-bold mt-1">{monthRows.length}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-blue-50 dark:bg-blue-900/20 border-blue-200/60">
          <p className="text-sm text-muted-foreground">Gross Payroll</p>
          <p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">{fmtBHD(totalGross)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20 border-red-200/60">
          <p className="text-sm text-muted-foreground">Deductions (incl. SIO)</p>
          <p className="text-xl font-bold text-red-700 dark:text-red-400 mt-1">{fmtBHD(totalDeductions)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/60">
          <p className="text-sm text-muted-foreground">Net Payable</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{fmtBHD(totalNet)}</p>
        </Card>
      </div>

      {/* Search + filter */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search employees…" className="pl-9 rounded-xl" />
        </div>
        {([null, "Draft", "Approved", "Paid"] as (PayrollStatus | null)[]).map(s => (
          <button
            key={s ?? "all"}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}
          >
            {s ?? "All"} ({s ? monthRows.filter(e => e.status === s).length : monthRows.length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 bg-muted/40 border-b border-border text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>Employee</span><span>Dept</span><span className="text-right">Basic</span>
          <span className="text-right">Allow.</span><span className="text-right">OT</span>
          <span className="text-right text-red-700">Deduct.</span><span className="text-right text-amber-700">SIO</span>
          <span className="text-right text-emerald-700">Net Pay</span><span>Status</span>
        </div>
        <div className="divide-y divide-border/50">
          {filtered.map(e => (
            <div
              key={e.id}
              onClick={() => setViewEntry(e)}
              className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 items-center hover:bg-muted/10 transition-colors cursor-pointer"
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{e.name}</p>
                <p className="text-xs text-muted-foreground">{e.employeeId} · {e.branch}</p>
              </div>
              <span className="text-xs text-muted-foreground">{e.department}</span>
              <span className="text-sm font-mono text-right">{fmtBHD(e.basicSalary)}</span>
              <span className="text-sm font-mono text-right">{fmtBHD(e.allowances)}</span>
              <span className="text-sm font-mono text-right">{e.overtime > 0 ? fmtBHD(e.overtime) : "—"}</span>
              <span className="text-sm font-mono text-right text-red-600">{e.deductions > 0 ? `(${fmtBHD(e.deductions)})` : "—"}</span>
              <span className="text-sm font-mono text-right text-amber-600">{fmtBHD(e.socialInsurance)}</span>
              <span className="text-sm font-mono text-right font-bold text-emerald-700">{fmtBHD(netPay(e))}</span>
              <Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
            </div>
          ))}
          {/* Mobile */}
          {filtered.map(e => (
            <div key={`m-${e.id}`} onClick={() => setViewEntry(e)} className="md:hidden px-4 py-3 space-y-1.5 cursor-pointer active:bg-muted/30">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-semibold">{e.name}</p>
                  <p className="text-xs text-muted-foreground">{e.employeeId} · {e.department}</p>
                </div>
                <Badge variant="outline" className={`text-[10px] font-semibold border ${STATUS_COLORS[e.status]}`}>{e.status}</Badge>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Net Pay</span>
                <span className="font-bold text-emerald-700">{fmtBHD(netPay(e))}</span>
              </div>
            </div>
          ))}
        </div>
        {/* Totals */}
        <div className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto] gap-3 px-5 py-3 bg-muted/30 border-t-2 border-border font-bold text-sm">
          <span className="col-span-2 text-primary">TOTAL</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, e) => s + e.basicSalary, 0))}</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, e) => s + e.allowances, 0))}</span>
          <span className="text-right font-mono">{fmtBHD(filtered.reduce((s, e) => s + e.overtime, 0))}</span>
          <span className="text-right font-mono text-red-600">{fmtBHD(filtered.reduce((s, e) => s + e.deductions, 0))}</span>
          <span className="text-right font-mono text-amber-600">{fmtBHD(filtered.reduce((s, e) => s + e.socialInsurance, 0))}</span>
          <span className="text-right font-mono text-emerald-700">{fmtBHD(filtered.reduce((s, e) => s + netPay(e), 0))}</span>
          <span />
        </div>
      </Card>

      {/* Detail dialog */}
      <Dialog open={!!viewEntry} onOpenChange={v => !v && setViewEntry(null)}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl">
          {viewEntry && (
            <>
              <DialogHeader>
                <DialogTitle>{viewEntry.name}</DialogTitle>
                <DialogDescription>{viewEntry.employeeId} · {viewEntry.department} · {viewEntry.branch} · {viewEntry.period}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-3 text-sm py-2">
                {[
                  { label: "Basic Salary",    value: fmtBHD(viewEntry.basicSalary)    },
                  { label: "Allowances",      value: fmtBHD(viewEntry.allowances)     },
                  { label: "Overtime",        value: fmtBHD(viewEntry.overtime)       },
                  { label: "Deductions",      value: `(${fmtBHD(viewEntry.deductions)})` },
                  { label: "Social Insurance",value: `(${fmtBHD(viewEntry.socialInsurance)})` },
                  { label: "Net Pay",         value: fmtBHD(netPay(viewEntry))        },
                ].map(f => (
                  <div key={f.label} className="bg-muted/30 rounded-xl px-3 py-2">
                    <p className="text-xs text-muted-foreground">{f.label}</p>
                    <p className={`font-bold mt-0.5 ${f.label === "Net Pay" ? "text-emerald-700 text-base" : ""}`}>{f.value}</p>
                  </div>
                ))}
              </div>
              <DialogFooter className="gap-2 border-t pt-4">
                <Button variant="outline" onClick={() => setViewEntry(null)} className="rounded-xl">Close</Button>
                {viewEntry.status === "Approved" && (
                  <Button onClick={() => {
                    setPaymentDate(todayIso());
                    setPaymentEntry(viewEntry);
                    setViewEntry(null);
                  }} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white">
                    <CreditCard className="w-4 h-4 mr-2" /> Record Bank Payment
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!paymentEntry} onOpenChange={open => !open && setPaymentEntry(null)}>
        <DialogContent className="sm:max-w-[520px] rounded-2xl">
          {paymentEntry && (
            <>
              <DialogHeader>
                <DialogTitle>Record payroll payment</DialogTitle>
                <DialogDescription>
                  {paymentEntry.name} · {paymentEntry.branch} · {paymentEntry.period}
                  <br />This posts a journal entry; it does not send money or initiate a bank/WPS transfer.
                </DialogDescription>
              </DialogHeader>
              {paymentOptionsQuery.isLoading ? (
                <p className="py-4 text-sm text-muted-foreground">Loading mapped bank accounts…</p>
              ) : paymentOptionsQuery.isError ? (
                <p role="alert" className="py-4 text-sm text-destructive">
                  {(paymentOptionsQuery.error as Error).message}
                </p>
              ) : (
                <div className="space-y-4 py-2">
                  <div className="rounded-xl bg-muted/30 p-3 text-sm">
                    <span className="text-muted-foreground">Net payment</span>
                    <strong className="float-right">{fmtBHD(paymentOptionsQuery.data?.amount ?? netPay(paymentEntry))}</strong>
                  </div>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Bank account
                    <select
                      className="w-full rounded-xl border border-input bg-background px-3 py-2.5"
                      value={bankAccountId}
                      onChange={event => setBankAccountId(event.target.value)}
                    >
                      <option value="">Select a mapped bank account</option>
                      {paymentOptionsQuery.data?.banks.map((bank: any) => (
                        <option key={bank.id} value={bank.id}>{bank.code} — {bank.name}{bank.bankName ? ` (${bank.bankName})` : ""}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Payment date
                    <Input type="date" value={paymentDate} onChange={event => setPaymentDate(event.target.value)} />
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Reference (optional)
                    <Input value={paymentReference} onChange={event => setPaymentReference(event.target.value)} maxLength={120} placeholder="Bank or internal reference" />
                  </label>
                  {!paymentOptionsQuery.data?.banks.length && (
                    <p className="text-sm text-amber-700">No bank account is mapped for this outlet. Configure the branch mapping in Chart of Accounts first.</p>
                  )}
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setPaymentEntry(null)}>Cancel</Button>
                <Button
                  onClick={() => paymentMutation.mutate()}
                  disabled={!bankAccountId || !paymentDate || !paymentOptionsQuery.data?.banks.length || paymentMutation.isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {paymentMutation.isPending ? "Posting…" : "Post Payment Journal"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
