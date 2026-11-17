import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, Package, CheckCircle2, FileCheck, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { getGetInventoryCatalogQueryKey, listInventoryUnits, useGetInventoryCatalog } from "@workspace/api-client-react";
import { RESTAURANT_BRANCH_OPTIONS } from "@/lib/restaurant-branches";
import { useLocationContext } from "@/context/location-context";

const fmtBHD = (v: number) => `BHD ${Number(v).toFixed(3)}`;
const fmtDate = (d: string) => {
  if (!d) return "";
  const [y, m, day] = d.substring(0, 10).split("-");
  return `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m)-1]} ${y}`;
};

type GRNStatus = "Draft" | "Verified" | "Posted";

interface GRNLine {
  catalogItemId?: string;
  item: string; orderedQty: number; receivedQty: number; unit: string; unitCost: number; vatRate?: number;
  stockUnitConversion?: { sourceUnit: string; inventoryUnit: string; factor: number; mappingId?: string };
}
interface GRN {
  id: string; no: string; date: string; poRef: string; vendor: string;
  branch: string; accountId?: string | null; status: GRNStatus; lines: GRNLine[]; remarks: string;
  grniFlow?: boolean; financeStatus?: string | null; financeReason?: string | null;
  inventoryStatus?: "Posted" | "NeedsReview" | "NotPosted" | null; inventoryReason?: string | null;
}
interface InventoryItemOption { item: string; unit: string; }
interface ItemUnitConversion {
  id: string; branchName: string; itemName: string; inventoryUnit: string; receivingUnit: string; factor: number; isActive: boolean;
}
interface AccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  isGroupAccount: boolean;
  branch?: string;
}


const STATUS_COLORS: Record<GRNStatus, string> = {
  Draft:    "bg-slate-100 text-slate-600 border-slate-200",
  Verified: "bg-blue-100 text-blue-700 border-blue-200",
  Posted:   "bg-emerald-100 text-emerald-700 border-emerald-200",
};

const emptyLine = (): GRNLine => ({ item: "", orderedQty: 0, receivedQty: 0, unit: "kg", unitCost: 0 });
const emptyForm = (vendorName = "", poRef = "") => ({ poRef, vendor: vendorName, branch: "", accountId: "", date: "", remarks: "", vatRate: "", lines: [emptyLine()] });
const NO_ACCOUNT_OPTION = "__no_account_selected__";
const RECEIPT_ACCOUNT_TYPES = new Set(["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"]);

function eligibleReceiptAccounts(accounts: AccountOption[], branch: string): AccountOption[] {
  const normalizedBranch = branch.trim().toLowerCase();
  return accounts.filter(account => {
    const accountBranch = account.branch?.trim().toLowerCase() ?? "";
    return account.status === "Active" && !account.isGroupAccount &&
      RECEIPT_ACCOUNT_TYPES.has(account.type) &&
      (!accountBranch || accountBranch === "all branches" || accountBranch === normalizedBranch);
  });
}

function uniqueOptions(values: Array<string | null | undefined>) {
  const options = new Map<string, string>();
  for (const value of values) {
    const label = value?.trim();
    if (label && !options.has(label.toLowerCase())) options.set(label.toLowerCase(), label);
  }
  return [...options.values()];
}

function buildInventoryItemOptions(rows: any[]): InventoryItemOption[] {
  const options = new Map<string, InventoryItemOption>();
  for (const row of rows) {
    const item = String(row.item ?? "").trim();
    if (!item) continue;
    const key = item.toLowerCase();
    const unit = String(row.unit ?? "").trim();
    const current = options.get(key);
    if (!current || (!current.unit && unit)) options.set(key, { item, unit });
  }
  return [...options.values()].sort((a, b) => a.item.localeCompare(b.item));
}

function basicUnitConversionExists(fromUnit: string, toUnit: string): boolean {
  const families: Record<string, { base: string; factor: number }> = {
    g: { base: "kg", factor: 0.001 }, gram: { base: "kg", factor: 0.001 }, grams: { base: "kg", factor: 0.001 },
    kg: { base: "kg", factor: 1 }, kilogram: { base: "kg", factor: 1 }, kilograms: { base: "kg", factor: 1 },
    ml: { base: "l", factor: 0.001 }, milliliter: { base: "l", factor: 0.001 }, milliliters: { base: "l", factor: 0.001 },
    l: { base: "l", factor: 1 }, liter: { base: "l", factor: 1 }, liters: { base: "l", factor: 1 },
    pcs: { base: "pcs", factor: 1 }, pc: { base: "pcs", factor: 1 }, piece: { base: "pcs", factor: 1 }, pieces: { base: "pcs", factor: 1 },
  };
  const from = families[fromUnit.trim().toLowerCase()];
  const to = families[toUnit.trim().toLowerCase()];
  return fromUnit.trim().toLowerCase() === toUnit.trim().toLowerCase() || Boolean(from && to && from.base === to.base);
}

export default function GoodsReceiving() {
  const { selectedLocation } = useLocationContext();
  const { toast } = useToast();
  const qc = useQueryClient();
  const openedFromAccountActivity = new URLSearchParams(window.location.search).get("from") === "account-activity";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<GRNStatus | null>(null);
  const [viewGRN, setViewGRN] = useState<GRN | null>(null);
  const [viewAccountId, setViewAccountId] = useState("");
  const [editingLines, setEditingLines] = useState(false);
  const [editedLines, setEditedLines] = useState<GRNLine[]>([]);
  const sourceLinkHandled = useRef(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm());
  useEffect(() => {
    setViewAccountId(viewGRN?.accountId ?? "");
  }, [viewGRN?.id, viewGRN?.accountId]);
  useEffect(() => {
    setEditedLines(viewGRN?.lines?.map(line => ({ ...line })) ?? []);
    setEditingLines(false);
  }, [viewGRN?.id]);
  const { data: inventoryItems = [], isLoading: inventoryItemsLoading } = useQuery<any[]>({
    queryKey: ["grn-inventory-items"],
    queryFn: () => api.operations.inventoryAll(),
    enabled: createOpen || Boolean(viewGRN && ["Draft", "Verified"].includes(viewGRN.status)),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: inventoryUnits = [], isLoading: inventoryUnitsLoading } = useQuery<string[]>({
    queryKey: ["inventory-units"],
    queryFn: () => listInventoryUnits(),
    enabled: createOpen,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const {
    data: itemUnitConversions = [],
    isError: itemUnitConversionsError,
    error: itemUnitConversionsErrorDetail,
  } = useQuery<ItemUnitConversion[]>({
    queryKey: ["grn-item-unit-conversions"],
    queryFn: () => api.inventoryItemUnitConversions.list(),
    enabled: createOpen || Boolean(viewGRN && ["Draft", "Verified"].includes(viewGRN.status)),
    staleTime: 0,
  });
  const {
    data: catalogData,
    isLoading: catalogLoading,
    isError: catalogError,
  } = useGetInventoryCatalog({
    query: {
      queryKey: getGetInventoryCatalogQueryKey(),
      enabled: createOpen,
      staleTime: 0,
      refetchOnMount: "always",
      refetchInterval: createOpen ? 20000 : false,
    },
  });
  const catalogItems = catalogData?.items ?? [];
  const inventoryItemOptions = buildInventoryItemOptions(inventoryItems);
  const grnItemOptions = form.poRef
    ? buildInventoryItemOptions(form.lines)
    : buildInventoryItemOptions([...catalogItems, ...form.lines.filter(line => line.item && !catalogItems.some(c => c.item.toLowerCase() === line.item.trim().toLowerCase()))]);
  const unitOptions = uniqueOptions([
    ...inventoryUnits,
    ...inventoryItemOptions.map(option => option.unit),
  ]);
  const unitOptionsForItem = (itemName: string, currentUnit: string, branch: string) => uniqueOptions([
    ...unitOptions,
    ...itemUnitConversions
      .filter(conversion => conversion.isActive &&
        conversion.itemName.trim().toLowerCase() === itemName.trim().toLowerCase() &&
        conversion.branchName.trim().toLowerCase() === branch.trim().toLowerCase())
      .map(conversion => conversion.receivingUnit),
    currentUnit,
  ]);
  const inventoryUnitForItem = (itemName: string, branch: string) =>
    inventoryItems.find(row =>
      String(row.item ?? "").trim().toLowerCase() === itemName.trim().toLowerCase() &&
      String(row.location ?? "").trim().toLowerCase() === branch.trim().toLowerCase(),
    )?.unit
      ?? inventoryItemOptions.find(option => option.item.toLowerCase() === itemName.trim().toLowerCase())?.unit
      ?? "";
  const packageConversionFor = (line: GRNLine, branch: string) => {
    const baseUnit = inventoryUnitForItem(line.item, branch);
    if (!baseUnit || basicUnitConversionExists(line.unit, baseUnit)) return null;
    return itemUnitConversions.find(conversion =>
      conversion.isActive &&
      conversion.branchName.trim().toLowerCase() === branch.trim().toLowerCase() &&
      conversion.itemName.trim().toLowerCase() === line.item.trim().toLowerCase() &&
      conversion.inventoryUnit.trim().toLowerCase() === baseUnit.trim().toLowerCase() &&
      conversion.receivingUnit.trim().toLowerCase() === line.unit.trim().toLowerCase(),
    ) ?? null;
  };
  const packageConversionIssue = (lines: GRNLine[], branch: string) => {
    for (const line of lines) {
      if (!line.item.trim() || Number(line.receivedQty) <= 0) continue;
      const baseUnit = inventoryUnitForItem(line.item, branch);
      if (!baseUnit || basicUnitConversionExists(line.unit, baseUnit) || line.stockUnitConversion) continue;
      const conversion = packageConversionFor(line, branch);
      if (!conversion) {
        if (itemUnitConversionsError) {
          return (itemUnitConversionsErrorDetail as Error)?.message ?? "Package conversion settings could not be checked. Do not post this receipt until they are available.";
        }
        return `No receipt-unit factor is configured for ${line.item} at ${branch}: 1 ${line.unit} must be defined in ${baseUnit}. Set it beside the stock unit in Inventory Management → Edit Item before posting.`;
      }
    }
    return null;
  };
  const packageConversionDescription = (line: GRNLine, branch: string) => {
    const baseUnit = inventoryUnitForItem(line.item, branch);
    if (!line.item.trim() || !line.unit.trim() || !baseUnit || basicUnitConversionExists(line.unit, baseUnit)) return null;
    if (line.stockUnitConversion &&
        line.stockUnitConversion.sourceUnit.trim().toLowerCase() === line.unit.trim().toLowerCase() &&
        line.stockUnitConversion.inventoryUnit.trim().toLowerCase() === baseUnit.trim().toLowerCase()) {
      return { text: `Saved receipt factor: 1 ${line.unit} = ${line.stockUnitConversion.factor} ${baseUnit}`, missing: false, factor: Number(line.stockUnitConversion.factor), inventoryUnit: baseUnit };
    }
    const conversion = packageConversionFor(line, branch);
    return conversion
      ? { text: `1 ${line.unit} = ${conversion.factor} ${baseUnit}`, missing: false, factor: Number(conversion.factor), inventoryUnit: baseUnit }
      : { text: `No package size configured for ${line.item} (${line.unit} → ${baseUnit}).`, missing: true, factor: 0, inventoryUnit: baseUnit };
  };
  const packageConversionPostingPreview = (line: GRNLine, conversion: ReturnType<typeof packageConversionDescription>) => {
    if (!conversion || conversion.missing || !conversion.factor || Number(line.receivedQty) <= 0) return null;
    const stockQuantity = Number(line.receivedQty) * conversion.factor;
    const stockUnitCost = Number(line.unitCost) / conversion.factor;
    const formattedQuantity = stockQuantity.toLocaleString(undefined, { maximumFractionDigits: 3 });
    return `Inventory posting: ${formattedQuantity} ${conversion.inventoryUnit} at ${fmtBHD(stockUnitCost)} per ${conversion.inventoryUnit}. Goods value stays ${fmtBHD(Number(line.receivedQty) * Number(line.unitCost))}.`;
  };

  const { data: allGrns = [], isLoading } = useQuery<GRN[]>({
    queryKey: ["goodsReceiving"],
    queryFn: () => api.goodsReceiving.list(),
    refetchOnMount: "always", refetchInterval: 20000,
  });
  const grns = allGrns.filter(grn => selectedLocation === "all" || grn.branch === selectedLocation);
  useEffect(() => {
    if (sourceLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("grnId");
    const requestedNo = params.get("grnNo");
    if (!requestedId && !requestedNo) {
      sourceLinkHandled.current = true;
      return;
    }
    if (isLoading) return;
    sourceLinkHandled.current = true;
    const requestedGRN = grns.find(grn =>
      (requestedId && String(grn.id) === requestedId) ||
      (requestedNo && String(grn.no) === requestedNo),
    );
    if (requestedGRN) setViewGRN(requestedGRN);
    else {
      setSearch(requestedNo || requestedId || "");
      toast({
        title: "GRN not found",
        description: "The linked receipt is unavailable in your current branch or access scope.",
        variant: "destructive",
      });
    }
  }, [grns, isLoading, toast]);

  const { data: vendors = [], isLoading: vendorsLoading, isError: vendorsError } = useQuery<any[]>({
    queryKey: ["vendors"],
    queryFn: api.vendors.list,
    enabled: createOpen,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: createOpen ? 15000 : false,
  });
  const approvedVendors = vendors.filter(vendor => vendor.status === "Active");
  const selectedVendorApproved = approvedVendors.some(vendor => vendor.name === form.vendor);
  const {
    data: branches = [],
    isLoading: branchesLoading,
    isError: branchesError,
  } = useQuery<string[]>({
    queryKey: ["branches"],
    queryFn: () => api.config.branches(),
  });
  const grnBranchOptions = RESTAURANT_BRANCH_OPTIONS;
  const { data: accountOptions = [] } = useQuery<AccountOption[]>({
    queryKey: ["grn-account-options"],
    queryFn: () => api.goodsReceiving.accountOptions(),
  });
  const accountOptionsBranch = createOpen && form.branch
    ? form.branch
    : viewGRN?.status === "Verified" && viewGRN.grniFlow ? viewGRN.branch : "";
  const {
    data: branchAccountOptionsData = [],
    isLoading: branchAccountOptionsLoading,
    isError: branchAccountOptionsError,
  } = useQuery<AccountOption[]>({
    queryKey: ["grn-account-options", accountOptionsBranch],
    queryFn: () => api.goodsReceiving.accountOptions(accountOptionsBranch),
    enabled: Boolean(accountOptionsBranch),
  });
  const accountById = new Map(accountOptions.map(account => [account.id, account]));
  const branchAccountOptions = form.branch ? eligibleReceiptAccounts(branchAccountOptionsData, form.branch) : [];
  const viewAccountOptions = viewGRN?.branch ? eligibleReceiptAccounts(branchAccountOptionsData, viewGRN.branch) : [];

  const { data: purchaseOrders = [] } = useQuery<any[]>({
    queryKey: ["purchase-orders"],
    queryFn: api.purchaseOrders.list,
  });
  const { data: taxSettings, isLoading: taxLoading, isError: taxError } = useQuery({
    queryKey: ["tax-settings"],
    queryFn: api.settings.tax,
    enabled: createOpen,
    staleTime: 60_000,
  });
  const vatRegistered = taxSettings?.vat?.vatRegistered === true;
  const configuredVatRate = Number(taxSettings?.vat?.vatRate);
  const defaultVatRate = vatRegistered && Number.isFinite(configuredVatRate) && configuredVatRate >= 0
    ? configuredVatRate
    : 0;
  const selectedVatRate = form.vatRate === "" ? defaultVatRate : Number(form.vatRate);
  const vatRateOptions = [...new Set([0, 5, 10, defaultVatRate, selectedVatRate])].sort((a, b) => a - b);

  const createMutation = useMutation({
    mutationFn: (data: any) => api.goodsReceiving.create(data),
    onSuccess: (saved) => {
      qc.invalidateQueries();
      setCreateOpen(false);
      setForm(emptyForm());
      toast({
        title: saved.status === "Posted" ? "GRN created and posted" : "GRN Created",
        description: saved.status === "Posted"
          ? `${saved.no} updated inventory and posted its GRNI journal.`
          : `${saved.no} saved as Draft.`,
      });
    },
    onError: (error: Error) => {
      toast({ title: "GRN not saved or posted", description: error.message, variant: "destructive" });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.goodsReceiving.updateStatus(id, status),
    onSuccess: (updated) => {
      qc.invalidateQueries();
      setViewGRN(prev => prev ? { ...prev, ...updated,
        financeStatus: updated.financePosting?.status ?? prev.financeStatus,
        financeReason: updated.financePosting?.reason ?? prev.financeReason,
      } : prev);
      const needsInventoryReview = updated.inventoryStatus === "NeedsReview";
      const needsFinanceReview = updated.financePosting?.status === "NeedsReview";
      toast({
        title: needsInventoryReview ? "GRN posted — inventory needs review" : needsFinanceReview ? "GRN posted — finance review needed" : "Status Updated",
        description: updated.inventoryReason ?? updated.financePosting?.reason ?? `GRN is now ${updated.status}.`,
      });
    },
    onError: (error: Error) => toast({ title: "Status not changed", description: error.message, variant: "destructive" }),
  });

  const receiptAccountMutation = useMutation({
    mutationFn: ({ id, accountId }: { id: string; accountId: string }) => api.goodsReceiving.updateAccount(id, accountId),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["goodsReceiving"] });
      setViewGRN(prev => prev && String(prev.id) === String(updated.id) ? { ...prev, ...updated } : prev);
      toast({
        title: "Receipt account saved",
        description: "No stock or finance was posted. Post the GRN separately when ready.",
      });
    },
    onError: (error: Error) => toast({ title: "Receipt account not saved", description: error.message, variant: "destructive" }),
  });

  const receiptLinesMutation = useMutation({
    mutationFn: ({ id, lines }: { id: string; lines: GRNLine[] }) => api.goodsReceiving.updateLines(id, lines),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["goodsReceiving"] });
      setViewGRN(prev => prev && String(prev.id) === String(updated.id) ? { ...prev, ...updated } : prev);
      setEditedLines(Array.isArray(updated.lines) ? updated.lines.map((line: GRNLine) => ({ ...line })) : []);
      setEditingLines(false);
      toast({
        title: "Receipt lines saved",
        description: updated.status === "Draft"
          ? "This GRN is now Draft. Verify it again before posting."
          : "The unposted GRN was updated.",
      });
    },
    onError: (error: Error) => toast({ title: "Receipt lines not saved", description: error.message, variant: "destructive" }),
  });

  const inventoryRetryMutation = useMutation({
    mutationFn: (id: string) => api.goodsReceiving.retryInventory(id),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["goodsReceiving"] });
      setViewGRN(prev => prev ? { ...prev, ...updated } : prev);
      toast({ title: "Inventory updated", description: "The GRN stock movement was applied without reposting finance." });
    },
    onError: (error: Error) => toast({ title: "Inventory was not updated", description: error.message, variant: "destructive" }),
  });

  const filtered = grns.filter(g => {
    const q = search.toLowerCase();
    return (g.no.toLowerCase().includes(q) || g.vendor.toLowerCase().includes(q) || g.poRef.toLowerCase().includes(q))
      && (!statusFilter || g.status === statusFilter)
      && (selectedLocation === "all" || g.branch === selectedLocation);
  });

  const grnTotal = (g: GRN) => g.lines.reduce((s, l) => s + Math.round(Number(l.receivedQty) * Number(l.unitCost) * 1000), 0) / 1000;
  const grnPostingIssue = (g: GRN) => {
    if (g.grniFlow && !g.accountId) return "Select a receipt account before posting this GRN.";
    const lines = Array.isArray(g.lines) ? g.lines : [];
    if (lines.some(line => !Number.isFinite(Number(line.receivedQty)) || Number(line.receivedQty) < 0 ||
        !Number.isFinite(Number(line.unitCost)) || Number(line.unitCost) < 0)) {
      return "Each line needs a valid, non-negative received quantity and unit cost.";
    }
    if (lines.some(line => Number(line.receivedQty) > 0 && Number(line.unitCost) <= 0)) {
      return "Enter a positive unit cost for every item with a received quantity.";
    }
    if (grnTotal(g) <= 0) return "Enter a positive received quantity and unit cost before posting this receipt.";
    return null;
  };
  const canEditLines = Boolean(
    viewGRN?.grniFlow &&
    ["Draft", "Verified"].includes(viewGRN.status) &&
    !viewGRN.financeStatus &&
    (!viewGRN.inventoryStatus || viewGRN.inventoryStatus === "NotPosted"),
  );
  const grnVatRate = (g: GRN) => {
    if (!g.lines.length || g.lines.some(line => line.vatRate === undefined || line.vatRate === null)) return null;
    const rates = [...new Set(g.lines.map(line => Number(line.vatRate)))];
    return rates.length === 1 && Number.isFinite(rates[0]) ? rates[0] : null;
  };
  const grnVatAmount = (g: GRN) => {
    const rate = grnVatRate(g);
    return rate === null ? null : Math.round((grnTotal(g) * rate / 100 + Number.EPSILON) * 1000) / 1000;
  };
  const formNetValue = form.lines.reduce((sum, line) => sum + Math.round(Number(line.receivedQty) * Number(line.unitCost) * 1000), 0) / 1000;
  const formVatAmount = Math.round((formNetValue * selectedVatRate / 100 + Number.EPSILON) * 1000) / 1000;
  const createPostingIssue = grnPostingIssue({ accountId: form.accountId, grniFlow: true, lines: form.lines } as GRN)
    ?? packageConversionIssue(form.lines, form.branch);
  const viewPostingIssue = viewGRN
    ? grnPostingIssue({ ...viewGRN, lines: editingLines ? editedLines : viewGRN.lines }) ?? packageConversionIssue(editingLines ? editedLines : viewGRN.lines, viewGRN.branch)
    : null;

  const addLine = () => setForm(p => ({ ...p, lines: [...p.lines, emptyLine()] }));
  const removeLine = (i: number) => setForm(p => ({ ...p, lines: p.lines.filter((_, idx) => idx !== i) }));
  const updateLine = (i: number, f: Partial<GRNLine>) => setForm(p => ({ ...p, lines: p.lines.map((l, idx) => idx === i ? { ...l, ...f } : l) }));
  const updateEditedLine = (i: number, f: Partial<GRNLine>) =>
    setEditedLines(previous => previous.map((line, index) => index === i ? { ...line, ...f } : line));
  const saveEditedLines = () => {
    if (!viewGRN) return;
    if (editedLines.some(line => !line.item.trim() || !Number.isFinite(Number(line.receivedQty)) || Number(line.receivedQty) < 0 ||
        !Number.isFinite(Number(line.unitCost)) || Number(line.unitCost) < 0)) {
      toast({ title: "Check receipt lines", description: "Enter an item, a non-negative received quantity, and a non-negative unit cost for every line.", variant: "destructive" });
      return;
    }
    receiptLinesMutation.mutate({ id: viewGRN.id, lines: editedLines });
  };
  const selectInventoryItem = (lineIndex: number, itemName: string) => {
    if (form.poRef) return;
    const catalogMatch = catalogItems.find(option => option.item === itemName);
    const selected = catalogMatch
      ? { item: catalogMatch.item, unit: catalogMatch.unit }
      : inventoryItemOptions.find(option => option.item === itemName);
    const branchUnit = inventoryItems.find(row =>
      String(row.item ?? "").trim().toLowerCase() === itemName.trim().toLowerCase() &&
      String(row.location ?? "").trim().toLowerCase() === form.branch.trim().toLowerCase(),
    )?.unit;
    updateLine(lineIndex, {
      catalogItemId: catalogMatch?.id ?? undefined,
      stockUnitConversion: undefined,
      item: selected?.item ?? itemName,
      ...(branchUnit || selected?.unit ? { unit: branchUnit || selected?.unit } : {}),
    });
  };

  const handleCreate = () => {
    if (!form.accountId) {
      toast({ title: "Receipt account required", description: "Select an active receipt account assigned to this branch before creating the GRN.", variant: "destructive" }); return;
    }
    if (taxLoading || taxError || !taxSettings?.vat) {
      toast({ title: "VAT settings unavailable", description: "Load saved VAT settings before creating a GRN.", variant: "destructive" }); return;
    }
    if (vendorsLoading || vendorsError || !selectedVendorApproved) {
      toast({ title: "Validation Error", description: "Choose an approved, active supplier before creating a GRN.", variant: "destructive" }); return;
    }
    if (!(RESTAURANT_BRANCH_OPTIONS as readonly string[]).includes(form.branch)) {
      toast({ title: "Branch required", description: form.poRef ? "The selected PO has no receiving branch. Assign one on the PO first." : "Choose the outlet receiving this delivery.", variant: "destructive" }); return;
    }
    if (!form.poRef && catalogError) {
      toast({ title: "Catalog unavailable", description: "Load the shared inventory catalog before creating a direct GRN.", variant: "destructive" }); return;
    }
    if (!form.vendor || form.lines.some(l => !l.item)) {
      toast({ title: "Validation Error", description: "Vendor and all line items are required.", variant: "destructive" }); return;
    }
    createMutation.mutate({
      vendor: form.vendor,
      branch: form.branch,
      accountId: form.accountId,
      poRef: form.poRef,
      date: form.date || undefined,
      remarks: form.remarks,
      vatRate: selectedVatRate,
      lines: form.lines.map(({ catalogItemId, ...line }) => (catalogItemId ? { ...line, catalogItemId } : line)),
      postImmediately: false,
    });
  };

  // KPIs
  const kpis = [
    { label: "Total GRNs",  value: grns.length,                                          sub: "All time" },
    { label: "Posted",      value: grns.filter(g => g.status === "Posted").length,        sub: "Inventory updated" },
    { label: "Pending",     value: grns.filter(g => g.status !== "Posted").length,        sub: "Draft + Verified" },
    { label: "Total Value", value: fmtBHD(grns.filter(g => g.status !== "Draft").reduce((s, g) => s + grnTotal(g), 0)), sub: "Goods value before VAT" },
  ];

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">

      {/* Header */}
      {openedFromAccountActivity && (
        <nav
          aria-label="Navigation path"
          data-testid="account-activity-breadcrumb"
          className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
        >
          <span>Accounts &amp; Finance</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span aria-current="page" className="text-foreground">Goods Receipt Note</span>
        </nav>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Goods Receipt Note</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Record incoming goods and reconcile with purchase orders</p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search GRNs…" className="pl-9 rounded-xl" />
          </div>
          <Button onClick={() => setCreateOpen(true)} className="rounded-xl gap-2 shrink-0"><Plus className="w-4 h-4" /> New GRN</Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map(k => (
          <Card key={k.label} className="rounded-2xl border-border/50 p-5 shadow-sm">
            <p className="text-sm text-muted-foreground font-medium">{k.label}</p>
            <p className="text-2xl font-bold mt-1">{k.value}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{k.sub}</p>
          </Card>
        ))}
      </div>

      {/* Status pills */}
      <div className="flex flex-wrap gap-2">
        {([null, "Draft", "Verified", "Posted"] as (GRNStatus | null)[]).map(s => (
          <button key={s ?? "all"} onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${statusFilter === s ? "bg-primary/10 border-primary text-primary" : "border-border hover:bg-muted"}`}>
            {s ?? "All"} ({s ? grns.filter(g => g.status === s).length : grns.length})
          </button>
        ))}
      </div>

      {/* Table */}
      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1fr_1fr_1.5fr_1fr_1fr_1fr] gap-4 px-6 py-3 bg-muted/40 border-b border-border text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
          <span>GRN No</span><span>PO Ref</span><span>Vendor</span><span>Branch</span><span>Date</span><span className="text-right">Total / Status</span>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">Loading GRNs…</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <Package className="w-12 h-12 opacity-20" /><p className="text-sm">No GRNs found.</p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filtered.map(g => (
              <div key={g.id} onClick={() => setViewGRN(g)}
                className="grid md:grid-cols-[1fr_1fr_1.5fr_1fr_1fr_1fr] gap-4 px-4 md:px-6 py-4 items-center hover:bg-muted/20 transition-colors cursor-pointer">
                <span className="font-semibold text-primary text-sm">{g.no}</span>
                <span className="text-sm text-muted-foreground">{g.poRef || "—"}</span>
                <span className="text-sm font-medium hidden md:block">{g.vendor}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{g.branch}</span>
                <span className="text-sm text-muted-foreground hidden md:block">{fmtDate(g.date)}</span>
                <div className="flex items-center gap-2 justify-end">
                  <span className="text-sm font-bold hidden md:block">{fmtBHD(grnTotal(g))}</span>
                  <Badge variant="outline" className={`text-xs border ${STATUS_COLORS[g.status]}`}>{g.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* View Dialog */}
      <Dialog open={!!viewGRN} onOpenChange={v => !v && setViewGRN(null)}>
        <DialogContent className="sm:max-w-[640px] rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            {openedFromAccountActivity && (
              <nav
                aria-label="Navigation path"
                data-testid="account-activity-grn-breadcrumb"
                className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
              >
                <span>Accounts &amp; Finance</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span aria-current="page" className="text-foreground">Goods Receipt Note</span>
              </nav>
            )}
            <DialogTitle>{viewGRN?.no}</DialogTitle>
            <DialogDescription>PO Ref: {viewGRN?.poRef || "—"} · {viewGRN?.vendor} · {fmtDate(viewGRN?.date ?? "")}</DialogDescription>
          </DialogHeader>
          {viewGRN && (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3">
                <Badge variant="outline" className={`border ${STATUS_COLORS[viewGRN.status]}`}>{viewGRN.status}</Badge>
                <span className="text-sm text-muted-foreground">{viewGRN.branch}</span>
                <span className="text-sm text-muted-foreground">
                  Account: {viewGRN.accountId
                    ? accountById.get(viewGRN.accountId)?.name ?? "Account not found in chart"
                    : "Not selected"}
                </span>
                {viewGRN.remarks && <span className="text-sm text-muted-foreground italic border-l-2 border-primary/30 pl-3">"{viewGRN.remarks}"</span>}
              </div>

              {viewGRN.status === "Verified" && viewGRN.grniFlow && (
                <div className="rounded-xl border border-border/50 bg-muted/20 px-4 py-3 space-y-2">
                  <Label htmlFor="grn-view-account">Receipt account</Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <SearchableSelect
                      value={viewAccountId || NO_ACCOUNT_OPTION}
                      onValueChange={value => setViewAccountId(value === NO_ACCOUNT_OPTION ? "" : value)}
                      disabled={branchAccountOptionsLoading || branchAccountOptionsError || viewAccountOptions.length === 0 || receiptAccountMutation.isPending}
                      id="grn-view-account"
                      aria-label="Receipt account"
                      data-testid="input-grn-view-account"
                      options={[
                        { value: NO_ACCOUNT_OPTION, label: "Select receipt account" },
                        ...viewAccountOptions.map(account => ({
                          value: String(account.id),
                          label: `${account.code} — ${account.name}`,
                          searchText: `${account.code} ${account.name}`,
                        })),
                      ]}
                      placeholder={branchAccountOptionsLoading ? "Loading accounts…" : "Select receipt account"}
                      searchPlaceholder="Search account code or name…"
                      className="h-10 rounded-xl text-left"
                    />
                    <Button
                      size="sm"
                      className="rounded-xl shrink-0"
                      data-testid="button-save-grn-account"
                      disabled={!viewAccountId || viewAccountId === viewGRN.accountId || receiptAccountMutation.isPending}
                      onClick={() => receiptAccountMutation.mutate({ id: viewGRN.id, accountId: viewAccountId })}>
                      {receiptAccountMutation.isPending ? "Saving…" : "Save account"}
                    </Button>
                  </div>
                  {branchAccountOptionsError && <p role="alert" className="text-xs text-destructive">Could not load branch accounts. Refresh and try again.</p>}
                  {!branchAccountOptionsLoading && !branchAccountOptionsError && viewAccountOptions.length === 0 && (
                    <p role="alert" className="text-xs text-destructive">No active posting accounts are available to {viewGRN.branch}. Configure a branch-compatible asset, cost, or expense account first.</p>
                  )}
                  <p className="text-xs text-muted-foreground">Saving only assigns the account to this Verified GRN. It does not post stock or finance; use Post to Inventory after saving.</p>
                </div>
              )}

              {/* Lines table */}
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="flex items-center justify-between px-4 pt-3">
                  <p className="text-xs font-semibold text-muted-foreground">Receipt lines</p>
                  {canEditLines && (
                    editingLines ? (
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" className="rounded-lg h-8"
                          onClick={() => {
                            setEditedLines(viewGRN.lines.map(line => ({ ...line })));
                            setEditingLines(false);
                          }}>
                          Cancel
                        </Button>
                        <Button size="sm" className="rounded-lg h-8"
                          onClick={saveEditedLines}
                          disabled={receiptLinesMutation.isPending}>
                          {receiptLinesMutation.isPending ? "Saving…" : "Save changes"}
                        </Button>
                      </div>
                    ) : (
                      <Button size="sm" variant="outline" className="rounded-lg h-8"
                        onClick={() => {
                          setEditedLines(viewGRN.lines.map(line => ({ ...line })));
                          setEditingLines(true);
                        }}>
                        Edit receipt
                      </Button>
                    )
                  )}
                </div>
                <div className={`grid ${editingLines ? "grid-cols-[2fr_0.8fr_1fr_0.8fr_1.2fr_1.2fr]" : "grid-cols-[2.5fr_1fr_1fr_1fr_1fr]"} gap-2 px-4 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground`}>
                  <span>Item</span><span className="text-center">Ordered</span><span className="text-center">Received</span><span className="text-center">Unit</span>
                  {editingLines && <span className="text-right">Unit Cost</span>}
                  <span className="text-right">Amount</span>
                </div>
                {viewGRN.lines.map((l, i) => {
                  const line = editingLines ? editedLines[i] ?? l : l;
                  const conversion = packageConversionDescription(line, viewGRN.branch);
                  return (
                  <div key={i} className={`grid ${editingLines ? "grid-cols-[2fr_0.8fr_1fr_0.8fr_1.2fr_1.2fr]" : "grid-cols-[2.5fr_1fr_1fr_1fr_1fr]"} gap-2 px-4 py-2.5 border-t border-border/50 text-sm items-center`}>
                    <span className="font-medium">{l.item}</span>
                    <span className="text-center text-muted-foreground">{Number(l.orderedQty)}</span>
                    {editingLines ? (
                      <Input
                        aria-label={`Received quantity for item ${i + 1}`}
                        type="number" min="0" step="0.001"
                        value={line.receivedQty}
                        onChange={event => updateEditedLine(i, { receivedQty: Number(event.target.value) })}
                        className="h-8 rounded-md px-2 text-center"
                      />
                    ) : (
                      <span className={`text-center font-semibold ${Number(l.receivedQty) < Number(l.orderedQty) ? "text-amber-600" : "text-emerald-600"}`}>{Number(l.receivedQty)}</span>
                    )}
                    <span className="text-center text-muted-foreground">{l.unit}</span>
                    {editingLines && (
                      <Input
                        aria-label={`Unit cost for item ${i + 1}`}
                        type="number" min="0" step="0.001"
                        value={line.unitCost}
                        onChange={event => updateEditedLine(i, { unitCost: Number(event.target.value) })}
                        className="h-8 rounded-md px-2 text-right"
                      />
                    )}
                    <span className="text-right font-semibold">{fmtBHD(Number(line.receivedQty) * Number(line.unitCost))}</span>
                    {conversion && (
                      <p className={`col-span-full text-xs ${conversion.missing ? "text-amber-700" : "text-muted-foreground"}`}>
                        {conversion.text}
                        {packageConversionPostingPreview(line, conversion) && (
                          <span className="block mt-0.5">{packageConversionPostingPreview(line, conversion)}</span>
                        )}
                      </p>
                    )}
                  </div>
                );})}
                <div className={`grid ${editingLines ? "grid-cols-[2fr_0.8fr_1fr_0.8fr_1.2fr_1.2fr]" : "grid-cols-[2.5fr_1fr_1fr_1fr_1fr]"} gap-2 px-4 py-3 bg-muted/30 border-t-2 border-border text-sm font-bold`}>
                  <span className={editingLines ? "col-span-5" : "col-span-4"}>Goods Received (before VAT)</span>
                  <span className="text-right text-primary">{fmtBHD((editingLines ? editedLines : viewGRN.lines).reduce((sum, line) => sum + Number(line.receivedQty) * Number(line.unitCost), 0))}</span>
                </div>
              </Card>
              {editingLines && viewGRN.status === "Verified" && (
                <p className="text-xs text-amber-800 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">
                  Saving edits returns this GRN to Draft. Verify it again before posting.
                </p>
              )}
              <div className="rounded-xl border border-border/50 bg-muted/20 px-4 py-3 text-sm space-y-1">
                {grnVatRate(viewGRN) !== null && grnVatAmount(viewGRN) !== null ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Estimated VAT ({grnVatRate(viewGRN)}%) — not posted</span>
                      <span>{fmtBHD(grnVatAmount(viewGRN)!)}</span>
                    </div>
                    <div className="flex justify-between font-semibold">
                      <span>Estimated total including VAT</span>
                      <span>{fmtBHD(grnTotal(viewGRN) + grnVatAmount(viewGRN)!)}</span>
                    </div>
                  </>
                ) : (
                  <p className="text-muted-foreground">No VAT estimate was saved for this receipt.</p>
                )}
                <p className="text-xs text-muted-foreground">This is an estimate only. The supplier invoice records the actual Input VAT in Accounts &amp; Finance.</p>
              </div>

              {/* Accounting entry */}
              <div className="bg-muted/30 rounded-xl p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground text-sm mb-2">Planned accounting entry — new GRNI flow</p>
                <p>{viewGRN.grniFlow ? `Finance: ${viewGRN.financeStatus ?? "Not posted"}` : "Legacy GRN: no automatic finance backfill."}</p>
                {viewGRN.financeReason && <p className="text-amber-700">{viewGRN.financeReason}</p>}
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 font-bold uppercase tracking-wider text-[10px]"><span>Account</span><span className="text-right">Dr</span><span className="text-right">Cr</span></div>
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2"><span>{accountById.get(viewGRN.accountId ?? "")?.name ?? "Selected receipt account (required)"}</span><span className="text-right">{fmtBHD(grnTotal(viewGRN))}</span><span className="text-right">—</span></div>
                <div className="grid grid-cols-[2fr_1fr_1fr] gap-2"><span>GRNI clearing liability</span><span className="text-right">—</span><span className="text-right">{fmtBHD(grnTotal(viewGRN))}</span></div>
                <p>GRN posts only the goods value before VAT. The VAT estimate is not posted; the supplier invoice records actual Input VAT once. Draft/Verified does not change balances. Posting requires active posting accounts available to this branch and a GRNI mapping in Chart of Accounts. Missing details appear in Finance Review, not as a ledger posting.</p>
              </div>

              {/* Status actions */}
              <div className="flex gap-2 pt-1 flex-wrap">
                {viewGRN.status === "Draft" && (
                  <Button size="sm" variant="outline" className="rounded-xl border-blue-300 text-blue-700 gap-1.5"
                    onClick={() => statusMutation.mutate({ id: viewGRN.id, status: "Verified" })}
                    disabled={statusMutation.isPending}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verify GRN
                  </Button>
                )}
                {viewGRN.status === "Verified" && (
                  <Button size="sm" className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                    onClick={() => statusMutation.mutate({ id: viewGRN.id, status: "Posted" })}
                    disabled={statusMutation.isPending || Boolean(viewPostingIssue)}>
                    <FileCheck className="w-3.5 h-3.5" /> Post to Inventory
                  </Button>
                )}
                {viewGRN.status === "Posted" && viewGRN.inventoryStatus === "Posted" && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <FileCheck className="w-3.5 h-3.5 text-emerald-600" /> Posted — inventory has been updated.
                  </p>
                )}
                {viewGRN.status === "Posted" && viewGRN.grniFlow && viewGRN.inventoryStatus !== "Posted" && (
                  <div className="w-full rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    <p role="alert">
                      Inventory movement needs review{viewGRN.inventoryReason ? `: ${viewGRN.inventoryReason}` : "."}
                    </p>
                    <Button size="sm" variant="outline" className="mt-2 border-amber-400"
                      onClick={() => inventoryRetryMutation.mutate(viewGRN.id)}
                      disabled={inventoryRetryMutation.isPending}>
                      {inventoryRetryMutation.isPending ? "Retrying…" : "Retry Inventory Update"}
                    </Button>
                  </div>
                )}
                {viewGRN.status === "Posted" && !viewGRN.grniFlow && (
                  <p className="text-xs text-muted-foreground">
                    This legacy GRN has no automatic inventory posting; it was not backfilled.
                  </p>
                )}
              </div>
              {["Draft", "Verified"].includes(viewGRN.status) && viewPostingIssue && (
                <p role="alert" className="text-sm text-destructive">
                  {viewPostingIssue} Posting is blocked. {canEditLines ? "Choose Edit receipt to correct the receipt details, or configure its package size in Inventory Management." : "Configure the package size in Inventory Management before posting."}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewGRN(null)} className="rounded-xl">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[700px] rounded-2xl max-h-[90vh] overflow-y-auto p-0 gap-0">
          <div className="p-6 pb-4 border-b border-border/50 sticky top-0 bg-background/95 backdrop-blur z-10">
            <DialogHeader>
              <DialogTitle>New Goods Receipt Note</DialogTitle>
              <DialogDescription>Record goods received against a purchase order.</DialogDescription>
            </DialogHeader>
          </div>
          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="grn-po-reference">PO Reference</Label>
                {purchaseOrders.length > 0 ? (
                  <SearchableSelect id="grn-po-reference" value={form.poRef} onValueChange={value => {
                    const po = purchaseOrders.find((order: any) => order.poNumber === value);
                    const sourceLines = Array.isArray(po?.lines) ? po.lines : Array.isArray(po?.items) ? po.items : [];
                    const poLines: GRNLine[] = sourceLines.map((line: any) => {
                      const orderedQty = Number(line.qty ?? line.quantity ?? line.orderedQty ?? 0);
                      const unitCost = Number(line.unitPrice ?? line.unitCost ?? 0);
                      const catalogItemId = line.catalogId ?? line.catalog_id ?? line.catalogItemId;
                      return {
                        ...(catalogItemId ? { catalogItemId: String(catalogItemId) } : {}),
                        item: String(line.item ?? line.description ?? "").trim(),
                        orderedQty: Number.isFinite(orderedQty) ? orderedQty : 0,
                        receivedQty: 0,
                        unit: String(line.unit ?? "kg"),
                        unitCost: Number.isFinite(unitCost) ? unitCost : 0,
                      };
                    }).filter((line: GRNLine) => line.item);
                    setForm(p => ({
                      ...p,
                      poRef: value,
                      vendor: String(po?.vendorName ?? po?.vendor ?? ""),
                      branch: po ? String(po.branch ?? "") : "",
                      accountId: po ? "" : p.accountId,
                      vatRate: po?.vatRate == null ? "" : String(po.vatRate),
                      lines: poLines.length ? poLines : [emptyLine()],
                    }));
                  }}
                    options={[
                      { value: "", label: "— None / Direct —" },
                      ...purchaseOrders.map((po: any) => ({
                        value: String(po.poNumber),
                        label: `${po.poNumber} — ${po.vendorName}`,
                        searchText: `${po.poNumber} ${po.vendorName}`,
                      })),
                    ]}
                    placeholder="— None / Direct —"
                    searchPlaceholder="Search PO number or vendor…"
                    className="h-10 rounded-xl text-left"
                  />
                ) : (
                  <Input id="grn-po-reference" value={form.poRef} onChange={e => setForm(p => ({ ...p, poRef: e.target.value }))} placeholder="PO-2026-XXX" className="rounded-xl" />
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="grn-vendor">Vendor *</Label>
                  <SearchableSelect
                    id="grn-vendor"
                    value={form.vendor}
                    onValueChange={value => setForm(p => ({ ...p, vendor: value }))}
                    disabled={vendorsLoading || vendorsError || approvedVendors.length === 0 || Boolean(form.poRef)}
                    options={[
                      { value: "", label: vendorsLoading ? "Loading suppliers…" : vendorsError ? "Unable to load suppliers" : approvedVendors.length === 0 ? "No approved suppliers available" : "— Select vendor —" },
                      ...(form.vendor && !selectedVendorApproved ? [{ value: form.vendor, label: `${form.vendor} — approval required`, disabled: true }] : []),
                      ...approvedVendors.map((v: any) => ({ value: String(v.name), label: String(v.name), searchText: `${v.name} ${v.code ?? ""}` })),
                    ]}
                    placeholder={vendorsLoading ? "Loading suppliers…" : vendorsError ? "Unable to load suppliers" : approvedVendors.length === 0 ? "No approved suppliers available" : "— Select vendor —"}
                    searchPlaceholder="Search vendors…"
                    className="h-10 rounded-xl text-left"
                    aria-label="Vendor"
                  />
                <p className="text-xs text-muted-foreground">
                  {form.poRef ? "Supplier is taken from the selected PO." : "Only approved, active suppliers can be used for a new GRN."}
                </p>
                {form.poRef && form.vendor && !selectedVendorApproved && !vendorsLoading && !vendorsError && (
                  <p role="alert" className="text-xs text-amber-700">This PO’s supplier must be approved and active before you can create its GRN.</p>
                )}
                {vendorsError && <p role="alert" className="text-xs text-destructive">Could not load suppliers. Close and reopen this form to retry.</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="grn-branch">Branch *</Label>
                <select
                  id="grn-branch"
                  required
                  value={form.branch}
                  disabled={branchesLoading || branchesError || branches.length === 0 || Boolean(form.poRef)}
                   onChange={e => setForm(p => ({ ...p, branch: e.target.value, accountId: "" }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">
                    {branchesLoading ? "Loading branches…" : branchesError ? "Branches unavailable" : branches.length ? "Select branch…" : "No branches available"}
                  </option>
                  {grnBranchOptions.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                </select>
                <p className="text-xs text-muted-foreground" data-testid="text-grn-branch-hint">
                  {form.poRef ? (form.branch ? "Branch is locked to the PO's receiving branch." : "This PO has no receiving branch; assign one before receiving.") : "Direct receipts must name the receiving branch. Saving assigns zero-quantity branch stock; only posting changes quantity."}
                </p>
                {branchesError && (
                  <p role="alert" className="text-xs text-destructive">Could not load branches. Refresh the page and try again.</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="grn-account">Account *</Label>
                <SearchableSelect
                  value={form.accountId || NO_ACCOUNT_OPTION}
                  onValueChange={value => setForm(p => ({ ...p, accountId: value === NO_ACCOUNT_OPTION ? "" : value }))}
                  disabled={!form.branch || branchAccountOptionsLoading || branchAccountOptionsError || branchAccountOptions.length === 0}
                  id="grn-account"
                  aria-label="Receipt account"
                  options={[
                    { value: NO_ACCOUNT_OPTION, label: branchAccountOptionsLoading ? "Loading accounts…" : branchAccountOptionsError ? "Accounts unavailable" : "Select receipt account" },
                    ...branchAccountOptions.map(account => {
                    const flags = [
                      account.status === "Inactive" ? "Inactive" : "",
                      account.isGroupAccount ? "Group" : "",
                    ].filter(Boolean);
                    return {
                      value: String(account.id),
                      label: `${account.code} — ${account.name}${flags.length ? ` (${flags.join(", ")})` : ""}`,
                      searchText: `${account.code} ${account.name}`,
                    };
                  }),
                  ]}
                  placeholder={branchAccountOptionsLoading ? "Loading accounts…" : branchAccountOptionsError ? "Accounts unavailable" : "Select receipt account"}
                  searchPlaceholder="Search account code or name…"
                  className="h-10 rounded-xl text-left"
                />
                {!form.branch && <p className="text-xs text-muted-foreground">Select a branch to load its accounts.</p>}
                {form.branch && !branchAccountOptionsLoading && !branchAccountOptionsError && branchAccountOptions.length === 0 && (
                  <p className="text-xs text-muted-foreground">No active posting accounts are available to this branch.</p>
                )}
                {branchAccountOptionsError && (
                  <p role="alert" className="text-xs text-destructive">Could not load chart accounts.</p>
                )}
                <p className="text-xs text-muted-foreground">For new GRNs, posting debits this asset/cost/expense account and credits the configured GRNI liability. The invoice later clears GRNI.</p>
                {form.accountId && accountById.get(form.accountId)?.branch && form.branch &&
                  ![form.branch, "All Branches"].includes(accountById.get(form.accountId)!.branch!) &&
                  <p role="alert" className="text-xs text-amber-700">This account is not available to {form.branch}. Use a branch-matching or explicitly shared account; otherwise the finance entry will need review.</p>}
              </div>
              <div className="space-y-2">
                <Label>Receiving Date</Label>
                <Input type="date" value={form.date} onChange={e => setForm(p => ({ ...p, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="grn-vat-rate">VAT Rate (estimate)</Label>
                <select
                  id="grn-vat-rate"
                  value={String(selectedVatRate)}
                  disabled={taxLoading || taxError || !vatRegistered}
                  onChange={e => setForm(p => ({ ...p, vatRate: e.target.value }))}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  {vatRateOptions.map(rate => <option key={rate} value={rate}>{rate}%</option>)}
                </select>
                {taxError ? (
                  <p role="alert" className="text-xs text-destructive">Could not load VAT settings.</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {vatRegistered
                      ? "Estimate only; it will not change inventory value or the GRNI posting. The invoice records actual VAT."
                      : "VAT is not enabled in tax settings, so the estimate is 0%."}
                  </p>
                )}
              </div>
              <div className="col-span-2 space-y-2">
                <Label>Remarks</Label>
                <Input value={form.remarks} onChange={e => setForm(p => ({ ...p, remarks: e.target.value }))} placeholder="Any discrepancies or notes…" className="rounded-xl" />
              </div>
            </div>

            {/* Line items */}
            <div className="space-y-3 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between">
                <Label className="text-base font-bold">Line Items</Label>
                <Button variant="outline" size="sm" onClick={addLine} disabled={Boolean(form.poRef)} className="rounded-lg text-xs h-7 gap-1"><Plus className="w-3 h-3" /> Add Line</Button>
              </div>
                {form.poRef && <p className="text-xs text-muted-foreground">Items, ordered quantities, units, and unit costs are copied from the PO and locked. Only the actual quantity received is editable; it starts at zero to avoid recording unconfirmed stock.</p>}
              <Card className="rounded-xl overflow-hidden border-border/50">
                <div className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1.5fr_auto] gap-2 px-3 py-2 bg-muted/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Item</span><span>Ordered</span><span>Received</span><span>Unit</span><span>Unit Cost</span><span></span>
                </div>
                {form.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[2.5fr_1fr_1fr_1fr_1.5fr_auto] gap-2 px-3 py-2 border-t border-border/50 items-center">
                    <SearchableSelect
                      aria-label={`Item ${i + 1}`}
                      value={l.item}
                      onValueChange={value => selectInventoryItem(i, value)}
                      disabled={Boolean(form.poRef)}
                      data-testid={`select-grn-item-${i}`}
                      options={[
                        { value: "", label: catalogLoading ? "Loading catalog…" : catalogError ? "Catalog unavailable" : "Select item", disabled: true },
                        ...grnItemOptions.map(option => ({ value: option.item, label: option.item, searchText: `${option.item} ${option.unit}` })),
                      ]}
                      placeholder={catalogLoading ? "Loading catalog…" : catalogError ? "Catalog unavailable" : grnItemOptions.length ? "Select item" : "No catalog items found"}
                      searchPlaceholder="Search inventory items…"
                      className="h-8 min-w-0 rounded-lg px-2 text-sm text-left"
                    />
                    <Input type="number" min="0" value={l.orderedQty} onChange={e => updateLine(i, { orderedQty: Number(e.target.value) })} disabled={Boolean(form.poRef)} className="rounded-lg text-sm h-8" />
                    <Input type="number" min="0" value={l.receivedQty} onChange={e => updateLine(i, { receivedQty: Number(e.target.value) })} className="rounded-lg text-sm h-8" />
                    <Select value={l.unit} onValueChange={unit => updateLine(i, { unit })} disabled={Boolean(form.poRef)}>
                      <SelectTrigger disabled={inventoryUnitsLoading || Boolean(form.poRef)} className="rounded-lg text-sm h-8">
                        <SelectValue placeholder="Unit" />
                      </SelectTrigger>
                      <SelectContent>
                        {unitOptionsForItem(l.item, l.unit, form.branch).map(unit => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Input type="number" min="0" step="0.001" value={l.unitCost} onChange={e => updateLine(i, { unitCost: Number(e.target.value) })} disabled={Boolean(form.poRef)} className="rounded-lg text-sm h-8" />
                    <Button variant="ghost" size="icon" onClick={() => removeLine(i)} disabled={form.lines.length === 1 || Boolean(form.poRef)}
                      className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50 rounded-md text-lg">×</Button>
                  </div>
                ))}
              </Card>
              {!form.poRef && catalogError && <p role="alert" className="text-xs text-destructive">The shared inventory catalog could not be loaded. Close and reopen to retry.</p>}
              {!form.poRef && <p className="text-xs text-muted-foreground">If a package unit has no conversion at this branch, save as Draft first to assign branch stock, set the conversion in Inventory Management, then verify and post.</p>}
              {form.lines.map((line, index) => {
                const conversion = packageConversionDescription(line, form.branch);
                if (!conversion || Number(line.receivedQty) <= 0) return null;
                return (
                  <p key={`package-conversion-${index}`} role={conversion.missing ? "alert" : undefined}
                    className={`text-xs ${conversion.missing ? "text-amber-700" : "text-muted-foreground"}`}>
                    {conversion.text}
                    {packageConversionPostingPreview(line, conversion) && (
                      <span className="block mt-0.5">{packageConversionPostingPreview(line, conversion)}</span>
                    )}
                  </p>
                );
              })}
              {/* Preview total */}
              <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-200/50 rounded-xl px-4 py-3 space-y-1">
                <div className="flex justify-between text-sm text-blue-700">
                  <span className="font-medium">Goods value before VAT</span>
                  <span className="font-semibold tabular-nums">{fmtBHD(formNetValue)}</span>
                </div>
                <div className="flex justify-between text-sm text-blue-700">
                  <span>Estimated VAT ({selectedVatRate}%) — not posted</span>
                  <span className="tabular-nums">{fmtBHD(formVatAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-blue-200/70 pt-1 text-base font-bold text-blue-700">
                  <span>Estimated total including VAT</span>
                  <span className="tabular-nums">{fmtBHD(formNetValue + formVatAmount)}</span>
                </div>
              </div>
              {createPostingIssue && (
                <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <strong>Posting requirements:</strong> {createPostingIssue} Save this GRN as a Draft, then correct these details before verifying.
                </div>
              )}
            </div>
          </div>
          <div className="p-6 pt-4 border-t border-border/50 sticky bottom-0 bg-background/95 backdrop-blur z-10 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="rounded-xl">Cancel</Button>
            <Button
              variant="outline"
              onClick={handleCreate}
              disabled={createMutation.isPending || branchesLoading || branchesError || !form.branch || !form.accountId || vendorsLoading || vendorsError || !selectedVendorApproved || taxLoading || taxError || !taxSettings?.vat}
              className="rounded-xl gap-2">
              <Package className="w-4 h-4" />
              {createMutation.isPending ? "Saving…" : "Create GRN"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
