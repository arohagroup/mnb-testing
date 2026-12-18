import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Package, Search, Plus, AlertTriangle, TrendingDown, CheckCircle, Check, ChevronDown, Download,
  Edit, History, SlidersHorizontal, X, Trash2,
} from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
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
import { InventoryCatalogPanel } from "@/components/inventory-catalog-panel";
import { useLocationContext } from "@/context/location-context";
import { useStaffAuth } from "@/context/auth-context";
import {
  createInventoryCatalogItem,
  createInventoryCategory,
  getGetInventoryCatalogQueryKey,
  useGetInventoryCatalog,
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
const UNITS = ["kg","g","L","mL","pcs","rolls","boxes","cans","bags","Car"];
const isCarUnit = (unit: unknown) =>
  ["car", "carton", "cartons"].includes(String(unit ?? "").trim().toLowerCase());
const isLiterUnit = (unit: unknown) =>
  ["l", "liter", "liters", "litre", "litres"].includes(String(unit ?? "").trim().toLowerCase());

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
  catalog_id?: string | null; catalogId?: string | null;
}

interface InventoryMovementHistory {
  id: string;
  source_type: string;
  source_id: string;
  event_type: string;
  line_no: number;
  branch: string;
  quantity: string;
  unit: string | null;
  unit_cost: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: string;
  source_reference: string;
  reference_details: string | null;
  source_date: string | null;
}

interface InventoryItemHistory {
  item: {
    id: string;
    name: string;
    branch: string;
    unit: string;
    currentStock: string;
  };
  movements: InventoryMovementHistory[];
}

interface ItemUnitConversion {
  id: string;
  branchName: string;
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

const STOCK_HISTORY_SOURCE_LABELS: Record<string, string> = {
  goods_receiving: "Goods receipt",
  goods_receiving_return: "Goods receipt return",
  purchase_entry: "Supplier invoice receipt",
  stock_adjustment: "Stock adjustment",
  wastage: "Wastage",
  production_entry: "Production",
  stock_transfer: "Stock transfer",
  pos_order: "POS order",
  invoice_dispatch: "Invoice dispatch",
};

function formatHistoryDate(value: string | null | undefined, includeTime = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, includeTime
    ? { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
    : { year: "numeric", month: "short", day: "numeric" });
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
  const [historyItem, setHistoryItem] = useState<InvItem | null>(null);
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
  const [packageFactor, setPackageFactor] = useState("");
  const packageTarget = editItem
    ? { item: editItem.item, unit: editItem.unit, branchName: editItem.location }
    : null;
  const packageIdentityChanged = Boolean(editItem && (
    form.item.trim().toLowerCase() !== editItem.item.trim().toLowerCase() ||
    form.location.trim().toLowerCase() !== editItem.location.trim().toLowerCase()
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
  const {
    data: itemHistory,
    isLoading: historyLoading,
    isError: historyError,
    error: historyErrorDetail,
    refetch: refetchHistory,
  } = useQuery<InventoryItemHistory>({
    queryKey: ["inventory-item-history", historyItem?.id],
    queryFn: () => req(`/inventory/items/${encodeURIComponent(historyItem!.id)}/history`),
    enabled: Boolean(historyItem),
    staleTime: 0,
  });
  const items = fetchedItems.filter(item => isRestaurantBranch(item.location));
  const { data: catalogReference, isLoading: importItemsLoading } = useGetInventoryCatalog({
    query: { queryKey: getGetInventoryCatalogQueryKey(), refetchOnMount: "always", staleTime: 0 },
  });
  const catalogImportItems = catalogReference?.items ?? [];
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
    queryKey: ["inventory-item-unit-conversions", packageTarget?.item, packageTarget?.unit, packageTarget?.branchName],
    queryFn: () => api.inventoryItemUnitConversions.list(packageTarget?.item, packageTarget?.unit, packageTarget?.branchName),
    enabled: Boolean(packageTarget && canManagePackageConversions),
    staleTime: 0,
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
  const literToCarConversion = itemUnitConversions.find(
    conversion => isLiterUnit(conversion.inventoryUnit) && isCarUnit(conversion.receivingUnit),
  );
  const carToLiterConversion = itemUnitConversions.find(
    conversion => isCarUnit(conversion.inventoryUnit) && isLiterUnit(conversion.receivingUnit),
  );
  const savedCarFactorLiters = literToCarConversion
    ? Number(literToCarConversion.factor)
    : carToLiterConversion && Number(carToLiterConversion.factor) > 0
      ? 1 / Number(carToLiterConversion.factor)
      : undefined;
  const carFactorInputValue = packageFactor || (
    savedCarFactorLiters && isCarUnit(form.unit) ? String(savedCarFactorLiters) : ""
  );
  const showCarFactor = Boolean(editItem && isCarUnit(form.unit));
  const hasValidCarFactor = Number.isFinite(Number(carFactorInputValue)) && Number(carFactorInputValue) > 0;
  const carFactorChanged = Boolean(
    showCarFactor && hasValidCarFactor &&
    (!savedCarFactorLiters || Math.abs(Number(carFactorInputValue) - savedCarFactorLiters) > 0.000001),
  );
  const unitChanged = Boolean(editItem &&
    form.unit.trim().toLowerCase() !== editItem.unit.trim().toLowerCase());
  const editItemHasStock = Boolean(editItem &&
    (!Number.isFinite(Number(editItem.current_stock)) || Number(editItem.current_stock) !== 0));
  const supportedStockUnitConversion = Boolean(
    editItem &&
    ((isLiterUnit(editItem.unit) && isCarUnit(form.unit)) ||
      (isCarUnit(editItem.unit) && isLiterUnit(form.unit))),
  );
  const unitChangeSupported = Boolean(
    !editItem || !unitChanged || !editItemHasStock || supportedStockUnitConversion,
  );
  const unitConversionPending = Boolean(editItem && (
    (unitChanged && (editItemHasStock || supportedStockUnitConversion)) ||
    (showCarFactor && (!savedCarFactorLiters || carFactorChanged))
  ));
  const conversionRatio = (() => {
    if (!editItem) return undefined;
    if (isLiterUnit(editItem.unit) && isCarUnit(form.unit) && hasValidCarFactor) {
      return 1 / Number(carFactorInputValue);
    }
    if (isCarUnit(editItem.unit) && isLiterUnit(form.unit) && savedCarFactorLiters) {
      return savedCarFactorLiters;
    }
    if (isCarUnit(editItem.unit) && isCarUnit(form.unit) &&
        carFactorChanged && savedCarFactorLiters && hasValidCarFactor) {
      return savedCarFactorLiters / Number(carFactorInputValue);
    }
    return undefined;
  })();
  const canChangeLockedStockUnit = Boolean(
    editItem &&
    (!Number.isFinite(Number(editItem.current_stock)) || Number(editItem.current_stock) !== 0) &&
    canManagePackageConversions &&
    (isLiterUnit(editItem.unit) || isCarUnit(editItem.unit)),
  );
  const unitConversionReady = Boolean(
    !unitConversionPending ||
    (unitChangeSupported && isCarUnit(form.unit) && hasValidCarFactor) ||
    (unitChangeSupported && isCarUnit(editItem?.unit) && isLiterUnit(form.unit) && savedCarFactorLiters),
  );
  const previewConvertedQuantity = (value: string | number) => {
    const quantity = Number(value);
    if (!unitConversionPending || conversionRatio === undefined || !Number.isFinite(quantity)) return value;
    return (Math.round(quantity * conversionRatio * 1000) / 1000).toFixed(3);
  };
  const previewStock = Number(previewConvertedQuantity(form.currentStock));
  const previewUnitCost = unitConversionPending && conversionRatio !== undefined
    ? previewStock > 0
      ? (Number(form.currentStock) * Number(form.unitCost)) / previewStock
      : Number(form.unitCost) / conversionRatio
    : Number(form.unitCost);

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
      qc.invalidateQueries({ queryKey: ["inventory-item-unit-conversions"] });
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
    setPackageFactor("");
    setUnitEditorOpen(false); setNewUnitName("");
    setCategoryEditorOpen(false); setNewCategoryName("");
    setForm({
      item: item.item, category: item.category,
      currentStock: item.current_stock, minStock: item.min_stock,
      unit: item.unit, location: item.location, unitCost: item.unit_cost ?? "0",
    });
  }
  const catalogLinked = Boolean(editItem && (editItem.catalog_id ?? editItem.catalogId));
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
    setPackageFactor("");
  }

  function handleSubmit(isEdit: boolean) {
    const sendingCarFactor = Boolean(
      isEdit && editItem && isCarUnit(form.unit) &&
      hasValidCarFactor &&
      (unitChanged || carFactorChanged || !savedCarFactorLiters),
    );
    const conversionInThisSave = Boolean(isEdit && unitConversionPending);
    const payload = {
      item: form.item, category: form.category,
      ...(conversionInThisSave ? {} : { minStock: form.minStock }),
      unit: form.unit, location: form.location,
      ...(conversionInThisSave ? {} : { unitCost: form.unitCost }),
      ...(sendingCarFactor ? { carFactorLiters: Number(carFactorInputValue) } : {}),
    };
    if (isEdit && editItem) {
      updateMutation.mutate({ id: editItem.id, data: payload });
    } else {
      createMutation.mutate({ ...payload, currentStock: "0" });
    }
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
            {...inventoryImportDefinition(catalogImportItems, { categories: categoryOptions, units: unitOptions })}
            title="Import Catalog Items"
            description="Upload new shared catalog items (name, category, unit). No branch, quantity, cost, or minimum is created; branch stock is assigned later by a PO or direct GRN."
            filename="inventory-catalog-sample"
            notice="Imported rows create catalog items only. No stock, valuation, or branch record changes."
            disabled={importItemsLoading}
            onImport={data => createInventoryCatalogItem(data)}
            onComplete={async () => {
              await Promise.all([
                qc.invalidateQueries({ queryKey: getGetInventoryCatalogQueryKey() }),
                qc.invalidateQueries({ queryKey: ["inv-items"] }),
                qc.invalidateQueries({ queryKey: ["inventory-units"] }),
              ]);
            }}
          />
          <Button onClick={() => { setEditItem(null); setAddOpen(true); }} className="gap-1.5" data-testid="button-add-catalog-item">
            <Plus className="h-4 w-4" /> Add Item
          </Button>
        </div>
      </div>
      <InventoryCatalogPanel
        categoryOptions={categoryOptions}
        unitOptions={unitOptions}
        createOpen={addOpen}
        onCreateOpenChange={setAddOpen}
        selectedBranch={effectiveLocationFilter}
      />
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
      <Card className="p-4">
        <DataTable
          data={filtered}
          loading={isLoading}
          columns={[
            { field: "item", headerName: "Item", filterable: true, minWidth: 165, flex: 1.5, cellClass: "font-medium" },
            { field: "category", headerName: "Category", filterable: true, minWidth: 120, cellClass: "text-muted-foreground" },
            { field: "location", headerName: "Location", filterable: true, minWidth: 125, cellClass: "text-xs text-muted-foreground" },
            {
              field: "current_stock",
              headerName: "Stock",
              dataType: "number",
              decimals: 3,
              filterable: true,
              minWidth: 95,
              valueGetter: ({ data: item }) => {
                const n = parseFloat(String(item?.current_stock ?? ""));
                return Number.isFinite(n) ? n : null;
              },
              cellRenderer: ({ data: item }: { data?: any }) => {
                if (!item) return null;
                const stock = parseFloat(item.current_stock);
                return Number.isFinite(stock)
                  ? <span className="font-semibold">{item.current_stock}</span>
                  : <span className="text-amber-700" title="Stock quantity needs data review">Review</span>;
              },
            },
            {
              field: "min_stock",
              headerName: "Min",
              dataType: "number",
              decimals: 3,
              minWidth: 85,
              valueGetter: ({ data: item }) => {
                const n = parseFloat(String(item?.min_stock ?? ""));
                return Number.isFinite(n) ? n : null;
              },
              cellRenderer: ({ data: item }: { data?: any }) => {
                if (!item) return null;
                const minStock = parseFloat(item.min_stock);
                return Number.isFinite(minStock)
                  ? <span className="text-muted-foreground">{item.min_stock}</span>
                  : <span className="text-amber-700" title="Minimum stock needs data review">Review</span>;
              },
            },
            { field: "unit", headerName: "Unit", minWidth: 75, cellClass: "text-muted-foreground" },
            {
              field: "unit_cost",
              headerName: "Unit Cost",
              dataType: "currency",
              minWidth: 115,
              valueGetter: ({ data: item }) => {
                const n = parseFloat(item?.unit_cost ?? "0");
                return Number.isFinite(n) ? n : null;
              },
              cellRenderer: ({ data: item }: { data?: any }) => {
                if (!item) return null;
                const unitCost = parseFloat(item.unit_cost ?? "0");
                return Number.isFinite(unitCost)
                  ? `BHD ${unitCost.toFixed(3)}`
                  : <span className="text-amber-700" title="Unit cost needs data review">Review</span>;
              },
            },
            {
              colId: "value",
              headerName: "Value",
              dataType: "currency",
              filterable: true,
              minWidth: 120,
              valueGetter: ({ data: item }) => (item ? getInventoryValue(item) : null),
              cellRenderer: ({ data: item }: { data?: any }) => {
                if (!item) return null;
                const val = getInventoryValue(item);
                return val === null
                  ? <span className="text-amber-700" title="Stock value needs data review">Review</span>
                  : `BHD ${val.toFixed(3)}`;
              },
            },
            {
              field: "status",
              headerName: "Status",
              filterable: true,
              minWidth: 115,
              cellRenderer: ({ data: item }: { data?: any }) => {
                if (!item) return null;
                const cfg = STATUS_CFG[item.status] ?? STATUS_CFG.OK;
                const Icon = cfg.icon;
                return (
                  <Badge variant="outline" className={`text-[10px] gap-1 ${cfg.color}`}>
                    <Icon className="h-3 w-3" /> {cfg.label}
                  </Badge>
                );
              },
            },
            {
              colId: "actions",
              headerName: "",
              sortable: false,
              excludeFromExport: true,
              maxWidth: 95,
              headerClass: "ag-right-aligned-header",
              cellRenderer: ({ data: item }: { data?: any }) =>
                item ? (
                  <div className="flex items-center justify-end gap-1 h-full">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      aria-label={`View stock history for ${item.item}`}
                      title="View stock history"
                      onClick={() => setHistoryItem(item)}
                    >
                      <History className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => openEdit(item)}>
                      <Edit className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null,
            },
          ]}
          toolbarLeft={
            filtered.length > 0 ? (
              <span className="text-xs text-muted-foreground">Showing {filtered.length} of {items.length} items</span>
            ) : undefined
          }
          exportFilename="inventory_stock"
          emptyMessage="No items found"
          ariaLabel="Inventory stock"
          getRowId={(row) => String(row.id)}
        />
      </Card>
      {/* Add / Edit Dialog */}
      {!!editItem && (
        <Dialog open onOpenChange={closeItemDialog}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Branch Stock</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3 py-2">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Item Name</Label>
                <Input value={form.item} onChange={e => f("item")(e.target.value)} placeholder="e.g. Chicken Breast" disabled={catalogLinked} />
                {catalogLinked && <p className="text-[11px] text-muted-foreground">Linked to the shared catalog. Name, category and branch are fixed here; edit unused identities in the catalog.</p>}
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
                    disabled={catalogLinked}
                    title="Add or manage categories"
                    onClick={() => {
                      setCategoryEditorOpen(open => !open);
                      setNewCategoryName("");
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <Popover open={categoryDropdownOpen && !catalogLinked} onOpenChange={open => setCategoryDropdownOpen(catalogLinked ? false : open)}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={categoryDropdownOpen}
                      disabled={catalogLinked}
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
                <Select value={form.location} onValueChange={f("location")} disabled={lockedStockItem || catalogLinked}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{LOCATIONS.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
                </Select>
                {lockedStockItem && <p className="text-[11px] text-muted-foreground">Branch cannot change while stock is on hand. Use Stock Transfer for a branch move.</p>}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Current Stock ({form.unit})</Label>
                <Input
                  type="number"
                  value={previewConvertedQuantity(form.currentStock || "0")}
                  disabled
                />
                <p className="text-[11px] text-muted-foreground">
                  {unitConversionPending && conversionRatio !== undefined
                    ? `Current stock will be saved in ${form.unit}.`
                    : "Stock quantities are changed through Stock Adjustments so the inventory and accounting records stay together."}
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Minimum Stock ({form.unit})</Label>
                <Input
                  type="number"
                  value={previewConvertedQuantity(form.minStock)}
                  onChange={e => f("minStock")(e.target.value)}
                  placeholder="0"
                  disabled={unitConversionPending}
                />
                {unitConversionPending && conversionRatio !== undefined && (
                  <p className="text-[11px] text-muted-foreground">
                    Minimum stock will convert to {isCarUnit(form.unit) ? "Car" : form.unit} when saved.
                  </p>
                )}
              </div>
              <div className="col-span-2 space-y-2">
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
                      disabled={lockedStockItem && !canChangeLockedStockUnit}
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
                        const optionDisabled =
                          (!editItem && isCarUnit(unit)) ||
                          (!!editItem && isCarUnit(unit) &&
                            !(isLiterUnit(editItem.unit) || isCarUnit(editItem.unit))) ||
                          (lockedStockItem &&
                            (!canChangeLockedStockUnit ||
                              !(isCarUnit(unit) || isLiterUnit(unit))));

                        return (
                          <div key={unit} className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-9 min-w-0 flex-1 justify-between px-2 font-normal"
                              aria-pressed={isSelected}
                              disabled={optionDisabled}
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
                {editItem && canManagePackageConversions && showCarFactor && (
                  <div className="space-y-1">
                    <div className="flex items-end gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label className="text-xs">Factor</Label>
                      <Input
                        type="number"
                        min="0.000001"
                        step="0.001"
                        value={carFactorInputValue}
                        onChange={event => setPackageFactor(event.target.value)}
                        placeholder={`Liters in 1 ${form.unit}`}
                        aria-label={`Liters in 1 ${form.unit}`}
                        disabled={packageIdentityChanged || conversionsLoading || conversionsError}
                      />
                    </div>
                    <span className="pb-2 text-xs font-medium text-muted-foreground">l</span>
                    </div>
                    {unitConversionPending && conversionRatio !== undefined && (
                      <p className="text-[11px] text-muted-foreground">
                        Stock: {Number(editItem.current_stock).toFixed(3)} {editItem.unit} →{" "}
                        {(Number(editItem.current_stock) * conversionRatio).toFixed(3)} {form.unit}; unit cost:{" "}
                        BHD {Number(editItem.unit_cost).toFixed(3)} →{" "}
                        BHD {(Number(editItem.unit_cost) / conversionRatio).toFixed(3)} per {form.unit}.
                      </p>
                    )}
                    {unitConversionPending && conversionRatio === undefined && (
                      <p className="text-[11px] text-muted-foreground">
                        Saving converts stock, minimum level, and unit cost with this factor.
                      </p>
                    )}
                    {conversionsError && (
                      <p role="alert" className="text-xs text-destructive">
                        {(conversionsErrorDetail as Error)?.message ?? "Could not load the saved factor."}
                      </p>
                    )}
                  </div>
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
                  <Label className="text-xs">Unit Cost (BHD / {form.unit})</Label>
                </div>
                <Input
                  type="number"
                  step="0.001"
                  value={
                    unitConversionPending && conversionRatio !== undefined && Number.isFinite(previewUnitCost)
                      ? previewUnitCost.toFixed(3)
                      : form.unitCost
                  }
                  onChange={e => f("unitCost")(e.target.value)}
                  placeholder="0.000"
                  disabled={lockedStockItem || unitConversionPending}
                />
                {unitConversionPending
                  ? <p className="text-[11px] text-muted-foreground">
                    {conversionRatio !== undefined && Number.isFinite(previewUnitCost)
                      ? `Unit cost will be BHD ${previewUnitCost.toFixed(3)} per ${form.unit}; total stock value is preserved.`
                      : "Unit cost will be recalculated per selected unit to preserve the current stock value."}
                  </p>
                  : lockedStockItem
                    ? <p className="text-[11px] text-muted-foreground">Unit cost is locked while stock is on hand to protect its accounting value.</p>
                    : null}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={closeItemDialog}>Cancel</Button>
              <Button
                disabled={
                  !form.item ||
                  !unitChangeSupported ||
                  !unitConversionReady ||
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
      <Dialog open={Boolean(historyItem)} onOpenChange={open => !open && setHistoryItem(null)}>
        <DialogContent className="popup-detail-dialog w-fit max-w-[calc(100vw-2rem)] sm:max-w-6xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Stock History{historyItem ? ` — ${historyItem.item}` : ""}</DialogTitle>
          </DialogHeader>
          {historyItem && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border bg-muted/20 px-3 py-2 text-sm">
                <span><span className="text-muted-foreground">Branch:</span> {historyItem.location}</span>
                <span><span className="text-muted-foreground">Current stock:</span> {historyItem.current_stock} {historyItem.unit}</span>
                {itemHistory?.item?.id && (
                  <span className="text-xs text-muted-foreground">Item ID: {itemHistory.item.id}</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Posted stock changes only. Draft or review records are not included because they have not changed stock.
              </p>
              {historyLoading ? (
                <div className="space-y-2 py-3">
                  {[...Array(4)].map((_, index) => (
                    <div key={index} className="h-9 animate-pulse rounded bg-muted" />
                  ))}
                </div>
              ) : historyError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <p role="alert" className="text-sm text-destructive">
                    {(historyErrorDetail as Error)?.message ?? "Could not load this item's stock history."}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => void refetchHistory()}>
                    Retry
                  </Button>
                </div>
              ) : itemHistory?.movements.length ? (
                <DataTable
                  data={itemHistory.movements}
                  columns={[
                    { field: "created_at", headerName: "Posted", dataType: "date", filterable: true, minWidth: 145, valueFormatter: ({ value }) => formatHistoryDate(value, true) },
                    {
                      colId: "change",
                      headerName: "Change",
                      filterable: true,
                      minWidth: 100,
                      valueGetter: ({ data }) => (Number(data?.quantity ?? 0) > 0 ? "Added" : "Reduced"),
                      cellRenderer: ({ value }: { value?: string }) => (
                        <Badge variant="outline" className={value === "Added"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-rose-200 bg-rose-50 text-rose-700"}>
                          {value}
                        </Badge>
                      ),
                    },
                    {
                      field: "quantity",
                      headerName: "Quantity",
                      dataType: "number",
                      decimals: 3,
                      filterable: true,
                      minWidth: 120,
                      valueFormatter: ({ data, value }) => {
                        const q = Number(value ?? 0);
                        return `${q > 0 ? "+" : "−"}${Math.abs(q).toFixed(3)} ${data?.unit ?? historyItem.unit}`;
                      },
                      cellClass: ({ value }) => (Number(value ?? 0) > 0 ? "font-semibold text-emerald-700" : "font-semibold text-rose-700"),
                    },
                    {
                      colId: "source",
                      headerName: "Source",
                      filterable: true,
                      minWidth: 165,
                      flex: 1.2,
                      valueGetter: ({ data: m }) =>
                        m ? `${STOCK_HISTORY_SOURCE_LABELS[m.source_type] ?? m.source_type}${m.event_type ? ` · ${m.event_type}` : ""} (${m.source_reference || m.source_id})` : "",
                    },
                    {
                      colId: "referenceDetails",
                      headerName: "Reference details",
                      minWidth: 190,
                      flex: 1.4,
                      valueGetter: ({ data: m }) =>
                        m ? [m.reference_details || m.reason || "—", m.branch].filter(Boolean).join(" · ") : "",
                    },
                    {
                      field: "unit_cost",
                      headerName: "Unit cost",
                      dataType: "currency",
                      minWidth: 125,
                      valueGetter: ({ data: m }) => (m?.unit_cost === null || m?.unit_cost === "" ? null : Number(m?.unit_cost)),
                      valueFormatter: ({ data: m, value }) =>
                        value === null || value === undefined ? "—" : `BHD ${Number(value).toFixed(3)} / ${m?.unit ?? historyItem.unit}`,
                    },
                  ]}
                  maxHeight={360}
                  exportFilename={`stock_history_${historyItem.item}`}
                  ariaLabel="Item stock history"
                  getRowId={(row) => String(row.id)}
                />
              ) : (
                <div className="rounded-lg border border-dashed px-4 py-10 text-center">
                  <History className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                  <p className="text-sm font-medium">No posted stock changes found</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    New GRNs, adjustments, transfers, production, POS usage, wastage, and dispatches will appear here when posted.
                  </p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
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
