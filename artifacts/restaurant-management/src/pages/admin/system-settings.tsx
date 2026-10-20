import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Save, Settings, Receipt, Bell, Shield } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchSettings = () => fetch(`${BASE}/api/admin/settings`).then(r => r.json());

const TABS = [
  { key:"general",       label:"General",       icon:Settings },
  { key:"pos",           label:"POS & Receipt",  icon:Receipt  },
  { key:"notifications", label:"Notifications",  icon:Bell     },
  { key:"security",      label:"Security",       icon:Shield   },
];

export default function SystemSettings() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState("general");
  const [local, setLocal] = useState<any>({});
  const [dirty, setDirty] = useState(false);

  const { data, isLoading } = useQuery({ queryKey: ["system-settings"], queryFn: fetchSettings });

  useEffect(() => { if (data && data[tab]) { setLocal(data[tab]); setDirty(false); } }, [data, tab]);

  const saveMutation = useMutation({
    mutationFn: () => fetch(`${BASE}/api/admin/settings/${tab}`, {
      method:"PUT", headers:{"Content-Type":"application/json"}, body: JSON.stringify(local),
    }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["system-settings"] });
      setDirty(false);
      toast({ title:"Settings Saved", description:`${TABS.find(t => t.key === tab)?.label} settings updated.` });
    },
  });

  const set = (key: string, val: any) => { setLocal((p: any) => ({ ...p, [key]: val })); setDirty(true); };

  const TextField = ({ label, k, type="text", placeholder="" }: { label:string; k:string; type?:string; placeholder?:string }) => (
    <div>
      <label className="text-xs font-medium text-gray-600 mb-1.5 block">{label}</label>
      <Input type={type} value={local[k] ?? ""} placeholder={placeholder} onChange={e => set(k, e.target.value)} className="bg-white" />
    </div>
  );

  const ToggleField = ({ label, desc, k }: { label:string; desc:string; k:string }) => (
    <div className="flex items-center justify-between py-2.5 border-b border-gray-50 last:border-0">
      <div><p className="text-sm font-medium text-gray-800">{label}</p><p className="text-xs text-gray-400">{desc}</p></div>
      <Switch checked={!!local[k]} onCheckedChange={v => set(k, v)} />
    </div>
  );

  const NumberField = ({ label, k, min, max, unit }: { label:string; k:string; min?:number; max?:number; unit?:string }) => (
    <div>
      <label className="text-xs font-medium text-gray-600 mb-1.5 block">{label}{unit && <span className="text-gray-400 ml-1">({unit})</span>}</label>
      <Input type="number" min={min} max={max} value={local[k] ?? ""} onChange={e => set(k, Number(e.target.value))} className="bg-white" />
    </div>
  );

  if (isLoading) return (
    <div className="p-8 flex justify-center"><div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
  );

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold text-gray-900">System Settings</h1><p className="text-sm text-gray-500">Configure system-wide settings and preferences</p></div>
        {dirty && (
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="bg-blue-600 hover:bg-blue-700 text-white">
            <Save className="h-4 w-4 mr-2" />Save {TABS.find(t => t.key === tab)?.label}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {/* Sidebar Tabs */}
        <Card className="border-0 shadow-sm md:col-span-1 h-fit">
          <CardContent className="p-2">
            {TABS.map(({ key, label, icon: Icon }) => (
              <button key={key} onClick={() => setTab(key)}
                className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${tab === key ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                <Icon className="h-4 w-4" />{label}
              </button>
            ))}
          </CardContent>
        </Card>

        {/* Settings Panel */}
        <Card className="border-0 shadow-sm md:col-span-3">
          <CardHeader className="pb-2 border-b">
            <CardTitle className="text-base flex items-center gap-2">
              {(() => { const t = TABS.find(t => t.key === tab)!; return <><t.icon className="h-4 w-4 text-gray-400" />{t.label} Settings</>; })()}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6">

            {tab === "general" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <TextField label="Restaurant Name" k="restaurantName" />
                <TextField label="Legal / Company Name" k="legalName" />
                <TextField label="Phone Number" k="phone" />
                <TextField label="Email Address" k="email" type="email" />
                <TextField label="Website" k="website" />
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">Timezone</label>
                  <Select value={local.timezone ?? ""} onValueChange={v => set("timezone", v)}>
                    <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["Asia/Bahrain","Asia/Riyadh","Asia/Dubai","Asia/Kuwait","UTC"].map(tz => <SelectItem key={tz} value={tz}>{tz}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">Currency</label>
                  <Select value={local.currency ?? ""} onValueChange={v => set("currency", v)}>
                    <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[["BHD","Bahraini Dinar (BD)"],["SAR","Saudi Riyal (SAR)"],["AED","UAE Dirham (AED)"],["USD","US Dollar ($)"]].map(([v,l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">Date Format</label>
                  <Select value={local.dateFormat ?? ""} onValueChange={v => set("dateFormat", v)}>
                    <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["DD/MM/YYYY","MM/DD/YYYY","YYYY-MM-DD"].map(f => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-2">
                  <TextField label="Address" k="address" />
                </div>
                <TextField label="Tax / VAT Number" k="taxNumber" />
                <TextField label="Commercial Registration (CR)" k="crNumber" />
              </div>
            )}

            {tab === "pos" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <NumberField label="Tax Rate" k="taxRate" min={0} max={100} unit="%" />
                  <NumberField label="Service Charge" k="serviceCharge" min={0} max={100} unit="%" />
                  <NumberField label="Order Timeout" k="orderTimeout" min={5} max={120} unit="minutes" />
                  <TextField label="Default Table Section" k="defaultTableSection" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">Receipt Header Message</label>
                  <Input value={local.receiptHeader ?? ""} onChange={e => set("receiptHeader", e.target.value)} className="bg-white" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">Receipt Footer Message</label>
                  <Input value={local.receiptFooter ?? ""} onChange={e => set("receiptFooter", e.target.value)} className="bg-white" />
                </div>
                <div className="space-y-0 border border-gray-100 rounded-lg p-4">
                  <ToggleField label="Enable Tips" desc="Show tip options on POS terminal" k="enableTips" />
                  <ToggleField label="Print Receipt by Default" desc="Automatically print receipt after each order" k="printReceipt" />
                  <ToggleField label="Allow Split Bills" desc="Enable splitting bills between customers" k="splitBillEnabled" />
                </div>
              </div>
            )}

            {tab === "notifications" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <TextField label="Daily Report Email Time" k="reportEmailTime" type="time" />
                  <NumberField label="Low Stock Threshold" k="lowStockThreshold" min={1} unit="units" />
                </div>
                <div className="border border-gray-100 rounded-lg p-4 space-y-0">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Alert Channels</p>
                  <ToggleField label="Email Alerts" desc="Send alerts and reports via email" k="emailAlerts" />
                  <ToggleField label="SMS Alerts" desc="Send critical alerts via SMS" k="smsAlerts" />
                </div>
                <div className="border border-gray-100 rounded-lg p-4 space-y-0">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Alert Types</p>
                  <ToggleField label="Low Stock Alerts" desc="Notify when items fall below threshold" k="lowStockAlert" />
                  <ToggleField label="Daily Sales Report" desc="Send daily revenue summary" k="dailyReportEmail" />
                  <ToggleField label="Order Notifications" desc="Notify on new delivery platform orders" k="orderNotifications" />
                  <ToggleField label="Approval Reminders" desc="Remind approvers of pending requests" k="approvalReminders" />
                  <ToggleField label="Payroll Reminders" desc="Monthly payroll processing reminders" k="payrollReminders" />
                  <ToggleField label="Maintenance Alerts" desc="System maintenance notifications" k="maintenanceAlerts" />
                </div>
              </div>
            )}

            {tab === "security" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <NumberField label="Session Timeout" k="sessionTimeout" min={5} unit="minutes" />
                  <NumberField label="Max Login Attempts" k="maxLoginAttempts" min={1} max={10} />
                  <NumberField label="Lockout Duration" k="lockoutDuration" min={1} unit="minutes" />
                  <NumberField label="Min Password Length" k="passwordMinLength" min={6} max={32} unit="characters" />
                  <NumberField label="Audit Log Retention" k="auditLogRetention" min={30} unit="days" />
                </div>
                <div className="border border-gray-100 rounded-lg p-4 space-y-0">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Password Policy</p>
                  <ToggleField label="Require Mixed Case" desc="Passwords must contain upper and lowercase letters" k="requireMixedCase" />
                  <ToggleField label="Require Special Characters" desc="Passwords must include a symbol (!@#$...)" k="requireSpecialChar" />
                </div>
                <div className="border border-gray-100 rounded-lg p-4 space-y-0">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Access Control</p>
                  <ToggleField label="Two-Factor Authentication" desc="Require 2FA for all system logins" k="twoFactorEnabled" />
                  <ToggleField label="Auto Logout on Idle" desc="Log users out automatically after session timeout" k="autoLogout" />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 mb-1.5 block">IP Whitelist <span className="text-gray-400">(comma-separated; leave blank to allow all)</span></label>
                  <Input value={local.ipWhitelist ?? ""} onChange={e => set("ipWhitelist", e.target.value)} placeholder="192.168.1.0/24, 10.0.0.1" className="bg-white font-mono text-sm" />
                </div>
              </div>
            )}

          </CardContent>
        </Card>
      </div>

      {dirty && (
        <div className="flex justify-end">
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} size="lg" className="bg-blue-600 hover:bg-blue-700 text-white">
            <Save className="h-4 w-4 mr-2" />Save {TABS.find(t => t.key === tab)?.label} Settings
          </Button>
        </div>
      )}
    </div>
  );
}
