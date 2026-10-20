import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useLocationContext } from "@/context/location-context";
import { LocationGuard } from "@/components/location-guard";
import { Card, CardContent } from "@/components/ui/card";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetClose } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Users, Clock, Receipt, CheckCircle, ArrowRightLeft, Combine, X, XCircle, ChevronRight, LayoutDashboard, Plus, Trash2, FileText, Printer } from "lucide-react";
import { motion } from "framer-motion";

interface TableEntry {
  id: string; number: string; zone: string; capacity: number; status: string;
  bill?: number; seated?: string; reservationName?: string; time?: string;
}

// ─── Module-level caches: persist table state across page navigations ────────
const _tableListCache:   Record<string, TableEntry[]> = {};
const _tableOrdersCache: Record<string, Record<string, { name: string; price: number; qty: number }[]>> = {};
const _seatedAtCache:    Record<string, Record<string, number>> = {};

const parseSeatedMs = (seated: string): number => {
  const h = seated.match(/(\d+)h/);
  const m = seated.match(/(\d+)m/);
  return ((h ? parseInt(h[1]) : 0) * 60 + (m ? parseInt(m[1]) : 0)) * 60_000;
};

const formatElapsed = (ms: number): string => {
  const totalSecs = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
};

export default function Tables() {
  const { selectedLocation, addRevenue } = useLocationContext();
  const [selectedTable, setSelectedTable] = useState<TableEntry | null>(null);
  const [tableList, setTableList] = useState<TableEntry[]>([]);

  // Add Table dialog state
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [addTableZone, setAddTableZone] = useState("");
  const [newCapacity, setNewCapacity] = useState(4);
  const [newTableNumber, setNewTableNumber] = useState("");

  // Delete confirmation state
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [tableToDelete, setTableToDelete] = useState<TableEntry | null>(null);

  // Zone/Floor state
  const [activeZone, setActiveZone] = useState<string>('all');
  const [extraZones, setExtraZones] = useState<string[]>([]);
  const [addFloorOpen, setAddFloorOpen] = useState(false);
  const [newFloorName, setNewFloorName] = useState("");
  const [deleteFloorOpen, setDeleteFloorOpen] = useState(false);
  const [floorToDelete, setFloorToDelete] = useState<string | null>(null);

  // Fetch tables from DB
  const { data: dbTables } = useQuery({
    queryKey: ["restaurant-tables", selectedLocation],
    queryFn: () => api.tables.list(selectedLocation === "all" ? "all" : selectedLocation),
    staleTime: 30_000,
  });

  // DB mutation for persisting table updates
  const tablePatchMutation = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: any }) => api.tables.update(id, changes),
  });

  // Seed from DB when data arrives (or restore from cache on navigation)
  useEffect(() => {
    if (_tableListCache[selectedLocation]) {
      setTableList(_tableListCache[selectedLocation]);
      setTableOrders(_tableOrdersCache[selectedLocation] ?? {});
      setSeatedAtMap(_seatedAtCache[selectedLocation] ?? {});
    } else if (dbTables) {
      const list: TableEntry[] = dbTables.map((t: any) => ({
        id: t.id,
        number: t.number,
        zone: t.zone,
        capacity: t.capacity,
        status: t.status,
        bill: t.bill != null ? Number(t.bill) : undefined,
        seated: t.seated ?? undefined,
        reservationName: t.reservation_name ?? t.reservationName ?? undefined,
        time: t.reservation_time ?? t.time ?? undefined,
      }));
      const seedMap: Record<string, number> = {};
      list.filter(t => t.status === 'Occupied' && t.seated).forEach(t => {
        seedMap[t.id] = Date.now() - parseSeatedMs(t.seated!);
      });
      setTableList(list);
      setTableOrders({});
      setSeatedAtMap(seedMap);
      _tableListCache[selectedLocation] = list;
      _tableOrdersCache[selectedLocation] = {};
      _seatedAtCache[selectedLocation] = seedMap;
    }
    setSelectedTable(null);
    setActiveZone('all');
    setExtraZones([]);
  }, [dbTables, selectedLocation]);

  // Keep module-level caches in sync so navigating away and back preserves state
  const dataZones = [...new Set(tableList.map(t => t.zone))];
  const tableZones = [...dataZones, ...extraZones.filter(z => !dataZones.includes(z))];
  const visibleZones = activeZone === 'all' ? tableZones : tableZones.filter(z => z === activeZone);

  const handleAddTable = () => {
    const num = newTableNumber.trim() || "01";
    const newTable: TableEntry = {
      id: `T-${num}`,
      number: num,
      zone: addTableZone,
      capacity: newCapacity,
      status: 'Available',
    };
    setTableList(prev => [...prev, newTable]);
    setAddTableOpen(false);
    setNewCapacity(4);
    setNewTableNumber("");
  };

  const openAddDialog = (zone: string) => {
    const zoneTables = tableList.filter(t => t.zone === zone);
    const maxNum = zoneTables.reduce((max, t) => {
      const n = parseInt(t.number, 10);
      return isNaN(n) ? max : Math.max(max, n);
    }, 0);
    const suggested = String(maxNum + 1).padStart(2, '0');
    setAddTableZone(zone);
    setNewTableNumber(suggested);
    setNewCapacity(4);
    setAddTableOpen(true);
  };

  // ─── Action dialog state ────────────────────────────────────────────────
  const [viewOrderOpen, setViewOrderOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [reservationOpen, setReservationOpen] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [addItemSearch, setAddItemSearch] = useState('');
  const [addItemCategory, setAddItemCategory] = useState<string>('All');
  const [addItemPick, setAddItemPick] = useState<{ name: string; price: number; category: string } | null>(null);
  const [addItemQty, setAddItemQty] = useState(1);
  const [removeItemIdx, setRemoveItemIdx] = useState<number | null>(null);

  const [transferTarget, setTransferTarget] = useState<string | null>(null);
  const [mergeTargets, setMergeTargets] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'tap'>('card');
  const [resName, setResName] = useState('');
  const [resTime, setResTime] = useState('');
  const [tableOrders, setTableOrders] = useState<Record<string, { name: string; price: number; qty: number }[]>>({});
  const [seatedAtMap, setSeatedAtMap] = useState<Record<string, number>>({});

  // Keep module-level caches in sync so navigating away and back preserves state
  // Only cache when we have real data — empty arrays must not overwrite a pending load
  useEffect(() => { if (selectedLocation && tableList.length > 0) _tableListCache[selectedLocation] = tableList; }, [tableList, selectedLocation]);
  useEffect(() => { if (selectedLocation) _tableOrdersCache[selectedLocation] = tableOrders; }, [tableOrders, selectedLocation]);
  useEffect(() => { if (selectedLocation) _seatedAtCache[selectedLocation] = seatedAtMap; }, [seatedAtMap, selectedLocation]);
  const [now, setNow] = useState(Date.now());

  // Tick every second for live seated time
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // ── Real menu items from DB ──────────────────────────────────────────────────
  const { data: rawMenuItems = [] } = useQuery({
    queryKey: ["menu-items"],
    queryFn: api.menu.items,
    staleTime: 60_000,
  });
  const MENU_ITEMS = (rawMenuItems as any[]).filter(i => i.available !== false).map(i => ({
    name: i.name, price: Number(i.price), category: i.categoryName ?? "Menu",
  }));

  const getOrderItems = (table: TableEntry) => {
    if (tableOrders[table.id]) return tableOrders[table.id];
    const bill = table.bill || 0;
    const items: { name: string; price: number; qty: number }[] = [];
    let remaining = bill;
    const seed = table.id.charCodeAt(table.id.length - 1);
    const shuffled = [...MENU_ITEMS].sort((a, b) => ((seed * a.price) % 7) - ((seed * b.price) % 7));
    for (const item of shuffled) {
      if (remaining < item.price) break;
      const qty = Math.min(Math.floor(remaining / item.price), 2);
      if (qty > 0) { items.push({ ...item, qty }); remaining -= qty * item.price; }
    }
    return items;
  };

  const updateTable = (id: string, changes: Partial<TableEntry>) => {
    setTableList(prev => prev.map(t => t.id === id ? { ...t, ...changes } : t));
    setSelectedTable(prev => prev?.id === id ? { ...prev, ...changes } : prev);
    // Persist to DB
    const dbChanges: Record<string, any> = {};
    if (changes.status !== undefined)          dbChanges.status = changes.status;
    if (changes.bill !== undefined)            dbChanges.bill   = changes.bill;
    if (changes.seated !== undefined)          dbChanges.seated = changes.seated;
    if (changes.reservationName !== undefined) dbChanges.reservationName = changes.reservationName;
    if (changes.time !== undefined)            dbChanges.reservationTime = changes.time;
    if (Object.keys(dbChanges).length) tablePatchMutation.mutate({ id, changes: dbChanges });
  };

  const handleOpenTable = () => {
    if (!selectedTable) return;
    updateTable(selectedTable.id, { status: 'Occupied', bill: 0 });
    setTableOrders(prev => ({ ...prev, [selectedTable.id]: [] }));
    setSeatedAtMap(prev => ({ ...prev, [selectedTable.id]: Date.now() }));
  };

  const handleAddReservation = () => {
    if (!selectedTable || !resName.trim() || !resTime.trim()) return;
    updateTable(selectedTable.id, { status: 'Reserved', reservationName: resName.trim(), time: resTime.trim() });
    setResName(''); setResTime(''); setReservationOpen(false);
  };

  const handleSeatGuests = () => {
    if (!selectedTable) return;
    updateTable(selectedTable.id, { status: 'Occupied', bill: 0, reservationName: undefined, time: undefined });
    setTableOrders(prev => ({ ...prev, [selectedTable.id]: [] }));
    setSeatedAtMap(prev => ({ ...prev, [selectedTable.id]: Date.now() }));
  };

  const handleCancelReservation = () => {
    if (!selectedTable) return;
    updateTable(selectedTable.id, { status: 'Available', reservationName: undefined, time: undefined });
  };

  const handleAddItem = (item: { name: string; price: number; qty?: number }) => {
    if (!selectedTable) return;
    const addQty = item.qty ?? 1;
    const current = getOrderItems(selectedTable);
    const existing = current.find(i => i.name === item.name);
    const updated = existing
      ? current.map(i => i.name === item.name ? { ...i, qty: i.qty + addQty } : i)
      : [...current, { name: item.name, price: item.price, qty: addQty }];
    setTableOrders(prev => ({ ...prev, [selectedTable.id]: updated }));
    const newBill = updated.reduce((sum, i) => sum + i.price * i.qty, 0);
    updateTable(selectedTable.id, { bill: newBill });
    setAddItemOpen(false);
  };

  const handleRemoveItem = (idx: number) => {
    if (!selectedTable) return;
    const items = getOrderItems(selectedTable);
    const newItems = items.filter((_, i) => i !== idx);
    const newBill = newItems.reduce((sum, i) => sum + i.price * i.qty, 0);
    setTableOrders(prev => ({ ...prev, [selectedTable.id]: newItems }));
    updateTable(selectedTable.id, { bill: newBill });
    setRemoveItemIdx(null);
  };

  const handleTransfer = () => {
    if (!selectedTable || !transferTarget) return;
    const target = tableList.find(t => t.id === transferTarget);
    if (!target) return;
    const orders = getOrderItems(selectedTable);
    updateTable(transferTarget, { status: 'Occupied', bill: selectedTable.bill });
    setTableOrders(prev => ({ ...prev, [transferTarget]: orders }));
    updateTable(selectedTable.id, { status: 'Available', bill: undefined });
    setTableOrders(prev => { const n = { ...prev }; delete n[selectedTable.id]; return n; });
    // Transfer seated timestamp to new table
    setSeatedAtMap(prev => { const n = { ...prev }; n[transferTarget] = n[selectedTable.id] ?? Date.now(); delete n[selectedTable.id]; return n; });
    setTransferTarget(null); setTransferOpen(false); setSelectedTable(null);
  };

  const handleMerge = () => {
    if (!selectedTable || mergeTargets.length === 0) return;
    const targets = tableList.filter(t => mergeTargets.includes(t.id));
    const combinedBill = (selectedTable.bill || 0) + targets.reduce((s, t) => s + (t.bill || 0), 0);
    const mergedOrders = [...getOrderItems(selectedTable), ...targets.flatMap(t => getOrderItems(t))];
    updateTable(selectedTable.id, { bill: combinedBill });
    setTableOrders(prev => ({ ...prev, [selectedTable.id]: mergedOrders }));
    mergeTargets.forEach(id => {
      updateTable(id, { status: 'Available', bill: undefined });
      setTableOrders(prev => { const n = { ...prev }; delete n[id]; return n; });
      setSeatedAtMap(prev => { const n = { ...prev }; delete n[id]; return n; });
    });
    setMergeTargets([]); setMergeOpen(false);
  };

  const handlePayment = () => {
    if (!selectedTable) return;
    const bill = selectedTable.bill ?? 0;
    if (bill > 0) addRevenue(selectedLocation, bill);
    updateTable(selectedTable.id, { status: 'Available', bill: undefined });
    setTableOrders(prev => { const n = { ...prev }; delete n[selectedTable.id]; return n; });
    setSeatedAtMap(prev => { const n = { ...prev }; delete n[selectedTable.id]; return n; });
    setPaymentOpen(false); setSelectedTable(null);
  };

  const handleDeleteFloor = () => {
    if (!floorToDelete) return;
    setTableList(prev => prev.filter(t => t.zone !== floorToDelete));
    setExtraZones(prev => prev.filter(z => z !== floorToDelete));
    setActiveZone('all');
    setFloorToDelete(null);
    setDeleteFloorOpen(false);
  };

  const handleAddFloor = () => {
    const name = newFloorName.trim();
    if (!name || tableZones.includes(name)) return;
    setExtraZones(prev => [...prev, name]);
    setActiveZone(name);
    setNewFloorName("");
    setAddFloorOpen(false);
  };

  const handleDeleteTable = () => {
    if (!tableToDelete) return;
    setTableList(prev => prev.filter(t => t.id !== tableToDelete.id));
    setTableToDelete(null);
    setDeleteConfirmOpen(false);
    setSelectedTable(null);
  };

  const getStatusStyles = (status: string) => {
    switch (status) {
      case 'Available': 
        return {
          card: 'bg-card border-border hover:border-green-500/50 shadow-sm',
          topBar: 'bg-green-500',
          badge: 'bg-green-500/10 text-green-600 border-green-500/20',
          dot: 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]'
        };
      case 'Occupied': 
        return {
          card: 'bg-secondary/50 border-border hover:border-primary/50 shadow-sm',
          topBar: 'bg-primary',
          badge: 'bg-primary/10 text-primary border-primary/20',
          dot: 'bg-primary shadow-[0_0_8px_rgba(99,102,241,0.6)]'
        };
      case 'Reserved': 
        return {
          card: 'bg-orange-50/30 dark:bg-orange-950/20 border-border hover:border-orange-500/50 shadow-sm',
          topBar: 'bg-orange-500',
          badge: 'bg-orange-500/10 text-orange-600 border-orange-500/20',
          dot: 'bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.6)]'
        };
      default: 
        return {
          card: 'bg-card border-border',
          topBar: 'bg-border',
          badge: 'bg-muted text-muted-foreground',
          dot: 'bg-muted'
        };
    }
  };

  const renderTableCard = (table: TableEntry) => {
    const styles = getStatusStyles(table.status);
    return (
      <Card 
        key={table.id}
        className={`relative overflow-hidden cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md border rounded-2xl group ${styles.card}`}
        onClick={() => setSelectedTable(table)}
      >
        <div className="absolute right-[-20%] bottom-[-20%] w-[120%] h-[120%] rounded-full border-[12px] border-foreground/5 opacity-20 pointer-events-none group-hover:scale-105 transition-transform duration-500" />
        <div className={`absolute top-0 left-0 right-0 h-1.5 ${styles.topBar}`} />
        <CardContent className="p-5 flex flex-col h-full z-10 relative">
          <div className="flex justify-between items-start mb-6">
            <div className="flex items-center gap-2">
              <div className={`w-2.5 h-2.5 rounded-full ${styles.dot}`} />
              <div className="text-3xl font-bold tracking-tighter text-foreground leading-none">{table.number}</div>
            </div>
            <Badge variant="outline" className={`rounded-full px-2.5 py-0.5 text-[10px] uppercase font-bold tracking-wider border ${styles.badge}`}>
              {table.status}
            </Badge>
          </div>

          <div className="mt-auto space-y-3">
            <div className="flex items-center text-sm font-medium text-muted-foreground">
              <Users className="w-4 h-4 mr-2 opacity-70" />
              <span>{table.capacity} Seats</span>
            </div>

            {table.status === 'Occupied' && (
              <div className="bg-background/80 backdrop-blur rounded-lg p-2 border border-border/50 mt-3 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-muted-foreground flex items-center gap-1 text-[11px] shrink-0"><Clock className="w-3 h-3" /> Seated</span>
                  <span className="font-semibold text-foreground text-[11px] truncate">{seatedAtMap[table.id] ? formatElapsed(now - seatedAtMap[table.id]) : '—'}</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-muted-foreground flex items-center gap-1 text-[11px] shrink-0">
                    <span className="inline-flex items-center justify-center w-3 h-3 rounded text-[7px] font-black text-muted-foreground leading-none">BD</span> Bill
                  </span>
                  <span className="font-bold text-primary text-[11px] truncate">BHD {table.bill?.toFixed(3)}</span>
                </div>
              </div>
            )}

            {table.status === 'Reserved' && (
              <div className="bg-background/80 backdrop-blur rounded-lg p-3 border border-border/50 mt-4 space-y-2">
                <div className="flex items-center text-sm font-semibold text-foreground truncate">
                  <Users className="w-3.5 h-3.5 mr-2 text-orange-500" />
                  <span className="truncate">{table.reservationName}</span>
                </div>
                <div className="flex items-center text-sm text-orange-600/80 dark:text-orange-400/80 font-medium">
                  <Clock className="w-3.5 h-3.5 mr-2" />
                  <span>{table.time}</span>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  if (selectedLocation === 'all') return <LocationGuard module="Table Management" />;

  return (
    <div className="p-4 md:p-8 max-w-[1600px] mx-auto space-y-8 md:space-y-12 animate-in fade-in duration-500 pb-20 bg-background min-h-full">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 border-b border-border pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Floor Management</h1>
          <p className="text-muted-foreground mt-1 text-sm">Real-time table status and assignments</p>
        </div>
        
        <div className="flex items-center gap-6 bg-card px-4 py-2.5 rounded-xl border border-border shadow-sm">
          <div className="flex items-center gap-2 text-sm font-medium">
            <div className="w-2.5 h-2.5 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" /> 
            <span className="text-muted-foreground">Available</span>
          </div>
          <div className="w-px h-4 bg-border" />
          <div className="flex items-center gap-2 text-sm font-medium">
            <div className="w-2.5 h-2.5 rounded-full bg-primary shadow-[0_0_8px_rgba(99,102,241,0.6)]" /> 
            <span className="text-muted-foreground">Occupied</span>
          </div>
          <div className="w-px h-4 bg-border" />
          <div className="flex items-center gap-2 text-sm font-medium">
            <div className="w-2.5 h-2.5 rounded-full bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.6)]" /> 
            <span className="text-muted-foreground">Reserved</span>
          </div>
        </div>
      </div>

      {/* Zone / Floor tab strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' } as React.CSSProperties}>
        {/* All tab */}
        <button
          onClick={() => setActiveZone('all')}
          className={`shrink-0 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
            activeZone === 'all'
              ? 'bg-primary text-white border-primary shadow-sm shadow-primary/20'
              : 'bg-card text-muted-foreground border-border hover:border-primary/40 hover:text-foreground'
          }`}
        >
          All Floors
          <span className="ml-2 text-xs opacity-70">{tableList.length}</span>
        </button>

        {tableZones.map(zone => {
          const count = tableList.filter(t => t.zone === zone).length;
          const isActive = activeZone === zone;
          return (
            <div key={zone} className="relative group/tab shrink-0 flex items-center">
              <button
                onClick={() => setActiveZone(zone)}
                className={`pl-4 pr-8 py-2 rounded-xl text-sm font-semibold border transition-all ${
                  isActive
                    ? 'bg-primary text-white border-primary shadow-sm shadow-primary/20'
                    : 'bg-card text-muted-foreground border-border hover:border-primary/40 hover:text-foreground'
                }`}
              >
                {zone}
                <span className="ml-2 text-xs opacity-70">{count}</span>
              </button>
              {/* Delete floor × */}
              <button
                onClick={e => {
                  e.stopPropagation();
                  setFloorToDelete(zone);
                  setDeleteFloorOpen(true);
                }}
                className={`absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full flex items-center justify-center opacity-0 group-hover/tab:opacity-100 transition-opacity ${
                  isActive ? 'text-white/80 hover:text-white hover:bg-white/20' : 'text-muted-foreground hover:text-destructive hover:bg-destructive/10'
                }`}
                title={`Delete ${zone}`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        {/* Add Floor button */}
        <button
          onClick={() => setAddFloorOpen(true)}
          className="shrink-0 px-4 py-2 rounded-xl text-sm font-semibold border-2 border-dashed border-primary/40 text-primary hover:bg-primary/5 hover:border-primary transition-all flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Add Floor
        </button>
      </div>

      {visibleZones.map((zone, idx) => {
        const zoneTables = tableList.filter(t => t.zone === zone);
        return (
          <div key={zone} className={`space-y-6 ${idx > 0 ? 'pt-6' : ''}`}>
            <div className="flex items-center gap-3 mb-6">
              <div className="h-8 w-8 rounded-lg bg-secondary flex items-center justify-center text-foreground">
                <LayoutDashboard className="h-4 w-4" />
              </div>
              <h2 className="text-xl font-bold tracking-tight text-foreground">{zone}</h2>
              <Badge variant="secondary" className="ml-1 rounded-full px-2 py-0.5 text-xs font-semibold">{zoneTables.length} Tables</Badge>
              <div className="flex-1 h-px bg-border mx-4" />
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 rounded-lg text-xs gap-1.5 border-dashed border-primary/50 text-primary hover:bg-primary/5 hover:border-primary"
                onClick={() => openAddDialog(zone)}
              >
                <Plus className="w-3.5 h-3.5" /> Add Table
              </Button>
            </div>
            <div
              className="flex gap-4 overflow-x-auto pb-4 snap-x snap-mandatory"
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' } as React.CSSProperties}
            >
              {zoneTables.map(table => (
                <div
                  key={table.id}
                  className="shrink-0 snap-start w-[calc((100%-1rem)/2)] md:w-[calc((100%-4rem)/5)]"
                >
                  {renderTableCard(table)}
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* Add Table Dialog */}
      <Dialog open={addTableOpen} onOpenChange={setAddTableOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
                <Plus className="w-4 h-4 text-primary" />
              </div>
              Add Table
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-1">
            {/* Zone */}
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">Zone</p>
              <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-muted/50 border border-border">
                <LayoutDashboard className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm font-semibold text-foreground">{addTableZone}</span>
              </div>
            </div>

            {/* Table Number */}
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">
                Table Number
                <span className="ml-2 text-xs text-muted-foreground/60 font-normal">Auto-suggested — you can change it</span>
              </p>
              <input
                type="text"
                value={newTableNumber}
                onChange={e => setNewTableNumber(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border-2 border-border bg-card text-foreground text-2xl font-bold tracking-wider text-center focus:outline-none focus:border-primary transition-colors"
                placeholder="01"
                maxLength={4}
              />
            </div>

            {/* Capacity */}
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-3">
                Seating Capacity
                <span className="ml-2 font-bold text-foreground">{newCapacity} seats</span>
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[2, 4, 6, 8, 10, 12].map(cap => (
                  <button
                    key={cap}
                    onClick={() => setNewCapacity(cap)}
                    className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-all ${
                      newCapacity === cap
                        ? 'border-primary bg-primary/10 text-primary shadow-sm'
                        : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground'
                    }`}
                  >
                    {cap}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2">Select number of seats</p>
            </div>

            {/* Status preview */}
            <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-green-500/5 border border-green-500/20">
              <div className="w-2.5 h-2.5 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]" />
              <span className="text-sm font-medium text-green-700 dark:text-green-400">Table will be set as Available</span>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setAddTableOpen(false)}>
              Cancel
            </Button>
            <Button className="flex-1 rounded-xl bg-primary text-white hover:bg-primary/90 gap-2" onClick={handleAddTable}>
              <Plus className="w-4 h-4" /> Add Table
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Table Detail Sheet */}
      <Sheet open={!!selectedTable} onOpenChange={(open) => !open && setSelectedTable(null)}>
        <SheetContent className="sm:max-w-md border-l-0 shadow-2xl p-0 flex flex-col bg-card" closeIcon={false}>
          {selectedTable && (
            <>
              <div className="relative p-6 pb-8 bg-sidebar text-sidebar-foreground overflow-hidden">
                <div className="absolute right-[-10%] top-[-20%] w-[50%] h-[150%] bg-white/5 rounded-full blur-3xl pointer-events-none" />
                <SheetClose className="absolute top-4 right-4 h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white/70 hover:text-white hover:bg-white/20 transition-colors">
                  <X className="h-4 w-4" />
                </SheetClose>
                <div className="flex items-center gap-5 mt-4">
                  <div className={`w-20 h-20 rounded-2xl flex items-center justify-center text-4xl font-black bg-background text-foreground shadow-lg border-2 ${
                    selectedTable.status === 'Available' ? 'border-green-500' :
                    selectedTable.status === 'Occupied' ? 'border-primary' : 'border-orange-500'
                  }`}>
                    {selectedTable.number}
                  </div>
                  <div className="relative z-10">
                    <div className="flex items-center gap-3 mb-1">
                      <SheetTitle className="text-3xl font-bold text-white tracking-tight">Table {selectedTable.id}</SheetTitle>
                    </div>
                    <SheetDescription className="text-white/70 text-base font-medium flex items-center gap-2">
                      {selectedTable.zone}
                      <span className="w-1 h-1 rounded-full bg-white/30" />
                      {selectedTable.capacity} Seats
                    </SheetDescription>
                  </div>
                </div>
              </div>

              <div className="p-6 flex-1 overflow-y-auto">
                <div className="flex justify-between items-center mb-6">
                  <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-wider">Status Details</h3>
                  <Badge variant="outline" className={`rounded-full px-3 py-1 font-bold uppercase tracking-wider text-xs border ${getStatusStyles(selectedTable.status).badge}`}>
                    {selectedTable.status}
                  </Badge>
                </div>
                
                <div className="bg-background rounded-2xl border border-border p-5 mb-8 shadow-sm">
                  {selectedTable.status === 'Occupied' && (
                    <div className="space-y-4">
                      <div className="flex justify-between items-center pb-4 border-b border-border/50">
                        <span className="text-sm font-medium text-muted-foreground flex items-center"><Clock className="w-4 h-4 mr-2"/> Seated Time</span>
                        <span className="font-semibold text-foreground">{seatedAtMap[selectedTable.id] ? formatElapsed(now - seatedAtMap[selectedTable.id]) : '—'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium text-muted-foreground flex items-center"><Receipt className="w-4 h-4 mr-2"/> Current Bill</span>
                        <span className="font-bold text-2xl tracking-tight text-primary">BHD {selectedTable.bill?.toFixed(3)}</span>
                      </div>
                    </div>
                  )}

                  {selectedTable.status === 'Reserved' && (
                    <div className="space-y-4">
                      <div className="flex justify-between items-center pb-4 border-b border-border/50">
                        <span className="text-sm font-medium text-muted-foreground flex items-center"><Users className="w-4 h-4 mr-2 text-orange-500"/> Guest Name</span>
                        <span className="font-semibold text-foreground">{selectedTable.reservationName}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium text-muted-foreground flex items-center"><Clock className="w-4 h-4 mr-2 text-orange-500"/> Expected Time</span>
                        <span className="font-bold text-lg text-foreground">{selectedTable.time}</span>
                      </div>
                    </div>
                  )}
                  
                  {selectedTable.status === 'Available' && (
                    <div className="text-center py-6 flex flex-col items-center justify-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center text-green-500">
                        <CheckCircle className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="font-semibold text-foreground">Table is clean and ready</p>
                        <p className="text-sm text-muted-foreground mt-1">Awaiting guests to be seated.</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-wider mb-4">Quick Actions</h3>
                  
                  {selectedTable.status === 'Available' && (
                    <>
                      <Button onClick={handleOpenTable} className="w-full justify-between h-14 rounded-xl text-base font-semibold shadow-md shadow-primary/20 bg-primary hover:bg-primary/90 text-white" variant="default">
                        <span className="flex items-center"><CheckCircle className="w-5 h-5 mr-3 opacity-70" /> Open Table</span>
                        <ChevronRight className="w-5 h-5 opacity-50" />
                      </Button>
                      <Button onClick={() => { setResName(''); setResTime(''); setReservationOpen(true); }} className="w-full justify-between h-14 rounded-xl text-base font-semibold bg-secondary hover:bg-secondary/80 text-foreground" variant="secondary">
                        <span className="flex items-center"><Clock className="w-5 h-5 mr-3 opacity-70" /> Add Reservation</span>
                        <ChevronRight className="w-5 h-5 opacity-50" />
                      </Button>
                    </>
                  )}

                  {selectedTable.status === 'Occupied' && (
                    <>
                      <Button onClick={() => setViewOrderOpen(true)} className="w-full justify-between h-14 rounded-xl text-base font-semibold shadow-md shadow-primary/20 bg-primary hover:bg-primary/90 text-white" variant="default">
                        <span className="flex items-center"><Receipt className="w-5 h-5 mr-3 opacity-70" /> View Order / Add Items</span>
                        <ChevronRight className="w-5 h-5 opacity-50" />
                      </Button>
                      <div className="grid grid-cols-2 gap-3">
                        <Button onClick={() => { setTransferTarget(null); setTransferOpen(true); }} className="w-full justify-center h-12 rounded-xl font-semibold bg-secondary hover:bg-secondary/80 text-foreground" variant="secondary">
                          <ArrowRightLeft className="w-4 h-4 mr-2 opacity-70" /> Transfer
                        </Button>
                        <Button onClick={() => { setMergeTargets([]); setMergeOpen(true); }} className="w-full justify-center h-12 rounded-xl font-semibold bg-secondary hover:bg-secondary/80 text-foreground" variant="secondary">
                          <Combine className="w-4 h-4 mr-2 opacity-70" /> Merge
                        </Button>
                      </div>
                      <div className="pt-4 mt-4 border-t border-border space-y-3">
                        <Button onClick={() => setBillOpen(true)} className="w-full justify-between h-14 rounded-xl text-base font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border/60" variant="secondary">
                          <span className="flex items-center"><FileText className="w-5 h-5 mr-3 opacity-70" /> Generate Bill</span>
                          <ChevronRight className="w-5 h-5 opacity-50" />
                        </Button>
                        <Button onClick={() => setPaymentOpen(true)} className="w-full justify-center h-14 rounded-xl text-base font-bold border-2 border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive hover:text-white transition-colors">
                          <XCircle className="w-5 h-5 mr-3 opacity-70" /> Close Table & Pay
                        </Button>
                      </div>
                    </>
                  )}

                  {selectedTable.status === 'Reserved' && (
                    <>
                      <Button onClick={handleSeatGuests} className="w-full justify-between h-14 rounded-xl text-base font-semibold shadow-md shadow-primary/20 bg-primary hover:bg-primary/90 text-white" variant="default">
                        <span className="flex items-center"><CheckCircle className="w-5 h-5 mr-3 opacity-70" /> Seat Guests</span>
                        <ChevronRight className="w-5 h-5 opacity-50" />
                      </Button>
                      <div className="pt-4 mt-4 border-t border-border">
                        <Button onClick={handleCancelReservation} className="w-full justify-center h-12 rounded-xl font-semibold border-2 border-destructive/20 bg-destructive/5 text-destructive hover:bg-destructive hover:text-white transition-colors">
                          <XCircle className="w-5 h-5 mr-2 opacity-70" /> Cancel Reservation
                        </Button>
                      </div>
                    </>
                  )}

                  {/* Delete Table — always visible at the bottom */}
                  <div className="pt-5 mt-5 border-t border-border">
                    <Button
                      variant="ghost"
                      className="w-full justify-center h-11 rounded-xl font-semibold text-sm text-muted-foreground hover:text-destructive hover:bg-destructive/5 gap-2 transition-colors"
                      onClick={() => {
                        setTableToDelete(selectedTable);
                        setDeleteConfirmOpen(true);
                      }}
                    >
                      <Trash2 className="w-4 h-4" /> Remove Table
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Delete Floor Confirmation Dialog */}
      <Dialog open={deleteFloorOpen} onOpenChange={(open) => { setDeleteFloorOpen(open); if (!open) setFloorToDelete(null); }}>
        <DialogContent className="sm:max-w-xs text-center">
          <DialogHeader>
            <div className="mx-auto w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center mb-3">
              <Trash2 className="w-6 h-6 text-destructive" />
            </div>
            <DialogTitle className="text-center text-lg">Delete "{floorToDelete}"?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground text-center -mt-1">
            {(() => {
              const count = tableList.filter(t => t.zone === floorToDelete).length;
              return count > 0
                ? <>This will permanently remove the <span className="font-semibold text-foreground">{floorToDelete}</span> floor and all <span className="font-semibold text-foreground">{count} table{count !== 1 ? 's' : ''}</span> in it.</>
                : <>This will permanently remove the <span className="font-semibold text-foreground">{floorToDelete}</span> floor.</>;
            })()}
          </p>
          <DialogFooter className="flex-col gap-2 sm:flex-col mt-2">
            <button
              onClick={handleDeleteFloor}
              className="w-full px-4 py-2.5 rounded-xl bg-destructive text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-destructive/90 transition-colors"
            >
              <Trash2 className="w-4 h-4" /> Yes, Delete Floor
            </button>
            <button
              onClick={() => { setDeleteFloorOpen(false); setFloorToDelete(null); }}
              className="w-full px-4 py-2.5 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted transition-colors"
            >
              Cancel
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Floor Dialog */}
      <Dialog open={addFloorOpen} onOpenChange={setAddFloorOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
                <Plus className="w-4 h-4 text-primary" />
              </div>
              Add New Floor
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            <p className="text-sm text-muted-foreground">Enter a name for the new floor or area (e.g. "Rooftop", "Private Room").</p>
            <input
              type="text"
              value={newFloorName}
              onChange={e => setNewFloorName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddFloor()}
              placeholder="e.g. Rooftop Terrace"
              className="w-full px-3 py-2.5 rounded-xl border-2 border-border bg-card text-foreground text-sm font-medium focus:outline-none focus:border-primary transition-colors"
              maxLength={32}
              autoFocus
            />
            {newFloorName.trim() && tableZones.includes(newFloorName.trim()) && (
              <p className="text-xs text-destructive font-medium">A floor with this name already exists.</p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <button
              onClick={() => { setAddFloorOpen(false); setNewFloorName(""); }}
              className="flex-1 px-4 py-2.5 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleAddFloor}
              disabled={!newFloorName.trim() || tableZones.includes(newFloorName.trim())}
              className="flex-1 px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Plus className="w-4 h-4" /> Add Floor
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteConfirmOpen} onOpenChange={(open) => { setDeleteConfirmOpen(open); if (!open) setTableToDelete(null); }}>
        <DialogContent className="sm:max-w-xs text-center">
          <DialogHeader>
            <div className="mx-auto w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center mb-3">
              <Trash2 className="w-6 h-6 text-destructive" />
            </div>
            <DialogTitle className="text-center text-lg">Remove Table {tableToDelete?.number}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground text-center -mt-1">
            This will remove <span className="font-semibold text-foreground">Table {tableToDelete?.number}</span> from <span className="font-semibold text-foreground">{tableToDelete?.zone}</span>. This action cannot be undone.
          </p>
          <DialogFooter className="flex-col gap-2 sm:flex-col mt-2">
            <Button
              className="w-full rounded-xl h-11 bg-destructive text-white hover:bg-destructive/90 font-semibold gap-2"
              onClick={handleDeleteTable}
            >
              <Trash2 className="w-4 h-4" /> Yes, Remove Table
            </Button>
            <Button
              variant="outline"
              className="w-full rounded-xl h-11 font-semibold"
              onClick={() => { setDeleteConfirmOpen(false); setTableToDelete(null); }}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ── View Order / Add Items ───────────────────────────────────────── */}
      <Dialog open={viewOrderOpen} onOpenChange={setViewOrderOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="w-5 h-5 text-primary" />
              Table {selectedTable?.number} — Order
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-1 max-h-64 overflow-y-auto py-1">
            {selectedTable && getOrderItems(selectedTable).length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">No items yet.</p>
            )}
            {selectedTable && getOrderItems(selectedTable).map((item, i) => (
              <div key={i} className="py-2 border-b border-border/40 last:border-0">
                {removeItemIdx === i ? (
                  /* ── Inline confirmation ── */
                  <div className="flex items-center justify-between gap-2 bg-destructive/5 border border-destructive/20 rounded-xl px-3 py-2">
                    <p className="text-sm font-semibold text-destructive flex-1">Remove "{item.name}"?</p>
                    <button onClick={() => handleRemoveItem(i)}
                      className="px-3 py-1 rounded-lg bg-destructive text-white text-xs font-bold hover:bg-destructive/90 transition-colors">
                      Remove
                    </button>
                    <button onClick={() => setRemoveItemIdx(null)}
                      className="px-3 py-1 rounded-lg bg-muted text-muted-foreground text-xs font-bold hover:bg-muted/70 transition-colors">
                      Cancel
                    </button>
                  </div>
                ) : (
                  /* ── Normal row ── */
                  <div className="flex items-center justify-between gap-2 group">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground">{item.name}</p>
                      <p className="text-xs text-muted-foreground">× {item.qty}  ·  BHD {item.price.toFixed(3)} each</p>
                    </div>
                    <span className="text-sm font-bold text-primary">BHD {(item.price * item.qty).toFixed(3)}</span>
                    <button onClick={() => setRemoveItemIdx(i)}
                      className="ml-1 w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors opacity-0 group-hover:opacity-100">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-border font-bold text-base">
            <span>Total</span>
            <span className="text-primary">BHD {selectedTable?.bill?.toFixed(3) ?? '0.000'}</span>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setViewOrderOpen(false)}>Close</Button>
            <Button className="flex-1 rounded-xl gap-2 bg-primary text-white" onClick={() => { setViewOrderOpen(false); setAddItemOpen(true); }}>
              <Plus className="w-4 h-4" /> Add Item
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Add Item picker ──────────────────────────────────────────────── */}
      <Dialog open={addItemOpen} onOpenChange={(open) => { setAddItemOpen(open); if (!open) { setAddItemSearch(''); setAddItemCategory('All'); setAddItemPick(null); setAddItemQty(1); } }}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0">
          {/* Header */}
          <div className="px-6 pt-6 pb-4 border-b border-border">
            <DialogTitle className="text-lg font-bold mb-4">Add Item — Table {selectedTable?.number}</DialogTitle>
            {/* Search */}
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" /></svg>
              <input
                value={addItemSearch}
                onChange={e => setAddItemSearch(e.target.value)}
                placeholder="Search menu items…"
                className="w-full pl-9 pr-4 py-2.5 rounded-xl border-2 border-border bg-muted/30 text-sm font-medium focus:outline-none focus:border-primary transition-colors"
                autoFocus
              />
            </div>
            {/* Category tabs */}
            <div className="flex gap-2 mt-3 overflow-x-auto pb-0.5" style={{ scrollbarWidth: 'none' } as React.CSSProperties}>
              {['All', ...[...new Set(MENU_ITEMS.map(i => i.category))]].map(cat => (
                <button key={cat} onClick={() => setAddItemCategory(cat)}
                  className={`shrink-0 px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                    addItemCategory === cat
                      ? 'bg-primary text-white border-primary'
                      : 'bg-card text-muted-foreground border-border hover:border-primary/40 hover:text-foreground'
                  }`}>
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Items grid */}
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {(() => {
              const allItems = addItemCategory === 'All'
                ? MENU_ITEMS
                : MENU_ITEMS.filter(i => i.category === addItemCategory);
              const filtered = addItemSearch.trim()
                ? allItems.filter(i => i.name.toLowerCase().includes(addItemSearch.toLowerCase()))
                : allItems;

              if (filtered.length === 0) return (
                <div className="text-center py-12 text-muted-foreground text-sm">No items found for "{addItemSearch}"</div>
              );

              // Group by category for display
              const grouped: Record<string, typeof filtered> = {};
              filtered.forEach(item => {
                if (!grouped[item.category]) grouped[item.category] = [];
                grouped[item.category].push(item);
              });

              return Object.entries(grouped).map(([cat, items]) => (
                <div key={cat} className="mb-6">
                  {addItemCategory === 'All' && (
                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">{cat}</h3>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {items.map(item => {
                      const isSelected = addItemPick?.name === item.name;
                      return (
                        <button key={item.name}
                          onClick={() => { setAddItemPick({ name: item.name, price: item.price, category: cat }); setAddItemQty(1); }}
                          className={`flex flex-col gap-2 p-4 rounded-2xl border-2 transition-all text-left group ${
                            isSelected ? 'border-primary bg-primary/8 shadow-md ring-2 ring-primary/20' : 'border-border bg-card hover:border-primary/50 hover:bg-primary/5 hover:shadow-sm'
                          }`}>
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${isSelected ? 'bg-primary/20' : 'bg-primary/10'}`}>
                            {cat === 'Starters' ? '🥗' : cat === 'Main Course' ? '🍖' : cat === 'Seafood' ? '🦐' : cat === 'Burgers' ? '🍔' : cat === 'Desserts' ? '🍰' : cat === 'Beverages' ? '🥤' : '🍽️'}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground leading-tight truncate">{item.name}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">{cat}</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-primary">BHD {item.price.toFixed(3)}</span>
                            {isSelected
                              ? <CheckCircle className="w-5 h-5 text-primary" />
                              : <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-white transition-colors"><Plus className="w-3.5 h-3.5" /></span>
                            }
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
          </div>

          {/* ── Quantity picker bar ── */}
          {addItemPick && (
            <div className="px-6 py-4 border-t border-border bg-card flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-foreground truncate">{addItemPick.name}</p>
                <p className="text-xs text-muted-foreground">BHD {addItemPick.price.toFixed(3)} each · Total: <span className="font-bold text-primary">BHD {(addItemPick.price * addItemQty).toFixed(3)}</span></p>
              </div>
              {/* Stepper */}
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={() => setAddItemQty(q => Math.max(1, q - 1))}
                  className="w-8 h-8 rounded-xl border-2 border-border bg-muted flex items-center justify-center text-lg font-bold hover:border-primary hover:text-primary transition-colors disabled:opacity-40"
                  disabled={addItemQty <= 1}>−</button>
                <span className="w-8 text-center text-base font-black text-foreground">{addItemQty}</span>
                <button onClick={() => setAddItemQty(q => q + 1)}
                  className="w-8 h-8 rounded-xl border-2 border-border bg-muted flex items-center justify-center text-lg font-bold hover:border-primary hover:text-primary transition-colors">+</button>
              </div>
              {/* Confirm */}
              <button
                onClick={() => { handleAddItem({ ...addItemPick, qty: addItemQty }); setAddItemPick(null); setAddItemQty(1); }}
                className="shrink-0 px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-bold hover:bg-primary/90 transition-colors">
                Add to Order
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Transfer Table ───────────────────────────────────────────────── */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="w-5 h-5 text-primary" /> Transfer Table {selectedTable?.number}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground -mt-1">Select an available table to transfer this party to.</p>
          <div className="space-y-2 max-h-56 overflow-y-auto py-1">
            {tableList.filter(t => t.status === 'Available' && t.id !== selectedTable?.id).length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">No available tables to transfer to.</p>
            )}
            {tableList.filter(t => t.status === 'Available' && t.id !== selectedTable?.id).map(t => (
              <button key={t.id} onClick={() => setTransferTarget(t.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 transition-all text-left ${
                  transferTarget === t.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
                }`}>
                <div className="w-10 h-10 rounded-xl bg-green-500/10 flex items-center justify-center font-black text-green-600">{t.number}</div>
                <div>
                  <p className="text-sm font-semibold text-foreground">Table {t.number}</p>
                  <p className="text-xs text-muted-foreground">{t.zone} · {t.capacity} Seats</p>
                </div>
                {transferTarget === t.id && <CheckCircle className="w-5 h-5 text-primary ml-auto" />}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setTransferOpen(false)}>Cancel</Button>
            <Button disabled={!transferTarget} onClick={handleTransfer} className="flex-1 rounded-xl gap-2 bg-primary text-white disabled:opacity-40">
              <ArrowRightLeft className="w-4 h-4" /> Confirm Transfer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Merge Tables ─────────────────────────────────────────────────── */}
      <Dialog open={mergeOpen} onOpenChange={(open) => { setMergeOpen(open); if (!open) setMergeTargets([]); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Combine className="w-5 h-5 text-primary" /> Merge Table {selectedTable?.number}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground -mt-1">Select another occupied table to merge bills into this one.</p>
          <div className="space-y-2 max-h-56 overflow-y-auto py-1">
            {tableList.filter(t => t.status === 'Occupied' && t.id !== selectedTable?.id).length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">No other occupied tables to merge.</p>
            )}
            {tableList.filter(t => t.status === 'Occupied' && t.id !== selectedTable?.id).map(t => (
              <button key={t.id} onClick={() => setMergeTargets(prev => prev.includes(t.id) ? prev.filter(id => id !== t.id) : [...prev, t.id])}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 transition-all text-left ${
                  mergeTargets.includes(t.id) ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
                }`}>
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center font-black text-primary">{t.number}</div>
                <div>
                  <p className="text-sm font-semibold text-foreground">Table {t.number}</p>
                  <p className="text-xs text-muted-foreground">{t.zone}{(t.bill ?? 0) > 0 ? ` · BHD ${t.bill?.toFixed(3)}` : ''}</p>
                </div>
                {mergeTargets.includes(t.id) && <CheckCircle className="w-5 h-5 text-primary ml-auto" />}
              </button>
            ))}
          </div>
          {mergeTargets.length > 0 && selectedTable && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-primary/5 border border-primary/20 text-sm font-semibold">
              <span className="text-muted-foreground">Combined Bill</span>
              <span className="text-primary">BHD {((selectedTable.bill || 0) + tableList.filter(t => mergeTargets.includes(t.id)).reduce((s, t) => s + (t.bill || 0), 0)).toFixed(3)}</span>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setMergeOpen(false)}>Cancel</Button>
            <Button disabled={mergeTargets.length === 0} onClick={handleMerge} className="flex-1 rounded-xl gap-2 bg-primary text-white disabled:opacity-40">
              <Combine className="w-4 h-4" /> Confirm Merge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Generate Bill ────────────────────────────────────────────────── */}
      <Dialog open={billOpen} onOpenChange={setBillOpen}>
        <DialogContent className="sm:max-w-[400px] p-0 overflow-hidden border-border bg-card rounded-2xl flex flex-col max-h-[90vh]">
          {selectedTable && (() => {
            const orders = getOrderItems(selectedTable);
            const subtotal = selectedTable.bill ?? 0;
            const vat = subtotal * 0.10;
            const total = subtotal + vat;
            return (
              <>
                {/* Receipt header — compact */}
                <div className="bg-gradient-to-br from-primary to-violet-700 px-5 py-4 text-white relative overflow-hidden shrink-0">
                  <div className="absolute right-[-10%] top-[-30%] w-[55%] h-[180%] bg-white/5 rounded-full blur-3xl pointer-events-none" />
                  <div className="relative z-10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="bg-white rounded-lg px-1.5 py-1 shadow-md inline-block shrink-0">
                        <img src="/images/logo.png" alt="Logo" className="h-6 w-auto object-contain" />
                      </div>
                      <div>
                        <p className="font-black text-lg leading-tight">{selectedTable.id}</p>
                        <p className="text-white/65 text-[11px]">{selectedLocation} · {selectedTable.zone} · {selectedTable.capacity} Seats</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-sm leading-tight">{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                      <p className="text-white/65 text-[11px]">{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  </div>
                </div>

                {/* Column headers — fixed */}
                <div className="px-6 pt-5 shrink-0">
                  {orders.length > 0 ? (
                    <div className="flex justify-between text-[10px] font-bold text-muted-foreground uppercase tracking-widest pb-2 border-b border-dashed border-border/60">
                      <span>Item</span>
                      <div className="flex gap-8">
                        <span>Qty</span>
                        <span>Total</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex justify-between text-[10px] font-bold text-muted-foreground uppercase tracking-widest pb-2 border-b border-dashed border-border/60">
                      <span>Description</span>
                      <span>Amount</span>
                    </div>
                  )}
                </div>

                {/* Items — scrollable, shows 4 at a time */}
                <div className="px-6 overflow-y-auto py-2" style={{ maxHeight: '212px' }}>
                  {orders.length > 0 ? (
                    <div className="space-y-1">
                      {orders.map((item, idx) => (
                        <div key={idx} className="flex justify-between items-center text-sm py-1.5 gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-foreground truncate">{item.name}</div>
                            <div className="text-xs text-muted-foreground">BHD {item.price.toFixed(3)} each</div>
                          </div>
                          <div className="flex items-center gap-5 shrink-0">
                            <span className="w-6 text-center text-muted-foreground font-medium">×{item.qty}</span>
                            <span className="text-right font-semibold whitespace-nowrap">BHD {(item.price * item.qty).toFixed(3)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex justify-between items-baseline text-sm py-2">
                      <span className="font-semibold text-foreground">Table Service</span>
                      <span className="font-semibold">BHD {subtotal.toFixed(3)}</span>
                    </div>
                  )}
                </div>

                {/* Totals + footer — fixed */}
                <div className="px-6 pb-6 shrink-0">
                  <div className="border-t border-dashed border-border/60 pt-4 space-y-1.5">
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>Subtotal</span>
                      <span>BHD {subtotal.toFixed(3)}</span>
                    </div>
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>VAT (10%)</span>
                      <span>BHD {vat.toFixed(3)}</span>
                    </div>
                    <div className="flex justify-between items-baseline pt-2 border-t border-border/50 mt-2">
                      <span className="font-bold text-base text-foreground">Grand Total</span>
                      <span className="text-2xl font-black tracking-tight text-primary">BHD {total.toFixed(3)}</span>
                    </div>
                  </div>
                  <p className="text-center text-xs text-muted-foreground mt-4 pb-4 border-b border-dashed border-border/40">
                    Thank you for dining with us!
                  </p>
                  <div className="flex gap-3 pt-4">
                    <Button variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setBillOpen(false)}>
                      Close
                    </Button>
                    <Button
                      className="flex-1 rounded-xl h-12 gap-2 bg-primary hover:bg-primary/90 text-white font-semibold shadow-md shadow-primary/20"
                      onClick={() => setBillOpen(false)}
                    >
                      <Printer className="w-4 h-4" /> Print Bill
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ── Close Table & Pay ────────────────────────────────────────────── */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-primary/10 text-primary text-[9px] font-black leading-none shrink-0">BHD</span> Close Table & Pay
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-primary/5 border border-primary/20">
              <span className="text-sm font-medium text-muted-foreground">Total Bill</span>
              <span className="text-2xl font-black text-primary">BHD {selectedTable?.bill?.toFixed(3) ?? '0.000'}</span>
            </div>
            <div>
              <p className="text-sm font-semibold text-muted-foreground mb-3">Payment Method</p>
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'card', 'tap'] as const).map(m => (
                  <button key={m} onClick={() => setPaymentMethod(m)}
                    className={`py-3 rounded-xl text-xs font-bold border-2 capitalize transition-all ${
                      paymentMethod === m ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:border-primary/40'
                    }`}>
                    {m === 'tap' ? 'Tap & Pay' : m.charAt(0).toUpperCase() + m.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setPaymentOpen(false)}>Cancel</Button>
            <Button onClick={handlePayment} className="flex-1 rounded-xl gap-2 bg-green-600 hover:bg-green-700 text-white">
              <CheckCircle className="w-4 h-4" /> Confirm Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Add Reservation ──────────────────────────────────────────────── */}
      <Dialog open={reservationOpen} onOpenChange={setReservationOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-primary" /> Add Reservation — Table {selectedTable?.number}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">Guest Name</p>
              <input value={resName} onChange={e => setResName(e.target.value)}
                placeholder="e.g. Al Khalifa"
                className="w-full px-3 py-2.5 rounded-xl border-2 border-border bg-card text-foreground text-sm font-medium focus:outline-none focus:border-primary transition-colors" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">Reservation Time</p>
              <input value={resTime} onChange={e => setResTime(e.target.value)}
                placeholder="e.g. 19:30"
                className="w-full px-3 py-2.5 rounded-xl border-2 border-border bg-card text-foreground text-sm font-medium focus:outline-none focus:border-primary transition-colors" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setReservationOpen(false)}>Cancel</Button>
            <Button disabled={!resName.trim() || !resTime.trim()} onClick={handleAddReservation}
              className="flex-1 rounded-xl gap-2 bg-primary text-white disabled:opacity-40">
              <CheckCircle className="w-4 h-4" /> Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
