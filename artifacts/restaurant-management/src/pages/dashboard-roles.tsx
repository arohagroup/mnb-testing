import { CashAlerts } from "@/components/finance/cash-reconciliation";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  ChefHat,
  ClipboardList,
  HeartHandshake,
  Package,
  ShoppingBag,
  Shield,
  Settings,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useStaffAuth, type PermissionKey } from "@/context/auth-context";
import { LOCATION_NAMES, useLocationContext } from "@/context/location-context";

type OperationsStats = {
  revenue?: number;
  totalOrders?: number;
  activeTables?: number;
  occupiedTables?: number;
  availableTables?: number;
  inventoryAlerts?: number;
};

type TrendPoint = {
  name: string;
  revenue: number;
};

type ModuleCard = {
  key: string;
  permission: PermissionKey;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  metric?: string;
  metricLabel?: string;
};

type Kpi = {
  title: string;
  value: string;
  sub?: string;
  icon: LucideIcon;
  tone: string;
};

const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatBhd(value: number) {
  return `BHD ${value.toLocaleString("en-US", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })}`;
}

function mergeOperationStats(stats: OperationsStats[]) {
  return stats.reduce<Required<OperationsStats>>(
    (total, item) => ({
      revenue: total.revenue + Number(item.revenue ?? 0),
      totalOrders: total.totalOrders + Number(item.totalOrders ?? 0),
      activeTables: total.activeTables + Number(item.activeTables ?? 0),
      occupiedTables: total.occupiedTables + Number(item.occupiedTables ?? 0),
      availableTables: total.availableTables + Number(item.availableTables ?? 0),
      inventoryAlerts: total.inventoryAlerts + Number(item.inventoryAlerts ?? 0),
    }),
    {
      revenue: 0,
      totalOrders: 0,
      activeTables: 0,
      occupiedTables: 0,
      availableTables: 0,
      inventoryAlerts: 0,
    },
  );
}

function mergeRevenueTrends(trends: Array<Array<{ name?: string; revenue?: number }>>) {
  const totals = new Map<string, number>();
  for (const trend of trends) {
    for (const point of trend) {
      if (!point.name) continue;
      totals.set(point.name, (totals.get(point.name) ?? 0) + Number(point.revenue ?? 0));
    }
  }

  return DAY_ORDER.map((name) => ({
    name,
    revenue: totals.get(name) ?? 0,
  }));
}

function getScopeLocations(
  staff: { branch: string; outlets: string[] },
  selectedLocation: string,
  isGlobalStaff: boolean,
) {
  if (isGlobalStaff) {
    return selectedLocation === "all" ? ["all"] : [selectedLocation];
  }

  const assignedLocations = staff.outlets.filter(Boolean);
  return selectedLocation !== "all" && assignedLocations.includes(selectedLocation)
    ? [selectedLocation]
    : assignedLocations;
}

export default function RoleDashboards() {
  const [, setLocation] = useLocation();
  const { staff, can, canPath } = useStaffAuth();
  const { selectedLocation } = useLocationContext();

  const isGlobalStaff = Boolean(
    staff && (staff.branch === "All Branches" || staff.outlets.length === LOCATION_NAMES.length),
  );
  const scopedLocations = useMemo(() => {
    if (!staff) return [];
    return getScopeLocations(staff, selectedLocation, isGlobalStaff);
  }, [isGlobalStaff, selectedLocation, staff]);

  const scopeLabel = selectedLocation !== "all" && scopedLocations[0] === selectedLocation
    ? selectedLocation
    : isGlobalStaff
      ? "All locations"
      : `${scopedLocations.length} assigned location${scopedLocations.length === 1 ? "" : "s"}`;

  const canViewOperations = can("pos") || can("menu");
  const canViewInventory = can("inventory");
  const canViewFinance = can("finance");
  const canViewHr = can("hr");
  const canViewProcurement = can("procurement");

  const operationsQuery = useQuery({
    queryKey: ["staff-dashboard-operations", staff?.id, scopedLocations],
    queryFn: async () =>
      mergeOperationStats(
        await Promise.all(scopedLocations.map((location) => api.operations.stats(location))),
      ),
    enabled: Boolean(staff) && canViewOperations && scopedLocations.length > 0,
    refetchInterval: 30_000,
  });
  const revenueTrendQuery = useQuery({
    queryKey: ["staff-dashboard-revenue-trend", staff?.id, scopedLocations],
    queryFn: async () =>
      mergeRevenueTrends(
        await Promise.all(scopedLocations.map((location) => api.operations.revenueTrend(location))),
      ),
    enabled: Boolean(staff) && canViewOperations && scopedLocations.length > 0,
  });
  const inventoryQuery = useQuery({
    queryKey: ["staff-dashboard-inventory", staff?.id, scopedLocations],
    queryFn: async () =>
      (
        await Promise.all(scopedLocations.map((location) => api.operations.inventory(location)))
      ).flat(),
    enabled: Boolean(staff) && canViewInventory && scopedLocations.length > 0,
  });
  const expensesSummaryQuery = useQuery({
    queryKey: ["staff-dashboard-expense-summary", staff?.id, scopedLocations],
    queryFn: () => api.expenses.summary(scopedLocations),
    enabled: Boolean(staff) && canViewFinance && scopedLocations.length > 0,
  });
  const employeesQuery = useQuery({
    queryKey: ["staff-dashboard-employees", staff?.id],
    queryFn: api.employees.list,
    enabled: Boolean(staff) && canViewHr,
  });
  const purchaseOrdersQuery = useQuery({
    queryKey: ["staff-dashboard-purchase-orders", staff?.id],
    queryFn: api.purchaseOrders.list,
    enabled: Boolean(staff) && canViewProcurement,
  });
  const vendorsQuery = useQuery({
    queryKey: ["staff-dashboard-vendors", staff?.id],
    queryFn: api.vendors.list,
    enabled: Boolean(staff) && canViewProcurement,
  });

  const stats = operationsQuery.data ?? mergeOperationStats([]);
  const revenueTrend = revenueTrendQuery.data ?? [];
  const inventoryItems = inventoryQuery.data ?? [];
  const totalExpenses = Number(expensesSummaryQuery.data?.total ?? 0);
  const activeEmployees = (employeesQuery.data ?? []).filter(
    (employee) => employee.status === "Active",
  );
  const openPurchaseOrders = (purchaseOrdersQuery.data ?? []).filter(
    (order) => !["Received", "Cancelled", "Closed"].includes(order.status),
  );
  const criticalInventory = inventoryItems.filter((item) => item.status === "Critical");

  const kpis = useMemo<Kpi[]>(() => {
    const available: Kpi[] = [];
    if (canViewOperations) {
      available.push(
        {
          title: "Today's Revenue",
          value: operationsQuery.isPending ? "…" : formatBhd(stats.revenue),
          sub: "Completed sales, including VAT · before credits",
          icon: Wallet,
          tone: "text-emerald-500",
        },
        {
          title: "Today's Orders",
          value: operationsQuery.isPending ? "…" : String(stats.totalOrders),
          sub: "Within assigned scope",
          icon: ShoppingBag,
          tone: "text-blue-500",
        },
        {
          title: "Active Tables",
          value: operationsQuery.isPending ? "…" : String(stats.activeTables),
          sub: `${stats.occupiedTables} occupied`,
          icon: Building2,
          tone: "text-indigo-500",
        },
      );
    }
    if (canViewInventory) {
      available.push({
        title: "Inventory Alerts",
        value: inventoryQuery.isPending ? "…" : String(stats.inventoryAlerts),
        sub: criticalInventory.length ? `${criticalInventory.length} critical` : "No critical items",
        icon: AlertTriangle,
        tone: "text-amber-500",
      });
    }
    if (canViewFinance) {
      available.push({
        title: "Recorded Expenses",
        value: expensesSummaryQuery.isPending
          ? "…"
          : expensesSummaryQuery.isError
            ? "Unavailable"
            : formatBhd(totalExpenses),
        sub: expensesSummaryQuery.isError ? "Could not load finance data" : "Finance records",
        icon: Wallet,
        tone: "text-rose-500",
      });
    }
    if (canViewHr) {
      available.push({
        title: "Active Staff",
        value: employeesQuery.isPending ? "…" : String(activeEmployees.length),
        sub: "HR records",
        icon: Users,
        tone: "text-violet-500",
      });
    }
    if (canViewProcurement) {
      available.push({
        title: "Open Purchase Orders",
        value: purchaseOrdersQuery.isPending ? "…" : String(openPurchaseOrders.length),
        sub: vendorsQuery.isPending
          ? "Supplier activity"
          : `${vendorsQuery.data?.filter((vendor) => vendor.status === "Active").length ?? 0} active vendors`,
        icon: ClipboardList,
        tone: "text-cyan-500",
      });
    }

    if (available.length < 4) {
      available.push(
        {
          title: "Assigned Locations",
          value: isGlobalStaff ? String(LOCATION_NAMES.length) : String(scopedLocations.length),
          sub: isGlobalStaff ? "Organization-wide access" : "Your outlet scope",
          icon: Building2,
          tone: "text-fuchsia-500",
        },
        {
          title: "Available Modules",
          value: "…",
          sub: "Access profile",
          icon: BarChart3,
          tone: "text-slate-500",
        },
      );
    }

    return available.slice(0, 4);
  }, [
    activeEmployees.length,
    canViewFinance,
    canViewHr,
    canViewInventory,
    canViewOperations,
    canViewProcurement,
    criticalInventory.length,
    expensesSummaryQuery.isError,
    employeesQuery.isPending,
    expensesSummaryQuery.isPending,
    inventoryQuery.isPending,
    isGlobalStaff,
    operationsQuery.isPending,
    openPurchaseOrders.length,
    purchaseOrdersQuery.isPending,
    scopedLocations.length,
    stats.activeTables,
    stats.inventoryAlerts,
    stats.occupiedTables,
    stats.revenue,
    stats.totalOrders,
    totalExpenses,
    vendorsQuery.data,
    vendorsQuery.isPending,
  ]);

  const modules = useMemo<ModuleCard[]>(() => {
    const available: ModuleCard[] = [];

    if (canViewOperations) {
      available.push({
        key: "operations",
        permission: "pos",
        title: "Restaurant Operations",
        description: "Orders, tables, and service activity within your assigned outlet scope.",
        href: "/pos-terminal",
        icon: ShoppingBag,
        metric: operationsQuery.isPending ? "…" : String(stats.totalOrders),
        metricLabel: "orders today",
      });
    }
    if (canViewInventory) {
      available.push({
        key: "inventory",
        permission: "inventory",
        title: "Inventory & Warehouse",
        description: "Stock levels and alerts for the outlets assigned to you.",
        href: "/inventory",
        icon: Package,
        metric: inventoryQuery.isPending ? "…" : String(stats.inventoryAlerts),
        metricLabel: "stock alerts",
      });
      available.push({
        key: "production",
        permission: "inventory",
        title: "Production",
        description: "Production entries and preparation workflows available to your role.",
        href: "/production/entries",
        icon: ChefHat,
      });
    }
    if (canViewProcurement) {
      available.push({
        key: "procurement",
        permission: "procurement",
        title: "Procurement",
        description: "Purchase orders and supplier activity available to your role.",
        href: "/procurement/purchase-requests",
        icon: ClipboardList,
        metric: purchaseOrdersQuery.isPending ? "…" : String(openPurchaseOrders.length),
        metricLabel: "open purchase orders",
      });
    }
    if (canViewFinance) {
      available.push({
        key: "finance",
        permission: "finance",
        title: "Finance",
        description: "Financial records and reporting available to your role.",
        href: "/finance/chart-of-accounts",
        icon: Wallet,
        metric: expensesSummaryQuery.isPending ? "…" : formatBhd(totalExpenses),
        metricLabel: "recorded expenses",
      });
    }
    if (canViewHr) {
      available.push({
        key: "people",
        permission: "hr",
        title: "People & HR",
        description: "Team information and staff workflows for your assigned outlet scope.",
        href: "/hr/attendance",
        icon: Users,
        metric: employeesQuery.isPending ? "…" : String(activeEmployees.length),
        metricLabel: "active staff",
      });
    }
    if (can("crm")) {
      available.push({
        key: "crm",
        permission: "crm",
        title: "Customers & Loyalty",
        description: "Customer relationships and loyalty activity available to your role.",
        href: "/crm/loyalty",
        icon: HeartHandshake,
      });
    }
    if (can("delivery")) {
      available.push({
        key: "delivery",
        permission: "delivery",
        title: "Delivery",
        description: "Delivery orders and platform tools available to your role.",
        href: "/delivery/orders",
        icon: Truck,
      });
    }
    if (can("reports")) {
      available.push({
        key: "reports",
        permission: "reports",
        title: "Reports",
        description: "Operational reports available to your role and outlet scope.",
        href: "/reports/revenue",
        icon: BarChart3,
      });
    }
    if (can("analytics")) {
      available.push({
        key: "analytics",
        permission: "analytics",
        title: "Analytics",
        description: "Performance analysis available to your role.",
        href: "/analytics/executive-reports",
        icon: TrendingUp,
      });
    }
    if (can("admin")) {
      available.push({
        key: "admin",
        permission: "admin",
        title: "Administration",
        description: "Approvals and administration tools available to your role.",
        href: "/admin/approvals",
        icon: Shield,
      });
    }
    if (can("settings")) {
      available.push({
        key: "settings",
        permission: "settings",
        title: "Settings",
        description: "Restaurant and company settings available to your role.",
        href: "/settings/company-branches",
        icon: Settings,
      });
    }
    if (can("menu") && !can("pos")) {
      available.push({
        key: "menu",
        permission: "menu",
        title: "Menu Management",
        description: "Menu items and categories available to your role.",
        href: "/pos",
        icon: ChefHat,
      });
    }

    return available;
  }, [
    activeEmployees.length,
    can,
    canViewFinance,
    canViewHr,
    canViewInventory,
    canViewOperations,
    canViewProcurement,
    employeesQuery.isPending,
    expensesSummaryQuery.isPending,
    inventoryQuery.isPending,
    openPurchaseOrders.length,
    operationsQuery.isPending,
    purchaseOrdersQuery.isPending,
    stats.inventoryAlerts,
    stats.totalOrders,
    totalExpenses,
  ]);

  if (!staff) return null;

  return (
    <main className="p-4 pb-20 md:p-8">
      <div className="mx-auto max-w-[1400px] space-y-6 animate-in fade-in duration-400">
        <header className="flex flex-col items-start justify-between gap-4 border-b border-border/50 pb-6 md:flex-row md:items-center">
          <div>
            <p className="text-sm font-medium text-primary">Personalized workspace</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">My Dashboard</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              A focused view of the restaurant modules and outlets assigned to you.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="rounded-full px-3 py-1.5">
              {staff.role}
            </Badge>
            <Badge variant="outline" className="rounded-full px-3 py-1.5">
              {scopeLabel}
            </Badge>
          </div>
        </header>

        {canViewFinance && canPath?.("/finance/cash-bank-ledger") && <CashAlerts scope={scopedLocations}/>}
        <section aria-label="Dashboard summary" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {kpis.map((kpi) => (
            <KpiCard key={kpi.title} {...kpi} />
          ))}
        </section>

        {canViewOperations ? (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className="overflow-hidden rounded-2xl border-border/50 shadow-sm lg:col-span-2">
              <div className="p-6 pb-2">
                <h2 className="text-lg font-bold">Revenue Trend</h2>
                <p className="text-sm text-muted-foreground">
                  Last 7 days — limited to {scopeLabel.toLowerCase()}
                </p>
              </div>
              <div className="h-[280px] w-full px-2">
                {revenueTrendQuery.isPending ? (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    Loading trend…
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={revenueTrend} margin={{ top: 20, right: 20, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="staffRevenueGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="hsl(var(--border))"
                        opacity={0.7}
                      />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                        dy={10}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                        tickFormatter={(value) => `${Number(value) / 1000}k`}
                      />
                      <RechartsTooltip
                        cursor={{
                          stroke: "hsl(var(--primary))",
                          strokeWidth: 1,
                          strokeDasharray: "3 3",
                        }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          return (
                            <div className="rounded-xl border border-border bg-card p-3 text-sm shadow-lg">
                              <p className="mb-1 text-muted-foreground">
                                {payload[0].payload.name}
                              </p>
                              <p className="font-bold text-foreground">
                                {formatBhd(Number(payload[0].value ?? 0))}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="hsl(var(--primary))"
                        strokeWidth={3}
                        fillOpacity={1}
                        fill="url(#staffRevenueGradient)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <OperationsDetail stats={stats} isPending={operationsQuery.isPending} scopeLabel={scopeLabel} />
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <AccessSummaryCard staff={staff} modules={modules} />
            {canViewFinance && (
              <FinanceDetail
                totalExpenses={totalExpenses}
                isPending={expensesSummaryQuery.isPending}
                isError={expensesSummaryQuery.isError}
                scopeLabel={scopeLabel}
                className="lg:col-span-2"
              />
            )}
            {!canViewFinance && canViewHr && (
              <PeopleDetail
                activeEmployees={activeEmployees.length}
                isPending={employeesQuery.isPending}
                className="lg:col-span-2"
              />
            )}
          </section>
        )}

        {canViewOperations && (canViewInventory || canViewFinance || canViewHr || canViewProcurement) && (
          <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {canViewInventory && (
              <InventoryDetail
                items={inventoryItems}
                criticalItems={criticalInventory}
                isPending={inventoryQuery.isPending}
                onOpen={() => setLocation("/inventory")}
              />
            )}
            {canViewFinance && (
              <FinanceDetail
                totalExpenses={totalExpenses}
                isPending={expensesSummaryQuery.isPending}
                isError={expensesSummaryQuery.isError}
                scopeLabel={scopeLabel}
              />
            )}
            {canViewHr && (
              <PeopleDetail activeEmployees={activeEmployees.length} isPending={employeesQuery.isPending} />
            )}
            {canViewProcurement && (
              <ProcurementDetail
                openOrders={openPurchaseOrders.length}
                activeVendors={vendorsQuery.data?.filter((vendor) => vendor.status === "Active").length ?? 0}
                isPending={purchaseOrdersQuery.isPending || vendorsQuery.isPending}
              />
            )}
          </section>
        )}

        <section>
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Available Modules</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Only modules included in your access profile are shown.
              </p>
            </div>
            <span className="text-sm text-muted-foreground">{modules.length} available</span>
          </div>

          {modules.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {modules.map((module) => (
                <ModuleOverviewCard
                  key={module.key}
                  module={module}
                  onOpen={() => setLocation(module.href)}
                />
              ))}
            </div>
          ) : (
            <Card className="border-dashed p-8 text-center">
              <h3 className="font-semibold">No modules are assigned yet</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                Ask a Super Admin to assign the modules you need for your role.
              </p>
            </Card>
          )}
        </section>
      </div>
    </main>
  );
}

function KpiCard({ title, value, sub, icon: Icon, tone }: Kpi) {
  return (
    <Card className="flex min-h-36 flex-col justify-between rounded-2xl border-border/60 p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="mb-2 flex items-start justify-between gap-3">
        <p className="line-clamp-1 text-sm font-medium text-muted-foreground">{title}</p>
        <div className="shrink-0 rounded-lg bg-muted/50 p-2">
          <Icon className={`h-5 w-5 ${tone}`} />
        </div>
      </div>
      <div>
        <p className="text-2xl font-bold tracking-tight text-foreground">{value}</p>
        {sub && <p className="mt-1 text-xs font-medium text-muted-foreground">{sub}</p>}
      </div>
    </Card>
  );
}

function OperationsDetail({
  stats,
  isPending,
  scopeLabel,
}: {
  stats: Required<OperationsStats>;
  isPending: boolean;
  scopeLabel: string;
}) {
  return (
    <Card className="rounded-2xl border-border/50 p-6 shadow-sm">
      <h2 className="text-lg font-bold">Operations Snapshot</h2>
      <p className="mt-1 text-sm text-muted-foreground">Live service activity for {scopeLabel.toLowerCase()}</p>
      <div className="mt-6 space-y-5">
        <DetailRow label="Active tables" value={isPending ? "…" : String(stats.activeTables)} />
        <DetailRow label="Occupied tables" value={isPending ? "…" : String(stats.occupiedTables)} />
        <DetailRow label="Available tables" value={isPending ? "…" : String(stats.availableTables)} />
        <DetailRow label="Orders today" value={isPending ? "…" : String(stats.totalOrders)} />
      </div>
      <div className="mt-6 rounded-xl bg-primary/5 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Access scope</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This snapshot never includes outlets outside your assigned scope.
        </p>
      </div>
    </Card>
  );
}

function AccessSummaryCard({
  staff,
  modules,
}: {
  staff: { role: string; department: string; branch: string };
  modules: ModuleCard[];
}) {
  return (
    <Card className="rounded-2xl border-border/50 p-6 shadow-sm">
      <h2 className="text-lg font-bold">Access Summary</h2>
      <p className="mt-1 text-sm text-muted-foreground">Your current workspace profile</p>
      <div className="mt-6 space-y-4">
        <DetailRow label="Role" value={staff.role} />
        <DetailRow label="Department" value={staff.department || "Not specified"} />
        <DetailRow label="Legacy branch" value={staff.branch || "Assigned outlets"} />
        <DetailRow label="Modules available" value={String(modules.length)} />
      </div>
    </Card>
  );
}

function InventoryDetail({
  items,
  criticalItems,
  isPending,
  onOpen,
}: {
  items: any[];
  criticalItems: any[];
  isPending: boolean;
  onOpen: () => void;
}) {
  return (
    <Card className="rounded-2xl border-border/50 p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            Inventory Alerts
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Items needing attention in your scope</p>
        </div>
        <button
          type="button"
          onClick={onOpen}
          className="text-sm font-medium text-primary hover:underline"
        >
          View all
        </button>
      </div>
      <div className="mt-5 space-y-2">
        {isPending ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Loading inventory…</p>
        ) : items.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">All stock levels are fine</p>
        ) : (
          items.slice(0, 4).map((item, index) => (
            <div
              key={`${item.item}-${item.location}-${index}`}
              className={`flex items-center justify-between rounded-xl border-l-4 bg-muted/30 p-3 ${
                item.status === "Critical" ? "border-l-red-500" : "border-l-amber-400"
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{item.item}</p>
                <p className="text-xs text-muted-foreground">
                  {item.status} · {item.currentStock} in stock
                </p>
              </div>
              <Badge
                variant="outline"
                className={`ml-3 shrink-0 rounded-full border-0 text-[10px] uppercase tracking-wider ${
                  item.status === "Critical"
                    ? "bg-red-500/10 text-red-700 dark:text-red-400"
                    : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                }`}
              >
                {item.status}
              </Badge>
            </div>
          ))
        )}
      </div>
      {!isPending && criticalItems.length > 0 && (
        <p className="mt-4 text-xs font-medium text-red-600 dark:text-red-400">
          {criticalItems.length} critical item{criticalItems.length === 1 ? "" : "s"} require immediate action.
        </p>
      )}
    </Card>
  );
}

function FinanceDetail({
  totalExpenses,
  isPending,
  isError,
  scopeLabel,
  className = "",
}: {
  totalExpenses: number;
  isPending: boolean;
  isError: boolean;
  scopeLabel: string;
  className?: string;
}) {
  return (
    <Card className={`rounded-2xl border-border/50 p-6 shadow-sm ${className}`}>
      <h2 className="text-lg font-bold">Finance Overview</h2>
      <p className="mt-1 text-sm text-muted-foreground">Financial records available to your role</p>
      <div className="mt-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-3xl font-bold tracking-tight">
            {isPending ? "…" : isError ? "Unavailable" : formatBhd(totalExpenses)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {isError ? "Could not load expense records" : `Recorded expenses — ${scopeLabel}`}
          </p>
        </div>
        <Wallet className="h-10 w-10 text-rose-500/70" />
      </div>
    </Card>
  );
}

function PeopleDetail({
  activeEmployees,
  isPending,
  className = "",
}: {
  activeEmployees: number;
  isPending: boolean;
  className?: string;
}) {
  return (
    <Card className={`rounded-2xl border-border/50 p-6 shadow-sm ${className}`}>
      <h2 className="text-lg font-bold">People Overview</h2>
      <p className="mt-1 text-sm text-muted-foreground">Active staff in the HR system</p>
      <div className="mt-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-3xl font-bold tracking-tight">{isPending ? "…" : activeEmployees}</p>
          <p className="mt-1 text-sm text-muted-foreground">Active employees</p>
        </div>
        <Users className="h-10 w-10 text-violet-500/70" />
      </div>
    </Card>
  );
}

function ProcurementDetail({
  openOrders,
  activeVendors,
  isPending,
}: {
  openOrders: number;
  activeVendors: number;
  isPending: boolean;
}) {
  return (
    <Card className="rounded-2xl border-border/50 p-6 shadow-sm">
      <h2 className="text-lg font-bold">Procurement Overview</h2>
      <p className="mt-1 text-sm text-muted-foreground">Supplier activity available to your role</p>
      <div className="mt-6 grid grid-cols-2 gap-4">
        <div className="rounded-xl bg-muted/40 p-4">
          <p className="text-2xl font-bold">{isPending ? "…" : openOrders}</p>
          <p className="mt-1 text-xs text-muted-foreground">Open purchase orders</p>
        </div>
        <div className="rounded-xl bg-muted/40 p-4">
          <p className="text-2xl font-bold">{isPending ? "…" : activeVendors}</p>
          <p className="mt-1 text-xs text-muted-foreground">Active vendors</p>
        </div>
      </div>
    </Card>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/40 pb-3 last:border-0 last:pb-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-bold">{value}</span>
    </div>
  );
}

function ModuleOverviewCard({
  module,
  onOpen,
}: {
  module: ModuleCard;
  onOpen: () => void;
}) {
  const Icon = module.icon;

  return (
    <button
      type="button"
      data-testid={`staff-module-${module.key}`}
      onClick={onOpen}
      className="group w-full rounded-2xl text-left transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="h-full rounded-2xl border-border/50 p-5 shadow-sm transition-shadow group-hover:shadow-md">
        <div className="flex items-start justify-between gap-4">
          <div className="rounded-xl bg-primary/10 p-3 text-primary">
            <Icon className="h-5 w-5" />
          </div>
          {module.metric && (
            <div className="text-right">
              <p className="text-lg font-bold">{module.metric}</p>
              <p className="text-xs text-muted-foreground">{module.metricLabel}</p>
            </div>
          )}
        </div>
        <h3 className="mt-5 font-semibold">{module.title}</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{module.description}</p>
        <p className="mt-4 text-sm font-medium text-primary">Open module →</p>
      </Card>
    </button>
  );
}