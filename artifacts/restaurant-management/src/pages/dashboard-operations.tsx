import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import {
  UtensilsCrossed, Package, ShoppingCart, DollarSign,
  BarChart3, Users, Truck, Heart, Shield, FileText,
  Lock, ChevronRight, Armchair, QrCode, ChefHat,
  Warehouse, ArrowLeftRight, Sliders, Trash2,
  Store, PackageCheck, CreditCard, Receipt,
  Building, FileBarChart, LineChart, Star,
  UserCheck, Calendar, Clock2, Award,
  Bike, ListOrdered, RefreshCw, UserCircle,
  Gift, Ticket, MessageSquare, UserCog,
  KeyRound, ClipboardList, SlidersHorizontal,
} from "lucide-react";

interface ModuleCard {
  label: string;
  href?: string;
  locked: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

interface Section {
  id: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  color: string;
  bg: string;
  border: string;
  modules: ModuleCard[];
}

const SECTIONS: Section[] = [
  {
    id: "restaurant-ops",
    label: "Restaurant Operations",
    Icon: UtensilsCrossed,
    color: "text-violet-600",
    bg: "bg-violet-50 dark:bg-violet-500/10",
    border: "border-violet-200 dark:border-violet-500/20",
    modules: [
      { label: "Menu / POS",                  href: "/pos",    locked: false, icon: Store        },
      { label: "Table Management",            href: "/tables", locked: false, icon: Armchair     },
      { label: "QR Ordering",                              locked: true,  icon: QrCode       },
      { label: "Kitchen Display System (KDS)",             locked: true,  icon: ChefHat      },
    ],
  },
  {
    id: "inventory",
    label: "Inventory & Warehouse",
    Icon: Package,
    color: "text-sky-600",
    bg: "bg-sky-50 dark:bg-sky-500/10",
    border: "border-sky-200 dark:border-sky-500/20",
    modules: [
      { label: "Inventory Management", locked: true, icon: Package         },
      { label: "Warehouse Management", locked: true, icon: Warehouse       },
      { label: "Stock Transfers",       locked: true, icon: ArrowLeftRight  },
      { label: "Stock Adjustments",     locked: true, icon: Sliders         },
      { label: "Wastage Management",    locked: true, icon: Trash2          },
    ],
  },
  {
    id: "procurement",
    label: "Procurement",
    Icon: ShoppingCart,
    color: "text-emerald-600",
    bg: "bg-emerald-50 dark:bg-emerald-500/10",
    border: "border-emerald-200 dark:border-emerald-500/20",
    modules: [
      { label: "Vendors",           locked: true, icon: Store        },
      { label: "Purchase Requests", locked: true, icon: FileText      },
      { label: "Purchase Orders",   locked: true, icon: ShoppingCart  },
      { label: "Goods Receiving",   locked: true, icon: PackageCheck  },
    ],
  },
  {
    id: "finance",
    label: "Accounts & Finance",
    Icon: DollarSign,
    color: "text-amber-600",
    bg: "bg-amber-50 dark:bg-amber-500/10",
    border: "border-amber-200 dark:border-amber-500/20",
    modules: [
      { label: "Revenue Management",  locked: true, icon: LineChart    },
      { label: "Expenses",            locked: true, icon: Receipt      },
      { label: "Accounts Payable",    locked: true, icon: CreditCard   },
      { label: "Accounts Receivable", locked: true, icon: Building     },
      { label: "Bank Reconciliation", locked: true, icon: RefreshCw    },
      { label: "VAT Reports",         locked: true, icon: FileBarChart },
      { label: "Profit & Loss",       locked: true, icon: BarChart3    },
      { label: "Balance Sheet",       locked: true, icon: ClipboardList},
    ],
  },
  {
    id: "analytics",
    label: "Sales & Analytics",
    Icon: BarChart3,
    color: "text-rose-600",
    bg: "bg-rose-50 dark:bg-rose-500/10",
    border: "border-rose-200 dark:border-rose-500/20",
    modules: [
      { label: "Sales Reports",           locked: true, icon: FileBarChart },
      { label: "Revenue Analytics",       locked: true, icon: LineChart    },
      { label: "Restaurant Performance",  locked: true, icon: Star         },
      { label: "Product Performance",     locked: true, icon: BarChart3    },
      { label: "Inventory Analytics",     locked: true, icon: Package      },
      { label: "Executive Reports",       locked: true, icon: Award        },
    ],
  },
  {
    id: "hr",
    label: "Human Resources",
    Icon: Users,
    color: "text-purple-600",
    bg: "bg-purple-50 dark:bg-purple-500/10",
    border: "border-purple-200 dark:border-purple-500/20",
    modules: [
      { label: "Employee Management",   locked: true, icon: UserCircle  },
      { label: "Attendance Management", locked: true, icon: UserCheck   },
      { label: "Shift Scheduling",      locked: true, icon: Calendar    },
      { label: "Leave Management",      locked: true, icon: Clock2      },
      { label: "Payroll Management",    locked: true, icon: CreditCard  },
      { label: "Performance Tracking",  locked: true, icon: Award       },
    ],
  },
  {
    id: "delivery",
    label: "Delivery Integrations",
    Icon: Truck,
    color: "text-teal-600",
    bg: "bg-teal-50 dark:bg-teal-500/10",
    border: "border-teal-200 dark:border-teal-500/20",
    modules: [
      { label: "Talabat Integration", locked: true, icon: Bike         },
      { label: "Jahez Integration",   locked: true, icon: Truck        },
      { label: "Delivery Orders",     locked: true, icon: ListOrdered  },
      { label: "Menu Synchronization",locked: true, icon: RefreshCw    },
      { label: "Delivery Analytics",  locked: true, icon: BarChart3    },
    ],
  },
  {
    id: "crm",
    label: "CRM & Loyalty",
    Icon: Heart,
    color: "text-pink-600",
    bg: "bg-pink-50 dark:bg-pink-500/10",
    border: "border-pink-200 dark:border-pink-500/20",
    modules: [
      { label: "Customer Management", locked: true, icon: UserCircle    },
      { label: "Loyalty Program",     locked: true, icon: Gift          },
      { label: "Membership Plans",    locked: true, icon: Ticket        },
      { label: "Customer Feedback",   locked: true, icon: MessageSquare },
    ],
  },
  {
    id: "admin",
    label: "Administration",
    Icon: Shield,
    color: "text-cyan-600",
    bg: "bg-cyan-50 dark:bg-cyan-500/10",
    border: "border-cyan-200 dark:border-cyan-500/20",
    modules: [
      { label: "User Management",    locked: true, icon: UserCog         },
      { label: "Roles & Permissions",locked: true, icon: KeyRound        },
      { label: "Activity Logs",      locked: true, icon: ClipboardList   },
      { label: "System Settings",    locked: true, icon: SlidersHorizontal},
    ],
  },
];

export default function DashboardOperations() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const handleLocked = (label: string) => {
    toast({
      title: "Module Locked",
      description: `${label} is not available in the current plan. Contact your administrator to unlock.`,
    });
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto pb-20 animate-in fade-in duration-500">
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5">
        {SECTIONS.map((section) => (
          <div
            key={section.id}
            className={`rounded-2xl border ${section.border} ${section.bg} p-4`}
          >
            {/* Section header */}
            <div className="flex items-center gap-2 mb-3">
              <div className={`h-8 w-8 rounded-xl flex items-center justify-center ${section.bg} border ${section.border}`}>
                <section.Icon className={`h-4 w-4 ${section.color}`} />
              </div>
              <span className={`text-sm font-semibold ${section.color}`}>{section.label}</span>
            </div>

            {/* Module items */}
            <div className="space-y-1">
              {section.modules.map((mod) => {
                const ModIcon = mod.icon;
                if (mod.locked) {
                  return (
                    <button
                      key={mod.label}
                      onClick={() => handleLocked(mod.label)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-background/60 border border-border/40 text-muted-foreground/50 cursor-not-allowed text-left"
                    >
                      <ModIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="flex-1 text-xs">{mod.label}</span>
                      <Lock className="h-3 w-3 shrink-0" />
                    </button>
                  );
                }
                return (
                  <button
                    key={mod.label}
                    onClick={() => mod.href && setLocation(mod.href)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-background border border-border/60 hover:border-border hover:shadow-sm text-foreground cursor-pointer text-left transition-all group"
                  >
                    <ModIcon className={`h-3.5 w-3.5 shrink-0 ${section.color}`} />
                    <span className="flex-1 text-xs font-medium">{mod.label}</span>
                    <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
