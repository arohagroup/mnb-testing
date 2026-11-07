import { useState, useMemo, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Search, Plus, Edit2, Trash2, Power, Eye, Download, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { LOCATION_NAMES } from "@/context/location-context";
import { AccountGoodsReceiptsDialog } from "./account-goods-receipts-dialog";
import { PosAccountingReadiness } from "./pos-accounting-readiness";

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
const emptyForm = () => ({ code:"", name:"", type:"Assets", classification:"", isGroupAccount:false, status:"Active", parentId:"", branch:"All Branches" });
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
type FirstEligibleMappingAssignment = { branch: string; field: string; account: string };
type FirstEligibleMappingPlan = {
  mappings: Record<string, any>;
  assignments: FirstEligibleMappingAssignment[];
  unresolved: Array<{ branch: string; field: string }>;
  branchCount: number;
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
  const [showRetainedAccounts, setShowRetainedAccounts] = useState(false);
  const [typeCardFilter, setTypeCardFilter] = useState<string|null>(null);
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
  const [accountCorrectionEvent, setAccountCorrectionEvent] = useState<any | null>(null);
  const [correctionAccountId, setCorrectionAccountId] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const accounts: any[] = Array.isArray(raw) ? raw : [];
  const [mappingForm, setMappingForm] = useState<Record<string, any>>({});
  const [mappingBranch, setMappingBranch] = useState("");
  const mappingEditorRef = useRef<HTMLDivElement>(null);
  const selectedMappings = mappingBranch ? mappingForm.branchMappings?.[mappingBranch] || {} : mappingForm;
  const updateSelectedMappings = (update: (previous: Record<string, any>) => Record<string, any>) =>
    setMappingForm(previous => mappingBranch
      ? { ...previous, branchMappings: { ...previous.branchMappings, [mappingBranch]: update(previous.branchMappings?.[mappingBranch] || {}) } }
      : update(previous));
  const [mappingError, setMappingError] = useState("");
  const [firstEligibleMappingPlan, setFirstEligibleMappingPlan] = useState<FirstEligibleMappingPlan | null>(null);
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
      setMappingError("");
      setFirstEligibleMappingPlan(null);
      toast({ title: "Account mappings saved" });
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
  const filtered = useMemo(() => visibleAccounts.filter(a => {
    const q = search.toLowerCase();
    if (q && !(a.code||"").toLowerCase().includes(q) && !(a.name||"").toLowerCase().includes(q)) return false;
    if (typeCardFilter && a.type !== typeCardFilter) return false;
    if (filterType   && a.type   !== filterType)   return false;
    if (filterStatus && a.status !== filterStatus) return false;
    return true;
  }).sort((a,b)=>(a.code||"").localeCompare(b.code)), [visibleAccounts, search, typeCardFilter, filterType, filterStatus]);

  const stats = {
    total: visibleAccounts.length,
    active: visibleAccounts.filter(a=>a.status==="Active").length,
    assets: visibleAccounts.filter(a=>a.type==="Assets").length,
    liabilities: visibleAccounts.filter(a=>a.type==="Liabilities").length,
    revenue: visibleAccounts.filter(a=>a.type==="Revenue").length,
    expenses: visibleAccounts.filter(a=>a.type==="Expenses").length,
  };

  const openCreate = () => { setForm(emptyForm()); setCreateOpen(true); };
  const openEdit   = (acc:any) => {
    setForm({ code:acc.code, name:acc.name, type:acc.type, classification:acc.classification||"", isGroupAccount:!!acc.is_group_account, status:acc.status, parentId:getParentId(acc)||"", branch:acc.branch });
    setEditAccount(acc);
  };

  const handleSave = () => {
    if (!form.code.trim() || !form.name.trim() || !form.classification) {
      toast({ title: "Validation Error", description: "Account Code, Name and Classification are required.", variant: "destructive" }); return;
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
  const buildFirstEligibleMappingPlan = (): FirstEligibleMappingPlan => {
    const mappings = JSON.parse(JSON.stringify(mappingData ?? {})) as Record<string, any>;
    const branchOverrides = mappings.branchMappings && typeof mappings.branchMappings === "object"
      ? { ...mappings.branchMappings }
      : {};
    const assignments: FirstEligibleMappingAssignment[] = [];
    const unresolved: Array<{ branch: string; field: string }> = [];
    const expenseCategoriesForAllBranches = Array.from(new Set([
      ...configuredExpenseCategories,
      ...Object.keys(mappings.expenseCategoryAccounts ?? {}),
      ...Object.values(branchOverrides).flatMap((scope: any) => Object.keys(scope?.expenseCategoryAccounts ?? {})),
    ]));
    const purchaseCategoriesForAllBranches = Array.from(new Set([
      ...configuredPurchaseCategories,
      ...Object.keys(mappings.purchaseCategoryAccounts ?? {}),
      ...Object.values(branchOverrides).flatMap((scope: any) => Object.keys(scope?.purchaseCategoryAccounts ?? {})),
    ]));

    for (const branch of mappingBranches) {
      const scope = { ...(branchOverrides[branch] ?? {}) };
      const eligibleForBranch = leafAccounts.filter(account => [branch, "All Branches"].includes(account.branch));
      const fill = (
        field: string,
        label: string,
        allowedTypes: string[],
        constraint?: (account: any) => boolean,
      ) => {
        if (scope[field]) return;
        const account = eligibleForBranch.find(candidate =>
          allowedTypes.includes(candidate.type) && (!constraint || constraint(candidate)),
        );
        if (!account) {
          unresolved.push({ branch, field: label });
          return;
        }
        scope[field] = String(account.id);
        assignments.push({ branch, field: label, account: `${account.code} — ${account.name}` });
      };
      const fillNested = (
        group: string,
        key: string,
        label: string,
        allowedTypes: string[],
        constraint?: (account: any) => boolean,
      ) => {
        const values = { ...(scope[group] ?? {}) };
        if (values[key]) return;
        const account = eligibleForBranch.find(candidate =>
          allowedTypes.includes(candidate.type) && (!constraint || constraint(candidate)),
        );
        if (!account) {
          unresolved.push({ branch, field: label });
          return;
        }
        values[key] = String(account.id);
        scope[group] = values;
        assignments.push({ branch, field: label, account: `${account.code} — ${account.name}` });
      };

      for (const [field, type] of Object.entries(MAPPING_TYPES)) {
        fill(
          field,
          MAPPING_LABELS[field] || field,
          [type],
          field === "fixedAssets" ? account => account.classification === "Fixed Assets" : undefined,
        );
      }
      fill("vatInputControl", "Input VAT control", ["Assets"]);
      for (const bank of bankAccounts) {
        fillNested("bankAccounts", String(bank.id), `Bank ${bank.code || bank.name || bank.id}`, ["Assets"]);
      }
      for (const [id, label] of paymentOptions) {
        fillNested(
          "paymentMethodAccounts",
          String(id),
          `Payment ${label}`,
          id === "pm-6" ? ["Assets", "Liabilities"] : ["Assets"],
        );
      }
      for (const category of expenseCategoriesForAllBranches) {
        fillNested("expenseCategoryAccounts", category, `Expense ${category}`, ["Expenses"]);
      }
      for (const category of purchaseCategoriesForAllBranches) {
        fillNested(
          "purchaseCategoryAccounts",
          category,
          `Purchase ${category}`,
          ["Assets", "Cost of Goods Sold", "Expenses"],
        );
      }
      branchOverrides[branch] = scope;
    }

    if (Object.keys(branchOverrides).length) mappings.branchMappings = branchOverrides;
    return { mappings, assignments, unresolved, branchCount: mappingBranches.length };
  };
  const unavailableOption = (value: string, eligibleAccounts: any[]) => {
    if (!value || eligibleAccounts.some(account => String(account.id) === value)) return null;
    const account = accounts.find(candidate => String(candidate.id) === value);
    const label = account
      ? `${account.code} — ${account.name} (not eligible for this mapping)`
      : `Missing account record (${value})`;
    return <option value={value} key={`unavailable-${value}`}>{label}</option>;
  };
  const accountSelect = (field: string, value: string, onChange: (value: string) => void, allowedTypes = mappingTypesFor(field)) => {
    const eligibleAccounts = mappingAccounts.filter(a => allowedTypes.includes(a.type));
    return (
      <select className="w-full border rounded-lg px-3 py-2 bg-background" value={value || ""} onChange={e => onChange(e.target.value)}>
        <option value="">Not configured</option>
        {unavailableOption(value, eligibleAccounts)}
        {eligibleAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
      </select>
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
          setMappingBranch(branch);
          mappingEditorRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
        }}
      />}

      <Card id="finance-account-mappings" ref={mappingEditorRef} className="rounded-2xl border p-5 scroll-mt-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="font-semibold">Finance account mappings</h2>
            <p className="text-sm text-muted-foreground">Choose active leaf accounts for automated finance postings. No defaults are assumed.</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              data-testid="button-fill-first-eligible-mappings"
              onClick={() => setFirstEligibleMappingPlan(buildFirstEligibleMappingPlan())}
              disabled={mappingMutation.isPending || mappingsLoading || mappingsError || accountsError || branchesLoading || branchesError}
              className="rounded-xl"
            >
              Fill blanks with first eligible
            </Button>
            <Button onClick={() => {
              mappingMutation.mutate(cleanMappingForm(mappingForm));
            }} disabled={mappingMutation.isPending || mappingsLoading || mappingsError} className="rounded-xl" data-testid="button-save-finance-mappings">
              {mappingMutation.isPending ? "Saving…" : "Save mappings"}
            </Button>
          </div>
        </div>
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
              <select data-testid={`select-mapping-${field}`} className="w-full border rounded-lg px-3 py-2 bg-background" value={selectedMappings[field] || ""}
                onChange={e => updateSelectedMappings(prev => ({ ...prev, [field]: e.target.value || undefined }))}>
                <option value="">Not configured</option>
                {unavailableOption(selectedMappings[field], eligibleAccounts)}
                {eligibleAccounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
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
                  <select className="w-full border rounded-lg px-3 py-2 bg-background" value={(selectedMappings.bankAccounts || {})[bank.id] || ""}
                    onChange={e => setNestedMapping("bankAccounts", bank.id, e.target.value)}>
                    <option value="">Not configured</option>
                    {unavailableOption((selectedMappings.bankAccounts || {})[bank.id], mappingAccounts.filter(a => a.type === "Assets"))}
                    {mappingAccounts.filter(a => a.type === "Assets").map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                  </select>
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
      </Card>

      <Card className="rounded-2xl border p-5">
        <div className="mb-4">
          <h2 className="font-semibold">Posting review</h2>
          <p className="text-sm text-muted-foreground">Events requiring review before they can affect the ledger.</p>
        </div>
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
                          {details.account.branch && <span> · {details.account.branch}</span>}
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
              <select
                id="grn-finance-correction-account"
                className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
                value={correctionAccountId}
                onChange={event => setCorrectionAccountId(event.target.value)}
                disabled={correctGrnAccount.isPending}
              >
                <option value="">Select a posting account…</option>
                {receiptCorrectionAccounts.map(account => (
                  <option key={account.id} value={account.id}>
                    {account.code} — {account.name} · {account.type} · {account.branch || "Shared"}
                  </option>
                ))}
              </select>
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
      <div className="flex flex-wrap gap-3 items-center">
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterType} onChange={e=>setFilterType(e.target.value)}>
          <option value="">All Types</option>
          {ACCOUNT_TYPES.map(t=><option key={t}>{t}</option>)}
        </select>
        <select className="border rounded-xl px-3 py-2 text-sm bg-background" value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option>Active</option><option>Inactive</option>
        </select>
        {(filterType||filterStatus||typeCardFilter) && (
          <button onClick={()=>{setFilterType("");setFilterStatus("");setTypeCardFilter(null);}} className="text-sm text-muted-foreground underline">Clear</button>
        )}
        <span className="text-sm text-muted-foreground ml-auto">{filtered.length} account{filtered.length!==1?"s":""}</span>
      </div>
      <p className="text-xs text-muted-foreground -mt-4">Select an account name to see GRNs linked to it or included in its posted journal activity.</p>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading accounts…</div>
      ) : accountsError && raw === undefined ? (
        <Card role="alert" className="rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          Unable to load the chart of accounts. Please try again.
        </Card>
      ) : (
        <Card className="rounded-2xl border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  {["Code","Account Name","Type","Classification","Parent Account","Branch","Balance","Status","Actions"].map(h=>(
                    <th key={h} className="px-4 py-3 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length===0 ? (
                  <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No accounts found</td></tr>
                ) : filtered.map((acc:any) => (
                  <tr key={acc.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-primary">{acc.code}</td>
                    <td className="px-4 py-3 font-medium" style={{paddingLeft:16+12*(levelFor(getParentId(acc))-1)}}>
                      <button
                        type="button"
                        aria-label={`View goods receipt notes for ${acc.name}`}
                        onClick={() => setSelectedAccountForNotes(acc)}
                        className="text-left hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
                      >
                        {acc.name}
                      </button>
                      <p className="text-xs text-muted-foreground">{acc.is_group_account ? "Group" : "Posting"} · Level {levelFor(getParentId(acc))} · Created {acc.created_date}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-xs ${TYPE_COLORS[acc.type]||""}`}>{acc.type}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">{acc.classification || "Needs classification review"}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{getParentName(getParentId(acc))}</td>
                    <td className="px-4 py-3 text-xs">{acc.branch}</td>
                    <td className="px-4 py-3 font-semibold">BHD {Number(acc.balance).toFixed(3)}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={`text-xs ${acc.status==="Active"?"bg-emerald-100 text-emerald-700 border-emerald-200":"bg-slate-100 text-slate-600"}`}>
                        {acc.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" onClick={()=>openEdit(acc)} className="h-7 w-7"><Edit2 className="w-3.5 h-3.5"/></Button>
                        <Button size="icon" variant="ghost" onClick={()=>statusMutation.mutate({id:acc.id,status:acc.status==="Active"?"Inactive":"Active"})} className="h-7 w-7">
                          <Power className="w-3.5 h-3.5"/>
                        </Button>
                        <Button size="icon" variant="ghost" onClick={()=>setDeleteId(acc.id)} className="h-7 w-7 text-destructive hover:text-destructive"><Trash2 className="w-3.5 h-3.5"/></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
            <DialogDescription>{editAccount ? `Editing ${editAccount.code} — ${editAccount.name}` : "Create a new account in the chart of accounts."}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Account Code *</Label>
              <Input value={form.code} onChange={e=>setForm(f=>({...f,code:e.target.value}))} placeholder="e.g. 1001" className="rounded-xl"/>
              <p className="text-xs text-muted-foreground">The same account code can be used at different branches.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Account Name *</Label>
              <Input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="Account name" className="rounded-xl"/>
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value,classification:"",parentId:""}))}>
                {ACCOUNT_TYPES.map(t=><option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Classification *</Label>
              <select aria-label="Classification" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.classification} onChange={e=>setForm(f=>({...f,classification:e.target.value}))}>
                <option value="">Select classification</option>
                {(classifications[form.type] || []).map(c=><option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Account role *</Label>
              <select aria-label="Account role" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={String(form.isGroupAccount)} onChange={e=>setForm(f=>({...f,isGroupAccount:e.target.value==="true"}))}>
                <option value="false">Posting / Leaf account</option><option value="true">Group account</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <select aria-label="Account status" className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}><option>Active</option><option>Inactive</option></select>
            </div>
            <div className="space-y-1.5">
              <Label>Parent Account</Label>
              <p className="text-xs text-muted-foreground">Account Level: {levelFor(form.parentId || null)} (from parent)</p>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background" value={form.parentId} onChange={e=>setForm(f=>({...f,parentId:e.target.value}))}>
                <option value="">None (top-level)</option>
                {accounts.filter(a=>a.id!==editAccount?.id && a.is_group_account && a.status==="Active" && a.type===form.type && [form.branch,"All Branches"].includes(a.branch)).map(a=><option key={a.id} value={a.id}>{a.code} — {a.name} · {a.branch}</option>)}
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

      <Dialog open={!!firstEligibleMappingPlan} onOpenChange={open => !open && setFirstEligibleMappingPlan(null)}>
        <DialogContent className="max-w-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle>Fill blank branch mappings?</DialogTitle>
            <DialogDescription>
              This will save {firstEligibleMappingPlan?.assignments.length ?? 0} blank mappings across {firstEligibleMappingPlan?.branchCount ?? 0} branches using the first eligible account in each dropdown. Existing mappings are preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 overflow-y-auto space-y-3 text-sm">
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
              Account type and branch eligibility are checked, but the first account’s name may not match the mapping’s business purpose. Since this preview is connected to live accounting, saving can affect future automatic postings and reports.
            </p>
            {Boolean(firstEligibleMappingPlan?.assignments.length) && (
              <div>
                <p className="font-medium mb-1">First assignments to be saved</p>
                <ul className="list-disc pl-5 space-y-1">
                  {firstEligibleMappingPlan?.assignments.slice(0, 8).map((assignment, index) => (
                    <li key={`${assignment.branch}-${assignment.field}-${index}`}>
                      {assignment.branch} · {assignment.field}: {assignment.account}
                    </li>
                  ))}
                  {(firstEligibleMappingPlan?.assignments.length ?? 0) > 8 && (
                    <li>and {(firstEligibleMappingPlan?.assignments.length ?? 0) - 8} more</li>
                  )}
                </ul>
              </div>
            )}
            {Boolean(firstEligibleMappingPlan?.unresolved.length) && (
              <div>
                <p className="font-medium mb-1">
                  {firstEligibleMappingPlan?.unresolved.length} fields have no eligible account and will remain unconfigured
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  {firstEligibleMappingPlan?.unresolved.slice(0, 8).map((item, index) => (
                    <li key={`${item.branch}-${item.field}-${index}`}>{item.branch} · {item.field}</li>
                  ))}
                  {(firstEligibleMappingPlan?.unresolved.length ?? 0) > 8 && (
                    <li>and {(firstEligibleMappingPlan?.unresolved.length ?? 0) - 8} more</li>
                  )}
                </ul>
              </div>
            )}
            {!firstEligibleMappingPlan?.assignments.length && (
              <p>There are no blank mappings with an eligible account to fill.</p>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="button-cancel-first-eligible-mappings"
              onClick={() => setFirstEligibleMappingPlan(null)}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="button"
              data-testid="button-confirm-first-eligible-mappings"
              onClick={() => {
                if (firstEligibleMappingPlan?.assignments.length) {
                  mappingMutation.mutate(cleanMappingForm(firstEligibleMappingPlan.mappings));
                }
              }}
              disabled={!firstEligibleMappingPlan?.assignments.length || mappingMutation.isPending}
              className="rounded-xl"
            >
              {mappingMutation.isPending ? "Saving…" : "Fill and save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AccountGoodsReceiptsDialog account={selectedAccountForNotes} onClose={() => setSelectedAccountForNotes(null)} />
    </div>
  );
}
