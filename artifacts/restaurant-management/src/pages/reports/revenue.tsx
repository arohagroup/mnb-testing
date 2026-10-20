import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip,
  ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell,
} from "recharts";
import { ArrowLeft, TrendingUp, TrendingDown, Clock, ShoppingBag, X, MapPin, ChevronDown } from "lucide-react";
import { useLocationContext } from "@/context/location-context";

function BhdIcon({ className }: { className?: string }) {
  return (
    <span className={`flex items-center justify-center font-black leading-none select-none text-[10px] ${className}`}
      style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      BD
    </span>
  );
}

// ─── Period definitions ────────────────────────────────────────────────────────
type Period = "today" | "yesterday" | "7days" | "monthly" | "yearly";

const QUICK_PERIODS: { key: Period; label: string }[] = [
  { key: "today",     label: "Today"      },
  { key: "yesterday", label: "Yesterday"  },
  { key: "7days",     label: "Last 7 Days"},
];

const PERIODS: { key: Period; label: string }[] = [
  ...QUICK_PERIODS,
  { key: "monthly", label: "Monthly" },
  { key: "yearly",  label: "Yearly"  },
];

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR - 3, CURRENT_YEAR - 2, CURRENT_YEAR - 1, CURRENT_YEAR];

// ─── Main chart data per period ────────────────────────────────────────────────
const CHART_DATA: Record<Period, { key: string; revenue: number }[]> = {
  today: [
    { key: "9am", revenue: 320 }, { key: "10am", revenue: 580 },
    { key: "11am", revenue: 820 }, { key: "12pm", revenue: 1450 },
    { key: "1pm",  revenue: 1820 }, { key: "2pm",  revenue: 1200 },
    { key: "3pm",  revenue: 640  }, { key: "4pm",  revenue: 480  },
    { key: "5pm",  revenue: 720  }, { key: "6pm",  revenue: 1380 },
    { key: "7pm",  revenue: 1950 }, { key: "8pm",  revenue: 1680 },
    { key: "9pm",  revenue: 1240 }, { key: "10pm", revenue: 620  },
  ],
  yesterday: [
    { key: "9am", revenue: 290 }, { key: "10am", revenue: 510 },
    { key: "11am", revenue: 760 }, { key: "12pm", revenue: 1320 },
    { key: "1pm",  revenue: 1640 }, { key: "2pm",  revenue: 1080 },
    { key: "3pm",  revenue: 580  }, { key: "4pm",  revenue: 440  },
    { key: "5pm",  revenue: 680  }, { key: "6pm",  revenue: 1260 },
    { key: "7pm",  revenue: 1780 }, { key: "8pm",  revenue: 1510 },
    { key: "9pm",  revenue: 1100 }, { key: "10pm", revenue: 540  },
  ],
  "7days": [
    { key: "Mon", revenue: 3200 }, { key: "Tue", revenue: 2800 },
    { key: "Wed", revenue: 4100 }, { key: "Thu", revenue: 3900 },
    { key: "Fri", revenue: 5200 }, { key: "Sat", revenue: 6800 },
    { key: "Sun", revenue: 4850 },
  ],
  monthly: [
    { key: "Week 1", revenue: 28400 }, { key: "Week 2", revenue: 31200 },
    { key: "Week 3", revenue: 29800 }, { key: "Week 4", revenue: 33900 },
  ],
  yearly: [
    { key: "Jan", revenue: 118000 }, { key: "Feb", revenue: 105000 },
    { key: "Mar", revenue: 124000 }, { key: "Apr", revenue: 131000 },
    { key: "May", revenue: 142000 }, { key: "Jun", revenue: 158000 },
    { key: "Jul", revenue: 165000 }, { key: "Aug", revenue: 162000 },
    { key: "Sep", revenue: 148000 }, { key: "Oct", revenue: 139000 },
    { key: "Nov", revenue: 152000 }, { key: "Dec", revenue: 178000 },
  ],
};

// ─── Per-month chart data (Week 1–4 breakdown) ────────────────────────────────
const MONTHLY_CHART_DATA: { key: string; revenue: number }[][] = [
  [{ key:"Week 1",revenue:26800 },{ key:"Week 2",revenue:29400 },{ key:"Week 3",revenue:27600 },{ key:"Week 4",revenue:34200 }], // Jan 118k
  [{ key:"Week 1",revenue:23400 },{ key:"Week 2",revenue:26800 },{ key:"Week 3",revenue:24600 },{ key:"Week 4",revenue:30200 }], // Feb 105k
  [{ key:"Week 1",revenue:28200 },{ key:"Week 2",revenue:31600 },{ key:"Week 3",revenue:29800 },{ key:"Week 4",revenue:34400 }], // Mar 124k
  [{ key:"Week 1",revenue:30200 },{ key:"Week 2",revenue:33400 },{ key:"Week 3",revenue:31800 },{ key:"Week 4",revenue:35600 }], // Apr 131k
  [{ key:"Week 1",revenue:33400 },{ key:"Week 2",revenue:36800 },{ key:"Week 3",revenue:34600 },{ key:"Week 4",revenue:37200 }], // May 142k
  [{ key:"Week 1",revenue:36800 },{ key:"Week 2",revenue:41200 },{ key:"Week 3",revenue:38400 },{ key:"Week 4",revenue:41600 }], // Jun 158k
  [{ key:"Week 1",revenue:38200 },{ key:"Week 2",revenue:43600 },{ key:"Week 3",revenue:40800 },{ key:"Week 4",revenue:42400 }], // Jul 165k
  [{ key:"Week 1",revenue:37600 },{ key:"Week 2",revenue:42800 },{ key:"Week 3",revenue:39400 },{ key:"Week 4",revenue:42200 }], // Aug 162k
  [{ key:"Week 1",revenue:34200 },{ key:"Week 2",revenue:38600 },{ key:"Week 3",revenue:35800 },{ key:"Week 4",revenue:39400 }], // Sep 148k
  [{ key:"Week 1",revenue:32000 },{ key:"Week 2",revenue:36200 },{ key:"Week 3",revenue:33600 },{ key:"Week 4",revenue:37200 }], // Oct 139k
  [{ key:"Week 1",revenue:35200 },{ key:"Week 2",revenue:39600 },{ key:"Week 3",revenue:37400 },{ key:"Week 4",revenue:39800 }], // Nov 152k
  [{ key:"Week 1",revenue:41200 },{ key:"Week 2",revenue:46800 },{ key:"Week 3",revenue:43600 },{ key:"Week 4",revenue:46400 }], // Dec 178k
];

const MONTHLY_TOTALS: { value: string; change: string; up: boolean; orders: string; peak: string }[] = [
  { value:"BHD 118,000", change:"+6.2% vs Dec",   up:true,  orders:"8,100",  peak:"Week 4" },
  { value:"BHD 105,000", change:"-11.0% vs Jan",  up:false, orders:"7,200",  peak:"Week 4" },
  { value:"BHD 124,000", change:"+18.1% vs Feb",  up:true,  orders:"8,500",  peak:"Week 4" },
  { value:"BHD 131,000", change:"+5.6% vs Mar",   up:true,  orders:"8,980",  peak:"Week 4" },
  { value:"BHD 142,000", change:"+8.4% vs Apr",   up:true,  orders:"9,720",  peak:"Week 4" },
  { value:"BHD 158,000", change:"+11.3% vs May",  up:true,  orders:"10,820", peak:"Week 2" },
  { value:"BHD 165,000", change:"+4.4% vs Jun",   up:true,  orders:"11,300", peak:"Week 2" },
  { value:"BHD 162,000", change:"-1.8% vs Jul",   up:false, orders:"11,100", peak:"Week 2" },
  { value:"BHD 148,000", change:"-8.6% vs Aug",   up:false, orders:"10,130", peak:"Week 4" },
  { value:"BHD 139,000", change:"-6.1% vs Sep",   up:false, orders:"9,520",  peak:"Week 4" },
  { value:"BHD 152,000", change:"+9.4% vs Oct",   up:true,  orders:"10,400", peak:"Week 4" },
  { value:"BHD 178,000", change:"+17.1% vs Nov",  up:true,  orders:"12,190", peak:"Week 2" },
];

// ─── Per-year chart data ───────────────────────────────────────────────────────
const YEARLY_CHART_DATA: Record<number, { key: string; revenue: number }[]> = {
  [CURRENT_YEAR]:     [{ key:"Jan",revenue:118000 },{ key:"Feb",revenue:105000 },{ key:"Mar",revenue:124000 },{ key:"Apr",revenue:131000 },{ key:"May",revenue:142000 },{ key:"Jun",revenue:158000 },{ key:"Jul",revenue:165000 },{ key:"Aug",revenue:162000 },{ key:"Sep",revenue:148000 },{ key:"Oct",revenue:139000 },{ key:"Nov",revenue:152000 },{ key:"Dec",revenue:178000 }],
  [CURRENT_YEAR - 1]: [{ key:"Jan",revenue:98000  },{ key:"Feb",revenue:88000  },{ key:"Mar",revenue:104000 },{ key:"Apr",revenue:110000 },{ key:"May",revenue:119000 },{ key:"Jun",revenue:132000 },{ key:"Jul",revenue:138000 },{ key:"Aug",revenue:136000 },{ key:"Sep",revenue:124000 },{ key:"Oct",revenue:116000 },{ key:"Nov",revenue:128000 },{ key:"Dec",revenue:149000 }],
  [CURRENT_YEAR - 2]: [{ key:"Jan",revenue:82000  },{ key:"Feb",revenue:74000  },{ key:"Mar",revenue:87000  },{ key:"Apr",revenue:92000  },{ key:"May",revenue:99000  },{ key:"Jun",revenue:110000 },{ key:"Jul",revenue:116000 },{ key:"Aug",revenue:113000 },{ key:"Sep",revenue:103000 },{ key:"Oct",revenue:97000  },{ key:"Nov",revenue:107000 },{ key:"Dec",revenue:124000 }],
  [CURRENT_YEAR - 3]: [{ key:"Jan",revenue:68000  },{ key:"Feb",revenue:61000  },{ key:"Mar",revenue:72000  },{ key:"Apr",revenue:76000  },{ key:"May",revenue:83000  },{ key:"Jun",revenue:92000  },{ key:"Jul",revenue:96000  },{ key:"Aug",revenue:94000  },{ key:"Sep",revenue:86000  },{ key:"Oct",revenue:80000  },{ key:"Nov",revenue:89000  },{ key:"Dec",revenue:103000 }],
};

const YEARLY_TOTALS: Record<number, { value: string; change: string; up: boolean; orders: string }> = {
  [CURRENT_YEAR]:     { value:"BHD 1,672,000", change:"+18.6% vs prev year", up:true,  orders:"114,460" },
  [CURRENT_YEAR - 1]: { value:"BHD 1,402,000", change:"+15.3% vs prev year", up:true,  orders:"95,980"  },
  [CURRENT_YEAR - 2]: { value:"BHD 1,165,000", change:"+11.8% vs prev year", up:true,  orders:"79,760"  },
  [CURRENT_YEAR - 3]: { value:"BHD 1,000,000", change:"Base year",            up:true,  orders:"68,500"  },
};

const PERIOD_TOTALS: Record<Period, { value: string; label: string; change: string; up: boolean }> = {
  today:     { value: "BHD 4,850",    label: "Today",       change: "+12.5% vs yesterday", up: true  },
  yesterday: { value: "BHD 4,310",    label: "Yesterday",   change: "-3.2% vs day before", up: false },
  "7days":   { value: "BHD 30,850",   label: "Last 7 Days", change: "+8.7% vs prev 7",     up: true  },
  monthly:   { value: "BHD 123,300",  label: "This Month",  change: "+14.2% vs last month", up: true  },
  yearly:    { value: "BHD 1,672,000",label: "This Year",   change: "+18.6% vs last year",  up: true  },
};

// ─── Location data per period ──────────────────────────────────────────────────
const locationNames = [
  "Hoora", "Muharraq", "Juffair", "Isa Town",
  "Zallaq", "Riffa", "Nuwaidrat", "Mohammed Noor Bukhari Restaurant",
];

type LocationPeriod = "today" | "yesterday" | "7days" | "monthly" | "yearly";

const locationChartData: Record<string, Record<LocationPeriod, { key: string; revenue: number }[]>> = {
  "Hoora": {
    today:     [{ key: "9am", revenue: 95 },{ key: "11am", revenue: 210 },{ key: "1pm", revenue: 420 },{ key: "3pm", revenue: 180 },{ key: "5pm", revenue: 230 },{ key: "7pm", revenue: 510 },{ key: "9pm", revenue: 310 }],
    yesterday: [{ key: "9am", revenue: 80 },{ key: "11am", revenue: 190 },{ key: "1pm", revenue: 390 },{ key: "3pm", revenue: 160 },{ key: "5pm", revenue: 210 },{ key: "7pm", revenue: 480 },{ key: "9pm", revenue: 280 }],
    "7days":   [{ key: "Mon", revenue: 980 },{ key: "Tue", revenue: 820 },{ key: "Wed", revenue: 1100 },{ key: "Thu", revenue: 1050 },{ key: "Fri", revenue: 1380 },{ key: "Sat", revenue: 1820 },{ key: "Sun", revenue: 1150 }],
    monthly:   [{ key: "Wk 1", revenue: 7200 },{ key: "Wk 2", revenue: 8100 },{ key: "Wk 3", revenue: 7600 },{ key: "Wk 4", revenue: 9200 }],
    yearly:    [{ key: "Jan", revenue: 28000 },{ key: "Feb", revenue: 24000 },{ key: "Mar", revenue: 30000 },{ key: "Apr", revenue: 32000 },{ key: "May", revenue: 35000 },{ key: "Jun", revenue: 38000 },{ key: "Jul", revenue: 40000 },{ key: "Aug", revenue: 39000 },{ key: "Sep", revenue: 36000 },{ key: "Oct", revenue: 33000 },{ key: "Nov", revenue: 37000 },{ key: "Dec", revenue: 42000 }],
  },
  "Muharraq": {
    today:     [{ key: "9am", revenue: 72 },{ key: "11am", revenue: 188 },{ key: "1pm", revenue: 380 },{ key: "3pm", revenue: 152 },{ key: "5pm", revenue: 200 },{ key: "7pm", revenue: 460 },{ key: "9pm", revenue: 275 }],
    yesterday: [{ key: "9am", revenue: 65 },{ key: "11am", revenue: 170 },{ key: "1pm", revenue: 355 },{ key: "3pm", revenue: 135 },{ key: "5pm", revenue: 185 },{ key: "7pm", revenue: 430 },{ key: "9pm", revenue: 250 }],
    "7days":   [{ key: "Mon", revenue: 860 },{ key: "Tue", revenue: 730 },{ key: "Wed", revenue: 980 },{ key: "Thu", revenue: 920 },{ key: "Fri", revenue: 1240 },{ key: "Sat", revenue: 1620 },{ key: "Sun", revenue: 1040 }],
    monthly:   [{ key: "Wk 1", revenue: 6400 },{ key: "Wk 2", revenue: 7200 },{ key: "Wk 3", revenue: 6800 },{ key: "Wk 4", revenue: 8200 }],
    yearly:    [{ key: "Jan", revenue: 24000 },{ key: "Feb", revenue: 21000 },{ key: "Mar", revenue: 26500 },{ key: "Apr", revenue: 28000 },{ key: "May", revenue: 31000 },{ key: "Jun", revenue: 34000 },{ key: "Jul", revenue: 36000 },{ key: "Aug", revenue: 35000 },{ key: "Sep", revenue: 32000 },{ key: "Oct", revenue: 29500 },{ key: "Nov", revenue: 33000 },{ key: "Dec", revenue: 37500 }],
  },
};

const getLocationChart = (name: string, period: LocationPeriod) => locationChartData[name]?.[period] ?? [];

const locationTotals: Record<LocationPeriod, number[]> = {
  today:     [955, 843, 784, 708, 642, 581, 520, 380],
  yesterday: [865, 762, 710, 640, 580, 524, 470, 343],
  "7days":   [7300, 6390, 5980, 5410, 4910, 4440, 3980, 2900],
  monthly:   [32100, 28600, 26800, 24300, 22100, 19900, 17800, 13000],
  yearly:    [386400, 343300, 321500, 291600, 265200, 238800, 213800, 156000],
};

const locationChanges = ["+12.4%", "+9.8%", "+8.1%", "+6.7%", "+5.2%", "+3.9%", "+2.1%", "-1.4%"];

const PIE_COLORS = ["#6366f1", "#8b5cf6", "#a78bfa", "#c4b5fd", "#ddd6fe", "#ede9fe"];
const revenueByCategory = [
  { name: "Main Course", value: 38 }, { name: "Seafood", value: 22 },
  { name: "Beverages", value: 16 },   { name: "Starters", value: 12 },
  { name: "Desserts", value: 7 },     { name: "Other", value: 5 },
];

// Remove sample report values; the report only shows transactions returned by
// its live data source.
for (const period of PERIODS) {
  CHART_DATA[period.key].length = 0;
  PERIOD_TOTALS[period.key].value = "—";
  PERIOD_TOTALS[period.key].change = "";
  PERIOD_TOTALS[period.key].up = false;
}
for (const data of MONTHLY_CHART_DATA) data.length = 0;
for (const total of MONTHLY_TOTALS) Object.assign(total, { value: "—", change: "", up: false, orders: "—", peak: "—" });
for (const data of Object.values(YEARLY_CHART_DATA)) data.length = 0;
for (const total of Object.values(YEARLY_TOTALS)) Object.assign(total, { value: "—", change: "", up: false, orders: "—" });
locationNames.length = 0;
for (const periodData of Object.values(locationChartData)) {
  for (const data of Object.values(periodData)) data.length = 0;
}
for (const totals of Object.values(locationTotals)) totals.length = 0;
locationChanges.length = 0;
revenueByCategory.length = 0;

// ─── Tooltip ───────────────────────────────────────────────────────────────────
function ChartTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border shadow-lg rounded-xl p-3">
      <p className="text-xs text-muted-foreground mb-1">{payload[0].payload.key}</p>
      <p className="text-base font-bold text-foreground">BHD {payload[0].value?.toLocaleString()}</p>
    </div>
  );
}

// ─── Location Drill-down Modal ─────────────────────────────────────────────────
function LocationModal({ name, onClose }: { name: string; onClose: () => void }) {
  const [period, setPeriod] = useState<LocationPeriod>("today");
  const idx = locationNames.indexOf(name);
  const chartData = getLocationChart(name, period);
  const total = locationTotals[period][Math.max(0, idx)] ?? 0;
  const change = locationChanges[Math.max(0, idx)] ?? "";
  const up = change !== "" && !change.startsWith("-");

  const periodKpis: Record<LocationPeriod, { avg: string; peak: string; orders: string }> = {
    today:     { avg: "—", peak: "—", orders: "—" },
    yesterday: { avg: "—", peak: "—", orders: "—" },
    "7days":   { avg: "—", peak: "—", orders: "—" },
    monthly:   { avg: "—", peak: "—", orders: "—" },
    yearly:    { avg: "—", peak: "—", orders: "—" },
  };
  const kpi = periodKpis[period];

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-[680px] p-0 overflow-hidden border-border bg-card rounded-2xl">
        <DialogHeader className="p-6 pb-4 border-b border-border/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center">
                <MapPin className="w-5 h-5 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold">{name}</DialogTitle>
                <p className="text-sm text-muted-foreground mt-0.5">Revenue drill-down by period</p>
              </div>
            </div>
          </div>

          {/* Period tabs */}
          <div className="flex gap-1.5 mt-4 flex-wrap">
            {PERIODS.map(p => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                  period === p.key
                    ? "bg-primary text-white shadow-md shadow-primary/25"
                    : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </DialogHeader>

        <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
          {/* Total + change */}
          <div className="flex items-center justify-between p-4 rounded-2xl bg-gradient-to-br from-primary/10 to-violet-500/5 border border-primary/20">
            <div>
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider mb-1">
                {PERIODS.find(p => p.key === period)?.label} Revenue
              </p>
              <p className="text-3xl font-black text-foreground">BHD {total.toLocaleString()}</p>
            </div>
            <div className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-sm ${
              up ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-500"
            }`}>
              {up ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
              {change}
            </div>
          </div>

          {/* 3 mini KPIs */}
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: "Avg Order Value", value: kpi.avg, icon: BhdIcon },
              { label: "Peak Period",     value: kpi.peak, icon: Clock      },
              { label: "Orders",          value: kpi.orders, icon: ShoppingBag },
            ].map(k => (
              <div key={k.label} className="rounded-xl border border-border/50 p-3.5 bg-card">
                <div className="flex items-center gap-2 mb-2">
                  <k.icon className="w-3.5 h-3.5 text-primary" />
                  <span className="text-[11px] text-muted-foreground font-medium">{k.label}</span>
                </div>
                <p className="text-lg font-bold text-foreground">{k.value}</p>
              </div>
            ))}
          </div>

          {/* Chart */}
          <div>
            <p className="text-sm font-semibold text-foreground mb-3">Revenue Trend</p>
            <div className="h-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="locGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                  <XAxis dataKey="key" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} dy={6} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  <RechartsTooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="revenue" stroke="#6366f1" strokeWidth={2.5} fill="url(#locGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function RevenueReport() {
  const [, setLocation] = useLocation();
  const [period, setPeriod] = useState<Period>("today");
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState(CURRENT_YEAR);
  const [monthOpen, setMonthOpen] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);

  const { selectedLocation: globalLocation } = useLocationContext();
  const isSingleLocation = globalLocation !== "all";

  // Live 7-day revenue trend from DB
  const { data: revTrendRaw = [] } = useQuery({
    queryKey: ["revenueTrend"],
    queryFn: () => api.operations.revenueTrend(),
  });
  const liveSevenDays: { key: string; revenue: number }[] = revTrendRaw.map((d: any) => ({
    key: d.dayOfWeek?.substring(0, 3) ?? d.date?.substring(5),
    revenue: Math.round(Number(d.revenue)),
  }));

  // Derive chart data — single location vs combined
  const chartData = (() => {
    if (isSingleLocation) {
      return getLocationChart(globalLocation, period === "monthly" ? "monthly" : period === "yearly" ? "yearly" : period as LocationPeriod);
    }
    return period === "monthly" ? MONTHLY_CHART_DATA[selectedMonth]
         : period === "yearly"  ? (YEARLY_CHART_DATA[selectedYear] ?? CHART_DATA.yearly)
         : period === "7days" && liveSevenDays.length > 0 ? liveSevenDays
         : CHART_DATA[period];
  })();

  const periodTotal = PERIOD_TOTALS[period];

  const chartRevenue = chartData.reduce((sum, row) => sum + row.revenue, 0);
  const activeTotal = chartData.length ? `BHD ${chartRevenue.toLocaleString()}` : "—";
  const activeChange = "";
  const activeUp = false;
  const activeOrders = "—";
  const activePeak = "—";

  // Location bar list — revenues change by period
  const locRevenues = locationTotals[period as LocationPeriod];
  const maxLoc = Math.max(...locRevenues, 1);
  const sortedLocations = locationNames
    .map((name, i) => ({ name, revenue: locRevenues[i], change: locationChanges[i] }))
    .sort((a, b) => b.revenue - a.revenue);

  const kpis = [
    { label: "Total Revenue",   value: activeTotal,  icon: BhdIcon,    change: activeChange, up: activeUp   },
    { label: "Avg Order Value", value: "—",           icon: BhdIcon,    change: "",           up: false      },
    { label: "Peak Period",     value: activePeak,   icon: Clock,      change: "",            up: true       },
    { label: "Orders",          value: activeOrders, icon: ShoppingBag,change: "",            up: false      },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 md:space-y-8 animate-in fade-in duration-400 pb-20">

      {/* Header + Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/dashboard")} className="rounded-xl hover:bg-muted shrink-0" data-testid="button-back">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Revenue Analytics</h1>
            <p className="text-muted-foreground text-sm mt-0.5">
              {isSingleLocation ? `${globalLocation} · filtered by period` : "All 8 locations · filtered by period"}
            </p>
          </div>
        </div>

        {/* Period Pills + Dropdowns */}
        <div className="flex gap-1.5 sm:ml-auto flex-wrap items-center">
          {/* Quick period pills */}
          {QUICK_PERIODS.map(p => (
            <button
              key={p.key}
              data-testid={`filter-${p.key}`}
              onClick={() => setPeriod(p.key)}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-all ${
                period === p.key
                  ? "bg-primary text-white shadow-md shadow-primary/25 scale-[1.03]"
                  : "bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}

          {/* Month dropdown */}
          <div className="relative">
            <button
              onClick={() => { setMonthOpen(o => !o); setYearOpen(false); setPeriod("monthly"); }}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold transition-all ${
                period === "monthly"
                  ? "bg-primary text-white shadow-md shadow-primary/25 scale-[1.03]"
                  : "bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              }`}
            >
              {MONTHS[selectedMonth]}
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {monthOpen && (
              <div className="absolute top-full mt-1.5 right-0 z-50 bg-card border border-border rounded-2xl shadow-xl p-1.5 grid grid-cols-3 gap-0.5 min-w-[160px]">
                {MONTHS.map((m, i) => (
                  <button
                    key={m}
                    onClick={() => { setSelectedMonth(i); setMonthOpen(false); setPeriod("monthly"); }}
                    className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      selectedMonth === i && period === "monthly"
                        ? "bg-primary text-white"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Year dropdown */}
          <div className="relative">
            <button
              onClick={() => { setYearOpen(o => !o); setMonthOpen(false); setPeriod("yearly"); }}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold transition-all ${
                period === "yearly"
                  ? "bg-primary text-white shadow-md shadow-primary/25 scale-[1.03]"
                  : "bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              }`}
            >
              {selectedYear}
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {yearOpen && (
              <div className="absolute top-full mt-1.5 right-0 z-50 bg-card border border-border rounded-2xl shadow-xl p-1.5 flex flex-col gap-0.5 min-w-[100px]">
                {YEARS.map(y => (
                  <button
                    key={y}
                    onClick={() => { setSelectedYear(y); setYearOpen(false); setPeriod("yearly"); }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all text-left ${
                      selectedYear === y && period === "yearly"
                        ? "bg-primary text-white"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {y}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="rounded-2xl border-border/50 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-muted-foreground font-medium">{kpi.label}</span>
              <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <kpi.icon className="w-4 h-4 text-primary" />
              </div>
            </div>
            <div className="text-2xl font-bold text-foreground">{kpi.value}</div>
            {kpi.change && (
              <div className={`text-xs mt-1 font-medium flex items-center gap-1 ${kpi.up ? "text-emerald-600" : "text-red-500"}`}>
                {kpi.up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {kpi.change}
              </div>
            )}
          </Card>
        ))}
      </div>

      {/* Revenue Chart */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="p-6 pb-2 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-lg">Revenue — {periodTotal.label}</h3>
            <p className="text-sm text-muted-foreground">All 8 branches combined</p>
          </div>
           {periodTotal.change && (
             <div className={`flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-full ${periodTotal.up ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-500"}`}>
               {periodTotal.up ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
               {periodTotal.change}
             </div>
           )}
        </div>
        <div className="h-[260px] px-2 pb-2">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No revenue data for this period</div>
          ) : <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 20, right: 20, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="mainGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
              <XAxis dataKey="key" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} dy={8} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickFormatter={v => v >= 1000 ? `${(v/1000).toFixed(0)}k` : String(v)} />
              <RechartsTooltip content={<ChartTooltip />} />
              <Area key={period} type="monotone" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={2.5} fill="url(#mainGrad)" animationDuration={700} />
            </AreaChart>
          </ResponsiveContainer>}
        </div>
      </Card>

      {/* Category Pie (smaller, static) + Location List */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-2 rounded-2xl border-border/50 shadow-sm p-6">
          <div className="mb-4">
            <h3 className="font-semibold text-lg">Revenue by Category</h3>
            <p className="text-sm text-muted-foreground">Share of total revenue</p>
          </div>
          <div className="h-[180px]">
            {revenueByCategory.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No category data yet</div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={revenueByCategory} dataKey="value" cx="50%" cy="50%" innerRadius={50} outerRadius={78} paddingAngle={3}>
                  {revenueByCategory.map((_, i) => <Cell key={i} fill={PIE_COLORS[i]} />)}
                </Pie>
                <RechartsTooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <div className="bg-card border border-border shadow-lg rounded-xl p-3">
                        <p className="text-sm font-medium">{payload[0].name}</p>
                        <p className="text-base font-bold text-primary">{payload[0].value}%</p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            )}
          </div>
          <div className="mt-2 space-y-1.5">
            {revenueByCategory.map((cat, i) => (
              <div key={cat.name} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[i] }} />
                  <span className="text-xs text-muted-foreground">{cat.name}</span>
                </div>
                <span className="text-xs font-semibold text-foreground">{cat.value}%</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Revenue by Location — clickable */}
        <Card className="lg:col-span-3 rounded-2xl border-border/50 shadow-sm p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-lg">Revenue by Location</h3>
              <p className="text-sm text-muted-foreground">
                {periodTotal.label} · click any branch for drill-down
              </p>
            </div>
            <Badge variant="secondary" className="rounded-full border-0 bg-primary/10 text-primary text-[11px] px-2.5 py-1">
              {sortedLocations.length} locations with data
            </Badge>
          </div>
          <div className="space-y-3">
            {sortedLocations.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No location data yet</p>}
            {sortedLocations.map((item, i) => {
              const pct = (item.revenue / maxLoc) * 100;
              const up = !item.change.startsWith("-");
              return (
                <button
                  key={item.name}
                  data-testid={`location-row-${i}`}
                  onClick={() => setSelectedLocation(item.name)}
                  className="w-full text-left group rounded-xl px-2 py-1.5 hover:bg-muted/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground w-4 font-mono">{i + 1}</span>
                      {i === 0 && <span className="text-[10px] font-semibold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded-full">Top</span>}
                      <span className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-[11px] font-semibold ${up ? "text-emerald-600" : "text-red-500"}`}>{item.change}</span>
                      <span className="text-sm font-semibold text-foreground tabular-nums">
                        BHD {item.revenue.toLocaleString()}
                      </span>
                      <span className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity text-xs">→</span>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${pct}%`,
                        background: i === 0
                          ? "linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary)/0.7))"
                          : "hsl(var(--primary)/0.3)",
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Location Drill-down Modal */}
      {selectedLocation && (
        <LocationModal name={selectedLocation} onClose={() => setSelectedLocation(null)} />
      )}
    </div>
  );
}
