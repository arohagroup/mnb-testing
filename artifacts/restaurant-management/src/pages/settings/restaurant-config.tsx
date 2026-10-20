import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Store, UtensilsCrossed, MonitorSmartphone, Printer } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchConfig = () => fetch(`${BASE}/api/settings/restaurant-config`).then(r => r.json());
const saveSection = (section: string, data: any) =>
  fetch(`${BASE}/api/settings/restaurant-config/${section}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  }).then(r => r.json());

const DAYS = ["mon","tue","wed","thu","fri","sat","sun"] as const;
const DAY_LABELS: Record<string,string> = { mon:"Monday",tue:"Tuesday",wed:"Wednesday",thu:"Thursday",fri:"Friday",sat:"Saturday",sun:"Sunday" };

type Config = { general?: any; ordering?: any; kitchen?: any; display?: any };

export default function RestaurantConfiguration() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<Config>({ queryKey: ["restaurant-config"], queryFn: fetchConfig });
  const [tab, setTab] = useState<"general"|"ordering"|"kitchen"|"display">("general");
  const [dirty, setDirty] = useState<Record<string,any>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string|null>(null);

  const current = (section: string): any => dirty[section] ?? data?.[section as keyof Config] ?? {};
  const patch = (section: string, key: string, val: any) =>
    setDirty(d => ({ ...d, [section]: { ...current(section), [key]: val } }));
  const patchNested = (section: string, group: string, key: string, val: any) =>
    setDirty(d => ({ ...d, [section]: { ...current(section), [group]: { ...current(section)[group], [key]: val } } }));

  const save = async (section: string) => {
    setSaving(true);
    await saveSection(section, dirty[section] ?? current(section));
    setSaved(section);
    setDirty(d => { const n = { ...d }; delete n[section]; return n; });
    qc.invalidateQueries({ queryKey: ["restaurant-config"] });
    setSaving(false);
    setTimeout(() => setSaved(null), 2000);
  };

  const TABS = [
    { id:"general",  label:"General",       icon:Store },
    { id:"ordering", label:"Ordering",       icon:UtensilsCrossed },
    { id:"kitchen",  label:"Kitchen & KDS",  icon:Printer },
    { id:"display",  label:"Display & Brand",icon:MonitorSmartphone },
  ] as const;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Restaurant Configuration</h1>
        <p className="text-sm text-gray-500">Operational settings, ordering rules, and display preferences</p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : (
        <div className="flex gap-6">
          {/* Side tabs */}
          <div className="w-48 flex-shrink-0 space-y-1">
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id as any)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors ${tab === t.id ? "bg-blue-50 text-blue-700" : "text-gray-600 hover:bg-gray-100"}`}>
                <t.icon className="h-4 w-4 flex-shrink-0" />
                {t.label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 space-y-4">

            {/* ── GENERAL ── */}
            {tab === "general" && (() => {
              const g = current("general");
              const hrs = g.operatingHours ?? {};
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">General Information</CardTitle>
                    <SaveBtn section="general" saved={saved} saving={saving} dirty={dirty} onSave={save} />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="grid grid-cols-2 gap-4">
                      {[
                        ["restaurantName","Restaurant Name"],["tagline","Tagline"],
                        ["cuisine","Cuisine Type"],
                      ].map(([k,l]) => (
                        <div key={k}><Label className="text-xs text-gray-500 mb-1 block">{l}</Label>
                          <Input value={g[k] ?? ""} onChange={e => patch("general",k,e.target.value)} className="bg-white" /></div>
                      ))}
                      <div><Label className="text-xs text-gray-500 mb-1 block">Seating Capacity</Label>
                        <Input type="number" value={g.seatingCapacity ?? ""} onChange={e => patch("general","seatingCapacity",Number(e.target.value))} className="bg-white" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">Table Count</Label>
                        <Input type="number" value={g.tableCount ?? ""} onChange={e => patch("general","tableCount",Number(e.target.value))} className="bg-white" /></div>
                    </div>

                    <div>
                      <Label className="text-xs text-gray-500 mb-2 block">Operating Hours</Label>
                      <div className="space-y-2">
                        {DAYS.map(day => (
                          <div key={day} className="flex items-center gap-3 text-sm">
                            <span className="w-24 text-gray-600 font-medium">{DAY_LABELS[day]}</span>
                            <Input type="time" value={hrs[day]?.open ?? "10:00"} className="w-32 bg-white text-sm"
                              onChange={e => patchNested("general","operatingHours",day,{ ...hrs[day], open:e.target.value })} />
                            <span className="text-gray-400">–</span>
                            <Input type="time" value={hrs[day]?.close ?? "23:00"} className="w-32 bg-white text-sm"
                              onChange={e => patchNested("general","operatingHours",day,{ ...hrs[day], close:e.target.value })} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* ── ORDERING ── */}
            {tab === "ordering" && (() => {
              const g = current("ordering");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Ordering Settings</CardTitle>
                    <SaveBtn section="ordering" saved={saved} saving={saving} dirty={dirty} onSave={save} />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Order Types</p>
                      <div className="space-y-3">
                        {[["enableDineIn","Dine In"],["enableTakeaway","Takeaway"],["enableDelivery","Delivery"],["enableQrOrdering","QR Ordering"]].map(([k,l]) => (
                          <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                            <div><p className="text-sm font-medium text-gray-800">{l}</p></div>
                            <Switch checked={!!g[k]} onCheckedChange={v => patch("ordering",k,v)} />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Order Numbering</p>
                      <div className="grid grid-cols-2 gap-4">
                        <div><Label className="text-xs text-gray-500 mb-1 block">Order Prefix</Label>
                          <Input value={g.orderPrefix ?? "ORD"} onChange={e => patch("ordering","orderPrefix",e.target.value)} className="bg-white" /></div>
                        <div><Label className="text-xs text-gray-500 mb-1 block">Number of Digits</Label>
                          <Input type="number" min={3} max={8} value={g.orderNumberDigits ?? 4} onChange={e => patch("ordering","orderNumberDigits",Number(e.target.value))} className="bg-white" /></div>
                        <div><Label className="text-xs text-gray-500 mb-1 block">Default Prep Time (min)</Label>
                          <Input type="number" value={g.defaultPrepTime ?? 20} onChange={e => patch("ordering","defaultPrepTime",Number(e.target.value))} className="bg-white" /></div>
                        <div><Label className="text-xs text-gray-500 mb-1 block">Max Table Wait (min)</Label>
                          <Input type="number" value={g.maxTableWaitMinutes ?? 15} onChange={e => patch("ordering","maxTableWaitMinutes",Number(e.target.value))} className="bg-white" /></div>
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Order Behaviour</p>
                      <div className="space-y-3">
                        {[["autoConfirmOrders","Auto-Confirm Orders"],["allowOrderEditing","Allow Order Editing After Submission"]].map(([k,l]) => (
                          <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                            <p className="text-sm font-medium text-gray-800">{l}</p>
                            <Switch checked={!!g[k]} onCheckedChange={v => patch("ordering",k,v)} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* ── KITCHEN ── */}
            {tab === "kitchen" && (() => {
              const g = current("kitchen");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Kitchen & KDS Settings</CardTitle>
                    <SaveBtn section="kitchen" saved={saved} saving={saving} dirty={dirty} onSave={save} />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Kitchen Display System</p>
                      <div className="space-y-3">
                        {[["enableKds","Enable KDS"],["soundAlerts","Sound Alerts"],["autoAdvanceStatus","Auto-Advance Order Status"]].map(([k,l]) => (
                          <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                            <p className="text-sm font-medium text-gray-800">{l}</p>
                            <Switch checked={!!g[k]} onCheckedChange={v => patch("kitchen",k,v)} />
                          </div>
                        ))}
                      </div>
                      <div className="mt-4"><Label className="text-xs text-gray-500 mb-1 block">Alert After (minutes)</Label>
                        <Input type="number" value={g.kdsAlertAfterMinutes ?? 12} onChange={e => patch("kitchen","kdsAlertAfterMinutes",Number(e.target.value))} className="bg-white w-32" /></div>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Course Management</p>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between py-2 border-b border-gray-50">
                          <p className="text-sm font-medium text-gray-800">Enable Course Management</p>
                          <Switch checked={!!g.enableCourseManagement} onCheckedChange={v => patch("kitchen","enableCourseManagement",v)} />
                        </div>
                      </div>
                      <div className="mt-4"><Label className="text-xs text-gray-500 mb-1 block">Default Course Delay (min)</Label>
                        <Input type="number" value={g.defaultCourseDelay ?? 5} onChange={e => patch("kitchen","defaultCourseDelay",Number(e.target.value))} className="bg-white w-32" /></div>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Printing</p>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between py-2 border-b border-gray-50">
                          <p className="text-sm font-medium text-gray-800">Kitchen Printer Enabled</p>
                          <Switch checked={!!g.printerEnabled} onCheckedChange={v => patch("kitchen","printerEnabled",v)} />
                        </div>
                      </div>
                      <div className="mt-4"><Label className="text-xs text-gray-500 mb-1 block">Printer Name</Label>
                        <Input value={g.printerName ?? ""} onChange={e => patch("kitchen","printerName",e.target.value)} className="bg-white" /></div>
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* ── DISPLAY ── */}
            {tab === "display" && (() => {
              const g = current("display");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Display & Branding</CardTitle>
                    <SaveBtn section="display" saved={saved} saving={saving} dirty={dirty} onSave={save} />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="grid grid-cols-2 gap-4">
                      <div><Label className="text-xs text-gray-500 mb-1 block">Primary Color</Label>
                        <div className="flex items-center gap-2">
                          <input type="color" value={g.primaryColor ?? "#1a3c5e"} onChange={e => patch("display","primaryColor",e.target.value)} className="h-9 w-14 rounded border border-gray-200 cursor-pointer" />
                          <Input value={g.primaryColor ?? "#1a3c5e"} onChange={e => patch("display","primaryColor",e.target.value)} className="bg-white flex-1" />
                        </div>
                      </div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">Accent Color</Label>
                        <div className="flex items-center gap-2">
                          <input type="color" value={g.accentColor ?? "#d4a843"} onChange={e => patch("display","accentColor",e.target.value)} className="h-9 w-14 rounded border border-gray-200 cursor-pointer" />
                          <Input value={g.accentColor ?? "#d4a843"} onChange={e => patch("display","accentColor",e.target.value)} className="bg-white flex-1" />
                        </div>
                      </div>
                    </div>

                    <div><Label className="text-xs text-gray-500 mb-1 block">Receipt Header Message</Label>
                      <Input value={g.receiptHeader ?? ""} onChange={e => patch("display","receiptHeader",e.target.value)} className="bg-white" /></div>
                    <div><Label className="text-xs text-gray-500 mb-1 block">Receipt Footer Message</Label>
                      <Input value={g.receiptFooter ?? ""} onChange={e => patch("display","receiptFooter",e.target.value)} className="bg-white" /></div>

                    <div>
                      <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Menu Display Options</p>
                      <div className="space-y-3">
                        {[["showCalories","Show Calories on Menu"],["showAllergens","Show Allergen Information"],["tableTentEnabled","Table Tent / QR Code Enabled"]].map(([k,l]) => (
                          <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                            <p className="text-sm font-medium text-gray-800">{l}</p>
                            <Switch checked={!!g[k]} onCheckedChange={v => patch("display",k,v)} />
                          </div>
                        ))}
                      </div>
                    </div>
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

function SaveBtn({ section, saved, saving, dirty, onSave }: any) {
  const hasDirty = !!dirty[section];
  return (
    <Button size="sm" onClick={() => onSave(section)} disabled={saving}
      className={saved === section ? "bg-green-600 hover:bg-green-600" : hasDirty ? "bg-blue-600" : "bg-gray-200 text-gray-500 hover:bg-gray-200 cursor-default"}>
      {saving ? "Saving…" : saved === section ? "✓ Saved" : "Save Changes"}
    </Button>
  );
}
