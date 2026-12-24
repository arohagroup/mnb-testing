import { accountPaths, accountDisplayLabel } from "@/lib/account-hierarchy";
import { useEffect, useMemo, useState } from "react";
import { FileText, Pencil, Plus, Search, Trash2, Wallet } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { MonthlyTrendChart } from "@/components/finance/monthly-trend-chart";
import { useGridFilteredRows } from "@/hooks/use-grid-filtered-rows";
import { api } from "@/lib/api";

type VoucherLine = {
  id: string;
  date: string;
  expenseAccountId: string;
  description: string;
  reference: string;
  outlet: string;
  vatCode: "STANDARD" | "NO_VAT";
  amount: string;
};

type VoucherForm = {
  branch: string;
  date: string;
  pettyCashAccountId: string;
  reference: string;
  description: string;
  narration: string;
  lines: VoucherLine[];
};

type RefillForm = {
  branch: string;
  date: string;
  pettyCashAccountId: string;
  fundingAccountId: string;
  amount: string;
  transferReference: string;
  description: string;
};

const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const fmtBHD = (value: number) => `BHD ${Number(value || 0).toFixed(3)}`;
const makeLine = (date: string, vatCode: VoucherLine["vatCode"]): VoucherLine => ({
  id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
  date,
  expenseAccountId: "",
  description: "",
  reference: "",
  outlet: "",
  vatCode,
  amount: "",
});
const blankForm = (branch = "", vatCode: VoucherLine["vatCode"] = "NO_VAT"): VoucherForm => ({
  branch,
  date: today(),
  pettyCashAccountId: "",
  reference: "",
  description: "",
  narration: "",
  lines: [makeLine(today(), vatCode)],
});
const blankRefillForm = (branch = ""): RefillForm => ({
  branch,
  date: today(),
  pettyCashAccountId: "",
  fundingAccountId: "",
  amount: "",
  transferReference: "",
  description: "",
});
const accountName = accountDisplayLabel;
const isLeaf = (account: any) =>
  account && account.status === "Active" && !account.isGroupAccount && !account.is_group_account;

export default function PettyCashBulk() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [createOpen, setCreateOpen] = useState(false);
  const [refillOpen, setRefillOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"details" | "attachments">("details");
  const [form, setForm] = useState<VoucherForm>(() => blankForm());
  const [refillForm, setRefillForm] = useState<RefillForm>(() => blankRefillForm());
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [editingVoucherNo, setEditingVoucherNo] = useState<string | null>(null);

  const { data: rawVouchers, isLoading, isError } = useQuery({
    queryKey: ["petty-cash"],
    queryFn: api.pettyCash.list,
  });
  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    queryFn: api.config.branches,
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
  });
  const { data: mappings } = useQuery({
    queryKey: ["finance-account-mappings"],
    queryFn: api.finance.accountMappings,
    retry: false,
  });
  const { data: vatConfig, isError: vatConfigError, isLoading: vatConfigLoading } = useQuery({
    queryKey: ["petty-cash-config"],
    queryFn: api.pettyCash.config,
    retry: false,
  });
  const vouchers: any[] = Array.isArray(rawVouchers) ? rawVouchers : [];
  const standardVatRate = vatConfig?.vatRegistered ? Number(vatConfig.vatRate) : 0;
  const hasStandardVat = Number.isFinite(standardVatRate) && standardVatRate > 0;

  useEffect(() => {
    if (!form.branch && branches.length) {
      setForm((current) => ({ ...current, branch: branches[0] }));
    }
  }, [branches, form.branch]);

  const branchMappings = useMemo(() => {
    const stored: any = mappings ?? {};
    return {
      ...stored,
      ...(stored.branchMappings?.[form.branch] ?? {}),
    };
  }, [form.branch, mappings]);
  const refillBranchMappings = useMemo(() => {
    const stored: any = mappings ?? {};
    return { ...stored, ...(stored.branchMappings?.[refillForm.branch] ?? {}) };
  }, [mappings, refillForm.branch]);

  const paths = useMemo(() => accountPaths(accounts), [accounts]);
  const availableAccounts = useMemo(
    () => accounts.filter((account: any) =>
      isLeaf(account) && [form.branch, "All Branches"].includes(String(account.branch))),
    [accounts, form.branch],
  );
  const pettyCashAccounts = availableAccounts.filter((account: any) =>
    account.type === "Assets" &&
    (account.id === branchMappings.pettyCash || /petty\s*cash/i.test(String(account.name ?? ""))));
  const expenseAccounts = availableAccounts.filter((account: any) =>
    ["Expenses", "Cost of Goods Sold", "Other Expenses"].includes(String(account.type)));
  const refillAvailableAccounts = accounts.filter((account: any) =>
    isLeaf(account) && [refillForm.branch, "All Branches"].includes(String(account.branch)));
  const refillPettyCashAccounts = refillAvailableAccounts.filter((account: any) =>
    account.type === "Assets" &&
    (account.id === refillBranchMappings.pettyCash || /petty\s*cash/i.test(String(account.name ?? ""))));
  const mappedFundingIds = [
    refillBranchMappings.cashOnHand,
    ...Object.values(refillBranchMappings.bankAccounts ?? {}).flatMap((value: any) => Array.isArray(value) ? value : [value]),
  ].filter((id: any) => typeof id === "string" && id);
  const refillSourceAccounts = refillAvailableAccounts.filter((account: any) =>
    account.type === "Assets" &&
    account.id !== refillBranchMappings.pettyCash &&
    mappedFundingIds.includes(String(account.id)));

  const saveMutation = useMutation({
    mutationFn: async ({ id, action, data }: { id: string | null; action: "draft" | "submit"; data: any }) => {
      if (!id) return api.pettyCash.create(data);
      const saved = await api.pettyCash.update(id, { ...data, action: "draft" });
      if (action === "submit") {
        try {
          return await api.pettyCash.submit(id);
        } catch (error: any) {
          throw new Error(`${saved.no} was updated as a draft but could not be submitted. It remains editable. ${error.message}`);
        }
      }
      return saved;
    },
    onSuccess: async (result: any, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["petty-cash"] });
      setCreateOpen(false);
      setActiveTab("details");
      setForm(blankForm(branches[0] ?? "", hasStandardVat ? "STANDARD" : "NO_VAT"));
      setEditingVoucherId(null);
      setEditingVoucherNo(null);
      if (variables.action === "submit") {
        toast({ title: "Submitted for approval", description: `${result.no} is waiting for an authorized approver. Finance can post it after approval.` });
      } else if (variables.id) {
        toast({ title: "Draft updated", description: `${result.no} was saved. The ledger is unchanged.` });
      } else if (result.status === "Draft") {
        toast({ title: "Draft saved", description: `${result.no} is saved and has not changed the ledger.` });
      } else {
        toast({ title: "Submitted for approval", description: `${result.no} is waiting for an authorized approver. Finance can post it after approval.` });
      }
    },
    onError: async (error: any) => {
      await queryClient.invalidateQueries({ queryKey: ["petty-cash"] });
      toast({ title: "Could not save petty-cash voucher", description: error.message, variant: "destructive" });
    },
  });
  const submitDraftMutation = useMutation({
    mutationFn: api.pettyCash.submit,
    onSuccess: async (result: any) => {
      await queryClient.invalidateQueries({ queryKey: ["petty-cash"] });
      toast({ title: "Submitted for approval", description: `${result.no} is waiting for an authorized approver.` });
    },
    onError: (error: any) => toast({ title: "Could not submit draft", description: error.message, variant: "destructive" }),
  });
  const postApprovedMutation = useMutation({
    mutationFn: api.pettyCash.postApproved,
    onSuccess: async (result: any) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["petty-cash"] }),
        queryClient.invalidateQueries({ queryKey: ["journal-register"] }),
        queryClient.invalidateQueries({ queryKey: ["general-ledger"] }),
        queryClient.invalidateQueries({ queryKey: ["trial-balance"] }),
        queryClient.invalidateQueries({ queryKey: ["balance-sheet"] }),
        queryClient.invalidateQueries({ queryKey: ["pnl"] }),
        queryClient.invalidateQueries({ queryKey: ["vat-reports"] }),
      ]);
      if (result.postingStatus === "Posted") {
        toast({ title: "Voucher posted", description: `${result.no} is now in the ledger and reports.` });
      } else {
        toast({ title: "Posting needs review", description: result.postingReason || "Review the finance posting event before it appears in reports.", variant: "destructive" });
      }
    },
    onError: (error: any) => toast({ title: "Could not post approved voucher", description: error.message, variant: "destructive" }),
  });
  const deleteDraftMutation = useMutation({
    mutationFn: api.pettyCash.delete,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["petty-cash"] });
      toast({ title: "Draft deleted", description: "The unposted draft was removed." });
    },
    onError: (error: any) => toast({ title: "Could not delete draft", description: error.message, variant: "destructive" }),
  });
  const refillMutation = useMutation({
    mutationFn: async (data: RefillForm) => {
      const amount = Number(data.amount);
      const entry = await api.journalEntries.create({
        date: data.date,
        branch: data.branch,
        voucherType: "JV",
        referenceNo: data.transferReference.trim(),
        description: `Petty cash refill — ${data.description.trim()}`,
        lines: [
          { accountId: data.pettyCashAccountId, debit: amount, credit: 0 },
          { accountId: data.fundingAccountId, debit: 0, credit: amount },
        ],
      });
      try {
        await api.journalEntries.updateStatus(entry.id, { status: "Pending Approval" });
      } catch (error: any) {
        throw new Error(`Journal ${entry.no ?? entry.id} was saved as a draft but could not be submitted. Open Journal Entries and submit that draft. ${error.message}`);
      }
      return entry;
    },
    onSuccess: async (entry: any) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["journal-entries"] }),
        queryClient.invalidateQueries({ queryKey: ["journal-register"] }),
        queryClient.invalidateQueries({ queryKey: ["petty-cash"] }),
      ]);
      setRefillOpen(false);
      setRefillForm(blankRefillForm());
      toast({
        title: "Refill journal submitted",
        description: `${entry.no ?? entry.id} is awaiting approval. Finance posts it from Journal Entries after approval.`,
      });
    },
    onError: (error: any) => {
      queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
      toast({ title: "Could not submit refill journal", description: error.message, variant: "destructive" });
    },
  });

  const totals = useMemo(() => form.lines.reduce((sum, line) => {
    const amount = Number(line.amount || 0);
    const vat = line.vatCode === "STANDARD" && hasStandardVat
      ? Math.round((amount * standardVatRate / 100 + Number.EPSILON) * 1000) / 1000
      : 0;
    sum.net += Number.isFinite(amount) ? amount : 0;
    sum.vat += vat;
    sum.total += (Number.isFinite(amount) ? amount : 0) + vat;
    return sum;
  }, { net: 0, vat: 0, total: 0 }), [form.lines, hasStandardVat, standardVatRate]);

  const filtered = useMemo(() => (Array.isArray(rawVouchers) ? rawVouchers : []).filter((voucher: any) => {
    const query = search.trim().toLowerCase();
    const searchable = [voucher.no, voucher.description, voucher.reference, voucher.branch]
      .filter(Boolean).join(" ").toLowerCase();
    return (!query || searchable.includes(query)) &&
      (statusFilter === "All" || voucher.status === statusFilter);
  }), [rawVouchers, search, statusFilter]);
  const tableRows = useMemo(() => filtered.map((voucher: any) => ({
    ...voucher,
    refDesc: [voucher.reference, voucher.description].filter(Boolean).join(" · ") || "—",
    lineCountNum: Number(voucher.line_count ?? 0),
    vatNum: Number(voucher.vat_amount ?? 0),
    amountNum: Number(voucher.amount ?? 0),
    statusDisplay: voucher.status === "NeedsReview" ? "Needs Review" : voucher.status,
  })), [filtered]);
  const { filteredRows: chartRows, onGridApiReady } = useGridFilteredRows<any>(tableRows);
  const draftCount = vouchers.filter((voucher) => voucher.status === "Draft").length;
  const reviewCount = vouchers.filter((voucher) => voucher.status === "NeedsReview").length;
  const postedCount = vouchers.filter((voucher) => voucher.status === "Posted" || voucher.status === "Paid").length;
  const totalSpent = vouchers
    .filter((voucher) => voucher.status === "Posted" || voucher.status === "Paid")
    .reduce((sum, voucher) => sum + Number(voucher.amount || 0), 0);

  const openNewVoucher = () => {
    const branch = branches.includes(form.branch) ? form.branch : (branches[0] ?? "");
    const defaultPettyCashId = branchMappings.pettyCash ?? "";
    setEditingVoucherId(null);
    setEditingVoucherNo(null);
    setForm({
      ...blankForm(branch, hasStandardVat ? "STANDARD" : "NO_VAT"),
      pettyCashAccountId: defaultPettyCashId,
    });
    setActiveTab("details");
    setCreateOpen(true);
  };
  const openEditVoucher = (voucher: any) => {
    const date = String(voucher.date ?? today()).slice(0, 10);
    const savedLines = Array.isArray(voucher.lines) ? voucher.lines : [];
    const lines = savedLines.map((line: any, index: number) => {
      const lineDate = String(line.date ?? date).slice(0, 10);
      const savedVatCode = String(line.vatCode ?? line.vat_code ?? "").toUpperCase();
      return {
        id: String(line.id ?? `${voucher.id}-line-${index + 1}`),
        date: lineDate,
        expenseAccountId: String(line.expenseAccountId ?? line.expense_account_id ?? ""),
        description: String(line.description ?? ""),
        reference: String(line.reference ?? ""),
        outlet: String(line.outlet ?? ""),
        vatCode: (savedVatCode === "NO_VAT" ? "NO_VAT" : "STANDARD") as VoucherLine["vatCode"],
        amount: String(line.amount ?? ""),
      };
    });
    setEditingVoucherId(String(voucher.id));
    setEditingVoucherNo(String(voucher.no));
    setForm({
      branch: String(voucher.branch ?? ""),
      date,
      pettyCashAccountId: String(voucher.petty_cash_account_id ?? voucher.pettyCashAccountId ?? ""),
      reference: String(voucher.reference ?? ""),
      description: String(voucher.description ?? ""),
      narration: String(voucher.narration ?? ""),
      lines: lines.length ? lines : [makeLine(date, hasStandardVat ? "STANDARD" : "NO_VAT")],
    });
    setActiveTab("details");
    setCreateOpen(true);
  };
  const openRefill = () => {
    const branch = branches.includes(form.branch) ? form.branch : (branches[0] ?? "");
    const stored: any = mappings ?? {};
    const branchMapping = { ...stored, ...(stored.branchMappings?.[branch] ?? {}) };
    setRefillForm({
      ...blankRefillForm(branch),
      pettyCashAccountId: String(branchMapping.pettyCash ?? ""),
    });
    setRefillOpen(true);
  };
  const submitRefill = () => {
    const amount = Number(refillForm.amount);
    if (!refillForm.branch || !refillForm.date || !refillForm.pettyCashAccountId ||
        !refillForm.fundingAccountId || !refillForm.transferReference.trim() ||
        !refillForm.description.trim() || !Number.isFinite(amount) || amount <= 0) {
      toast({
        title: "Complete the refill details",
        description: "Choose the outlet and both accounts, and enter the completed transfer reference, description, and positive amount.",
        variant: "destructive",
      });
      return;
    }
    if (Math.abs(amount * 1000 - Math.round(amount * 1000)) > 0.000001) {
      toast({ title: "Invalid amount", description: "Refill amounts can have at most three decimal places.", variant: "destructive" });
      return;
    }
    refillMutation.mutate(refillForm);
  };

  const updateHeader = (key: keyof Omit<VoucherForm, "lines">, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };
  const updateLine = (id: string, key: keyof VoucherLine, value: string) => {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line) => line.id === id ? { ...line, [key]: value } : line),
    }));
  };
  const addLine = () => {
    setForm((current) => ({
      ...current,
      lines: [...current.lines, makeLine(current.date, hasStandardVat ? "STANDARD" : "NO_VAT")],
    }));
  };
  const removeLine = (id: string) => {
    setForm((current) => ({
      ...current,
      lines: current.lines.length > 1 ? current.lines.filter((line) => line.id !== id) : current.lines,
    }));
  };

  const saveVoucher = (action: "draft" | "submit") => {
    if (!form.branch || !form.date || !form.description.trim() || !form.pettyCashAccountId) {
      toast({
        title: "Complete the voucher header",
        description: "Choose a branch, date, petty-cash account, and voucher description.",
        variant: "destructive",
      });
      setActiveTab("details");
      return;
    }
    const incompleteLine = form.lines.find((line) =>
      !line.date || !line.expenseAccountId || !line.description.trim() ||
      !Number.isFinite(Number(line.amount)) || Number(line.amount) <= 0);
    if (incompleteLine) {
      toast({
        title: "Complete each expense row",
        description: "Every row needs a date, expense account, description, and positive amount.",
        variant: "destructive",
      });
      setActiveTab("details");
      return;
    }
    saveMutation.mutate({
      id: editingVoucherId,
      action,
      data: {
        action,
        branch: form.branch,
        date: form.date,
        pettyCashAccountId: form.pettyCashAccountId,
        reference: form.reference,
        description: form.description.trim(),
        narration: form.narration.trim(),
        currency: "BHD",
        lines: form.lines.map((line) => ({
          date: line.date,
          expenseAccountId: line.expenseAccountId,
          description: line.description.trim(),
          reference: line.reference.trim(),
          outlet: line.outlet.trim(),
          vatCode: line.vatCode,
          amount: Number(line.amount),
        })),
      },
    });
  };

  const vatLabel = hasStandardVat
    ? `VAT${String(standardVatRate).replace(/\.0+$/, "")}`
    : "No VAT configured";

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 p-4 pb-20 md:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Petty Cash</h1>
          <p className="mt-1 text-sm text-muted-foreground">Submit branch expenses for approval; Finance posts approved vouchers.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search petty-cash vouchers"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search vouchers..."
              className="pl-9"
            />
          </div>
          <Button variant="outline" onClick={openRefill} className="gap-2">
            <Wallet className="h-4 w-4" /> Record Refill
          </Button>
          <Button onClick={openNewVoucher} className="gap-2">
            <Plus className="h-4 w-4" /> New Voucher
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Total vouchers</div>
          <div className="mt-1 text-2xl font-semibold">{vouchers.length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Drafts</div>
          <div className="mt-1 text-2xl font-semibold">{draftCount}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Pending approval</div>
          <div className="mt-1 text-2xl font-semibold text-blue-700">{vouchers.filter((voucher) => voucher.status === "Pending Approval").length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Needs review</div>
          <div className="mt-1 text-2xl font-semibold text-amber-700">{reviewCount}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Posted total</div>
          <div className="mt-1 text-xl font-semibold text-emerald-700">{fmtBHD(totalSpent)}</div>
          <div className="mt-1 text-xs text-muted-foreground">{postedCount} posted/paid vouchers</div>
        </Card>
      </div>

      <MonthlyTrendChart title="Monthly Petty Cash Trend" rows={chartRows} />

      <div className="flex flex-wrap gap-2">
        {["All", "Draft", "Pending Approval", "Approved", "NeedsReview", "Posted", "Paid", "Rejected", "Returned"].map((status) => (
          <Button
            key={status}
            size="sm"
            variant={statusFilter === status ? "default" : "outline"}
            onClick={() => setStatusFilter(status)}
            className="rounded-full"
          >
            {status === "NeedsReview" ? "Needs Review" : status}
            {status === "All" ? ` (${vouchers.length})` : ""}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-muted-foreground">Loading vouchers...</div>
      ) : isError && rawVouchers === undefined ? (
        <Card role="alert" className="border-destructive/30 p-6 text-sm text-destructive">
          Unable to load petty-cash vouchers. Please try again.
        </Card>
      ) : (
        <Card className="overflow-hidden p-4">
          <DataTable
            data={tableRows}
            onGridApiReady={onGridApiReady}
            columns={[
              { field: "no", headerName: "Voucher No.", filterable: true, minWidth: 140, cellClass: "font-mono text-xs font-medium text-primary" },
              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 105 },
              { field: "branch", headerName: "Branch / Outlet", filterable: true, minWidth: 125 },
              { field: "refDesc", headerName: "Reference / Description", filterable: true, minWidth: 185, flex: 1.5 },
              { field: "lineCountNum", headerName: "Lines", dataType: "number", minWidth: 75, valueFormatter: ({ value }) => (Number(value) > 0 ? String(value) : "—") },
              { field: "vatNum", headerName: "VAT", dataType: "currency", minWidth: 110 },
              { field: "amountNum", headerName: "Total (BHD)", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
              {
                field: "statusDisplay",
                headerName: "Status",
                filterable: true,
                minWidth: 130,
                cellRenderer: ({ data: voucher }: { data?: any }) =>
                  voucher ? (
                    <Badge
                      variant="outline"
                      className={
                        voucher.status === "Draft" ? "bg-slate-100 text-slate-700" :
                        voucher.status === "NeedsReview" ? "bg-amber-100 text-amber-800" :
                        voucher.status === "Pending Approval" ? "bg-blue-100 text-blue-800" :
                        voucher.status === "Approved" ? "bg-violet-100 text-violet-800" :
                        voucher.status === "Rejected" ? "bg-red-100 text-red-700" :
                        voucher.status === "Returned" ? "bg-sky-100 text-sky-800" :
                        "bg-emerald-100 text-emerald-700"
                      }
                    >
                      {voucher.statusDisplay}
                    </Badge>
                  ) : null,
              },
              {
                colId: "actions",
                headerName: "Actions",
                sortable: false,
                excludeFromExport: true,
                minWidth: 195,
                cellRenderer: ({ data: voucher }: { data?: any }) => {
                  if (!voucher) return null;
                  if (String(voucher.status ?? "").trim().toLowerCase() === "draft") {
                    return (
                      <div className="flex items-center gap-1 h-full">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-xs"
                          aria-label={`Edit draft ${voucher.no}`}
                          onClick={() => openEditVoucher(voucher)}
                          disabled={saveMutation.isPending || submitDraftMutation.isPending || deleteDraftMutation.isPending}
                        >
                          <Pencil className="mr-1 h-3 w-3" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => submitDraftMutation.mutate(voucher.id)}
                          disabled={submitDraftMutation.isPending || deleteDraftMutation.isPending || saveMutation.isPending}
                        >
                          Submit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-xs"
                          onClick={() => {
                            if (window.confirm(`Delete unposted draft ${voucher.no}?`)) {
                              deleteDraftMutation.mutate(voucher.id);
                            }
                          }}
                          disabled={submitDraftMutation.isPending || deleteDraftMutation.isPending || saveMutation.isPending}
                        >
                          Delete
                        </Button>
                      </div>
                    );
                  }
                  if (voucher.status === "Approved") {
                    return (
                      <Button
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => {
                          if (window.confirm(`Post approved voucher ${voucher.no} for ${fmtBHD(Number(voucher.amount))} to the ${voucher.branch} ledger?`)) {
                            postApprovedMutation.mutate(voucher.id);
                          }
                        }}
                        disabled={postApprovedMutation.isPending}
                      >
                        Post
                      </Button>
                    );
                  }
                  return <span className="text-muted-foreground">—</span>;
                },
              },
            ]}
            pinnedBottomRowData={filtered.length > 0 ? [{
              refDesc: "Visible total",
              amountNum: filtered.reduce((sum, voucher) => sum + Number(voucher.amount || 0), 0),
            }] : undefined}
            exportFilename="petty_cash_vouchers"
            emptyMessage="No vouchers found."
            ariaLabel="Petty cash vouchers"
            getRowId={(row) => String(row.id)}
          />
        </Card>
      )}
      {isError && rawVouchers !== undefined && (
        <p role="status" className="text-sm text-amber-700">Could not refresh vouchers; showing the last loaded data.</p>
      )}

      <Dialog open={createOpen} onOpenChange={(open) => {
        setCreateOpen(open);
        if (!open) {
          setEditingVoucherId(null);
          setEditingVoucherNo(null);
        }
      }}>
        <DialogContent className="max-h-[90dvh] max-w-[1450px] overflow-y-auto p-0">
          <DialogHeader className="sticky top-0 z-20 flex flex-col gap-4 border-b bg-background px-5 py-4 sm:flex-row sm:items-center sm:justify-between md:px-7">
            <div>
                <DialogTitle className="flex items-center gap-2 text-xl">
                  <Wallet className="h-5 w-5" /> {editingVoucherId ? `Edit Draft ${editingVoucherNo ?? ""}` : "Petty Cash Voucher — Bulk Entry"}
              </DialogTitle>
              <DialogDescription className="mt-1">
                Save a draft or send it to an approver. Finance can post the voucher after approval.
              </DialogDescription>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" onClick={() => saveVoucher("draft")} disabled={saveMutation.isPending || vatConfigLoading || vatConfigError}>
                {saveMutation.isPending ? "Saving..." : editingVoucherId ? "Save Changes" : "Save Draft"}
              </Button>
              <Button onClick={() => saveVoucher("submit")} disabled={saveMutation.isPending || vatConfigLoading || vatConfigError}>
                {saveMutation.isPending ? "Submitting..." : "Submit for Approval"}
              </Button>
              <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={saveMutation.isPending}>Cancel</Button>
            </div>
          </DialogHeader>

          <div className="space-y-5 px-5 py-5 md:px-7">
            {vatConfigError && (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                Saved VAT settings could not be loaded. Configure VAT settings before saving a petty-cash voucher.
              </div>
            )}
            <div className="grid gap-4 rounded-lg border p-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Voucher No.</Label>
                <Input readOnly value={editingVoucherNo ?? "Generated when saved"} className="bg-muted/40" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-date">Voucher Date *</Label>
                <Input id="pc-date" type="date" value={form.date} onChange={(event) => updateHeader("date", event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-cash-account">Petty Cash Account *</Label>
                <SearchableSelect
                  id="pc-cash-account"
                  value={form.pettyCashAccountId}
                  onValueChange={(value) => updateHeader("pettyCashAccountId", value)}
                  options={[
                    { value: "", label: "Select petty-cash account..." },
                    ...pettyCashAccounts.map((account: any) => ({ value: String(account.id), label: accountName(account), description: paths.get(String(account.id)), searchText: `${account.new_code ?? account.newCode ?? ""} ${account.name ?? ""}` })),
                  ]}
                  placeholder="Select petty-cash account..."
                  searchPlaceholder="Search petty-cash accounts…"
                  className="h-10 rounded-md text-left"
                />
                {pettyCashAccounts.length === 0 && (
                  <p className="text-xs text-amber-700">No active asset account is available for this branch.</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-reference">Reference</Label>
                <Input id="pc-reference" value={form.reference} onChange={(event) => updateHeader("reference", event.target.value)} placeholder="Receipt / batch reference" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-branch">Branch / Outlet *</Label>
                <select
                  id="pc-branch"
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={form.branch}
                  onChange={(event) => {
                    const branch = event.target.value;
                    const override = (mappings as any)?.branchMappings?.[branch];
                    setForm((current) => ({
                      ...current,
                      branch,
                      pettyCashAccountId: override?.pettyCash ?? (mappings as any)?.pettyCash ?? "",
                      lines: current.lines.map((line) => ({ ...line, expenseAccountId: "" })),
                    }));
                  }}
                >
                  <option value="">Select branch...</option>
                  {branches.map((branch: string) => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Currency</Label>
                <Input readOnly value="BHD — Bahraini Dinar" className="bg-muted/40" />
              </div>
              <div className="space-y-1.5 md:col-span-2 xl:col-span-2">
                <Label htmlFor="pc-description">Voucher Description *</Label>
                <Input id="pc-description" value={form.description} onChange={(event) => updateHeader("description", event.target.value)} placeholder="e.g. Weekly petty-cash expenses" />
              </div>
            </div>

            <div className="flex gap-2 border-b">
              <button
                type="button"
                onClick={() => setActiveTab("details")}
                className={`border-b-2 px-4 py-2 text-sm font-medium ${activeTab === "details" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
              >
                Expense Details
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("attachments")}
                className={`border-b-2 px-4 py-2 text-sm font-medium ${activeTab === "attachments" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
              >
                Attachments
              </button>
            </div>

            {activeTab === "details" ? (
              <div className="space-y-4">
                <div className="native-table-scroll overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[1500px] text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        {["#", "Date", "Expense Account", "Description", "Reference", "Outlet / Cost Centre", "VAT Code", "Amount (BHD)", "VAT Amount", "Total (BHD)", ""].map((heading) => (
                          <th key={heading} className="whitespace-nowrap px-2 py-3 text-left font-semibold text-muted-foreground">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {form.lines.map((line, index) => {
                        const amount = Number(line.amount || 0);
                        const vatAmount = line.vatCode === "STANDARD" && hasStandardVat
                          ? Math.round((amount * standardVatRate / 100 + Number.EPSILON) * 1000) / 1000
                          : 0;
                        return (
                          <tr key={line.id}>
                            <td className="px-2 py-2 text-muted-foreground">{index + 1}</td>
                            <td className="px-2 py-2">
                              <Input aria-label={`Line ${index + 1} date`} type="date" value={line.date} onChange={(event) => updateLine(line.id, "date", event.target.value)} className="min-w-[140px]" />
                            </td>
                            <td className="px-2 py-2">
                              <SearchableSelect
                                aria-label={`Line ${index + 1} expense account`}
                                value={line.expenseAccountId}
                                onValueChange={(value) => updateLine(line.id, "expenseAccountId", value)}
                                options={[
                                  { value: "", label: "Choose expense account..." },
                                  ...expenseAccounts.map((account: any) => ({ value: String(account.id), label: accountName(account), description: paths.get(String(account.id)), searchText: `${account.new_code ?? account.newCode ?? ""} ${account.name ?? ""}` })),
                                ]}
                                placeholder="Choose expense account..."
                                searchPlaceholder="Search expense accounts…"
                                className="h-9 min-w-[230px] rounded-md text-left"
                              />
                            </td>
                            <td className="px-2 py-2"><Input aria-label={`Line ${index + 1} description`} value={line.description} onChange={(event) => updateLine(line.id, "description", event.target.value)} placeholder="Expense description" className="min-w-[190px]" /></td>
                            <td className="px-2 py-2"><Input aria-label={`Line ${index + 1} reference`} value={line.reference} onChange={(event) => updateLine(line.id, "reference", event.target.value)} placeholder="Reference" className="min-w-[120px]" /></td>
                            <td className="px-2 py-2">
                              <select
                                aria-label={`Line ${index + 1} outlet or cost centre`}
                                className="h-9 min-w-[150px] rounded-md border bg-background px-2"
                                value={line.outlet}
                                onChange={(event) => updateLine(line.id, "outlet", event.target.value)}
                              >
                                <option value="">Select outlet (optional)...</option>
                                {branches.map((branch: string) => (
                                  <option key={branch} value={branch}>{branch}</option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2 py-2">
                              <select
                                aria-label={`Line ${index + 1} VAT code`}
                                className="h-9 min-w-[120px] rounded-md border bg-background px-2"
                                value={line.vatCode}
                                onChange={(event) => updateLine(line.id, "vatCode", event.target.value)}
                              >
                                {hasStandardVat && <option value="STANDARD">{vatLabel}</option>}
                                <option value="NO_VAT">No VAT</option>
                              </select>
                            </td>
                            <td className="px-2 py-2"><Input aria-label={`Line ${index + 1} amount in BHD`} type="number" min="0.001" step="0.001" value={line.amount} onChange={(event) => updateLine(line.id, "amount", event.target.value)} placeholder="0.000" className="min-w-[130px] text-right" /></td>
                            <td className="whitespace-nowrap px-2 py-2 text-right">{fmtBHD(vatAmount)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right font-semibold">{fmtBHD(amount + vatAmount)}</td>
                            <td className="px-2 py-2">
                              <Button aria-label={`Remove line ${index + 1}`} size="icon" variant="ghost" onClick={() => removeLine(line.id)} disabled={form.lines.length <= 1}>
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t bg-muted/30">
                      <tr>
                        <td colSpan={7} className="px-3 py-3 text-right font-semibold">Total</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold">{fmtBHD(totals.net)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold">{fmtBHD(totals.vat)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-bold">{fmtBHD(totals.total)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <Button type="button" variant="outline" onClick={addLine} className="w-fit gap-2">
                    <Plus className="h-4 w-4" /> Add Row
                  </Button>
                  {totals.vat > 0 && !branchMappings.vatInputControl && (
                    <p className="text-sm text-amber-700">
                      Input VAT control is not mapped. Finance must configure it before posting this VAT-bearing voucher.
                    </p>
                  )}
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pc-narration">Narration</Label>
                    <textarea
                      id="pc-narration"
                      value={form.narration}
                      onChange={(event) => updateHeader("narration", event.target.value)}
                      placeholder="Additional notes for the voucher..."
                      className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="mb-2 flex items-center gap-2 font-semibold"><FileText className="h-4 w-4" /> VAT Summary</div>
                    <div className="grid grid-cols-3 border-b bg-muted/40 px-2 py-2 text-xs font-semibold text-muted-foreground">
                      <span>VAT Code</span><span className="text-right">Taxable Amount</span><span className="text-right">VAT Amount</span>
                    </div>
                    {form.lines.filter((line) => line.vatCode === "STANDARD").length > 0 ? (
                      <div className="grid grid-cols-3 px-2 py-2 text-sm">
                        <span>{vatLabel}</span><span className="text-right">{fmtBHD(form.lines.filter((line) => line.vatCode === "STANDARD").reduce((sum, line) => sum + Number(line.amount || 0), 0))}</span>
                        <span className="text-right">{fmtBHD(form.lines.filter((line) => line.vatCode === "STANDARD").reduce((sum, line) => {
                          const amount = Number(line.amount || 0);
                          return sum + Math.round((amount * standardVatRate / 100 + Number.EPSILON) * 1000) / 1000;
                        }, 0))}</span>
                      </div>
                    ) : (
                      <div className="px-2 py-3 text-sm text-muted-foreground">No taxable lines.</div>
                    )}
                    <div className="grid grid-cols-3 border-t px-2 py-2 text-sm font-semibold">
                      <span>Total</span><span className="text-right">{fmtBHD(form.lines.filter((line) => line.vatCode === "STANDARD").reduce((sum, line) => sum + Number(line.amount || 0), 0))}</span><span className="text-right">{fmtBHD(totals.vat)}</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-8 text-center">
                <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
                <h3 className="mt-3 font-semibold">Attachments</h3>
                <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                  Private file uploads are not enabled in this update. This keeps your current staff sign-in unchanged; the voucher details can still be saved and posted.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={saveMutation.isPending}>Cancel</Button>
              <Button variant="outline" onClick={() => saveVoucher("draft")} disabled={saveMutation.isPending || vatConfigLoading || vatConfigError}>
                {saveMutation.isPending ? "Saving..." : editingVoucherId ? "Save Changes" : "Save Draft"}
              </Button>
              <Button onClick={() => saveVoucher("submit")} disabled={saveMutation.isPending || vatConfigLoading || vatConfigError}>
                {saveMutation.isPending ? "Submitting..." : "Submit for Approval"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={refillOpen} onOpenChange={setRefillOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wallet className="h-5 w-5" /> Record Petty Cash Refill
            </DialogTitle>
            <DialogDescription>
              Record a transfer that has already happened. This creates a balanced journal: debit Petty Cash and credit the selected cash/bank account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pc-refill-branch">Branch / Outlet *</Label>
                <select
                  id="pc-refill-branch"
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={refillForm.branch}
                  onChange={(event) => {
                    const branch = event.target.value;
                    const stored: any = mappings ?? {};
                    const branchMapping = { ...stored, ...(stored.branchMappings?.[branch] ?? {}) };
                    setRefillForm((current) => ({
                      ...current,
                      branch,
                      pettyCashAccountId: String(branchMapping.pettyCash ?? ""),
                      fundingAccountId: "",
                    }));
                  }}
                >
                  <option value="">Select branch...</option>
                  {branches.map((branch: string) => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-refill-date">Transfer Date *</Label>
                <Input id="pc-refill-date" type="date" value={refillForm.date} onChange={(event) => setRefillForm((current) => ({ ...current, date: event.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-refill-target">Petty Cash Account *</Label>
                <SearchableSelect
                  id="pc-refill-target"
                  value={refillForm.pettyCashAccountId}
                  onValueChange={(value) => setRefillForm((current) => ({ ...current, pettyCashAccountId: value }))}
                  options={[
                    { value: "", label: "Select petty-cash account..." },
                    ...refillPettyCashAccounts.map((account: any) => ({ value: String(account.id), label: accountName(account), description: paths.get(String(account.id)), searchText: `${account.new_code ?? account.newCode ?? ""} ${account.name ?? ""}` })),
                  ]}
                  placeholder="Select petty-cash account..."
                  searchPlaceholder="Search petty-cash accounts…"
                  className="h-10 rounded-md text-left"
                />
                {refillPettyCashAccounts.length === 0 && <p className="text-xs text-amber-700">No active petty-cash asset is mapped for this outlet.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-refill-source">From Cash / Bank Account *</Label>
                <SearchableSelect
                  id="pc-refill-source"
                  value={refillForm.fundingAccountId}
                  onValueChange={(value) => setRefillForm((current) => ({ ...current, fundingAccountId: value }))}
                  options={[
                    { value: "", label: "Select mapped cash/bank account..." },
                    ...refillSourceAccounts.map((account: any) => ({ value: String(account.id), label: accountName(account), description: paths.get(String(account.id)), searchText: `${account.new_code ?? account.newCode ?? ""} ${account.name ?? ""}` })),
                  ]}
                  placeholder="Select mapped cash/bank account..."
                  searchPlaceholder="Search cash/bank accounts…"
                  className="h-10 rounded-md text-left"
                />
                {refillSourceAccounts.length === 0 && <p className="text-xs text-amber-700">Map a branch cash-on-hand or bank account in Chart of Accounts before recording a refill.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-refill-amount">Amount (BHD) *</Label>
                <Input id="pc-refill-amount" type="number" min="0.001" step="0.001" value={refillForm.amount} onChange={(event) => setRefillForm((current) => ({ ...current, amount: event.target.value }))} placeholder="0.000" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc-refill-reference">Completed Transfer Reference *</Label>
                <Input id="pc-refill-reference" value={refillForm.transferReference} onChange={(event) => setRefillForm((current) => ({ ...current, transferReference: event.target.value }))} placeholder="Bank transaction / cash withdrawal reference" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="pc-refill-description">Description *</Label>
                <Input id="pc-refill-description" value={refillForm.description} onChange={(event) => setRefillForm((current) => ({ ...current, description: event.target.value }))} placeholder="e.g. Refill of Hoora petty-cash float" />
              </div>
            </div>
            <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
              The refill is not an expense and does not affect Profit &amp; Loss. It is sent through the existing Journal Entries approval workflow; Finance posts it after approval.
            </div>
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => setRefillOpen(false)} disabled={refillMutation.isPending}>Cancel</Button>
              <Button onClick={submitRefill} disabled={refillMutation.isPending || !refillSourceAccounts.length || !refillPettyCashAccounts.length}>
                {refillMutation.isPending ? "Submitting..." : "Submit for Approval"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
