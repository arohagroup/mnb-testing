import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Banknote, CreditCard, Smartphone, Globe, Building2, Tag, Bitcoin, Edit2 } from "lucide-react";
import { api } from "@/lib/api";

const ICONS: Record<string, any> = {
  banknote: Banknote, "credit-card": CreditCard, smartphone: Smartphone,
  globe: Globe, building: Building2, tag: Tag, bitcoin: Bitcoin,
};

const FEE_TYPE_LABELS: Record<string, string> = { none:"No fee", percentage:"Percentage (%)", flat:"Flat amount (BD)" };

export default function PaymentMethodsSettings() {
  const qc = useQueryClient();
  const { data = [], isLoading, isError } = useQuery<any[]>({ queryKey: ["payment-methods"], queryFn: api.paymentMethods.list });
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm]       = useState<any>({});

  const toggle = async (id: string) => {
    await api.paymentMethods.toggle(id);
    qc.invalidateQueries({ queryKey: ["payment-methods"] });
  };

  const openEdit = (m: any) => { setEditing(m); setForm({ name: m.name, fee_type: m.feeType, fee_value: m.feeValue, description: m.description }); };

  const saveEdit = async () => {
    await api.paymentMethods.update(editing.id, form);
    qc.invalidateQueries({ queryKey: ["payment-methods"] });
    setEditing(null);
  };

  const enabled  = data.filter(m => m.enabled);
  const disabled = data.filter(m => !m.enabled);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Payment Methods</h1>
        <p className="text-sm text-gray-500">Configure accepted payment types and processing fees</p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : isError ? (
        <Card className="border-red-200 bg-red-50"><CardContent className="p-5 text-sm text-red-700">Payment methods could not be loaded. Try again before changing checkout settings.</CardContent></Card>
      ) : (
        <>
          {/* Stats */}
          <div className="grid grid-cols-3 gap-4">
            {[
              { label:"Active Methods",   value: enabled.length,  color:"text-green-600"  },
              { label:"Inactive Methods", value: disabled.length, color:"text-gray-400"   },
              { label:"With Fees",        value: data.filter(m => m.feeType !== "none" && m.enabled).length, color:"text-blue-600" },
            ].map(k => (
              <Card key={k.label} className="border-0 shadow-sm">
                <CardContent className="p-4">
                  <p className="text-xs text-gray-500">{k.label}</p>
                  <p className={`text-2xl font-bold ${k.color}`}>{k.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Active methods */}
          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2"><CardTitle className="text-base">Active Payment Methods</CardTitle></CardHeader>
            <CardContent className="divide-y divide-gray-50">
              {enabled.map(m => <MethodRow key={m.id} m={m} onToggle={toggle} onEdit={openEdit} />)}
            </CardContent>
          </Card>

          {/* Inactive methods */}
          {disabled.length > 0 && (
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-2"><CardTitle className="text-base text-gray-400">Inactive Methods</CardTitle></CardHeader>
              <CardContent className="divide-y divide-gray-50">
                {disabled.map(m => <MethodRow key={m.id} m={m} onToggle={toggle} onEdit={openEdit} />)}
              </CardContent>
            </Card>
          )}

          {/* Edit dialog */}
          <Dialog open={!!editing} onOpenChange={() => setEditing(null)}>
            <DialogContent>
              <DialogHeader><DialogTitle>Edit — {editing?.name}</DialogTitle></DialogHeader>
              <div className="space-y-4 pt-2">
                <div><Label className="text-xs text-gray-500 mb-1 block">Display Name</Label>
                  <Input value={form.name ?? ""} onChange={e => setForm((f:any) => ({...f, name:e.target.value}))} /></div>
                <div><Label className="text-xs text-gray-500 mb-1 block">Description</Label>
                  <Input value={form.description ?? ""} onChange={e => setForm((f:any) => ({...f, description:e.target.value}))} /></div>
                <div><Label className="text-xs text-gray-500 mb-1 block">Processing Fee Type</Label>
                  <Select value={form.fee_type ?? "none"} onValueChange={v => setForm((f:any) => ({...f, fee_type:v}))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(FEE_TYPE_LABELS).map(([v,l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {form.fee_type !== "none" && (
                  <div><Label className="text-xs text-gray-500 mb-1 block">Fee Value {form.fee_type === "percentage" ? "(%)" : "(BD)"}</Label>
                    <Input type="number" step="0.1" value={form.fee_value ?? 0} onChange={e => setForm((f:any) => ({...f, fee_value:parseFloat(e.target.value)}))} /></div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button onClick={saveEdit}>Save Changes</Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}

function MethodRow({ m, onToggle, onEdit }: { m: any; onToggle: (id:string)=>void; onEdit:(m:any)=>void }) {
  const Icon = ICONS[m.icon] ?? CreditCard;
  return (
    <div className={`flex items-center gap-4 py-4 ${!m.enabled ? "opacity-50" : ""}`}>
      <div className={`p-2.5 rounded-xl ${m.enabled ? "bg-blue-50" : "bg-gray-100"}`}>
        <Icon className={`h-5 w-5 ${m.enabled ? "text-blue-600" : "text-gray-400"}`} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-gray-800 text-sm">{m.name}</p>
        <p className="text-xs text-gray-400 truncate">{m.description}</p>
      </div>
      <div className="text-right mr-2">
        {m.feeType !== "none" ? (
          <span className="text-xs bg-orange-50 text-orange-600 px-2 py-0.5 rounded-full font-medium">
            {m.feeType === "percentage" ? `${m.feeValue}% fee` : `BD ${m.feeValue} fee`}
          </span>
        ) : (
          <span className="text-xs text-gray-300">No fee</span>
        )}
      </div>
      <button onClick={() => onEdit(m)} className="p-1.5 text-gray-300 hover:text-blue-500 transition-colors rounded">
        <Edit2 className="h-4 w-4" />
      </button>
      <Switch checked={m.enabled} onCheckedChange={() => onToggle(m.id)} />
    </div>
  );
}
