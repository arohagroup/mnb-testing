import { useState, useEffect } from "react";
import { Plus, Settings2, RotateCw, Globe, Key, Link as LinkIcon, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/api";

type SyncStatus = "Synced" | "Pending" | "Failed";

interface Platform {
  id: string;
  name: string;
  storeId: string;
  apiKey: string;
  webhookUrl: string;
  status: "Connected" | "Disconnected";
  syncStatus: SyncStatus;
  lastSync: string;
  logo: string;
  color: string;
}

export default function DeliverySettings() {
  const { toast } = useToast();
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    storeId: "",
    apiKey: "",
    webhookUrl: "https://api.alzain-group.bh/webhooks/",
    enabled: true,
  });

  useEffect(() => {
    api.deliveryPlatforms.list()
      .then(data => setPlatforms(data))
      .catch(err => toast({ title: "Error loading platforms", description: err.message, variant: "destructive" }))
      .finally(() => setLoading(false));
  }, []);

  const handleSync = async (platform: Platform) => {
    setIsSyncing(platform.id);
    try {
      const updated = await api.deliveryPlatforms.update(platform.id, {
        ...platform,
        syncStatus: "Synced",
        lastSync: "Just now",
      });
      setPlatforms(prev => prev.map(p => p.id === updated.id ? updated : p));
      toast({ title: "Sync Complete", description: "Menu and catalog data synced successfully." });
    } catch (err: any) {
      toast({ title: "Sync Failed", description: err.message, variant: "destructive" });
    } finally {
      setIsSyncing(null);
    }
  };

  const toggleStatus = async (platform: Platform) => {
    const newStatus = platform.status === "Connected" ? "Disconnected" : "Connected";
    const newSync: SyncStatus = newStatus === "Disconnected" ? "Failed" : "Pending";
    try {
      const updated = await api.deliveryPlatforms.update(platform.id, {
        ...platform,
        status: newStatus,
        syncStatus: newSync,
        lastSync: platform.lastSync,
      });
      setPlatforms(prev => prev.map(p => p.id === updated.id ? updated : p));
      toast({
        title: newStatus === "Connected" ? "Platform Reconnected" : "Platform Disconnected",
        description: `${platform.name} integration has been ${newStatus.toLowerCase()}.`,
      });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleCreate = async () => {
    if (!form.name.trim() || !form.apiKey.trim()) {
      toast({ title: "Validation Error", description: "Platform Name and API Key are required.", variant: "destructive" });
      return;
    }
    try {
      const maskedKey = `${form.name.substring(0, 3).toLowerCase()}_live_${form.apiKey.substring(0, 4)}****************`;
      const created = await api.deliveryPlatforms.create({
        name: form.name,
        storeId: form.storeId || `STORE-${Math.floor(Math.random() * 10000)}`,
        apiKey: maskedKey,
        webhookUrl: form.webhookUrl,
        status: form.enabled ? "Connected" : "Disconnected",
        syncStatus: form.enabled ? "Pending" : "Failed",
        color: "bg-blue-600",
      });
      setPlatforms(prev => [...prev, created]);
      setCreateOpen(false);
      setForm({ name: "", storeId: "", apiKey: "", webhookUrl: "https://api.alzain-group.bh/webhooks/", enabled: true });
      toast({ title: "Integration Added", description: `${form.name} delivery integration configured successfully.` });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  if (loading) {
    return <div className="p-8 flex items-center justify-center"><div className="text-muted-foreground text-sm">Loading delivery platforms…</div></div>;
  }

  return (
    <div className="p-4 md:p-8 max-w-[1000px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Delivery Platforms</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Manage third-party delivery integrations and sync status</p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 bg-primary hover:bg-primary/90 w-full sm:w-auto">
          <Plus className="w-4 h-4" /> Add Platform
        </Button>
      </div>

      <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800/30 rounded-2xl p-4 flex items-start gap-3">
        <RefreshCcw className="w-5 h-5 text-blue-500 mt-0.5 shrink-0" />
        <div>
          <h4 className="text-sm font-semibold text-blue-900 dark:text-blue-300">Automatic Catalog Sync</h4>
          <p className="text-xs text-blue-700/80 dark:text-blue-400/80 mt-1">
            Menu updates, prices, and out-of-stock items are automatically pushed to connected platforms every 15 minutes.
            Orders flow directly into your POS in real-time.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {platforms.map(platform => (
          <Card key={platform.id} className={`rounded-2xl border-border/60 overflow-hidden transition-all duration-300 ${platform.status === "Disconnected" ? "opacity-75 grayscale-[0.2]" : "hover:shadow-md"}`}>
            <div className="p-5">
              <div className="flex justify-between items-start mb-6">
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-white font-black text-xl shadow-sm ${platform.color}`}>
                    {platform.logo}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold">{platform.name}</h3>
                    <div className="flex items-center gap-2 mt-1">
                      <Badge variant="secondary" className="text-[10px] font-mono px-1.5 py-0">{platform.storeId}</Badge>
                      <Badge variant="outline" className={`text-[10px] font-semibold border ${platform.status === "Connected" ? "bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-900/20" : "bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800/40"}`}>
                        {platform.status}
                      </Badge>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground font-medium">Enable</span>
                  <Switch checked={platform.status === "Connected"} onCheckedChange={() => toggleStatus(platform)} />
                </div>
              </div>

              <div className="space-y-4 text-sm">
                <div className="bg-muted/40 p-3 rounded-xl border border-border/50 space-y-3">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5"><Key className="w-3 h-3" /> API Key</p>
                    <p className="font-mono text-xs font-medium text-foreground">{platform.apiKey}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5"><Globe className="w-3 h-3" /> Webhook URL</p>
                    <p className="font-mono text-[11px] text-muted-foreground truncate">{platform.webhookUrl}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-muted/30 border-t border-border/50 p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${platform.syncStatus === "Synced" ? "bg-emerald-500" : platform.syncStatus === "Pending" ? "bg-amber-500 animate-pulse" : "bg-red-500"}`} />
                <span className="text-xs font-medium text-muted-foreground">{platform.syncStatus} · Last sync: {platform.lastSync}</span>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs" disabled={platform.status === "Disconnected" || isSyncing === platform.id} onClick={() => handleSync(platform)}>
                  <RotateCw className={`w-3.5 h-3.5 mr-1.5 ${isSyncing === platform.id ? "animate-spin" : ""}`} />
                  Sync
                </Button>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-lg text-muted-foreground">
                  <Settings2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </Card>
        ))}
        {platforms.length === 0 && (
          <div className="col-span-full flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
            <LinkIcon className="w-12 h-12 opacity-20" />
            <p className="text-sm">No delivery platforms configured</p>
          </div>
        )}
      </div>

      {/* Add Platform Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[460px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LinkIcon className="w-5 h-5 text-primary" /> Add Delivery Platform
            </DialogTitle>
            <DialogDescription info>Configure API credentials for a new third-party delivery provider.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-2">
              <Label>Platform Name *</Label>
              <Input placeholder="e.g. Careem, Deliveroo" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value, webhookUrl: `https://api.alzain-group.bh/webhooks/${e.target.value.toLowerCase().replace(/\s+/g, "")}` }))} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label>Store/Merchant ID</Label>
              <Input placeholder="Optional - ID provided by platform" value={form.storeId} onChange={e => setForm(p => ({ ...p, storeId: e.target.value }))} className="rounded-xl font-mono text-sm" />
            </div>
            <div className="space-y-2">
              <Label>API Key *</Label>
              <Input type="password" placeholder="Paste live API key" value={form.apiKey} onChange={e => setForm(p => ({ ...p, apiKey: e.target.value }))} className="rounded-xl font-mono text-sm" />
            </div>
            <div className="space-y-2">
              <Label>Webhook URL (Callback)</Label>
              <Input value={form.webhookUrl} onChange={e => setForm(p => ({ ...p, webhookUrl: e.target.value }))} className="rounded-xl font-mono text-xs text-muted-foreground bg-muted/50" />
              <p className="text-[10px] text-muted-foreground px-1">Provide this URL to the partner to receive real-time orders.</p>
            </div>
            <div className="flex items-center justify-between p-3 border rounded-xl bg-muted/20 mt-2">
              <div>
                <Label className="text-sm font-semibold">Enable Integration</Label>
                <p className="text-[11px] text-muted-foreground mt-0.5">Activate menu sync and order receiving immediately.</p>
              </div>
              <Switch checked={form.enabled} onCheckedChange={c => setForm(p => ({ ...p, enabled: c }))} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleCreate} className="rounded-xl bg-primary hover:bg-primary/90">Connect Platform</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
