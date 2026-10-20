import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Mail, MessageSquare, Bell, ShoppingBag, Package, DollarSign, Users, Settings } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchNotif = () => fetch(`${BASE}/api/settings/notifications-config`).then(r => r.json());
const saveSection = (section: string, data: any) =>
  fetch(`${BASE}/api/settings/notifications-config/${section}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  }).then(r => r.json());

type NotifConfig = { channels?: any; orders?: any; inventory?: any; finance?: any; hr?: any; system?: any };

const TABS = [
  { id:"channels",  label:"Channels",      icon:Settings  },
  { id:"orders",    label:"Orders",        icon:ShoppingBag },
  { id:"inventory", label:"Inventory",     icon:Package   },
  { id:"finance",   label:"Finance",       icon:DollarSign },
  { id:"hr",        label:"HR",            icon:Users     },
  { id:"system",    label:"System",        icon:Bell      },
] as const;

const CH_ICONS: Record<string, any> = { email: Mail, sms: MessageSquare, push: Bell };
const CH_LABELS: Record<string, string> = { email:"Email", sms:"SMS", push:"Push" };

function ChannelRow({ label, sub, value, onChange }: { label:string; sub?:string; value:Record<string,boolean>; onChange:(ch:string,v:boolean)=>void }) {
  return (
    <div className="py-3 border-b border-gray-50 last:border-0">
      <div className="flex items-start justify-between">
        <div className="flex-1 min-w-0 mr-4">
          <p className="text-sm font-medium text-gray-800">{label}</p>
          {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          {(["email","sms","push"] as const).map(ch => {
            const Icon = CH_ICONS[ch];
            return (
              <div key={ch} className="flex flex-col items-center gap-1">
                <span className="text-[10px] text-gray-400">{CH_LABELS[ch]}</span>
                <div className={`p-1.5 rounded-lg ${value?.[ch] ? "bg-blue-50 text-blue-600" : "bg-gray-50 text-gray-300"}`}>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <Switch checked={!!value?.[ch]} onCheckedChange={v => onChange(ch, v)} className="scale-75" />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function NotificationSettings() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<NotifConfig>({ queryKey: ["notification-settings"], queryFn: fetchNotif });
  const [tab, setTab]     = useState<"channels"|"orders"|"inventory"|"finance"|"hr"|"system">("channels");
  const [dirty, setDirty] = useState<Record<string,any>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState<string|null>(null);

  const current = (section: string): any => dirty[section] ?? data?.[section as keyof NotifConfig] ?? {};
  const patch = (section: string, key: string, val: any) =>
    setDirty(d => ({ ...d, [section]: { ...current(section), [key]: val } }));
  const patchCh = (section: string, event: string, ch: string, val: boolean) =>
    setDirty(d => ({ ...d, [section]: { ...current(section), [event]: { ...current(section)[event], [ch]: val } } }));

  const save = async (section: string) => {
    setSaving(true);
    await saveSection(section, dirty[section] ?? current(section));
    setSaved(section); setDirty(d => { const n={...d}; delete n[section]; return n; });
    qc.invalidateQueries({ queryKey:["notification-settings"] });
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
        <h1 className="text-2xl font-bold text-gray-900">Notification Settings</h1>
        <p className="text-sm text-gray-500">Control which alerts are sent via email, SMS and push notifications</p>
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

          <div className="flex-1 space-y-4">
            {/* Channels */}
            {tab === "channels" && (() => {
              const g = current("channels");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Notification Channels</CardTitle>
                    <SaveBtn section="channels" />
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="space-y-3">
                      {[["emailEnabled","Email Notifications","Send alerts via email"],
                        ["smsEnabled","SMS Notifications","Send alerts via SMS"],
                        ["pushEnabled","Push Notifications","In-app browser notifications"],
                        ["whatsappEnabled","WhatsApp Notifications","Via WhatsApp Business API"],
                      ].map(([k,l,sub]) => (
                        <div key={k} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                          <div><p className="text-sm font-medium text-gray-800">{l}</p><p className="text-xs text-gray-400">{sub}</p></div>
                          <Switch checked={!!g[k]} onCheckedChange={v => patch("channels",k,v)} />
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-4 pt-2">
                      <div><Label className="text-xs text-gray-500 mb-1 block">Default Alert Email</Label>
                        <Input type="email" value={g.defaultEmail ?? ""} onChange={e => patch("channels","defaultEmail",e.target.value)} className="bg-white" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">SMS Provider</Label>
                        <Input value={g.smsProvider ?? ""} onChange={e => patch("channels","smsProvider",e.target.value)} className="bg-white" /></div>
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* Orders */}
            {tab === "orders" && (() => {
              const g = current("orders");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Order Notifications</CardTitle>
                    <SaveBtn section="orders" />
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-3 mb-4 text-xs text-gray-400">
                      <span className="flex-1">Event</span>
                      <span className="w-8 text-center">Email</span>
                      <span className="w-8 text-center">SMS</span>
                      <span className="w-8 text-center">Push</span>
                    </div>
                    {[["newOrder","New Order Received",""],
                      ["orderReady","Order Ready for Pickup",""],
                      ["orderCancelled","Order Cancelled",""],
                      ["orderDelayed","Order Delayed","When prep exceeds expected time"],
                      ["deliveryDispatched","Delivery Dispatched",""],
                    ].map(([k,l,sub]) => (
                      <ChannelRow key={k} label={l} sub={sub} value={g[k] ?? {}}
                        onChange={(ch,v) => patchCh("orders",k,ch,v)} />
                    ))}
                  </CardContent>
                </Card>
              );
            })()}

            {/* Inventory */}
            {tab === "inventory" && (() => {
              const g = current("inventory");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Inventory Notifications</CardTitle>
                    <SaveBtn section="inventory" />
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {[["lowStockAlert","Low Stock Alert",""],
                      ["outOfStock","Item Out of Stock",""],
                      ["warehouseReceived","Goods Received from Supplier",""],
                    ].map(([k,l,sub]) => (
                      <ChannelRow key={k} label={l} sub={sub} value={g[k] ?? {}}
                        onChange={(ch,v) => patchCh("inventory",k,ch,v)} />
                    ))}
                    <div className="grid grid-cols-2 gap-4 pt-2">
                      <div><Label className="text-xs text-gray-500 mb-1 block">Low Stock Threshold (units)</Label>
                        <Input type="number" value={g.lowStockThreshold ?? 10} onChange={e => patch("inventory","lowStockThreshold",Number(e.target.value))} className="bg-white" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">Expiry Warning (days before)</Label>
                        <Input type="number" value={g.expiryWarningDays ?? 3} onChange={e => patch("inventory","expiryWarningDays",Number(e.target.value))} className="bg-white" /></div>
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* Finance */}
            {tab === "finance" && (() => {
              const g = current("finance");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">Finance Notifications</CardTitle>
                    <SaveBtn section="finance" />
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {[["dailyRevenueSummary","Daily Revenue Summary","Sent at end of day"],
                      ["largeTransaction","Large Transaction Alert",""],
                      ["invoiceOverdue","Invoice Overdue",""],
                    ].map(([k,l,sub]) => (
                      <ChannelRow key={k} label={l} sub={sub} value={g[k] ?? {}}
                        onChange={(ch,v) => patchCh("finance",k,ch,v)} />
                    ))}
                    <div className="grid grid-cols-2 gap-4 pt-2">
                      <div><Label className="text-xs text-gray-500 mb-1 block">Daily Summary Time</Label>
                        <Input type="time" value={g.summaryTime ?? "23:00"} onChange={e => patch("finance","summaryTime",e.target.value)} className="bg-white" /></div>
                      <div><Label className="text-xs text-gray-500 mb-1 block">Large Transaction Threshold (BD)</Label>
                        <Input type="number" value={g.largeTransactionThreshold ?? 500} onChange={e => patch("finance","largeTransactionThreshold",Number(e.target.value))} className="bg-white" /></div>
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* HR */}
            {tab === "hr" && (() => {
              const g = current("hr");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">HR Notifications</CardTitle>
                    <SaveBtn section="hr" />
                  </CardHeader>
                  <CardContent>
                    {[["attendanceAbsence","Unexpected Absence",""],
                      ["leaveRequest","New Leave Request",""],
                      ["payrollProcessed","Payroll Processed",""],
                      ["birthdayReminder","Employee Birthday Reminder",""],
                    ].map(([k,l,sub]) => (
                      <ChannelRow key={k} label={l} sub={sub} value={g[k] ?? {}}
                        onChange={(ch,v) => patchCh("hr",k,ch,v)} />
                    ))}
                  </CardContent>
                </Card>
              );
            })()}

            {/* System */}
            {tab === "system" && (() => {
              const g = current("system");
              return (
                <Card className="border-0 shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-base">System Notifications</CardTitle>
                    <SaveBtn section="system" />
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {[["systemErrors","System Errors","Critical errors and downtime"],
                      ["backupComplete","Backup Complete",""],
                      ["loginFromNewDevice","Login from New Device","Security alert"],
                      ["weeklyReport","Weekly Report",""],
                    ].map(([k,l,sub]) => (
                      <ChannelRow key={k} label={l} sub={sub} value={g[k] ?? {}}
                        onChange={(ch,v) => patchCh("system",k,ch,v)} />
                    ))}
                    <div className="grid grid-cols-2 gap-4 pt-2">
                      <div><Label className="text-xs text-gray-500 mb-1 block">Weekly Report Day</Label>
                        <select value={g.weeklyReportDay ?? "Monday"} onChange={e => patch("system","weeklyReportDay",e.target.value)}
                          className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm bg-white">
                          {["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map(d => <option key={d}>{d}</option>)}
                        </select>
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
