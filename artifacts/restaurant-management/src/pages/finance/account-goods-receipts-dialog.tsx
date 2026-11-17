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

  const renderActivityLine = (line: NonNullable<typeof activity>["lines"][number]) => {
    const sourceLabel = financeSourceLabel(line.sourceType, line.sourceEventType);
    const accountLabel = [line.accountCode, line.accountName].filter(hasDisplayValue).join(" · ");
    const metadata = [
      hasDisplayValue(sourceLabel) && <span key="source"><span className="font-medium text-foreground">Source:</span> {sourceLabel}</span>,
      hasDisplayValue(accountLabel) && <span key="account"><span className="font-medium text-foreground">Account:</span> {accountLabel}</span>,
      hasDisplayValue(line.journalDescription) && line.journalDescription !== line.description && (
        <span key="journal-description"><span className="font-medium text-foreground">Journal description:</span> {line.journalDescription}</span>
      ),
      hasDisplayValue(line.division) && <span key="division"><span className="font-medium text-foreground">Division:</span> {line.division}</span>,
      hasDisplayValue(line.costCenter) && <span key="cost-center"><span className="font-medium text-foreground">Cost centre:</span> {line.costCenter}</span>,
    ].filter(Boolean);

    return (
      <article
        key={line.id}
        data-testid={`activity-line-${line.id}`}
        className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm transition-shadow hover:shadow-md"
      >
        <div className="flex flex-col gap-3 border-b bg-muted/20 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={journalHref(line.journalId)}
                className="font-mono text-sm font-bold tracking-tight text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid={`activity-voucher-${line.id}`}
                title="Open the posted journal entry"
              >
                {display(line.voucher)}
              </a>
              <Badge variant="outline" className="border-primary/20 bg-primary/[0.05] text-[10px] font-semibold">{voucherTypeLabel(line.voucherType)}</Badge>
              <span className="text-xs tabular-nums text-muted-foreground">{formatDate(line.date)}</span>
            </div>
            {hasDisplayValue(line.description) && (
              <p className="mt-1.5 text-sm leading-snug text-foreground">
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Line</span>
                <span className="font-medium">{line.description}</span>
              </p>
            )}
          </div>
          <div className="flex items-baseline justify-between gap-3 sm:block sm:text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Running balance</p>
            <p className="font-mono text-base font-bold tabular-nums tracking-tight text-foreground" data-testid={`activity-balance-${line.id}`}>
              {formatBhd(line.balance)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x border-b sm:grid-cols-4">
          <div className="px-4 py-3 sm:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Debit</p>
            <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground" data-testid={`activity-debit-${line.id}`}>
              {formatBhd(line.debit)}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Credit</p>
            <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground" data-testid={`activity-credit-${line.id}`}>
              {formatBhd(line.credit)}
            </p>
          </div>
          {hasDisplayValue(line.branch) && <div className="border-t px-4 py-3 sm:border-t-0 sm:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Branch</p>
            <p className="mt-1 text-sm font-medium">{line.branch}</p>
          </div>}
          {hasDisplayValue(line.referenceNo) && <div className="border-t px-4 py-3 sm:border-t-0 sm:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Linked document</p>
            <p className="mt-1 text-sm font-semibold">
              {sourceHref(line)
                ? <a className="text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={sourceHref(line)!}>{line.referenceNo}</a>
                : line.referenceNo}
            </p>
          </div>}
        </div>
        {metadata.length > 0 && (
          <div className="flex flex-wrap gap-x-5 gap-y-2 px-4 py-3 text-xs text-muted-foreground sm:px-5">
            {metadata.map((item, index) => <span key={index} className="[&>span:first-child]:mr-1">{item}</span>)}
          </div>
        )}
      </article>
    );
  };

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
                  <span className="font-mono text-primary">{account?.code}</span>
                  <span className="mx-2 font-normal text-muted-foreground">·</span>
                  {account?.name}
                </DialogTitle>
                <DialogDescription className="mt-1.5 max-w-3xl">
                  Reconcile the posted balance and follow each movement to its voucher, source and linked document.
                </DialogDescription>
              </div>
              <div className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-2 text-xs sm:min-w-[220px]">
                {activity?.account && <>
                  <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Classification</p><p className="mt-0.5 font-medium">{display(activity.account.classification)}</p></div>
                  <div><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Account type</p><p className="mt-0.5 font-medium">{display(activity.account.type)}</p></div>
                  <div className="col-span-2"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Account branch</p><p className="mt-0.5 font-medium">{display(activity.account.branch)}</p></div>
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
                    <div className="grid grid-cols-2 overflow-hidden rounded-lg border bg-muted/20 sm:grid-cols-4">
                      <div className="border-b p-3 sm:border-b-0 sm:border-r sm:p-4">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Opening balance</p>
                        <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums tracking-tight" data-testid="value-opening-balance">{formatBhd(activity.openingBalance)}</p>
                      </div>
                      <div className="border-b p-3 sm:border-b-0 sm:border-r sm:p-4">
                        <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><ArrowDownLeft className="h-3 w-3" /> Total debit</p>
                        <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums tracking-tight" data-testid="value-total-debit">{formatBhd(activity.totalDebit)}</p>
                      </div>
                      <div className="border-r p-3 sm:p-4">
                        <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><ArrowUpRight className="h-3 w-3" /> Total credit</p>
                        <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums tracking-tight" data-testid="value-total-credit">{formatBhd(activity.totalCredit)}</p>
                      </div>
                      <div className="border-t border-primary/20 bg-primary/[0.07] p-3 sm:border-l sm:border-t-0 sm:p-4">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">Closing balance</p>
                        <p className="mt-1.5 font-mono text-sm font-bold tabular-nums tracking-tight text-primary" data-testid="value-closing-balance">{formatBhd(activity.closingBalance)}</p>
                      </div>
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
                      <div className="space-y-3">
                        {activity.lines.map(renderActivityLine)}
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
                    return (
                      <Card key={note.id} data-testid={`grn-card-${note.id}`} className="rounded-xl p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-primary">{note.no || `GRN #${note.id}`}</h3>
                            <p className="text-xs text-muted-foreground">{formatDate(note.date)}</p>
                          </div>
                          {note.status && <Badge variant="outline">{note.status}</Badge>}
                        </div>
                        <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                          <p><span className="text-muted-foreground">Vendor: </span>{note.vendor || "—"}</p>
                          <p><span className="text-muted-foreground">Branch: </span>{note.branch || "—"}</p>
                          <p><span className="text-muted-foreground">PO Ref: </span>{note.poRef || "—"}</p>
                        </div>
                        {lines.length > 0 && (
                          <div className="divide-y rounded-lg border">
                            {lines.map((line, index) => {
                              const values = lineValues(line);
                              return (
                                <div key={`${note.id}-line-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                                  <span className="font-medium">{line.item || "Item"}</span>
                                  <span className="text-muted-foreground">
                                    {values.received} {line.unit || ""} × BHD {values.unitCost.toFixed(3)}
                                  </span>
                                  <span className="font-medium">BHD {values.total.toFixed(3)}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {note.remarks && <p className="text-sm text-muted-foreground">Remarks: {note.remarks}</p>}
                        <div className="flex justify-between border-t pt-2 text-sm font-semibold">
                          <span>Total received</span>
                          <span>BHD {lines.reduce((total, line) => total + lineValues(line).total, 0).toFixed(3)}</span>
                        </div>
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
