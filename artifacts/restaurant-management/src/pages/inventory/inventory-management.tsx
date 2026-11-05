import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Package, Boxes, Search, Plus, AlertTriangle, TrendingDown, CheckCircle, Check, ChevronDown, Download,
  Edit, SlidersHorizontal, X, Trash2,
} from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { inventoryImportDefinition } from "@/lib/excel-import-master-data";
import { buildInventoryExportRows } from "@/lib/inventory-export";
import { api } from "@/lib/api";
import { RESTAURANT_BRANCH_OPTIONS } from "@/lib/restaurant-branches";
import { useLocationContext } from "@/context/location-context";
import { useStaffAuth } from "@/context/auth-context";
import {
  createInventoryCategory,
  createInventoryUnit,
  hideInventoryCategory,
  hideInventoryUnit,
  listInventoryCategories,
  listInventoryUnits,
} from "@workspace/api-client-react";

const BASE = "/api";
const req = async (url: string, opts?: RequestInit) => {
  const response = await fetch(`${BASE}${url}`, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error ?? `Request failed (${response.status})`);
  }
  return data;
};

const LOCATIONS: string[] = [...RESTAURANT_BRANCH_OPTIONS];
const RESTAURANT_BRANCHES = new Set(LOCATIONS.map(location => location.trim().toLowerCase()));
const isRestaurantBranch = (location: unknown) =>
  typeof location === "string" && RESTAURANT_BRANCHES.has(location.trim().toLowerCase());
const CATEGORIES = [
  "Meat & Poultry","Seafood","Vegetables","Dairy","Dry Goods",
  "Spices","Oils & Sauces","Beverages","Bakery","Packaging",
];
const UNITS = ["kg","g","L","mL","pcs","rolls","boxes","cans","bags"];

function uniqueLabelOptions(values: Array<string | null | undefined>) {
  const options = new Map<string, string>();
  for (const value of values) {
    const label = value?.trim();
    if (label && !options.has(label.toLowerCase())) options.set(label.toLowerCase(), label);
  }
  return [...options.values()];
}

const STATUS_CFG: Record<string, { color: string; icon: any; label: string }> = {
  Critical: { color: "bg-red-100 text-red-700 border-red-200",     icon: AlertTriangle, label: "Critical" },
  Low:      { color: "bg-amber-100 text-amber-700 border-amber-200", icon: TrendingDown,  label: "Low Stock" },
  OK:       { color: "bg-emerald-100 text-emerald-700 border-emerald-200", icon: CheckCircle, label: "OK" },
};

interface InvItem {
  id: string; item: string; category: string;
  current_stock: string; min_stock: string; unit: string;
  location: string; status: string; unit_cost: string;
}

interface ItemUnitConversion {
  id: string;
  itemName: string;
  inventoryUnit: string;
  receivingUnit: string;
  factor: number;
  isActive: boolean;
}

const EMPTY_FORM = {
  item: "", category: CATEGORIES[0], currentStock: "", minStock: "",
  unit: UNITS[0], location: LOCATIONS[0], unitCost: "",
};

function getInventoryValue(item: InvItem): number | null {
  const stock = parseFloat(item.current_stock);
  const unitCost = parseFloat(item.unit_cost ?? "0");
  return Number.isFinite(stock) && Number.isFinite(unitCost) ? stock * unitCost : null;
}

export default function InventoryManagement() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { selectedLocation } = useLocationContext();
  const { staff, can } = useStaffAuth();
  const canManagePackageConversions = Boolean(staff && (staff.role === "Super Admin" || can("admin")));

  const [locFilter,  setLocFilter]  = useState("all");
  const [catFilter,  setCatFilter]  = useState("all");
  const [statFilter, setStatFilter] = useState("all");
  const [search,     setSearch]     = useState("");
  const [addOpen,    setAddOpen]    = useState(false);
  const [editItem,   setEditItem]   = useState<InvItem | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [categoryEditorOpen, setCategoryEditorOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [categoryDeleteOpen, setCategoryDeleteOpen] = useState(false);
  const [categoryPendingDelete, setCategoryPendingDelete] = useState<string | null>(null);
  const [unitEditorOpen, setUnitEditorOpen] = useState(false);
  const [newUnitName, setNewUnitName] = useState("");
  const [unitDropdownOpen, setUnitDropdownOpen] = useState(false);
  const [unitDeleteOpen, setUnitDeleteOpen] = useState(false);
  const [unitPendingDelete, setUnitPendingDelete] = useState<string | null>(null);
  const [conversionItem, setConversionItem] = useState<{ item: string; unit: string } | null>(null);
  const [packageUnit, setPackageUnit] = useState("");
  const [packageFactor, setPackageFactor] = useState("");
  const [editingConversionId, setEditingConversionId] = useState<string | null>(null);
  const packageTarget = conversionItem ?? (editItem ? { item: editItem.item, unit: editItem.unit } : null);
  const packageIdentityChanged = Boolean(editItem && (
    form.item.trim().toLowerCase() !== editItem.item.trim().toLowerCase() ||
    form.unit.trim().toLowerCase() !== editItem.unit.trim().toLowerCase()
  ));
  const effectiveLocationFilter = selectedLocation === "all"
    ? locFilter
    : isRestaurantBranch(selectedLocation) ? selectedLocation : "all";
  const globalLocationLocked = isRestaurantBranch(selectedLocation);

  const { data: fetchedItems = [], isLoading } = useQuery<InvItem[]>({
    queryKey: ["inv-items", effectiveLocationFilter, catFilter, statFilter],
    queryFn: () => {
      const p = new URLSearchParams({ full: "1" });
      if (effectiveLocationFilter !== "all") p.set("location", effectiveLocationFilter);
      if (catFilter  !== "all") p.set("category", catFilter);
      if (statFilter !== "all") p.set("status",   statFilter);
      return req(`/inventory-items?${p}`);
    },
    staleTime: 30_000,
  });
  const items = fetchedItems.filter(item => isRestaurantBranch(item.location));
  const { data: importItems = [], isLoading: importItemsLoading } = useQuery({
    queryKey: ["inv-items", "import-reference"],
    queryFn: () => api.operations.inventory("all"),
    staleTime: 30_000,
  });
  const branchImportItems = (importItems as InvItem[]).filter(item => isRestaurantBranch(item.location));
  const { data: allInventoryExportItems = [], isLoading: exportItemsLoading } = useQuery<InvItem[]>({
    queryKey: ["inv-items", "all-export"],
    queryFn: () => req("/inventory-items?full=1"),
    staleTime: 30_000,
  });
  const branchExportItems = allInventoryExportItems.filter(item => isRestaurantBranch(item.location));
  const inventoryLocationOptions = LOCATIONS;
  const { data: savedUnitOptions = [] } = useQuery<string[]>({
    queryKey: ["inventory-units"],
    queryFn: () => listInventoryUnits(),
    staleTime: 30_000,
  });
  const { data: savedCategoryOptions = [] } = useQuery<string[]>({
    queryKey: ["inventory-categories"],
    queryFn: () => listInventoryCategories(),
    staleTime: 30_000,
  });
  const {
    data: itemUnitConversions = [],
    isLoading: conversionsLoading,
    isError: conversionsError,
    error: conversionsErrorDetail,
  } = useQuery<ItemUnitConversion[]>({
    queryKey: ["inventory-item-unit-conversions", packageTarget?.item, packageTarget?.unit],
    queryFn: () => api.inventoryItemUnitConversions.list(packageTarget?.item, packageTarget?.unit),
    enabled: Boolean(packageTarget && canManagePackageConversions),
    staleTime: 0,
  });
  const savePackageConversionMutation = useMutation({
    mutationFn: () => {
      if (!packageTarget) throw new Error("Choose an inventory item first.");
      return api.inventoryItemUnitConversions.save({
        itemName: packageTarget.item,
        inventoryUnit: packageTarget.unit,
        receivingUnit: packageUnit.trim().replace(/\s+/g, " "),
        factor: Number(packageFactor),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["inventory-item-unit-conversions"] }),
        qc.invalidateQueries({ queryKey: ["inventory-units"] }),
      ]);
      setPackageUnit("");
      setPackageFactor("");
      toast({ title: "Package size saved", description: "This conversion changes future GRN stock quantities only; it does not change existing stock or receipts." });
    },
    onError: (error: any) => toast({ title: "Could not save package size", description: error.message, variant: "destructive" }),
  });
  const updatePackageConversionMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: { factor?: number; isActive?: boolean } }) =>
      api.inventoryItemUnitConversions.update(id, data),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["inventory-item-unit-conversions"] });
      setEditingConversionId(null);
      setPackageFactor("");
      toast({ title: "Package conversion updated", description: "Previously posted GRNs keep their saved conversion factor." });
    },
    onError: (error: any) => toast({ title: "Could not update package size", description: error.message, variant: "destructive" }),
  });
  const categoryOptions = uniqueLabelOptions([
    ...CATEGORIES,
    ...savedCategoryOptions,
    ...(editItem?.category ? [editItem.category] : []),
  ]);
  const filterCategoryOptions = uniqueLabelOptions([
    ...CATEGORIES,
    ...savedCategoryOptions,
    ...items.map(item => item.category),
  ]);
  const unitOptions = uniqueLabelOptions([
    ...UNITS,
    ...savedUnitOptions,
    ...(editItem?.unit ? [editItem.unit] : []),
  ]);
  const unitOptionsForItem = (itemName: string, currentUnit: string) => uniqueLabelOptions([
    ...unitOptions,
    ...itemUnitConversions
      .filter(conversion => conversion.isActive && conversion.itemName.trim().toLowerCase() === itemName.trim().toLowerCase())
      .map(conversion => conversion.receivingUnit),
    currentUnit,
  ]);

  const createMutation = useMutation({
    mutationFn: (data: any) => req("/inventory-items", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-items"] });
      qc.invalidateQueries({ queryKey: ["inventory-units"] });
      qc.invalidateQueries({ queryKey: ["inventory-categories"] });
      setAddOpen(false); setForm(EMPTY_FORM);
      setUnitEditorOpen(false); setNewUnitName("");
      setCategoryEditorOpen(false); setNewCategoryName("");
      toast({ title: "Item Added", description: "New inventory item created." });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      req(`/inventory-items/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-items"] });
      qc.invalidateQueries({ queryKey: ["inventory-units"] });
      qc.invalidateQueries({ queryKey: ["inventory-categories"] });
      setEditItem(null);
      setUnitEditorOpen(false); setNewUnitName("");
      setCategoryEditorOpen(false); setNewCategoryName("");
      toast({ title: "Item Updated" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const createUnitMutation = useMutation({
    mutationFn: (unit: string) => createInventoryUnit({ unit }),
    onSuccess: async ({ unit }) => {
      qc.setQueryData<string[]>(["inventory-units"], current =>
        uniqueLabelOptions([...(current ?? []), unit]),
      );
      await qc.invalidateQueries({ queryKey: ["inventory-units"] });
      f("unit")(unit);
      setNewUnitName("");
      setUnitEditorOpen(false);
      toast({ title: "Unit added", description: `${unit} is now available for inventory items.` });
    },
    onError: (e: any) =>
      toast({ title: "Could not add unit", description: e.message, variant: "destructive" }),
  });

  const hideUnitMutation = useMutation({
    mutationFn: (unit: string) => hideInventoryUnit({ unit }),
    onSuccess: async (_result, hiddenUnit) => {
      qc.setQueryData<string[]>(["inventory-units"], current =>
        (current ?? []).filter(unit => unit.toLowerCase() !== hiddenUnit.toLowerCase()),
      );
      await qc.invalidateQueries({ queryKey: ["inventory-units"] });
      if (!editItem) {
        setForm(current =>
          current.unit.toLowerCase() === hiddenUnit.toLowerCase()
            ? { ...current, unit: UNITS[0] }
            : current,
        );
      }
      setUnitDeleteOpen(false);
      setUnitPendingDelete(null);
      toast({
        title: "Unit removed",
        description: "It is hidden from future inventory forms. Saved items keep their existing unit.",
      });
    },
    onError: (e: any) =>
      toast({ title: "Could not remove unit", description: e.message, variant: "destructive" }),
  });

  const createCategoryMutation = useMutation({
    mutationFn: (category: string) => createInventoryCategory({ category }),
    onSuccess: async ({ category }) => {
      qc.setQueryData<string[]>(["inventory-categories"], current =>
        uniqueLabelOptions([...(current ?? []), category]),
      );
      await qc.invalidateQueries({ queryKey: ["inventory-categories"] });
      f("category")(category);
      setNewCategoryName("");
      setCategoryEditorOpen(false);
      toast({ title: "Category added", description: `${category} is now available for inventory items.` });
    },
    onError: (e: any) =>
      toast({ title: "Could not add category", description: e.message, variant: "destructive" }),
  });

  const hideCategoryMutation = useMutation({
    mutationFn: (category: string) => hideInventoryCategory({ category }),
    onSuccess: async (_result, hiddenCategory) => {
      qc.setQueryData<string[]>(["inventory-categories"], current =>
        (current ?? []).filter(category => category.toLowerCase() !== hiddenCategory.toLowerCase()),
      );
      await qc.invalidateQueries({ queryKey: ["inventory-categories"] });
      if (!editItem) {
        setForm(current =>
          current.category.toLowerCase() === hiddenCategory.toLowerCase()
            ? { ...current, category: CATEGORIES[0] }
            : current,
        );
      }
      setCategoryDeleteOpen(false);
      setCategoryPendingDelete(null);
      toast({
        title: "Category removed",
        description: "It is hidden from future inventory forms. Saved items keep their existing category.",
      });
    },
    onError: (e: any) =>
      toast({ title: "Could not remove category", description: e.message, variant: "destructive" }),
  });

  const customCategoryOptions = uniqueLabelOptions(
    savedCategoryOptions.filter(category =>
      !CATEGORIES.some(standardCategory => standardCategory.toLowerCase() === category.toLowerCase()),
    ),
  );
  const selectedCategoryIsHidden =
    !!editItem?.category &&
    form.category.toLowerCase() === editItem.category.toLowerCase() &&
    !CATEGORIES.some(category => category.toLowerCase() === form.category.toLowerCase()) &&
    !savedCategoryOptions.some(category => category.toLowerCase() === form.category.toLowerCase());

  const customUnitOptions = uniqueLabelOptions(
    savedUnitOptions.filter(unit =>
      !UNITS.some(standardUnit => standardUnit.toLowerCase() === unit.toLowerCase()),
    ),
  );
  const selectedUnitIsHidden =
    !!editItem?.unit &&
    form.unit.toLowerCase() === editItem.unit.toLowerCase() &&
    !UNITS.some(unit => unit.toLowerCase() === form.unit.toLowerCase()) &&
    !savedUnitOptions.some(unit => unit.toLowerCase() === form.unit.toLowerCase());

  const filtered = items.filter(i =>
    !search || i.item.toLowerCase().includes(search.toLowerCase())
  );

  const critical = items.filter(i => i.status === "Critical").length;
  const low      = items.filter(i => i.status === "Low").length;
  const ok       = items.filter(i => i.status === "OK").length;
  const itemsNeedingValueReview = items.filter(item => getInventoryValue(item) === null).length;
  const totalVal = items.reduce((sum, item) => sum + (getInventoryValue(item) ?? 0), 0);
  const downloadInventoryExcel = () => {
    const worksheet = XLSX.utils.json_to_sheet(buildInventoryExportRows(branchExportItems));
    worksheet["!cols"] = [
      { wch: 16 }, { wch: 32 }, { wch: 22 }, { wch: 18 }, { wch: 16 },
      { wch: 16 }, { wch: 12 }, { wch: 18 }, { wch: 20 }, { wch: 14 },
    ];
    worksheet["!autofilter"] = { ref: `A1:J${branchExportItems.length + 1}` };
    for (let row = 2; row <= branchExportItems.length + 1; row += 1) {
      for (const column of ["E", "F", "H", "I"]) {
        const cell = worksheet[`${column}${row}`];
        if (cell) cell.z = "0.000";
      }
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Inventory");
    XLSX.writeFile(workbook, "inventory-management-all-branches.xlsx");
  };

  function openEdit(item: InvItem) {
    setEditItem(item);
    setConversionItem(null);
    setEditingConversionId(null);
    setPackageUnit("");
    setPackageFactor("");
    setUnitEditorOpen(false); setNewUnitName("");
    setCategoryEditorOpen(false); setNewCategoryName("");
    setForm({
      item: item.item, category: item.category,
      currentStock: item.current_stock, minStock: item.min_stock,
      unit: item.unit, location: item.location, unitCost: item.unit_cost ?? "0",
    });
  }
  const lockedStockItem = !!editItem &&
    (!Number.isFinite(Number(editItem.current_stock)) || Number(editItem.current_stock) !== 0);

  function closeItemDialog() {
    setAddOpen(false);
    setEditItem(null);
    setUnitEditorOpen(false);
    setNewUnitName("");
    setCategoryEditorOpen(false);
    setNewCategoryName("");
    setCategoryDropdownOpen(false);
    setCategoryDeleteOpen(false);
    setCategoryPendingDelete(null);
  }

  function handleSubmit(isEdit: boolean) {
    const payload = {
      item: form.item, category: form.category,
      minStock: form.minStock,
      unit: form.unit, location: form.location, unitCost: form.unitCost,
    };
    if (isEdit && editItem) {
      updateMutation.mutate({ id: editItem.id, data: payload });
    } else {
      createMutation.mutate({ ...payload, currentStock: "0" });
    }
  }

  function openPackageConversions(item: InvItem) {
    setConversionItem({ item: item.item, unit: item.unit });
    setPackageUnit("");
    setPackageFactor("");
    setEditingConversionId(null);
  }

  const f = (k: keyof typeof form) => (val: string) => setForm(p => ({ ...p, [k]: val }));
  const addUnitToForm = () => {
    const label = newUnitName.trim().replace(/\s+/g, " ");
    if (!label || label.length > 64 || createUnitMutation.isPending) return;

    const existing = unitOptions.find(unit => unit.toLowerCase() === label.toLowerCase());
    const existingIsActive =
      !!existing &&
      (UNITS.some(unit => unit.toLowerCase() === existing.toLowerCase()) ||
        savedUnitOptions.some(unit => unit.toLowerCase() === existing.toLowerCase()));
    if (existing && existingIsActive) {
      f("unit")(existing);
      setNewUnitName("");
      setUnitEditorOpen(false);
      toast({ title: "Unit already available", description: `${existing} was selected.` });
      return;
    }

    createUnitMutation.mutate(label);
  };
  const addCategoryToForm = () => {
    const label = newCategoryName.trim().replace(/\s+/g, " ");
    if (!label || label.length > 64 || createCategoryMutation.isPending) return;

    const existing = categoryOptions.find(category => category.toLowerCase() === label.toLowerCase());
    const existingIsActive =
      !!existing &&
      (CATEGORIES.some(category => category.toLowerCase() === existing.toLowerCase()) ||
        savedCategoryOptions.some(category => category.toLowerCase() === existing.toLowerCase()));
    if (existing && existingIsActive) {
      f("category")(existing);
      setNewCategoryName("");
      setCategoryEditorOpen(false);
      toast({ title: "Category already available", description: `${existing} was selected.` });
      return;
    }

    createCategoryMutation.mutate(label);
  };

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Package className="h-6 w-6 text-primary" /> Inventory Management
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Track and manage stock across the eight restaurant branches
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            title="Downloads every inventory record across all branches, regardless of table filters."
            data-testid="button-download-inventory-excel"
            disabled={exportItemsLoading || branchExportItems.length === 0}
            onClick={downloadInventoryExcel}
          >
            <Download className="h-4 w-4" />
            Download Excel
          </Button>
          <ExcelBulkImport
            {...inventoryImportDefinition(branchImportItems)}
            title="Import Inventory Items"
            description="Upload new inventory catalog items with opening stock and reorder levels. The sample workbook is an import template; use Download Excel to export all existing branch inventory."
            filename="inventory-items-sample"
            notice="Opening Stock sets the current on-hand quantity immediately and can affect inventory alerts and valuation. It is not a draft balance."
            confirmationText="I reviewed each opening stock quantity and authorize these inventory records to be created with those quantities."
            disabled={importItemsLoading}
            onImport={data => api.operations.createInventoryItem(data)}
            onComplete={async () => {
              await Promise.all([
                qc.invalidateQueries({ queryKey: ["inv-items"] }),
                qc.invalidateQueries({ queryKey: ["inventory-units"] }),
              ]);
            }}
          />
          <Button onClick={() => { setForm(EMPTY_FORM); setEditItem(null); setUnitEditorOpen(false); setNewUnitName(""); setAddOpen(true); }} className="gap-1.5">
            <Plus className="h-4 w-4" /> Add Item
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total Items", value: items.length, color: "text-primary" },
          { label: "Critical",    value: critical,     color: "text-red-600" },
          { label: "Low Stock",   value: low,          color: "text-amber-600" },
          { label: "Stock Value", value: `BHD ${totalVal.toFixed(3)}`, color: "text-emerald-600" },
        ].map(s => (
          <Card key={s.label} className="p-4">
            <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
            <div className="text-xs text-muted-foreground mt-0.5">{s.label}</div>
          </Card>
        ))}
      </div>
      {itemsNeedingValueReview > 0 && (
        <p className="text-xs text-amber-700">
          Stock Value includes items with valid stock and unit cost. {itemsNeedingValueReview} item{itemsNeedingValueReview === 1 ? "" : "s"} need data review and are excluded from the total.
        </p>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative w-full sm:flex-1 sm:min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search items…" className="pl-9 h-9" value={search}
            onChange={e => setSearch(e.target.value)} />
        </div>
        {[
          { label: "All Locations", val: effectiveLocationFilter, set: setLocFilter, opts: inventoryLocationOptions },
          { label: "All Categories", val: catFilter, set: setCatFilter,  opts: filterCategoryOptions },
          { label: "All Status",    val: statFilter, set: setStatFilter, opts: ["Critical","Low","OK"] },
        ].map(f => (
          <Select
            key={f.label}
            value={f.val}
            onValueChange={value => {
              if (f.label !== "All Locations" || !globalLocationLocked) f.set(value);
            }}
          >
            <SelectTrigger className="h-9 w-44 text-xs"><SelectValue placeholder={f.label} /></SelectTrigger>
            <SelectContent>
              <SelectItem
                value="all"
                className="text-xs"
                disabled={f.label === "All Locations" && globalLocationLocked}
              >
                {f.label}
              </SelectItem>
              {f.opts.map(o => (
                <SelectItem
                  key={o}
                  value={o}
                  className="text-xs"
                  disabled={f.label === "All Locations" && globalLocationLocked && o !== selectedLocation}
                >
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
        {((selectedLocation === "all" && locFilter !== "all") || catFilter !== "all" || statFilter !== "all" || search) && (
          <Button variant="ghost" size="sm" className="h-9 gap-1 text-xs"
            onClick={() => { setLocFilter("all"); setCatFilter("all"); setStatFilter("all"); setSearch(""); }}>
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/30">
                {["Item","Category","Location","Stock","Min","Unit","Unit Cost","Value","Status",""].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                [...Array(6)].map((_, i) => (
                  <tr key={i}><td colSpan={10} className="px-4 py-3">
                    <div className="h-4 bg-muted animate-pulse rounded w-full" />
                  </td></tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-muted-foreground text-sm">
                  No items found
                </td></tr>
              ) : filtered.map(item => {
                const cfg = STATUS_CFG[item.status] ?? STATUS_CFG.OK;
                const Icon = cfg.icon;
                const stock = parseFloat(item.current_stock);
                const minStock = parseFloat(item.min_stock);
                const unitCost = parseFloat(item.unit_cost ?? "0");
                const val = getInventoryValue(item);
                return (
                  <tr key={item.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3 font-medium">{item.item}</td>
                    <td className="px-4 py-3 text-muted-foreground">{item.category}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{item.location}</td>
                    <td className="px-4 py-3 font-semibold">{Number.isFinite(stock) ? item.current_stock : <span className="text-amber-700" title="Stock quantity needs data review">Review</span>}</td>
                    <td className="px-4 py-3 text-muted-foreground">{Number.isFinite(minStock) ? item.min_stock : <span className="text-amber-700" title="Minimum stock needs data review">Review</span>}</td>
                    <td className="px-4 py-3 text-muted-foreground">{item.unit}</td>
                    <td className="px-4 py-3">{Number.isFinite(unitCost) ? `BHD ${unitCost.toFixed(3)}` : <span className="text-amber-700" title="Unit cost needs data review">Review</span>}</td>
                    <td className="px-4 py-3 text-xs">{val === null ? <span className="text-amber-700" title="Stock value needs data review">Review</span> : `BHD ${val.toFixed(3)}`}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-[10px] gap-1 ${cfg.color}`}>
                        <Icon className="h-3 w-3" /> {cfg.label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {canManagePackageConversions && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 px-2 text-xs"
                            onClick={() => openPackageConversions(item)}
                            title={`Manage package sizes for ${item.item}`}
                          >
                            <Boxes className="h-3.5 w-3.5" /> Packages
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => openEdit(item)}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length > 0 && (
            <div className="px-4 py-2 text-xs text-muted-foreground border-t">
              Showing {filtered.length} of {items.length} items
            </div>
          )}
        </div>
      </Card>

      <Dialog
        open={Boolean(conversionItem)}
        onOpenChange={open => {
          if (!open) {
            setConversionItem(null);
            setEditingConversionId(null);
            setPackageUnit("");
            setPackageFactor("");
          }
        }}
      >
           <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Package sizes for {conversionItem?.item ?? "inventory item"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Inventory stock is measured in {conversionItem?.unit}. These settings apply to every branch with this item and stock unit, and do not change stock or posted history. Use distinct package names for different sizes (for example, Carton 12L and Carton 16L).
          </p>
          {conversionsError && (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {(conversionsErrorDetail as Error)?.message ?? "Package conversion settings could not be loaded."}
            </p>
          )}
          {conversionsLoading ? (
            <p className="py-4 text-sm text-muted-foreground">Loading package sizes…</p>
          ) : itemUnitConversions.length > 0 ? (
            <div className="space-y-2">
              {itemUnitConversions.map(conversion => (
                <div key={conversion.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="font-medium">{conversion.receivingUnit}</p>
                    {editingConversionId === conversion.id ? (
                      <div className="mt-2 flex items-center gap-2">
                        <span className="text-xs">1 {conversion.receivingUnit} =</span>
                        <Input
                          type="number"
                          min="0.000001"
                          step="0.001"
                          value={packageFactor}
                          onChange={event => setPackageFactor(event.target.value)}
                          className="h-8 w-28"
                          aria-label={`Conversion factor for ${conversion.receivingUnit}`}
                        />
                        <span className="text-xs">{conversionItem?.unit}</span>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        1 {conversion.receivingUnit} = {conversion.factor} {conversion.inventoryUnit}
                        {!conversion.isActive && " · inactive"}
                      </p>
                    )}
                  </div>
                  {editingConversionId === conversion.id ? (
                    <Button
                      size="sm"
                      disabled={!Number.isFinite(Number(packageFactor)) || Number(packageFactor) <= 0 || updatePackageConversionMutation.isPending}
                      onClick={() => updatePackageConversionMutation.mutate({ id: conversion.id, data: { factor: Number(packageFactor) } })}
                    >
                      Save
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingConversionId(conversion.id);
                        setPackageFactor(String(conversion.factor));
                      }}
                    >
                      Edit
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updatePackageConversionMutation.isPending}
                    onClick={() => updatePackageConversionMutation.mutate({ id: conversion.id, data: { isActive: !conversion.isActive } })}
                  >
                    {conversion.isActive ? "Disable" : "Enable"}
                  </Button>
                </div>
              ))}
            </div>
          ) : !conversionsError ? (
            <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">No package sizes have been configured for this item.</p>
          ) : null}
          <div className="space-y-2 border-t pt-4">
            <Label>Add a package size</Label>
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <Input
                value={packageUnit}
                maxLength={64}
                onChange={event => setPackageUnit(event.target.value)}
                placeholder="Package unit (e.g. Carton)"
                aria-label="Package unit"
              />
              <Input
                type="number"
                min="0.000001"
                step="0.001"
                value={packageFactor}
                onChange={event => setPackageFactor(event.target.value)}
                placeholder={`Amount in ${conversionItem?.unit ?? "stock unit"}`}
                aria-label="Quantity in inventory units"
              />
              <Button
                disabled={!packageUnit.trim() || !Number.isFinite(Number(packageFactor)) || Number(packageFactor) <= 0 || savePackageConversionMutation.isPending || conversionsError}
                onClick={() => savePackageConversionMutation.mutate()}
              >
                {savePackageConversionMutation.isPending ? "Saving…" : "Add"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter the factor for this item only after verifying how much {conversionItem?.unit} is in one package.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Dialog */}
      {(addOpen || !!editItem) && (
        <Dialog open onOpenChange={closeItemDialog}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editItem ? "Edit Item" : "Add Inventory Item"}</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3 py-2">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Item Name</Label>
                <Input value={form.item} onChange={e => f("item")(e.target.value)} placeholder="e.g. Chicken Breast" />
              </div>
              <div className="space-y-1">
                <div className="relative flex h-5 items-center">
                  <Label className="text-xs">Category</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-1/2 h-5 w-5 -translate-y-1/2"
                    aria-label="Add or manage categories"
                    title="Add or manage categories"
                    onClick={() => {
                      setCategoryEditorOpen(open => !open);
                      setNewCategoryName("");
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <Popover open={categoryDropdownOpen} onOpenChange={setCategoryDropdownOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={categoryDropdownOpen}
                      className="w-full justify-between font-normal"
                    >
                      <span className="truncate">{form.category}</span>
                      <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="w-[var(--radix-popover-trigger-width)] p-1"
                  >
                    <div
                      className="inventory-options-scroll max-h-60 overflow-y-auto overscroll-contain"
                      onWheel={event => event.stopPropagation()}
                    >
                      {categoryOptions.map(category => {
                        const isCustomCategory = customCategoryOptions.some(
                          custom => custom.toLowerCase() === category.toLowerCase(),
                        );
                        const isSelected = form.category.toLowerCase() === category.toLowerCase();

                        return (
                          <div key={category} className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-9 min-w-0 flex-1 justify-between px-2 font-normal"
                              aria-pressed={isSelected}
                              onClick={() => {
                                f("category")(category);
                                setCategoryDropdownOpen(false);
                              }}
                            >
                              <span className="truncate">{category}</span>
                              {isSelected && <Check className="ml-2 h-4 w-4 shrink-0" />}
                            </Button>
                            {isCustomCategory && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                aria-label={`Delete ${category} category`}
                                title={`Delete ${category}`}
                                disabled={hideCategoryMutation.isPending}
                                onClick={() => {
                                  setCategoryDropdownOpen(false);
                                  setCategoryPendingDelete(category);
                                  setCategoryDeleteOpen(true);
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
                {selectedCategoryIsHidden && (
                  <p className="text-[11px] text-muted-foreground">
                    This category is hidden for new items and remains on this saved item.
                  </p>
                )}
                {categoryEditorOpen && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <Input
                        autoFocus
                        maxLength={64}
                        value={newCategoryName}
                        onChange={e => setNewCategoryName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addCategoryToForm();
                          }
                        }}
                        placeholder="Enter a new category"
                        aria-label="New category name"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={addCategoryToForm}
                        disabled={!newCategoryName.trim() || createCategoryMutation.isPending}
                      >
                        {createCategoryMutation.isPending ? "Adding…" : "Add"}
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Delete a custom category from its row in the Category dropdown. Saved items keep their existing category.
                    </p>
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex h-5 items-center">
                  <Label className="text-xs">Location / Branch</Label>
                </div>
                <Select value={form.location} onValueChange={f("location")} disabled={lockedStockItem}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{LOCATIONS.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
                </Select>
                {lockedStockItem && <p className="text-[11px] text-muted-foreground">Branch cannot change while stock is on hand. Use Stock Transfer for a branch move.</p>}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Current Stock</Label>
                <Input type="number" value={form.currentStock || "0"} disabled />
                <p className="text-[11px] text-muted-foreground">
                  Stock quantities are changed through Stock Adjustments so the inventory and accounting records stay together.
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Minimum Stock</Label>
                <Input type="number" value={form.minStock} onChange={e => f("minStock")(e.target.value)} placeholder="0" />
              </div>
              <div className="space-y-1">
                <div className="relative flex h-5 items-center">
                  <Label className="text-xs">Unit</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-1/2 h-5 w-5 -translate-y-1/2"
                    aria-label="Add or manage units"
                    title="Add or manage units"
                    onClick={() => {
                      setUnitEditorOpen(open => !open);
                      setNewUnitName("");
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <Popover open={unitDropdownOpen} onOpenChange={setUnitDropdownOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={unitDropdownOpen}
                      className="w-full justify-between font-normal"
                      disabled={lockedStockItem}
                    >
                      <span className="truncate">{form.unit}</span>
                      <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="w-[var(--radix-popover-trigger-width)] p-1"
                  >
                    <div
                      className="inventory-options-scroll max-h-60 overflow-y-auto overscroll-contain"
                      onWheel={event => event.stopPropagation()}
                    >
                      {unitOptions.map(unit => {
                        const isCustomUnit = customUnitOptions.some(
                          customUnit => customUnit.toLowerCase() === unit.toLowerCase(),
                        );
                        const isSelected = form.unit.toLowerCase() === unit.toLowerCase();

                        return (
                          <div key={unit} className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-9 min-w-0 flex-1 justify-between px-2 font-normal"
                              aria-pressed={isSelected}
                              onClick={() => {
                                f("unit")(unit);
                                setUnitDropdownOpen(false);
                              }}
                            >
                              <span className="truncate">{unit}</span>
                              {isSelected && <Check className="ml-2 h-4 w-4 shrink-0" />}
                            </Button>
                            {isCustomUnit && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                aria-label={`Delete ${unit} unit`}
                                title={`Delete ${unit}`}
                                disabled={hideUnitMutation.isPending}
                                onClick={() => {
                                  setUnitDropdownOpen(false);
                                  setUnitPendingDelete(unit);
                                  setUnitDeleteOpen(true);
                                }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
                {selectedUnitIsHidden && (
                  <p className="text-[11px] text-muted-foreground">
                    This unit is hidden for new items and remains on this saved item.
                  </p>
                )}
                {unitEditorOpen && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <Input
                        autoFocus
                        maxLength={64}
                        value={newUnitName}
                        onChange={e => setNewUnitName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addUnitToForm();
                          }
                        }}
                        placeholder="Enter a new unit (e.g. tray)"
                        aria-label="New unit name"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={addUnitToForm}
                        disabled={!newUnitName.trim() || createUnitMutation.isPending}
                      >
                        {createUnitMutation.isPending ? "Adding…" : "Add"}
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Delete a custom unit from its row in the Unit dropdown. Saved items keep their existing unit.
                    </p>
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex h-5 items-center">
                  <Label className="text-xs">Unit Cost (BHD)</Label>
                </div>
                <Input type="number" step="0.001" value={form.unitCost} onChange={e => f("unitCost")(e.target.value)} placeholder="0.000" disabled={lockedStockItem} />
                {lockedStockItem && <p className="text-[11px] text-muted-foreground">Unit cost is locked while stock is on hand to protect its accounting value.</p>}
              </div>
            </div>
            {editItem && canManagePackageConversions && (
              <section className="space-y-3 rounded-xl border p-3" aria-label="Item package sizes">
                <div>
                  <h3 className="text-sm font-semibold">Supplier package sizes</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Set each package factor for {editItem.item}. It applies to future GRNs for this item across branches using {editItem.unit}; posted receipts are not recalculated.
                  </p>
                </div>
                {packageIdentityChanged && (
                  <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
                    Save the item name or stock-unit change first, then reopen Edit Item to manage its package factors.
                  </p>
                )}
                {conversionsError && (
                  <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
                    {(conversionsErrorDetail as Error)?.message ?? "Package conversion settings could not be loaded."}
                  </p>
                )}
                {conversionsLoading ? (
                  <p className="text-xs text-muted-foreground">Loading package sizes…</p>
                ) : itemUnitConversions.length > 0 ? (
                  <div className="space-y-2">
                    {itemUnitConversions.map(conversion => (
                      <div key={conversion.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 rounded-lg bg-muted/30 p-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{conversion.receivingUnit}</p>
                          {editingConversionId === conversion.id ? (
                            <div className="mt-1 flex items-center gap-2">
                              <span className="text-xs">1 {conversion.receivingUnit} =</span>
                              <Input
                                type="number"
                                min="0.000001"
                                step="0.001"
                                value={packageFactor}
                                onChange={event => setPackageFactor(event.target.value)}
                                className="h-8 w-24"
                                aria-label={`Conversion factor for ${conversion.receivingUnit}`}
                              />
                              <span className="text-xs">{editItem.unit}</span>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              1 {conversion.receivingUnit} = {conversion.factor} {conversion.inventoryUnit}
                              {!conversion.isActive && " · inactive"}
                            </p>
                          )}
                        </div>
                        {editingConversionId === conversion.id ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={packageIdentityChanged || !Number.isFinite(Number(packageFactor)) || Number(packageFactor) <= 0 || updatePackageConversionMutation.isPending}
                            onClick={() => updatePackageConversionMutation.mutate({ id: conversion.id, data: { factor: Number(packageFactor) } })}
                          >
                            Save
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={packageIdentityChanged}
                            onClick={() => {
                              setEditingConversionId(conversion.id);
                              setPackageFactor(String(conversion.factor));
                            }}
                          >
                            Edit
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={packageIdentityChanged || updatePackageConversionMutation.isPending}
                          onClick={() => updatePackageConversionMutation.mutate({ id: conversion.id, data: { isActive: !conversion.isActive } })}
                        >
                          {conversion.isActive ? "Disable" : "Enable"}
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : !conversionsError ? (
                  <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">No package sizes configured for this item yet.</p>
                ) : null}
                <div className="grid grid-cols-[1fr_1fr_auto] gap-2 border-t pt-3">
                  <Input
                    value={packageUnit}
                    maxLength={64}
                    onChange={event => setPackageUnit(event.target.value)}
                    placeholder="Package unit (e.g. Carton)"
                    aria-label="New package unit"
                    disabled={packageIdentityChanged}
                  />
                  <Input
                    type="number"
                    min="0.000001"
                    step="0.001"
                    value={packageFactor}
                    onChange={event => setPackageFactor(event.target.value)}
                    placeholder={`Quantity in ${editItem.unit}`}
                    aria-label="Package quantity in stock units"
                    disabled={packageIdentityChanged}
                  />
                  <Button
                    type="button"
                    disabled={packageIdentityChanged || !packageUnit.trim() || !Number.isFinite(Number(packageFactor)) || Number(packageFactor) <= 0 || savePackageConversionMutation.isPending || conversionsError}
                    onClick={() => savePackageConversionMutation.mutate()}
                  >
                    {savePackageConversionMutation.isPending ? "Saving…" : "Add"}
                  </Button>
                </div>
              </section>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={closeItemDialog}>Cancel</Button>
              <Button
                disabled={
                  !form.item ||
                  createMutation.isPending ||
                  updateMutation.isPending ||
                  createCategoryMutation.isPending ||
                  hideCategoryMutation.isPending ||
                  createUnitMutation.isPending ||
                  hideUnitMutation.isPending
                }
                onClick={() => handleSubmit(!!editItem)}
              >
                {editItem ? "Save Changes" : "Add Item"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      <Dialog
        open={unitDeleteOpen}
        onOpenChange={open => {
          setUnitDeleteOpen(open);
          if (!open) setUnitPendingDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete custom unit?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {unitPendingDelete
              ? `Delete “${unitPendingDelete}” from future item forms? Saved items that use it will remain unchanged.`
              : "Delete this custom unit from future item forms? Saved items will remain unchanged."}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setUnitDeleteOpen(false)}
              disabled={hideUnitMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!unitPendingDelete || hideUnitMutation.isPending}
              onClick={() => {
                if (unitPendingDelete) hideUnitMutation.mutate(unitPendingDelete);
              }}
            >
              {hideUnitMutation.isPending ? "Deleting…" : "Delete Unit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={categoryDeleteOpen}
        onOpenChange={open => {
          setCategoryDeleteOpen(open);
          if (!open) setCategoryPendingDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete custom category?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {categoryPendingDelete
              ? `Delete “${categoryPendingDelete}” from future item forms? Saved items that use it will remain unchanged.`
              : "Delete this custom category from future item forms? Saved items will remain unchanged."}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCategoryDeleteOpen(false)}
              disabled={hideCategoryMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!categoryPendingDelete || hideCategoryMutation.isPending}
              onClick={() => {
                if (categoryPendingDelete) hideCategoryMutation.mutate(categoryPendingDelete);
              }}
            >
              {hideCategoryMutation.isPending ? "Deleting…" : "Delete Category"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
