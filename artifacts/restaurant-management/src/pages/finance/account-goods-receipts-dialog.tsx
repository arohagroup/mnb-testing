import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getListAccountActivityQueryKey, useListAccountActivity } from "@workspace/api-client-react";
import { ArrowDownLeft, ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, ClipboardList, RotateCw, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { financeSourceLabel, voucherTypeLabel } from "@/lib/finance-voucher-label";

interface GoodsReceiptLine {
  item?: string;
  receivedQty?: number;
  received_qty?: number;
  unit?: string;
  unitCost?: number;
  unit_cost?: number;
}

interface GoodsReceiptNote {
  id: string | number;
  no: string;
  date?: string;
  poRef?: string;
  vendor?: string;
  branch?: string;
  accountId?: string | number | null;
  status?: string;
  lines?: GoodsReceiptLine[] | string | null;
  remarks?: string;
}

interface Props {
  account: { id: string | number; code: string; name: string } | null;
  onClose: () => void;
}

type DetailsTab = "activity" | "receipts";

function receiptLines(note: GoodsReceiptNote): GoodsReceiptLine[] {
  if (Array.isArray(note.lines)) return note.lines;
  if (typeof note.lines !== "string") return [];
  try {
    const parsed = JSON.parse(note.lines);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function lineValues(line: GoodsReceiptLine) {
  const received = Number(line.receivedQty ?? line.received_qty ?? 0);
  const unitCost = Number(line.unitCost ?? line.unit_cost ?? 0);
  return {
    received: Number.isFinite(received) ? received : 0,
    unitCost: Number.isFinite(unitCost) ? unitCost : 0,
    total: Number.isFinite(received) && Number.isFinite(unitCost) ? received * unitCost : 0,
  };
}

function formatDate(date?: string): string {
  if (!date) return "—";
  const value = date.slice(0, 10);
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function formatBhd(value?: number | null): string {
  const amount = Number(value ?? 0);
  return `BHD ${(Number.isFinite(amount) ? amount : 0).toLocaleString("en-BH", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })}`;
}

function display(value?: string | null): string {
  return value?.trim() || "—";
}

function hasDisplayValue(value?: string | null): value is string {
  const normalized = value?.trim();
  return Boolean(normalized && normalized !== "—" && normalized !== "-");
}

const OPAQUE_IDENTIFIER_PATTERN = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{24}|[0-9a-f]{32,})$/i;
const EMBEDDED_OPAQUE_IDENTIFIER_PATTERN = /\b(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{24}|[0-9a-f]{32,})\b/gi;

function readableText(value?: string | null): string {
  if (!hasDisplayValue(value)) return "—";
  return value.trim().replace(EMBEDDED_OPAQUE_IDENTIFIER_PATTERN, "linked record");
}

function readableIdentifier(value?: string | null): string {
  if (!hasDisplayValue(value) || OPAQUE_IDENTIFIER_PATTERN.test(value.trim())) return "—";
  return readableText(value);
}

export function AccountGoodsReceiptsDialog({ account, onClose }: Props) {
  const accountId = account ? String(account.id) : "";
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<DetailsTab>("activity");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [branch, setBranch] = useState("");
  const [sourceType, setSourceType] = useState("");
  useEffect(() => {
    setPage(1);
    setActiveTab("activity");
    setSearch("");
    setAppliedSearch("");
    setDateFrom("");
    setDateTo("");
    setBranch("");
    setSourceType("");
  }, [accountId]);

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const activityParams = {
    accountId,
    page,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    branch: branch || undefined,
    sourceType: sourceType || undefined,
    search: appliedSearch || undefined,
  };
  const activityQuery = useListAccountActivity(activityParams, {
    query: {
      enabled: !!accountId && !invalidDateRange,
      queryKey: getListAccountActivityQueryKey(activityParams),
    },
  });
  const activity = activityQuery.data;
  const activityTransactions = new Map<string, NonNullable<typeof activity>["lines"]>();
  activity?.lines.forEach(line => {
    const transactionKey = line.journalId || `line:${line.id}`;
    activityTransactions.set(transactionKey, [...(activityTransactions.get(transactionKey) ?? []), line]);
  });

  const notesQuery = useQuery<GoodsReceiptNote[]>({
    queryKey: ["account-goods-receipts", accountId],
    queryFn: () => api.accounts.goodsReceipts(accountId),
    enabled: !!accountId,
    staleTime: 0,
  });
  const notes = Array.isArray(notesQuery.data) ? notesQuery.data : [];
  const firstLine = activity && activity.totalCount > 0
    ? (activity.page - 1) * activity.pageSize + 1
    : 0;
  const lastLine = activity ? Math.min(activity.page * activity.pageSize, activity.totalCount) : 0;
  const hasFilters = Boolean(search || dateFrom || dateTo || branch || sourceType);

  const clearFilters = () => {
    setSearch("");
    setAppliedSearch("");
    setDateFrom("");
    setDateTo("");
    setBranch("");
    setSourceType("");
    setPage(1);
  };

  const journalHref = (journalId: string) =>
    `/finance/journal-entries?journal=${encodeURIComponent(journalId)}&from=account-activity`;
  const sourceHref = (line: NonNullable<typeof activity>["lines"][number]) =>
    line.sourceType === "goods_receiving" && line.sourceId
      ? `/procurement/receiving?grnId=${encodeURIComponent(line.sourceId)}&grnNo=${encodeURIComponent(line.referenceNo)}&from=account-activity`
      : null;

  return (
    <Dialog open={!!account} onOpenChange={open => !open && onClose()}>
      <DialogContent className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden rounded-2xl border-border/80 bg-background p-0 shadow-xl sm:max-w-5xl">
        <DialogHeader>
          <div className="border-b bg-muted/20 px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  <BookOpen className="h-3.5 w-3.5 text-primary" />
                  Finance audit trail <span aria-hidden="true" className="text-border">/</span> Read only
                </div>
                <DialogTitle className="text-xl tracking-tight sm:text-2xl" data-testid="account-detail-title">
                  <span className="font-mono text-primary">{readableIdentifier(account?.code)}</span>
                  <span className="mx-2 font-normal text-muted-foreground">·</span>
                  {readableText(account?.name)}
                </DialogTitle>
                <DialogDescription className="mt-1.5 max-w-3xl">
                  Reconcile the posted balance and follow each movement to its voucher, source and linked document.
                </DialogDescription>
              </div>
              <div className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-2 text-xs sm:min-w-[220px]">
                {activity?.account && <>
                  <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Classification</p><p className="mt-0.5 font-medium">{readableText(activity.account.classification)}</p></div>
                  <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Account type</p><p className="mt-0.5 font-medium">{readableText(activity.account.type)}</p></div>
                  <div className="col-span-2"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Account branch</p><p className="mt-0.5 font-medium">{readableText(activity.account.branch)}</p></div>
                </>}
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="flex shrink-0 gap-1 border-b px-5 sm:px-7" role="tablist" aria-label="Account details">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "activity"}
            data-testid="tab-account-activity"
            onClick={() => setActiveTab("activity")}
            className={`flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${activeTab === "activity" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            <ClipboardList className="h-4 w-4" /> Posted activity
            {activity && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums">{activity.totalCount}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "receipts"}
            data-testid="tab-linked-grns"
            onClick={() => setActiveTab("receipts")}
            className={`flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${activeTab === "receipts" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            <BookOpen className="h-4 w-4" /> Linked GRNs
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-7 sm:py-5">
          {activeTab === "activity" ? (
            <div className="space-y-5" role="tabpanel" data-testid="panel-account-activity">
              {activityQuery.isLoading ? (
                <div className="space-y-4" aria-label="Loading account activity" data-testid="activity-loading">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[0, 1, 2, 3].map(item => <div key={item} className="h-20 animate-pulse rounded-xl bg-muted/70" />)}
                  </div>
                  {[0, 1, 2].map(item => <div key={item} className="h-36 animate-pulse rounded-xl bg-muted/70" />)}
                </div>
              ) : activityQuery.isError ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center" data-testid="activity-error">
                  <p role="alert" className="text-sm font-medium text-destructive">Unable to load posted account activity.</p>
                  <p className="mt-1 text-xs text-muted-foreground">Your account details are unchanged. Try loading the history again.</p>
                  <Button variant="outline" className="mt-4 rounded-xl gap-2" onClick={() => void activityQuery.refetch()} data-testid="button-retry-activity">
                    <RotateCw className="h-4 w-4" /> Try again
                  </Button>
                </div>
              ) : activity ? (
                <>
                  <section aria-label="Account balance reconciliation" data-testid="account-reconciliation" className="rounded-xl border bg-card p-4 sm:p-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold tracking-tight">Balance reconciliation</h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">Account-wide posted totals · BHD · Normal-side balance</p>
                      </div>
                      <span className="rounded-full border bg-muted/50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {activity.account.isGroupAccount ? "Group account" : "Posting account"}
                      </span>
                    </div>
                    <p className="mb-3 mt-2 max-w-4xl text-[11px] leading-relaxed text-muted-foreground">
                      Opening balance is derived from the current chart balance less all posted movements. Draft and unposted entries are excluded. Filters below narrow the history list; these reconciliation totals remain account-wide.
                    </p>
                    <div className="overflow-x-auto rounded-lg border">
                      <table className="w-full text-sm" aria-label="Balance reconciliation totals">
                        <thead className="bg-muted/40 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                          <tr><th scope="col" className="px-4 py-2.5 font-semibold">Reconciliation item</th><th scope="col" className="px-4 py-2.5 text-right font-semibold">Account-wide total · BHD</th></tr>
                        </thead>
                        <tbody className="divide-y">
                          <tr><th scope="row" className="px-4 py-3 text-left font-medium">Opening balance</th><td className="px-4 py-3 text-right font-mono font-semibold tabular-nums" data-testid="value-opening-balance">{formatBhd(activity.openingBalance)}</td></tr>
                          <tr><th scope="row" className="px-4 py-3 text-left font-medium"><span className="inline-flex items-center gap-1"><ArrowDownLeft className="h-3 w-3 text-muted-foreground" />Total debit</span></th><td className="px-4 py-3 text-right font-mono font-semibold tabular-nums" data-testid="value-total-debit">{formatBhd(activity.totalDebit)}</td></tr>
                          <tr><th scope="row" className="px-4 py-3 text-left font-medium"><span className="inline-flex items-center gap-1"><ArrowUpRight className="h-3 w-3 text-muted-foreground" />Total credit</span></th><td className="px-4 py-3 text-right font-mono font-semibold tabular-nums" data-testid="value-total-credit">{formatBhd(activity.totalCredit)}</td></tr>
                        </tbody>
                        <tfoot className="border-t bg-primary/[0.05]">
                          <tr><th scope="row" className="px-4 py-3 text-left font-semibold text-primary">Closing balance</th><td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-primary" data-testid="value-closing-balance">{formatBhd(activity.closingBalance)}</td></tr>
                        </tfoot>
                      </table>
                    </div>
                  </section>

                  <section aria-label="Posted movement history">
                    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold">Posted movement history</h2>
                        <p className="text-xs text-muted-foreground">Open a voucher to inspect its posted journal. Linked receipt references open the source GRN.</p>
                      </div>
                      {activity.totalCount > 0 && (
                        <p className="text-xs tabular-nums text-muted-foreground" data-testid="activity-result-range">
                          {firstLine}–{lastLine} of {activity.totalCount}
                        </p>
                      )}
                    </div>
                      <div className="mb-4 rounded-xl border bg-muted/10 p-3 sm:p-4">
                       <p className="mb-3 flex items-center gap-2 text-[11px] leading-relaxed text-muted-foreground">
                         <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                         Posted journal lines linked to finance posting events or approved opening-balance records.
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                        <label className="relative space-y-1 sm:col-span-2 lg:col-span-1">
                          <span className="block text-[11px] font-medium text-muted-foreground">Search</span>
                          <span className="relative block">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              value={search}
                              onChange={event => { setSearch(event.target.value); setPage(1); }}
                              placeholder="Voucher, reference, description…"
                              className="pl-9"
                              data-testid="activity-filter-search"
                            />
                          </span>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-muted-foreground">From</span>
                          <Input type="date" value={dateFrom} onChange={event => { setDateFrom(event.target.value); setPage(1); }} data-testid="activity-filter-date-from" />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-muted-foreground">To</span>
                          <Input type="date" value={dateTo} onChange={event => { setDateTo(event.target.value); setPage(1); }} data-testid="activity-filter-date-to" />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-muted-foreground">Branch</span>
                          <select
                            value={branch}
                            onChange={event => { setBranch(event.target.value); setPage(1); }}
                            className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                            data-testid="activity-filter-branch"
                          >
                            <option value="">All branches</option>
                            {(activity.availableBranches ?? []).map(value => <option key={value} value={value}>{value}</option>)}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-muted-foreground">Source</span>
                          <select
                            value={sourceType}
                            onChange={event => { setSourceType(event.target.value); setPage(1); }}
                            className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                            data-testid="activity-filter-source"
                          >
                            <option value="">All sources</option>
                            {(activity.availableSources ?? []).map(value => {
                              const [type, event] = value.split(":");
                              return <option key={value} value={value}>{financeSourceLabel(type, event) || value}</option>;
                            })}
                          </select>
                        </label>
                      </div>
                      {invalidDateRange && <p role="alert" className="mt-2 text-xs text-destructive">The “From” date must be on or before the “To” date.</p>}
                      {hasFilters && (
                        <Button type="button" variant="ghost" size="sm" className="mt-2 h-8 gap-1.5 px-2 text-xs" onClick={clearFilters} data-testid="button-clear-activity-filters">
                          <X className="h-3.5 w-3.5" /> Clear filters
                        </Button>
                      )}
                    </div>
                    {activity.lines.length === 0 ? (
                      <div className="rounded-xl border border-dashed bg-muted/20 px-5 py-10 text-center" data-testid="activity-empty">
                        <ClipboardList className="mx-auto h-7 w-7 text-muted-foreground/60" />
                        <p className="mt-2 text-sm font-medium">{hasFilters ? "No matching posted movements" : "No posted movements yet"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{hasFilters ? "Adjust or clear the filters to see more account activity." : "When a journal is posted to this account or a child account, its voucher trail will appear here."}</p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {Array.from(activityTransactions.entries()).map(([transactionKey, lines]) => {
                          const transaction = lines[0];
                          const voucher = readableIdentifier(transaction.voucher);
                          const sourceLabel = readableText(financeSourceLabel(transaction.sourceType, transaction.sourceEventType));
                          const reference = readableIdentifier(transaction.referenceNo);
                          const journalDescription = readableText(transaction.journalDescription);
                          return (
                            <article
                              key={transactionKey}
                              data-testid={`activity-transaction-${transaction.voucher}`}
                              className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
                            >
                              <div className="overflow-x-auto border-b">
                                <table className="w-full min-w-[900px] text-left text-xs" aria-label={`Transaction summary for ${voucher === "—" ? "posted journal" : voucher}`}>
                                  <thead className="bg-muted/30 text-[10px] uppercase tracking-wide text-muted-foreground">
                                    <tr>
                                      {["Voucher", "Type", "Date", "Source", "Reference", "Description", "Lines"].map(label => (
                                        <th key={label} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">{label}</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    <tr className="align-top">
                                      <td className="whitespace-nowrap px-3 py-3 font-semibold">
                                        <a
                                          href={journalHref(transaction.journalId)}
                                          className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                          data-testid={`activity-voucher-${transaction.id}`}
                                          title="Open the posted journal entry"
                                        >
                                          {voucher === "—" ? "Voucher not assigned" : voucher}
                                        </a>
                                      </td>
                                      <td className="px-3 py-3">{readableText(voucherTypeLabel(transaction.voucherType))}</td>
                                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">{formatDate(transaction.date)}</td>
                                      <td className="px-3 py-3">{sourceLabel}</td>
                                      <td className="px-3 py-3 font-medium">
                                        {reference === "—" ? "—" : sourceHref(transaction)
                                          ? <a className="text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={sourceHref(transaction)!}>{reference}</a>
                                          : reference}
                                      </td>
                                      <td className="max-w-[240px] whitespace-normal px-3 py-3">{journalDescription}</td>
                                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">{lines.length} {lines.length === 1 ? "line" : "lines"}</td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full min-w-[1000px] text-left text-xs" aria-label={`Account lines for ${voucher === "—" ? "posted journal" : voucher}`}>
                                  <thead className="bg-muted/30 text-[10px] uppercase tracking-wide text-muted-foreground">
                                    <tr>
                                      {["Account / journal line", "Division / cost centre", "Source document", "Branch", "Debit", "Credit", "Running balance"].map(label => (
                                        <th key={label} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">{label}</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y">
                                    {lines.map(line => {
                                      const lineAccount = [readableIdentifier(line.accountCode), readableText(line.accountName)].filter(value => value !== "—").join(" · ");
                                      const lineReference = readableIdentifier(line.referenceNo);
                                      const linkedSource = sourceHref(line);
                                      return (
                                        <tr key={line.id} data-testid={`activity-line-${line.id}`} className="align-top hover:bg-muted/10">
                                          <td className="max-w-[280px] px-3 py-3">
                                            <p className="font-medium"><span className="mr-1 text-muted-foreground">Account:</span>{hasDisplayValue(lineAccount) ? lineAccount : "Account not specified"}</p>
                                            <p className="mt-1 whitespace-normal text-foreground">{readableText(line.description)}</p>
                                          </td>
                                          <td className="px-3 py-3 text-muted-foreground">
                                            {[readableText(line.division), readableText(line.costCenter)].filter(value => value !== "—").join(" · ") || "—"}
                                          </td>
                                          <td className="px-3 py-3 font-medium">
                                            {lineReference !== "—" ? (
                                              linkedSource
                                                ? <a className="text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={linkedSource}>{lineReference}</a>
                                                : lineReference
                                            ) : "—"}
                                          </td>
                                          <td className="px-3 py-3">{readableText(line.branch)}</td>
                                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums" data-testid={`activity-debit-${line.id}`}>{formatBhd(line.debit)}</td>
                                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums" data-testid={`activity-credit-${line.id}`}>{formatBhd(line.credit)}</td>
                                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold tabular-nums" data-testid={`activity-balance-${line.id}`}>{formatBhd(line.balance)}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              ) : null}
            </div>
          ) : (
            <section className="space-y-3" role="tabpanel" data-testid="panel-linked-grns">
              <div className="mb-4">
                <h2 className="text-sm font-semibold">Linked Goods Receipt Notes</h2>
                <p className="text-xs text-muted-foreground">GRNs appear when this account was selected on the receipt or affected by its posted journal. This reference list does not post entries.</p>
              </div>
              {notesQuery.isLoading ? (
                <div className="space-y-3" aria-label="Loading linked goods receipt notes" data-testid="grn-loading">
                  {[0, 1].map(item => <div key={item} className="h-32 animate-pulse rounded-xl bg-muted/70" />)}
                </div>
              ) : notesQuery.isError ? (
                <div className="py-8 text-center space-y-3" data-testid="grn-error">
                  <p role="alert" className="text-sm text-destructive">Unable to load goods receipt notes.</p>
                  <Button variant="outline" className="rounded-xl" onClick={() => void notesQuery.refetch()} data-testid="button-retry-grns">Try again</Button>
                </div>
              ) : notes.length === 0 ? (
                <p className="rounded-xl border border-dashed bg-muted/20 px-5 py-10 text-center text-sm text-muted-foreground" data-testid="grn-empty">
                  No goods receipt notes are linked to or posted against this account yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {notes.map(note => {
                    const lines = receiptLines(note);
                    const receiptNumber = readableIdentifier(note.no);
                    const receiptLabel = receiptNumber === "—" ? "Goods Receipt Note" : receiptNumber;
                    return (
                      <Card key={note.id} data-testid={`grn-card-${note.id}`} className="rounded-xl p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-primary">{receiptLabel}</h3>
                            <p className="text-xs text-muted-foreground">{formatDate(note.date)}</p>
                          </div>
                          {hasDisplayValue(note.status) && <Badge variant="outline">{readableText(note.status)}</Badge>}
                        </div>
                        <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                          <p><span className="text-muted-foreground">Vendor: </span>{readableText(note.vendor)}</p>
                          <p><span className="text-muted-foreground">Branch: </span>{readableText(note.branch)}</p>
                          <p><span className="text-muted-foreground">PO Ref: </span>{readableIdentifier(note.poRef)}</p>
                        </div>
                        {lines.length > 0 ? (
                          <div className="overflow-x-auto rounded-lg border">
                            <table className="w-full min-w-[560px] text-sm" aria-label={`Items received on ${receiptLabel}`}>
                              <thead className="bg-muted/30 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                                <tr>
                                  {["Item", "Received quantity", "Unit cost", "Line total"].map(label => (
                                    <th key={label} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">{label}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y">
                                {lines.map((line, index) => {
                                  const values = lineValues(line);
                                  return (
                                    <tr key={`${note.id}-line-${index}`} className="hover:bg-muted/10">
                                      <td className="px-3 py-2.5 font-medium">{readableText(line.item) === "—" ? "Item" : readableText(line.item)}</td>
                                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{values.received} {readableText(line.unit) === "—" ? "" : readableText(line.unit)}</td>
                                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatBhd(values.unitCost)}</td>
                                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums">{formatBhd(values.total)}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="border-t bg-muted/20">
                                <tr>
                                  <th scope="row" colSpan={3} className="px-3 py-2.5 text-right font-semibold">Total received for this GRN</th>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{formatBhd(lines.reduce((total, line) => total + lineValues(line).total, 0))}</td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        ) : <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">No receipt line details were provided for this GRN.</p>}
                        {hasDisplayValue(note.remarks) && <p className="text-sm text-muted-foreground">Remarks: {readableText(note.remarks)}</p>}
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t px-5 py-3 sm:px-7">
          {activeTab === "activity" ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                disabled={!activity || activity.page <= 1 || activityQuery.isFetching}
                onClick={() => setPage(current => Math.max(1, current - 1))}
                data-testid="button-activity-previous"
                aria-label="Previous activity page"
              >
                <ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span>
              </Button>
              <span className="min-w-16 text-center text-xs tabular-nums text-muted-foreground" data-testid="activity-page-indicator">
                {activityQuery.isLoading
                  ? "Loading…"
                  : activity
                    ? activity.totalPages > 0 ? `Page ${activity.page} of ${activity.totalPages}` : "No pages"
                    : "—"}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                disabled={!activity || activity.page >= activity.totalPages || activityQuery.isFetching}
                onClick={() => setPage(current => current + 1)}
                data-testid="button-activity-next"
                aria-label="Next activity page"
              >
                <span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : <span className="text-xs text-muted-foreground">Linked records · Reference only</span>}
          <Button variant="outline" className="rounded-xl" onClick={onClose} data-testid="button-close-account-details">
            Close details
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
