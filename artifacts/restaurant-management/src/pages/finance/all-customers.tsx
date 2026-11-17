import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2, CalendarDays, Check, ChevronRight, CircleAlert,
  Eye, Mail, MapPin, Pencil, Phone, Plus, Printer, Search, UserRound,
} from "lucide-react";
import {
  useGetAccountsReceivable,
  useGetOpeningBalanceWorkspace,
  useListInvoiceReceipts,
  getGetAccountsReceivableQueryKey,
  getGetOpeningBalanceWorkspaceQueryKey,
  getListInvoiceReceiptsQueryKey,
} from "@workspace/api-client-react";
import type { InvoiceReceiptRecord } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

type Customer = {
  id: string;
  type: "Individual" | "Corporate";
  name: string;
  crNumber?: string;
  vatNumber?: string;
  billingAddress?: string;
  contactPerson?: string;
  phone: string;
  email: string;
  totalOrders: number;
  totalSpend: number;
  status: "Active" | "Inactive";
};
type ActivityKind = "Invoice" | "Receipt" | "Opening balance" | "Opening settlement";
type CustomerOpeningLine = {
  id: string;
  entityId: string;
  date: string;
  transactionNo: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  journalId?: string | null;
};
type CustomerOpeningSettlement = {
  id: string;
  lineId: string;
  date: string;
  amount: number;
  reference: string;
  status: string;
  journalId?: string | null;
};
type CustomerOpeningBatch = {
  no: string;
  kind: string;
  status: string;
  branch: string;
  lines?: CustomerOpeningLine[];
  settlements?: CustomerOpeningSettlement[];
};
type Activity = {
  key: string;
  kind: ActivityKind;
  date: string;
  branch: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  source?: string;
  status: string;
};
type Filters = { search: string; branch: string; from: string; to: string };
type CustomerForm = Omit<Customer, "id" | "totalOrders" | "totalSpend">;

const emptyForm: CustomerForm = {
  type: "Individual", name: "", crNumber: "", vatNumber: "", billingAddress: "",
  contactPerson: "", phone: "", email: "", status: "Active",
};
const money = (value: number) => `BHD ${Number(value || 0).toLocaleString("en-BH", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
const safeAmount = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const dateLabel = (value: string) => {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
const normalize = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase();
const isValidInvoice = (invoice: any) => !["draft", "cancelled", "void", "quotation", "quote"].includes(normalize(invoice?.status));
const invoiceTotal = (invoice: any) => safeAmount(invoice?.grandTotal ?? invoice?.grand_total ?? invoice?.total);
const invoiceDate = (invoice: any) => String(invoice?.date ?? invoice?.invoiceDate ?? invoice?.invoice_date ?? "").slice(0, 10);
const invoiceNumber = (invoice: any) => String(invoice?.no ?? invoice?.invoiceNo ?? invoice?.invoice_number ?? invoice?.id ?? "Invoice");
const sourceName = (source: string) => source === "legacy" ? "Legacy invoice" : "Back-office invoice";
const isPosted = (status: unknown) => normalize(status) === "posted";

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={htmlFor} className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</Label>{children}</div>;
}

function customerMatches(customer: Customer, invoice: any) {
  const customerId = String(invoice?.customerId ?? invoice?.customer_id ?? "");
  if (customerId && customerId === String(customer.id)) return true;
  const invoiceName = normalize(invoice?.customerName ?? invoice?.customer_name ?? invoice?.customer_name_full ?? invoice?.customer);
  return !!invoiceName && invoiceName === normalize(customer.name);
}

function CustomerIcon({ type }: { type: Customer["type"] }) {
  return type === "Corporate"
    ? <Building2 className="h-4 w-4" aria-hidden="true" />
    : <UserRound className="h-4 w-4" aria-hidden="true" />;
}

export default function AllCustomers() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [filters, setFilters] = useState<Filters>({ search: "", branch: "", from: "", to: "" });
  const [selectedId, setSelectedId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState("");
  const [form, setForm] = useState<CustomerForm>(emptyForm);
  const [detailFilters, setDetailFilters] = useState({ from: "", to: "", branch: "", activity: "", reference: "" });

  const customersQuery = useQuery<Customer[]>({
    queryKey: ["customers"],
    queryFn: () => api.customers.list(),
  });
  const receivableQuery = useGetAccountsReceivable({ query: { queryKey: getGetAccountsReceivableQueryKey() } });
  const openingWorkspaceQuery = useGetOpeningBalanceWorkspace({ query: { queryKey: getGetOpeningBalanceWorkspaceQueryKey() } });
  const receiptsQuery = useListInvoiceReceipts({ query: { queryKey: getListInvoiceReceiptsQueryKey() } });

  const saveMutation = useMutation({
    mutationFn: (payload: CustomerForm) => api.customers.create(payload),
    onSuccess: async (saved: Customer) => {
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: "Customer added", description: `${saved?.name ?? form.name} saved to the customer master.` });
      setFormOpen(false);
      setForm(emptyForm);
    },
    onError: (error: Error) => toast({ title: "Unable to save customer", description: error.message, variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: CustomerForm }) => api.customers.update(id, payload),
    onSuccess: async (saved: Customer) => {
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: "Customer updated", description: `${saved?.name ?? form.name} details were saved.` });
      setFormOpen(false);
      setForm(emptyForm);
      setEditingCustomerId("");
      if (saved?.id) setSelectedId(saved.id);
    },
    onError: (error: Error) => toast({ title: "Unable to update customer", description: error.message, variant: "destructive" }),
  });

  const customers = customersQuery.data ?? [];
  const arData = receivableQuery.data as any;
  const legacyInvoices: any[] = arData?.sources?.legacy?.all ?? [];
  const backOfficeInvoices: any[] = arData?.sources?.back_office?.all ?? [];
  const receipts = (receiptsQuery.data ?? []) as InvoiceReceiptRecord[];
  const openingBatches = (openingWorkspaceQuery.data as { batches?: CustomerOpeningBatch[] } | undefined)?.batches ?? [];

  const allActivities = useMemo(() => {
    const invoiceActivities = [
      ...legacyInvoices.filter(isValidInvoice).map(invoice => ({ invoice, source: "legacy" })),
      ...backOfficeInvoices.filter(isValidInvoice).map(invoice => ({ invoice, source: "back_office" })),
    ];
    return customers.map(customer => {
      const invoices: Activity[] = invoiceActivities.filter(({ invoice }) => customerMatches(customer, invoice)).map(({ invoice, source }) => ({
        key: `invoice:${source}:${String(invoice.id)}`,
        kind: "Invoice",
        date: invoiceDate(invoice),
        branch: String(invoice.branch ?? invoice.location ?? ""),
        reference: invoiceNumber(invoice),
        description: `${sourceName(source)}${invoice.dueDate ?? invoice.due_date ? ` · due ${dateLabel(String(invoice.dueDate ?? invoice.due_date).slice(0, 10))}` : ""}`,
        debit: invoiceTotal(invoice),
        credit: 0,
        source: sourceName(source),
        status: String(invoice.status ?? "Issued"),
      }));
      const customerReceipts: Activity[] = receipts.filter(receipt => {
        if (!isPosted(receipt.status)) return false;
        const matchedInvoice = invoiceActivities.find(({ invoice, source }) =>
          source === receipt.invoiceSource && String(invoice.id) === String(receipt.invoiceId));
        if (matchedInvoice) return customerMatches(customer, matchedInvoice.invoice);
        return normalize(receipt.customerName) === normalize(customer.name);
      }).map(receipt => ({
        key: `receipt:${receipt.id}`,
        kind: "Receipt",
        date: String(receipt.date ?? "").slice(0, 10),
        branch: receipt.branch ?? "",
        reference: receipt.reference || receipt.invoiceNo || `Receipt ${receipt.id}`,
        description: [receipt.paymentMethodName, receipt.invoiceNo ? `against ${receipt.invoiceNo}` : ""].filter(Boolean).join(" · ") || "Posted customer receipt",
        debit: 0,
        credit: safeAmount(receipt.amount),
        source: sourceName(receipt.invoiceSource),
        status: receipt.status,
      }));
      const opening: Activity[] = openingBatches
        .filter(batch => batch.kind === "customer" && batch.status === "Posted")
        .flatMap(batch => (batch.lines ?? [])
          .filter(line => !!line.journalId && String(line.entityId) === String(customer.id))
          .flatMap(line => {
            const lineDebit = safeAmount(line.debit);
            const lineCredit = safeAmount(line.credit);
            const openingActivity: Activity = {
              key: `opening:${line.id}`,
              kind: "Opening balance",
              date: String(line.date ?? "").slice(0, 10),
              branch: batch.branch,
              reference: line.transactionNo || line.reference || line.id,
              description: line.description || `Customer opening balance · ${batch.no}`,
              debit: lineDebit,
              credit: lineCredit,
              source: batch.no,
              status: "Posted",
            };
            const settlements: Activity[] = (batch.settlements ?? [])
              .filter(settlement => settlement.lineId === line.id && settlement.status === "Posted" && !!settlement.journalId)
              .map(settlement => {
                const amount = safeAmount(settlement.amount);
                const debitOpening = lineCredit > 0;
                return {
                  key: `opening-settlement:${settlement.id}`,
                  kind: "Opening settlement",
                  date: String(settlement.date ?? "").slice(0, 10),
                  branch: batch.branch,
                  reference: settlement.reference || settlement.id,
                  description: `Settlement against ${line.transactionNo || line.reference || line.id}`,
                  debit: debitOpening ? amount : 0,
                  credit: debitOpening ? 0 : amount,
                  source: batch.no,
                  status: "Posted",
                };
              });
            return [openingActivity, ...settlements];
          }),
        );
      const rows = [...opening, ...invoices, ...customerReceipts].sort((a, b) =>
        a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
      return { customer, rows };
    });
  }, [customers, legacyInvoices, backOfficeInvoices, receipts, openingBatches]);

  const branches = useMemo(() => [...new Set(allActivities.flatMap(item => item.rows.map(row => row.branch)).filter(Boolean))].sort(), [allActivities]);
  const filteredLedgers = useMemo(() => allActivities.map(({ customer, rows }) => {
    const branchRows = rows.filter(row => !filters.branch || row.branch === filters.branch);
    const inRange = branchRows.filter(row => (!filters.from || row.date >= filters.from) && (!filters.to || row.date <= filters.to));
    const throughDate = branchRows.filter(row => !filters.to || row.date <= filters.to);
    const debit = inRange.reduce((sum, row) => sum + row.debit, 0);
    const credit = inRange.reduce((sum, row) => sum + row.credit, 0);
    const balance = throughDate.reduce((sum, row) => sum + row.debit - row.credit, 0);
    const query = normalize(filters.search);
    const searchMatch = !query || [customer.name, customer.id, customer.phone, customer.email, customer.contactPerson, customer.crNumber, customer.vatNumber].some(value => normalize(value).includes(query));
    return { customer, rows, inRange, debit, credit, balance, searchMatch };
  }).filter(item => item.searchMatch), [allActivities, filters]);

  const selectedLedger = filteredLedgers.find(item => item.customer.id === selectedId)
    ?? allActivities.find(item => item.customer.id === selectedId);
  const detailStatementRows = useMemo(() => {
    if (!selectedLedger) return [];
    return selectedLedger.rows.filter(row =>
      (!detailFilters.branch || row.branch === detailFilters.branch)
      && (!detailFilters.from || row.date >= detailFilters.from)
      && (!detailFilters.to || row.date <= detailFilters.to)
    );
  }, [selectedLedger, detailFilters.branch, detailFilters.from, detailFilters.to]);
  const detailRows = useMemo(() => {
    return detailStatementRows.filter(row =>
      (!detailFilters.activity || row.kind === detailFilters.activity)
      && (!normalize(detailFilters.reference)
        || normalize(`${row.reference} ${row.description}`).includes(normalize(detailFilters.reference))),
    );
  }, [detailStatementRows, detailFilters.activity, detailFilters.reference]);
  const detailOpening = useMemo(() => {
    if (!selectedLedger) return 0;
    return selectedLedger.rows.filter(row =>
      (!detailFilters.branch || row.branch === detailFilters.branch)
      && !!detailFilters.from && row.date < detailFilters.from,
    ).reduce((sum, row) => sum + row.debit - row.credit, 0);
  }, [selectedLedger, detailFilters.branch, detailFilters.from]);
  const detailDebit = detailRows.reduce((sum, row) => sum + row.debit, 0);
  const detailCredit = detailRows.reduce((sum, row) => sum + row.credit, 0);
  const detailClosing = detailOpening + detailStatementRows.reduce((sum, row) => sum + row.debit - row.credit, 0);

  const totalBalance = filteredLedgers.reduce((sum, item) => sum + item.balance, 0);
  const periodDebit = filteredLedgers.reduce((sum, item) => sum + item.debit, 0);
  const periodCredit = filteredLedgers.reduce((sum, item) => sum + item.credit, 0);
  const activeCount = filteredLedgers.filter(item => item.customer.status === "Active").length;
  const isLoading = customersQuery.isLoading || receivableQuery.isLoading || receiptsQuery.isLoading || openingWorkspaceQuery.isLoading;
  const isError = customersQuery.isError || receivableQuery.isError || receiptsQuery.isError || openingWorkspaceQuery.isError;
  const financeDataError = receivableQuery.isError || receiptsQuery.isError || openingWorkspaceQuery.isError;
  const displayMoney = (value: number) => isLoading || financeDataError ? "—" : money(value);
  const canShowRows = customersQuery.data !== undefined;

  const openCreate = () => {
    setEditingCustomerId("");
    setForm(emptyForm);
    setFormOpen(true);
  };
  const openEdit = () => {
    const customer = selectedLedger?.customer;
    if (!customer) return;
    setForm({
      type: customer.type,
      name: customer.name ?? "",
      crNumber: customer.crNumber ?? "",
      vatNumber: customer.vatNumber ?? "",
      billingAddress: customer.billingAddress ?? "",
      contactPerson: customer.contactPerson ?? "",
      phone: customer.phone ?? "",
      email: customer.email ?? "",
      status: customer.status,
    });
    setEditingCustomerId(customer.id);
    setSelectedId("");
    setFormOpen(true);
  };
  const saveCustomer = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim() || !form.phone.trim()) {
      toast({ title: "Required information missing", description: "Customer name and phone are required.", variant: "destructive" });
      return;
    }
    const payload: CustomerForm = {
      ...form,
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      contactPerson: (form.contactPerson ?? "").trim(),
      billingAddress: (form.billingAddress ?? "").trim(),
      ...(form.type === "Individual" ? { crNumber: "", vatNumber: "" } : {}),
    };
    if (editingCustomerId) updateMutation.mutate({ id: editingCustomerId, payload });
    else saveMutation.mutate(payload);
  };
  const isSavingCustomer = saveMutation.isPending || updateMutation.isPending;
  const customerSaveError = saveMutation.error ?? updateMutation.error;
  const resetFilters = () => setFilters({ search: "", branch: "", from: "", to: "" });
  const printStatement = () => window.print();

  return (
    <main className="min-h-[100dvh] bg-[#f3f5f3] px-3 py-5 text-[#1b2927] sm:px-6 lg:px-8" data-testid="page-all-customers">
      <style>{`
        .customer-print-only { display:none; }
        @media print {
          @page { size: landscape; margin: 10mm; }
          body { background:#fff !important; }
          body * { visibility:hidden !important; }
          [data-testid="page-all-customers"] { background:#fff !important; padding:0 !important; min-height:0 !important; }
          [data-testid="page-all-customers"] .customer-print-only,
          [data-testid="page-all-customers"] .customer-print-only * { visibility:visible !important; }
          [data-testid="page-all-customers"] .customer-print-only {
            display:block !important; position:absolute; left:0; top:0; width:100%;
            padding:0; color:#17211e; font-size:10pt;
          }
          .customer-print-only h1 { margin:0 0 3px; text-align:center; font-size:15pt; font-weight:700; }
          .customer-print-only h2 { margin:0 0 14px; text-align:center; font-size:11pt; font-weight:600; }
          .customer-print-info {
            display:grid; grid-template-columns:1fr 1fr; gap:5px 18px;
            margin:0 0 14px; padding:9px 11px; border:1px solid #86918e;
          }
          .customer-print-info p { margin:0; overflow-wrap:anywhere; }
          .customer-print-info .wide { grid-column:1 / -1; }
          .customer-print-table { width:100%; border-collapse:collapse; font-size:9pt; }
          .customer-print-table th,.customer-print-table td { border:1px solid #86918e; padding:5px 7px; text-align:left; }
          .customer-print-table th { background:#e9eeeb !important; }
        }
      `}</style>
      <div className="mx-auto max-w-[1480px] space-y-5">
        <header className="screen-only flex flex-col justify-between gap-4 border-b border-[#d4ddd8] pb-5 sm:flex-row sm:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#61736e]">
              <span>Finance</span><ChevronRight className="h-3 w-3" /><span>Accounts receivable</span>
            </div>
            <h1 className="font-display text-[2rem] font-semibold leading-none tracking-[-0.045em] text-[#1d302c] sm:text-[2.4rem]">All Customer</h1>
            <p className="mt-2 max-w-2xl text-sm text-[#60716c]">Customer master and posted receivable activity, consolidated across branches.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={openCreate} className="h-10 gap-2 bg-[#245e50] text-white hover:bg-[#194b40]" data-testid="button-add-customer">
              <Plus className="h-4 w-4" /> Add customer
            </Button>
          </div>
        </header>

        <section className="screen-only grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Customer receivables summary">
          {[
            { label: "Customer accounts", value: String(filteredLedgers.length), note: `${activeCount} active`, tint: "border-l-[#3f7667]" },
            { label: "Debit activity", value: displayMoney(periodDebit), note: "Selected period", tint: "border-l-[#6e8d7e]" },
            { label: "Credit activity", value: displayMoney(periodCredit), note: "Posted receipts & credits", tint: "border-l-[#bd8e53]" },
            { label: "Outstanding", value: displayMoney(totalBalance), note: filters.to ? `Balance through ${dateLabel(filters.to)}` : "Current posted balance", tint: "border-l-[#245e50]" },
          ].map(stat => (
            <Card key={stat.label} className={`rounded-lg border border-[#dce3df] border-l-[3px] ${stat.tint} bg-[#fbfcfa] px-4 py-3.5 shadow-[0_1px_2px_rgba(20,45,37,0.04)]`}>
              <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-[#71817b]">{stat.label}</p>
              <p className="mt-2 truncate font-mono text-[17px] font-semibold tracking-[-0.04em] text-[#253a35]" data-testid={`summary-${stat.label.toLowerCase().replaceAll(" ", "-")}`}>{stat.value}</p>
              <p className="mt-1 text-[11px] text-[#7d8984]">{stat.note}</p>
            </Card>
          ))}
        </section>

        <section className="screen-only rounded-lg border border-[#d9e1dc] bg-[#fbfcfa] shadow-[0_1px_3px_rgba(20,45,37,0.04)]" aria-label="Customer list and finance activity">
          <div className="flex flex-col gap-3 border-b border-[#e1e7e3] px-4 py-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#253a35]">Customer accounts</h2>
              <p className="mt-1 text-xs text-[#71817b]">Balances use invoices, posted receipts, opening balances, and their posted settlements.</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(210px,1.4fr)_155px_145px_145px_auto] lg:items-end">
              <div className="relative">
                <Label htmlFor="customer-search" className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.12em] text-[#71817b]">Search</Label>
                <Search className="absolute left-3 top-[34px] h-4 w-4 text-[#80908a]" />
                <Input id="customer-search" data-testid="input-search-customers" value={filters.search} onChange={event => setFilters(current => ({ ...current, search: event.target.value }))} placeholder="Name, ID, contact…" className="h-9 border-[#d5dfd9] bg-white pl-9 text-sm focus-visible:ring-[#558779]" />
              </div>
              <Field label="Branch" htmlFor="customer-branch">
                <select id="customer-branch" data-testid="select-customer-branch" value={filters.branch} onChange={event => setFilters(current => ({ ...current, branch: event.target.value }))} className="h-9 w-full rounded-md border border-[#d5dfd9] bg-white px-2.5 text-sm text-[#31433e] outline-none focus:ring-2 focus:ring-[#558779]">
                  <option value="">All branches</option>{branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </Field>
              <Field label="From date" htmlFor="customer-from">
                <Input id="customer-from" data-testid="input-customer-from-date" type="date" value={filters.from} onChange={event => setFilters(current => ({ ...current, from: event.target.value }))} className="h-9 border-[#d5dfd9] bg-white text-xs" />
              </Field>
              <Field label="Through" htmlFor="customer-to">
                <Input id="customer-to" data-testid="input-customer-to-date" type="date" value={filters.to} onChange={event => setFilters(current => ({ ...current, to: event.target.value }))} className="h-9 border-[#d5dfd9] bg-white text-xs" />
              </Field>
              <Button variant="ghost" onClick={resetFilters} className="h-9 px-2 text-xs text-[#64756f] hover:bg-[#eff3f0]" data-testid="button-reset-customer-filters">Reset</Button>
            </div>
          </div>

          {(filters.from && filters.to && filters.from > filters.to) && <p className="mx-4 mt-3 rounded-md border border-[#e7c6a2] bg-[#fff8ef] px-3 py-2 text-xs text-[#8a5b25]" role="alert">From date must be on or before the through date.</p>}
          {(customersQuery.isError || receivableQuery.isError || receiptsQuery.isError) && (
            <div role="alert" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#e6c5b9] bg-[#fff7f3] px-3 py-2.5 text-sm text-[#814732]" data-testid="status-customer-load-error">
              <span className="flex items-center gap-2"><CircleAlert className="h-4 w-4" />Some customer finance data could not be loaded.</span>
              <Button variant="outline" size="sm" onClick={() => { void customersQuery.refetch(); void receivableQuery.refetch(); void receiptsQuery.refetch(); void openingWorkspaceQuery.refetch(); }} className="h-8 border-[#dec2b6] bg-white text-xs" data-testid="button-retry-customer-load">Retry</Button>
            </div>
          )}
          {isError && (receivableQuery.isError || receiptsQuery.isError || openingWorkspaceQuery.isError) && (
            <p className="mx-4 mt-2 text-xs text-[#8a5b25]">Finance balances are incomplete until invoice and receipt data is available. Customer master records remain visible.</p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] border-collapse text-left text-sm" aria-label="All customer receivable balances">
              <thead>
                <tr className="bg-[#f2f5f2] text-[10px] font-bold uppercase tracking-[0.12em] text-[#71817b]">
                  <th scope="col" className="w-[90px] px-4 py-3">Customer ID</th>
                  <th scope="col" className="px-4 py-3">Customer</th>
                  <th scope="col" className="w-[130px] px-4 py-3">Type / status</th>
                  <th scope="col" className="w-[140px] px-4 py-3 text-right">Period debit</th>
                  <th scope="col" className="w-[140px] px-4 py-3 text-right">Period credit</th>
                  <th scope="col" className="w-[160px] px-4 py-3 text-right">Outstanding</th>
                  <th scope="col" className="w-[84px] px-4 py-3 text-right">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e7ece8]">
                {isLoading && Array.from({ length: 5 }, (_, index) => (
                  <tr key={index} aria-hidden="true">
                    {[90, 210, 130, 140, 140, 160, 96].map((width, i) => <td key={i} className="px-4 py-4"><div className="h-3 animate-pulse rounded bg-[#e8eeea]" style={{ width: `${Math.min(width - 24, 130)}px` }} /></td>)}
                  </tr>
                ))}
                {!isLoading && canShowRows && filteredLedgers.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-14 text-center" data-testid="empty-customers">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#dce5df] bg-[#f0f5f1] text-[#56766a]"><Building2 className="h-5 w-5" /></div>
                      <p className="text-sm font-semibold text-[#344a43]">{customers.length ? "No customers match these filters" : "No customer accounts yet"}</p>
                      <p className="mt-1 text-xs leading-5 text-[#76847f]">{customers.length ? "Try a broader search, branch, or date range." : "Add an individual or corporate customer to begin."}</p>
                      {customers.length ? <Button variant="ghost" size="sm" onClick={resetFilters} className="mt-2 text-[#245e50]" data-testid="button-clear-customer-filters">Clear filters</Button> : <Button size="sm" onClick={openCreate} className="mt-3 bg-[#245e50] hover:bg-[#194b40]" data-testid="button-add-first-customer"><Plus className="mr-1 h-4 w-4" />Add customer</Button>}
                    </div>
                  </td></tr>
                )}
                {!isLoading && filteredLedgers.map(({ customer, inRange, debit, credit, balance }) => (
                  <tr key={customer.id} className="group transition-colors hover:bg-[#f7faf7]" data-testid={`row-customer-${customer.id}`}>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-[#7b8983]" data-testid={`text-customer-id-${customer.id}`}>{customer.id || "—"}</td>
                    <td className="px-4 py-3.5">
                      <button type="button" onClick={() => { setSelectedId(customer.id); setDetailFilters({ from: filters.from, to: filters.to, branch: filters.branch, activity: "", reference: "" }); }} className="flex min-w-0 items-center gap-3 text-left" data-testid={`button-view-customer-${customer.id}`} aria-label={`View ${customer.name} account activity`}>
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${customer.type === "Corporate" ? "bg-[#e7eee9] text-[#426957]" : "bg-[#edf0e7] text-[#6b7350]"}`}><CustomerIcon type={customer.type} /></span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-[#2b403a] hover:text-[#245e50]">{customer.name}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-[#7e8b85]">{customer.contactPerson || customer.email || customer.phone || "No contact details"}</span>
                        </span>
                      </button>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="block text-xs text-[#566a63]">{customer.type}</span>
                      <Badge variant="outline" className={`mt-1 h-5 rounded-sm px-1.5 text-[9px] font-semibold uppercase tracking-[0.08em] ${customer.status === "Active" ? "border-[#bfd6c8] bg-[#edf6ef] text-[#3b704e]" : "border-[#d7dcd8] bg-[#f3f4f2] text-[#7c8580]"}`} data-testid={`status-customer-${customer.id}`}>{customer.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#40554d]">{displayMoney(debit)}</td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#866e48]">{displayMoney(credit)}</td>
                    <td className={`px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums ${balance > 0 ? "text-[#245e50]" : balance < 0 ? "text-[#8a6447]" : "text-[#7a8982]"}`} data-testid={`text-customer-balance-${customer.id}`}>{displayMoney(balance)}</td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-end gap-1">
                        <Button type="button" variant="ghost" size="icon" onClick={() => { setSelectedId(customer.id); setDetailFilters({ from: filters.from, to: filters.to, branch: filters.branch, activity: "", reference: "" }); }} className="h-8 w-8 text-[#61736c] hover:bg-[#eaf1ec] hover:text-[#245e50]" aria-label={`View ${customer.name}`} data-testid={`button-customer-details-${customer.id}`}><Eye className="h-4 w-4" /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              {!isLoading && filteredLedgers.length > 0 && (
                <tfoot>
                  <tr className="border-t border-[#dce4df] bg-[#f5f7f5] text-xs font-semibold text-[#52645d]" data-testid="row-customer-total">
                    <td colSpan={3} className="px-4 py-3">Visible total · {filteredLedgers.length} accounts</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{displayMoney(periodDebit)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{displayMoney(periodCredit)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{displayMoney(totalBalance)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4eae6] px-4 py-3 text-[11px] text-[#788680]">
            <span>Outstanding is debit-positive. Lifetime spend and order totals are intentionally excluded from accounting balances.</span>
            <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" /> Period movement follows the selected dates; outstanding is through the end date.</span>
          </div>
        </section>

        {selectedLedger && (
          <div className="customer-print-only" data-testid="customer-print-only">
            <h1>MOHAMMED NOOR BUKHARI RESTAURANT W.L.L.</h1>
            <h2>Customer Account Activity Statement</h2>
            <div className="customer-print-info">
              <p><strong>Customer:</strong> {selectedLedger.customer.name}</p>
              <p><strong>Customer ID:</strong> {selectedLedger.customer.id}</p>
              <p><strong>Report period:</strong> {detailFilters.from ? dateLabel(detailFilters.from) : "Beginning"} to {detailFilters.to ? dateLabel(detailFilters.to) : "Current"}</p>
              <p><strong>Customer type:</strong> {selectedLedger.customer.type}</p>
              <p><strong>Contact person:</strong> {selectedLedger.customer.contactPerson || "—"}</p>
              <p><strong>Phone:</strong> {selectedLedger.customer.phone || "—"}</p>
              <p><strong>Email:</strong> {selectedLedger.customer.email || "—"}</p>
              <p className="wide"><strong>Billing address:</strong> {selectedLedger.customer.billingAddress || "—"}</p>
              {selectedLedger.customer.type === "Corporate" && <p className="wide"><strong>CR number:</strong> {selectedLedger.customer.crNumber || "—"} <span> · </span><strong>VAT number:</strong> {selectedLedger.customer.vatNumber || "—"}</p>}
            </div>
            <table className="customer-print-table"><thead><tr>{["Date", "Branch", "Activity", "Reference", "Description", "Debit", "Credit"].map(label => <th key={label}>{label}</th>)}</tr></thead>
              <tbody>{detailRows.map(row => <tr key={row.key}><td>{dateLabel(row.date)}</td><td>{row.branch || "—"}</td><td>{row.kind}</td><td>{row.reference}</td><td>{row.description}</td><td>{row.debit ? row.debit.toFixed(3) : "—"}</td><td>{row.credit ? row.credit.toFixed(3) : "—"}</td></tr>)}
                <tr><td colSpan={5}><strong>Opening balance</strong></td><td colSpan={2}>{detailOpening.toFixed(3)}</td></tr>
                <tr><td colSpan={5}><strong>Closing balance</strong></td><td colSpan={2}>{detailClosing.toFixed(3)}</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={!!selectedId} onOpenChange={open => { if (!open) setSelectedId(""); }}>
        <DialogContent className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden rounded-lg border-[#d5dfd9] p-0 sm:max-w-6xl">
          <DialogHeader className="shrink-0 border-b border-[#e0e7e2] bg-[#f8faf8] px-5 py-4 pr-14 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <DialogTitle className="flex items-center gap-2 text-lg text-[#263c35]"><CustomerIcon type={selectedLedger?.customer.type ?? "Individual"} />{selectedLedger?.customer.name ?? "Customer account"}</DialogTitle>
                <DialogDescription className="mt-1 text-xs text-[#6d7c76]">{selectedLedger?.customer.type} · {selectedLedger?.customer.id} · Finance activity from invoices, posted receipts, and posted opening balances.</DialogDescription>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={openEdit} className="h-8 gap-1.5 border-[#cdd8d2] bg-white text-xs text-[#36564a]" data-testid="button-edit-customer">
                  <Pencil className="h-3.5 w-3.5" />Edit customer
                </Button>
                <Button variant="outline" size="sm" onClick={printStatement} disabled={isLoading || financeDataError} className="h-8 gap-1.5 border-[#cdd8d2] bg-white text-xs text-[#36564a]" data-testid="button-print-customer-statement"><Printer className="h-3.5 w-3.5" />Print statement</Button>
              </div>
            </div>
          </DialogHeader>
          {selectedLedger && (
            <>
              <div className="shrink-0 border-b border-[#e1e7e3] bg-white px-5 py-4 sm:px-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ["Opening", displayMoney(detailOpening)],
                    ["Debit", displayMoney(detailDebit)],
                    ["Credit", displayMoney(detailCredit)],
                    ["Closing balance", displayMoney(detailClosing)],
                  ].map(([label, value]) => <div key={label} className="rounded-md border border-[#e1e7e3] bg-[#f8faf8] px-3 py-2.5">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#788780]">{label}</p><p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#2c4940]">{value}</p>
                  </div>)}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  <Field label="From" htmlFor="detail-from"><Input id="detail-from" data-testid="input-detail-from" type="date" value={detailFilters.from} onChange={event => setDetailFilters(current => ({ ...current, from: event.target.value }))} className="h-8 border-[#d5dfd9] bg-white text-xs" /></Field>
                  <Field label="Through" htmlFor="detail-to"><Input id="detail-to" data-testid="input-detail-to" type="date" value={detailFilters.to} onChange={event => setDetailFilters(current => ({ ...current, to: event.target.value }))} className="h-8 border-[#d5dfd9] bg-white text-xs" /></Field>
                  <Field label="Branch" htmlFor="detail-branch"><select id="detail-branch" data-testid="select-detail-branch" value={detailFilters.branch} onChange={event => setDetailFilters(current => ({ ...current, branch: event.target.value }))} className="h-8 w-full rounded-md border border-[#d5dfd9] bg-white px-2 text-xs"><option value="">All branches</option>{branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}</select></Field>
                  <Field label="Activity" htmlFor="detail-activity"><select id="detail-activity" data-testid="select-detail-activity" value={detailFilters.activity} onChange={event => setDetailFilters(current => ({ ...current, activity: event.target.value }))} className="h-8 w-full rounded-md border border-[#d5dfd9] bg-white px-2 text-xs"><option value="">All activity</option><option value="Invoice">Invoices</option><option value="Receipt">Posted receipts</option><option value="Opening balance">Opening balances</option><option value="Opening settlement">Opening settlements</option></select></Field>
                  <Field label="Invoice / reference" htmlFor="detail-reference"><Input id="detail-reference" data-testid="input-detail-reference" value={detailFilters.reference} onChange={event => setDetailFilters(current => ({ ...current, reference: event.target.value }))} placeholder="Search reference…" className="h-8 border-[#d5dfd9] bg-white text-xs" /></Field>
                  <div className="flex items-end"><Button variant="ghost" size="sm" onClick={() => setDetailFilters({ from: "", to: "", branch: "", activity: "", reference: "" })} className="h-8 w-full text-xs text-[#667770]" data-testid="button-reset-detail-filters">Reset detail filters</Button></div>
                </div>
                {detailFilters.from && detailFilters.to && detailFilters.from > detailFilters.to && <p role="alert" className="mt-2 text-xs text-[#9a573d]">From date must be on or before the through date.</p>}
              </div>
              <div className="min-h-0 flex-1 overflow-auto px-5 py-4 sm:px-6">
                <div className="mb-4 grid gap-2 rounded-md border border-[#e1e7e3] bg-[#fafbf9] p-3 text-xs text-[#596d65] sm:grid-cols-2">
                  <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-[#799087]" />{selectedLedger.customer.phone || "No phone on file"}</p>
                  <p className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-[#799087]" />{selectedLedger.customer.email || "No email on file"}</p>
                  <p className="flex items-center gap-2"><UserRound className="h-3.5 w-3.5 text-[#799087]" />{selectedLedger.customer.contactPerson || "Contact person not set"}</p>
                  <p className="flex items-center gap-2"><MapPin className="h-3.5 w-3.5 text-[#799087]" />{selectedLedger.customer.billingAddress || "Billing address not set"}</p>
                  {selectedLedger.customer.type === "Corporate" && <p className="sm:col-span-2">CR {selectedLedger.customer.crNumber || "—"} <span className="px-2 text-[#b1bbb5]">/</span> VAT {selectedLedger.customer.vatNumber || "—"}</p>}
                </div>
                {financeDataError ? (
                  <p role="alert" className="rounded-md border border-[#e7c6a2] bg-[#fff8ef] px-3 py-3 text-xs text-[#8a5b25]">Financial activity could not be loaded completely. Retry the page before using or printing this statement.</p>
                ) : <div className="overflow-x-auto rounded-md border border-[#dce4df]">
                  <table className="w-full min-w-[900px] border-collapse text-left text-xs" aria-label={`${selectedLedger.customer.name} account activity`}>
                    <thead><tr className="bg-[#f1f5f2] text-[9px] font-bold uppercase tracking-[0.1em] text-[#71817b]">
                      {["Date", "Branch", "Activity", "Reference", "Description", "Status", "Debit", "Credit", "Running balance"].map((label, index) => <th key={label} scope="col" className={`px-3 py-2.5 ${index > 5 ? "text-right" : ""}`}>{label}</th>)}
                    </tr></thead>
                    <tbody className="divide-y divide-[#e9eeea]">
                      <tr className="bg-[#fafbf9] font-semibold text-[#52655c]"><td colSpan={6} className="px-3 py-2">Opening balance before selected period</td><td className="px-3 py-2 text-right font-mono">{money(detailOpening)}</td><td className="px-3 py-2 text-right font-mono">—</td><td className="px-3 py-2 text-right font-mono">{money(detailOpening)}</td></tr>
                      {detailRows.length === 0
                        ? <tr><td colSpan={9} className="px-4 py-12 text-center text-[#7c8983]" data-testid="empty-customer-activity">No posted customer activity matches this filter.</td></tr>
                        : detailRows.map(row => {
                          const rowIndex = detailStatementRows.findIndex(movement => movement.key === row.key);
                          const running = detailOpening + detailStatementRows.slice(0, rowIndex + 1).reduce((sum, movement) => sum + movement.debit - movement.credit, 0);
                          return <tr key={row.key} className="align-top hover:bg-[#fafcf9]" data-testid={`row-customer-activity-${row.key.replaceAll(":", "-")}`}>
                            <td className="whitespace-nowrap px-3 py-2.5 text-[#64756d]">{dateLabel(row.date)}</td>
                            <td className="px-3 py-2.5">{row.branch || "—"}</td>
                            <td className="px-3 py-2.5"><span className="font-medium text-[#3c574d]">{row.kind}</span>{row.source && <span className="mt-0.5 block text-[9px] text-[#839089]">{row.source}</span>}</td>
                            <td className="max-w-[150px] break-all px-3 py-2.5 font-mono text-[10px] text-[#49665b]">{row.reference}</td>
                            <td className="max-w-[230px] whitespace-normal px-3 py-2.5 text-[#718079]">{row.description || "—"}</td>
                            <td className="px-3 py-2.5"><Badge variant="outline" className="h-5 rounded-sm border-[#d4e1d8] bg-[#f3f8f4] px-1.5 text-[9px] font-medium text-[#4d705b]">{row.status}</Badge></td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.debit ? money(row.debit) : "—"}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.credit ? money(row.credit) : "—"}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[#31574a]">{money(running)}</td>
                          </tr>;
                        })}
                      <tr className="border-t border-[#dce4df] bg-[#f3f6f3] font-semibold text-[#334c42]"><td colSpan={6} className="px-3 py-2.5">Closing balance</td><td className="px-3 py-2.5 text-right font-mono">{money(detailDebit)}</td><td className="px-3 py-2.5 text-right font-mono">{money(detailCredit)}</td><td className="px-3 py-2.5 text-right font-mono">{money(detailClosing)}</td></tr>
                    </tbody>
                  </table>
                </div>}
                <p className="mt-2 text-[10px] text-[#7d8983]">Invoices and posted opening settlements are separate rows. Only Posted receipts and settlements affect balances; running and closing balances include all posted activity in the selected date and branch scope.</p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={formOpen} onOpenChange={open => { if (!open) setFormOpen(false); }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-lg border-[#d5dfd9] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-[#263c35]">{editingCustomerId ? "Edit customer" : "Add customer"}</DialogTitle>
            <DialogDescription className="text-xs text-[#71817b]">{editingCustomerId ? "Update the customer's contact and billing details in the shared customer master." : "Add an individual or corporate customer to the existing customer master."}</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveCustomer} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Customer / company name *" htmlFor="form-customer-name"><Input id="form-customer-name" data-testid="input-customer-name" required value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="Legal or preferred customer name" className="border-[#d5dfd9] focus-visible:ring-[#558779]" /></Field>
              </div>
              <Field label="Customer type" htmlFor="form-customer-type"><select id="form-customer-type" data-testid="select-customer-type" value={form.type} onChange={event => setForm(current => ({ ...current, type: event.target.value as Customer["type"] }))} className="h-10 w-full rounded-md border border-[#d5dfd9] bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#558779]"><option value="Individual">Individual</option><option value="Corporate">Corporate / catering</option></select></Field>
              <Field label="Status" htmlFor="form-customer-status"><select id="form-customer-status" data-testid="select-customer-status" value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value as Customer["status"] }))} className="h-10 w-full rounded-md border border-[#d5dfd9] bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#558779]"><option value="Active">Active</option><option value="Inactive">Inactive</option></select></Field>
              <Field label="Contact person" htmlFor="form-contact-person"><Input id="form-contact-person" data-testid="input-customer-contact-person" value={form.contactPerson} onChange={event => setForm(current => ({ ...current, contactPerson: event.target.value }))} placeholder="Main contact name" className="border-[#d5dfd9]" /></Field>
              {form.type === "Corporate" && <>
                <Field label="CR number" htmlFor="form-cr-number"><Input id="form-cr-number" data-testid="input-customer-cr-number" value={form.crNumber} onChange={event => setForm(current => ({ ...current, crNumber: event.target.value }))} className="border-[#d5dfd9] font-mono" /></Field>
                <Field label="VAT number" htmlFor="form-vat-number"><Input id="form-vat-number" data-testid="input-customer-vat-number" value={form.vatNumber} onChange={event => setForm(current => ({ ...current, vatNumber: event.target.value }))} className="border-[#d5dfd9] font-mono" /></Field>
              </>}
              <div className="sm:col-span-2"><Field label="Billing address" htmlFor="form-billing-address"><Input id="form-billing-address" data-testid="input-customer-billing-address" value={form.billingAddress} onChange={event => setForm(current => ({ ...current, billingAddress: event.target.value }))} placeholder="Street, building, area, city" className="border-[#d5dfd9]" /></Field></div>
              <Field label="Phone *" htmlFor="form-phone"><Input id="form-phone" data-testid="input-customer-phone" type="tel" required value={form.phone} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} placeholder="+973" className="border-[#d5dfd9]" /></Field>
              <Field label="Email" htmlFor="form-email"><Input id="form-email" data-testid="input-customer-email" type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} className="border-[#d5dfd9]" /></Field>
            </div>
            {customerSaveError && <p role="alert" className="rounded-md border border-[#e6c5b9] bg-[#fff7f3] px-3 py-2 text-xs text-[#814732]" data-testid="status-customer-save-error">{customerSaveError instanceof Error ? customerSaveError.message : "Customer could not be saved."}</p>}
            <DialogFooter className="gap-2 border-t border-[#e4eae6] pt-4">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} className="border-[#d4ddd8] text-[#53665e]" data-testid="button-cancel-customer-form">Cancel</Button>
              <Button type="submit" disabled={isSavingCustomer} className="gap-2 bg-[#245e50] text-white hover:bg-[#194b40]" data-testid="button-save-customer">
                {isSavingCustomer ? <><span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/60" />Saving…</> : <><Check className="h-4 w-4" />{editingCustomerId ? "Save changes" : "Add customer"}</>}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
