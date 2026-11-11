import { useState, useRef, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useTheme } from "next-themes";
import {
  LayoutDashboard,
  UtensilsCrossed,
  Armchair,
  ShoppingBag,
  LogOut,
  Moon,
  Sun,
  Menu,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Building2,
  Lock,
  Package,
  ShoppingCart,
  BarChart3,
  Users,
  Truck,
  Heart,
  Shield,
  FileText,
  Settings,
  QrCode,
  ChefHat,
  TrendingUp,
  Layers,
  Bell,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useLocationContext, LOCATION_NAMES, LOCATION_COLORS } from "@/context/location-context";
import { useToast } from "@/hooks/use-toast";
import { type PermissionKey, useStaffAuth } from "@/context/auth-context";
import { filterNavigationItems } from "@/components/navigation-filter";

interface LayoutProps {
  children: React.ReactNode;
}

export interface SubItem {
  label: string;
  href: string;
  locked: boolean;
  permission?: PermissionKey;
  requiresLocation?: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  color?: string;
  description?: string;
  children?: SubItem[];
}

export interface NavSection {
  id: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  items: SubItem[];
  permission?: PermissionKey;
  defaultOpen?: boolean;
}

function BdIcon({ className }: { className?: string }) {
  return (
    <span className={`font-black leading-none select-none flex items-center justify-center ${className}`}
      style={{ fontSize: '10px', fontFamily: 'Inter, system-ui, sans-serif' }}>BD</span>
  );
}

function SidebarMarqueeLabel({ label }: { label: string }) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const fullLabelRef = useRef<HTMLSpanElement>(null);
  const [overflowDistance, setOverflowDistance] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    const fullLabel = fullLabelRef.current;
    if (!container || !fullLabel) return;

    const measureOverflow = () => {
      const nextDistance = Math.max(
        0,
        Math.ceil(fullLabel.getBoundingClientRect().width - container.clientWidth),
      );
      setOverflowDistance(current => current === nextDistance ? current : nextDistance);
    };

    measureOverflow();
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measureOverflow)
      : null;
    observer?.observe(container);
    observer?.observe(fullLabel);
    window.addEventListener("resize", measureOverflow);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measureOverflow);
    };
  }, [label]);

  return (
    <span
      ref={containerRef}
      className="sidebar-marquee relative flex-1 min-w-0 overflow-hidden whitespace-nowrap text-xs"
      data-overflow={overflowDistance > 0 ? "true" : undefined}
      title={label}
      style={{ "--sidebar-marquee-distance": `${overflowDistance}px` } as React.CSSProperties}
    >
      <span className="sidebar-marquee-static block truncate">{label}</span>
      <span ref={fullLabelRef} aria-hidden="true" className="sidebar-marquee-content absolute left-0 top-0 w-max whitespace-nowrap">{label}</span>
    </span>
  );
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "restaurant-ops",
    label: "Restaurant Operations",
    Icon: UtensilsCrossed,
    permission: "pos",
    items: [
      { label: "POS Terminal", href: "/pos-terminal", locked: false },
      { label: "Menu Management", href: "/pos", locked: false, permission: "menu" },
      { label: "Table Management", href: "/tables", locked: false },
      {
        label: "Invoicing", href: "/invoicing", locked: false, children: [
          { label: "E-Invoices", href: "/invoicing/invoices", locked: false },
          { label: "Quotations", href: "/invoicing/quotations", locked: false },
          { label: "Sales Returns", href: "/invoicing/sales-returns", locked: false },
          { label: "Back Office Invoice", href: "/invoicing/back-office-invoice", locked: false },
        ]
      },
      { label: "QR Ordering", href: "/qr-ordering", locked: false },
      { label: "Kitchen Display System (KDS)", href: "/kds", locked: false },
    ],
  },
  {
    id: "inventory",
    label: "Inventory & Warehouse",
    Icon: Package,
    permission: "inventory",
    items: [
      { label: "Recipe Management", href: "/inventory/recipes", locked: false },
      { label: "Inventory Management", href: "/inventory", locked: false },
      { label: "Warehouse Management", href: "/warehouse", locked: false },
      { label: "Stock Transfers", href: "/inventory/stock-transfers", locked: false },
      { label: "Stock Adjustments", href: "/inventory/stock-adjustments", locked: false },
      { label: "Wastage Management", href: "/inventory/wastage", locked: false },
    ],
  },
  {
    id: "production",
    label: "Production",
    Icon: ChefHat,
    permission: "inventory",
    items: [
      { label: "Production Entries", href: "/production/entries", locked: false },
    ],
  },
  {
    id: "procurement",
    label: "Purchase",
    Icon: ShoppingCart,
    permission: "procurement",
    items: [
      { label: "Supplier Master", href: "/procurement/vendors", locked: false },
      { label: "Local Purchase - Goods Receipt Note", href: "/procurement/receiving", locked: false },
      { label: "Local Purchase - Goods Receipt Note Return", href: "/procurement/receiving-return", locked: false },
      { label: "Vendor Invoice Register", href: "/procurement/purchase-entry", locked: false },
      { label: "Purchase Order - LPO", href: "/procurement/orders", locked: false },
      { label: "Payment", href: "/procurement/vendor-payments", locked: false },
      { label: "Purchase Return", href: "/procurement/purchase-returns", locked: false },
      { label: "Supplier Activity", href: "/procurement/supplier-activity", locked: false },
      { label: "All Vendors", href: "/procurement/all-vendors", locked: false },
      {
        label: "Report", href: "/procurement/reports", locked: false, children: [
          { label: "Payable Activity Report Summary", href: "/procurement/reports/payable", locked: false },
          { label: "Goods Receipt Note Report", href: "/procurement/reports/receipts", locked: false },
          { label: "Purchase Order Report", href: "/procurement/reports/orders", locked: false },
          { label: "Supplier List Report", href: "/procurement/reports/suppliers", locked: false },
        ],
      },
    ],
  },
  {
    id: "finance",
    label: "Accounts & Finance",
    Icon: BdIcon,
    permission: "finance",
    items: [
      { label: "Chart of Accounts", href: "/finance/chart-of-accounts", locked: false },
      { label: "General Ledger", href: "/finance/general-ledger", locked: false },
      { label: "Journal Entries", href: "/finance/journal-entries", locked: false },
      { label: "Journal Register", href: "/finance/journal-register", locked: false },
      { label: "Trial Balance", href: "/finance/trial-balance", locked: false },
      { label: "Profit & Loss", href: "/finance/pnl", locked: false },
      { label: "Balance Sheet", href: "/finance/balance-sheet", locked: false },
      { label: "Accounts Payable", href: "/finance/payable", locked: false },
      { label: "Accounts Receivable", href: "/finance/receivable", locked: false },
      { label: "Receipt Voucher", href: "/finance/receipt-voucher", locked: false },
      { label: "Cash & Bank Ledger", href: "/finance/cash-bank-ledger", locked: false },
      { label: "Expenses", href: "/finance/expenses", locked: false },
      { label: "Cashier Adjustments", href: "/finance/cashier-adjustment", locked: false },
      { label: "Revenue Management", href: "/finance/revenue", locked: false },
      { label: "Bank Reconciliation", href: "/finance/bank", locked: false },
      { label: "VAT Reports", href: "/finance/vat", locked: false },
      { label: "Daily Cash Closing", href: "/finance/cash-closing", locked: false },
      { label: "Petty Cash", href: "/finance/petty-cash", locked: false },
      { label: "Fixed Assets", href: "/finance/fixed-assets", locked: false },
    ],
  },
  {
    id: "analytics",
    label: "Sales & Analytics",
    Icon: BarChart3,
    permission: "analytics",
    items: [
      { label: "Sales Reports", href: "/analytics/sales", locked: false },
      { label: "Revenue Analytics", href: "/analytics/revenue", locked: false },
      { label: "Restaurant Performance", href: "/analytics/performance", locked: false },
      { label: "Product Mix Analysis", href: "/analytics/product-mix", locked: false },
      { label: "Inventory Analytics", href: "/analytics/inventory", locked: false },
      { label: "Executive Reports", href: "/analytics/executive", locked: false },
    ],
  },
  {
    id: "hr",
    label: "Human Resources",
    Icon: Users,
    permission: "hr",
    items: [
      { label: "Employee Management", href: "/hr/employees", locked: false },
      { label: "Attendance Management", href: "/hr/attendance", locked: false },
      { label: "Timesheets", href: "/hr/timesheets", locked: false },
      { label: "Shift Scheduling", href: "/hr/shifts", locked: false },
      { label: "Leave Management", href: "/hr/leaves", locked: false },
      { label: "Payroll Management", href: "/hr/payroll", locked: false },
      { label: "Performance Tracking", href: "/hr/performance", locked: false },
    ],
  },
  {
    id: "delivery",
    label: "Delivery Integrations",
    Icon: Truck,
    permission: "delivery",
    items: [
      { label: "Integration Settings", href: "/delivery/settings", locked: false },
      { label: "Talabat Integration", href: "/delivery/talabat", locked: false },
      { label: "Jahez Integration", href: "/delivery/jahez", locked: false },
      { label: "Delivery Orders", href: "/delivery/orders", locked: false },
      { label: "Menu Synchronization", href: "/delivery/menu-sync", locked: false },
      { label: "Delivery Analytics", href: "/delivery/analytics", locked: false },
    ],
  },
  {
    id: "crm",
    label: "CRM & Loyalty",
    Icon: Heart,
    permission: "crm",
    items: [
      { label: "Customer Management", href: "/crm/customers", locked: false },
      { label: "Loyalty Program", href: "/crm/loyalty", locked: false },
      { label: "Membership Plans", href: "/crm/membership", locked: false },
      { label: "Customer Feedback", href: "/crm/feedback", locked: false },
    ],
  },
  {
    id: "admin",
    label: "Administration",
    Icon: Shield,
    permission: "admin",
    items: [
      { label: "Approval Workflow", href: "/admin/approvals", locked: false },
      { label: "User Management", href: "/admin/users", locked: false },
      { label: "Roles & Permissions", href: "/admin/roles", locked: false },
      { label: "Activity Logs", href: "/admin/logs", locked: false },
      { label: "System Settings", href: "/admin/settings", locked: false },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    Icon: FileText,
    permission: "reports",
    items: [
      { label: "Inventory Ledger", href: "/reports/inventory-ledger", locked: false },
      { label: "Stock Valuation", href: "/reports/stock-valuation", locked: false },
      { label: "Sales Reports", href: "/reports/sales", locked: false },
      { label: "Procurement Reports", href: "/reports/procurement", locked: false },
      { label: "HR Reports", href: "/reports/hr", locked: false },
      { label: "Financial Reports", href: "/reports/financial", locked: false },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    Icon: Settings,
    permission: "settings",
    items: [
      { label: "Company & Branches", href: "/settings/company-branches", locked: false },
      { label: "Restaurant Configuration", href: "/settings/restaurant", locked: false },
      { label: "Payment Methods", href: "/settings/payments", locked: false },
      { label: "Tax & VAT Settings", href: "/settings/tax", locked: false },
      { label: "Notification Settings", href: "/settings/notifications", locked: false },
      { label: "Opening Balances", href: "/finance/opening-balances", locked: false, permission: "finance" },
    ],
  },
];

function getOpenSectionsForPath(path: string) {
  const itemMatchesPath = (item: SubItem): boolean =>
    path === item.href ||
    path.startsWith(`${item.href}/`) ||
    Boolean(item.children?.some(itemMatchesPath));

  return NAV_SECTIONS.reduce<Record<string, boolean>>((sections, section) => {
    sections[section.id] =
      Boolean(section.defaultOpen) || section.items.some(itemMatchesPath);
    return sections;
  }, {});
}

export function AppLayout({ children }: LayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [moduleSearch, setModuleSearch] = useState("");
  const [notifications, setNotifications] = useState([
    { id: 1, read: false, title: "Table 7 — Bill Requested", body: "Guest is ready to pay. BHD 28.500", time: "2 min ago", color: "bg-blue-500" },
    { id: 2, read: false, title: "Low Stock Alert", body: "Chicken Breast below reorder level (2 kg left)", time: "11 min ago", color: "bg-amber-500" },
    { id: 3, read: false, title: "New Reservation", body: "Al-Rashid Group — 8 pax, 7:30 PM tonight", time: "25 min ago", color: "bg-emerald-500" },
    { id: 4, read: false, title: "Kitchen Delay", body: "Order #042 delayed >15 min on Table 3", time: "38 min ago", color: "bg-red-500" },
    { id: 5, read: true, title: "Daily Report Ready", body: "Yesterday's sales summary is available", time: "1 hr ago", color: "bg-purple-500" },
  ]);
  const notifRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter(n => !n.read).length;

  const [location, setLocation] = useLocation();

  // Close mobile sidebar on route change
  useEffect(() => { setMobileOpen(false); setModuleSearch(""); }, [location]);

  // Close notification panel on outside click
  useEffect(() => {
    if (!notifOpen) return;
    const handler = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [notifOpen]);

  const { theme, setTheme } = useTheme();
  const { selectedLocation, setSelectedLocation } = useLocationContext();
  const { staff, can, canPath, logout } = useStaffAuth();
  const { toast } = useToast();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    () => getOpenSectionsForPath(location),
  );
  const [openSubGroups, setOpenSubGroups] = useState<Record<string, boolean>>({ "/invoicing": true });

  useEffect(() => {
    setOpenSections(getOpenSectionsForPath(location));
  }, [location]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setLocationOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const isBranchScoped = staff?.outlets?.length && staff.outlets.length < LOCATION_NAMES.length;
    if (isBranchScoped && selectedLocation === "all") {
      setSelectedLocation(staff.outlets[0] as typeof selectedLocation);
    }
  }, [staff?.outlets, selectedLocation, setSelectedLocation]);

  if (location === "/login" || location === "/" || location === "/pos-terminal") {
    return <div className="min-h-[100dvh] bg-background">{children}</div>;
  }

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const requiresLocationCheck = (item: SubItem) =>
    item.requiresLocation && selectedLocation === "all";

  const canChooseAnyLocation = !staff || staff.branch === "All Branches" || staff.outlets.length === LOCATION_NAMES.length;
  const availableLocations = canChooseAnyLocation
    ? [...LOCATION_NAMES]
    : staff?.outlets ?? [];
  const locationLabel = selectedLocation === "all" ? "All Locations" : selectedLocation;
  const isSuperAdmin = staff?.role === "Super Admin";
  const hasExecutiveDashboardAccess = isSuperAdmin || canPath("/dashboard");
  const isExecutiveDashboard = location === "/dashboard";
  const isRoleDashboards = location === "/dashboard/roles";
  const canViewItem = (item: SubItem, section: NavSection) => {
    if (staff?.moduleAccess !== null && staff?.moduleAccess !== undefined) {
      return item.children?.length
        ? item.children.some((child) => canPath(child.href))
        : canPath(item.href);
    }
    return !item.permission && !section.permission
      ? true
      : can(item.permission ?? section.permission!);
  };
  const searchTerm = moduleSearch.trim().toLocaleLowerCase();
  const executiveDashboardMatches = !searchTerm || "executive dashboard".includes(searchTerm);
  const roleDashboardLabel = isSuperAdmin ? "Role Dashboards" : "My Dashboard";
  const roleDashboardMatches = !searchTerm || roleDashboardLabel.toLocaleLowerCase().includes(searchTerm);
  const visibleNavSections = NAV_SECTIONS.map(section => ({
    section,
    visibleItems: filterNavigationItems(
      section.items,
      section.label,
      moduleSearch,
      item => canViewItem(item, section),
    ),
  })).filter(({ visibleItems }) => visibleItems.length > 0);
  const hasDashboardSearchMatch =
    (hasExecutiveDashboardAccess && executiveDashboardMatches) || roleDashboardMatches;

  const handleLockedClick = (label: string) => {
    toast({
      title: "Module Locked",
      description: `${label} is not available in the current plan. Contact your administrator to unlock.`,
    });
  };

  const handleLocationRequiredClick = (label: string) => {
    toast({
      title: "Select a location first",
      description: `Choose a specific location from the dropdown to use ${label}.`,
    });
  };

  return (
    <div className="fixed inset-0 flex h-[100dvh] w-full overflow-hidden bg-background text-foreground">
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`flex flex-col bg-sidebar border-r border-sidebar-border transition-all duration-300
          fixed inset-y-0 left-0 z-50 lg:relative lg:inset-auto lg:z-auto shrink-0
          ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
          ${collapsed ? "w-20" : "w-72"}
        `}
      >
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary to-violet-500 opacity-80" />

        {/* Header */}
        <div className="flex items-center justify-between h-20 px-4 shrink-0">
          {!collapsed && (
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="h-12 w-12 bg-white/90 backdrop-blur-xl border border-white/80 rounded-xl shadow-lg shrink-0 overflow-hidden flex items-center justify-center">
                <img
                  src="/images/logo.png"
                  alt="Logo"
                  className="h-full w-full object-contain scale-[1.35]"
                />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-semibold text-white leading-tight truncate">
                  Mohammed Noor
                </span>
                <span className="text-sm font-semibold text-white leading-tight truncate">
                  Bukhari Restaurant
                </span>
              </div>
            </div>
          )}
          {collapsed && (
            <img
              src="/images/logo.png"
              alt="Logo"
              className="h-10 w-10 object-contain bg-white/90 border border-white/80 rounded-xl px-1 py-1 shadow-lg mx-auto"
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              if (!collapsed) setModuleSearch("");
              setCollapsed(!collapsed);
            }}
            className={`text-white/70 hover:text-white hover:bg-white/10 shrink-0 ${collapsed ? "hidden" : ""}`}
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
        </div>
        {collapsed && (
          <div className="flex justify-center pb-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(false)}
              className="text-white/70 hover:text-white hover:bg-white/10"
            >
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        )}

        {/* Location Switcher */}
        {!collapsed && (
          <div className="px-4 mb-2 relative" ref={dropdownRef}>
            <button
              onClick={() => setLocationOpen(!locationOpen)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white hover:bg-white/10 transition-colors text-sm"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate font-medium">{locationLabel}</span>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-white/40 shrink-0 transition-transform duration-200 ${
                  locationOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {locationOpen && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-[hsl(var(--sidebar))] border border-white/10 rounded-xl shadow-2xl z-50 overflow-hidden py-1">
                {canChooseAnyLocation && <button
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm transition-colors hover:bg-white/10 ${
                    selectedLocation === "all" ? "text-white bg-white/10" : "text-white/60"
                  }`}
                  onClick={() => { setSelectedLocation("all"); setLocationOpen(false); setLocation("/dashboard"); }}
                >
                  <div className="w-2 h-2 rounded-full bg-primary shrink-0" />
                  <span className="font-medium">All Locations</span>
                </button>}
                {canChooseAnyLocation && <div className="h-px bg-white/10 my-1 mx-3" />}
                {availableLocations.map((name) => (
                  <button
                    key={name}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm transition-colors hover:bg-white/10 ${
                      selectedLocation === name ? "text-white bg-white/10" : "text-white/60"
                    }`}
                    onClick={() => { setSelectedLocation(name as typeof selectedLocation); setLocationOpen(false); setLocation("/dashboard"); }}
                  >
                    <div className={`w-2 h-2 rounded-full shrink-0 ${LOCATION_COLORS[name as keyof typeof LOCATION_COLORS] ?? "bg-primary"}`} />
                    <span className="text-left leading-snug">{name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {collapsed && (
          <div className="px-4 mb-2 flex justify-center">
            <button
              onClick={() => { setCollapsed(false); setLocationOpen(true); }}
              className="h-9 w-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-primary hover:bg-white/10 transition-colors"
              title={locationLabel}
            >
              <Building2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Nav */}
        <div className="flex-1 overflow-y-auto px-3 py-2 scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
          {!collapsed && (
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                value={moduleSearch}
                onChange={event => setModuleSearch(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Escape") {
                    setModuleSearch("");
                    searchRef.current?.blur();
                  }
                }}
                placeholder="Search modules..."
                aria-label="Search modules"
                data-testid="input-module-search"
                className="h-9 w-full rounded-lg border border-white/10 bg-white/5 pl-9 pr-9 text-xs text-white placeholder:text-white/40 outline-none transition-colors focus:border-indigo-400/60 focus:bg-white/[0.08] focus:ring-2 focus:ring-indigo-400/20"
              />
              {moduleSearch && (
                <button
                  type="button"
                  aria-label="Clear module search"
                  onClick={() => {
                    setModuleSearch("");
                    searchRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-white/45 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Executive Dashboard is separately grantable; every staff member retains their role dashboard. */}
          {collapsed ? (
            <div className="mb-1">
              {hasExecutiveDashboardAccess && executiveDashboardMatches && (
                <button
                  onClick={() => setLocation("/dashboard")}
                  title="Executive Dashboard"
                  className={`w-full flex items-center justify-center h-10 rounded-xl transition-all duration-200 ${
                    isExecutiveDashboard
                      ? "bg-gradient-to-r from-primary/20 to-transparent text-primary"
                      : "text-white/60 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <TrendingUp className="h-5 w-5 shrink-0" />
                </button>
              )}
              {roleDashboardMatches && <button
                onClick={() => setLocation("/dashboard/roles")}
                title={isSuperAdmin ? "Role Dashboards" : "My Dashboard"}
                className={`w-full flex items-center justify-center h-10 rounded-xl transition-all duration-200 ${
                  isRoleDashboards
                    ? "bg-gradient-to-r from-primary/20 to-transparent text-primary"
                    : "text-white/60 hover:bg-white/5 hover:text-white"
                }`}
              >
                {isSuperAdmin ? <Shield className="h-5 w-5 shrink-0" /> : <LayoutDashboard className="h-5 w-5 shrink-0" />}
              </button>}
            </div>
          ) : (
            <div className="mb-2">
              {hasExecutiveDashboardAccess && executiveDashboardMatches && (
                <Link href="/dashboard">
                  <div className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-150 border ${
                    isExecutiveDashboard
                      ? "bg-white/10 border-white/20 text-white"
                      : "bg-white/[0.03] border-white/8 text-white/60 hover:bg-white/8 hover:border-white/15 hover:text-white"
                  }`}>
                    <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${isExecutiveDashboard ? "bg-indigo-500/30" : "bg-white/5"}`}>
                      <TrendingUp className={`h-3.5 w-3.5 ${isExecutiveDashboard ? "text-indigo-300" : "text-indigo-400"}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate leading-tight">Executive Dashboard</div>
                      <div className="text-[10px] text-white/35 truncate leading-tight mt-0.5">KPIs & financial overview</div>
                    </div>
                    {isExecutiveDashboard && <div className="w-1.5 h-1.5 rounded-full shrink-0 bg-indigo-400" />}
                  </div>
                </Link>
              )}
              {roleDashboardMatches && <Link href="/dashboard/roles">
                <div className={`mt-1.5 flex items-center gap-2.5 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-150 border ${
                  isRoleDashboards
                    ? "bg-white/10 border-white/20 text-white"
                    : "bg-white/[0.03] border-white/8 text-white/60 hover:bg-white/8 hover:border-white/15 hover:text-white"
                }`}>
                  <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${isRoleDashboards ? "bg-violet-500/30" : "bg-white/5"}`}>
                    {isSuperAdmin
                      ? <Shield className={`h-3.5 w-3.5 ${isRoleDashboards ? "text-violet-300" : "text-violet-400"}`} />
                      : <LayoutDashboard className={`h-3.5 w-3.5 ${isRoleDashboards ? "text-violet-300" : "text-violet-400"}`} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold truncate leading-tight">{isSuperAdmin ? "Role Dashboards" : "My Dashboard"}</div>
                    <div className="text-[10px] text-white/35 truncate leading-tight mt-0.5">{isSuperAdmin ? "Per-role KPI views" : "Your role and outlet overview"}</div>
                  </div>
                  {isRoleDashboards && <div className="w-1.5 h-1.5 rounded-full shrink-0 bg-violet-400" />}
                </div>
              </Link>}
            </div>
          )}

          {/* Operations Dashboard — static heading */}
          {!collapsed && (!searchTerm || "operations dashboard".includes(searchTerm)) && (
            <div className="mt-2 mb-1 px-3 py-1.5 flex items-center gap-2">
              <Layers className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Operations Dashboard</span>
            </div>
          )}

          {visibleNavSections.map(({ section, visibleItems }) => {
            const isOpen = Boolean(searchTerm) || openSections[section.id];
            const sectionLocked = visibleItems.every((i) => i.locked);
            const hasActive = visibleItems.some((item) => location.startsWith(item.href) && !item.locked);

            if (collapsed) {
              return (
                <div key={section.id} className="mb-1">
                  <button
                    onClick={() => setCollapsed(false)}
                    title={section.label}
                    className={`w-full flex items-center justify-center h-10 rounded-xl transition-all duration-200 ${
                      hasActive
                        ? "bg-gradient-to-r from-primary/20 to-transparent text-primary"
                        : sectionLocked
                        ? "text-white/30 hover:bg-white/5 hover:text-white/50"
                        : "text-white/60 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <section.Icon className="h-5 w-5 shrink-0" />
                  </button>
                </div>
              );
            }

            return (
              <div key={section.id} className="mb-1">
                {/* Section header */}
                <button
                  onClick={() => toggleSection(section.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl transition-all duration-200 group ${
                    hasActive
                      ? "text-white"
                      : sectionLocked
                      ? "text-white/35 hover:text-white/50 hover:bg-white/5"
                      : "text-white/60 hover:text-white hover:bg-white/5"
                  }`}
                >
                  <section.Icon className={`h-4 w-4 shrink-0 ${hasActive ? "text-primary" : ""}`} />
                  <span className="flex-1 text-left text-sm font-medium truncate">{section.label}</span>
                  {sectionLocked && (
                    <Lock className="w-3 h-3 text-white/25 shrink-0 mr-1" />
                  )}
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/30" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-white/30" />
                  )}
                </button>

                {/* Sub-items */}
                {isOpen && (
                  <div className="mt-0.5 ml-3 pl-3 border-l border-white/10 space-y-0.5">
                    {visibleItems.map((item, idx) => {
                      const isActive = location === item.href || location.startsWith(item.href + "/");
                      const locReq = requiresLocationCheck(item);

                      if (item.locked) {
                        return (
                          <button
                            key={`${item.href}-${idx}`}
                            onClick={() => handleLockedClick(item.label)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-white/30 cursor-not-allowed text-left group"
                          >
                            <div className="w-1 h-1 rounded-full bg-white/20 shrink-0" />
                            <span className="flex-1 text-xs truncate">{item.label}</span>
                            <Lock className="w-3 h-3 shrink-0 text-white/20" />
                          </button>
                        );
                      }

                      if (locReq) {
                        return (
                          <button
                            key={`${item.href}-${idx}`}
                            onClick={() => handleLocationRequiredClick(item.label)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-white/40 cursor-not-allowed text-left opacity-60"
                          >
                            <div className="w-1 h-1 rounded-full bg-white/30 shrink-0" />
                            <span className="flex-1 text-xs truncate">{item.label}</span>
                            <Lock className="w-3 h-3 shrink-0 text-white/20" />
                          </button>
                        );
                      }

                      if (item.children && item.children.length > 0) {
                             const subOpen = Boolean(searchTerm) || (openSubGroups[item.href] ?? false);
                        const subActive = item.children.some(c => location === c.href || location.startsWith(c.href + "/"));
                        return (
                          <div key={`${item.href}-${idx}`}>
                            <button
                              onClick={() => setOpenSubGroups(prev => ({ ...prev, [item.href]: !prev[item.href] }))}
                              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg transition-all duration-150 text-left ${
                                subActive ? "text-white" : "text-white/55 hover:bg-white/5 hover:text-white"
                              }`}
                            >
                              <div className={`w-1 h-1 rounded-full shrink-0 ${subActive ? "bg-primary" : "bg-white/30"}`} />
                              <span className="flex-1 text-xs truncate">{item.label}</span>
                              {subOpen
                                ? <ChevronDown className="w-3 h-3 shrink-0 text-white/30" />
                                : <ChevronRight className="w-3 h-3 shrink-0 text-white/30" />}
                            </button>
                            {subOpen && (
                              <div className="ml-3 pl-3 border-l border-white/10 space-y-0.5 mt-0.5">
                                {item.children.filter((child) => canViewItem(child, section)).map((child, cidx) => {
                                  const childActive = location === child.href || location.startsWith(child.href + "/");
                                  return (
                                    <Link key={`${child.href}-${cidx}`} href={child.href}>
                                      <div
                                        className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-all duration-150 ${
                                          childActive
                                            ? "bg-gradient-to-r from-primary/20 to-transparent text-white font-medium"
                                            : "text-white/55 hover:bg-white/5 hover:text-white"
                                        }`}
                                        style={childActive ? { boxShadow: "inset 2px 0 0 hsl(var(--primary)), 0 0 16px rgba(99,102,241,0.08)" } : {}}
                                      >
                                        <div className={`w-1 h-1 rounded-full shrink-0 ${childActive ? "bg-primary" : "bg-white/30"}`} />
                                        <span className="flex-1 text-xs truncate">{child.label}</span>
                                      </div>
                                    </Link>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      }

                      if (item.icon) {
                        const ItemIcon = item.icon;
                        return (
                          <Link key={`${item.href}-${idx}`} href={item.href}>
                            <div
                              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-150 border ${
                                isActive
                                  ? "bg-white/10 border-white/20 text-white"
                                  : "bg-white/[0.03] border-white/8 text-white/60 hover:bg-white/8 hover:border-white/15 hover:text-white"
                              }`}
                            >
                              <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${isActive ? "bg-white/15" : "bg-white/5"}`}>
                                <ItemIcon className={`h-3.5 w-3.5 ${isActive ? "text-white" : item.color ?? "text-white/60"}`} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="text-xs font-semibold truncate leading-tight">{item.label}</div>
                                {item.description && (
                                  <div className="text-[10px] text-white/35 truncate leading-tight mt-0.5">{item.description}</div>
                                )}
                              </div>
                              {isActive && <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.color ?? "bg-white"} bg-current`} />}
                            </div>
                          </Link>
                        );
                      }

                      return (
                        <Link key={`${item.href}-${idx}`} href={item.href}>
                          <div
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-all duration-150 ${
                              isActive
                                ? "bg-gradient-to-r from-primary/20 to-transparent text-white font-medium"
                                : "text-white/55 hover:bg-white/5 hover:text-white"
                            }`}
                            style={
                              isActive
                                ? { boxShadow: "inset 2px 0 0 hsl(var(--primary)), 0 0 16px rgba(99,102,241,0.08)" }
                                : {}
                            }
                          >
                            <div
                              className={`w-1 h-1 rounded-full shrink-0 ${
                                isActive ? "bg-primary" : "bg-white/30"
                              }`}
                            />
                            <SidebarMarqueeLabel label={item.label} />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {searchTerm && visibleNavSections.length === 0 && !hasDashboardSearchMatch && (
            <p role="status" className="px-3 py-3 text-xs text-white/45">
              No modules found for “{moduleSearch.trim()}”.
            </p>
          )}
        </div>

      </aside>

      {/* Right side: top bar + content */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Top header bar */}
        <header className={`shrink-0 relative flex items-center justify-between px-4 md:px-6 bg-background border-b border-border/50 ${
          isExecutiveDashboard && selectedLocation !== "all"
            ? "h-auto min-h-14 flex-wrap gap-y-2 py-2 md:h-14 md:flex-nowrap md:gap-y-0 md:py-0"
            : "h-14"
        }`}>
          {/* Left: hamburger (mobile) + page title */}
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex flex-col justify-center">
              {location === "/dashboard/operations" && (
                <>
                  <span className="text-base md:text-xl font-bold text-foreground leading-tight">Operations Dashboard</span>
                  <span className="hidden md:block text-[11px] text-muted-foreground leading-tight">All operational modules at a glance</span>
                </>
              )}
              {location === "/dashboard" && (
                <>
                  <span className="text-base md:text-xl font-bold text-foreground leading-tight">
                    {selectedLocation === "all" ? "Executive Overview" : selectedLocation}
                  </span>
                  <span className="hidden md:block text-[11px] text-muted-foreground leading-tight">
                    {selectedLocation === "all" ? "Real-time performance across 8 locations" : "Branch performance — today"}
                  </span>
                </>
              )}
              {location.startsWith("/pos") && (
                <span className="text-base font-semibold text-foreground">Menu / POS</span>
              )}
              {location.startsWith("/tables") && (
                <span className="text-base font-semibold text-foreground">Table Management</span>
              )}
              {location.startsWith("/reports") && (
                <span className="text-base font-semibold text-foreground">Reports</span>
              )}
            </div>
          </div>

          {/* Center: quick-action buttons (dashboard + specific location only) */}
          {location === "/dashboard" && selectedLocation !== "all" && (
            <div className="order-3 flex w-full items-center justify-center gap-2 md:order-none md:w-auto md:absolute md:left-1/2 md:-translate-x-1/2">
              <Button
                size="sm"
                className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 bg-primary hover:bg-primary/90 text-white shadow-sm shadow-primary/20"
                onClick={() => setLocation("/pos")}
              >
                <ShoppingBag className="w-3.5 h-3.5" /> New Order
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 bg-card"
                onClick={() => setLocation("/tables")}
              >
                <Armchair className="w-3.5 h-3.5" /> Manage Floor
              </Button>
            </div>
          )}

          {/* Right: user controls */}
          <div className="flex items-center gap-2 md:gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              title="Toggle Theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {/* Notification bell */}
            <div className="relative" ref={notifRef}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground transition-colors relative"
                onClick={() => setNotifOpen(o => !o)}
                title="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-blue-500 text-[9px] font-bold text-white leading-none">
                    {unreadCount}
                  </span>
                )}
              </Button>

              {/* Dropdown panel */}
              {notifOpen && (
                <div className="fixed right-4 top-14 z-50 w-80 rounded-2xl border border-border bg-background shadow-xl overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                    <span className="text-sm font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => setNotifications(prev => prev.map(n => ({ ...n, read: true })))}
                        className="text-xs text-primary hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-border max-h-[340px] overflow-y-auto">
                    {notifications.map(n => (
                      <div
                        key={n.id}
                        onClick={() => setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x))}
                        className={`flex gap-3 px-4 py-3 cursor-pointer transition-colors ${n.read ? "opacity-60 hover:bg-muted/30" : "hover:bg-muted/50 bg-muted/20"}`}
                      >
                        <div className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : n.color}`} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-snug">{n.title}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-snug">{n.body}</p>
                          <p className="text-[10px] text-muted-foreground/70 mt-1">{n.time}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:block h-6 w-px bg-border/60" />

            <div className="flex items-center gap-2">
              <div className="relative">
                <Avatar className="h-8 w-8 border border-border shadow-sm">
                  <AvatarImage src="" />
                  <AvatarFallback className="bg-primary/10 text-primary font-semibold text-xs">
                    {staff?.name.split(" ").map((name) => name[0]).join("").slice(0, 2).toUpperCase() ?? "ST"}
                  </AvatarFallback>
                </Avatar>
                <div className="absolute bottom-0 right-0 w-2 h-2 bg-green-500 border-2 border-background rounded-full" />
              </div>
              <div className="hidden md:flex flex-col leading-tight">
                <span className="text-sm font-medium text-foreground">{staff?.username ?? staff?.name ?? "Staff member"}</span>
                <span className="text-[11px] text-muted-foreground">{staff?.role ?? "Restaurant staff"}</span>
              </div>
            </div>

            <div className="hidden md:block h-6 w-px bg-border/60" />

            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-red-500/10 hover:text-red-500 transition-colors"
              onClick={async () => {
                await logout();
                setLocation("/");
              }}
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-auto overscroll-contain bg-background">
          {children}
        </main>
      </div>
    </div>
  );
}
