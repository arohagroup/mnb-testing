import { useState, useMemo, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Search, Plus, Edit2, Trash2, Power, Eye, Download, ChevronDown, ChevronUp, ExternalLink, ListFilter, RotateCcw, CircleHelp } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { LOCATION_NAMES } from "@/context/location-context";
import { AccountGoodsReceiptsDialog } from "./account-goods-receipts-dialog";
import { PosAccountingReadiness } from "./pos-accounting-readiness";
import { CHART_OF_ACCOUNTS_SECTION_KEYS, isSectionExpanded, setSectionExpanded } from "@/lib/chart-of-accounts-section-state";
import { LEVEL_NAMES, accountCodeProblem, accountDisplayLabel, buildAccountTree, filterAccountTree, flattenTree, isGroupNode, newCodeLabel } from "@/lib/account-hierarchy";
import { CoaTreeTable } from "./coa-tree-table";
import { AccountDimensionsDialog, AccountHistoryDialog, FinancialDimensionsDialog } from "./coa-dialogs";

const ACCOUNT_TYPES = ["Assets","Liabilities","Equity","Revenue","Cost of Goods Sold","Expenses","Other Income","Other Expenses"];

const TYPE_COLORS: Record<string,string> = {
  Assets:               "bg-blue-100 text-blue-700 border-blue-200",
  Liabilities:          "bg-rose-100 text-rose-700 border-rose-200",
  Equity:               "bg-indigo-100 text-indigo-700 border-indigo-200",
  Revenue:              "bg-emerald-100 text-emerald-700 border-emerald-200",
  "Cost of Goods Sold": "bg-amber-100 text-amber-700 border-amber-200",
  Expenses:             "bg-orange-100 text-orange-700 border-orange-200",
  "Other Income":       "bg-teal-100 text-teal-700 border-teal-200",
  "Other Expenses":     "bg-red-100 text-red-700 border-red-200",
};

const ACCOUNT_BRANCHES: readonly string[] = ["All Branches", ...LOCATION_NAMES];
const emptyForm = () => ({ code:"", newCode:"", name:"", type:"Assets", classification:"", isGroupAccount:false, status:"Active", parentId:"", branch:"All Branches" });
const MAPPING_TYPES: Record<string, string> = {
  accountsReceivable:"Assets", accountsPayable:"Liabilities", cashOnHand:"Assets", pettyCash:"Assets",
  vatControl:"Liabilities", salesRevenue:"Revenue", serviceChargeRevenue:"Revenue", operatingExpense:"Expenses", payrollExpense:"Expenses", payrollPayable:"Liabilities", fixedAssets:"Assets",
  cashOverage:"Other Income", cashShortage:"Other Expenses",
  grniClearing:"Liabilities",
  inventoryAsset:"Assets", costOfSales:"Cost of Goods Sold",
  openingBalanceEquity:"Equity", inventoryAdjustmentGain:"Other Income", inventoryAdjustmentLoss:"Other Expenses",
  interbranchReceivable:"Assets", interbranchPayable:"Liabilities",
};
const MAPPING_LABELS: Record<string, string> = {
  accountsReceivable:"Accounts receivable", accountsPayable:"Accounts payable", cashOnHand:"Cash on hand",
  pettyCash:"Petty cash", vatControl:"VAT control", salesRevenue:"Sales revenue", serviceChargeRevenue:"Service-charge revenue",
  operatingExpense:"Operating expense", payrollExpense:"Payroll expense", payrollPayable:"Payroll payable",
  fixedAssets:"Fixed assets", cashOverage:"Cash overage",
  cashShortage:"Cash shortage",
  grniClearing:"GRNI clearing (goods received, invoice not matched)",
  inventoryAsset:"Ingredient inventory asset", costOfSales:"POS ingredient cost of sales",
  openingBalanceEquity:"Opening stock equity", inventoryAdjustmentGain:"Stock adjustment gain", inventoryAdjustmentLoss:"Stock adjustment loss",
  interbranchReceivable:"Due from branches (stock transfers)", interbranchPayable:"Due to branches (stock transfers)",
};
function postingReviewGuidance(event: any, details: any) {
  const sourceType = String(event.sourceType || event.source_type || "");
  if (details.accountCorrection) {
    return {
      why: "A finance-only account correction has been recorded; the original GRN and inventory remain unchanged.",
      next: "Review the corrected account and use Retry posting to create the finance journal explicitly.",
    };
  }
  if (sourceType === "goods_receiving" && details.accountProblem) {
    return {
      why: details.accountProblem,
      next: details.sourceStatus === "Posted"
        ? "This GRN is already posted to inventory. Open it to verify the saved receipt, then use an approved accounting correction before any retry. Changing a mapping alone will not correct this saved receipt."
        : "Choose an active, branch-compatible posting account with a valid classification, then retry when the event becomes eligible.",
    };
  }
  if (sourceType === "goods_receiving" && details.amountState === "zero") {
    return {
      why: "The saved receipt has no positive received value, so there is no valid GRNI amount to post.",
      next: "Review the saved quantities and costs. Any source correction should be approved before retrying.",
    };
  }
  if (sourceType === "goods_receiving" && details.amountState === "reference_only") {
    return {
      why: "This legacy receipt has no captured GRNI posting snapshot; its line total is reference-only.",
      next: "Do not retry or backfill it automatically. Use a separately reviewed accounting adjustment only if supporting records require one.",
    };
  }
  if (sourceType === "pos_order_cost" && details.amount == null) {
    return {
      why: "The POS event does not have a verified ingredient-cost amount.",
      next: "Complete and verify the linked recipes and ingredient costs before retrying the cost posting.",
    };
  }
  return {
    why: details.accountProblem || event.retryReason || event.reason || "The source event does not meet posting requirements.",
    next: "Review the source values and its account mapping. Retry only after the blocker is corrected and the event is eligible.",
  };
}
const PAYMENT_METHOD_FALLBACKS = [
  ["pm-1", "Cash"], ["pm-2", "Credit / Debit Card"], ["pm-3", "Benefit Pay"],
  ["pm-4", "Online Payment"], ["pm-5", "Corporate Account"], ["pm-6", "Voucher / Gift Card"],
];
const EXPENSE_CATEGORY_FALLBACKS = ["HR & Training", "Insurance", "Maintenance", "Marketing", "Office", "Utilities"];
const PURCHASE_CATEGORY_FALLBACKS = ["Dairy", "Dry Goods", "Meat & Poultry", "Packaging", "Produce", "Seafood"];
const cleanMappingForm = (value: Record<string, any>): Record<string, any> => Object.fromEntries(
  Object.entries(value).filter(([key, item]) => key !== "__loaded" && item !== "" && item !== undefined)
    .map(([key, item]) => [key, item && typeof item === "object" ? cleanMappingForm(item) : item]),
);
const NESTED_MAPPING_GROUPS = [
  "bankAccounts", "paymentMethodAccounts", "expenseCategoryAccounts", "purchaseCategoryAccounts",
] as const;
function mappingsForBranch(
  configuration: Record<string, any>,
  branch: string,
  accounts: any[],
): Record<string, any> {
  const { branchMappings, ...base } = configuration ?? {};
  const override = branchMappings?.[branch] ?? {};
  const resolved = { ...base, ...override };
  const isBranchCompatible = (accountId: unknown) => {
    const account = accounts.find(candidate => String(candidate.id) === String(accountId));
    return Boolean(account && [branch, "All Branches"].includes(account.branch));
  };

  for (const field of [...Object.keys(MAPPING_TYPES), "vatInputControl"]) {
    if (Object.hasOwn(override, field)) continue;
    if (base[field] && !isBranchCompatible(base[field])) delete resolved[field];
  }

  for (const group of NESTED_MAPPING_GROUPS) {
    const baseGroup = base[group] ?? {};
    const overrideGroup = override[group] ?? {};
    resolved[group] = { ...baseGroup, ...overrideGroup };
    for (const [key, accountId] of Object.entries(baseGroup)) {
      if (!Object.hasOwn(overrideGroup, key) && !isBranchCompatible(accountId)) {
        delete resolved[group][key];
      }
    }
  }

  return resolved;
}
const collectMappingReferences = (configuration: Record<string, any>) => {
  const references: Array<{ scope: string; field: string; id: string }> = [];
  const collectSet = (scope: string, mapping: Record<string, any>) => {
    for (const field of [...Object.keys(MAPPING_TYPES), "vatInputControl"]) {
      if (typeof mapping?.[field] === "string" && mapping[field]) {
        references.push({ scope, field, id: mapping[field] });
      }
    }
    for (const group of ["bankAccounts", "paymentMethodAccounts", "expenseCategoryAccounts", "purchaseCategoryAccounts"]) {
      for (const [key, id] of Object.entries(mapping?.[group] ?? {})) {
        if (typeof id === "string" && id) references.push({ scope, field: `${group}.${key}`, id });
      }
    }
  };

  const { branchMappings, ...base } = configuration ?? {};
  collectSet("", base);
  if (branchMappings && typeof branchMappings === "object" && !Array.isArray(branchMappings)) {
    for (const [scope, mapping] of Object.entries(branchMappings)) {
      if (mapping && typeof mapping === "object" && !Array.isArray(mapping)) collectSet(scope, mapping as Record<string, any>);
    }
  }
  return references;
};

const mappingTypesFor = (field: string) => {
  if (field === "expenseCategoryAccounts") return ["Expenses"];
  if (field === "payrollExpense" || field === "operatingExpense") return ["Expenses"];
  if (field === "paymentMethodAccounts") return ["Assets", "Liabilities"];
  if (field === "purchaseCategoryAccounts") return ["Assets", "Cost of Goods Sold", "Expenses"];
  return MAPPING_TYPES[field] ? [MAPPING_TYPES[field]] : ["Assets"];
};

export default function ChartOfAccounts() {
  const [, setPath] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterClassification, setFilterClassification] = useState("");
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [historyAccount, setHistoryAccount] = useState<any|null>(null);
  const [dimensionsAccount, setDimensionsAccount] = useState<any|null>(null);
  const [dimensionsOpen, setDimensionsOpen] = useState(false);
  const [showRetainedAccounts, setShowRetainedAccounts] = useState(false);
  const [typeCardFilter, setTypeCardFilter] = useState<string|null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editAccount, setEditAccount] = useState<any|null>(null);
  const [deleteId, setDeleteId] = useState<string|null>(null);
  const [selectedAccountForNotes, setSelectedAccountForNotes] = useState<any|null>(null);
  const [form, setForm] = useState(emptyForm());

  const { data: raw, isLoading, isError: accountsError, error: accountsQueryError, refetch: refetchAccounts } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
    retry: 4,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: query => query.state.status === "error" ? 15_000 : false,
  });
  const { data: classifications = {} } = useQuery({ queryKey: ["account-classifications"], queryFn: api.accounts.classifications });
  const { data: branches = [], isLoading: branchesLoading, isError: branchesError, error: branchesQueryError, refetch: refetchBranches } = useQuery({
    queryKey: ["branches"],
    queryFn: api.config.branches,
    retry: 4,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: query => query.state.status === "error" ? 15_000 : false,
  });
  const {
    data: mappingData,
    isLoading: mappingsLoading,
    isError: mappingsError,
    error: mappingsQueryError,
    refetch: refetchMappings,
  } = useQuery({
    queryKey: ["finance-account-mappings"], queryFn: api.finance.accountMappings,
    retry: 4,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: query => query.state.status === "error" ? 15_000 : false,
  });
  const { data: bankAccounts = [] } = useQuery({ queryKey: ["bank-accounts"], queryFn: api.finance.bankAccounts });
  const { data: paymentMethods = [], isLoading: paymentMethodsLoading, isError: paymentMethodsError, error: paymentMethodsQueryError, refetch: refetchPaymentMethods } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: api.paymentMethods.list,
    retry: 4,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: query => query.state.status === "error" ? 15_000 : false,
  });
  const { data: expenses = [] } = useQuery({ queryKey: ["expenses"], queryFn: api.expenses.list });
  const { data: pettyCash = [] } = useQuery({ queryKey: ["petty-cash"], queryFn: api.pettyCash.list });
  const { data: purchaseEntries = [] } = useQuery({ queryKey: ["purchase-entries"], queryFn: api.purchaseEntries.list });
  const postingEventsQuery = useQuery({ queryKey: ["finance-posting-events"], queryFn: api.finance.postingEvents });
  const [expandedPostingEvents, setExpandedPostingEvents] = useState<Record<string, boolean>>({});
  const [postingReviewCollapsed, setPostingReviewCollapsed] = useState(() => !isSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.postingReview));
  const [accountCorrectionEvent, setAccountCorrectionEvent] = useState<any | null>(null);
  const [correctionAccountId, setCorrectionAccountId] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const accounts: any[] = Array.isArray(raw) ? raw : [];
  const [mappingForm, setMappingForm] = useState<Record<string, any>>({});
  const [mappingBranch, setMappingBranch] = useState("");
  const [mappingCollapsed, setMappingCollapsed] = useState(() => !isSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.mappings));
  const mappingEditorRef = useRef<HTMLDivElement>(null);
  const selectedMappings = mappingBranch
    ? mappingsForBranch(mappingForm, mappingBranch, accounts)
    : mappingForm;
  const updateSelectedMappings = (update: (previous: Record<string, any>) => Record<string, any>) =>
    setMappingForm(previous => mappingBranch
      ? { ...previous, branchMappings: { ...previous.branchMappings, [mappingBranch]: update(previous.branchMappings?.[mappingBranch] || {}) } }
      : update(previous));
  const [mappingError, setMappingError] = useState("");
  const postingRetry = useMutation({
    mutationFn: api.finance.retryPostingEvent,
    onSuccess: (result: any) => {
      qc.invalidateQueries();
      if (result?.status === "Posted") {
        toast({ title: "Posting completed", description: "The source event now has a posted journal entry." });
      } else {
        toast({ title: "Still needs review", description: result?.reason || "No journal entry was posted.", variant: "destructive" });
      }
    },
    onError: (e: any) => toast({ title: "Retry failed", description: e.message, variant: "destructive" }),
  });
  const correctGrnAccount = useMutation({
    mutationFn: ({ eventId, accountId, reason }: { eventId: string; accountId: string; reason: string }) =>
      api.finance.correctGrnPostingAccount(eventId, { accountId, reason }),
    onSuccess: (result: any) => {
      qc.invalidateQueries({ queryKey: ["finance-posting-events"] });
      setAccountCorrectionEvent(null);
      setCorrectionAccountId("");
      setCorrectionReason("");
      toast({
        title: "Finance correction saved",
        description: result?.message || "Inventory was unchanged. Review the event before retrying the finance posting.",
      });
    },
    onError: (error: any) => toast({
      title: "Correction not saved",
      description: error.message,
      variant: "destructive",
    }),
  });
  useEffect(() => { if (!mappingsLoading) setMappingForm(mappingData || {}); }, [mappingsLoading, mappingData]);
  const leafAccounts = useMemo(() => {
    const parentIds = new Set(accounts.map(a => a.parentId ?? a.parent_id).filter(Boolean));
    return accounts.filter(a => a.status === "Active" && !a.is_group_account && !parentIds.has(a.id));
  }, [accounts]);
  const unavailableMappingReferences = useMemo(() => {
    const allowedTypesFor = (field: string) => {
      if (field === "vatInputControl" || field.startsWith("bankAccounts.")) return ["Assets"];
      if (field.startsWith("paymentMethodAccounts.")) return ["Assets", "Liabilities"];
      if (field.startsWith("expenseCategoryAccounts.")) return ["Expenses"];
      if (field.startsWith("purchaseCategoryAccounts.")) return ["Assets", "Cost of Goods Sold", "Expenses"];
      return MAPPING_TYPES[field] ? [MAPPING_TYPES[field]] : [];
    };
    return collectMappingReferences(mappingForm).filter(({ scope, field, id }) => {
      const account = leafAccounts.find(candidate => String(candidate.id) === id);
      const allowedTypes = allowedTypesFor(field);
      return !account ||
        (allowedTypes.length > 0 && !allowedTypes.includes(account.type)) ||
        (field === "fixedAssets" && account.classification !== "Fixed Assets") ||
        (Boolean(scope) && ![scope, "All Branches"].includes(account.branch));
    });
  }, [leafAccounts, mappingForm]);
  const receiptCorrectionAccounts = useMemo(() => {
    const branch = accountCorrectionEvent?.reviewDetails?.branch;
    const currentId = String(accountCorrectionEvent?.reviewDetails?.account?.id ?? "");
    const allowedTypes = ["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"];
    return leafAccounts.filter(account =>
      allowedTypes.includes(account.type) &&
      (!account.branch || account.branch === "All Branches" || account.branch === branch) &&
      String(account.id) !== currentId,
    );
  }, [accountCorrectionEvent, leafAccounts]);
  const mappingAccounts = leafAccounts.filter(account =>
    !mappingBranch || [mappingBranch, "All Branches"].includes(account.branch));
  const configuredBranchNames = (Array.isArray(branches) ? branches : [])
    .map((branch: any) => typeof branch === "string" ? branch : branch.name);
  const mappingBranches = LOCATION_NAMES.filter(branch => configuredBranchNames.includes(branch));
  const readinessFailures = [
    { label: "accounts", failed: accountsError, error: accountsQueryError },
    { label: "account mappings", failed: mappingsError, error: mappingsQueryError },
    { label: "branches", failed: branchesError, error: branchesQueryError },
    { label: "payment methods", failed: paymentMethodsError, error: paymentMethodsQueryError },
  ].filter(item => item.failed);
  const retryReadinessQueries = () => {
    if (accountsError) void refetchAccounts();
    if (mappingsError) void refetchMappings();
    if (branchesError) void refetchBranches();
    if (paymentMethodsError) void refetchPaymentMethods();
  };
  const mappingMutation = useMutation({
    mutationFn: api.finance.updateAccountMappings,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["finance-account-mappings"] });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      setMappingError(""); toast({ title: "Account mappings saved" });
    },
    onError: (e: any) => {
      let message = e.message;
      try { message = JSON.parse(message)?.error || message; } catch { /* plain response */ }
      setMappingError(message); toast({ title: "Mapping validation failed", description: message, variant: "destructive" });
    },
  });

  const createMutation = useMutation({
    mutationFn: api.accounts.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast({ title: "Account Created" }); setCreateOpen(false); setForm(emptyForm()); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id:string; data:any }) => api.accounts.update(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast({ title: "Account Updated" }); setEditAccount(null); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id:string; status:string }) => api.accounts.updateStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["accounts"] }),
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });
  const deleteMutation = useMutation({
    mutationFn: api.accounts.delete,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts"] }); toast({ title: "Account deactivated; history retained" }); setDeleteId(null); },
    onError: (e:any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const retainedAccounts = useMemo(() => accounts.filter(account =>
    account.branch && !ACCOUNT_BRANCHES.includes(account.branch)), [accounts]);
  const visibleAccounts = useMemo(() => showRetainedAccounts ? accounts : accounts.filter(account =>
    !account.branch || ACCOUNT_BRANCHES.includes(account.branch)), [accounts, showRetainedAccounts]);
  const accountTree = useMemo(() => buildAccountTree(visibleAccounts), [visibleAccounts]);
  const hasTreeFilter = Boolean(search.trim() || typeCardFilter || filterType || filterStatus || filterClassification);
  // Filters keep the hierarchy: matching accounts are shown with their category and classification.
  const filteredTree = useMemo(() => {
    if (!hasTreeFilter) return accountTree;
    const q = search.trim().toLowerCase();
    return filterAccountTree(accountTree, a => {
      if (q && ![a.code, a.new_code, a.name, a.classification].some(value => String(value ?? "").toLowerCase().includes(q))) return false;
      if (typeCardFilter && a.type !== typeCardFilter) return false;
      if (filterType   && a.type   !== filterType)   return false;
      if (filterStatus && a.status !== filterStatus) return false;
      if (filterClassification && a.classification !== filterClassification) return false;
      return true;
    });
  }, [accountTree, hasTreeFilter, search, typeCardFilter, filterType, filterStatus, filterClassification]);
  const filtered = useMemo(() => flattenTree(filteredTree), [filteredTree]);
  const filteredPostingCount = filtered.filter(account => !isGroupNode(account)).length;
  const groupIds = useMemo(() => visibleAccounts.filter(isGroupNode).map(account => String(account.id)), [visibleAccounts]);
  const classificationOptions = useMemo(() => [...new Set(visibleAccounts
    .filter(account => !filterType || account.type === filterType)
    .map(account => account.classification).filter(Boolean))].sort() as string[], [visibleAccounts, filterType]);
  const downloadAccountsPdf = async () => {
    setIsExportingPdf(true);
    try {
      const rows = filtered.map(account => {
        const parentId = getParentId(account);
        const parentName = parentId
          ? accounts.find(candidate => String(candidate.id) === String(parentId))?.name ?? "Parent account unavailable"
          : "—";
        return {
          code: newCodeLabel(account) ? `${newCodeLabel(account)}${isGroupNode(account) ? "" : ` (${account.code})`}` : String(account.code ?? ""),
          name: String(account.name ?? ""),
          type: String(account.type ?? ""),
          classification: String(account.classification ?? ""),
          parent: parentName,
          branch: String(account.branch ?? "All Branches"),
          balance: Number(account.balance ?? 0),
          status: String(account.status ?? ""),
          role: account.is_group_account ? "Group account" : "Posting account",
          level: levelFor(parentId),
        };
      });
      const activeFilters = [
        filterType || (typeCardFilter ? `${typeCardFilter} type` : "All account types"),
        filterStatus || "All statuses",
        showRetainedAccounts ? "Retained accounts included" : "Retired-branch accounts hidden",
        search.trim() ? `Search: ${search.trim()}` : "",
      ].filter(Boolean);
      const { chartOfAccountsPdfFilename, createChartOfAccountsPdf } = await import("@/lib/chart-of-accounts-pdf");
      createChartOfAccountsPdf(rows, `Filters: ${activeFilters.join(" · ")}`).save(chartOfAccountsPdfFilename());
    } catch (error) {
      toast({
        title: "PDF could not be created",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const postingAccounts = visibleAccounts.filter(a => !isGroupNode(a));
  const stats = {
    total: postingAccounts.length,
    active: postingAccounts.filter(a=>a.status==="Active").length,
    assets: postingAccounts.filter(a=>a.type==="Assets").length,
    liabilities: postingAccounts.filter(a=>a.type==="Liabilities").length,
    revenue: postingAccounts.filter(a=>a.type==="Revenue").length,
    expenses: postingAccounts.filter(a=>a.type==="Expenses").length,
  };

  const openCreate = () => { setForm(emptyForm()); setCreateOpen(true); };
  // Adding under a class or group creates the next summary level; under an account head, a posting account.
  const openCreateChild = (parent:any) => {
    const parentLevel = levelOf(parent);
    setForm({ ...emptyForm(), type: parent.type, parentId: String(parent.id), branch: "All Branches",
      isGroupAccount: parentLevel < 3, classification: parentLevel >= 2 ? parent.classification || "" : "" });
    setCreateOpen(true);
  };
  const openEdit   = (acc:any) => {
    setForm({ code:acc.code, newCode:acc.new_code||"", name:acc.name, type:acc.type, classification:acc.classification||"", isGroupAccount:!!acc.is_group_account, status:acc.status, parentId:getParentId(acc)||"", branch:acc.branch });
    setEditAccount(acc);
  };

  const handleSave = () => {
    const formParent = accounts.find(a => String(a.id) === String(form.parentId));
    const formLevel = levelFor(form.parentId || null);
    if (!form.name.trim()) {
      toast({ title: "Validation Error", description: "Account name is required.", variant: "destructive" }); return;
    }
    if (!form.isGroupAccount && (!formParent || formLevel !== 4)) {
      toast({ title: "Validation Error", description: "Choose an account head (level 3) as the parent.", variant: "destructive" }); return;
    }
    const codeProblem = accountCodeProblem(form.newCode.trim(), formLevel, formParent ? newCodeLabel(formParent) : null);
    if (codeProblem) {
      toast({ title: "Validation Error", description: codeProblem, variant: "destructive" }); return;
    }
    if (!form.isGroupAccount && !form.classification) {
      toast({ title: "Validation Error", description: "Choose a classification for the posting account.", variant: "destructive" }); return;
    }
    if (editAccount && !form.code.trim()) {
      toast({ title: "Validation Error", description: "Client current code is required.", variant: "destructive" }); return;
    }
    if (editAccount) {
      updateMutation.mutate({ id: editAccount.id, data: { ...form, parentId: form.parentId || null } });
    } else {
      createMutation.mutate({ ...form, parentId: form.parentId || null, createdDate: new Date().toISOString().slice(0,10) });
    }
  };

  const handleDelete = () => {
    if (!deleteId) return;
    if (accounts.some(a => getParentId(a) === deleteId)) {
      toast({ title: "Cannot Delete", description: "Remove sub-accounts first.", variant: "destructive" });
      setDeleteId(null); return;
    }
    deleteMutation.mutate(deleteId);
  };

  const getParentId = (acc: any) => acc.parentId ?? acc.parent_id ?? null;
  const getParentName = (parentId?: string|null) =>
    parentId ? (accounts.find(a=>a.id===parentId)?.name ?? parentId) : "—";
  const levelFor = (parentId: string|null) => {
    let level = 1;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId); level++;
      parentId = getParentId(accounts.find(a=>a.id===parentId) || {});
    }
    return level;
  };
  const levelOf = (acc: any) => Number(acc?.hierarchy_level ?? levelFor(getParentId(acc)));
  const formParentAccount = accounts.find(a => String(a.id) === String(form.parentId));
  // Below the level-1 class, the account type comes from the parent group.
  const typeFromParent = Boolean(formParentAccount && levelOf(formParentAccount) >= 2);

  const summaryCards = [
    { label:"Accounts in this view", value:stats.total, filter:null,       color:"text-foreground" },
    { label:"Active",         value:stats.active,     filter:null,         color:"text-emerald-600" },
    { label:"Assets",         value:stats.assets,     filter:"Assets",     color:"text-blue-600" },
    { label:"Liabilities",    value:stats.liabilities,filter:"Liabilities",color:"text-rose-600" },
    { label:"Revenue",        value:stats.revenue,    filter:"Revenue",    color:"text-emerald-600" },
    { label:"Expenses",       value:stats.expenses,   filter:"Expenses",   color:"text-orange-600" },
  ];
  const paymentOptions = (Array.isArray(paymentMethods) && paymentMethods.length
    ? paymentMethods.map((m: any) => [String(m.id), m.name || m.label || String(m.id)])
    : PAYMENT_METHOD_FALLBACKS);
   const expenseCategories = Array.from(new Set([
     ...(Array.isArray(expenses) ? expenses : []), ...(Array.isArray(pettyCash) ? pettyCash : []),
   ].map((e: any) => e.category).filter(Boolean)));
  const purchaseCategories = Array.from(new Set((Array.isArray(purchaseEntries) ? purchaseEntries : []).flatMap((p: any) => {
    const lines = typeof p.lines === "string" ? (() => { try { return JSON.parse(p.lines); } catch { return []; } })() : (p.lines || []);
    return [p.category, ...lines.map((l: any) => l.category)].filter(Boolean);
  })));
  const configuredExpenseCategories = expenseCategories.length ? expenseCategories : EXPENSE_CATEGORY_FALLBACKS;
  const configuredPurchaseCategories = purchaseCategories.length ? purchaseCategories : PURCHASE_CATEGORY_FALLBACKS;
  const visibleExpenseCategories = Array.from(new Set([
    ...configuredExpenseCategories,
    ...Object.keys(selectedMappings.expenseCategoryAccounts || {}),
  ]));
  const visiblePurchaseCategories = Array.from(new Set([
    ...configuredPurchaseCategories,
    ...Object.keys(selectedMappings.purchaseCategoryAccounts || {}),
  ]));
  const searchableAccountOptions = (value: string, eligibleAccounts: any[], emptyLabel?: string): SearchableSelectOption[] => {
    const options: SearchableSelectOption[] = [];
    if (emptyLabel !== undefined) options.push({ value: "", label: emptyLabel });
    if (value && !eligibleAccounts.some(account => String(account.id) === value)) {
      const account = accounts.find(candidate => String(candidate.id) === value);
      options.push({
        value,
        label: account
          ? `${accountDisplayLabel(account)} (not eligible for this mapping)`
          : `Missing account record (${value})`,
      });
    }
    options.push(...eligibleAccounts.map(account => ({
      value: String(account.id),
      label: `${accountDisplayLabel(account)}`,
      searchText: `${account.new_code ?? ""} ${account.code} ${account.name}`,
    })));
    return options;
  };
  const accountSelect = (field: string, value: string, onChange: (value: string) => void, allowedTypes = mappingTypesFor(field)) => {
    const eligibleAccounts = mappingAccounts.filter(a => allowedTypes.includes(a.type));
    return (
      <SearchableSelect
        value={value || ""}
        onValueChange={onChange}
        options={searchableAccountOptions(value, eligibleAccounts, "Not configured")}
        placeholder="Not configured"
        searchPlaceholder="Search account code or name…"
        className="h-10 rounded-lg text-left"
        aria-label={MAPPING_LABELS[field] || field}
      />
    );
  };
  const setNestedMapping = (group: string, key: string, value: string) =>
    updateSelectedMappings(prev => ({ ...prev, [group]: { ...(prev[group] || {}), [key]: value || undefined } }));

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Chart of Accounts</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Account hierarchy and balance management</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search accounts…" className="pl-9 rounded-xl"/>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={downloadAccountsPdf}
            disabled={isLoading || accountsError && raw === undefined || filtered.length === 0 || isExportingPdf}
            className="rounded-xl gap-2"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {isExportingPdf ? "Preparing PDF…" : "Download PDF"}
          </Button>
          <Button variant="outline" onClick={() => setDimensionsOpen(true)} className="rounded-xl gap-2">Financial dimensions</Button>
          <Button onClick={openCreate} className="rounded-xl gap-2"><Plus className="w-4 h-4"/>Add Account</Button>
        </div>
      </div>

      {/* Summary cards */}
      {retainedAccounts.length > 0 &&
        <div className="rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground space-y-2">
          <p>
            {showRetainedAccounts
              ? "Retained linked accounts from retired branches are included in this view."
              : `${retainedAccounts.length} retained linked accounts from retired branches are hidden from this list. Only the eight branches and shared accounts are shown.`}
            {" "}Financial reports still include their balances; no records or mappings are changed.
          </p>
          <label className="flex items-center gap-2 cursor-pointer text-foreground">
            <input type="checkbox" className="h-4 w-4 accent-primary"
              checked={showRetainedAccounts}
              onChange={event => setShowRetainedAccounts(event.target.checked)} />
            Show retained linked accounts ({retainedAccounts.length})
          </label>
        </div>}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
        {summaryCards.map(c => (
          <Card
            key={c.label}
            className={`rounded-2xl border p-4 cursor-pointer transition-all hover:shadow-sm ${typeCardFilter===c.filter&&c.filter?"ring-2 ring-primary":""}`}
            onClick={() => setTypeCardFilter(typeCardFilter===c.filter?null:c.filter)}
          >
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className={`text-2xl font-bold mt-1 ${c.color}`}>{c.value}</p>
          </Card>
        ))}
      </div>

      {readinessFailures.length > 0 && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
        <p>POS readiness could not load: {readinessFailures.map(item => item.label).join(", ")}.</p>
        {readinessFailures.some(item => item.error instanceof Error) &&
          <p className="mt-1 text-xs">{readinessFailures.map(item =>
            item.error instanceof Error ? `${item.label}: ${item.error.message}` : null
          ).filter(Boolean).join(" · ")}</p>}
        <Button variant="outline" size="sm" className="mt-2" onClick={retryReadinessQueries}>Retry loading</Button>
      </div>}
      {!isLoading && !mappingsLoading && !paymentMethodsLoading && !branchesLoading &&
        !mappingsError && !accountsError && !paymentMethodsError && !branchesError && <PosAccountingReadiness
        branches={mappingBranches} mappings={mappingData ?? {}} accounts={accounts} methods={paymentMethods}
        onConfigure={branch => {
          setMappingCollapsed(false);
          setSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.mappings, true);
          setMappingBranch(branch);
          mappingEditorRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
        }}
      />}

      <Card id="finance-account-mappings" ref={mappingEditorRef} className="rounded-2xl border p-5 pb-0 scroll-mt-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h2 className="font-semibold">Finance account mappings</h2>
            {!mappingCollapsed && <p className="text-sm text-muted-foreground">Choose active leaf accounts for automated finance postings. No defaults are assumed.</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!mappingCollapsed && <Button onClick={() => {
              mappingMutation.mutate(cleanMappingForm(mappingForm));
            }} disabled={mappingMutation.isPending || mappingsLoading || mappingsError} className="rounded-xl" data-testid="button-save-finance-mappings">
              {mappingMutation.isPending ? "Saving…" : "Save mappings"}
            </Button>}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-expanded={!mappingCollapsed}
              aria-controls="finance-account-mapping-fields"
              aria-label={`${mappingCollapsed ? "Expand" : "Minimize"} finance account mappings`}
              title={`${mappingCollapsed ? "Expand" : "Minimize"} finance account mappings`}
              data-testid="button-toggle-finance-account-mappings"
              onClick={() => {
                const nextCollapsed = !mappingCollapsed;
                setMappingCollapsed(nextCollapsed);
                setSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.mappings, !nextCollapsed);
              }}
              className="h-9 w-9"
            >
              {mappingCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        {!mappingCollapsed && <div id="finance-account-mapping-fields" className="mt-4">
        {unavailableMappingReferences.length > 0 && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 mb-4">
          <p className="font-medium">
            Saved mappings loaded. {unavailableMappingReferences.length} account reference{unavailableMappingReferences.length === 1 ? "" : "s"} need review.
          </p>
          <p className="mt-1">
            Missing, inactive, parent, wrong-type, or wrong-branch selections are shown in their fields so they are not mistaken for blank mappings.
            Choose valid branch-compatible leaf accounts before saving. No accounts or mappings were changed automatically.
          </p>
          <ul className="mt-2 list-disc pl-5 text-xs">
            {unavailableMappingReferences.slice(0, 8).map(({ scope, field, id }) => (
              <li key={`${scope}:${field}:${id}`}>
                {scope ? `${scope} · ` : "Base · "}{field}: {accounts.find(account => String(account.id) === id)
                  ? `${accounts.find(account => String(account.id) === id).code} — ${accounts.find(account => String(account.id) === id).name}`
                  : `missing account ${id}`}
              </li>
            ))}
            {unavailableMappingReferences.length > 8 && <li>and {unavailableMappingReferences.length - 8} more</li>}
          </ul>
        </div>}
        {mappingError && <p className="text-sm text-destructive mb-3">{mappingError}</p>}
        {mappingsError && <p role="alert" className="text-sm text-destructive mb-3">Unable to load account mappings. Please try again.</p>}
        <label className="block max-w-md space-y-1.5 text-sm mb-4">
          <span className="font-medium">Mapping scope</span>
          <select className="w-full border rounded-lg px-3 py-2 bg-background" value={mappingBranch}
            onChange={event => setMappingBranch(event.target.value)}>
            <option value="">Base mappings</option>
            {mappingBranches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-foreground mb-4">
          {mappingBranch
            ? `Editing overrides for ${mappingBranch}. Only accounts in this branch or All Branches can be selected. Blank fields use base mappings only when the account is branch-compatible.`
            : "Base mappings are unchanged unless you edit them. Select a branch to configure its separate posting accounts."}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(MAPPING_TYPES).map(([field, type]) => {
            const eligibleAccounts = mappingAccounts
              .filter(a => a.type === type && (field !== "fixedAssets" || a.classification === "Fixed Assets"));
            return <label key={field} className="space-y-1.5 text-sm">
              <span className="font-medium">{MAPPING_LABELS[field]} <span className="text-muted-foreground">({type})</span></span>
              <SearchableSelect
                data-testid={`select-mapping-${field}`}
                aria-label={`${MAPPING_LABELS[field]} mapping account`}
                value={selectedMappings[field] || ""}
                onValueChange={value => updateSelectedMappings(prev => ({ ...prev, [field]: value || undefined }))}
                options={searchableAccountOptions(selectedMappings[field] || "", eligibleAccounts, "Not configured")}
                placeholder="Not configured"
                searchPlaceholder="Search account code or name…"
                className="h-10 rounded-lg text-left"
              />
            </label>;
          })}
        </div>
        {Array.isArray(bankAccounts) && bankAccounts.length > 0 && (
          <div className="mt-5 pt-4 border-t">
            <h3 className="font-medium text-sm mb-3">Bank account mappings (Assets)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {bankAccounts.map((bank: any) => (
                <label key={bank.id} className="space-y-1.5 text-sm">
                  <span className="font-medium">{bank.code || bank.id} — {bank.name || "Bank account"}</span>
                  <SearchableSelect
                    aria-label={`${bank.code || bank.name} asset account`}
                    value={(selectedMappings.bankAccounts || {})[bank.id] || ""}
                    onValueChange={value => setNestedMapping("bankAccounts", bank.id, value)}
                    options={searchableAccountOptions(
                      (selectedMappings.bankAccounts || {})[bank.id] || "",
                      mappingAccounts.filter(a => a.type === "Assets"),
                      "Not configured",
                    )}
                    placeholder="Not configured"
                    searchPlaceholder="Search account code or name…"
                    className="h-10 rounded-lg text-left"
                  />
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="mt-5 pt-4 border-t space-y-5">
          <div>
            <h3 className="font-medium text-sm mb-3">Payment method mappings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {paymentOptions.map(([id, label]) => <label key={id} className="space-y-1.5 text-sm">
                <span className="font-medium">{label} <span className="text-muted-foreground">({id})</span></span>
                {accountSelect(
                  "paymentMethodAccounts",
                  selectedMappings.paymentMethodAccounts?.[id],
                  value => setNestedMapping("paymentMethodAccounts", id, value),
                  id === "pm-6" ? ["Assets", "Liabilities"] : ["Assets"],
                )}
              </label>)}
            </div>
          </div>
          <div>
            <h3 className="font-medium text-sm mb-3">Expense category mappings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleExpenseCategories.map(category => <label key={category} className="space-y-1.5 text-sm">
                <span className="font-medium">{category}</span>
                {accountSelect("expenseCategoryAccounts", selectedMappings.expenseCategoryAccounts?.[category], value => setNestedMapping("expenseCategoryAccounts", category, value))}
              </label>)}
            </div>
          </div>
          <div>
            <h3 className="font-medium text-sm mb-3">Purchase category mappings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visiblePurchaseCategories.map(category => <label key={category} className="space-y-1.5 text-sm">
                <span className="font-medium">{category}</span>
                {accountSelect("purchaseCategoryAccounts", selectedMappings.purchaseCategoryAccounts?.[category], value => setNestedMapping("purchaseCategoryAccounts", category, value))}
              </label>)}
            </div>
          </div>
          <label className="block max-w-md space-y-1.5 text-sm">
            <span className="font-medium">Input VAT control <span className="text-muted-foreground">(Assets)</span></span>
            {accountSelect("vatInputControl", selectedMappings.vatInputControl, value => updateSelectedMappings(prev => ({ ...prev, vatInputControl: value || undefined })))}
          </label>
        </div>
        </div>}
      </Card>

      <Card className="rounded-2xl border p-5 pb-0">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Posting review</h2>
            {!postingReviewCollapsed && <p className="text-sm text-muted-foreground">Events requiring review before they can affect the ledger.</p>}
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-expanded={!postingReviewCollapsed}
            aria-controls="posting-review-events"
            aria-label={`${postingReviewCollapsed ? "Expand" : "Minimize"} posting review`}
            title={`${postingReviewCollapsed ? "Expand" : "Minimize"} posting review`}
            data-testid="button-toggle-posting-review"
            onClick={() => {
              const nextCollapsed = !postingReviewCollapsed;
              setPostingReviewCollapsed(nextCollapsed);
              setSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.postingReview, !nextCollapsed);
            }}
            className="h-8 w-8 shrink-0"
          >
            {postingReviewCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </Button>
        </div>
        {!postingReviewCollapsed && <div id="posting-review-events">
        {postingEventsQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading posting events…</p>
          : postingEventsQuery.isError ? <p className="text-sm text-destructive">Unable to load posting events. Please try again.</p>
          : !postingEventsQuery.data?.events?.length ? <p className="text-sm text-muted-foreground">No posting review events.</p>
          : <div className="space-y-3">
            {postingEventsQuery.data.events.map((event: any) => {
              const details = event.reviewDetails ?? {};
              const items = Array.isArray(details.items) ? details.items : [];
              const eventId = String(event.id);
              const expanded = Boolean(expandedPostingEvents[eventId]);
              const detailsId = `posting-review-${eventId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
              const sourceType = String(event.sourceType || event.source_type || "");
              const sourceId = details.sourceId || event.sourceId || event.source_id;
              const sourceReference = details.reference || event.sourceNo || "";
              const sourceHref = sourceType === "goods_receiving" && sourceId
                ? `/procurement/receiving?grnId=${encodeURIComponent(String(sourceId))}&grnNo=${encodeURIComponent(String(sourceReference))}`
                : null;
              const canCorrectAccount =
                (event.status === "NeedsReview" || event.status === "needs_review") &&
                sourceType === "goods_receiving" &&
                details.sourceStatus === "Posted" &&
                details.amountState === "known" &&
                Number(details.amount) > 0 &&
                Boolean(details.accountProblem);
              const guidance = postingReviewGuidance(event, details);
              return <div key={event.id} className="rounded-xl border p-3 flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{event.status}</Badge>
                        <span className="font-medium">{event.eventType || event.event_type}</span>
                        <span className="text-xs text-muted-foreground">
                          {event.sourceType || event.source_type}: {details.reference || event.sourceNo || event.source_id || event.sourceId}
                        </span>
                      </div>
                      {!expanded && event.reason && (
                        <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{event.reason}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                      {canCorrectAccount && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rounded-lg"
                          onClick={() => {
                            setAccountCorrectionEvent(event);
                            setCorrectionAccountId("");
                            setCorrectionReason("");
                          }}
                        >
                          Correct finance account
                        </Button>
                      )}
                      {sourceHref && (
                        <a
                          href={sourceHref}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10"
                        >
                          <ExternalLink className="h-4 w-4" />
                          Open GRN
                        </a>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="rounded-lg"
                        aria-expanded={expanded}
                        aria-controls={detailsId}
                        onClick={() => setExpandedPostingEvents(previous => ({ ...previous, [eventId]: !expanded }))}
                      >
                        {expanded ? <ChevronUp className="mr-1 h-4 w-4" /> : <ChevronDown className="mr-1 h-4 w-4" />}
                        {expanded ? "Hide details" : "Show details"}
                      </Button>
                      {(event.status === "NeedsReview" || event.status === "needs_review") && event.retryable &&
                        <Button size="sm" variant="outline" className="rounded-lg" disabled={postingRetry.isPending} onClick={() => postingRetry.mutate(eventId)}>
                          {postingRetry.isPending ? "Retrying…" : "Retry posting"}
                        </Button>}
                    </div>
                  </div>
                  {expanded && (
                    <div id={detailsId} className="mt-3 space-y-2 border-t pt-3">
                      <div className="grid grid-cols-1 gap-2 rounded-lg bg-muted/40 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                        <div><span className="text-muted-foreground">Source record: </span><strong>{details.reference || event.source_id || "Unknown"}</strong></div>
                        {details.sourceId && <div><span className="text-muted-foreground">Record ID: </span>{details.sourceId}</div>}
                        {details.counterparty && <div><span className="text-muted-foreground">Supplier: </span>{details.counterparty}</div>}
                        {details.branch && <div><span className="text-muted-foreground">Branch: </span>{details.branch}</div>}
                        {details.date && <div><span className="text-muted-foreground">Date: </span>{String(details.date).slice(0, 10)}</div>}
                        {details.sourceStatus && <div><span className="text-muted-foreground">Source status: </span>{details.sourceStatus}</div>}
                        <div>
                          <span className="text-muted-foreground">{details.amountLabel || "Source value"}: </span>
                          <strong>{details.amount == null ? "Not calculated" : `BHD ${Number(details.amount).toFixed(3)}`}</strong>
                          {details.amountState === "reference_only" && <span className="ml-1 text-xs text-amber-700">(not posted)</span>}
                        </div>
                        {details.amountNote && <p className="text-xs text-amber-700 sm:col-span-2 lg:col-span-3">{details.amountNote}</p>}
                      </div>
                      {details.account && (
                        <div className="rounded-lg border px-3 py-2 text-sm">
                          <span className="text-muted-foreground">{details.accountCorrection ? "Finance posting account: " : "Receipt account: "}</span>
                          <strong>{details.account.name || "Unnamed account"}</strong>
                          {details.account.code && <span> · {details.account.code}</span>}
                          {details.account.type && <span> · {details.account.type}</span>}
                          <span> · {details.account.isGroup ? "Group account" : "Posting account"}</span>
                          {details.account.status && <span> · {details.account.status}</span>}
                        </div>
                      )}
                      {details.originalAccount && (
                        <div className="rounded-lg border border-muted px-3 py-2 text-sm">
                          <span className="text-muted-foreground">Original GRN account: </span>
                          <strong>{details.originalAccount.name || "Unnamed account"}</strong>
                          {details.originalAccount.code && <span> · {details.originalAccount.code}</span>}
                          {details.originalAccount.type && <span> · {details.originalAccount.type}</span>}
                          <span> · {details.originalAccount.isGroup ? "Group account" : "Posting account"}</span>
                        </div>
                      )}
                      {items.length > 0 && (
                        <div className="rounded-lg border px-3 py-2">
                          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            {details.account ? "Receipt line items" : "Items requiring review"}
                          </p>
                          <div className="space-y-1 text-sm">
                            {items.map((item: any, index: number) => (
                              <div key={`${item.name}-${index}`} className="flex flex-wrap items-center gap-x-2">
                                <strong>{item.name}</strong>
                                {item.quantity != null && <span>{Number(item.quantity)} {item.unit || ""}</span>}
                                {item.unitCost != null && <span>× BHD {Number(item.unitCost).toFixed(3)}</span>}
                                {item.value != null && <span>= BHD {Number(item.value).toFixed(3)}</span>}
                                {item.note && <span className="text-xs text-amber-700">{item.note}</span>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2 text-sm">
                        <p><strong>Why it needs review: </strong>{guidance.why}</p>
                        <p className="mt-1"><strong>Suggested next step: </strong>{guidance.next}</p>
                        {details.accountCorrection && (
                          <p className="mt-1">
                            <strong>Correction recorded: </strong>
                            {details.accountCorrection.reason} · {details.accountCorrection.correctedBy}
                            {details.accountCorrection.correctedAt ? ` · ${String(details.accountCorrection.correctedAt).slice(0, 10)}` : ""}
                          </p>
                        )}
                      </div>
                      {(event.journalEntryId || event.journal_id) && <p className="text-xs text-muted-foreground">Journal: {event.journalEntryId || event.journal_id}</p>}
                    </div>
                  )}
                </div>
              </div>;
            })}
          </div>}
        </div>}
      </Card>

      <Dialog
        open={Boolean(accountCorrectionEvent)}
        onOpenChange={open => {
          if (open || correctGrnAccount.isPending) return;
          setAccountCorrectionEvent(null);
          setCorrectionAccountId("");
          setCorrectionReason("");
        }}
      >
        <DialogContent className="rounded-2xl sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>Correct GRN finance account</DialogTitle>
            <DialogDescription>
              {accountCorrectionEvent?.reviewDetails?.reference || "Posted GRN"} · {accountCorrectionEvent?.reviewDetails?.branch || "Branch unavailable"}
              . This records a finance-only correction; it does not edit the GRN or change inventory.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-sm">
              <p><strong>Current issue: </strong>{accountCorrectionEvent?.reviewDetails?.accountProblem}</p>
              <p className="mt-1">Choose an active posting account appropriate for this branch and enter the reason for the correction.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="grn-finance-correction-account">Correct finance account</Label>
              <SearchableSelect
                id="grn-finance-correction-account"
                value={correctionAccountId}
                onValueChange={setCorrectionAccountId}
                disabled={correctGrnAccount.isPending}
                options={[
                  { value: "", label: "Select a posting account…" },
                  ...receiptCorrectionAccounts.map(account => ({
                    value: String(account.id),
                    label: `${accountDisplayLabel(account)}`,
                    searchText: `${account.new_code ?? ""} ${account.code} ${account.name}`,
                  })),
                ]}
                placeholder="Select a posting account…"
                searchPlaceholder="Search account code or name…"
                className="h-10 rounded-lg text-left"
                aria-label="Correct finance account"
              />
              {receiptCorrectionAccounts.length === 0 && (
                <p className="text-xs text-destructive">No eligible active posting account is available for this branch. Ask Finance to configure one first.</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="grn-finance-correction-reason">Correction reason</Label>
              <textarea
                id="grn-finance-correction-reason"
                className="min-h-24 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                value={correctionReason}
                onChange={event => setCorrectionReason(event.target.value)}
                maxLength={1000}
                placeholder="Explain why the finance account is being changed"
                disabled={correctGrnAccount.isPending}
              />
              <p className="text-xs text-muted-foreground">This reason and the account change will be recorded in the audit log.</p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAccountCorrectionEvent(null)}
              disabled={correctGrnAccount.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!correctionAccountId || correctionReason.trim().length < 8 || correctGrnAccount.isPending}
              onClick={() => {
                if (!accountCorrectionEvent) return;
                correctGrnAccount.mutate({
                  eventId: String(accountCorrectionEvent.id),
                  accountId: correctionAccountId,
                  reason: correctionReason.trim(),
                });
              }}
            >
              {correctGrnAccount.isPending ? "Saving…" : "Save correction"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Filters */}
      <section aria-label="Account filters" className="rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="flex items-center gap-2 lg:mr-1 lg:pb-1">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ListFilter className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold">Filter accounts</p>
              <p className="text-xs text-muted-foreground">Narrow the account list</p>
            </div>
          </div>

          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Account type
              <select
                aria-label="Filter by account type"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                value={filterType}
                onChange={event => setFilterType(event.target.value)}
              >
                <option value="">All types</option>
                {ACCOUNT_TYPES.map(type => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Classification
              <select
                aria-label="Filter by classification"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                value={filterClassification}
                onChange={event => setFilterClassification(event.target.value)}
              >
                <option value="">All classifications</option>
                {classificationOptions.map(option => <option key={option}>{option}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Status
              <select
                aria-label="Filter by status"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                value={filterStatus}
                onChange={event => setFilterStatus(event.target.value)}
              >
                <option value="">All statuses</option>
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 lg:pb-0.5">
            {(filterType || filterStatus || typeCardFilter || filterClassification) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setFilterType("");
                  setFilterStatus("");
                  setFilterClassification("");
                  setTypeCardFilter(null);
                }}
                className="h-9 gap-1.5 bg-background"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Clear filters
              </Button>
            ) : <span />}
            <span className="whitespace-nowrap rounded-full bg-muted px-3 py-1.5 text-xs font-semibold text-foreground">
              {filteredPostingCount} account{filteredPostingCount !== 1 ? "s" : ""}
            </span>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 border-t border-border/70 pt-3 text-xs leading-5 text-muted-foreground">
          <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p>Select a posting account name to view its posted balance history and linked GRNs. Group balances are the totals of the accounts below them.</p>
        </div>
      </section>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading accounts…</div>
      ) : accountsError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the chart of accounts. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2.5">
            <p className="text-xs text-muted-foreground">
              Class (L1) → Group (L2) → Account Head (L3) → Posting account (L4). {hasTreeFilter ? "Filtered results keep their parent groups." : ""}
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" className="h-8" data-testid="button-expand-all"
                disabled={hasTreeFilter}
                onClick={() => setExpandedNodes(Object.fromEntries(groupIds.map(id => [id, true])))}>Expand all</Button>
              <Button type="button" variant="outline" size="sm" className="h-8" data-testid="button-collapse-all"
                disabled={hasTreeFilter}
                onClick={() => setExpandedNodes({})}>Collapse all</Button>
            </div>
          </div>
          <CoaTreeTable
            nodes={filteredTree}
            expanded={expandedNodes}
            forceExpanded={hasTreeFilter}
            onToggle={(id, open) => setExpandedNodes(current => ({ ...current, [id]: open }))}
            typeColors={TYPE_COLORS}
            onOpenDetails={setSelectedAccountForNotes}
            onEdit={openEdit}
            onToggleStatus={acc => statusMutation.mutate({ id: acc.id, status: acc.status === "Active" ? "Inactive" : "Active" })}
            onDeactivate={acc => setDeleteId(acc.id)}
            onAddChild={openCreateChild}
            onHistory={setHistoryAccount}
            onDimensions={setDimensionsAccount}
          />
        </Card>
      )}
      {accountsError && raw !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh the chart of accounts. Showing the last loaded data.</p>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={createOpen || !!editAccount} onOpenChange={o => { if(!o){setCreateOpen(false);setEditAccount(null);} }}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editAccount ? "Edit Account" : "Add Account"}</DialogTitle>
            <DialogDescription>{editAccount ? `Editing ${accountDisplayLabel(editAccount)}` : "Create a class, group, account head or posting account in the chart of accounts."}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Account role *</Label>
              <select aria-label="Account role" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={String(form.isGroupAccount)}
                onChange={e=>setForm(f=>({...f,isGroupAccount:e.target.value==="true",parentId:"",classification:""}))}>
                <option value="false">Posting account (level 4)</option><option value="true">Summary group (levels 1–3)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <select aria-label="Account status" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}><option>Active</option><option>Inactive</option></select>
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label>{form.isGroupAccount ? "Parent class or group" : "Parent account head *"}</Label>
              <p className="text-xs text-muted-foreground">
                Level {levelFor(form.parentId || null)} · {LEVEL_NAMES[levelFor(form.parentId || null)] ?? "Account"} ·{" "}
                {form.isGroupAccount
                  ? "Leave empty to create a class (level 1); choose a class for a group (level 2) or a group for an account head (level 3)."
                  : "Posting accounts sit under an account head (level 3) and take its account type."}
                {editAccount ? " Changing the parent moves the account; posted history stays on the same account." : ""}
              </p>
              <SearchableSelect
                value={form.parentId}
                onValueChange={value=>{
                  const parent = accounts.find(a => String(a.id) === value);
                  const inheritType = Boolean(parent && levelOf(parent) >= 2);
                  setForm(f=>({...f,parentId:value,
                    type: inheritType ? parent.type : f.type,
                    classification: inheritType ? parent.classification || (f.type === parent.type ? f.classification : "") : f.classification }));
                }}
                options={[
                  ...(form.isGroupAccount ? [{ value: "", label: "None — class (level 1)" }] : []),
                  ...accounts
                    .filter(a => a.id !== editAccount?.id && isGroupNode(a) && a.status === "Active" &&
                      (form.isGroupAccount ? [1, 2].includes(levelOf(a)) : levelOf(a) === 3) &&
                      (!editAccount || levelOf(a) === 1 || a.type === editAccount.type) &&
                      [form.branch, "All Branches"].includes(a.branch))
                    .map(a => {
                      const ancestors: string[] = [];
                      let ancestor = accounts.find(c => String(c.id) === String(getParentId(a)));
                      while (ancestor && ancestors.length < 3) {
                        ancestors.unshift(ancestor.name);
                        ancestor = accounts.find(c => String(c.id) === String(getParentId(ancestor)));
                      }
                      const label = [...ancestors, a.name].join(" › ");
                      return { value: String(a.id), label: `${label}${a.new_code ? ` (${a.new_code})` : ""}`, searchText: `${label} ${a.new_code ?? ""}` };
                    }),
                ]}
                placeholder={form.isGroupAccount ? "None — class (level 1)" : "Choose an account head"}
                searchPlaceholder="Search groups…"
                className="h-10 rounded-lg text-left"
                aria-label="Parent account"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Account Name *</Label>
              <Input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="Account name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>New Code *</Label>
              <Input aria-label="New code" value={form.newCode} inputMode="numeric" onChange={e=>setForm(f=>({...f,newCode:e.target.value}))}
                placeholder="6 digits, e.g. 120101" className="rounded-xl font-mono"/>
              <p className="text-xs text-muted-foreground">Unique 6 digits that start with the parent's code: class 100000 · group 120000 · head 120100 · posting 120101.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Client Current Code{editAccount ? " *" : ""}</Label>
              <Input aria-label="Client current code" value={form.code} onChange={e=>setForm(f=>({...f,code:e.target.value}))}
                placeholder={editAccount ? "" : "Optional — defaults to the new code"} className="rounded-xl font-mono"/>
              <p className="text-xs text-muted-foreground">The client's existing code, kept so reports and references keyed on it still work.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <select aria-label="Account type" className="w-full border rounded-lg px-3 py-2 text-sm bg-background disabled:opacity-70" value={form.type}
                disabled={typeFromParent}
                onChange={e=>setForm(f=>({...f,type:e.target.value,classification:"",parentId:typeFromParent ? "" : f.parentId}))}>
                {ACCOUNT_TYPES.map(t=><option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Classification{form.isGroupAccount ? " (optional)" : " *"}</Label>
              <select aria-label="Classification" className="w-full border rounded-lg px-3 py-2 text-sm bg-background disabled:opacity-70" value={form.classification}
                onChange={e=>setForm(f=>({...f,classification:e.target.value}))}>
                <option value="">{form.isGroupAccount ? "None — summary group" : "Select classification"}</option>
                {(classifications[form.type] || []).map(c=><option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label>Branch</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.branch} onChange={e=>setForm(f=>({...f,branch:e.target.value}))}>
                {editAccount && !ACCOUNT_BRANCHES.includes(editAccount.branch) &&
                  <option value={editAccount.branch}>{editAccount.branch} (retained linked account)</option>}
                {ACCOUNT_BRANCHES.map(branch => <option key={branch} value={branch}>{branch}</option>)}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>{setCreateOpen(false);setEditAccount(null);}} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending||updateMutation.isPending} className="rounded-xl">
              {createMutation.isPending||updateMutation.isPending?"Saving…":editAccount?"Update Account":"Create Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteId} onOpenChange={o=>!o&&setDeleteId(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Deactivate Account</DialogTitle>
            <DialogDescription>The account and its history will be retained. Inactive accounts cannot receive new postings.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setDeleteId(null)} className="rounded-xl">Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending} className="rounded-xl">
              {deleteMutation.isPending?"Deactivating…":"Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AccountGoodsReceiptsDialog account={selectedAccountForNotes} onClose={() => setSelectedAccountForNotes(null)} />
      <AccountHistoryDialog account={historyAccount} accounts={accounts} onClose={() => setHistoryAccount(null)} />
      <AccountDimensionsDialog account={dimensionsAccount} onClose={() => setDimensionsAccount(null)} />
      <FinancialDimensionsDialog open={dimensionsOpen} onClose={() => setDimensionsOpen(false)} />
    </div>
  );
}
