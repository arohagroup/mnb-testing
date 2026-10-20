import { useState } from "react";
import { Search } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;

function ageLabel(dateStr: string): { label: string; color: string } {
  if (!dateStr) return { label: "—", color: "" };
  const timestamp = new Date(dateStr).getTime();
  if (!Number.isFinite(timestamp)) return { label: "Unknown", color: "" };
  const days = Math.floor((Date.now() - timestamp) / 86400000);
  if (days <= 30)  return { label: "Current",   color: "bg-emerald-100 text-emerald-700 border-emerald-200" };
  if (days <= 60)  return { label: "31–60 days", color: "bg-amber-100 text-amber-700 border-amber-200" };
  if (days <= 90)  return { label: "61–90 days", color: "bg-orange-100 text-orange-700 border-orange-200" };
  return { label: ">90 days", color: "bg-red-100 text-red-700 border-red-200" };
}

export default function Payable() {
  const [search, setSearch] = useState("");
  const { data, isLoading, isError } = useQuery({ queryKey: ["accounts-payable"], queryFn: api.finance.accountsPayable, refetchInterval: 30_000 });

  const apiPos: any[]   = (data as any)?.purchase_orders ?? [];
  // Use the authoritative allocated balances, never raw LPO totals from a second query.
  const pos: any[] = apiPos.filter(p => String(p.status ?? "").toLowerCase() === "received");
  const payments: any[] = (data as any)?.payments ?? [];

  const filtered = pos.filter(p => {
    const q = search.toLowerCase();
    return (p.no||p.id||"").toLowerCase().includes(q) || (p.vendor_name||"").toLowerCase().includes(q);
  });

  const openPoValue = filtered.reduce((s,p)=>s+Number(p.outstanding_amount ?? p.outstandingAmount ?? p.total ?? 0),0);
  const supplierCredit = filtered.reduce((sum, p) => sum + Number(p.supplier_credit ?? p.supplierCredit ?? 0), 0);
  const totalPaid = payments
    .filter((p) => p.status === "Completed" && p.currency === "BHD")
    .reduce((s,p)=>s+Number(p.amount),0);
  const unallocatedCompleted = payments.filter(p => p.status === "Completed" && !(p.poRef ?? p.po_ref));

  // Open PO age buckets use PO date; they are not payment-due aging.
  const buckets = { current:0, d30_60:0, d61_90:0, over90:0 };
  for (const p of pos) {
    const timestamp = new Date(p.date).getTime();
    if (!Number.isFinite(timestamp)) continue;
    const days = Math.floor((Date.now() - timestamp) / 86400000);
     const amt = Number(p.outstanding_amount ?? p.outstandingAmount ?? p.total ?? 0);
    if (days<=30)     buckets.current += amt;
    else if (days<=60) buckets.d30_60 += amt;
    else if (days<=90) buckets.d61_90 += amt;
    else               buckets.over90 += amt;
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Accounts Payable</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Received LPO values less matched completed payments and confirmed supplier credits. Invoice and GRN values are not counted again.
          </p>
        </div>
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
          <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search vendors…" className="pl-9 rounded-xl"/>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border p-5 bg-muted/30">
          <p className="text-sm text-muted-foreground">Open Purchase Order Value</p>
          <p className="text-xl font-bold text-primary mt-1">{fmtBHD(openPoValue)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-emerald-50 dark:bg-emerald-900/20">
          <p className="text-sm text-muted-foreground">POs dated ≤30 days ago</p>
          <p className="text-xl font-bold text-emerald-700 mt-1">{fmtBHD(buckets.current)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-sm text-muted-foreground">POs dated 31–60 days ago</p>
          <p className="text-xl font-bold text-amber-700 mt-1">{fmtBHD(buckets.d30_60)}</p>
        </Card>
        <Card className="rounded-2xl border p-5 bg-red-50 dark:bg-red-900/20">
          <p className="text-sm text-muted-foreground">POs dated over 60 days ago</p>
          <p className="text-xl font-bold text-red-700 mt-1">{fmtBHD(buckets.d61_90 + buckets.over90)}</p>
        </Card>
      </div>

      {supplierCredit > 0 && (
        <Card className="rounded-2xl border border-emerald-200 p-4 text-sm">
          Supplier credit available: <strong>{fmtBHD(supplierCredit)}</strong>. This is an overpaid/credited supplier position, not a cash refund.
        </Card>
      )}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading accounts payable…</div>
      ) : isError && data === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load accounts payable. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-muted/20">
            <h2 className="font-semibold">Open Purchase Orders</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                   {["PO No","Vendor","Date","Delivery Due","Remaining","Paid","Supplier Credits","Status","Age"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                   <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No outstanding payables</td></tr>
                ) : filtered.map((p:any)=>{
                   const age = ageLabel(p.date ?? p.issueDate);
                   const outstanding = Number(p.outstanding_amount ?? p.outstandingAmount ?? p.total ?? 0);
                   const paid = Number(p.paid_amount ?? p.paidAmount ?? 0);
                  return (
                    <tr key={p.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-primary">{p.no}</td>
                      <td className="px-4 py-3 font-medium">{p.vendor_name||"—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">{p.date}</td>
                      <td className="px-4 py-3 text-muted-foreground">{p.delivery_date||"—"}</td>
                       <td className="px-4 py-3 font-semibold">{fmtBHD(outstanding)}</td>
                       <td className="px-4 py-3">{fmtBHD(paid)}</td>
                       <td className="px-4 py-3">{fmtBHD(Number(p.credit_amount ?? p.creditAmount ?? 0))}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="text-xs">{p.status}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={`text-xs ${age.color}`}>{age.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {filtered.length > 0 && (
                <tfoot className="bg-muted/20 border-t font-bold">
                  <tr>
                    <td colSpan={4} className="px-4 py-3 text-right">Open PO Total</td>
                    <td className="px-4 py-3">{fmtBHD(openPoValue)}</td>
                     <td colSpan={4}/>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}
      {isError && data !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh accounts payable. Showing the last loaded data.</p>
      )}
      {unallocatedCompleted.length > 0 && (
        <Card role="alert" className="rounded-2xl border border-red-300 bg-red-50 dark:bg-red-900/20 p-4 text-sm text-red-800 dark:text-red-200">
          {unallocatedCompleted.length} completed vendor payment{unallocatedCompleted.length === 1 ? "" : "s"} are unallocated to a purchase order and are excluded from PO balances.
        </Card>
      )}

      {/* Recent payments */}
      {payments.length > 0 && (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="px-6 py-4 border-b bg-emerald-50 dark:bg-emerald-900/20">
            <h2 className="font-semibold text-emerald-700 dark:text-emerald-400">
              Recent Vendor Payments — Completed BHD Payments: {fmtBHD(totalPaid)}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Payment No","Vendor","Date","Method","Reference","Amount","Status"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {payments.slice(0,10).map((p:any)=>(
                  <tr key={p.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs text-primary">{p.no||p.payment_no}</td>
                    <td className="px-4 py-3">{p.vendor}</td>
                    <td className="px-4 py-3 text-muted-foreground">{p.date||p.payment_date}</td>
                    <td className="px-4 py-3">{p.method}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{p.reference}</td>
                    <td className="px-4 py-3 font-semibold">{fmtBHD(Number(p.amount))}</td>
                    <td className="px-4 py-3"><Badge variant="outline" className="text-xs">{p.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
