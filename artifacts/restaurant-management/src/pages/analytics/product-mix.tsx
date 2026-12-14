import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Loader2 } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip,
  ResponsiveContainer, PieChart, Pie, Cell, AreaChart, Area, Legend,
} from "recharts";
import {
  Filter, X, Download, FileText, Search, ChevronUp, ChevronDown,
  ChevronLeft, ChevronRight, Star, Puzzle, TrendingUp, AlertCircle,
  UtensilsCrossed, Receipt, BarChart3, GitBranch, Wifi, BookOpen,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { formatBHD } from "@/data/finance-data";
import {
  MENU_CATEGORIES, SHIFTS, SALES_CHANNELS, DELIVERY_PLATFORMS, PM_BRANCHES,
  RAW_PRODUCT_DATA, INGREDIENT_MAP, getMonthlyTrend,
  RawProductRow, EnrichedRow, MEClass,
} from "@/data/product-mix-data";

// ─── Constants ─────────────────────────────────────────────────────────────────

const CHART_COLORS = ["#6366f1","#f59e0b","#10b981","#3b82f6","#ef4444","#8b5cf6","#ec4899","#14b8a6"];

const ME_CONFIG: Record<MEClass, { label: string; bg: string; text: string; border: string; icon: React.ReactNode; desc: string }> = {
  Star:        { label:"Star",       bg:"bg-amber-50",   text:"text-amber-700",  border:"border-amber-300",  icon:<Star className="w-3 h-3"/>,       desc:"High margin · High popularity" },
  Puzzle:      { label:"Puzzle",     bg:"bg-purple-50",  text:"text-purple-700", border:"border-purple-300", icon:<Puzzle className="w-3 h-3"/>,     desc:"High margin · Low popularity" },
  "Plow Horse":{ label:"Plow Horse", bg:"bg-blue-50",    text:"text-blue-700",   border:"border-blue-300",   icon:<TrendingUp className="w-3 h-3"/>, desc:"Low margin · High popularity" },
  Dog:         { label:"Dog",        bg:"bg-red-50",     text:"text-red-500",    border:"border-red-200",    icon:<AlertCircle className="w-3 h-3"/>,desc:"Low margin · Low popularity" },
};

const SORT_COLS = [
  { key:"name",          label:"Product" },
  { key:"category",      label:"Category" },
  { key:"branch",        label:"Branch" },
  { key:"qtySold",       label:"Qty" },
  { key:"sellingPrice",  label:"Price" },
  { key:"revenue",       label:"Revenue" },
  { key:"recipeCost",    label:"Recipe Cost" },
  { key:"foodCostPct",   label:"FC%" },
  { key:"cm",            label:"CM" },
  { key:"totalCM",       label:"Total CM" },
  { key:"salesMixPct",   label:"Mix%" },
  { key:"grossMarginPct",label:"GM%" },
  { key:"meClass",       label:"ME" },
];

const PAGE_SIZE = 10;

// ─── Helpers ───────────────────────────────────────────────────────────────────

function MEBadge({ cls }: { cls: MEClass }) {
  const c = ME_CONFIG[cls];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${c.bg} ${c.text} ${c.border}`}>
      {c.icon}{c.label}
    </span>
  );
}

function SortBtn({ col, sortCol, sortDir, onClick }: { col: string; sortCol: string; sortDir: "asc"|"desc"; onClick:()=>void }) {
  const active = sortCol === col;
  return (
    <button onClick={onClick} className="inline-flex flex-col items-center ml-1 opacity-40 hover:opacity-100 transition-opacity">
      <ChevronUp   className={`w-2.5 h-2.5 -mb-0.5 ${active && sortDir==="asc"  ? "opacity-100 text-primary" : ""}`}/>
      <ChevronDown className={`w-2.5 h-2.5 ${active && sortDir==="desc" ? "opacity-100 text-primary" : ""}`}/>
    </button>
  );
}

function pct(n: number) { return n.toFixed(1) + "%"; }

function bhdShort(n: number) {
  if (n >= 1000) return "BHD " + (n / 1000).toFixed(1) + "K";
  return "BHD " + n.toFixed(3);
}

// ─── Enrich rows + compute ME ─────────────────────────────────────────────────

function enrichRows(raw: RawProductRow[]): EnrichedRow[] {
  const catQty: Record<string, number> = {};
  raw.forEach(r => { catQty[r.category] = (catQty[r.category] || 0) + r.qtySold; });

  const rows = raw.map(r => {
    const revenue       = parseFloat((r.qtySold * r.sellingPrice).toFixed(3));
    const cm            = parseFloat((r.sellingPrice - r.recipeCost).toFixed(3));
    const totalCM       = parseFloat((cm * r.qtySold).toFixed(3));
    const salesMixPct   = catQty[r.category] > 0 ? (r.qtySold / catQty[r.category]) * 100 : 0;
    const foodCostPct   = (r.recipeCost / r.sellingPrice) * 100;
    const grossMarginPct= (cm / r.sellingPrice) * 100;
    return { ...r, revenue, cm, totalCM, salesMixPct, foodCostPct, grossMarginPct, meClass: "Dog" as MEClass };
  });

  if (rows.length === 0) return [];
  const avgGM  = rows.reduce((s, r) => s + r.grossMarginPct, 0) / rows.length;
  const avgQty = rows.reduce((s, r) => s + r.qtySold, 0)        / rows.length;

  return rows.map(r => ({
    ...r,
    meClass: (r.grossMarginPct >= avgGM && r.qtySold >= avgQty) ? "Star"
           : (r.grossMarginPct >= avgGM && r.qtySold <  avgQty) ? "Puzzle"
           : (r.grossMarginPct <  avgGM && r.qtySold >= avgQty) ? "Plow Horse"
           : "Dog",
  }));
}

// ─── Custom Recharts Tooltip ───────────────────────────────────────────────────

function BhdTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: {typeof p.value === "number" && p.value > 10 ? formatBHD(p.value) : p.value?.toLocaleString()}
        </p>
      ))}
    </div>
  );
}

function QtyTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-xl shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>{p.name}: {p.value?.toLocaleString()} pcs</p>
      ))}
    </div>
  );
}

const PIE_LABEL = ({ cx, cy, midAngle, innerRadius, outerRadius, name, percent }: any) => {
  if (percent < 0.05) return null;
  const RADIAN = Math.PI / 180;
  const r = innerRadius + (outerRadius - innerRadius) * 0.5;
  const x = cx + r * Math.cos(-midAngle * RADIAN);
  const y = cy + r * Math.sin(-midAngle * RADIAN);
  return (
    <text x={x} y={y} fill="#fff" textAnchor="middle" dominantBaseline="central" fontSize={10} fontWeight={600}>
      {(percent * 100).toFixed(0)}%
    </text>
  );
};

// ─── Drill-down Dialog ─────────────────────────────────────────────────────────

type DrillTab = "overview" | "branches" | "channels" | "recipe";

function DrillDown({ row, allRows, allRawData, onClose }: { row: EnrichedRow; allRows: EnrichedRow[]; allRawData: RawProductRow[]; onClose: () => void }) {
  const [tab, setTab] = useState<DrillTab>("overview");

  // All rows for this product name (across branches/channels) — from live DB data
  const productRows = useMemo(() => allRawData.filter(r => r.name === row.name), [allRawData, row.name]);

  const totals = useMemo(() => {
    const qty = productRows.reduce((s, r) => s + r.qtySold, 0);
    const rev = productRows.reduce((s, r) => s + r.qtySold * r.sellingPrice, 0);
    return { qty, rev };
  }, [productRows]);

  const trend = useMemo(() => getMonthlyTrend(row.name, totals.qty / 12, totals.rev / 12), [row.name, totals]);

  const branchData = useMemo(() => {
    const map: Record<string, { qty: number; rev: number }> = {};
    productRows.forEach(r => {
      if (!map[r.branch]) map[r.branch] = { qty: 0, rev: 0 };
      map[r.branch].qty += r.qtySold;
      map[r.branch].rev += r.qtySold * r.sellingPrice;
    });
    return Object.entries(map)
      .sort((a, b) => b[1].rev - a[1].rev)
      .map(([branch, v]) => ({ branch: branch.replace("Restaurant ", "R"), qty: v.qty, rev: parseFloat(v.rev.toFixed(3)) }));
  }, [productRows]);

  const channelData = useMemo(() => {
    const map: Record<string, number> = {};
    productRows.forEach(r => { map[r.channel] = (map[r.channel] || 0) + r.qtySold; });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [productRows]);

  const ingredients = INGREDIENT_MAP[row.name] ?? [
    { name:"Main Ingredient", unit:"g",  qty:250, costBHD: row.recipeCost * 0.60 },
    { name:"Seasoning Mix",   unit:"g",  qty:30,  costBHD: row.recipeCost * 0.15 },
    { name:"Side / Garnish",  unit:"g",  qty:100, costBHD: row.recipeCost * 0.15 },
    { name:"Packaging",       unit:"pcs",qty:1,   costBHD: row.recipeCost * 0.10 },
  ];

  const TABS: { id: DrillTab; label: string; icon: React.ReactNode }[] = [
    { id:"overview",  label:"Overview",  icon:<BarChart3 className="w-3.5 h-3.5"/>   },
    { id:"branches",  label:"Branches",  icon:<GitBranch className="w-3.5 h-3.5"/>   },
    { id:"channels",  label:"Channels",  icon:<Wifi className="w-3.5 h-3.5"/>        },
    { id:"recipe",    label:"Recipe",    icon:<BookOpen className="w-3.5 h-3.5"/>     },
  ];

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl p-0">
        {/* Header */}
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/50">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <UtensilsCrossed className="w-4 h-4 text-muted-foreground"/>
                <span className="text-xs text-muted-foreground">{row.category} · {row.branch}</span>
                <MEBadge cls={row.meClass}/>
              </div>
              <DialogTitle className="text-xl font-bold">{row.name}</DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">Product-level data across all branches</p>
            </div>
            <div className="flex gap-4 text-right shrink-0">
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Selling Price</p>
                <p className="font-bold text-base">{formatBHD(row.sellingPrice)}</p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Gross Margin</p>
                <p className="font-bold text-base text-emerald-600">{pct(row.grossMarginPct)}</p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Food Cost</p>
                <p className="font-bold text-base text-rose-600">{pct(row.foodCostPct)}</p>
              </div>
            </div>
          </div>
        </DialogHeader>

        {/* Tabs */}
        <div className="flex gap-0 border-b border-border/50 px-6">
          {TABS.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-4 py-3 text-xs font-semibold border-b-2 transition-colors
                ${tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {t.icon}{t.label}
            </button>
          ))}
        </div>

        <div className="px-6 py-5 space-y-5">
          {/* ── Overview Tab ── */}
          {tab === "overview" && (
            <>
              {/* Mini KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label:"Total Qty Sold",   val: totals.qty.toLocaleString() + " pcs", color:"text-foreground" },
                  { label:"Total Revenue",     val: formatBHD(totals.rev),                 color:"text-indigo-600" },
                  { label:"Contribution Margin",val: formatBHD(row.cm) + " / item",        color:"text-emerald-600" },
                  { label:"Total CM",          val: formatBHD(productRows.reduce((s,r)=>s+r.qtySold*(r.sellingPrice-r.recipeCost),0)), color:"text-emerald-600" },
                ].map(k => (
                  <div key={k.label} className="rounded-xl border border-border/50 bg-muted/20 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">{k.label}</p>
                    <p className={`text-base font-bold ${k.color}`}>{k.val}</p>
                  </div>
                ))}
              </div>

              {/* Revenue Trend */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Revenue Trend (12 Months)</p>
                <ResponsiveContainer width="100%" height={200}>
                  <AreaChart data={trend} margin={{ top:5, right:10, left:0, bottom:0 }}>
                    <defs>
                      <linearGradient id="ddGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.25}/>
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
                    <XAxis dataKey="month" tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
                    <YAxis tickFormatter={v => bhdShort(v)} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={70}/>
                    <RechartsTooltip content={<BhdTooltip/>}/>
                    <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#6366f1" fill="url(#ddGrad)" strokeWidth={2}/>
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              {/* Sales Trend */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Quantity Trend (12 Months)</p>
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={trend} margin={{ top:5, right:10, left:0, bottom:0 }} barSize={16}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
                    <XAxis dataKey="month" tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
                    <YAxis tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
                    <RechartsTooltip content={<QtyTooltip/>}/>
                    <Bar dataKey="qty" name="Qty Sold" fill="#10b981" radius={[4,4,0,0]}/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}

          {/* ── Branches Tab ── */}
          {tab === "branches" && (
            <>
              <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Revenue by Branch</p>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={branchData} layout="vertical" margin={{ top:0, right:20, left:10, bottom:0 }} barSize={18}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
                  <XAxis type="number" tickFormatter={v => bhdShort(v)} tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
                  <YAxis dataKey="branch" type="category" tick={{ fontSize:11 }} tickLine={false} axisLine={false} width={30}/>
                  <RechartsTooltip content={<BhdTooltip/>}/>
                  <Bar dataKey="rev" name="Revenue" fill="#6366f1" radius={[0,4,4,0]}/>
                </BarChart>
              </ResponsiveContainer>

              <DataTable
                data={branchData}
                columns={[
                  { field: "branch", headerName: "Branch", filterable: true, minWidth: 110, cellClass: "font-medium" },
                  { field: "qty", headerName: "Qty Sold", dataType: "number", filterable: true, minWidth: 95 },
                  { field: "rev", headerName: "Revenue", dataType: "currency", filterable: true, minWidth: 120, cellClass: "text-indigo-600 font-medium" },
                  {
                    colId: "share",
                    headerName: "Share",
                    dataType: "percent",
                    minWidth: 90,
                    valueGetter: ({ data }) => (data && totals.rev > 0 ? (data.rev / totals.rev) * 100 : null),
                  },
                ]}
                exportFilename={`${row.name}_by_branch`}
                ariaLabel="Product revenue by branch"
                getRowId={(r) => String(r.branch)}
              />
            </>
          )}

          {/* ── Channels Tab ── */}
          {tab === "channels" && (
            <>
              <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Sales Channel Breakdown</p>
              <div className="flex flex-col sm:flex-row gap-6 items-center">
                <ResponsiveContainer width={220} height={220}>
                  <PieChart>
                    <Pie data={channelData} dataKey="value" nameKey="name" cx="50%" cy="50%"
                      outerRadius={90} labelLine={false} label={PIE_LABEL}>
                      {channelData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]}/>)}
                    </Pie>
                    <RechartsTooltip formatter={(v: any) => [`${v.toLocaleString()} pcs`]}/>
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2 w-full">
                  {channelData.map((ch, i) => {
                    const share = totals.qty > 0 ? ch.value / totals.qty * 100 : 0;
                    return (
                      <div key={ch.name}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full inline-block" style={{ background: CHART_COLORS[i % CHART_COLORS.length]}}/>
                            {ch.name}
                          </span>
                          <span className="font-medium">{ch.value.toLocaleString()} pcs · {pct(share)}</span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full rounded-full transition-all" style={{ width: `${share}%`, background: CHART_COLORS[i % CHART_COLORS.length]}}/>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* ── Recipe Tab ── */}
          {tab === "recipe" && (
            <>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label:"Selling Price",  val: formatBHD(row.sellingPrice),   color:"text-foreground" },
                  { label:"Recipe Cost",    val: formatBHD(row.recipeCost),      color:"text-rose-600" },
                  { label:"Contribution M", val: formatBHD(row.cm),              color:"text-emerald-600" },
                  { label:"Food Cost %",    val: pct(row.foodCostPct),           color:"text-rose-600" },
                  { label:"Gross Margin %", val: pct(row.grossMarginPct),        color:"text-emerald-600" },
                  { label:"ME Class",       val: row.meClass,                    color: ME_CONFIG[row.meClass].text },
                ].map(k => (
                  <div key={k.label} className="rounded-xl border border-border/50 bg-muted/20 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">{k.label}</p>
                    <p className={`text-sm font-bold ${k.color}`}>{k.val}</p>
                  </div>
                ))}
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3">Ingredient List</p>
                <DataTable
                  data={ingredients.map((ing) => ({
                    ...ing,
                    pctOfRecipe: row.recipeCost > 0 ? (ing.costBHD / row.recipeCost) * 100 : 0,
                  }))}
                  columns={[
                    { field: "name", headerName: "Ingredient", filterable: true, minWidth: 150, flex: 1.5, cellClass: "font-medium" },
                    { field: "unit", headerName: "Unit", minWidth: 75, cellClass: "text-muted-foreground" },
                    { field: "qty", headerName: "Qty", dataType: "number", minWidth: 85 },
                    { field: "costBHD", headerName: "Cost (BHD)", dataType: "currency", minWidth: 120, cellClass: "text-rose-600 font-medium" },
                    { field: "pctOfRecipe", headerName: "% of Recipe", dataType: "percent", minWidth: 105 },
                  ]}
                  pinnedBottomRowData={[{ name: "Total Recipe Cost", unit: "", qty: null, costBHD: row.recipeCost, pctOfRecipe: 100 }]}
                  exportFilename={`${row.name}_recipe`}
                  ariaLabel="Recipe ingredient list"
                />
              </div>

              {/* Visual cost breakdown */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">Cost vs Margin</p>
                <div className="rounded-xl overflow-hidden h-8 flex text-[10px] font-bold">
                  <div className="flex items-center justify-center bg-rose-500 text-white transition-all"
                    style={{ width: `${row.foodCostPct}%` }}>
                    {row.foodCostPct > 12 ? `FC ${pct(row.foodCostPct)}` : ""}
                  </div>
                  <div className="flex items-center justify-center bg-emerald-500 text-white flex-1">
                    GM {pct(row.grossMarginPct)}
                  </div>
                </div>
                <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                  <span>Food Cost: {formatBHD(row.recipeCost)}</span>
                  <span>Gross Margin: {formatBHD(row.cm)}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export default function ProductMixAnalysis() {
  // Filter form state
  const [fBranch,   setFBranch]   = useState("");
  const [fDateFrom, setFDateFrom] = useState("");
  const [fDateTo,   setFDateTo]   = useState("");
  const [fCategory, setFCategory] = useState("");
  const [fItem,     setFItem]     = useState("");
  const [fShift,    setFShift]    = useState("");
  const [fChannel,  setFChannel]  = useState("");
  const [fPlatform, setFPlatform] = useState("");

  // Applied filters
  const [applied, setApplied] = useState({ branch:"", category:"", item:"", shift:"", channel:"", platform:"" });

  // Table state
  const [search,  setSearch]  = useState("");
  const [groupByCategory, setGroupByCategory] = useState(false);
  const [sortCol, setSortCol] = useState("revenue");
  const [sortDir, setSortDir] = useState<"asc"|"desc">("desc");
  const [page,    setPage]    = useState(1);

  const productMixColumns = useMemo<DataTableColumn<EnrichedRow>[]>(() => [
    { field: "name", headerName: "Product", filterable: true, minWidth: 165, flex: 1.5, cellClass: "font-semibold text-foreground" },
    {
      field: "category",
      headerName: "Category",
      filterable: true,
      minWidth: 120,
      cellRenderer: ({ value }: { value?: string }) => (
        <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-medium">{value}</span>
      ),
    },
    { field: "branch", headerName: "Branch", filterable: true, minWidth: 110, valueFormatter: ({ value }) => String(value ?? "").replace("Restaurant ", "R"), cellClass: "text-muted-foreground" },
    { field: "qtySold", headerName: "Qty", dataType: "number", filterable: true, minWidth: 85, cellClass: "font-medium" },
    { field: "sellingPrice", headerName: "Price", dataType: "currency", minWidth: 105 },
    { field: "revenue", headerName: "Revenue", dataType: "currency", filterable: true, minWidth: 120, cellClass: "text-indigo-600 font-semibold" },
    { field: "recipeCost", headerName: "Recipe Cost", dataType: "currency", minWidth: 115, cellClass: "text-rose-600" },
    {
      field: "foodCostPct",
      headerName: "FC%",
      dataType: "percent",
      minWidth: 85,
      cellClass: ({ value }) => {
        const n = Number(value ?? 0);
        return n > 40 ? "font-medium text-rose-600" : n > 30 ? "font-medium text-amber-600" : "font-medium text-emerald-600";
      },
    },
    { field: "cm", headerName: "CM", dataType: "currency", minWidth: 105, cellClass: "text-emerald-600 font-medium" },
    { field: "totalCM", headerName: "Total CM", dataType: "currency", filterable: true, minWidth: 120, cellClass: "text-emerald-700 font-semibold" },
    { field: "salesMixPct", headerName: "Mix%", dataType: "percent", minWidth: 85, cellClass: "text-muted-foreground" },
    {
      field: "grossMarginPct",
      headerName: "GM%",
      dataType: "percent",
      filterable: true,
      minWidth: 85,
      cellClass: ({ value }) => {
        const n = Number(value ?? 0);
        return n >= 60 ? "font-semibold text-emerald-600" : n >= 45 ? "font-semibold text-amber-600" : "font-semibold text-rose-500";
      },
    },
    {
      field: "meClass",
      headerName: "ME",
      filterable: true,
      minWidth: 110,
      cellRenderer: ({ value }: { value?: MEClass }) => (value ? <MEBadge cls={value} /> : null),
    },
  ], []);

  // Drill-down
  const [drillRow, setDrillRow] = useState<EnrichedRow | null>(null);

  // Fetch all product mix data from the database
  const { data: rawData = [], isLoading: pmLoading } = useQuery({
    queryKey: ["product-mix"],
    queryFn: () => api.productMix.list(),
  });

  const hasFilters = applied.branch || applied.category || applied.item || applied.shift || applied.channel || applied.platform;

  function applyFilters() {
    setApplied({ branch: fBranch, category: fCategory, item: fItem, shift: fShift, channel: fChannel, platform: fPlatform });
    setPage(1);
  }

  function resetFilters() {
    setFBranch(""); setFDateFrom(""); setFDateTo(""); setFCategory("");
    setFItem(""); setFShift(""); setFChannel(""); setFPlatform("");
    setApplied({ branch:"", category:"", item:"", shift:"", channel:"", platform:"" });
    setPage(1);
  }

  function toggleSort(col: string) {
    if (sortCol === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortCol(col); setSortDir("desc"); }
    setPage(1);
  }

  // ── Filtered raw + enriched ──────────────────────────────────────────────────
  const enriched = useMemo<EnrichedRow[]>(() => {
    const raw = (rawData as RawProductRow[]).filter(r => {
      if (applied.branch   && r.branch   !== applied.branch)   return false;
      if (applied.category && r.category !== applied.category) return false;
      if (applied.item     && r.name     !== applied.item)     return false;
      if (applied.shift    && r.shift    !== applied.shift)    return false;
      if (applied.channel  && r.channel  !== applied.channel)  return false;
      if (applied.platform && r.platform !== applied.platform) return false;
      return true;
    });
    return enrichRows(raw);
  }, [applied, rawData]);

  // ── KPIs ────────────────────────────────────────────────────────────────────
  const kpis = useMemo(() => {
    if (!enriched.length) return null;
    const totalRevenue = enriched.reduce((s, r) => s + r.revenue, 0);
    const totalQty     = enriched.reduce((s, r) => s + r.qtySold, 0);
    const avgPrice     = totalRevenue / totalQty;
    const avgGM        = enriched.reduce((s, r) => s + r.grossMarginPct, 0) / enriched.length;
    const topQty       = [...enriched].sort((a, b) => b.qtySold - a.qtySold)[0];
    const topRev       = [...enriched].sort((a, b) => b.revenue - a.revenue)[0];
    const topCM        = [...enriched].sort((a, b) => b.totalCM - a.totalCM)[0];
    return { totalRevenue, totalQty, avgPrice, avgGM, topQty, topRev, topCM };
  }, [enriched]);

  // ── Chart data ───────────────────────────────────────────────────────────────
  const topSellingData = useMemo(() => {
    const map: Record<string, number> = {};
    enriched.forEach(r => { map[r.name] = (map[r.name] || 0) + r.qtySold; });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([name, qty]) => ({ name: name.length > 16 ? name.slice(0, 14) + "…" : name, qty }));
  }, [enriched]);

  const revByCategoryData = useMemo(() => {
    const map: Record<string, number> = {};
    enriched.forEach(r => { map[r.category] = (map[r.category] || 0) + r.revenue; });
    return Object.entries(map).sort((a, b) => b[1] - a[1])
      .map(([cat, rev]) => ({ cat, rev: parseFloat(rev.toFixed(3)) }));
  }, [enriched]);

  const pieMixData = useMemo(() => {
    const map: Record<string, number> = {};
    enriched.forEach(r => { map[r.category] = (map[r.category] || 0) + r.qtySold; });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [enriched]);

  const branchCompData = useMemo(() => {
    const map: Record<string, number> = {};
    enriched.forEach(r => { map[r.branch] = (map[r.branch] || 0) + r.revenue; });
    return Object.entries(map).sort((a, b) => b[1] - a[1])
      .map(([branch, revenue]) => ({ branch: branch.replace("Restaurant ", "R"), revenue: parseFloat(revenue.toFixed(3)) }));
  }, [enriched]);

  const channelCompData = useMemo(() => {
    const map: Record<string, number> = {};
    enriched.forEach(r => { map[r.channel] = (map[r.channel] || 0) + r.revenue; });
    return Object.entries(map).map(([channel, revenue]) => ({ channel, revenue: parseFloat(revenue.toFixed(3)) }));
  }, [enriched]);

  const cmChartData = useMemo(() => {
    const map: Record<string, number> = {};
    enriched.forEach(r => { map[r.name] = (map[r.name] || 0) + r.totalCM; });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([name, cm]) => ({ name: name.length > 16 ? name.slice(0, 14) + "…" : name, cm: parseFloat(cm.toFixed(3)) }));
  }, [enriched]);

  // ── Table ────────────────────────────────────────────────────────────────────
  const tableData = useMemo(() => {
    let rows = [...enriched];
    if (search) {
      const q = search.toLowerCase();
      rows = rows.filter(r =>
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.branch.toLowerCase().includes(q)
      );
    }
    rows.sort((a, b) => {
      const va = (a as any)[sortCol] ?? "";
      const vb = (b as any)[sortCol] ?? "";
      const cmp = typeof va === "string" ? va.localeCompare(vb) : (va as number) - (vb as number);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return rows;
  }, [enriched, search, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(tableData.length / PAGE_SIZE));
  const pageData   = tableData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // ── Product name list for dropdown ──────────────────────────────────────────
  const productNames = useMemo(() => {
    const names = new Set<string>();
    (rawData as RawProductRow[]).forEach(r => {
      if (!fBranch || r.branch === fBranch) names.add(r.name);
    });
    return [...names].sort();
  }, [fBranch]);

  // ─── ME Summary counts ──────────────────────────────────────────────────────
  const meCounts = useMemo(() => {
    const c: Record<MEClass, number> = { Star: 0, Puzzle: 0, "Plow Horse": 0, Dog: 0 };
    enriched.forEach(r => { c[r.meClass]++; });
    return c;
  }, [enriched]);

  // ─── Render ─────────────────────────────────────────────────────────────────
  if (pmLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground"/>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">

      {/* ── Header ── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Product Mix Analysis</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Menu engineering & product performance — Mohammed Noor Bukhari Restaurant Group</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="rounded-xl gap-1.5 text-xs">
            <FileText className="w-3.5 h-3.5"/> Export PDF
          </Button>
          <Button variant="outline" size="sm" className="rounded-xl gap-1.5 text-xs">
            <Download className="w-3.5 h-3.5"/> Export Excel
          </Button>
        </div>
      </div>

      {/* ── Filters ── */}
      <Card className="p-4 rounded-2xl border-border/50 bg-muted/20">
        <div className="flex items-center gap-2 mb-4">
          <Filter className="w-4 h-4 text-muted-foreground"/>
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Filters</span>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}
              className="h-6 px-2 text-xs ml-auto gap-1 text-muted-foreground hover:text-foreground">
              <X className="w-3 h-3"/> Reset
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Branch</label>
            <select value={fBranch} onChange={e => { setFBranch(e.target.value); setFItem(""); }}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
              <option value="">All Branches</option>
              {PM_BRANCHES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Date From</label>
            <input type="date" value={fDateFrom} onChange={e => setFDateFrom(e.target.value)}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"/>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Date To</label>
            <input type="date" value={fDateTo} onChange={e => setFDateTo(e.target.value)}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"/>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Category</label>
            <select value={fCategory} onChange={e => setFCategory(e.target.value)}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
              <option value="">All Categories</option>
              {MENU_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Menu Item</label>
            <SearchableSelect
              value={fItem}
              onValueChange={setFItem}
              options={[
                { value: "", label: "All Items" },
                ...productNames.map(name => ({ value: name, label: name })),
              ]}
              placeholder="All Items"
              searchPlaceholder="Search menu items…"
              className="h-10 rounded-xl text-left"
              aria-label="Menu Item"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Shift / Daypart</label>
            <select value={fShift} onChange={e => setFShift(e.target.value)}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
              <option value="">All Shifts</option>
              {SHIFTS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Sales Channel</label>
            <select value={fChannel} onChange={e => { setFChannel(e.target.value); if (e.target.value !== "Delivery") setFPlatform(""); }}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
              <option value="">All Channels</option>
              {SALES_CHANNELS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Delivery Platform</label>
            <select value={fPlatform} onChange={e => setFPlatform(e.target.value)}
              disabled={fChannel !== "" && fChannel !== "Delivery"}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-40">
              <option value="">All Platforms</option>
              {DELIVERY_PLATFORMS.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>

        <div className="flex gap-2 justify-end">
          <Button variant="outline" size="sm" onClick={resetFilters} className="rounded-xl text-xs">Reset</Button>
          <Button size="sm" onClick={applyFilters} className="rounded-xl text-xs">Apply Filters</Button>
        </div>
      </Card>

      {/* ── KPI Cards ── */}
      {kpis && (
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
          {/* Total Revenue */}
          <Card className="rounded-2xl border-border/50 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Total Revenue</p>
            <p className="text-lg font-bold text-indigo-600">{formatBHD(kpis.totalRevenue)}</p>
          </Card>
          {/* Total Qty */}
          <Card className="rounded-2xl border-border/50 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Qty Sold</p>
            <p className="text-lg font-bold">{kpis.totalQty.toLocaleString()}</p>
            <p className="text-[10px] text-muted-foreground">items</p>
          </Card>
          {/* Avg Selling Price */}
          <Card className="rounded-2xl border-border/50 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Avg Sell Price</p>
            <p className="text-lg font-bold">{formatBHD(kpis.avgPrice)}</p>
          </Card>
          {/* Highest Selling Product */}
          <Card className="rounded-2xl border-border/50 bg-amber-50 dark:bg-amber-900/20 border-amber-200 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-amber-600 mb-1">Top Seller</p>
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300 leading-tight">{kpis.topQty.name}</p>
            <p className="text-[10px] text-amber-600 mt-0.5">{kpis.topQty.qtySold.toLocaleString()} pcs</p>
          </Card>
          {/* Highest Revenue */}
          <Card className="rounded-2xl border-border/50 bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 mb-1">Top Revenue</p>
            <p className="text-sm font-bold text-indigo-800 dark:text-indigo-300 leading-tight">{kpis.topRev.name}</p>
            <p className="text-[10px] text-indigo-600 mt-0.5">{formatBHD(kpis.topRev.revenue)}</p>
          </Card>
          {/* Avg Gross Margin */}
          <Card className="rounded-2xl border-border/50 bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 mb-1">Avg Gross Margin</p>
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300">{pct(kpis.avgGM)}</p>
          </Card>
          {/* Highest CM */}
          <Card className="rounded-2xl border-border/50 bg-purple-50 dark:bg-purple-900/20 border-purple-200 p-4 col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-purple-600 mb-1">Top CM</p>
            <p className="text-sm font-bold text-purple-800 dark:text-purple-300 leading-tight">{kpis.topCM.name}</p>
            <p className="text-[10px] text-purple-600 mt-0.5">{formatBHD(kpis.topCM.totalCM)}</p>
          </Card>
        </div>
      )}

      {/* ── ME Classification Summary ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(Object.entries(ME_CONFIG) as [MEClass, typeof ME_CONFIG[MEClass]][]).map(([cls, cfg]) => (
          <Card key={cls} className={`rounded-2xl border p-4 ${cfg.bg} ${cfg.border}`}>
            <div className="flex items-center gap-2 mb-2">
              <span className={cfg.text}>{cfg.icon}</span>
              <p className={`text-[10px] font-bold uppercase tracking-widest ${cfg.text}`}>{cfg.label}</p>
            </div>
            <p className={`text-2xl font-bold ${cfg.text}`}>{meCounts[cls]}</p>
            <p className={`text-[10px] mt-1 ${cfg.text} opacity-80`}>{cfg.desc}</p>
          </Card>
        ))}
      </div>

      {/* ── Charts Row 1 ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Top Selling Products */}
        <Card className="rounded-2xl border-border/50 p-4 md:col-span-1">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-4">Top Selling Products</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={topSellingData} layout="vertical" margin={{ top:0, right:10, left:0, bottom:0 }} barSize={14}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
              <XAxis type="number" tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis dataKey="name" type="category" tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={80}/>
              <RechartsTooltip content={<QtyTooltip/>}/>
              <Bar dataKey="qty" name="Qty Sold" fill="#f59e0b" radius={[0,4,4,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Revenue by Category */}
        <Card className="rounded-2xl border-border/50 p-4 md:col-span-1">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-4">Revenue by Category</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={revByCategoryData} margin={{ top:0, right:10, left:0, bottom:30 }} barSize={20}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
              <XAxis dataKey="cat" angle={-30} tick={{ fontSize:10, textAnchor:"end" }} tickLine={false} axisLine={false}/>
              <YAxis tickFormatter={v => bhdShort(v)} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={60}/>
              <RechartsTooltip content={<BhdTooltip/>}/>
              {revByCategoryData.map((_, i) => null)}
              <Bar dataKey="rev" name="Revenue" radius={[4,4,0,0]}>
                {revByCategoryData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]}/>)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Product Mix Pie */}
        <Card className="rounded-2xl border-border/50 p-4 md:col-span-1">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-4">Product Mix (Qty %)</p>
          <ResponsiveContainer width="100%" height={180}>
            <PieChart>
              <Pie data={pieMixData} dataKey="value" nameKey="name" cx="50%" cy="50%"
                outerRadius={80} labelLine={false} label={PIE_LABEL}>
                {pieMixData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]}/>)}
              </Pie>
              <RechartsTooltip formatter={(v: any) => [`${v.toLocaleString()} pcs`]}/>
            </PieChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
            {pieMixData.map((d, i) => (
              <span key={d.name} className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <span className="w-2 h-2 rounded-full inline-block" style={{ background: CHART_COLORS[i % CHART_COLORS.length]}}/>
                {d.name}
              </span>
            ))}
          </div>
        </Card>
      </div>

      {/* ── Charts Row 2 ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Branch Comparison */}
        <Card className="rounded-2xl border-border/50 p-4">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-4">Branch Revenue Comparison</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={branchCompData} margin={{ top:0, right:10, left:0, bottom:0 }} barSize={20}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
              <XAxis dataKey="branch" tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis tickFormatter={v => bhdShort(v)} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={65}/>
              <RechartsTooltip content={<BhdTooltip/>}/>
              <Bar dataKey="revenue" name="Revenue" fill="#6366f1" radius={[4,4,0,0]}>
                {branchCompData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]}/>)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Sales Channel Comparison */}
        <Card className="rounded-2xl border-border/50 p-4">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-4">Sales Channel Revenue</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={channelCompData} margin={{ top:0, right:10, left:0, bottom:0 }} barSize={28}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5}/>
              <XAxis dataKey="channel" tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis tickFormatter={v => bhdShort(v)} tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={65}/>
              <RechartsTooltip content={<BhdTooltip/>}/>
              <Bar dataKey="revenue" name="Revenue" radius={[4,4,0,0]}>
                {channelCompData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]}/>)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Contribution Margin Chart */}
        <Card className="rounded-2xl border-border/50 p-4">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-4">Top Contribution Margin</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={cmChartData} layout="vertical" margin={{ top:0, right:10, left:0, bottom:0 }} barSize={14}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" strokeOpacity={0.5} horizontal={false}/>
              <XAxis type="number" tickFormatter={v => bhdShort(v)} tick={{ fontSize:10 }} tickLine={false} axisLine={false}/>
              <YAxis dataKey="name" type="category" tick={{ fontSize:10 }} tickLine={false} axisLine={false} width={80}/>
              <RechartsTooltip content={<BhdTooltip/>}/>
              <Bar dataKey="cm" name="Total CM" fill="#10b981" radius={[0,4,4,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {/* ── Product Mix Table ── */}
      <Card className="rounded-2xl border-border/50 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-border/50">
          <div>
            <p className="text-sm font-bold">Product Mix Table</p>
            <p className="text-xs text-muted-foreground">{tableData.length} items · Click a row to drill down</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={groupByCategory ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setGroupByCategory((v) => !v)}
            >
              {groupByCategory ? "Grouped by Category" : "Group by Category"}
            </Button>
            <div className="relative w-60">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground"/>
              <input
                value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search product, category, branch…"
                className="w-full rounded-xl border border-input bg-background pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"/>
            </div>
          </div>
        </div>
        <div className="p-4">
          <DataTable
            data={tableData}
            columns={productMixColumns}
            groupBy={groupByCategory ? "category" : undefined}
            groupByLabel="Category"
            groupAggregations={{ qtySold: "sum", revenue: "sum", totalCM: "sum", grossMarginPct: "avg" }}
            exportFilename="product_mix_analysis"
            emptyMessage="No products match the current filters."
            ariaLabel="Product mix table"
            onRowClicked={(row) => setDrillRow(row)}
            getRowId={(row) => String(row.id)}
          />
        </div>
      </Card>

      {/* ── Drill-down Dialog ── */}
      {drillRow && (
        <DrillDown row={drillRow} allRows={enriched} allRawData={rawData as RawProductRow[]} onClose={() => setDrillRow(null)}/>
      )}
    </div>
  );
}
