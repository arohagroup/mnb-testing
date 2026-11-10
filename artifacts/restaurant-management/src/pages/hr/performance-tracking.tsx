import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Star, ChevronDown, ChevronUp, Target, TrendingUp, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell,
} from "recharts";

const COLORS = ["#6366f1","#10b981","#f59e0b","#3b82f6","#ef4444","#8b5cf6","#ec4899","#14b8a6","#f97316","#06b6d4"];

const STATUS_STYLE: Record<string, string> = {
  Draft:     "bg-slate-100 text-slate-600 border-slate-200",
  Submitted: "bg-amber-50 text-amber-700 border-amber-200",
  Reviewed:  "bg-emerald-50 text-emerald-700 border-emerald-200",
};

function StarRating({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-0.5">
      {[1,2,3,4,5].map(i => (
        <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(value) ? "text-amber-400 fill-amber-400" : "text-muted-foreground"}`}/>
      ))}
      <span className="ml-1 text-xs font-bold">{Number(value).toFixed(1)}</span>
    </span>
  );
}

function KpiBar({ value }: { value: number }) {
  const color = value >= 85 ? "#10b981" : value >= 70 ? "#f59e0b" : "#ef4444";
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 bg-muted rounded-full">
        <div className="h-full rounded-full transition-all" style={{ width: `${value}%`, background: color }}/>
      </div>
      <span className="text-xs font-bold w-8 text-right" style={{ color }}>{value}%</span>
    </div>
  );
}

export default function PerformanceTracking() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [period, setPeriod] = useState("Q2 2026");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [activeTab, setActiveTab] = useState<"reviews" | "overview">("reviews");
  const [form, setForm] = useState({
    employeeId: "", period: "Q2 2026",
    punctuality: 3, quality: 3, teamwork: 3, customerService: 3, productivity: 3,
    kpiScore: 75, strengths: "", areasToImprove: "", goals: "",
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const response = await fetch("/api/employees");
      if (!response.ok) throw new Error("Unable to load employees.");
      return response.json();
    },
  });
  const { data: reviews = [], isLoading } = useQuery({
    queryKey: ["hr-performance", period],
    queryFn: async () => {
      const response = await fetch(`/api/hr/performance?period=${encodeURIComponent(period)}`);
      if (!response.ok) throw new Error("Unable to load performance reviews.");
      return response.json();
    },
  });

  const { data: periods = [] } = useQuery({
    queryKey: ["hr-performance-periods"],
    queryFn: async () => {
      const response = await fetch("/api/hr/performance/periods");
      if (!response.ok) throw new Error("Unable to load review periods.");
      return response.json();
    },
  });
  useEffect(() => {
    if (periods.length && !periods.includes(period)) setPeriod(periods[0]);
  }, [periods, period]);

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      fetch(`/api/hr/performance/${id}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }).then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to update review status.");
        return result;
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["hr-performance"] }); toast({ title: "Status updated" }); },
    onError: (error: Error) => toast({ title: "Status not updated", description: error.message, variant: "destructive" }),
  });

  const createMut = useMutation({
    mutationFn: (body: any) => fetch("/api/hr/performance", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to create performance review.");
      return result;
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-performance"] });
      setShowNew(false);
      toast({ title: "Performance review created" });
    },
    onError: (error: Error) => toast({ title: "Review not created", description: error.message, variant: "destructive" }),
  });

  // Overview chart data
  const overviewData = reviews.map((r: any) => ({
    name: r.employee.split(" ")[0],
    Punctuality: r.punctuality,
    Quality: r.quality,
    Teamwork: r.teamwork,
    Service: r.customerService,
    Productivity: r.productivity,
    kpiScore: r.kpiScore,
    overall: r.overallRating,
  }));

  const avgRating = reviews.length > 0
    ? (reviews.reduce((s: number, r: any) => s + Number(r.overallRating), 0) / reviews.length).toFixed(1)
    : "0";
  const topPerformer = [...reviews].sort((a, b) => b.overallRating - a.overallRating)[0];
  const avgKpi = reviews.length > 0
    ? Math.round(reviews.reduce((s: number, r: any) => s + r.kpiScore, 0) / reviews.length)
    : 0;

  const KPI_FIELDS = ["punctuality","quality","teamwork","customerService","productivity"] as const;
  const KPI_LABELS: Record<string, string> = { punctuality:"Punctuality", quality:"Quality", teamwork:"Teamwork", customerService:"Customer Service", productivity:"Productivity" };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Performance Tracking</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Employee performance reviews, KPI scores, and ratings</p>
        </div>
        <Button onClick={() => setShowNew(true)} className="gap-2 text-sm">
          <Plus className="w-4 h-4"/> New Review
        </Button>
      </div>

      {/* Period + KPIs */}
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Period</label>
        <select value={period} onChange={e => setPeriod(e.target.value)}
          className="border border-border rounded-lg px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary">
          {(periods.length > 0 ? periods : ["Q2 2026","Q1 2026"]).map((p: string) => <option key={p}>{p}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Avg Rating",      value: avgRating + "/5",           icon: <Star className="w-4 h-4 text-amber-500"/>,    bg: "bg-amber-50" },
          { label: "Avg KPI Score",   value: avgKpi + "%",               icon: <Target className="w-4 h-4 text-indigo-500"/>, bg: "bg-indigo-50" },
          { label: "Reviews",         value: reviews.length.toString(),   icon: <Users className="w-4 h-4 text-emerald-500"/>, bg: "bg-emerald-50" },
          { label: "Top Performer",   value: topPerformer?.employee?.split(" ")[0] ?? "—", icon: <TrendingUp className="w-4 h-4 text-rose-500"/>, bg: "bg-rose-50" },
        ].map(k => (
          <Card key={k.label} className="p-4 flex items-center gap-3">
            <div className={`p-2 rounded-lg ${k.bg}`}>{k.icon}</div>
            <div>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="font-bold text-xl">{k.value}</p>
            </div>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border/50">
        {(["reviews","overview"] as const).map(t => (
          <button key={t} onClick={() => setActiveTab(t)}
            className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors
              ${activeTab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t === "reviews" ? "Individual Reviews" : "Team Overview"}
          </button>
        ))}
      </div>

      {activeTab === "reviews" && (
        isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
        ) : (
          <div className="space-y-2">
            {reviews.map((r: any) => {
              const radarData = [
                { metric: "Punctuality",    value: r.punctuality },
                { metric: "Quality",        value: r.quality },
                { metric: "Teamwork",       value: r.teamwork },
                { metric: "Service",        value: r.customerService },
                { metric: "Productivity",   value: r.productivity },
              ];
              return (
                <Card key={r.id} className="overflow-hidden">
                  <div className="flex items-center px-5 py-4 gap-4 cursor-pointer hover:bg-muted/20 transition-colors"
                    onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{r.employee}</span>
                        <span className="text-xs text-muted-foreground">{r.department} · {r.branch}</span>
                      </div>
                      <div className="flex items-center gap-3 mt-1">
                        <StarRating value={r.overallRating}/>
                        <span className="text-xs text-muted-foreground">KPI: {r.kpiScore}%</span>
                        <span className="text-xs text-muted-foreground">· {r.period}</span>
                      </div>
                    </div>
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_STYLE[r.status] ?? ""} shrink-0`}>{r.status}</span>
                    {r.status === "Draft" && (
                      <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs shrink-0"
                        onClick={e => { e.stopPropagation(); statusMut.mutate({ id: r.id, status: "Submitted" }); }}>
                        Submit
                      </Button>
                    )}
                    {r.status === "Submitted" && (
                      <Button size="sm" className="h-7 px-2.5 text-xs shrink-0 bg-emerald-600 hover:bg-emerald-700"
                        onClick={e => { e.stopPropagation(); statusMut.mutate({ id: r.id, status: "Reviewed" }); }}>
                        Mark Reviewed
                      </Button>
                    )}
                    {expanded === r.id ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0"/> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0"/>}
                  </div>
                  {expanded === r.id && (
                    <div className="border-t border-border/30 px-5 py-5 bg-muted/10 grid grid-cols-1 sm:grid-cols-2 gap-6">
                      {/* Radar chart */}
                      <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Performance Breakdown</p>
                        <ResponsiveContainer width="100%" height={220}>
                          <RadarChart data={radarData} margin={{ top:5, right:20, bottom:5, left:20 }}>
                            <PolarGrid stroke="#e5e7eb"/>
                            <PolarAngleAxis dataKey="metric" tick={{ fontSize: 10 }}/>
                            <Radar name={r.employee} dataKey="value" stroke="#6366f1" fill="#6366f1" fillOpacity={0.3}/>
                          </RadarChart>
                        </ResponsiveContainer>
                      </div>
                      {/* Details */}
                      <div className="space-y-4">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">KPI Score</p>
                          <KpiBar value={r.kpiScore}/>
                        </div>
                        {KPI_FIELDS.map(f => (
                          <div key={f}>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="text-muted-foreground">{KPI_LABELS[f]}</span>
                              <span className="font-semibold">{r[f]}/5</span>
                            </div>
                            <div className="h-1.5 bg-muted rounded-full">
                              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${r[f] * 20}%` }}/>
                            </div>
                          </div>
                        ))}
                        {r.strengths && (
                          <div>
                            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-1">Strengths</p>
                            <p className="text-xs text-muted-foreground">{r.strengths}</p>
                          </div>
                        )}
                        {r.areasToImprove && (
                          <div>
                            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-1">Areas to Improve</p>
                            <p className="text-xs text-muted-foreground">{r.areasToImprove}</p>
                          </div>
                        )}
                        {r.goals && (
                          <div>
                            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-1">Goals</p>
                            <p className="text-xs text-indigo-600 font-medium">{r.goals}</p>
                          </div>
                        )}
                        <p className="text-xs text-muted-foreground">Reviewed by: {r.reviewer}</p>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
            {reviews.length === 0 && <div className="text-center py-12 text-muted-foreground text-sm">No reviews for this period</div>}
          </div>
        )
      )}

      {activeTab === "overview" && (
        <div className="space-y-6">
          <Card className="p-5">
            <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">Overall Rating Comparison</h3>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={overviewData} barSize={22}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} axisLine={false}/>
                <YAxis domain={[0,5]} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={24}/>
                <Tooltip formatter={(v: any) => [Number(v).toFixed(1), "Rating"]}/>
                <Bar dataKey="overall" name="Rating" radius={[4,4,0,0]}>
                  {overviewData.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground mb-4">KPI Scores</h3>
            <div className="space-y-3">
              {overviewData.sort((a: any, b: any) => b.kpiScore - a.kpiScore).map((r: any, i: number) => (
                <div key={r.name}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length]}}/>
                      {r.name}
                    </span>
                    <span className="text-muted-foreground">{r.kpiScore}%</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full">
                    <div className="h-full rounded-full transition-all"
                      style={{ width: `${r.kpiScore}%`, background: r.kpiScore >= 85 ? "#10b981" : r.kpiScore >= 70 ? "#f59e0b" : "#ef4444" }}/>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* New Review Modal */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowNew(false)}>
          <div className="bg-background rounded-2xl shadow-xl p-6 w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold mb-4">New Performance Review</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Employee</label>
                <SearchableSelect
                  value={form.employeeId}
                  onValueChange={value => setForm(p => ({ ...p, employeeId: value }))}
                  options={[
                    { value: "", label: "Select an active employee" },
                    ...employees.filter((employee: any) => employee.status === "Active").map((employee: any) => ({
                      value: String(employee.empId || employee.id),
                      label: `${employee.fullName} · ${employee.branch ?? ""}`,
                      searchText: `${employee.fullName ?? ""} ${employee.branch ?? ""} ${employee.empId ?? ""}`,
                    })),
                  ]}
                  placeholder="Select an active employee"
                  searchPlaceholder="Search employee name, ID, or branch…"
                  className="mt-1 h-10 rounded-lg text-left"
                  aria-label="Employee"
                />
              </div>
              {[
                { label:"Period (e.g. Q3 2026)", key:"period", type:"text" },
              ].map(f => (
                <div key={f.key}>
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{f.label}</label>
                  <input type={f.type} value={(form as any)[f.key]}
                    onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))}
                    className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary"/>
                </div>
              ))}
              {/* Scores */}
              <div className="border-t border-border/30 pt-3">
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Ratings (1–5)</p>
                <div className="grid grid-cols-2 gap-3">
                  {KPI_FIELDS.map(f => (
                    <div key={f}>
                      <label className="text-xs text-muted-foreground">{KPI_LABELS[f]}</label>
                      <input type="number" min="1" max="5" value={(form as any)[f]}
                        onChange={e => setForm(p => ({ ...p, [f]: parseInt(e.target.value) || 3 }))}
                        className="mt-0.5 w-full border border-border rounded-lg px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary"/>
                    </div>
                  ))}
                  <div>
                    <label className="text-xs text-muted-foreground">KPI Score (0–100)</label>
                    <input type="number" min="0" max="100" value={form.kpiScore}
                      onChange={e => setForm(p => ({ ...p, kpiScore: parseInt(e.target.value) || 0 }))}
                      className="mt-0.5 w-full border border-border rounded-lg px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary"/>
                  </div>
                </div>
              </div>
              {[
                { label:"Strengths", key:"strengths" },
                { label:"Areas to Improve", key:"areasToImprove" },
                { label:"Goals for Next Period", key:"goals" },
              ].map(f => (
                <div key={f.key}>
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{f.label}</label>
                  <textarea value={(form as any)[f.key]} onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))} rows={2}
                    className="mt-1 w-full border border-border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary resize-none"/>
                </div>
              ))}
            </div>
            <div className="flex gap-2 mt-5">
              <Button variant="outline" className="flex-1" onClick={() => setShowNew(false)}>Cancel</Button>
              <Button className="flex-1" disabled={!form.employeeId || createMut.isPending}
                onClick={() => createMut.mutate(form)}>
                {createMut.isPending ? <Loader2 className="w-4 h-4 animate-spin"/> : "Create Review"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const KPI_FIELDS = ["punctuality","quality","teamwork","customerService","productivity"] as const;
const KPI_LABELS: Record<string, string> = { punctuality:"Punctuality", quality:"Quality", teamwork:"Teamwork", customerService:"Customer Service", productivity:"Productivity" };
