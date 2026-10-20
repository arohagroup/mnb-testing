import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Receipt, Percent, LayoutList, RefreshCw } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchTax  = () => fetch(`${BASE}/api/settings/tax`).then(r => r.json());
const saveSection = (section: string, data: any) =>
  fetch(`${BASE}/api/settings/tax/${section}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  }).then(r => r.json());

type TaxConfig = { vat?: any; service?: any; categories?: any; rounding?: any };

const TABS = [
  { id:"vat",        label:"VAT Settings",     icon:Receipt  },
  { id:"service",    label:"Service Charge",   icon:Percent  },
  { id:"categories", label:"Category Rates",   icon:LayoutList },
  { id:"rounding",   label:"Rounding Rules",   icon:RefreshCw },
] as const;

const CAT_LABELS: Record<string,string> = {
  food:"Food & Mains", beverages:"Beverages", alcohol:"Alcohol", tobacco:"Tobacco Products", delivery_fee:"Delivery Fee",
};

export default function TaxVatSettings() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<TaxConfig>({ queryKey: ["tax-settings"], queryFn: fetchTax });
  const [tab, setTab]   = useState<"vat"|"service"|"categories"|"rounding">("vat");
  const [dirty, setDirty] = useState<Record<string,any>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState<string|null>(null);

  const current = (section: string): any => dirty[section] ?? data?.[section as keyof TaxConfig] ?? {};
  const patch = (section: string, key: string, val: any) =>
    setDirty(d => ({ ...d, [section]: { ...current(section), [key]: val } }));
  const patchCat = (cat: string, val: number) =>
    setDirty(d => ({ ...d, categories: { ...current("categories"), [cat]: val } }));

  const save = async (section: string) => {
    setSaving(true);
    await saveSection(section, dirty[section] ?? current(section));
    setSaved(section); setDirty(d => { const n={...d}; delete n[section]; return n; });
    qc.invalidateQueries({ queryKey:["tax-settings"] });
    setSaving(false); setTimeout(() => setSaved(null), 2000);
  };

  const SaveBtn = ({ section }: { section: string }) => (
    <Button size="sm" onClick={() => save(section)} disabled={saving}
      className={saved===section ? "bg-green-600 hover:bg-green-600" : dirty[section] ? "bg-blue-600" : "bg-gray-200 text-gray-500 hover:bg-gray-200 cursor-default"}>
      {saving ? "Saving…" : saved===section ? "✓ Saved" : "Save Changes"}
    </Button>
  );

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tax & VAT Settings</h1>
        <p className="text-sm text-gray-500">Configure VAT rates, service charges and rounding rules</p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : (
        <div className="flex gap-6">
          {/* Side tabs */}
          <div className="w-44 flex-shrink-0 space-y-1">
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id as any)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors ${tab===t.id ? "bg-blue-50 text-blue-700" : "text-gray-600 hover:bg-gray-100"}`}>
                <t.icon className="h-4 w-4 flex-shrink-0" />{t.label}
              </button>
            ))}
          </div>

          <div className="flex-1">
            {/* VAT */}
            {tab === "vat" && (() => {
              const g = current("vat");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">VAT Configuration</CardTitle>
                    <SaveBtn section="vat" />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="flex items-center justify-between py-2 border-b border-gray-100">
                      <div><p className="font-medium text-gray-800 text-sm">VAT Registered</p><p className="text-xs text-gray-400">Business is registered for VAT with NBR</p></div>
                      <Switch checked={!!g.vatRegistered} onCheckedChange={v => patch("vat","vatRegistered",v)} />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div><Label className="text-xs text-gray-500 mb-1 block">VAT Registration Number</Label>
                        <Input value={g.vatNumber ?? ""} onChange={e => patch("vat","vatNumber",e.target.value)} className="bg-white font-mono" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">Standard VAT Rate (%)</Label>
                        <Input type="number" step="0.5" min={0} max={100} value={g.vatRate ?? 10} onChange={e => patch("vat","vatRate",Number(e.target.value))} className="bg-white" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">VAT Start Date</Label>
                        <Input type="date" value={g.vatStartDate ?? ""} onChange={e => patch("vat","vatStartDate",e.target.value)} className="bg-white" /></div>
                    </div>
                    <div className="space-y-3 pt-2">
                      {[["vatInclusive","Prices Are VAT Inclusive","Menu prices already include VAT"],
                        ["applyVatToDelivery","Apply VAT to Delivery Fees",""],
                        ["applyVatToServiceCharge","Apply VAT to Service Charge",""]
                      ].map(([k,l,sub]) => (
                        <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                          <div><p className="text-sm font-medium text-gray-800">{l}</p>{sub && <p className="text-xs text-gray-400">{sub}</p>}</div>
                          <Switch checked={!!g[k]} onCheckedChange={v => patch("vat",k,v)} />
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* Service charge */}
            {tab === "service" && (() => {
              const g = current("service");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Service Charge</CardTitle>
                    <SaveBtn section="service" />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="flex items-center justify-between py-2 border-b border-gray-100">
                      <div><p className="font-medium text-gray-800 text-sm">Enable Service Charge</p><p className="text-xs text-gray-400">Added automatically to dine-in bills</p></div>
                      <Switch checked={!!g.serviceChargeEnabled} onCheckedChange={v => patch("service","serviceChargeEnabled",v)} />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div><Label className="text-xs text-gray-500 mb-1 block">Service Charge Rate (%)</Label>
                        <Input type="number" step="0.5" min={0} max={30} value={g.serviceChargeRate ?? 5} onChange={e => patch("service","serviceChargeRate",Number(e.target.value))} className="bg-white" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">Label on Receipt</Label>
                        <Input value={g.serviceChargeLabel ?? "Service Charge"} onChange={e => patch("service","serviceChargeLabel",e.target.value)} className="bg-white" /></div>
                    </div>
                    <div className="space-y-3 pt-2">
                      {[["applyToTakeaway","Apply to Takeaway Orders"],["applyToDelivery","Apply to Delivery Orders"]].map(([k,l]) => (
                        <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                          <p className="text-sm font-medium text-gray-800">{l}</p>
                          <Switch checked={!!g[k]} onCheckedChange={v => patch("service",k,v)} />
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* Category rates */}
            {tab === "categories" && (() => {
              const g = current("categories");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Category-Level Tax Rates</CardTitle>
                    <SaveBtn section="categories" />
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs text-gray-400 mb-4">Override the standard VAT rate per menu category. Leave at standard rate if not applicable.</p>
                    <div className="space-y-4">
                      {Object.entries(CAT_LABELS).map(([cat, label]) => (
                        <div key={cat} className="flex items-center gap-4">
                          <div className="flex-1">
                            <p className="text-sm font-medium text-gray-800">{label}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Input type="number" step="0.5" min={0} max={100} value={g[cat] ?? 10}
                              onChange={e => patchCat(cat, Number(e.target.value))}
                              className="bg-white w-24 text-right" />
                            <span className="text-sm text-gray-400">%</span>
                          </div>
                          {(g[cat] ?? 10) === 0 && <span className="text-xs bg-green-50 text-green-600 px-2 py-0.5 rounded-full">Zero-rated</span>}
                          {(g[cat] ?? 10) === 100 && <span className="text-xs bg-red-50 text-red-500 px-2 py-0.5 rounded-full">Excise</span>}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* Rounding */}
            {tab === "rounding" && (() => {
              const g = current("rounding");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Price Rounding</CardTitle>
                    <SaveBtn section="rounding" />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="flex items-center justify-between py-2 border-b border-gray-100">
                      <div><p className="font-medium text-gray-800 text-sm">Enable Rounding</p><p className="text-xs text-gray-400">Round final bill totals for cash transactions</p></div>
                      <Switch checked={!!g.enabled} onCheckedChange={v => patch("rounding","enabled",v)} />
                    </div>
                    <div>
                      <Label className="text-xs text-gray-500 mb-2 block">Rounding Method</Label>
                      <div className="space-y-2">
                        {[["nearest_0.1","Nearest 0.100 BHD"],["nearest_0.5","Nearest 0.500 BHD"],["up","Always Round Up"],["down","Always Round Down"]].map(([v,l]) => (
                          <label key={v} className="flex items-center gap-3 cursor-pointer py-2 border-b border-gray-50 last:border-0">
                            <input type="radio" value={v} checked={g.method === v} onChange={() => patch("rounding","method",v)} className="accent-blue-600" />
                            <span className="text-sm text-gray-800">{l}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div><Label className="text-xs text-gray-500 mb-1 block">Note on Receipt</Label>
                      <Input value={g.roundingNote ?? ""} onChange={e => patch("rounding","roundingNote",e.target.value)} className="bg-white" /></div>
                  </CardContent>
                </Card>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
