import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Users, TrendingUp, CheckCircle2, AlertTriangle, XCircle, Plus, Check } from "lucide-react";
import { LOCATION_NAMES } from "@/context/location-context";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchMemberships = () => fetch(`${BASE}/api/crm/membership`).then(r => r.json());
const fetchPlans = () => fetch(`${BASE}/api/crm/membership/plans`).then(r => r.json());

const STATUS_COLOR: Record<string, string> = {
  Active:   "bg-green-100 text-green-700",
  Expiring: "bg-yellow-100 text-yellow-700",
  Expired:  "bg-red-100 text-red-700",
  Cancelled:"bg-gray-100 text-gray-500",
};

export default function MembershipPlans() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"plans"|"subscribers">("plans");
  const [newOpen, setNewOpen] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [form, setForm] = useState({ customerName:"", phone:"", planId:"", billingCycle:"Monthly", startDate:"2026-08-11", endDate:"", amountPaid:"", branch:"" });

  const { data, isLoading } = useQuery({ queryKey: ["memberships"], queryFn: fetchMemberships });
  const { data: plans } = useQuery({ queryKey: ["membership-plans"], queryFn: fetchPlans });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      fetch(`${BASE}/api/crm/membership/${id}/status`, {
        method: "PATCH", headers: { "Content-Type":"application/json" }, body: JSON.stringify({ status }),
      }).then(r => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["memberships"] }); toast({ title:"Updated", description:"Membership status updated." }); },
  });

  const createMutation = useMutation({
    mutationFn: (body: any) => fetch(`${BASE}/api/crm/membership`, {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
    }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["memberships"] });
      setNewOpen(false);
      setForm({ customerName:"", phone:"", planId:"", billingCycle:"Monthly", startDate:"2026-08-11", endDate:"", amountPaid:"", branch:"" });
      toast({ title:"Member Added", description:"New membership created." });
    },
  });

  const memberships: any[] = data?.memberships ?? [];
  const stats = data?.stats;
  const plansList: any[] = plans ?? [];

  const filtered = memberships.filter(m => filterStatus === "all" || m.status === filterStatus);

  const handleCreate = () => {
    const plan = plansList.find(p => p.id === form.planId);
    if (!form.customerName || !form.planId || !form.endDate || !form.branch) return;
    createMutation.mutate({
      ...form, planName: plan?.name ?? "", amountPaid: Number(form.amountPaid) || 0,
    });
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Membership Plans</h1>
          <p className="text-sm text-gray-500">Manage subscription plans and member benefits</p>
        </div>
        <Button onClick={() => setNewOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white">
          <Plus className="h-4 w-4 mr-2" /> Add Member
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label:"Total Subscriptions", value:Number(stats?.total ?? 0), icon:Users, color:"text-blue-600", bg:"bg-blue-50" },
          { label:"Active",              value:Number(stats?.active ?? 0), icon:CheckCircle2, color:"text-green-600", bg:"bg-green-50" },
          { label:"Expiring Soon",       value:Number(stats?.expiring ?? 0), icon:AlertTriangle, color:"text-yellow-600", bg:"bg-yellow-50" },
          { label:"Total Revenue",       value:`BD ${Number(stats?.total_revenue ?? 0).toFixed(2)}`, icon:TrendingUp, color:"text-purple-600", bg:"bg-purple-50" },
        ].map(kpi => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon className={`h-5 w-5 ${kpi.color}`} /></div>
              <div><p className="text-xs text-gray-500">{kpi.label}</p><p className="text-xl font-bold text-gray-900">{kpi.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {([["plans","Membership Plans"],["subscribers","Subscribers"]] as const).map(([key,label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === key ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-700"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "plans" && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
          {plansList.map((plan: any) => {
            const subCount = memberships.filter(m => m.planId === plan.id && m.status === "Active").length;
            return (
              <Card key={plan.id} className="border-0 shadow-md overflow-hidden hover:shadow-lg transition-shadow">
                <div className={`h-2 ${plan.color}`} />
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="text-3xl">{plan.badge}</span>
                    <div>
                      <h3 className="font-bold text-gray-900">{plan.name}</h3>
                      <p className="text-xs text-gray-500">{plan.description}</p>
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl font-bold text-gray-900">BD {plan.priceMonthly}</span>
                    <span className="text-xs text-gray-400">/month</span>
                    <span className="text-xs text-gray-400 ml-1">or BD {plan.priceAnnual}/yr</span>
                  </div>
                  <div className="space-y-1.5">
                    {plan.benefits.map((b: string) => (
                      <div key={b} className="flex items-start gap-2 text-sm">
                        <Check className="h-3.5 w-3.5 text-green-500 mt-0.5 flex-shrink-0" />
                        <span className="text-gray-600">{b}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-gray-100 flex justify-between items-center text-xs text-gray-400">
                    <span>{subCount} active subscriber{subCount !== 1 ? "s" : ""}</span>
                    <span className="text-green-600 font-medium">● Active</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "subscribers" && (
        <>
          <div className="flex gap-3 flex-wrap">
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-40 bg-white"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {["Active","Expiring","Expired","Cancelled"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Card className="border-0 shadow-sm">
            <CardContent className="p-0">
              {isLoading ? (
                <div className="flex justify-center py-12"><div className="animate-spin h-7 w-7 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-400 border-b bg-gray-50">
                      <th className="text-left px-4 py-3 font-medium">Customer</th>
                      <th className="text-left px-4 py-3 font-medium">Plan</th>
                      <th className="text-left px-4 py-3 font-medium">Billing</th>
                      <th className="text-left px-4 py-3 font-medium">Start</th>
                      <th className="text-left px-4 py-3 font-medium">Expires</th>
                      <th className="text-right px-4 py-3 font-medium">Paid</th>
                      <th className="text-left px-4 py-3 font-medium">Status</th>
                      <th className="text-right px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((m: any) => (
                      <tr key={m.id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-800">{m.customerName}</p>
                          <p className="text-xs text-gray-400">{m.phone}</p>
                        </td>
                        <td className="px-4 py-3 font-medium text-gray-700">{m.planName}</td>
                        <td className="px-4 py-3 text-gray-500">{m.billingCycle}</td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{new Date(m.startDate).toLocaleDateString("en-BH",{day:"numeric",month:"short",year:"numeric"})}</td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{new Date(m.endDate).toLocaleDateString("en-BH",{day:"numeric",month:"short",year:"numeric"})}</td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-800">BD {m.amountPaid.toFixed(2)}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[m.status] ?? "bg-gray-100 text-gray-600"}`}>{m.status}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {m.status === "Active" && (
                            <Button size="sm" variant="outline" className="h-6 text-xs border-red-200 text-red-600 hover:bg-red-50"
                              onClick={() => updateStatus.mutate({ id: m.id, status: "Cancelled" })}>Cancel</Button>
                          )}
                          {(m.status === "Expired" || m.status === "Cancelled") && (
                            <Button size="sm" variant="outline" className="h-6 text-xs border-green-200 text-green-600 hover:bg-green-50"
                              onClick={() => updateStatus.mutate({ id: m.id, status: "Active" })}>Renew</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* New Membership Dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add New Member</DialogTitle></DialogHeader>
          <div className="space-y-3 pt-2">
            {[
              { label:"Customer Name", key:"customerName", type:"text", placeholder:"Full name" },
              { label:"Phone", key:"phone", type:"text", placeholder:"+973-XXXX-XXXX" },
              { label:"Start Date", key:"startDate", type:"date" },
              { label:"End Date", key:"endDate", type:"date" },
              { label:"Amount Paid (BD)", key:"amountPaid", type:"number", placeholder:"0.00" },
            ].map(f => (
              <div key={f.key}>
                <label className="text-xs font-medium text-gray-600 mb-1 block">{f.label}</label>
                <Input type={f.type} value={(form as any)[f.key]} placeholder={f.placeholder}
                  onChange={e => setForm(prev => ({ ...prev, [f.key]: e.target.value }))} />
              </div>
            ))}
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Plan</label>
              <Select value={form.planId} onValueChange={v => setForm(p => ({ ...p, planId: v }))}>
                <SelectTrigger className="bg-white"><SelectValue placeholder="Select plan" /></SelectTrigger>
                <SelectContent>
                  {plansList.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.badge} {p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Billing Cycle</label>
              <Select value={form.billingCycle} onValueChange={v => setForm(p => ({ ...p, billingCycle: v }))}>
                <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Monthly">Monthly</SelectItem>
                  <SelectItem value="Annual">Annual</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Branch</label>
              <Select value={form.branch} onValueChange={v => setForm(p => ({ ...p, branch: v }))}>
                <SelectTrigger className="bg-white"><SelectValue placeholder="Select branch" /></SelectTrigger>
                <SelectContent>
                  {LOCATION_NAMES.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setNewOpen(false)}>Cancel</Button>
              <Button className="flex-1 bg-blue-600 hover:bg-blue-700" disabled={createMutation.isPending || !form.customerName || !form.planId || !form.branch}
                onClick={handleCreate}>Add Member</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
