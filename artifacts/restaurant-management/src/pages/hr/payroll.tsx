import { useState } from "react";
import { Search, Users, Download, Eye } from "lucide-react";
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

const DEPARTMENTS = ["Kitchen", "Front of House", "Management", "Delivery", "Finance", "Procurement", "HR"];
const BRANCHES    = ["Head Office", "Hoora", "Juffair", "Riffa", "Muharraq", "Zallaq", "Isa Town"];
const MONTHS      = ["July 2026", "June 2026", "May 2026", "April 2026"];

const STATUS_COLORS: Record<PayrollStatus, string> = {
  Draft:    "bg-slate-100 text-slate-600 border-slate-200",
  Approved: "bg-blue-100 text-blue-700 border-blue-200",
  Paid:     "bg-emerald-100 text-emerald-700 border-emerald-200",
};

export default function Payroll() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch]       = useState("");
  const [month, setMonth]         = useState(MONTHS[0]);
  const [viewEntry, setViewEntry] = useState<PayrollEntry | null>(null);
  const [statusFilter, setStatusFilter] = useState<PayrollStatus | null>(null);

  const { data: payroll = [] } = useQuery({ queryKey: ["payroll"], queryFn: api.payroll.list });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.payroll.updateStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payroll"] }),
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = (payroll as PayrollEntry[]).filter(e => {
    const q = search.toLowerCase();
    const matchQ = e.name.toLowerCase().includes(q) || (e.employeeId ?? "").toLowerCase().includes(q) || e.department.toLowerCase().includes(q);
    return matchQ && (!statusFilter || e.status === statusFilter);
  });

  const totalGross = (payroll as PayrollEntry[]).reduce((s, e) => s + Number(e.basicSalary) + Number(e.allowances) + Number(e.overtime), 0);
  const totalDeductions = (payroll as PayrollEntry[]).reduce((s, e) => s + Number(e.deductions) + Number(e.socialInsurance), 0);
  const totalNet   = (payroll as PayrollEntry[]).reduce((s, e) => s + netPay(e), 0);

  const approveAll = async () => {
    const drafts = (payroll as PayrollEntry[]).filter(e => e.status === "Draft");
    await Promise.all(drafts.map(e => statusMutation.mutateAsync({ id: e.id, status: "Approved" })));
    toast({ title: "Payroll Approved", description: "All draft entries have been approved." });
  };

  const processPayment = (id: string) => {
    statusMutation.mutate({ id, status: "Paid" });
    toast({ title: "Payment Processed", description: "WPS transfer initiated." });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payroll</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Staff salary processing & WPS compliance</p>
        </div>
        <div className="flex gap-2 items-center">
          <select value={month} onChange={e => setMonth(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
            {MONTHS.map(m => <option key={m}>{m}</option>)}
          </select>
          <Button variant="outline" className="rounded-xl gap-2" onClick={approveAll}><Users className="w-4 h-4" /> Approve All</Button>
          <Button variant="outline" className="rounded-xl gap-2"><Download className="w-4 h-4" /> Export WPS</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Total Employees</p>
          <p className="text-2xl font-bold mt-1">{payroll.length}</p>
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
            {s ?? "All"} ({s ? payroll.filter(e => e.status === s).length : payroll.length})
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
                <DialogDescription>{viewEntry.employeeId} · {viewEntry.department} · {month}</DialogDescription>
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
                  <Button onClick={() => { processPayment(viewEntry.id); setViewEntry(null); }} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white">
                    Process WPS Payment
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
