import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocationContext, LOCATION_NAMES, type LocationName } from "@/context/location-context";
import { LocationGuard } from "@/components/location-guard";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import {
  Flame, UtensilsCrossed, Utensils, Leaf, Droplets, Sandwich, IceCream, Coffee,
  Star, Tag, ChevronLeft, Search, Bell, Settings, Clock, User, Users,
  Plus, Minus, Trash2, ChefHat, ReceiptText, X, CreditCard,
  Banknote, Wallet, Merge, SplitSquareHorizontal, ArrowLeftRight, Printer,
  CheckCircle2, Phone, Gift, Pause, Play, Zap, AlertCircle,
  Table2, ClipboardList, LogOut, ShoppingBag, ChevronDown,
  BookOpen, Save, UserCheck, MapPin, Send, Building2, Globe
} from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";

// ─── Types ────────────────────────────────────────────────────────────────────
type OverlayType = "tables" | "orders" | "kitchen" | "customers" | "payment" | "shift" | "discount" | "instructions" | "split" | "transfer" | "receipt" | "reservations" | null;
type PaymentMode = "single" | "mixed";
type TableStatus = "available" | "occupied" | "reserved" | "cleaning" | "disabled";
type KitchenStatus = "pending" | "preparing" | "ready" | "served";
type OrderType = "dine-in" | "takeaway" | "delivery";
type PosMode = "cashier" | "waiter";

interface PosItem {
  id: string; code: string; name: string; price: number; category: string; vatTreatment?: "standard" | "zero" | null;
  image: string; available: boolean; popular: boolean; veg: boolean;
}
interface CartItem { item: PosItem; qty: number; note: string; }
interface MockTable {
  id: number; dbId?: string; location?: string; name: string; capacity: number; status: TableStatus;
  waiter?: string; covers?: number; since?: string;
}
interface RunningOrder {
  id: string; orderNum: string; table: string; waiter: string;
  status: KitchenStatus; time: string; total: number; items: number;
}
interface Customer {
  id: string; name: string; phone: string; points: number;
  type: "member" | "walkin" | "corporate";
}
interface ConfiguredPaymentMethod {
  id: string; name: string; type: string; enabled: boolean; sortOrder: number;
}
interface TenderDraft {
  key: string; paymentMethodId: string; amount: string; tenderedAmount: string; reference: string;
}

// ─── Mock Data ────────────────────────────────────────────────────────────────
const CURRENT_WAITER = "Ahmed Hassan";
const CURRENT_SHIFT  = "Morning Shift";

const POS_ITEMS: PosItem[] = [
  { id:"g1",  code:"GR001", name:"Mixed Grill Platter",   price:8.500, category:"Grills",      image:"https://images.unsplash.com/photo-1544025162-d76694265947?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"g2",  code:"GR002", name:"Grilled Hammour",       price:6.000, category:"Grills",      image:"https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"g3",  code:"GR003", name:"Chicken Tikka",         price:4.500, category:"Grills",      image:"https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"g4",  code:"GR004", name:"Grilled Prawns",        price:7.500, category:"Grills",      image:"https://images.unsplash.com/photo-1569172131007-4954763443d2?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"g5",  code:"GR005", name:"Lamb Chops",            price:9.000, category:"Grills",      image:"https://images.unsplash.com/photo-1558030006-450675393462?w=300&q=80&fit=crop", available:false, popular:false, veg:false },
  { id:"g6",  code:"GR006", name:"Grilled Salmon",        price:8.000, category:"Grills",      image:"https://images.unsplash.com/photo-1467003909585-2f8a72700288?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"m1",  code:"MC001", name:"Chicken Machboos",      price:3.500, category:"Main Course", image:"https://images.unsplash.com/photo-1596797038530-2c107229654b?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"m2",  code:"MC002", name:"Lamb Ouzi",             price:5.500, category:"Main Course", image:"https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"m3",  code:"MC003", name:"Kabsa Rice",            price:4.500, category:"Main Course", image:"https://images.unsplash.com/photo-1633945274417-e82dfcc6fcf7?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"m4",  code:"MC004", name:"Thareed",               price:4.000, category:"Main Course", image:"https://images.unsplash.com/photo-1574484284002-952d92456975?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"m5",  code:"MC005", name:"Chicken Harees",        price:3.000, category:"Main Course", image:"https://images.unsplash.com/photo-1642501964867-9ff7f4a09784?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"m6",  code:"MC006", name:"Margoog",               price:4.200, category:"Main Course", image:"https://images.unsplash.com/photo-1547592166-23ac45744acd?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"a1",  code:"AP001", name:"Hummus & Bread",        price:1.500, category:"Appetizers",  image:"https://images.unsplash.com/photo-1637949907734-d5583aa35b41?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"a2",  code:"AP002", name:"Stuffed Vine Leaves",   price:2.500, category:"Appetizers",  image:"https://images.unsplash.com/photo-1606335543042-57c525922933?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"a3",  code:"AP003", name:"Mutabbal",              price:1.500, category:"Appetizers",  image:"https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"a4",  code:"AP004", name:"Samboosa",              price:1.200, category:"Appetizers",  image:"https://images.unsplash.com/photo-1601050690597-df0568f70950?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"sl1", code:"SL001", name:"Fattoush Salad",        price:1.800, category:"Salads",      image:"https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"sl2", code:"SL002", name:"Caesar Salad",          price:2.200, category:"Salads",      image:"https://images.unsplash.com/photo-1550304943-4f24f54ddde9?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"sl3", code:"SL003", name:"Tabbouleh",             price:1.800, category:"Salads",      image:"https://images.unsplash.com/photo-1555243896-c709bfa0b564?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"so1", code:"SP001", name:"Lentil Soup",           price:1.200, category:"Soups",       image:"https://images.unsplash.com/photo-1547592166-23ac45744acd?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"so2", code:"SP002", name:"Chicken Soup",          price:1.500, category:"Soups",       image:"https://images.unsplash.com/photo-1608500218890-c4bd60c70c8e?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"so3", code:"SP003", name:"Lamb Shurba",           price:1.800, category:"Soups",       image:"https://images.unsplash.com/photo-1616299915952-04c803388e5f?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"sw1", code:"SW001", name:"Shawarma Wrap",         price:1.800, category:"Sandwiches",  image:"https://images.unsplash.com/photo-1561651823-34feb02250e4?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"sw2", code:"SW002", name:"Falafel Wrap",          price:1.500, category:"Sandwiches",  image:"https://images.unsplash.com/photo-1529006557810-274b9b2fc783?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"sw3", code:"SW003", name:"Grilled Chicken Wrap",  price:2.200, category:"Sandwiches",  image:"https://images.unsplash.com/photo-1600861194802-a2b11076bc51?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"d1",  code:"DS001", name:"Kunafa",                price:2.000, category:"Desserts",    image:"https://images.unsplash.com/photo-1579649032893-cb7e19da9de8?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"d2",  code:"DS002", name:"Luqaimat",              price:1.500, category:"Desserts",    image:"https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"d3",  code:"DS003", name:"Umm Ali",               price:2.200, category:"Desserts",    image:"https://images.unsplash.com/photo-1547516453-01c9910aafbf?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"d4",  code:"DS004", name:"Baklava",               price:1.800, category:"Desserts",    image:"https://images.unsplash.com/photo-1482930172332-2293d7138235?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"bv1", code:"BV001", name:"Karak Tea",             price:0.500, category:"Beverages",   image:"https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"bv2", code:"BV002", name:"Arabic Coffee",         price:0.300, category:"Beverages",   image:"https://images.unsplash.com/photo-1773106287475-6a7c1b3e1e13?w=300&q=80&fit=crop", available:true,  popular:true,  veg:true  },
  { id:"bv3", code:"BV003", name:"Fresh Orange Juice",    price:1.200, category:"Beverages",   image:"https://images.unsplash.com/photo-1534353473418-4cfa0c56d47a?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"bv4", code:"BV004", name:"Laban",                 price:0.600, category:"Beverages",   image:"https://images.unsplash.com/photo-1563227812-0ea4c22e6cc5?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"bv5", code:"BV005", name:"Jallab",                price:1.000, category:"Beverages",   image:"https://images.unsplash.com/photo-1544145945-f90425340c7e?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"bv6", code:"BV006", name:"Mineral Water",         price:0.300, category:"Beverages",   image:"https://images.unsplash.com/photo-1548839140-29a749e1cf4d?w=300&q=80&fit=crop", available:true,  popular:false, veg:true  },
  { id:"of1", code:"OF001", name:"Lunch Set",             price:5.900, category:"Offers",      image:"https://images.unsplash.com/photo-1547592166-23ac45744acd?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"of2", code:"OF002", name:"Family Meal",           price:18.000, category:"Offers",     image:"https://images.unsplash.com/photo-1544025162-d76694265947?w=300&q=80&fit=crop", available:true,  popular:true,  veg:false },
  { id:"of3", code:"OF003", name:"Business Lunch",        price:7.500, category:"Offers",      image:"https://images.unsplash.com/photo-1596797038530-2c107229654b?w=300&q=80&fit=crop", available:true,  popular:false, veg:false },
  { id:"of4", code:"OF004", name:"Weekend BBQ Package",   price:22.000, category:"Offers",     image:"https://images.unsplash.com/photo-1558030006-450675393462?w=300&q=80&fit=crop", available:false, popular:false, veg:false },
];

const FAVORITES_IDS = ["g1","g3","m1","m3","a1","a4","sl1","d1","d2","bv1","bv2","of1"];

const CATEGORIES = [
  { id:"Favorites",   icon:Star,            accent:"#F59E0B" },
  { id:"Offers",      icon:Tag,             accent:"#EF4444" },
  { id:"Grills",      icon:Flame,           accent:"#F97316" },
  { id:"Main Course", icon:UtensilsCrossed, accent:"#8B5CF6" },
  { id:"Appetizers",  icon:Utensils,        accent:"#14B8A6" },
  { id:"Salads",      icon:Leaf,            accent:"#22C55E" },
  { id:"Soups",       icon:Droplets,        accent:"#0EA5E9" },
  { id:"Sandwiches",  icon:Sandwich,        accent:"#EAB308" },
  { id:"Desserts",    icon:IceCream,        accent:"#EC4899" },
  { id:"Beverages",   icon:Coffee,          accent:"#06B6D4" },
];

const MOCK_TABLES: MockTable[] = [
  { id:1,  name:"T-01", capacity:4,  status:"available" },
  { id:2,  name:"T-02", capacity:4,  status:"occupied",  waiter:"Ahmed Hassan",    covers:3, since:"11:40" },
  { id:3,  name:"T-03", capacity:6,  status:"occupied",  waiter:"Sara Al-Khalifa", covers:5, since:"12:10" },
  { id:4,  name:"T-04", capacity:2,  status:"reserved" },
  { id:5,  name:"T-05", capacity:4,  status:"available" },
  { id:6,  name:"T-06", capacity:8,  status:"occupied",  waiter:"Mohammed Al-Baker", covers:6, since:"12:30" },
  { id:7,  name:"T-07", capacity:4,  status:"cleaning" },
  { id:8,  name:"T-08", capacity:4,  status:"available" },
  { id:9,  name:"T-09", capacity:6,  status:"occupied",  waiter:"Fatima Nasser",  covers:2, since:"13:05" },
  { id:10, name:"T-10", capacity:4,  status:"available" },
  { id:11, name:"T-11", capacity:10, status:"reserved" },
  { id:12, name:"T-12", capacity:4,  status:"occupied",  waiter:"Ali Mahmoud",    covers:4, since:"12:55" },
  { id:13, name:"T-13", capacity:4,  status:"available" },
  { id:14, name:"T-14", capacity:6,  status:"cleaning" },
  { id:15, name:"T-15", capacity:4,  status:"available" },
  { id:16, name:"T-16", capacity:8,  status:"occupied",  waiter:"Noor Ibrahim",   covers:7, since:"11:20" },
  { id:17, name:"T-17", capacity:4,  status:"disabled" },
  { id:18, name:"T-18", capacity:6,  status:"disabled" },
];

const MOCK_RUNNING_ORDERS: RunningOrder[] = [
  { id:"o1", orderNum:"#1042", table:"T-02", waiter:"Ahmed Hassan",     status:"preparing", time:"12:10", total:18.750, items:5  },
  { id:"o2", orderNum:"#1043", table:"T-03", waiter:"Sara Al-Khalifa",  status:"ready",     time:"12:25", total:32.500, items:8  },
  { id:"o3", orderNum:"#1044", table:"T-06", waiter:"Mohammed Al-Baker",status:"pending",   time:"12:31", total:45.000, items:12 },
  { id:"o4", orderNum:"#1045", table:"T-09", waiter:"Fatima Nasser",    status:"served",    time:"13:05", total:12.200, items:3  },
  { id:"o5", orderNum:"#1046", table:"T-12", waiter:"Ali Mahmoud",      status:"preparing", time:"12:56", total:27.800, items:7  },
  { id:"o6", orderNum:"#1047", table:"T-16", waiter:"Noor Ibrahim",     status:"ready",     time:"11:22", total:58.900, items:15 },
];

const MOCK_CUSTOMERS: Customer[] = [
  { id:"c1", name:"Mohammed Al-Ali",   phone:"+973 3300 1100", points:1250, type:"member"    },
  { id:"c2", name:"Fatima Al-Qasim",   phone:"+973 3311 2200", points:780,  type:"member"    },
  { id:"c3", name:"Ahmed Salman",      phone:"+973 3322 3300", points:0,    type:"walkin"    },
  { id:"c4", name:"Gulf Catering Co.", phone:"+973 1700 0011", points:4200, type:"corporate" },
  { id:"c5", name:"Noor Al-Khalifa",   phone:"+973 3344 5500", points:320,  type:"member"    },
  { id:"c6", name:"Walk-In Customer",  phone:"—",              points:0,    type:"walkin"    },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtBHD = (n: number) =>
  `BHD ${n.toFixed(3).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
const isBhdMilli = (amount: number) =>
  Number.isFinite(amount) && Math.abs(amount * 1000 - Math.round(amount * 1000)) < 0.00001;

const TABLE_STATUS_STYLE: Record<TableStatus, { card: string; dot: string; label: string }> = {
  available: { card:"border-emerald-200 bg-emerald-50",  dot:"bg-emerald-500", label:"text-emerald-700" },
  occupied:  { card:"border-red-200 bg-red-50",          dot:"bg-red-500",     label:"text-red-700"     },
  reserved:  { card:"border-amber-200 bg-amber-50",      dot:"bg-amber-400",   label:"text-amber-700"   },
  cleaning:  { card:"border-blue-200 bg-blue-50",        dot:"bg-blue-500",    label:"text-blue-700"    },
  disabled:  { card:"border-gray-200 bg-gray-100",       dot:"bg-gray-400",    label:"text-gray-500"    },
};

const KITCHEN_COLORS: Record<KitchenStatus, { bg: string; text: string; border: string }> = {
  pending:   { bg:"bg-gray-100",   text:"text-gray-700",   border:"border-gray-300"   },
  preparing: { bg:"bg-amber-50",   text:"text-amber-800",  border:"border-amber-300"  },
  ready:     { bg:"bg-green-50",   text:"text-green-800",  border:"border-green-300"  },
  served:    { bg:"bg-violet-50",  text:"text-violet-800", border:"border-violet-300" },
};

const KITCHEN_BADGE: Record<KitchenStatus, string> = {
  pending:   "bg-gray-200 text-gray-700",
  preparing: "bg-amber-100 text-amber-800",
  ready:     "bg-green-100 text-green-800",
  served:    "bg-violet-100 text-violet-800",
};

// ─── Live clock ───────────────────────────────────────────────────────────────
function LiveClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="text-right leading-tight">
      <div className="text-sm font-bold text-gray-900 tabular-nums">
        {now.toLocaleTimeString("en-BH", { hour:"2-digit", minute:"2-digit", second:"2-digit", timeZone:"Asia/Bahrain" })}
      </div>
      <div className="text-[10px] text-gray-400 mt-0.5">
        {now.toLocaleDateString("en-BH", { weekday:"short", day:"numeric", month:"short", year:"numeric", timeZone:"Asia/Bahrain" })}
      </div>
    </div>
  );
}

// ─── Numpad ───────────────────────────────────────────────────────────────────
function Numpad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const keys = ["1","2","3","4","5","6","7","8","9",".","0","⌫"];
  const press = (k: string) => {
    if (k === "⌫") { onChange(value.slice(0, -1) || "0"); return; }
    if (k === "." && value.includes(".")) return;
    const next = value === "0" && k !== "." ? k : value + k;
    onChange(next);
  };
  return (
    <div className="grid grid-cols-3 gap-2">
      {keys.map(k => (
        <button key={k} onClick={() => press(k)}
          className="h-10 rounded-xl bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-900 font-bold text-base transition-colors border border-gray-200">
          {k}
        </button>
      ))}
    </div>
  );
}

// ─── Overlay shell ────────────────────────────────────────────────────────────
function OverlayPanel({ title, icon: Icon, iconColor = "text-gray-600", onClose, children, maxW = "max-w-xl" }:
  { title: string; icon: any; iconColor?: string; onClose: () => void; children: React.ReactNode; maxW?: string }) {
  return (
    <div className={`bg-white rounded-3xl border border-gray-200 shadow-2xl w-full ${maxW} flex flex-col max-h-[90dvh] min-h-0 overflow-hidden`}>
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
        <div className="flex items-center gap-2.5">
          <Icon className={`w-5 h-5 ${iconColor}`} />
          <span className="font-bold text-gray-900 text-base">{title}</span>
        </div>
        <button onClick={onClose}
          className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-700 transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>
      {children}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function PosTerminal() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { selectedLocation, setSelectedLocation, addRevenue } = useLocationContext();
  const queryClient = useQueryClient();

  const [cart, setCart]                 = useState<CartItem[]>([]);
  const [qrRequestId, setQrRequestId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("qrRequest"));
  const loadedQrRequest = useRef<string | null>(null);
  const { data: qrRequests = [] } = useQuery({
    queryKey: ["qr-order-requests"], queryFn: api.qrOrders.list, enabled: !!qrRequestId, refetchInterval: 10_000,
  });
  const [activeCategory, setActiveCategory] = useState("Favorites");
  const [searchQuery, setSearchQuery]   = useState("");
  const [overlay, setOverlay]           = useState<OverlayType>(null);
  const [selectedTable, setSelectedTable]   = useState<MockTable | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [orderType, setOrderType]       = useState<OrderType>("dine-in");
  const [discount, setDiscount]         = useState(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("single");
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState("");
  const [cashTendered, setCashTendered] = useState("0");
  const [paymentReference, setPaymentReference] = useState("");
  const [splitTenders, setSplitTenders] = useState<TenderDraft[]>([]);
  const [paymentError, setPaymentError] = useState("");
  const [heldOrders, setHeldOrders]     = useState<{ label: string; cart: CartItem[] }[]>([]);
  const [instructionItemId, setInstructionItemId] = useState<string | null>(null);
  const [instructionText, setInstructionText]     = useState("");
  const [splitPeople, setSplitPeople]             = useState(2);
  const [posMode, setPosMode]           = useState<PosMode>("cashier");
  const [guestCount, setGuestCount]     = useState(1);
  const [orderStartTime]                = useState(() => new Date().toLocaleTimeString("en-BH", { hour:"2-digit", minute:"2-digit", timeZone:"Asia/Bahrain" }));
  const [notifOpen, setNotifOpen]       = useState(false);
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);
  const [showOutletName, setShowOutletName] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // ── Live data from DB ──────────────────────────────────────────────────────
  const { data: rawPosItems = [] } = useQuery({ queryKey: ["menu-items"], queryFn: api.menu.items, staleTime: 60_000 });
  const { data: taxSettings, isLoading: taxLoading, isError: taxError } = useQuery({
    queryKey: ["tax-settings"],
    queryFn: api.settings.tax,
    staleTime: 60_000,
  });
  const {
    data: rawPaymentMethods = [],
    isLoading: paymentMethodsLoading,
    isError: paymentMethodsError,
  } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: api.paymentMethods.list,
    staleTime: 30_000,
  });
  const paymentMethods: ConfiguredPaymentMethod[] = (rawPaymentMethods as any[])
    .filter(method => method.enabled)
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
  useEffect(() => {
    if (!paymentMethods.length) {
      if (selectedPaymentMethodId) setSelectedPaymentMethodId("");
      return;
    }
    if (!paymentMethods.some(method => method.id === selectedPaymentMethodId)) {
      setSelectedPaymentMethodId(paymentMethods[0].id);
    }
  }, [paymentMethods, selectedPaymentMethodId]);
  const POS_ITEMS: PosItem[] = (() => {
    const countPerCat: Record<string, number> = {};
    return (rawPosItems as any[]).filter((i: any) => i.available !== false).map((i: any) => {
      const cat = i.categoryName ?? "Menu";
      if (!countPerCat[cat]) countPerCat[cat] = 0;
      const popular = countPerCat[cat]++ < 2;
      return { id: i.id, code: i.id, name: i.name, price: Number(i.price), category: cat, vatTreatment: i.vatTreatment ?? null, image: i.image ?? "", available: true, popular, veg: false };
    });
  })();
  const FAVORITES_IDS = POS_ITEMS.filter(i => i.popular).map(i => i.id);

  const { data: rawDbTables = [] } = useQuery({ queryKey: ["restaurant-tables", "all"], queryFn: () => api.tables.list("all"), staleTime: 30_000 });
  const allDbTables = useMemo<MockTable[]>(() => (rawDbTables as any[]).map((t: any, idx: number) => ({
    id: idx + 1,
    dbId: t.id,
    location: t.location,
    name: `T-${t.number}`,
    capacity: t.capacity,
    status: (t.status === "Available" ? "available" : t.status === "Occupied" ? "occupied" : t.status === "Reserved" ? "reserved" : "available") as TableStatus,
    waiter: undefined, covers: undefined, since: t.seated ?? undefined,
  })), [rawDbTables]);
  const MOCK_TABLES = useMemo(() => selectedLocation === "all"
    ? allDbTables
    : allDbTables.filter(table => table.location === selectedLocation), [allDbTables, selectedLocation]);
  useEffect(() => {
    if (!qrRequestId || loadedQrRequest.current === qrRequestId || !rawPosItems.length || !rawDbTables.length) return;
    const request = qrRequests.find(row => row.id === qrRequestId);
    if (!request) return;
    const table = allDbTables.find(row => row.dbId === request.tableId && row.location === request.branch);
    const requestedCart = request.items.map(line => ({ item: POS_ITEMS.find(item => item.id === line.itemId), qty: line.quantity }));
    if (!table || requestedCart.some(line => !line.item)) {
      setPaymentError("This QR request contains an unavailable item or table. Reject it and ask the customer to order again.");
      return;
    }
    setCart(requestedCart as CartItem[]);
    setSelectedTable(table);
    if ((LOCATION_NAMES as readonly string[]).includes(request.branch)) setSelectedLocation(request.branch as LocationName);
    setDiscount(0); setOrderType("dine-in"); loadedQrRequest.current = qrRequestId;
  }, [qrRequestId, qrRequests, rawPosItems, rawDbTables, allDbTables]);

  const { data: rawOrders = [] } = useQuery({ queryKey: ["pos-orders", "all"], queryFn: () => api.orders.list("all"), staleTime: 15_000 });
  const MOCK_RUNNING_ORDERS: RunningOrder[] = (rawOrders as any[])
    .filter((o: any) => o.status === "Serving" || o.status === "Preparing")
    .map((o: any) => ({
      id: o.id, orderNum: o.orderNo ?? o.id,
      table: o.tableNo ? `T-${o.tableNo}` : "Takeaway",
      waiter: "Staff", status: "preparing" as KitchenStatus,
      time: "", total: Number(o.amount), items: 1,
    }));

  const { data: rawCustomers = [] } = useQuery({ queryKey: ["customers"], queryFn: api.customers.list, staleTime: 60_000 });
  const MOCK_CUSTOMERS: Customer[] = (rawCustomers as any[]).map((c: any) => ({
    id: String(c.id ?? c.customerId ?? ""),
    name: c.name ?? c.customerName ?? "Unknown",
    phone: c.phone ?? c.contactPhone ?? "—",
    points: 0,
    type: "walkin" as const,
  }));

  // Map T-XX name → DB row id (e.g. "T-01" → "hoora-t01") for PATCH after checkout
  const tableNameToDbId: Record<string, string> = {};
  (rawDbTables as any[]).forEach((t: any) => { tableNameToDbId[`T-${t.number}`] = t.id; });

  // ── Order completion mutation ───────────────────────────────────────────────
  const [orderSuccess, setOrderSuccess] = useState(false);

  const completeOrderMutation = useMutation({
    mutationFn: async () => {
      if (qrRequestId && loadedQrRequest.current !== qrRequestId) throw new Error("The QR request is unavailable or still loading. No sale was saved.");
      const location = selectedTable?.location ?? (selectedLocation === "all" ? "" : selectedLocation);
      if (!location) throw new Error("Select a branch before taking payment.");
      if (selectedTable?.location && selectedLocation !== "all" && selectedTable.location !== selectedLocation) {
        throw new Error("The selected table belongs to another branch. Choose a table at the selected branch.");
      }
      const tableNo  = selectedTable?.name ?? "Takeaway";
      const orderAmount = checkoutTotal;
      const payments = paymentMode === "single"
        ? [{
            paymentMethodId: selectedPaymentMethodId,
            amount: orderAmount,
            tenderedAmount: selectedPaymentMethod?.type === "cash" ? Number(cashTendered) : orderAmount,
            reference: paymentReference.trim() || undefined,
          }]
        : splitTenders.map(tender => ({
            paymentMethodId: tender.paymentMethodId,
            amount: Number(tender.amount),
            tenderedAmount: paymentMethods.find(method => method.id === tender.paymentMethodId)?.type === "cash"
              ? Number(tender.tenderedAmount || tender.amount)
              : Number(tender.amount),
            reference: tender.reference.trim() || undefined,
          }));
      const tableId = selectedTable ? (selectedTable.dbId ?? tableNameToDbId[selectedTable.name]) : undefined;
      const saved = await api.orders.create({
        ...(qrRequestId ? { qrRequestId } : {}),
        location, tableNo, tableId, amount: orderAmount, status: "Served", paymentMode, payments,
        orderType,
        items: cart.map(({ item, qty }) => ({
          itemId: item.id,
          name: item.name,
          quantity: qty,
          unitPrice: roundMilli(item.price),
          lineTotal: roundMilli(item.price * qty),
          category: item.category,
          vatTreatment: item.vatTreatment,
          taxRate: taxRateForItem(item),
          taxAmount: roundMilli(item.price * qty * taxRateForItem(item) / 100),
        })),
        subtotal: roundMilli(subtotal),
        discount: roundMilli(discountAmt),
        vat: roundMilli(vatAmt),
        serviceCharge: roundMilli(serviceAmt),
        discountPercent: discount,
        taxSnapshot: {
          vatRegistered, vatRate, vatInclusive, applyVatToServiceCharge, applyVatToDelivery,
          menuItemVatTreatments: cart.map(({ item }) => ({ itemId: item.id, vatTreatment: item.vatTreatment })),
        },
        calculationSnapshot: { subtotal: roundMilli(subtotal), discount: roundMilli(discountAmt), vat: roundMilli(vatAmt), serviceCharge: roundMilli(serviceAmt), total: orderAmount },
      });
      return saved;
    },
    onSuccess: (saved: any) => {
      setQrRequestId(null); loadedQrRequest.current = null;
      window.history.replaceState(null, "", window.location.pathname);
      queryClient.invalidateQueries();
      if (saved.financePosting?.status === "NeedsReview" || saved.costPosting?.status === "NeedsReview") {
        toast({ title: "Sale saved — accounting review required",
          description: saved.financePosting?.reason || saved.costPosting?.reason || "Check Finance → Chart of Accounts → Posting review." });
      }
      const authoritativeAmount = Number(saved?.amount ?? saved?.total ?? checkoutTotal);
      addRevenue(saved?.location ?? selectedTable?.location ?? selectedLocation, authoritativeAmount);
      queryClient.invalidateQueries({ queryKey: ["pos-orders"] });
      queryClient.invalidateQueries({ queryKey: ["restaurant-tables"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["pos-payment-totals"] });
      queryClient.invalidateQueries({ queryKey: ["report-payment-totals"] });
      queryClient.invalidateQueries({ queryKey: ["cash-closings"] });
      queryClient.invalidateQueries({ queryKey: ["revenue-management"] });
      queryClient.invalidateQueries({ queryKey: ["vat-reports"] });
      setOrderSuccess(true);
      setTimeout(() => {
        setOrderSuccess(false);
        setOverlay(null);
        clearCart();
      }, 1800);
    },
    onError: (error: Error) => setPaymentError(error.message || "The order could not be saved."),
  });

  // ── Computed ────────────────────────────────────────────────────────────────
  const vat = taxSettings?.vat ?? {};
  const service = taxSettings?.service ?? {};
  const vatRegistered = vat.vatRegistered === true;
  const vatRate = Number(vat.vatRate ?? 0);
  const vatInclusive = !!vat.vatInclusive;
  const applyVatToServiceCharge = vat.applyVatToServiceCharge === true;
  const applyVatToDelivery = vat.applyVatToDelivery === true;
  const taxRateForItem = (item: Pick<PosItem, "vatTreatment">) =>
    item.vatTreatment === "zero" ? 0 : item.vatTreatment === "standard" ? (vatRegistered ? vatRate : 0) : 0;
  const toMilli = (n: number) => Math.round((n + Number.EPSILON) * 1000);
  const roundMilli = (n: number) => toMilli(n) / 1000;
  const saleLines = cart.map(({ item, qty }) => {
    const unitPrice = roundMilli(item.price);
    const lineTotalMilli = toMilli(unitPrice * qty);
    return { unitPrice, lineTotalMilli, itemId: item.id, vatTreatment: item.vatTreatment };
  });
  const subtotalMilli = saleLines.reduce((sum, line) => sum + line.lineTotalMilli, 0);
  const subtotal = subtotalMilli / 1000;
  const discountMilli = Math.min(subtotalMilli, toMilli(subtotal * discount / 100));
  const discountAmt = discountMilli / 1000;
  let remainingDiscountMilli = discountMilli;
  const discountedLines = saleLines.map((line, index) => {
    const allocatedDiscountMilli = index === saleLines.length - 1 || subtotalMilli === 0
      ? remainingDiscountMilli
      : Math.min(remainingDiscountMilli, Math.round(discountMilli * line.lineTotalMilli / subtotalMilli));
    remainingDiscountMilli -= allocatedDiscountMilli;
    return { ...line, discountedMilli: Math.max(0, line.lineTotalMilli - allocatedDiscountMilli) };
  });
  const discountedSubtotal = subtotal - discountAmt;
  const itemVatMilli = vatRegistered && (orderType !== "delivery" || applyVatToDelivery)
    ? discountedLines.reduce((sum, line) => {
        const rate = line.vatTreatment === "zero" ? 0 : line.vatTreatment === "standard" ? vatRate : 0;
        const discountedBase = line.discountedMilli / 1000;
        const lineVat = vatInclusive
          ? discountedBase * rate / (100 + rate)
          : discountedBase * rate / 100;
        return sum + toMilli(lineVat);
      }, 0)
    : 0;
  const vatAmt = itemVatMilli / 1000;
  const serviceApplies = service.serviceChargeEnabled === true && (
    orderType === "dine-in" ||
    (orderType === "takeaway" && service.applyToTakeaway === true) ||
    (orderType === "delivery" && service.applyToDelivery === true)
  );
  const serviceRate = Number(service.serviceChargeRate ?? 0);
  const serviceAmt = serviceApplies ? roundMilli(discountedSubtotal * serviceRate / 100) : 0;
  const serviceVat = vatRegistered && applyVatToServiceCharge ? roundMilli(serviceAmt * vatRate / 100) : 0;
  const total = roundMilli(discountedSubtotal + (vatInclusive ? 0 : vatAmt) + serviceAmt + serviceVat);
  const checkoutTotal = total;
  const tendered     = parseFloat(cashTendered) || 0;
  const selectedPaymentMethod = paymentMethods.find(method => method.id === selectedPaymentMethodId);
  const cashChange = selectedPaymentMethod?.type === "cash" ? Math.max(0, tendered - checkoutTotal) : 0;
  const splitAllocated = splitTenders.reduce((sum, tender) => sum + (Number(tender.amount) || 0), 0);
  const splitChange = splitTenders.reduce((sum, tender) => {
    const method = paymentMethods.find(candidate => candidate.id === tender.paymentMethodId);
    return sum + (method?.type === "cash"
      ? Math.max(0, (Number(tender.tenderedAmount || tender.amount) || 0) - (Number(tender.amount) || 0))
      : 0);
  }, 0);
  const paymentValidationMessage = (() => {
    if (taxLoading) return "Loading tax settings…";
    if (taxError || !taxSettings) return "Tax settings could not be loaded. Try again before completing checkout.";
    if (cart.some(({ item }) => item.vatTreatment !== "standard" && item.vatTreatment !== "zero")) {
      return "Set each item's tax rate in Menu Management before checkout.";
    }
    if (paymentMethodsLoading) return "Loading configured payment methods…";
    if (paymentMethodsError) return "Payment methods could not be loaded. Try again before completing checkout.";
    if (!paymentMethods.length) return "No enabled payment methods are configured.";
    if (paymentMode === "single") {
      if (!selectedPaymentMethod) return "Choose an enabled payment method.";
      if (selectedPaymentMethod.type === "cash" && tendered + 0.000001 < checkoutTotal) {
        return "Cash tendered must cover the order total.";
      }
      if (selectedPaymentMethod.type === "cash" && !isBhdMilli(tendered)) {
        return "Use no more than three decimal places for BHD amounts.";
      }
      if (selectedPaymentMethod.type === "voucher" && !paymentReference.trim()) {
        return "Enter a voucher reference.";
      }
      return "";
    }
    if (splitTenders.length < 2) return "Add at least two tender lines for Mixed payment.";
    if (splitTenders.some(tender => !paymentMethods.some(method => method.id === tender.paymentMethodId))) {
      return "Choose an enabled payment method for each line.";
    }
    if (splitTenders.some(tender => (Number(tender.amount) || 0) <= 0)) {
      return "Enter a positive amount for every tender line.";
    }
    if (splitTenders.some(tender => !isBhdMilli(Number(tender.amount)))) {
      return "Use no more than three decimal places for BHD amounts.";
    }
    if (splitTenders.some(tender => {
      const method = paymentMethods.find(candidate => candidate.id === tender.paymentMethodId);
      return method?.type === "cash" && (Number(tender.tenderedAmount || tender.amount) || 0) < (Number(tender.amount) || 0);
    })) {
      return "Cash tendered must cover its payment amount.";
    }
    if (splitTenders.some(tender => {
      const method = paymentMethods.find(candidate => candidate.id === tender.paymentMethodId);
      return method?.type === "cash" && !isBhdMilli(Number(tender.tenderedAmount || tender.amount));
    })) {
      return "Use no more than three decimal places for BHD amounts.";
    }
    if (splitTenders.some(tender =>
      paymentMethods.find(method => method.id === tender.paymentMethodId)?.type === "voucher" && !tender.reference.trim()
    )) {
      return "Enter a voucher reference for each voucher tender.";
    }
    if (Math.abs(splitAllocated - checkoutTotal) > 0.0005) return "Tender amounts must add up exactly to the order total.";
    return "";
  })();
  const openPayment = () => {
    setPaymentError("");
    if (!cashTendered || cashTendered === "0") setCashTendered(checkoutTotal.toFixed(3));
    setOverlay("payment");
  };

  // ── Filtered items ──────────────────────────────────────────────────────────
  const visibleItems = POS_ITEMS.filter(item => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
    }
    if (activeCategory === "Favorites") return FAVORITES_IDS.includes(item.id);
    return item.category === activeCategory;
  });

  // ── Cart actions ─────────────────────────────────────────────────────────────
  const addToCart = useCallback((item: PosItem) => {
    if (!item.available || !item.vatTreatment) return;
    setCart(prev => {
      const idx = prev.findIndex(ci => ci.item.id === item.id);
      if (idx >= 0) { const n = [...prev]; n[idx] = { ...n[idx], qty: n[idx].qty + 1 }; return n; }
      return [...prev, { item, qty: 1, note: "" }];
    });
  }, []);

  const changeQty = (itemId: string, delta: number) =>
    setCart(prev => prev.map(ci => ci.item.id === itemId ? { ...ci, qty: ci.qty + delta } : ci).filter(ci => ci.qty > 0));

  const removeFromCart = (itemId: string) =>
    setCart(prev => prev.filter(ci => ci.item.id !== itemId));

  const clearCart = () => {
    setCart([]);
    setDiscount(0);
    setSelectedCustomer(null);
    setSelectedTable(null);
    setPaymentMode("single");
    setCashTendered("0");
    setPaymentReference("");
    setSplitTenders([]);
    setPaymentError("");
  };

  const holdOrder = () => {
    if (!cart.length) return;
    const label = `${selectedTable?.name ?? "T/O"} · ${new Date().toLocaleTimeString("en-BH", { hour:"2-digit", minute:"2-digit", timeZone:"Asia/Bahrain" })}`;
    setHeldOrders(prev => [...prev, { label, cart }]);
    clearCart();
  };

  const resumeOrder = (idx: number) => {
    setCart(heldOrders[idx].cart);
    setHeldOrders(prev => prev.filter((_, i) => i !== idx));
    setOverlay(null);
  };

  // ── Keyboard shortcuts ───────────────────────────────────────────────────────
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (overlay) { if (e.key === "Escape") setOverlay(null); return; }
      if (e.key === "F1") { e.preventDefault(); clearCart(); }
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F3") { e.preventDefault(); if (cart.length) openPayment(); }
      if (e.key === "F5") { e.preventDefault(); holdOrder(); }
      if (e.key === "F6") { e.preventDefault(); setOverlay("kitchen"); }
      if (e.key === "Escape") { setSearchQuery(""); searchRef.current?.blur(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [overlay, cart]);

  const DISCOUNT_PRESETS = [5, 10, 15, 20, 25, 50];
  const posBranchLabel = selectedTable?.location ?? (selectedLocation === "all" ? "Select a branch" : selectedLocation);
  if (selectedLocation === "all" && !qrRequestId) return <LocationGuard module="POS" />;

  // ════════════════════════════════════════════════════════════════════════════
  return (
    <div className="fixed inset-0 flex flex-col bg-gray-50 overflow-hidden" style={{ fontFamily:"Inter, system-ui, sans-serif" }}>

      {/* ══ HEADER ════════════════════════════════════════════════════════════ */}
      <header className="h-14 shrink-0 flex items-center justify-between px-3 sm:px-5 bg-white border-b border-gray-200 shadow-sm z-10">
        {/* Left */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button onClick={() => setLocation("/dashboard")}
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 text-xs font-semibold transition-colors shadow-sm whitespace-nowrap">
            <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Back to ERP</span>
          </button>
          <div className="hidden sm:block w-px h-6 bg-gray-200" />
          <div className="relative flex items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => setShowOutletName(o => !o)}
              className="w-8 h-8 sm:w-12 sm:h-12 rounded-lg sm:rounded-xl bg-white border border-gray-200 shadow-sm flex items-center justify-center overflow-hidden shrink-0 sm:cursor-default"
            >
              <img src="/images/logo.png" alt="MN Logo" className="w-full h-full object-contain" />
            </button>
            {/* Outlet name tooltip — shown on logo tap (mobile), always visible on sm+ */}
            {showOutletName && (
              <div
                className="sm:hidden absolute top-full left-0 mt-2 z-50 bg-gray-900 text-white rounded-xl px-3 py-2 shadow-lg whitespace-nowrap"
                onClick={() => setShowOutletName(false)}
              >
                <div className="text-xs font-bold leading-none">Mohammed Noor Bukhari</div>
                <div className="text-[10px] text-gray-300 leading-none mt-0.5">Restaurant · {posBranchLabel}</div>
              </div>
            )}
            <div className="hidden sm:block">
              <div className="text-xs font-bold text-gray-900 leading-none">Mohammed Noor Bukhari</div>
              <div className="text-[10px] text-gray-400 leading-none mt-0.5">Restaurant · {posBranchLabel}</div>
            </div>
          </div>
        </div>

        {/* Center — order type tabs */}
        <div className="flex items-center gap-0.5 sm:gap-1 bg-gray-100 rounded-xl p-0.5 sm:p-1 mx-2">
          {(["dine-in","takeaway","delivery"] as OrderType[]).map(t => (
            <button key={t} onClick={() => setOrderType(t)}
              className={`px-2 sm:px-4 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap ${
                orderType === t
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-400 hover:text-gray-600"
              }`}>
              {t === "dine-in" ? "Dine-In" : t === "takeaway" ? "Takeaway" : "Delivery"}
            </button>
          ))}
        </div>

        {/* Right */}
        <div className="flex items-center gap-2 lg:gap-3">
          <div className="hidden lg:flex items-center gap-3 text-xs text-gray-500">
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-gray-400" />{CURRENT_SHIFT}</span>
            <span className="flex items-center gap-1"><User className="w-3.5 h-3.5 text-gray-400" />{CURRENT_WAITER}</span>
            {selectedTable && (
              <span className="flex items-center gap-1 font-semibold text-red-600">
                <Table2 className="w-3.5 h-3.5" />{selectedTable.name}
              </span>
            )}
          </div>
          <div className="hidden lg:block w-px h-6 bg-gray-200" />
          <div className="hidden sm:flex items-center gap-0.5 bg-gray-100 rounded-xl p-0.5">
            <button onClick={() => setPosMode("cashier")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all ${posMode === "cashier" ? "bg-white text-gray-900 shadow-sm" : "text-gray-400 hover:text-gray-700"}`}>
              <CreditCard className="w-3 h-3" /> Cashier
            </button>
            <button onClick={() => { setPosMode("waiter"); setSelectedTable(null); clearCart(); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all ${posMode === "waiter" ? "bg-white text-gray-900 shadow-sm" : "text-gray-400 hover:text-gray-700"}`}>
              <UserCheck className="w-3 h-3" /> Waiter
            </button>
          </div>
          <div className="hidden lg:block w-px h-6 bg-gray-200" />
          <div className="hidden lg:block"><LiveClock /></div>
          <div className="hidden lg:block w-px h-6 bg-gray-200" />
          <div className="flex items-center gap-1">
            <button onClick={() => setNotifOpen(o => !o)}
              className="relative w-8 h-8 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm">
              <Bell className="w-4 h-4 text-gray-500" />
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-red-500" />
            </button>
            <button className="w-8 h-8 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 flex items-center justify-center transition-colors shadow-sm">
              <Settings className="w-4 h-4 text-gray-500" />
            </button>
          </div>
        </div>
      </header>

      {/* ══ BODY ══════════════════════════════════════════════════════════════ */}

      {/* ── CASHIER MODE ────────────────────────────────────────────────────── */}
      {posMode === "cashier" && (
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">

        {/* Categories — horizontal scroll rail on mobile, vertical sidebar on desktop */}
        <aside className="shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-gray-200 flex flex-row overflow-x-auto lg:flex-col lg:overflow-x-visible lg:w-[172px] lg:overflow-y-auto">
          <div className="flex flex-row lg:flex-col p-2 gap-1 lg:gap-0 lg:space-y-0.5">
            {CATEGORIES.map(cat => {
              const count = cat.id === "Favorites"
                ? FAVORITES_IDS.length
                : POS_ITEMS.filter(i => i.category === cat.id).length;
              const active = activeCategory === cat.id && !searchQuery;
              const Icon = cat.icon;
              return (
                <button key={cat.id}
                  onClick={() => { setActiveCategory(cat.id); setSearchQuery(""); }}
                  className={`shrink-0 flex items-center gap-2 px-3 py-2 lg:py-2.5 rounded-xl transition-all text-left group lg:w-full ${
                    active
                      ? "bg-red-50 border border-red-200"
                      : "hover:bg-gray-50 border border-transparent"
                  }`}>
                  <div className={`w-6 h-6 lg:w-7 lg:h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    active ? "bg-gradient-to-br from-red-600 to-rose-500" : "bg-gray-100 group-hover:bg-gray-200"
                  }`}>
                    <Icon className={`w-3 h-3 lg:w-3.5 lg:h-3.5 ${active ? "text-white" : "text-gray-500"}`} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className={`text-[11px] font-bold leading-tight whitespace-nowrap lg:truncate ${active ? "text-red-700" : "text-gray-700"}`}>{cat.id}</span>
                    <span className={`text-[10px] hidden lg:block mt-0.5 ${active ? "text-red-500" : "text-gray-400"}`}>{count} items</span>
                  </div>
                  {active && <div className="hidden lg:block w-1.5 h-1.5 rounded-full bg-red-500 shrink-0 ml-auto" />}
                </button>
              );
            })}
          </div>
        </aside>

        {/* MIDDLE: Products */}
        <main className="flex-1 flex flex-col min-w-0 bg-gray-50">
          {/* Search */}
          <div className="px-4 py-3 bg-white border-b border-gray-200">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                ref={searchRef}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search by name or item code… (F2)"
                className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-10 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-red-400 focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Grid */}
          <ScrollArea className="flex-1">
            <div className="p-4 grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 pb-6">
              {visibleItems.length === 0 ? (
                <div className="col-span-full flex flex-col items-center justify-center py-20 text-gray-300">
                  <Search className="w-12 h-12 mb-3" />
                  <div className="text-sm font-semibold text-gray-400">No items found</div>
                </div>
              ) : visibleItems.map(item => {
                const inCart = cart.find(ci => ci.item.id === item.id);
                return (
                  <button key={item.id}
                    onClick={() => addToCart(item)}
                    disabled={!item.available || !item.vatTreatment}
                    className={`relative rounded-2xl overflow-hidden border transition-all text-left group shadow-sm aspect-[4/3] ${
                      !item.available || !item.vatTreatment
                        ? "border-gray-200 opacity-50 cursor-not-allowed"
                        : inCart
                          ? "border-red-400 shadow-red-100 shadow-md ring-1 ring-red-300"
                          : "border-gray-200 hover:border-red-300 hover:shadow-md"
                    }`}>
                    {/* Full-bleed image */}
                    <img
                      src={item.image}
                      alt={item.name}
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                    {/* Dark gradient overlay at bottom */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                    {/* Popular badge */}
                    {item.popular && (
                      <div className="absolute top-2 left-2 z-10">
                        <span className="flex items-center gap-0.5 bg-gradient-to-r from-red-600 to-rose-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full shadow-sm">
                          <Star className="w-2.5 h-2.5" fill="white" /> TOP
                        </span>
                      </div>
                    )}
                    {/* Veg/non-veg */}
                    <div className="absolute top-2 right-2 z-10">
                      <span className={`w-4 h-4 rounded border-2 flex items-center justify-center bg-white ${item.veg ? "border-green-600" : "border-red-600"}`}>
                        <span className={`w-2 h-2 rounded-full ${item.veg ? "bg-green-500" : "bg-red-500"}`} />
                      </span>
                    </div>
                    {/* Unavailable overlay */}
                    {!item.available && (
                      <div className="absolute inset-0 bg-white/60 flex items-center justify-center z-10">
                        <span className="text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 px-2 py-1 rounded-lg">UNAVAILABLE</span>
                      </div>
                    )}
                    {!item.vatTreatment && item.available && (
                      <div className="absolute top-2 left-2 z-10 rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900">
                        TAX RATE NOT SET
                      </div>
                    )}
                    {/* Cart qty badge */}
                    {inCart && (
                      <div className="absolute bottom-9 right-2 z-10 bg-gradient-to-br from-red-600 to-rose-500 text-white text-[10px] font-black w-5 h-5 rounded-full flex items-center justify-center shadow-sm">
                        {inCart.qty}
                      </div>
                    )}
                    {/* Name + price overlaid at bottom */}
                    <div className="absolute inset-x-0 bottom-0 z-10 px-2.5 pb-2.5 pt-6">
                      <div className="text-white text-xs font-semibold leading-tight truncate drop-shadow">{item.name}</div>
                      <div className="text-white font-bold text-sm mt-0.5 drop-shadow">
                        <span className="text-white/70 text-[10px] font-medium mr-0.5">BHD</span>
                        {item.price.toFixed(3)}
                      </div>
                      <div className="text-white/80 text-[10px] mt-0.5">
                        {item.vatTreatment === "standard" ? `Standard · ${vatRate}%` : item.vatTreatment === "zero" ? "Zero Rated · 0%" : "Select tax rate in Menu Management"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </main>

        {/* RIGHT: Order Panel — hidden on mobile, shown on lg+ */}
        <aside className="hidden lg:flex w-[330px] shrink-0 flex-col bg-white border-l border-gray-200">

          {/* Order header */}
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ReceiptText className="w-4 h-4 text-red-500" />
              <span className="font-bold text-sm text-gray-900">Current Order</span>
              {cart.length > 0 && (
                <span className="bg-gradient-to-r from-red-600 to-rose-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full">
                  {cart.reduce((s, ci) => s + ci.qty, 0)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setOverlay("tables")}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors">
                <Table2 className="w-3.5 h-3.5" />
                {selectedTable ? selectedTable.name : "Table"}
              </button>
            </div>
          </div>

          {/* Cart items */}
          <ScrollArea className="flex-1">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-300">
                <ShoppingBag className="w-12 h-12 mb-3" />
                <div className="text-sm font-semibold text-gray-400">Order is empty</div>
                <div className="text-xs text-gray-300 mt-1">Tap items on the grid to add</div>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {cart.map(ci => (
                  <div key={ci.item.id} className="px-4 py-3">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-gray-900 leading-tight">{ci.item.name}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5">{fmtBHD(ci.item.price)} each</div>
                        {ci.note && <div className="text-[10px] text-red-600 mt-0.5 italic">"{ci.note}"</div>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => changeQty(ci.item.id, -1)}
                          className="w-6 h-6 rounded-lg border border-gray-200 bg-gray-50 hover:bg-red-50 hover:border-red-200 hover:text-red-500 text-gray-500 flex items-center justify-center transition-colors">
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-sm font-bold text-gray-900">{ci.qty}</span>
                        <button onClick={() => changeQty(ci.item.id, 1)}
                          className="w-6 h-6 rounded-lg border border-gray-200 bg-gray-50 hover:bg-green-50 hover:border-green-200 hover:text-green-600 text-gray-500 flex items-center justify-center transition-colors">
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="text-xs font-bold text-gray-900 w-16 text-right shrink-0">
                        {fmtBHD(ci.item.price * ci.qty)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      <button
                        onClick={() => { setInstructionItemId(ci.item.id); setInstructionText(ci.note); setOverlay("instructions"); }}
                        className="text-[10px] text-gray-400 hover:text-red-500 transition-colors font-medium">
                        + Note
                      </button>
                      <button onClick={() => removeFromCart(ci.item.id)}
                        className="ml-auto text-[10px] text-gray-300 hover:text-red-400 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>

          {/* Totals */}
          <div className="border-t border-gray-100 px-4 py-3 bg-gray-50/50 space-y-1.5">
            <div className="flex justify-between text-xs text-gray-500">
              <span>Subtotal</span><span className="font-medium text-gray-700">{fmtBHD(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-xs text-green-600 font-medium">
                <span>Discount ({discount}%)</span><span>− {fmtBHD(discountAmt)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs text-gray-500">
              <span>VAT ({vatRate}%)</span><span className="font-medium text-gray-700">{fmtBHD(vatAmt)}</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500">
              <span>Service Charge ({serviceRate}%)</span><span className="font-medium text-gray-700">{fmtBHD(serviceAmt)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-gray-900 border-t border-gray-200 pt-2 mt-1">
              <span>Grand Total</span>
              <span className="text-green-600 font-black">{fmtBHD(total)}</span>
            </div>
          </div>

          {/* Order actions */}
          <div className="px-4 pb-3 pt-2 grid grid-cols-3 gap-1.5">
            {[
              { label:"Hold",      icon:Pause,                  onClick:holdOrder,                        cls:"text-gray-600" },
              { label:"Discount",  icon:Tag,                    onClick:() => setOverlay("discount"),     cls:"text-green-600" },
              { label:"Split",     icon:SplitSquareHorizontal,  onClick:() => { if (cart.length) setOverlay("split"); },    cls:"text-gray-600" },
              { label:"Transfer",  icon:ArrowLeftRight,         onClick:() => setOverlay("transfer"),                          cls:"text-gray-600" },
              { label:"Print",     icon:Printer,                onClick:() => { if (cart.length) setOverlay("receipt"); },     cls:"text-gray-600" },
              { label:"Kitchen",   icon:ChefHat,                onClick:() => setOverlay("kitchen"),      cls:"text-violet-600" },
            ].map(b => (
              <button key={b.label} onClick={b.onClick}
                className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 transition-colors ${b.cls}`}>
                <b.icon className="w-4 h-4" />
                <span className="text-[10px] font-semibold">{b.label}</span>
              </button>
            ))}
          </div>

          {/* Pay / Clear */}
          <div className="px-4 pb-4 flex flex-col gap-2">
            <button
              onClick={() => { if (cart.length) openPayment(); }}
              disabled={!cart.length}
              className="w-full h-12 rounded-xl bg-gradient-to-r from-green-600 to-emerald-500 hover:from-green-500 hover:to-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 shadow-sm shadow-green-200">
              <CreditCard className="w-4 h-4" />
              {cart.length ? `Pay ${fmtBHD(total)}` : "Pay"} · F3
            </button>
            <button
              onClick={clearCart}
              disabled={!cart.length}
              className="w-full h-9 rounded-xl border border-gray-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed text-gray-400 text-xs font-semibold transition-colors">
              Clear Order
            </button>
          </div>
        </aside>

        {/* ── MOBILE: Cart bottom bar (lg: hidden) ── */}
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-gray-200 px-4 py-2 flex items-center gap-3 shadow-lg">
          <button
            onClick={() => setMobileOrderOpen(true)}
            className="flex-1 flex items-center gap-2 py-2">
            <ShoppingBag className="w-5 h-5 text-gray-500 shrink-0" />
            <div className="text-left min-w-0">
              <div className="text-xs font-bold text-gray-900">{cart.reduce((s,ci)=>s+ci.qty,0)} items</div>
              <div className="text-[10px] text-gray-400">{fmtBHD(total)}</div>
            </div>
          </button>
          <button
            onClick={() => { if (cart.length) openPayment(); }}
            disabled={!cart.length}
            className="h-10 px-5 rounded-xl bg-gradient-to-r from-green-600 to-emerald-500 text-white font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed shrink-0">
            Pay {fmtBHD(total)}
          </button>
        </div>

        {/* ── MOBILE: Full order drawer ── */}
        {mobileOrderOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex flex-col bg-white">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-4 h-4 text-red-500" />
                <span className="font-bold text-sm text-gray-900">Current Order</span>
                {cart.length > 0 && (
                  <span className="bg-gradient-to-r from-red-600 to-rose-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full">
                    {cart.reduce((s,ci)=>s+ci.qty,0)}
                  </span>
                )}
              </div>
              <button onClick={() => setMobileOrderOpen(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-48 text-gray-300">
                  <ShoppingBag className="w-12 h-12 mb-3" />
                  <div className="text-sm font-semibold text-gray-400">Order is empty</div>
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {cart.map(ci => (
                    <div key={ci.item.id} className="px-4 py-3 flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-gray-900">{ci.item.name}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5">{fmtBHD(ci.item.price)} each</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => changeQty(ci.item.id,-1)} className="w-7 h-7 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center"><Minus className="w-3 h-3" /></button>
                        <span className="w-6 text-center text-sm font-bold">{ci.qty}</span>
                        <button onClick={() => changeQty(ci.item.id,1)} className="w-7 h-7 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center"><Plus className="w-3 h-3" /></button>
                      </div>
                      <div className="text-xs font-bold w-16 text-right shrink-0">{fmtBHD(ci.item.price*ci.qty)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="border-t border-gray-100 px-4 py-3 bg-gray-50/50 space-y-1.5">
              <div className="flex justify-between text-xs text-gray-500"><span>Subtotal</span><span className="font-medium text-gray-700">{fmtBHD(subtotal)}</span></div>
              {discount > 0 && <div className="flex justify-between text-xs text-green-600 font-medium"><span>Discount ({discount}%)</span><span>− {fmtBHD(discountAmt)}</span></div>}
              <div className="flex justify-between text-xs text-gray-500"><span>VAT ({vatRate}%)</span><span className="font-medium text-gray-700">{fmtBHD(vatAmt)}</span></div>
              <div className="flex justify-between text-xs text-gray-500"><span>Service Charge ({serviceRate}%)</span><span className="font-medium text-gray-700">{fmtBHD(serviceAmt)}</span></div>
              <div className="flex justify-between text-base font-bold text-gray-900 border-t border-gray-200 pt-2">
                <span>Grand Total</span><span className="text-green-600 font-black">{fmtBHD(total)}</span>
              </div>
            </div>
            <div className="px-4 py-3 grid grid-cols-3 gap-2">
              {[
                { label:"Hold",     icon:Pause,               onClick:()=>{holdOrder();setMobileOrderOpen(false);}, cls:"text-gray-600" },
                { label:"Discount", icon:Tag,                 onClick:()=>{setOverlay("discount");setMobileOrderOpen(false);}, cls:"text-green-600" },
                { label:"Kitchen",  icon:ChefHat,             onClick:()=>{setOverlay("kitchen");setMobileOrderOpen(false);}, cls:"text-violet-600" },
              ].map(b => (
                <button key={b.label} onClick={b.onClick} className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border border-gray-200 bg-gray-50 ${b.cls}`}>
                  <b.icon className="w-4 h-4" /><span className="text-[10px] font-semibold">{b.label}</span>
                </button>
              ))}
            </div>
            <div className="px-4 pb-6 flex flex-col gap-2">
              <button
                onClick={() => { if (cart.length) { openPayment(); setMobileOrderOpen(false); } }}
                disabled={!cart.length}
                className="w-full h-12 rounded-xl bg-gradient-to-r from-green-600 to-emerald-500 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2">
                <CreditCard className="w-4 h-4" /> Pay {fmtBHD(total)} · F3
              </button>
              <button onClick={() => { clearCart(); setMobileOrderOpen(false); }} disabled={!cart.length} className="w-full h-9 rounded-xl border border-gray-200 bg-white text-gray-400 text-xs font-semibold disabled:opacity-30">
                Clear Order
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* ── WAITER MODE: FLOOR PLAN ─────────────────────────────────────────── */}
      {posMode === "waiter" && selectedTable === null && (
        <div className="flex-1 flex flex-col bg-gray-50 overflow-hidden">
          <div className="px-6 py-3 bg-white border-b border-gray-200 flex items-center justify-between shrink-0">
            <div>
              <h2 className="text-sm font-bold text-gray-900">Restaurant Floor Plan</h2>
              <p className="text-xs text-gray-400 mt-0.5">Select a table to open or start an order</p>
            </div>
            <div className="flex items-center gap-5">
              {([
                { s:"available" as TableStatus, label:"Available" },
                { s:"occupied"  as TableStatus, label:"Occupied"  },
                { s:"reserved"  as TableStatus, label:"Reserved"  },
                { s:"cleaning"  as TableStatus, label:"Cleaning"  },
                { s:"disabled"  as TableStatus, label:"Disabled"  },
              ]).map(({ s, label }) => (
                <div key={s} className="flex items-center gap-1.5 text-xs text-gray-500">
                  <span className={`w-2.5 h-2.5 rounded-full ${TABLE_STATUS_STYLE[s].dot}`} />
                  {label}
                </div>
              ))}
            </div>
          </div>
          <ScrollArea className="flex-1 p-4 lg:p-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 lg:gap-4 max-w-5xl">
              {MOCK_TABLES.map(t => {
                const s = TABLE_STATUS_STYLE[t.status];
                const isDisabled = t.status === "disabled";
                return (
                  <button key={t.id}
                    disabled={isDisabled}
                    onClick={() => { setSelectedTable(t); setGuestCount(t.covers ?? 1); }}
                    className={`flex flex-col rounded-2xl border p-4 transition-all text-left ${s.card} ${
                      isDisabled ? "opacity-40 cursor-not-allowed" : "hover:shadow-xl hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
                    }`}>
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-bold text-gray-900 text-base">{t.name}</span>
                      <span className={`w-2.5 h-2.5 rounded-full ${s.dot}`} />
                    </div>
                    <div className="text-xs text-gray-500">{t.capacity} seats</div>
                    {t.status === "occupied" && (
                      <div className="mt-2 space-y-0.5">
                        <div className="text-xs font-semibold text-gray-700">{t.covers} guests</div>
                        <div className="text-[11px] text-gray-500">{t.waiter?.split(" ")[0]}</div>
                        <div className="text-[11px] text-gray-400">Since {t.since}</div>
                      </div>
                    )}
                    {t.status === "reserved" && <div className="text-xs text-amber-600 font-semibold mt-2">Reserved</div>}
                    {t.status === "cleaning"  && <div className="text-xs text-blue-600 font-semibold mt-2">Cleaning</div>}
                    <div className={`text-[9px] font-bold uppercase mt-auto pt-3 ${s.label}`}>{t.status}</div>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      )}

      {/* ── WAITER MODE: ORDER SCREEN ───────────────────────────────────────── */}
      {posMode === "waiter" && selectedTable !== null && (
        <div className="flex flex-1 min-h-0">

          {/* LEFT: Categories — horizontal on mobile */}
          <aside className="shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-gray-200 flex flex-row overflow-x-auto lg:flex-col lg:overflow-x-visible lg:w-[160px] lg:overflow-y-auto">
            <button onClick={() => { setSelectedTable(null); clearCart(); }}
              className="flex items-center gap-1.5 px-3 py-2.5 text-xs text-gray-500 hover:text-gray-800 font-medium border-b border-gray-100 shrink-0 transition-colors">
              <ChevronLeft className="w-3.5 h-3.5" /> Floor Plan
            </button>
            <div className="flex flex-row lg:flex-col p-2 gap-1 lg:gap-0 lg:space-y-0.5">
              {CATEGORIES.map(cat => {
                const count = cat.id === "Favorites" ? FAVORITES_IDS.length : POS_ITEMS.filter(i => i.category === cat.id).length;
                const active = activeCategory === cat.id && !searchQuery;
                const Icon = cat.icon;
                return (
                  <button key={cat.id} onClick={() => { setActiveCategory(cat.id); setSearchQuery(""); }}
                    className={`shrink-0 flex items-center gap-2 px-2.5 py-2 rounded-xl transition-all text-left group lg:w-full ${active ? "bg-red-50 border border-red-200" : "hover:bg-gray-50 border border-transparent"}`}>
                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${active ? "bg-gradient-to-br from-red-600 to-rose-500" : "bg-gray-100 group-hover:bg-gray-200"}`}>
                      <Icon className={`w-3 h-3 ${active ? "text-white" : "text-gray-500"}`} />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className={`text-[11px] font-bold whitespace-nowrap lg:truncate ${active ? "text-red-700" : "text-gray-700"}`}>{cat.id}</span>
                      <span className={`text-[10px] hidden lg:block ${active ? "text-red-500" : "text-gray-400"}`}>{count}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* MIDDLE: Products */}
          <main className="flex-1 flex flex-col min-w-0 bg-gray-50">
            {/* Table info strip */}
            <div className="px-4 py-2 bg-white border-b border-gray-200 flex items-center gap-4 shrink-0">
              <div className="flex items-center gap-1.5">
                <Table2 className="w-4 h-4 text-red-500" />
                <span className="text-sm font-bold text-gray-900">{selectedTable.name}</span>
              </div>
              <div className="flex items-center gap-1 text-xs text-gray-500">
                <Users className="w-3.5 h-3.5" />
                <span>{guestCount} guests</span>
                <button onClick={() => setGuestCount(g => Math.max(1, g - 1))} className="w-5 h-5 rounded bg-gray-100 hover:bg-gray-200 flex items-center justify-center ml-1"><Minus className="w-2.5 h-2.5" /></button>
                <button onClick={() => setGuestCount(g => g + 1)} className="w-5 h-5 rounded bg-gray-100 hover:bg-gray-200 flex items-center justify-center"><Plus className="w-2.5 h-2.5" /></button>
              </div>
              <div className="flex items-center gap-1 text-xs text-gray-500"><User className="w-3.5 h-3.5" /><span>{CURRENT_WAITER}</span></div>
              <div className="flex items-center gap-1 text-xs text-gray-400 ml-auto"><Clock className="w-3.5 h-3.5" /><span>{orderStartTime}</span></div>
            </div>
            {/* Search */}
            <div className="px-4 py-2 bg-white border-b border-gray-200">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input ref={searchRef} value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search items…"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-9 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-red-400 focus:bg-white transition-colors" />
                {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>}
              </div>
            </div>
            {/* Grid */}
            <ScrollArea className="flex-1">
              <div className="p-3 grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 pb-6">
                {visibleItems.length === 0 ? (
                  <div className="col-span-full flex flex-col items-center justify-center py-16 text-gray-300">
                    <Search className="w-10 h-10 mb-2" /><div className="text-sm text-gray-400">No items found</div>
                  </div>
                ) : visibleItems.map(item => {
                  const inCart = cart.find(ci => ci.item.id === item.id);
                  return (
                    <button key={item.id} onClick={() => addToCart(item)} disabled={!item.available}
                      className={`relative flex flex-col rounded-2xl overflow-hidden border transition-all text-left group shadow-sm ${
                        !item.available ? "border-gray-200 bg-white opacity-50 cursor-not-allowed"
                        : inCart ? "border-red-300 bg-white shadow-red-100 shadow-md ring-1 ring-red-200"
                        : "border-gray-200 bg-white hover:border-red-300 hover:shadow-md"
                      }`}>
                      <div className="h-24 w-full relative overflow-hidden bg-gray-100">
                        <img src={item.image} alt={item.name} className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        {item.popular && (
                          <div className="absolute top-1.5 left-1.5">
                            <span className="flex items-center gap-0.5 bg-gradient-to-r from-red-600 to-rose-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full shadow-sm">
                              <Star className="w-2 h-2" fill="white" /> TOP
                            </span>
                          </div>
                        )}
                        <div className="absolute top-1.5 right-1.5">
                          <span className={`w-3.5 h-3.5 rounded border-2 flex items-center justify-center ${item.veg ? "border-green-600 bg-white" : "border-red-600 bg-white"}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${item.veg ? "bg-green-500" : "bg-red-500"}`} />
                          </span>
                        </div>
                        {inCart && <div className="absolute bottom-1.5 right-1.5 bg-gradient-to-br from-red-600 to-rose-500 text-white text-[10px] font-black w-5 h-5 rounded-full flex items-center justify-center shadow-sm">{inCart.qty}</div>}
                      </div>
                      <div className="p-2.5 flex-1 flex flex-col">
                        <div className="text-[10px] text-gray-400 font-mono">{item.code}</div>
                        <div className="text-xs font-semibold text-gray-900 leading-tight mt-0.5 line-clamp-2 flex-1">{item.name}</div>
                        <div className="text-sm font-bold text-green-600 mt-1.5">{fmtBHD(item.price)}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </ScrollArea>
          </main>

          {/* RIGHT: Waiter Order Panel — hidden on mobile */}
          <aside className="hidden lg:flex w-[300px] shrink-0 flex-col bg-white border-l border-gray-200">
            <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-4 h-4 text-red-500" />
                <span className="font-bold text-sm text-gray-900">Order</span>
                {cart.length > 0 && (
                  <span className="bg-gradient-to-r from-red-600 to-rose-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full">
                    {cart.reduce((s, ci) => s + ci.qty, 0)}
                  </span>
                )}
              </div>
              <button onClick={() => setOverlay("customers")}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-gray-600 transition-colors">
                <User className="w-3.5 h-3.5" />{selectedCustomer ? selectedCustomer.name.split(" ")[0] : "Guest"}
              </button>
            </div>
            <ScrollArea className="flex-1">
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 text-gray-300">
                  <ShoppingBag className="w-10 h-10 mb-2" />
                  <div className="text-sm font-semibold text-gray-400">No items yet</div>
                  <div className="text-xs text-gray-300 mt-1">Tap items to add</div>
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {cart.map(ci => (
                    <div key={ci.item.id} className="px-4 py-3">
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold text-gray-900 leading-tight">{ci.item.name}</div>
                          <div className="text-[11px] text-gray-400 mt-0.5">{fmtBHD(ci.item.price)} each</div>
                          {ci.note && <div className="text-[10px] text-red-600 mt-0.5 italic">"{ci.note}"</div>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button onClick={() => changeQty(ci.item.id, -1)} className="w-6 h-6 rounded-lg border border-gray-200 bg-gray-50 hover:bg-red-50 hover:border-red-200 hover:text-red-500 text-gray-500 flex items-center justify-center transition-colors"><Minus className="w-3 h-3" /></button>
                          <span className="w-5 text-center text-sm font-bold text-gray-900">{ci.qty}</span>
                          <button onClick={() => changeQty(ci.item.id, 1)} className="w-6 h-6 rounded-lg border border-gray-200 bg-gray-50 hover:bg-green-50 hover:border-green-200 hover:text-green-600 text-gray-500 flex items-center justify-center transition-colors"><Plus className="w-3 h-3" /></button>
                        </div>
                        <div className="text-xs font-bold text-gray-900 w-14 text-right shrink-0">{fmtBHD(ci.item.price * ci.qty)}</div>
                      </div>
                      <div className="flex items-center gap-2 mt-1.5">
                        <button onClick={() => { setInstructionItemId(ci.item.id); setInstructionText(ci.note); setOverlay("instructions"); }} className="text-[10px] text-gray-400 hover:text-red-500 transition-colors font-medium">+ Note</button>
                        <button onClick={() => removeFromCart(ci.item.id)} className="ml-auto text-[10px] text-gray-300 hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
            <div className="border-t border-gray-100 px-4 py-3 bg-gray-50/50 space-y-1">
              <div className="flex justify-between text-xs text-gray-500"><span>Subtotal</span><span className="font-medium text-gray-700">{fmtBHD(subtotal)}</span></div>
              {discount > 0 && <div className="flex justify-between text-xs text-green-600 font-medium"><span>Discount ({discount}%)</span><span>− {fmtBHD(discountAmt)}</span></div>}
              <div className="flex justify-between text-xs text-gray-500"><span>VAT ({vatRate}%)</span><span className="font-medium text-gray-700">{fmtBHD(vatAmt)}</span></div>
              <div className="flex justify-between text-xs text-gray-500"><span>Service ({serviceRate}%)</span><span className="font-medium text-gray-700">{fmtBHD(serviceAmt)}</span></div>
              <div className="flex justify-between text-sm font-bold text-gray-900 border-t border-gray-200 pt-2 mt-1">
                <span>Total</span><span className="text-green-600 font-black">{fmtBHD(total)}</span>
              </div>
            </div>
            <div className="px-4 pb-4 pt-2 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={() => setOverlay("discount")}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-green-600 transition-colors">
                  <Tag className="w-3.5 h-3.5" /> Discount
                </button>
                <button onClick={() => { setInstructionItemId(null); setInstructionText(""); setOverlay("instructions"); }}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-gray-600 transition-colors">
                  <Utensils className="w-3.5 h-3.5" /> Notes
                </button>
              </div>
              <button onClick={() => setOverlay("kitchen")} disabled={!cart.length}
                className="w-full h-10 rounded-xl border border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-700 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-40">
                <Send className="w-4 h-4" /> Send to Kitchen
              </button>
              <button disabled={!cart.length}
                className="w-full h-10 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-40">
                <Save className="w-4 h-4" /> Save Order
              </button>
              <button onClick={() => { if (cart.length) openPayment(); }} disabled={!cart.length}
                className="w-full h-12 rounded-xl bg-gradient-to-r from-green-600 to-emerald-500 hover:from-green-500 hover:to-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 shadow-sm shadow-green-200">
                <CreditCard className="w-4 h-4" /> Proceed to Payment
              </button>
              <button onClick={clearCart} disabled={!cart.length}
                className="w-full h-8 rounded-xl border border-gray-100 text-gray-300 text-xs font-semibold hover:bg-red-50 hover:border-red-200 hover:text-red-400 disabled:opacity-30 transition-colors">
                Clear Order
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ══ BOTTOM TOOLBAR ════════════════════════════════════════════════════ */}
      {posMode === "cashier" && (
      <nav className="h-14 shrink-0 flex items-center bg-white border-t border-gray-200 px-4 gap-1 shadow-sm">
        {[
          { label:"New Order",     icon:Plus,           hint:"F1",  onClick:clearCart,                          active:false },
          { label:"Tables",        icon:Table2,         hint:"",    onClick:() => setOverlay("tables"),         active:overlay==="tables" },
          { label:"Orders",        icon:ClipboardList,  hint:"",    onClick:() => setOverlay("orders"),         active:overlay==="orders" },
          { label:"Kitchen",       icon:ChefHat,        hint:"F6",  onClick:() => setOverlay("kitchen"),        active:overlay==="kitchen" },
          { label:"Customers",     icon:Users,          hint:"",    onClick:() => setOverlay("customers"),      active:overlay==="customers" },
          { label:"Payments",      icon:Wallet,         hint:"F3",  onClick:() => { if (cart.length) openPayment(); }, active:overlay==="payment" },
          { label:"Daily Closing", icon:LogOut,         hint:"",    onClick:() => setOverlay("shift"),          active:overlay==="shift" },
        ].map(btn => (
          <button key={btn.label} onClick={btn.onClick}
            className={`flex-1 flex flex-col items-center gap-1 py-1.5 rounded-xl transition-colors ${
              btn.active ? "bg-red-50 text-red-600" : "text-gray-400 hover:bg-gray-50 hover:text-gray-700"
            }`}>
            <btn.icon className="w-4 h-4" />
            <span className="text-[9px] font-bold">{btn.label}</span>
            {btn.hint && <span className={`text-[8px] ${btn.active ? "text-red-400" : "text-gray-300"}`}>{btn.hint}</span>}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {heldOrders.length > 0 && (
            <button onClick={() => setOverlay("orders")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100 transition-colors">
              <Pause className="w-3.5 h-3.5" /> {heldOrders.length} Held
            </button>
          )}
          <div className="text-[9px] text-gray-300 px-3 hidden xl:block">
            F1 New · F2 Search · F3 Pay · F5 Hold · F6 Kitchen · Esc Close
          </div>
        </div>
      </nav>
      )}
      {posMode === "waiter" && (
      <nav className="h-14 shrink-0 flex items-center bg-white border-t border-gray-200 px-4 gap-1 shadow-sm">
        {[
          { label:"Tables",         icon:Table2,        onClick:() => { setSelectedTable(null); clearCart(); }, active:selectedTable === null },
          { label:"New Order",      icon:Plus,          onClick:() => { clearCart(); setSelectedTable(null); }, active:false },
          { label:"Running Orders", icon:ClipboardList, onClick:() => setOverlay("orders"),                    active:overlay==="orders" },
          { label:"Kitchen",        icon:ChefHat,       onClick:() => setOverlay("kitchen"),                   active:overlay==="kitchen" },
          { label:"Reservations",   icon:BookOpen,      onClick:() => setOverlay("reservations"),              active:overlay==="reservations" },
          { label:"Customers",      icon:Users,         onClick:() => setOverlay("customers"),                 active:overlay==="customers" },
        ].map(btn => (
          <button key={btn.label} onClick={btn.onClick}
            className={`flex-1 flex flex-col items-center gap-1 py-1.5 rounded-xl transition-colors ${
              btn.active ? "bg-red-50 text-red-600" : "text-gray-400 hover:bg-gray-50 hover:text-gray-700"
            }`}>
            <btn.icon className="w-4 h-4" />
            <span className="text-[9px] font-bold">{btn.label}</span>
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {heldOrders.length > 0 && (
            <button onClick={() => setOverlay("orders")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100 transition-colors">
              <Pause className="w-3.5 h-3.5" /> {heldOrders.length} Held
            </button>
          )}
        </div>
      </nav>
      )}

      {/* ══ OVERLAYS ══════════════════════════════════════════════════════════ */}
      {overlay && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={e => { if (e.target === e.currentTarget) setOverlay(null); }}>

          {/* ── PAYMENT ─────────────────────────────────────────────────────── */}
          {overlay === "payment" && (
            <OverlayPanel title="Payment" icon={CreditCard} iconColor="text-green-600" onClose={() => setOverlay(null)} maxW="max-w-lg">
              <div className="flex-1 min-h-0 overflow-y-auto">
                <div className="px-6 py-5 space-y-5">
                  {/* Summary banner */}
                  <div className="bg-green-50 border border-green-200 rounded-2xl p-4 flex items-center justify-between">
                    <div>
                      <div className="text-xs text-green-600 font-semibold">Grand Total</div>
                      <div className="text-2xl font-black text-green-700 mt-0.5">{fmtBHD(total)}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-gray-500">{cart.reduce((s,ci)=>s+ci.qty,0)} items</div>
                      <div className="text-xs text-gray-400 mt-0.5">VAT incl.</div>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Payment Method</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {paymentMethods.map(method => {
                        const Icon = method.type === "cash" ? Banknote
                          : method.type === "voucher" ? Gift
                          : method.type === "benefit" || method.type === "apple_pay" ? Phone
                          : method.type === "corporate" ? Building2
                          : method.type === "online" || method.type === "crypto" ? Globe
                          : CreditCard;
                        const selected = paymentMode === "single" && selectedPaymentMethodId === method.id;
                        return (
                          <button key={method.id}
                            onClick={() => { setPaymentMode("single"); setSelectedPaymentMethodId(method.id); setPaymentError(""); }}
                            className={`flex items-center gap-2 px-3 py-3 rounded-xl border text-left text-xs font-semibold transition-all ${
                              selected
                                ? "bg-gradient-to-r from-green-600 to-emerald-500 border-transparent text-white shadow-sm"
                                : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:bg-white"
                            }`}>
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{method.name}</span>
                          </button>
                        );
                      })}
                      <button
                        disabled={paymentMethods.length < 2}
                        onClick={() => {
                          const cashMethod = paymentMethods.find(method => method.type === "cash");
                          const firstMethod = cashMethod ?? paymentMethods[0];
                          const secondMethod = paymentMethods.find(method => method.id !== firstMethod?.id);
                          if (!firstMethod || !secondMethod) return;
                          const key = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
                          setPaymentMode("mixed");
                          setPaymentError("");
                          setSplitTenders([
                            { key: key(), paymentMethodId: firstMethod.id, amount: "", tenderedAmount: "", reference: "" },
                            { key: key(), paymentMethodId: secondMethod.id, amount: "", tenderedAmount: "", reference: "" },
                          ]);
                        }}
                        className={`flex items-center gap-2 px-3 py-3 rounded-xl border text-xs font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                          paymentMode === "mixed"
                            ? "bg-gradient-to-r from-green-600 to-emerald-500 border-transparent text-white shadow-sm"
                            : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 hover:bg-white"
                        }`}>
                        <Merge className="w-4 h-4 shrink-0" />
                        <span>Mixed</span>
                      </button>
                    </div>
                    {!paymentMethodsLoading && paymentMethods.length === 0 && (
                      <p className="mt-2 text-xs text-red-600">Enable at least one payment method in Settings to accept orders.</p>
                    )}
                  </div>

                  {paymentMode === "single" && selectedPaymentMethod?.type === "cash" && (
                    <>
                      <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-2">
                        <div className="flex justify-between text-sm">
                          <span className="text-gray-500">Amount Tendered</span>
                          <span className="font-bold text-gray-900">{fmtBHD(tendered)}</span>
                        </div>
                        <div className="flex justify-between text-sm border-t border-gray-200 pt-2">
                          <span className="text-gray-500">Change</span>
                          <span className={`font-bold ${cashChange > 0 ? "text-green-600" : "text-gray-300"}`}>{fmtBHD(cashChange)}</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Cash Tendered (BHD)</div>
                        <input
                          type="number" min="0" step="0.001" inputMode="decimal"
                          value={cashTendered}
                          onChange={e => { setCashTendered(e.target.value); setPaymentError(""); }}
                          className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-xl font-bold text-right text-gray-900 focus:outline-none focus:border-green-400 mb-3"
                        />
                        <Numpad value={cashTendered} onChange={value => { setCashTendered(value); setPaymentError(""); }} />
                        <div className="grid grid-cols-5 gap-2 mt-3">
                          <button onClick={() => { setCashTendered(checkoutTotal.toFixed(3)); setPaymentError(""); }}
                            className="py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 transition-colors">Exact</button>
                          {[2, 5, 10, 20].map(value => (
                            <button key={value} onClick={() => { setCashTendered((Math.ceil(checkoutTotal / value) * value).toFixed(3)); setPaymentError(""); }}
                              className="py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 transition-colors">
                              BHD {value}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {paymentMode === "single" && selectedPaymentMethod?.type === "voucher" && (
                    <div>
                      <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Voucher Reference *</div>
                      <input
                        value={paymentReference}
                        maxLength={120}
                        onChange={e => { setPaymentReference(e.target.value); setPaymentError(""); }}
                        placeholder="Enter voucher or gift-card reference"
                        className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-900 focus:outline-none focus:border-green-400"
                      />
                    </div>
                  )}

                  {paymentMode === "mixed" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-widest">Split Tenders</div>
                        <button
                          onClick={() => {
                            const nextMethod = paymentMethods.find(method => !splitTenders.some(line => line.paymentMethodId === method.id)) ?? paymentMethods[0];
                            if (!nextMethod) return;
                            setSplitTenders(lines => [...lines, {
                              key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                              paymentMethodId: nextMethod.id, amount: "", tenderedAmount: "", reference: "",
                            }]);
                            setPaymentError("");
                          }}
                          className="text-xs font-semibold text-green-700 hover:text-green-800">+ Add tender</button>
                      </div>
                      {splitTenders.map((line, index) => {
                        const method = paymentMethods.find(candidate => candidate.id === line.paymentMethodId);
                        return (
                          <div key={line.key} className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-gray-500 shrink-0">Tender {index + 1}</span>
                              <select
                                value={line.paymentMethodId}
                                onChange={e => setSplitTenders(lines => lines.map(current => current.key === line.key
                                  ? { ...current, paymentMethodId: e.target.value, tenderedAmount: "", reference: "" }
                                  : current))}
                                className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm">
                                {paymentMethods.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                              </select>
                              {splitTenders.length > 2 && (
                                <button aria-label={`Remove tender ${index + 1}`}
                                  onClick={() => setSplitTenders(lines => lines.filter(current => current.key !== line.key))}
                                  className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="text-[11px] text-gray-500">
                                Allocated amount (BHD)
                                <input type="number" min="0" step="0.001" inputMode="decimal" value={line.amount}
                                  onChange={e => setSplitTenders(lines => lines.map(current => current.key === line.key ? { ...current, amount: e.target.value } : current))}
                                  className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-900" />
                              </label>
                              {method?.type === "cash" && (
                                <label className="text-[11px] text-gray-500">
                                  Cash tendered (BHD)
                                  <input type="number" min="0" step="0.001" inputMode="decimal" value={line.tenderedAmount || line.amount}
                                    onChange={e => setSplitTenders(lines => lines.map(current => current.key === line.key ? { ...current, tenderedAmount: e.target.value } : current))}
                                    className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-900" />
                                </label>
                              )}
                            </div>
                            {method?.type === "voucher" && (
                              <input value={line.reference} maxLength={120}
                                onChange={e => setSplitTenders(lines => lines.map(current => current.key === line.key ? { ...current, reference: e.target.value } : current))}
                                placeholder="Voucher reference *"
                                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
                            )}
                          </div>
                        );
                      })}
                      <div className="flex justify-between border-t border-gray-200 pt-3 text-sm">
                        <span className="text-gray-500">Allocated / due</span>
                        <span className={`font-bold ${Math.abs(splitAllocated - checkoutTotal) > 0.0005 ? "text-amber-700" : "text-gray-900"}`}>
                          {fmtBHD(splitAllocated)} / {fmtBHD(checkoutTotal)}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Cash change</span>
                        <span className="font-bold text-gray-900">{fmtBHD(splitChange)}</span>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                    Payment methods are recorded for reconciliation only. This checkout does not charge cards or payment gateways, and configured fees are not added to the order total.
                  </div>
                  {paymentValidationMessage && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
                      {paymentValidationMessage}
                    </div>
                  )}
                  {paymentError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
                      {paymentError}
                    </div>
                  )}
                </div>
              </div>
              <div className="px-6 pb-6 pt-3 border-t border-gray-100 shrink-0">
                <button
                  onClick={() => { if (!completeOrderMutation.isPending && !orderSuccess) completeOrderMutation.mutate(); }}
                  disabled={completeOrderMutation.isPending || orderSuccess || cart.length === 0 || Boolean(paymentValidationMessage)}
                  className={`w-full h-14 rounded-2xl text-white font-bold text-base transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-70 disabled:cursor-not-allowed ${orderSuccess ? "bg-gradient-to-r from-emerald-500 to-green-400 shadow-emerald-200" : "bg-gradient-to-r from-green-600 to-emerald-500 hover:from-green-500 hover:to-emerald-400 shadow-green-200"}`}>
                  <CheckCircle2 className="w-5 h-5" />
                  {completeOrderMutation.isPending ? "Saving order…" : orderSuccess ? "✓ Order saved!" : "Complete Order"}
                </button>
              </div>
            </OverlayPanel>
          )}

          {/* ── TABLES ──────────────────────────────────────────────────────── */}
          {overlay === "tables" && (
            <OverlayPanel title="Floor Plan" icon={Table2} iconColor="text-blue-600" onClose={() => setOverlay(null)} maxW="max-w-2xl">
              <div className="px-6 py-3 border-b border-gray-100 flex items-center gap-4 shrink-0">
                {(["available","occupied","reserved","cleaning"] as TableStatus[]).map(s => (
                  <div key={s} className="flex items-center gap-1.5 text-xs text-gray-500 capitalize">
                    <span className={`w-2.5 h-2.5 rounded-full ${TABLE_STATUS_STYLE[s].dot}`} />
                    {s}
                  </div>
                ))}
              </div>
              <ScrollArea className="flex-1 p-5">
                <div className="grid grid-cols-4 gap-3">
                  {MOCK_TABLES.map(t => {
                    const s = TABLE_STATUS_STYLE[t.status];
                    return (
                      <button key={t.id} onClick={() => { setSelectedTable(t); setOverlay(null); }}
                        className={`relative flex flex-col rounded-2xl border p-4 transition-all hover:shadow-md text-left ${s.card} ${selectedTable?.id === t.id ? "ring-2 ring-red-400 ring-offset-1" : ""}`}>
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-bold text-gray-900 text-sm">{t.name}</span>
                          <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                        </div>
                        <div className="text-[10px] text-gray-500">{t.capacity} seats</div>
                        {t.status === "occupied" && (
                          <div className="mt-1.5 space-y-0.5">
                            <div className="text-[10px] text-gray-600 font-medium">{t.covers} covers</div>
                            <div className="text-[10px] text-gray-500">{t.waiter?.split(" ")[0]}</div>
                            <div className="text-[10px] text-gray-400">Since {t.since}</div>
                          </div>
                        )}
                        <div className={`text-[9px] font-bold uppercase mt-2 ${s.label}`}>{t.status}</div>
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </OverlayPanel>
          )}

          {/* ── RUNNING ORDERS ──────────────────────────────────────────────── */}
          {overlay === "orders" && (
            <OverlayPanel title="Running Orders" icon={ClipboardList} iconColor="text-red-600" onClose={() => setOverlay(null)} maxW="max-w-lg">
              <ScrollArea className="flex-1">
                {heldOrders.length > 0 && (
                  <div className="px-6 pt-5">
                    <div className="text-xs font-bold text-amber-600 uppercase tracking-widest mb-2">Held Orders</div>
                    <div className="space-y-2">
                      {heldOrders.map((h, i) => (
                        <div key={i} className="flex items-center justify-between p-3 rounded-xl border border-amber-200 bg-amber-50">
                          <div>
                            <div className="text-sm font-semibold text-gray-900">{h.label}</div>
                            <div className="text-xs text-gray-500">{h.cart.reduce((s,ci)=>s+ci.qty,0)} items · {fmtBHD(h.cart.reduce((s,ci)=>s+ci.item.price*ci.qty,0))}</div>
                          </div>
                          <button onClick={() => resumeOrder(i)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold hover:bg-amber-400 transition-colors">
                            <Play className="w-3 h-3" /> Resume
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="px-6 py-5 space-y-2">
                  <div className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Live Orders</div>
                  {MOCK_RUNNING_ORDERS.map(o => {
                    const kc = KITCHEN_COLORS[o.status];
                    return (
                      <div key={o.id} className={`flex items-center justify-between p-4 rounded-xl border ${kc.bg} ${kc.border}`}>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-gray-900 text-sm">{o.orderNum} · {o.table}</span>
                            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${KITCHEN_BADGE[o.status]}`}>{o.status}</span>
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5">{o.waiter.split(" ")[0]} · {o.items} items · {o.time}</div>
                        </div>
                        <div className="text-sm font-bold text-gray-900">{fmtBHD(o.total)}</div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </OverlayPanel>
          )}

          {/* ── KITCHEN ─────────────────────────────────────────────────────── */}
          {overlay === "kitchen" && (
            <OverlayPanel title="Kitchen Display" icon={ChefHat} iconColor="text-violet-600" onClose={() => setOverlay(null)} maxW="max-w-2xl">
              <ScrollArea className="flex-1 p-5">
                <div className="grid grid-cols-2 gap-4">
                  {(["pending","preparing","ready","served"] as KitchenStatus[]).map(status => {
                    const orders = MOCK_RUNNING_ORDERS.filter(o => o.status === status);
                    const labels: Record<KitchenStatus, string> = { pending:"Pending", preparing:"Preparing", ready:"Ready to Serve", served:"Served" };
                    const kc = KITCHEN_COLORS[status];
                    return (
                      <div key={status} className={`rounded-2xl border p-4 ${kc.bg} ${kc.border}`}>
                        <div className={`font-bold text-sm mb-4 flex items-center justify-between ${kc.text}`}>
                          <span>{labels[status]}</span>
                          <span className={`rounded-full w-6 h-6 flex items-center justify-center text-xs font-black ${KITCHEN_BADGE[status]}`}>{orders.length}</span>
                        </div>
                        <div className="space-y-2">
                          {orders.length === 0 ? (
                            <div className="text-xs text-center text-gray-400 py-6">No orders</div>
                          ) : orders.map(o => (
                            <div key={o.id} className="bg-white rounded-xl p-3 border border-gray-100 shadow-sm">
                              <div className="font-bold text-sm text-gray-900">{o.orderNum} · {o.table}</div>
                              <div className="text-xs text-gray-500 mt-0.5">{o.items} items · {o.time}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </OverlayPanel>
          )}

          {/* ── CUSTOMERS ───────────────────────────────────────────────────── */}
          {overlay === "customers" && (
            <OverlayPanel title="Customers" icon={Users} iconColor="text-blue-600" onClose={() => setOverlay(null)} maxW="max-w-md">
              <div className="px-6 py-3 border-b border-gray-100 shrink-0">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input value={customerSearch} onChange={e => setCustomerSearch(e.target.value)} placeholder="Search by name or phone…"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-4 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400" />
                </div>
              </div>
              <ScrollArea className="flex-1 p-5">
                <div className="space-y-2">
                  {MOCK_CUSTOMERS.filter(c =>
                    !customerSearch || c.name.toLowerCase().includes(customerSearch.toLowerCase()) || c.phone.includes(customerSearch)
                  ).map(c => (
                    <button key={c.id} onClick={() => { setSelectedCustomer(c); setOverlay(null); }}
                      className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                        selectedCustomer?.id === c.id ? "border-blue-300 bg-blue-50" : "border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm"
                      }`}>
                      <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-sm font-bold text-gray-500 shrink-0">
                        {c.name.split(" ").map(w=>w[0]).join("").slice(0,2)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-gray-900 truncate">{c.name}</div>
                        <div className="text-xs text-gray-400">{c.phone}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          c.type==="member" ? "bg-amber-100 text-amber-700" : c.type==="corporate" ? "bg-violet-100 text-violet-700" : "bg-gray-100 text-gray-500"
                        }`}>{c.type}</span>
                        {c.points > 0 && <div className="text-[10px] text-amber-600 font-semibold mt-1">{c.points} pts</div>}
                      </div>
                    </button>
                  ))}
                </div>
              </ScrollArea>
            </OverlayPanel>
          )}

          {/* ── DISCOUNT ────────────────────────────────────────────────────── */}
          {overlay === "discount" && (
            <OverlayPanel title="Apply Discount" icon={Tag} iconColor="text-green-600" onClose={() => setOverlay(null)} maxW="max-w-xs">
              <div className="px-6 py-5 space-y-4">
                <div className="text-3xl font-black text-center text-green-600">{discount}%</div>
                <div className="text-xs text-center text-gray-400">Saves {fmtBHD(subtotal * discount / 100)}</div>
                <div className="grid grid-cols-3 gap-2">
                  {DISCOUNT_PRESETS.map(p => (
                    <button key={p} onClick={() => setDiscount(p)}
                      className={`py-3 rounded-xl font-bold text-sm transition-colors border ${
                        discount === p ? "bg-gradient-to-r from-green-600 to-emerald-500 border-transparent text-white" : "border-gray-200 bg-gray-50 text-gray-700 hover:border-gray-300"
                      }`}>
                      {p}%
                    </button>
                  ))}
                </div>
                <input type="range" min={0} max={50} value={discount} onChange={e => setDiscount(Number(e.target.value))} className="w-full accent-green-500" />
                <div className="flex gap-2">
                  <button onClick={() => { setDiscount(0); setOverlay(null); }}
                    className="flex-1 h-11 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 font-semibold text-sm transition-colors">
                    Clear
                  </button>
                  <button onClick={() => setOverlay(null)}
                    className="flex-1 h-11 rounded-xl bg-gradient-to-r from-green-600 to-emerald-500 hover:from-green-500 hover:to-emerald-400 text-white font-bold text-sm transition-colors">
                    Apply
                  </button>
                </div>
              </div>
            </OverlayPanel>
          )}

          {/* ── INSTRUCTIONS ────────────────────────────────────────────────── */}
          {overlay === "instructions" && (
            <OverlayPanel title="Special Instructions" icon={Utensils} iconColor="text-red-500" onClose={() => setOverlay(null)} maxW="max-w-sm">
              <div className="px-6 py-5 space-y-3">
                <textarea value={instructionText} onChange={e => setInstructionText(e.target.value)} rows={4}
                  placeholder="e.g. No onions, extra sauce, mild spice…"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-red-400 resize-none" />
                <div className="flex gap-1.5 flex-wrap">
                  {["No onions","Extra spicy","Less salt","Well done","Allergy: nuts"].map(s => (
                    <button key={s} onClick={() => setInstructionText(t => t ? t + ", " + s : s)}
                      className="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs text-gray-600 transition-colors">
                      {s}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setOverlay(null)}
                    className="flex-1 h-11 rounded-xl border border-gray-200 bg-gray-50 text-gray-700 font-semibold text-sm hover:bg-gray-100 transition-colors">
                    Cancel
                  </button>
                  <button onClick={() => {
                    if (instructionItemId) setCart(prev => prev.map(ci => ci.item.id === instructionItemId ? { ...ci, note: instructionText } : ci));
                    setOverlay(null);
                  }} className="flex-1 h-11 rounded-xl bg-gradient-to-r from-red-600 to-rose-500 hover:from-red-500 hover:to-rose-400 text-white font-bold text-sm transition-colors">
                    Save Note
                  </button>
                </div>
              </div>
            </OverlayPanel>
          )}

          {/* ── SHIFT ───────────────────────────────────────────────────────── */}
          {overlay === "shift" && (
            <OverlayPanel title="Shift Summary" icon={Zap} iconColor="text-amber-500" onClose={() => setOverlay(null)} maxW="max-w-md">
              <ScrollArea className="flex-1 p-6">
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label:"Shift Started",  value:"08:00 AM",       color:"text-gray-900" },
                      { label:"Opening Cash",   value:"BHD 200.000",    color:"text-gray-900" },
                      { label:"Current Sales",  value:"BHD 1,847.500",  color:"text-green-600" },
                      { label:"Total Orders",   value:"47",             color:"text-gray-900" },
                    ].map(row => (
                      <div key={row.label} className="bg-gray-50 border border-gray-200 rounded-xl p-3">
                        <div className="text-xs text-gray-400">{row.label}</div>
                        <div className={`text-base font-bold mt-0.5 ${row.color}`}>{row.value}</div>
                      </div>
                    ))}
                  </div>
                  <div className="border border-gray-200 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Sales Breakdown</div>
                    {[
                      { label:"Cash Sales",       value:892.500,  color:"text-emerald-600" },
                      { label:"Card Sales",       value:645.000,  color:"text-blue-600"    },
                      { label:"BenefitPay Sales", value:310.000,  color:"text-violet-600"  },
                    ].map(row => (
                      <div key={row.label} className="flex justify-between text-sm">
                        <span className="text-gray-500">{row.label}</span>
                        <span className={`font-bold ${row.color}`}>{fmtBHD(row.value)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button className="flex-1 h-11 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 text-sm font-semibold flex items-center justify-center gap-2 transition-colors">
                      <Printer className="w-4 h-4" /> Print Summary
                    </button>
                    <button className="flex-1 h-11 rounded-xl bg-gradient-to-r from-red-600 to-rose-500 hover:from-red-500 hover:to-rose-400 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors">
                      <LogOut className="w-4 h-4" /> End Shift
                    </button>
                  </div>
                </div>
              </ScrollArea>
            </OverlayPanel>
          )}
          {/* ── RESERVATIONS ────────────────────────────────────────────────── */}
          {overlay === "reservations" && (
            <OverlayPanel title="Reservations" icon={BookOpen} iconColor="text-blue-600" onClose={() => setOverlay(null)} maxW="max-w-lg">
              <ScrollArea className="flex-1 p-5">
                <div className="space-y-3">
                  {[
                    { time:"12:00 PM", name:"Al-Khalifa Family",  guests:6, table:"T-11", phone:"+973 3300 1122", note:"Birthday celebration" },
                    { time:"01:30 PM", name:"Gulf Catering Co.",   guests:10, table:"T-06", phone:"+973 1700 0011", note:"Corporate lunch" },
                    { time:"02:00 PM", name:"Mohammed Al-Baker",   guests:3, table:"T-04", phone:"+973 3344 5566", note:"" },
                    { time:"07:00 PM", name:"Noor Ibrahim Party",  guests:8, table:"T-11", phone:"+973 3311 9900", note:"Anniversary dinner" },
                    { time:"08:30 PM", name:"Al-Rashid Group",     guests:5, table:"T-06", phone:"+973 3322 7788", note:"Window seat requested" },
                  ].map((r, i) => (
                    <div key={i} className="flex items-center gap-4 p-4 rounded-2xl border border-gray-200 bg-white hover:border-blue-200 hover:bg-blue-50/40 transition-all">
                      <div className="w-16 shrink-0 text-center">
                        <div className="text-sm font-black text-blue-600">{r.time}</div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-gray-900">{r.name}</div>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className="text-xs text-gray-500 flex items-center gap-1"><Users className="w-3 h-3" /> {r.guests} guests</span>
                          <span className="text-xs text-gray-500 flex items-center gap-1"><Table2 className="w-3 h-3" /> {r.table}</span>
                          <span className="text-xs text-gray-400">{r.phone}</span>
                        </div>
                        {r.note && <div className="text-[11px] text-blue-600 mt-1 italic">"{r.note}"</div>}
                      </div>
                      <button
                        onClick={() => {
                          const t = MOCK_TABLES.find(t => t.name === r.table);
                          if (t) { setSelectedTable(t); setGuestCount(r.guests); }
                          setOverlay(null);
                        }}
                        className="shrink-0 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors">
                        Seat
                      </button>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </OverlayPanel>
          )}

          {/* ── SPLIT BILL ──────────────────────────────────────────────────── */}
          {overlay === "split" && (
            <OverlayPanel title="Split Bill" icon={SplitSquareHorizontal} iconColor="text-blue-600" onClose={() => setOverlay(null)} maxW="max-w-sm">
              <div className="px-6 py-5 space-y-5">
                {/* People selector */}
                <div>
                  <div className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Number of People</div>
                  <div className="grid grid-cols-4 gap-2">
                    {[2,3,4,5,6,7,8,10].map(n => (
                      <button key={n} onClick={() => setSplitPeople(n)}
                        className={`py-3 rounded-xl font-bold text-sm border transition-all ${
                          splitPeople === n
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm"
                            : "border-gray-200 bg-gray-50 text-gray-700 hover:border-gray-300"
                        }`}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Summary */}
                <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-3">
                  <div className="flex justify-between text-sm text-gray-500">
                    <span>Grand Total</span>
                    <span className="font-bold text-gray-900">{fmtBHD(total)}</span>
                  </div>
                  <div className="flex justify-between text-sm text-gray-500">
                    <span>Split Between</span>
                    <span className="font-bold text-gray-900">{splitPeople} people</span>
                  </div>
                  <div className="border-t border-gray-200 pt-3 flex justify-between">
                    <span className="text-sm font-bold text-gray-700">Each Person Pays</span>
                    <span className="text-lg font-black text-green-600">{fmtBHD(total / splitPeople)}</span>
                  </div>
                </div>
                {/* Per-person breakdown */}
                <div className="space-y-2">
                  {Array.from({ length: splitPeople }, (_, i) => (
                    <div key={i} className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-white border border-gray-200">
                      <div className="flex items-center gap-2.5">
                        <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-[10px] font-black flex items-center justify-center">{i + 1}</div>
                        <span className="text-sm text-gray-600">Person {i + 1}</span>
                      </div>
                      <span className="text-sm font-bold text-gray-900">{fmtBHD(total / splitPeople)}</span>
                    </div>
                  ))}
                </div>
                <button onClick={() => setOverlay(null)}
                  className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm transition-colors">
                  Confirm Split
                </button>
              </div>
            </OverlayPanel>
          )}

          {/* ── TRANSFER TABLE ───────────────────────────────────────────────── */}
          {overlay === "transfer" && (
            <OverlayPanel title="Transfer to Table" icon={ArrowLeftRight} iconColor="text-indigo-600" onClose={() => setOverlay(null)} maxW="max-w-lg">
              <div className="px-6 py-3 border-b border-gray-100 shrink-0">
                <p className="text-xs text-gray-400">Select an available table to transfer the current order to.</p>
              </div>
              <ScrollArea className="flex-1 p-5">
                <div className="grid grid-cols-4 gap-3">
                  {MOCK_TABLES.filter(t => t.status === "available" && t.id !== selectedTable?.id).map(t => (
                    <button key={t.id}
                      onClick={() => { setSelectedTable(t); setOverlay(null); }}
                      className="flex flex-col rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left hover:border-emerald-400 hover:shadow-md transition-all">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold text-gray-900 text-sm">{t.name}</span>
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      </div>
                      <div className="text-[10px] text-gray-500">{t.capacity} seats</div>
                      <div className="text-[9px] font-bold uppercase text-emerald-700 mt-2">Available</div>
                    </button>
                  ))}
                </div>
                {MOCK_TABLES.filter(t => t.status === "available" && t.id !== selectedTable?.id).length === 0 && (
                  <div className="text-center py-12 text-gray-400">
                    <Table2 className="w-10 h-10 mx-auto mb-2 opacity-30" />
                    <div className="text-sm">No available tables</div>
                  </div>
                )}
              </ScrollArea>
            </OverlayPanel>
          )}

          {/* ── RECEIPT / PRINT ──────────────────────────────────────────────── */}
          {overlay === "receipt" && (
            <OverlayPanel title="Bill Preview" icon={Printer} iconColor="text-gray-600" onClose={() => setOverlay(null)} maxW="max-w-sm">
              <ScrollArea className="flex-1">
                <div className="px-6 py-5 space-y-4">
                  {/* Receipt header */}
                  <div className="text-center border-b border-dashed border-gray-300 pb-4">
                    <div className="w-20 h-20 rounded-2xl bg-white border border-gray-200 shadow-sm flex items-center justify-center overflow-hidden mx-auto mb-2">
                      <img src="/images/logo.png" alt="MN Logo" className="w-18 h-18 object-contain" />
                    </div>
                    <div className="font-bold text-gray-900 text-sm">Mohammed Noor Bukhari Restaurant</div>
                    <div className="text-xs text-gray-400 mt-0.5">{posBranchLabel} · Bahrain</div>
                    <div className="text-xs text-gray-400 mt-0.5">CR: 12345 · VAT: 100234567</div>
                    <div className="text-[10px] text-gray-400 mt-2">
                      {selectedTable ? `Table: ${selectedTable.name}` : "Takeaway"} · {CURRENT_WAITER}
                    </div>
                    <div className="text-[10px] text-gray-400">
                      {new Date().toLocaleString("en-BH", { timeZone:"Asia/Bahrain" })}
                    </div>
                    <div className="text-[10px] font-bold text-gray-600 mt-1">Order #1048</div>
                  </div>
                  {/* Items */}
                  <div className="space-y-2">
                    {cart.map(ci => (
                      <div key={ci.item.id} className="flex justify-between text-xs">
                        <div className="flex-1 text-gray-700">
                          <span className="font-medium">{ci.item.name}</span>
                          <span className="text-gray-400 ml-1">× {ci.qty}</span>
                          {ci.note && <div className="text-[10px] text-gray-400 italic">{ci.note}</div>}
                        </div>
                        <span className="font-semibold text-gray-900 ml-4">{fmtBHD(ci.item.price * ci.qty)}</span>
                      </div>
                    ))}
                  </div>
                  {/* Totals */}
                  <div className="border-t border-dashed border-gray-300 pt-3 space-y-1.5">
                    <div className="flex justify-between text-xs text-gray-500"><span>Subtotal</span><span>{fmtBHD(subtotal)}</span></div>
                    {discount > 0 && <div className="flex justify-between text-xs text-green-600"><span>Discount ({discount}%)</span><span>− {fmtBHD(discountAmt)}</span></div>}
                    <div className="flex justify-between text-xs text-gray-500"><span>VAT ({vatRate}%)</span><span>{fmtBHD(vatAmt)}</span></div>
                    <div className="flex justify-between text-xs text-gray-500"><span>Service Charge ({serviceRate}%)</span><span>{fmtBHD(serviceAmt)}</span></div>
                    <div className="flex justify-between text-sm font-black text-gray-900 border-t border-gray-200 pt-2">
                      <span>TOTAL</span><span className="text-green-600">{fmtBHD(total)}</span>
                    </div>
                  </div>
                  {/* Footer */}
                  <div className="text-center border-t border-dashed border-gray-300 pt-3">
                    <div className="text-[10px] text-gray-400">Thank you for dining with us!</div>
                    <div className="text-[10px] text-gray-400 mt-0.5">www.mnbrestaurant.com.bh</div>
                  </div>
                </div>
              </ScrollArea>
              <div className="px-6 pb-6 pt-3 border-t border-gray-100 shrink-0 flex gap-2">
                <button onClick={() => setOverlay(null)}
                  className="flex-1 h-11 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 font-semibold text-sm transition-colors">
                  Close
                </button>
                <button onClick={() => { window.print(); }}
                  className="flex-1 h-11 rounded-xl bg-gray-900 hover:bg-gray-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors">
                  <Printer className="w-4 h-4" /> Print
                </button>
              </div>
            </OverlayPanel>
          )}

        </div>
      )}

      {/* Notification dropdown */}
      {notifOpen && (
        <div className="fixed top-16 right-4 z-50 w-72 bg-white border border-gray-200 rounded-2xl shadow-xl p-4">
          <div className="text-sm font-bold text-gray-900 mb-3 flex items-center justify-between">
            Notifications
            <button onClick={() => setNotifOpen(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
          </div>
          {[
            { icon:ChefHat,      color:"text-violet-500", text:"T-03 Order ready to serve",  time:"2 min ago" },
            { icon:AlertCircle,  color:"text-amber-500",  text:"T-09 waiting 25+ minutes",   time:"5 min ago" },
            { icon:CheckCircle2, color:"text-green-500",  text:"T-16 payment collected",      time:"8 min ago" },
          ].map((n, i) => (
            <div key={i} className="flex items-start gap-2.5 py-2.5 border-t border-gray-100 first:border-0">
              <n.icon className={`w-4 h-4 shrink-0 mt-0.5 ${n.color}`} />
              <div>
                <div className="text-xs text-gray-700">{n.text}</div>
                <div className="text-[10px] text-gray-400 mt-0.5">{n.time}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
