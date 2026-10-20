import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Star, Gift, TrendingUp, Users, Plus } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchLoyalty = () => fetch(`${BASE}/api/crm/loyalty`).then(r => r.json());
const fetchTxns = () => fetch(`${BASE}/api/crm/loyalty/transactions`).then(r => r.json());

const TIER_CONFIG: Record<string, { color: string; bg: string; badge: string; min: number }> = {
  Bronze:   { color: "text-orange-700", bg: "bg-orange-50 border-orange-200",   badge: "🥉", min: 0     },
  Silver:   { color: "text-gray-600",   bg: "bg-gray-50 border-gray-200",       badge: "🥈", min: 2000  },
  Gold:     { color: "text-yellow-700", bg: "bg-yellow-50 border-yellow-200",   badge: "🥇", min: 5000  },
  Platinum: { color: "text-purple-700", bg: "bg-purple-50 border-purple-200",   badge: "💎", min: 10000 },
};

const TIERS = ["Bronze","Silver","Gold","Platinum"];
const NEXT_TIER: Record<string,string|null> = { Bronze:"Silver", Silver:"Gold", Gold:"Platinum", Platinum:null };
const TIER_MAX: Record<string,number> = { Bronze:2000, Silver:5000, Gold:10000, Platinum:10000 };

export default function LoyaltyProgram() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filterTier, setFilterTier] = useState("all");
  const [search, setSearch] = useState("");
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<any>(null);
  const [adjType, setAdjType] = useState("Earned");
  const [adjPoints, setAdjPoints] = useState("");
  const [adjDesc, setAdjDesc] = useState("");
  const [tab, setTab] = useState<"members"|"transactions">("members");

  const { data, isLoading } = useQuery({ queryKey: ["loyalty"], queryFn: fetchLoyalty });
  const { data: txns } = useQuery({ queryKey: ["loyalty-txns"], queryFn: fetchTxns });

  const adjustMutation = useMutation({
    mutationFn: (body: any) => fetch(`${BASE}/api/crm/loyalty/adjust`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["loyalty"] });
      qc.invalidateQueries({ queryKey: ["loyalty-txns"] });
      setAdjustOpen(false); setAdjPoints(""); setAdjDesc("");
      toast({ title: "Points Updated", description: "Loyalty points adjusted successfully." });
    },
  });

  const members: any[] = data?.members ?? [];
  const stats = data?.stats;

  const filtered = members.filter(m => {
    if (filterTier !== "all" && m.tier !== filterTier) return false;
    if (search && !m.customerName.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Loyalty Program</h1>
          <p className="text-sm text-gray-500">Manage customer points, tiers & rewards</p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label:"Total Members", value:Number(stats?.total ?? 0), icon:Users, color:"text-blue-600", bg:"bg-blue-50" },
          { label:"Total Points in Circulation", value:Number(stats?.total_points ?? 0).toLocaleString(), icon:Star, color:"text-yellow-600", bg:"bg-yellow-50" },
          { label:"Total Member Spend", value:`BD ${Number(stats?.total_spend ?? 0).toFixed(2)}`, icon:TrendingUp, color:"text-green-600", bg:"bg-green-50" },
          { label:"Platinum Members", value:Number(stats?.platinum ?? 0), icon:Gift, color:"text-purple-600", bg:"bg-purple-50" },
        ].map(kpi => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon className={`h-5 w-5 ${kpi.color}`} /></div>
              <div><p className="text-xs text-gray-500">{kpi.label}</p><p className="text-xl font-bold text-gray-900">{kpi.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tier breakdown */}
      <div className="grid grid-cols-4 gap-3">
        {TIERS.map(tier => {
          const cfg = TIER_CONFIG[tier];
          const count = Number(stats?.[tier.toLowerCase()] ?? 0);
          return (
            <Card key={tier} className={`border cursor-pointer transition-all ${filterTier === tier ? "ring-2 ring-blue-500" : ""} ${cfg.bg} border-0 shadow-sm`}
              onClick={() => setFilterTier(filterTier === tier ? "all" : tier)}>
              <CardContent className="p-3 text-center">
                <p className="text-2xl">{cfg.badge}</p>
                <p className={`font-bold text-lg ${cfg.color}`}>{count}</p>
                <p className="text-xs text-gray-500">{tier}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {([["members","Members"],["transactions","Point Transactions"]] as const).map(([key,label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === key ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-700"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "members" && (
        <>
          {/* Filters */}
          <div className="flex gap-3 flex-wrap">
            <Input placeholder="Search member..." value={search} onChange={e => setSearch(e.target.value)} className="w-52 bg-white" />
            <Select value={filterTier} onValueChange={setFilterTier}>
              <SelectTrigger className="w-36 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Tiers</SelectItem>
                {TIERS.map(t => <SelectItem key={t} value={t}>{TIER_CONFIG[t].badge} {t}</SelectItem>)}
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
                      <th className="text-left px-4 py-3 font-medium">Member</th>
                      <th className="text-left px-4 py-3 font-medium">Tier</th>
                      <th className="text-right px-4 py-3 font-medium">Balance</th>
                      <th className="text-right px-4 py-3 font-medium">Earned</th>
                      <th className="text-right px-4 py-3 font-medium">Redeemed</th>
                      <th className="text-right px-4 py-3 font-medium">Total Spend</th>
                      <th className="text-left px-4 py-3 font-medium">Progress</th>
                      <th className="text-right px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((m: any) => {
                      const cfg = TIER_CONFIG[m.tier];
                      const next = NEXT_TIER[m.tier];
                      const max = TIER_MAX[m.tier];
                      const pct = next ? Math.min(100, (m.pointsBalance / max) * 100) : 100;
                      return (
                        <tr key={m.id} className="border-b border-gray-50 hover:bg-gray-50">
                          <td className="px-4 py-3">
                            <p className="font-medium text-gray-800">{m.customerName}</p>
                            <p className="text-xs text-gray-400">{m.phone}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${cfg.bg} ${cfg.color}`}>
                              {cfg.badge} {m.tier}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-gray-800">{m.pointsBalance.toLocaleString()}</td>
                          <td className="px-4 py-3 text-right text-green-600">{m.pointsEarned.toLocaleString()}</td>
                          <td className="px-4 py-3 text-right text-red-500">{m.pointsRedeemed.toLocaleString()}</td>
                          <td className="px-4 py-3 text-right text-gray-600">BD {m.totalSpend.toFixed(2)}</td>
                          <td className="px-4 py-3 w-36">
                            <div className="flex items-center gap-1">
                              <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                                <div className="h-2 rounded-full bg-gradient-to-r from-yellow-400 to-yellow-600" style={{ width: `${pct}%` }} />
                              </div>
                              {next && <span className="text-xs text-gray-400 whitespace-nowrap">{max - m.pointsBalance} to {next}</span>}
                              {!next && <span className="text-xs text-purple-500">Max</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button size="sm" variant="outline" className="h-7 text-xs"
                              onClick={() => { setSelectedMember(m); setAdjustOpen(true); }}>
                              <Plus className="h-3 w-3 mr-1" /> Points
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === "transactions" && (
        <Card className="border-0 shadow-sm">
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-400 border-b bg-gray-50">
                  <th className="text-left px-4 py-3 font-medium">Member</th>
                  <th className="text-left px-4 py-3 font-medium">Type</th>
                  <th className="text-right px-4 py-3 font-medium">Points</th>
                  <th className="text-left px-4 py-3 font-medium">Description</th>
                  <th className="text-left px-4 py-3 font-medium">Date</th>
                </tr>
              </thead>
              <tbody>
                {(txns ?? []).map((t: any) => (
                  <tr key={t.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-4 py-2.5 font-medium text-gray-800">{t.customerName}</td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        t.type === "Earned" ? "bg-green-100 text-green-700" :
                        t.type === "Redeemed" ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-700"
                      }`}>{t.type}</span>
                    </td>
                    <td className={`px-4 py-2.5 text-right font-semibold ${t.points > 0 ? "text-green-600" : "text-red-500"}`}>
                      {t.points > 0 ? "+" : ""}{t.points}
                    </td>
                    <td className="px-4 py-2.5 text-gray-500">{t.description}</td>
                    <td className="px-4 py-2.5 text-gray-400 text-xs">{new Date(t.createdAt).toLocaleDateString("en-BH",{day:"numeric",month:"short",year:"numeric"})}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Adjust Points Dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Adjust Points — {selectedMember?.customerName}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3">
              Current balance: <span className="font-bold text-gray-800">{selectedMember?.pointsBalance?.toLocaleString()} pts</span>
              <span className="ml-2">{TIER_CONFIG[selectedMember?.tier]?.badge} {selectedMember?.tier}</span>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Transaction Type</label>
              <Select value={adjType} onValueChange={setAdjType}>
                <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["Earned","Redeemed","Bonus","Adjustment"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Points</label>
              <Input type="number" min="1" value={adjPoints} onChange={e => setAdjPoints(e.target.value)} placeholder="e.g. 500" />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Description</label>
              <Input value={adjDesc} onChange={e => setAdjDesc(e.target.value)} placeholder="e.g. Birthday bonus" />
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setAdjustOpen(false)}>Cancel</Button>
              <Button className="flex-1 bg-blue-600 hover:bg-blue-700" disabled={!adjPoints || adjustMutation.isPending}
                onClick={() => adjustMutation.mutate({ loyaltyId: selectedMember.id, type: adjType, points: Number(adjPoints), description: adjDesc })}>
                Apply
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
