import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, ChevronsUpDown, Download, LoaderCircle, Plus, Receipt, Search, Send, UserRound } from "lucide-react";
import * as XLSX from "xlsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { useToast } from "@/hooks/use-toast";
import { LOCATION_NAMES, useLocationContext } from "@/context/location-context";
import { api } from "@/lib/api";
import { invoiceImportDefinition } from "@/lib/excel-import-transactions";
import { Link } from "wouter";

type InvoiceLine = {
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  inventoryItemId?: string;
};
type InvoiceForm = {
  customerId: string;
  branch: string;
  date: string;
  dueDate: string;
  notes: string;
  lines: InvoiceLine[];
};

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const datePlusDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const fmtBHD = (value: number) =>
  `BHD ${Number.isFinite(Number(value)) ? Number(value).toFixed(3) : "0.000"}`;
const roundMilli = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const fmtDate = (value?: string) => {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
  });
};

const statusClasses: Record<string, string> = {
  Draft: "bg-slate-100 text-slate-700 border-slate-200",
  Sent: "bg-blue-100 text-blue-700 border-blue-200",
  "Partially Paid": "bg-amber-100 text-amber-700 border-amber-200",
  Overdue: "bg-red-100 text-red-700 border-red-200",
  Paid: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Cancelled: "bg-rose-100 text-rose-700 border-rose-200",
  Credited: "bg-violet-100 text-violet-700 border-violet-200",
};

function invoiceSourceLabel(invoice: any) {
  if (invoice.sourceType === "pos_order") return "POS";
  if (invoice.sourceType === "back_office") return "Back Office";
  return "E-Invoice";
}

function emptyForm(): InvoiceForm {
  const issueDate = today();
  return {
    customerId: "",
    branch: "",
    date: issueDate,
    dueDate: datePlusDays(30),
    notes: "",
    lines: [{ description: "", qty: 1, unit: "unit", unitPrice: 0, inventoryItemId: "" }],
  };
}

function invoiceStatus(invoice: any) {
  const total = Number(invoice.total ?? 0);
  const due = Number(invoice.amountDue ?? 0);
  const raw = String(invoice.status ?? "Draft");
  if (raw === "Draft" || raw === "Cancelled" || raw === "Credited") return raw;
  if (total > 0 && due <= 0) return "Paid";
  if (due > 0 && due < total) return "Partially Paid";
  if (invoice.dueDate && String(invoice.dueDate).slice(0, 10) < today()) return "Overdue";
  return "Sent";
}

function dispatchedQuantity(invoice: any, invoiceLineId: number | string) {
  return roundMilli((invoice.dispatches ?? []).flatMap((dispatch: any) => dispatch.lines ?? [])
    .filter((line: any) => String(line.invoiceLineId) === String(invoiceLineId))
    .reduce((sum: number, line: any) => sum + Number(line.quantity ?? 0), 0));
}

function remainingDispatchQuantity(invoice: any, line: any) {
  return Math.max(0, roundMilli(Number(line.qty ?? 0) - dispatchedQuantity(invoice, line.id)));
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character] as string));
}

export default function EInvoices() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { selectedLocation } = useLocationContext();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("all");
  const [issueDateFrom, setIssueDateFrom] = useState("");
  const [issueDateTo, setIssueDateTo] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [dispatchInvoice, setDispatchInvoice] = useState<any | null>(null);
  const [dispatchDate, setDispatchDate] = useState(today());
  const [dispatchKey, setDispatchKey] = useState("");
  const [dispatchQuantities, setDispatchQuantities] = useState<Record<string, string>>({});
  const [receiptInvoice, setReceiptInvoice] = useState<any | null>(null);
  const [form, setForm] = useState<InvoiceForm>(emptyForm);
  const [receiptForm, setReceiptForm] = useState({
    date: today(), amount: "", paymentMethodId: "", reference: "",
  });

  const invoicesQuery = useQuery({
    queryKey: ["invoices", "EInvoice"],
    queryFn: () => api.invoices.listByType("EInvoice"),
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });
  const customersQuery = useQuery({ queryKey: ["customers"], queryFn: api.customers.list });
  const branchesQuery = useQuery({ queryKey: ["branches"], queryFn: api.config.branches });
  const taxQuery = useQuery({ queryKey: ["tax-settings"], queryFn: api.settings.tax, staleTime: 60_000 });
  const paymentMethodsQuery = useQuery({
    queryKey: ["payment-methods"],
    queryFn: api.paymentMethods.list,
  });
  const stockScope = dispatchInvoice?.branch || form.branch;
  const stockItemsQuery = useQuery({
    queryKey: ["invoice-stock-items", stockScope],
    queryFn: () => api.operations.inventory(stockScope),
    enabled: Boolean(stockScope && (createOpen || dispatchInvoice)),
  });

  const invoices = invoicesQuery.data ?? [];
  const customers = (customersQuery.data ?? []).filter((customer: any) => customer.status !== "Inactive");
  const selectedCustomer = customers.find((customer: any) => String(customer.id) === form.customerId);
  const branches = [...new Set([
    ...(branchesQuery.data ?? []).filter((branch: string) =>
      (LOCATION_NAMES as readonly string[]).includes(branch)),
  ])];
  const paymentMethods = (paymentMethodsQuery.data ?? []).filter((method: any) => method.enabled !== false);
  const stockItems = stockItemsQuery.data ?? [];
  const tax = taxQuery.data?.vat;
  const vatRate = tax?.vatRegistered === true ? Number(tax.vatRate ?? 0) : 0;
  const vatInclusive = tax?.vatInclusive === true;
  const invoiceLocations = [...new Set([
    ...branches,
    ...invoices.map((invoice: any) => String(invoice.branch ?? "").trim()).filter(Boolean),
  ])].sort((a, b) => a.localeCompare(b));

  useEffect(() => {
    if (selectedLocation !== "all") setLocationFilter("all");
  }, [selectedLocation]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let vat = 0;
    let entered = 0;
    for (const line of form.lines) {
      const lineTotal = roundMilli(Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.unitPrice) || 0));
      entered += lineTotal;
      if (vatInclusive && vatRate > 0) {
        const lineVat = roundMilli(lineTotal * vatRate / (100 + vatRate));
        vat += lineVat;
        subtotal += lineTotal - lineVat;
      } else {
        subtotal += lineTotal;
        if (vatRate > 0) vat += roundMilli(lineTotal * vatRate / 100);
      }
    }
    subtotal = roundMilli(subtotal);
    vat = roundMilli(vat);
    return {
      subtotal,
      vat,
      total: vatInclusive ? roundMilli(entered) : roundMilli(subtotal + vat),
    };
  }, [form.lines, vatInclusive, vatRate]);

  const refreshInvoices = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["invoices"] }),
    queryClient.invalidateQueries({ queryKey: ["front-invoices"] }),
  ]);
  const refreshAccounting = () => Promise.all([
    refreshInvoices(),
    queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] }),
    queryClient.invalidateQueries({ queryKey: ["finance-posting-events"] }),
    queryClient.invalidateQueries({ queryKey: ["trial-balance"] }),
    queryClient.invalidateQueries({ queryKey: ["balance-sheet"] }),
    queryClient.invalidateQueries({ queryKey: ["general-ledger"] }),
    queryClient.invalidateQueries({ queryKey: ["vat-reports"] }),
    queryClient.invalidateQueries({ queryKey: ["pnl"] }),
    queryClient.invalidateQueries({ queryKey: ["revenue-management"] }),
    queryClient.invalidateQueries({ queryKey: ["inventory-items"] }),
    queryClient.invalidateQueries({ queryKey: ["inventory"] }),
    queryClient.invalidateQueries({ queryKey: ["inventory-transactions"] }),
    queryClient.invalidateQueries({ queryKey: ["invoice-stock-items"] }),
  ]);

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.invoices.create(payload),
    onSuccess: async saved => {
      await refreshInvoices();
      setCreateOpen(false);
      setForm(emptyForm());
      toast({
        title: "Draft E-Invoice saved",
        description: `${saved.invoiceNo ?? saved.no} is saved as a draft. Drafts do not post to finance.`,
      });
    },
    onError: (error: any) => toast({
      title: "Could not save E-Invoice",
      description: error.message ?? "Check the invoice details and try again.",
      variant: "destructive",
    }),
  });

  const issueMutation = useMutation({
    mutationFn: (id: string) => api.invoices.updateStatus(id, "Sent"),
    onSuccess: async result => {
      await refreshAccounting();
      setSelectedInvoice(null);
      if (result.financePosting?.status === "NeedsReview") {
        toast({
          title: "Invoice issued — finance review needed",
          description: result.financePosting.reason ?? "Check the finance posting review.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Invoice issued",
          description: "Accounts Receivable, sales, VAT, and finance reports have been refreshed.",
        });
      }
    },
    onError: (error: any) => toast({
      title: "Could not issue E-Invoice",
      description: error.message ?? "The invoice is still a draft. Try again.",
      variant: "destructive",
    }),
  });

  const receiptMutation = useMutation({
    mutationFn: (payload: any) => api.invoiceReceipts.create(payload),
    onSuccess: async result => {
      await refreshAccounting();
      setReceiptInvoice(null);
      toast({
        title: result?.status === "NeedsReview" ? "Receipt saved — finance review needed" : "Receipt recorded",
        description: result?.status === "NeedsReview"
          ? result.reason ?? "The receipt was saved, but its accounting entry needs review."
          : "The balance and finance reports have been refreshed.",
        variant: result?.status === "NeedsReview" ? "destructive" : "default",
      });
    },
    onError: (error: any) => toast({
      title: "Could not record receipt",
      description: error.message ?? "Check the payment details and try again.",
      variant: "destructive",
    }),
  });

  const dispatchMutation = useMutation({
    mutationFn: ({ invoiceId, ...body }: any) => api.invoices.dispatch(invoiceId, body),
    onSuccess: async result => {
      await refreshAccounting();
      setDispatchInvoice(null);
      setSelectedInvoice(null);
      toast({
        title: "Stock dispatched",
        description: `${result.lines?.length ?? 0} invoice line${result.lines?.length === 1 ? "" : "s"} dispatched; branch stock and Cost of Sales/Inventory were updated.`,
      });
    },
    onError: (error: any) => toast({
      title: "Stock was not dispatched",
      description: error.message ?? "The invoice, branch stock, valuation, or account mappings need review.",
      variant: "destructive",
    }),
  });

  const dateRangeError = Boolean(issueDateFrom && issueDateTo && issueDateFrom > issueDateTo);
  const effectiveLocationFilter = selectedLocation === "all" ? locationFilter : selectedLocation;
  const locationFilteredInvoices = invoices.filter((invoice: any) =>
    effectiveLocationFilter === "all" ||
    String(invoice.branch ?? "").trim().toLocaleLowerCase() === effectiveLocationFilter.toLocaleLowerCase(),
  );
  const dateFilteredInvoices = locationFilteredInvoices.filter((invoice: any) => {
    const issueDate = String(invoice.issueDate ?? invoice.date ?? "").slice(0, 10);
    return (!issueDateFrom || issueDate >= issueDateFrom) &&
      (!issueDateTo || issueDate <= issueDateTo);
  });
  const filtered = dateFilteredInvoices.filter((invoice: any) => {
    const status = invoiceStatus(invoice);
    const query = search.toLowerCase();
    const matchSearch = [
      invoice.invoiceNo ?? invoice.no,
      invoice.customerName ?? invoice.customer,
      invoice.branch,
    ].some(value => String(value ?? "").toLowerCase().includes(query));
    return !dateRangeError && matchSearch && (!statusFilter || status === statusFilter);
  });

  const stats = {
    total: dateFilteredInvoices.length,
    drafts: dateFilteredInvoices.filter((invoice: any) => invoiceStatus(invoice) === "Draft").length,
    outstanding: dateFilteredInvoices.reduce((sum: number, invoice: any) => sum + Math.max(0, Number(invoice.amountDue ?? 0)), 0),
    collected: dateFilteredInvoices.reduce((sum: number, invoice: any) =>
      ["Paid", "Partially Paid", "Overdue", "Sent"].includes(invoiceStatus(invoice))
        ? sum + Math.max(0, Number(invoice.total ?? 0) - Number(invoice.amountDue ?? 0))
        : sum, 0),
  };

  const downloadFiltered = () => {
    if (dateRangeError || filtered.length === 0) return;
    const rows = filtered.map((invoice: any) => {
      const values: Record<string, string | number> = {
        "Invoice No": invoice.invoiceNo ?? invoice.no ?? "",
        Source: invoiceSourceLabel(invoice),
        Customer: invoice.customerName ?? invoice.customer ?? "",
        Branch: invoice.branch ?? "",
        "Issue Date": String(invoice.issueDate ?? invoice.date ?? "").slice(0, 10),
        "Due Date": String(invoice.dueDate ?? "").slice(0, 10),
        Subtotal: Number(invoice.subtotal ?? 0),
        VAT: Number(invoice.vat ?? (Number(invoice.itemVat ?? 0) + Number(invoice.serviceChargeVat ?? 0))),
        Total: Number(invoice.total ?? 0),
        "Amount Due": Number(invoice.amountDue ?? 0),
        Status: invoiceStatus(invoice),
      };
      for (const [key, value] of Object.entries(values)) {
        if (typeof value === "string" && /^[=+\-@\t\r]/.test(value)) values[key] = `'${value}`;
      }
      return values;
    });
    try {
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.json_to_sheet(rows);
      sheet["!cols"] = Object.keys(rows[0]).map(header => ({ wch: Math.min(Math.max(header.length + 4, 14), 28) }));
      XLSX.utils.book_append_sheet(workbook, sheet, "E-Invoices");
      const range = issueDateFrom || issueDateTo
        ? `${issueDateFrom || "start"}-to-${issueDateTo || "end"}`
        : today();
      XLSX.writeFile(workbook, `e-invoices-${range}.xlsx`);
      toast({
        title: "E-Invoices downloaded",
        description: `${rows.length} invoice${rows.length === 1 ? "" : "s"} exported using the current filters.`,
      });
    } catch (error: any) {
      toast({
        title: "Could not download E-Invoices",
        description: error?.message ?? "Try again or use Print / Save PDF on an individual invoice.",
        variant: "destructive",
      });
    }
  };

  const updateLine = (index: number, field: keyof InvoiceLine, value: string | number) => {
    setForm(current => ({
      ...current,
      lines: current.lines.map((line, lineIndex) =>
        lineIndex === index ? { ...line, [field]: value } : line),
    }));
  };
  const selectStockItem = (index: number, itemId: string) => {
    const item = stockItems.find((candidate: any) => String(candidate.id) === itemId);
    setForm(current => ({
      ...current,
      lines: current.lines.map((line, lineIndex) => lineIndex === index
        ? {
            ...line,
            inventoryItemId: item ? String(item.id) : "",
            ...(item ? { description: String(item.item), unit: String(item.unit ?? "unit") } : {}),
          }
        : line),
    }));
  };
  const openCreate = () => {
    const preferredBranch = selectedLocation !== "all" && branches.includes(selectedLocation)
      ? selectedLocation
      : "";
    setForm({ ...emptyForm(), branch: preferredBranch });
    setCreateOpen(true);
  };
  const openDispatch = (invoice: any) => {
    const linkedLines = (invoice.items ?? []).filter((line: any) => line.inventoryItemId);
    setDispatchInvoice(invoice);
    setDispatchDate(today());
    setDispatchKey(crypto.randomUUID());
    setDispatchQuantities(Object.fromEntries(linkedLines.map((line: any) => [
      String(line.id),
      String(remainingDispatchQuantity(invoice, line)),
    ])));
  };
  const saveDispatch = () => {
    if (!dispatchInvoice || !dispatchKey) return;
    const lines = (dispatchInvoice.items ?? [])
      .filter((line: any) => line.inventoryItemId)
      .map((line: any) => ({
        invoiceLineId: Number(line.id),
        quantity: Number(dispatchQuantities[String(line.id)] ?? 0),
      }))
      .filter((line: any) => Number.isFinite(line.quantity) && line.quantity > 0);
    if (!lines.length) {
      toast({
        title: "Enter a dispatch quantity",
        description: "Set a quantity for at least one linked stock item.",
        variant: "destructive",
      });
      return;
    }
    dispatchMutation.mutate({
      invoiceId: String(dispatchInvoice.id),
      idempotencyKey: dispatchKey,
      date: dispatchDate,
      lines,
    });
  };
  const saveDraft = () => {
    const customer = customers.find((item: any) => String(item.id) === form.customerId);
    if (!customer || !form.branch || !form.date || !form.dueDate ||
        form.lines.some(line => !line.description.trim() || line.qty <= 0 || line.unitPrice < 0)) {
      toast({
        title: "Complete the invoice details",
        description: "Choose a customer and branch, enter both dates, and complete every item line.",
        variant: "destructive",
      });
      return;
    }
    if (!taxQuery.data || taxQuery.isError) {
      toast({
        title: "VAT settings unavailable",
        description: "Load the saved VAT settings before creating an E-Invoice.",
        variant: "destructive",
      });
      return;
    }
    createMutation.mutate({
      documentType: "EInvoice",
      customerId: form.customerId,
      customerName: customer.name ?? customer.customerName,
      branch: form.branch,
      date: form.date,
      dueDate: form.dueDate,
      notes: form.notes,
      status: "Draft",
      lines: form.lines.map(line => ({
        description: line.description.trim(),
        qty: Number(line.qty),
        unit: line.unit.trim() || "unit",
        unitPrice: Number(line.unitPrice),
        inventoryItemId: line.inventoryItemId || null,
      })),
    });
  };

  const openReceipt = (invoice: any) => {
    setSelectedInvoice(null);
    setReceiptInvoice(invoice);
    setReceiptForm({
      date: today(),
      amount: String(Number(invoice.amountDue ?? 0).toFixed(3)),
      paymentMethodId: String(paymentMethods[0]?.id ?? ""),
      reference: "",
    });
  };
  const saveReceipt = () => {
    const amount = Number(receiptForm.amount);
    const due = Number(receiptInvoice?.amountDue ?? 0);
    if (!receiptInvoice || !receiptForm.date || !receiptForm.paymentMethodId ||
        !Number.isFinite(amount) || amount <= 0 || amount > due + 0.0005) {
      toast({
        title: "Check the receipt details",
        description: "Choose a payment method and enter an amount no greater than the outstanding balance.",
        variant: "destructive",
      });
      return;
    }
    receiptMutation.mutate({
      sourceType: "back_office",
      invoiceId: String(receiptInvoice.id),
      date: receiptForm.date,
      amount,
      paymentMethodId: receiptForm.paymentMethodId,
      ...(receiptForm.reference.trim() ? { reference: receiptForm.reference.trim() } : {}),
    });
  };

  const printInvoice = (invoice: any) => {
    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) {
      toast({ title: "Print window blocked", description: "Allow pop-ups to print or save the E-Invoice as PDF.", variant: "destructive" });
      return;
    }
    const items = (invoice.items ?? []).map((line: any) => `
      <tr><td>${escapeHtml(line.description)}</td><td>${escapeHtml(line.qty)}</td>
      <td>${escapeHtml(line.unit)}</td><td>${fmtBHD(Number(line.unitPrice))}</td>
      <td>${fmtBHD(Number(line.total ?? Number(line.qty) * Number(line.unitPrice)))}</td></tr>`).join("");
    const isPos = invoice.sourceType === "pos_order";
    const totals = isPos
      ? `<div><span>Items subtotal</span><span>${fmtBHD(Number(invoice.subtotal))}</span></div>
         <div><span>Discount</span><span>−${fmtBHD(Number(invoice.discount))}</span></div>
         <div><span>Item VAT${invoice.vatInclusive ? " (included)" : ""}</span><span>${fmtBHD(Number(invoice.itemVat))}</span></div>
         <div><span>Service charge</span><span>${fmtBHD(Number(invoice.serviceCharge))}</span></div>
         <div><span>Service charge VAT</span><span>${fmtBHD(Number(invoice.serviceChargeVat))}</span></div>`
      : `<div><span>Subtotal</span><span>${fmtBHD(Number(invoice.subtotal))}</span></div>
         <div><span>VAT</span><span>${fmtBHD(Number(invoice.vat))}</span></div>`;
    const payments = isPos && invoice.payments?.length
      ? `<p class="muted"><strong>Paid at POS:</strong> ${invoice.payments.map((payment: any) =>
          `${escapeHtml(payment.methodName)} ${fmtBHD(Number(payment.amount))}`).join(" · ")}</p>`
      : "";
    const documentTitle = isPos
      ? "POS Sales Invoice / Receipt"
      : invoice.sourceType === "back_office" ? "Back-Office Invoice" : "E-Invoice";
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(invoice.invoiceNo)} — ${documentTitle}</title>
      <style>
        body{font:14px Arial,sans-serif;color:#172033;margin:40px}
        h1{margin-bottom:4px} .muted{color:#637083}.row{display:flex;justify-content:space-between;gap:24px;margin:24px 0}
        table{width:100%;border-collapse:collapse;margin:24px 0}th,td{padding:10px;border-bottom:1px solid #d9e0e8;text-align:left}
        th:last-child,td:last-child{text-align:right}.totals{margin-left:auto;width:280px}.totals div{display:flex;justify-content:space-between;padding:6px 0}
        .grand{font-weight:bold;border-top:2px solid #172033;padding-top:10px!important}
        @media print{body{margin:16mm}}
      </style></head><body>
      <h1>${documentTitle}</h1><div class="muted">${escapeHtml(invoice.invoiceNo)}</div>
      <div class="row"><div><strong>Bill to</strong><br>${escapeHtml(invoice.customerName)}<br>${escapeHtml(invoice.branch)}</div>
      <div><strong>Issue date</strong><br>${fmtDate(invoice.issueDate)}${isPos ? "" : `<br><br><strong>Due date</strong><br>${fmtDate(invoice.dueDate)}`}</div></div>
      <table><thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Unit price</th><th>Total</th></tr></thead><tbody>${items}</tbody></table>
      <div class="totals">${totals}
      <div class="grand"><span>Total</span><span>${fmtBHD(Number(invoice.total))}</span></div></div>
      ${payments}${invoice.notes ? `<p class="muted">${escapeHtml(invoice.notes)}</p>` : ""}
      <script>window.onload=()=>window.print()</script></body></html>`);
    printWindow.document.close();
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 pb-20 md:p-8">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">E-Invoices</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            View customer E-Invoices, Back-Office Invoices, and completed POS bills in one register.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">In-app electronic invoices; this screen does not submit invoices to a government portal.</p>
          <p className="mt-1 text-xs text-muted-foreground">Completed POS bills appear from saved sale, VAT, and payment records. Older POS sales without those details are not reconstructed, and POS accounting is not posted twice.</p>
        </div>
        <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_auto_auto_auto] xl:items-center">
          <div className="relative w-full min-w-0">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search invoices…" className="h-10 rounded-xl pl-9" />
          </div>
          <ExcelBulkImport
            {...invoiceImportDefinition(customers, branches)}
            title="Upload E-Invoices"
            description="Upload Excel or CSV rows to create new draft E-Invoices."
            filename="e-invoices-sample"
            buttonClassName="h-10 w-full justify-center xl:w-auto"
            notice="Uploaded invoices are saved as drafts only. The server calculates VAT; no accounting entry is posted until you issue an invoice. Do not upload the same invoice file twice, as it will create duplicate drafts."
            disabled={customersQuery.isLoading || customersQuery.isError || customers.length === 0 ||
              branchesQuery.isLoading || branchesQuery.isError || taxQuery.isLoading || taxQuery.isError || !taxQuery.data}
            onImport={data => api.invoices.create({ ...data, documentType: "EInvoice" })}
            onComplete={async () => {
              await refreshInvoices();
              toast({
                title: "Draft E-Invoices imported",
                description: "Successful rows are saved as drafts. Review them before issuing.",
              });
            }}
          />
          <Button
            variant="outline"
            onClick={downloadFiltered}
            disabled={invoicesQuery.isLoading || dateRangeError || filtered.length === 0}
            className="h-10 w-full justify-center gap-2 rounded-xl xl:w-auto"
          >
            <Download className="h-4 w-4" />Download Excel
          </Button>
          <Button onClick={openCreate} disabled={customersQuery.isLoading || branchesQuery.isLoading || taxQuery.isLoading} className="h-10 w-full justify-center gap-2 rounded-xl xl:w-auto">
            <Plus className="h-4 w-4" /> New Customer Invoice
          </Button>
        </div>
      </div>

      {(invoicesQuery.isError || customersQuery.isError || branchesQuery.isError || taxQuery.isError) && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          Some invoice data or settings could not be loaded. Refresh the page before creating or issuing an invoice.
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          { label: "Total invoices", value: String(stats.total), color: "text-foreground" },
          { label: "Drafts", value: String(stats.drafts), color: "text-slate-600" },
          { label: "Outstanding", value: fmtBHD(stats.outstanding), color: "text-amber-700" },
          { label: "Collected", value: fmtBHD(stats.collected), color: "text-emerald-700" },
        ].map(card => (
          <Card key={card.label} className="rounded-2xl p-5">
            <p className="text-sm text-muted-foreground">{card.label}</p>
            <p className={`mt-1 text-xl font-bold ${card.color}`}>{card.value}</p>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {["", "Draft", "Sent", "Partially Paid", "Overdue", "Paid"].map(status => (
          <button key={status || "All"} onClick={() => setStatusFilter(status)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${statusFilter === status ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}>
            {status || "All"}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        {selectedLocation === "all" && (
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="einvoice-filter-location" className="text-xs text-muted-foreground">Location</Label>
            <select
              id="einvoice-filter-location"
              data-testid="select-einvoice-location"
              value={locationFilter}
              onChange={event => setLocationFilter(event.target.value)}
              className="block h-10 w-60 max-w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="all">All Locations</option>
              {invoiceLocations.map(location => (
                <option key={location} value={location}>{location}</option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="einvoice-filter-from" className="text-xs text-muted-foreground">Issue date from</Label>
          <Input id="einvoice-filter-from" type="date" value={issueDateFrom} onChange={event => setIssueDateFrom(event.target.value)} className="w-44" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="einvoice-filter-to" className="text-xs text-muted-foreground">Issue date to</Label>
          <Input id="einvoice-filter-to" type="date" value={issueDateTo} onChange={event => setIssueDateTo(event.target.value)} className="w-44" />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!issueDateFrom && !issueDateTo}
          onClick={() => {
            setIssueDateFrom("");
            setIssueDateTo("");
          }}
        >
          Clear dates
        </Button>
        <p className="ml-auto text-xs text-muted-foreground">
          {filtered.length} matching invoice{filtered.length === 1 ? "" : "s"} · summary totals follow the date and location filters
        </p>
      </div>
      {dateRangeError && <p role="alert" className="text-sm text-destructive">The start date must be on or before the end date.</p>}

      <Card className="overflow-hidden rounded-2xl">
        {invoicesQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Loading E-Invoices…</div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-muted-foreground">
            {search || statusFilter || issueDateFrom || issueDateTo || effectiveLocationFilter !== "all"
              ? "No matching E-Invoices."
              : "No E-Invoices yet. Create a draft to get started."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[950px] text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-5 py-3">Invoice</th><th className="px-5 py-3">Source</th>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Branch</th><th className="px-5 py-3">Issued</th>
                  <th className="px-5 py-3 text-right">VAT</th><th className="px-5 py-3 text-right">Total</th>
                  <th className="px-5 py-3 text-right">Due</th><th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((invoice: any) => {
                  const status = invoiceStatus(invoice);
                  return (
                    <tr key={invoice.id} className="cursor-pointer hover:bg-muted/20" onClick={() => setSelectedInvoice(invoice)}>
                      <td className="px-5 py-4 font-mono font-semibold text-primary">{invoice.invoiceNo ?? invoice.no}</td>
                      <td className="px-5 py-4"><Badge variant="outline">{invoiceSourceLabel(invoice)}</Badge></td>
                      <td className="px-5 py-4 font-medium">{invoice.customerName ?? invoice.customer}</td>
                      <td className="px-5 py-4 text-muted-foreground">{invoice.branch}</td>
                      <td className="px-5 py-4 text-muted-foreground">{fmtDate(invoice.issueDate)}</td>
                      <td className="px-5 py-4 text-right font-mono">{fmtBHD(Number(invoice.vat))}</td>
                      <td className="px-5 py-4 text-right font-mono font-semibold">{fmtBHD(Number(invoice.total))}</td>
                      <td className="px-5 py-4 text-right font-mono">{fmtBHD(Number(invoice.amountDue))}</td>
                      <td className="px-5 py-4"><Badge variant="outline" className={statusClasses[status] ?? ""}>{status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-x-hidden overflow-y-auto rounded-2xl p-4 sm:max-w-[760px] sm:p-6">
          <DialogHeader>
            <DialogTitle>New Customer Invoice</DialogTitle>
            <DialogDescription>
              For direct, corporate, or catering invoices. Use POS Terminal for dine-in and takeaway; completed POS bills appear here automatically. Save as a draft first; issuing creates the accounting entry.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="einvoice-customer">Customer *</Label>
                <Popover open={customerPickerOpen} onOpenChange={setCustomerPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button id="einvoice-customer" type="button" variant="outline" role="combobox"
                      aria-label="Customer *" aria-expanded={customerPickerOpen} aria-haspopup="listbox"
                      data-testid="select-customer"
                      disabled={customersQuery.isLoading || customersQuery.isError || customers.length === 0}
                      className="h-11 w-full justify-between rounded-xl border-input bg-background px-3 text-left font-normal hover:bg-accent/40">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <UserRound className="size-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 text-left">
                          <span className={`block truncate text-sm ${selectedCustomer ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                            {selectedCustomer?.name ?? selectedCustomer?.customerName ?? "Search and select a customer"}
                          </span>
                          {selectedCustomer?.phone && <span className="block truncate text-xs text-muted-foreground">{selectedCustomer.phone}</span>}
                        </span>
                      </span>
                      <ChevronsUpDown className="ml-2 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" aria-label="Choose customer"
                    className="w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-xl p-0 shadow-lg">
                    <Command label="Search customers">
                      <CommandInput placeholder="Search by name, phone, or email…" aria-label="Search customers" data-testid="search-customers" />
                      <CommandList>
                        <CommandEmpty>No customers match that search.</CommandEmpty>
                        <CommandGroup>
                          {customers.map((customer: any) => {
                            const customerName = String(customer.name ?? customer.customerName ?? "Unnamed customer");
                            const secondary = [customer.phone, customer.email].filter(Boolean).join(" · ");
                            const searchValue = [customerName, customer.phone, customer.email, customer.customerNo, customer.customerCode]
                              .filter(Boolean).join(" ");
                            const isSelected = String(customer.id) === form.customerId;
                            return (
                              <CommandItem key={customer.id} value={searchValue}
                                data-testid={`option-customer-${customer.id}`}
                                onSelect={() => {
                                  setForm(current => ({ ...current, customerId: String(customer.id) }));
                                  setCustomerPickerOpen(false);
                                }}
                                className="mx-1 my-0.5 min-h-12 cursor-pointer rounded-lg px-3 py-2">
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground">
                                  {customerName.split(/\s+/).slice(0, 2).map((part: string) => part[0]).join("").toUpperCase()}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-medium">{customerName}</span>
                                  {secondary && <span className="block truncate text-xs text-muted-foreground">{secondary}</span>}
                                </span>
                                <Check className={`ml-auto size-4 shrink-0 text-primary ${isSelected ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
                              </CommandItem>
                            );
                          })}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                {customersQuery.isLoading && <p className="text-xs text-muted-foreground" role="status">Loading customers…</p>}
                {customersQuery.isError && (
                  <p className="text-xs text-rose-700" role="alert">
                    Could not load customers. <button type="button" className="underline underline-offset-2" onClick={() => customersQuery.refetch()}>Retry</button>
                  </p>
                )}
                {!customersQuery.isLoading && !customersQuery.isError && (
                  <p className={`text-xs ${customers.length === 0 ? "text-amber-700" : "text-muted-foreground"}`}>
                    {customers.length === 0 ? "No active customers are available. " : "Choose an existing customer, or "}
                    <Link href="/crm/customers" target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {customers.length === 0 ? "add or activate one in Customer Management" : "add a customer"}
                    </Link>
                    {customers.length === 0 ? " in a new tab, then return here." : "."}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="einvoice-branch">Branch *</Label>
                <select id="einvoice-branch" value={form.branch} onChange={event => {
                  const branch = event.target.value;
                  const hadLinks = form.lines.some(line => line.inventoryItemId);
                  setForm(current => ({
                    ...current,
                    branch,
                    lines: current.lines.map(line => ({ ...line, inventoryItemId: "" })),
                  }));
                  if (hadLinks) toast({
                    title: "Stock links cleared",
                    description: "Stock items are branch-specific. Select the correct items for the new branch.",
                  });
                }}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select branch</option>
                  {branches.map(branch => <option key={branch} value={branch}>{branch}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="einvoice-date">Issue date *</Label>
                <Input id="einvoice-date" type="date" value={form.date} onChange={event => setForm(current => ({ ...current, date: event.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="einvoice-due-date">Due date *</Label>
                <Input id="einvoice-due-date" type="date" min={form.date} value={form.dueDate} onChange={event => setForm(current => ({ ...current, dueDate: event.target.value }))} />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <Label>Invoice lines *</Label>
                    <p className="mt-1 text-xs text-muted-foreground">Link inventory only for physical goods being sent out. Leave services unlinked; stock changes only when you record dispatch.</p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm(current => ({
                  ...current, lines: [...current.lines, { description: "", qty: 1, unit: "unit", unitPrice: 0, inventoryItemId: "" }],
                }))}>Add line</Button>
              </div>
              {form.lines.map((line, index) => (
                <div key={index} className="grid min-w-0 grid-cols-2 gap-3 rounded-xl border p-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(3.5rem,0.6fr)_minmax(4rem,0.7fr)_minmax(5rem,0.85fr)_auto] lg:items-end">
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor={`einvoice-line-stock-${index}`} className="text-xs">Stock item (optional)</Label>
                    <SearchableSelect
                      id={`einvoice-line-stock-${index}`}
                      value={line.inventoryItemId ?? ""}
                      onValueChange={value => selectStockItem(index, value)}
                      disabled={!form.branch || stockItemsQuery.isLoading}
                      options={[
                        { value: "", label: form.branch ? "Service / non-stock" : "Select branch first" },
                        ...stockItems.map((item: any) => {
                          const stockLabel = Number.isFinite(Number(item.currentStock ?? item.current_stock))
                            ? `${Number(item.currentStock ?? item.current_stock)} ${item.unit}`
                            : `stock needs review · ${item.unit}`;
                          return {
                            value: String(item.id),
                            label: `${item.item} · ${stockLabel}`,
                            searchText: `${item.item} ${item.unit}`,
                          };
                        }),
                      ]}
                      placeholder={form.branch ? "Service / non-stock" : "Select branch first"}
                      searchPlaceholder="Search stock items…"
                      className="h-10 rounded-xl px-2 text-left"
                      aria-label={`Stock item for invoice line ${index + 1}`}
                    />
                    {stockItemsQuery.isError && form.branch && <p className="text-xs text-rose-700">Could not load this branch’s stock items.</p>}
                  </div>
                  <div className="min-w-0 space-y-1"><Label htmlFor={`einvoice-line-description-${index}`} className="text-xs">Description</Label><Input id={`einvoice-line-description-${index}`} value={line.description} readOnly={Boolean(line.inventoryItemId)} onChange={event => updateLine(index, "description", event.target.value)} placeholder="Product or service" /></div>
                  <div className="min-w-0 space-y-1"><Label htmlFor={`einvoice-line-qty-${index}`} className="text-xs">Quantity</Label><Input id={`einvoice-line-qty-${index}`} type="number" min="0.001" step="0.001" value={line.qty} onChange={event => updateLine(index, "qty", Number(event.target.value))} /></div>
                  <div className="min-w-0 space-y-1"><Label htmlFor={`einvoice-line-unit-${index}`} className="text-xs">Unit</Label><Input id={`einvoice-line-unit-${index}`} value={line.unit} readOnly={Boolean(line.inventoryItemId)} onChange={event => updateLine(index, "unit", event.target.value)} /></div>
                  <div className="min-w-0 space-y-1"><Label htmlFor={`einvoice-line-price-${index}`} className="text-xs">Unit price (BHD)</Label><Input id={`einvoice-line-price-${index}`} type="number" min="0" step="0.001" value={line.unitPrice} onChange={event => updateLine(index, "unitPrice", Number(event.target.value))} /></div>
                  <Button type="button" variant="ghost" disabled={form.lines.length === 1} aria-label={`Remove line ${index + 1}`}
                    onClick={() => setForm(current => ({ ...current, lines: current.lines.filter((_, lineIndex) => lineIndex !== index) }))}>Remove</Button>
                </div>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-[1fr_280px]">
              <div className="space-y-2"><Label htmlFor="einvoice-notes">Notes</Label><Input id="einvoice-notes" value={form.notes} onChange={event => setForm(current => ({ ...current, notes: event.target.value }))} placeholder="Optional note for the customer" /></div>
              <div className="space-y-1 rounded-xl bg-muted/40 p-4 text-sm">
                <div className="flex justify-between"><span>Subtotal</span><span className="font-mono">{fmtBHD(totals.subtotal)}</span></div>
                <div className="flex justify-between"><span>VAT ({vatRate}%)</span><span className="font-mono">{fmtBHD(totals.vat)}</span></div>
                <div className="flex justify-between border-t pt-2 font-bold"><span>Total</span><span className="font-mono">{fmtBHD(totals.total)}</span></div>
                <p className="pt-1 text-xs text-muted-foreground">VAT is calculated from saved company tax settings and rechecked by the server.</p>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={saveDraft} disabled={createMutation.isPending || taxQuery.isLoading || !customers.length || !branches.length}>
              {createMutation.isPending ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin" />Saving…</> : "Save draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedInvoice} onOpenChange={open => !open && setSelectedInvoice(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-[700px]">
          {selectedInvoice && (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  {selectedInvoice.invoiceNo ?? selectedInvoice.no}
                  <Badge variant="outline" className={statusClasses[invoiceStatus(selectedInvoice)] ?? ""}>{invoiceStatus(selectedInvoice)}</Badge>
                  <Badge variant="outline">{invoiceSourceLabel(selectedInvoice)}</Badge>
                </DialogTitle>
                <DialogDescription>{selectedInvoice.customerName} · {selectedInvoice.branch}</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {[
                  ["Issue date", fmtDate(selectedInvoice.issueDate)],
                  ["Due date", fmtDate(selectedInvoice.dueDate)],
                  ["Outstanding", fmtBHD(Number(selectedInvoice.amountDue))],
                  ["Total", fmtBHD(Number(selectedInvoice.total))],
                ].map(([label, value]) => <div key={label} className="rounded-xl bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold">{value}</p></div>)}
              </div>
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[600px] text-sm">
                  <thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="p-3">Item</th><th className="p-3 text-right">Qty</th><th className="p-3 text-right">Price</th><th className="p-3 text-right">Total</th></tr></thead>
                  <tbody className="divide-y">
                    {(selectedInvoice.items ?? []).map((line: any, index: number) => <tr key={line.id ?? index}>
                      <td className="p-3">
                        <p>{line.description}</p>
                        {selectedInvoice.sourceType !== "pos_order" && <p className="mt-1 text-xs text-muted-foreground">
                          {line.inventoryItemId
                            ? `Stock linked · ${remainingDispatchQuantity(selectedInvoice, line).toFixed(3)} ${line.unit} remaining to dispatch`
                            : "Not linked to stock · service/non-stock"}
                        </p>}
                      </td><td className="p-3 text-right">{line.qty} {line.unit}</td>
                      <td className="p-3 text-right font-mono">{fmtBHD(Number(line.unitPrice))}</td>
                      <td className="p-3 text-right font-mono">{fmtBHD(Number(line.total ?? Number(line.qty) * Number(line.unitPrice)))}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
              {selectedInvoice.dispatches?.length > 0 && <div className="space-y-2 rounded-xl border p-3">
                <p className="text-sm font-semibold">Stock dispatch history</p>
                {selectedInvoice.dispatches.map((dispatch: any) => <div key={dispatch.id} className="rounded-lg bg-muted/30 p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>{fmtDate(dispatch.date)} · {dispatch.branch}</span>
                    <span className="font-mono">{fmtBHD(Number(dispatch.totalCost))}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {dispatch.lines.map((line: any) => `${line.itemName}: ${Number(line.quantity).toFixed(3)} ${line.unit}`).join(" · ")}
                  </p>
                  <Badge className="mt-2" variant="outline">{dispatch.financePosting?.status ?? "Finance status unavailable"}</Badge>
                </div>)}
              </div>}
              <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
                {selectedInvoice.sourceType === "pos_order" ? <>
                  <div className="flex justify-between"><span>Items subtotal</span><span>{fmtBHD(Number(selectedInvoice.subtotal))}</span></div>
                  <div className="flex justify-between"><span>Discount</span><span>−{fmtBHD(Number(selectedInvoice.discount))}</span></div>
                  <div className="flex justify-between"><span>Item VAT{selectedInvoice.vatInclusive ? " (included)" : ""}</span><span>{fmtBHD(Number(selectedInvoice.itemVat))}</span></div>
                  <div className="flex justify-between"><span>Service charge</span><span>{fmtBHD(Number(selectedInvoice.serviceCharge))}</span></div>
                  <div className="flex justify-between"><span>Service charge VAT</span><span>{fmtBHD(Number(selectedInvoice.serviceChargeVat))}</span></div>
                </> : <>
                  <div className="flex justify-between"><span>Subtotal</span><span>{fmtBHD(Number(selectedInvoice.subtotal))}</span></div>
                  <div className="flex justify-between"><span>VAT</span><span>{fmtBHD(Number(selectedInvoice.vat))}</span></div>
                </>}
                <div className="flex justify-between border-t pt-2 text-base font-bold"><span>Total</span><span>{fmtBHD(Number(selectedInvoice.total))}</span></div>
                <div className="flex justify-between text-muted-foreground"><span>Amount due</span><span>{fmtBHD(Number(selectedInvoice.amountDue))}</span></div>
              </div>
              {selectedInvoice.sourceType === "pos_order" && selectedInvoice.payments?.length > 0 &&
                <div className="rounded-xl bg-muted/30 p-3 text-sm">
                  <p className="font-medium">Paid at POS</p>
                  <div className="mt-1 space-y-1">
                    {selectedInvoice.payments.map((payment: any, index: number) => (
                      <div key={`${payment.paymentMethodId}-${index}`} className="flex justify-between gap-3">
                        <span>{payment.methodName}</span><span className="font-mono">{fmtBHD(Number(payment.amount))}</span>
                      </div>
                    ))}
                  </div>
                </div>}
              {selectedInvoice.notes && <p className="rounded-xl bg-muted/30 p-3 text-sm">{selectedInvoice.notes}</p>}
              {invoiceStatus(selectedInvoice) === "Draft" && <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">This is a draft. It will not change accounting reports or stock until issued and, for linked goods, dispatched.</p>}
              {selectedInvoice.financePosting?.status === "NeedsReview" && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {selectedInvoice.sourceType === "pos_order" ? "The POS sale is recorded, but its accounting entry needs review: " : "Finance posting needs review: "}
                {selectedInvoice.financePosting.reason}
              </p>}
              <DialogFooter className="flex-wrap gap-2 border-t pt-4">
                <Button variant="outline" onClick={() => printInvoice(selectedInvoice)} className="gap-2"><Download className="h-4 w-4" />Print / Save PDF</Button>
                {selectedInvoice.sourceType !== "pos_order" && invoiceStatus(selectedInvoice) === "Draft" && <Button onClick={() => issueMutation.mutate(String(selectedInvoice.id))} disabled={issueMutation.isPending} className="gap-2">
                  {issueMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Issue invoice
                </Button>}
                {selectedInvoice.sourceType !== "pos_order" && ["Sent", "Partially Paid", "Overdue"].includes(invoiceStatus(selectedInvoice)) && Number(selectedInvoice.amountDue) > 0 && <Button onClick={() => openReceipt(selectedInvoice)} className="gap-2"><Receipt className="h-4 w-4" />Record receipt</Button>}
                {selectedInvoice.sourceType !== "pos_order" &&
                  ["Sent", "Partially Paid", "Overdue", "Paid"].includes(invoiceStatus(selectedInvoice)) &&
                  (selectedInvoice.items ?? []).some((line: any) => line.inventoryItemId && remainingDispatchQuantity(selectedInvoice, line) > 0) &&
                  <Button onClick={() => openDispatch(selectedInvoice)} className="gap-2"><Send className="h-4 w-4" />Dispatch stock</Button>}
                <Button variant="outline" onClick={() => setSelectedInvoice(null)}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!dispatchInvoice} onOpenChange={open => {
        if (!open && !dispatchMutation.isPending) setDispatchInvoice(null);
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Dispatch invoice stock</DialogTitle>
            <DialogDescription>
              {dispatchInvoice?.invoiceNo ?? dispatchInvoice?.no} · {dispatchInvoice?.branch}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
              Dispatch reduces stock at this branch and posts the matching Cost of Sales and Inventory entry together. The invoice and payment entries are not posted again.
            </p>
            <div className="space-y-2">
              <Label htmlFor="invoice-dispatch-date">Dispatch date *</Label>
              <Input id="invoice-dispatch-date" type="date" value={dispatchDate} onChange={event => setDispatchDate(event.target.value)} />
            </div>
            <div className="space-y-2">
              {(dispatchInvoice?.items ?? []).filter((line: any) =>
                line.inventoryItemId && remainingDispatchQuantity(dispatchInvoice, line) > 0,
              ).map((line: any) => {
                const remaining = remainingDispatchQuantity(dispatchInvoice, line);
                const stockItem = stockItems.find((item: any) => String(item.id) === String(line.inventoryItemId));
                const currentStock = Number(stockItem?.currentStock ?? stockItem?.current_stock);
                return <div key={line.id} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[1fr_150px] sm:items-center">
                  <div>
                    <p className="font-medium">{line.description}</p>
                    <p className="text-xs text-muted-foreground">
                      Remaining on invoice: {remaining.toFixed(3)} {line.unit} · Available at branch: {Number.isFinite(currentStock) ? `${currentStock.toFixed(3)} ${line.unit}` : "check required"}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`dispatch-qty-${line.id}`} className="text-xs">Dispatch quantity</Label>
                    <Input id={`dispatch-qty-${line.id}`} type="number" min="0" max={remaining} step="0.001"
                      value={dispatchQuantities[String(line.id)] ?? ""}
                      onChange={event => setDispatchQuantities(current => ({ ...current, [String(line.id)]: event.target.value }))} />
                  </div>
                </div>;
              })}
            </div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setDispatchInvoice(null)} disabled={dispatchMutation.isPending}>Cancel</Button>
            <Button onClick={saveDispatch} disabled={dispatchMutation.isPending || !dispatchDate}>
              {dispatchMutation.isPending ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin" />Posting…</> : "Confirm dispatch"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!receiptInvoice} onOpenChange={open => !open && setReceiptInvoice(null)}>
        <DialogContent className="rounded-2xl sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Record customer receipt</DialogTitle>
            <DialogDescription>{receiptInvoice?.invoiceNo ?? receiptInvoice?.no} · Outstanding {fmtBHD(Number(receiptInvoice?.amountDue ?? 0))}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2"><Label htmlFor="receipt-date">Receipt date *</Label><Input id="receipt-date" type="date" value={receiptForm.date} onChange={event => setReceiptForm(current => ({ ...current, date: event.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="receipt-amount">Amount (BHD) *</Label><Input id="receipt-amount" type="number" min="0.001" step="0.001" max={Number(receiptInvoice?.amountDue ?? 0)} value={receiptForm.amount} onChange={event => setReceiptForm(current => ({ ...current, amount: event.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="receipt-method">Payment method *</Label>
              <select id="receipt-method" value={receiptForm.paymentMethodId} onChange={event => setReceiptForm(current => ({ ...current, paymentMethodId: event.target.value }))} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select payment method</option>
                {paymentMethods.map((method: any) => <option key={method.id} value={String(method.id)}>{method.name ?? method.label ?? method.method}</option>)}
              </select>
              {paymentMethods.length === 0 && <p className="text-xs text-amber-700">Enable a payment method in settings before recording a receipt.</p>}
            </div>
            <div className="space-y-2"><Label htmlFor="receipt-reference">Reference (optional)</Label><Input id="receipt-reference" value={receiptForm.reference} onChange={event => setReceiptForm(current => ({ ...current, reference: event.target.value }))} placeholder="Card slip, bank transfer, etc." /></div>
          </div>
          <DialogFooter className="gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setReceiptInvoice(null)}>Cancel</Button>
            <Button onClick={saveReceipt} disabled={receiptMutation.isPending || paymentMethods.length === 0}>
              {receiptMutation.isPending ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin" />Saving…</> : <><Receipt className="mr-2 h-4 w-4" />Record receipt</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
