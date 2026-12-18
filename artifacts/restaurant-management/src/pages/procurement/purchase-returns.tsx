import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import type { PurchaseCredit, PurchaseCreditInput } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { PopupDetailRow } from "@/components/ui/popup-detail-row";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NavigationContextBreadcrumb } from "@/components/navigation-context-breadcrumb";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Field, selectCls } from "@/components/procurement/report-shell";
import { useToast } from "@/hooks/use-toast";
import { useCreditMutations, useWorkspace } from "@/hooks/use-procurement";
import { fmtBHD, fmtDate, fmtQty, norm, round3, statusClass, todayDate } from "@/lib/procurement-utils";

const blank = { invoiceId: "", orderId: "", grnReturnId: "", date: todayDate(), quantity: "", reason: "", notes: "" };

export default function PurchaseReturns() {
  const ws = useWorkspace("purchase-returns");
  const { toast } = useToast();
  const { create, update, changeStatus } = useCreditMutations();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ edit: PurchaseCredit | null; v: typeof blank } | null>(null);
  const [detail, setDetail] = useState<PurchaseCredit | null>(null);
  const [decision, setDecision] = useState<{ c: PurchaseCredit; status: "Confirmed" | "Cancelled" } | null>(null);
  const [err, setErr] = useState("");

  const d = ws.data;
  const credits = d?.credits ?? [];
  const invoices = (d?.invoices ?? []).filter(i => ["Received", "Paid"].includes(i.status));
  const allOrders = d?.orders ?? [];
  const sourceLinkHandled = useRef(false);
  useEffect(() => {
    if (sourceLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("creditId");
    const requestedNo = params.get("creditNo");
    if (!requestedId && !requestedNo) {
      sourceLinkHandled.current = true;
      return;
    }
    if (ws.isLoading) return;
    sourceLinkHandled.current = true;
    const requested = credits.find(credit =>
      (requestedId && String(credit.id) === requestedId)
      || (requestedNo && credit.no === requestedNo),
    );
    if (requested) setDetail(requested);
    else setQ(requestedNo || requestedId || "");
  }, [credits, ws.isLoading]);

  const remainingFor = (invoiceId: number) => {
    const inv = (d?.invoices ?? []).find(i => i.id === invoiceId);
    const used = credits.filter(c => c.sourceInvoiceId === invoiceId && c.status === "Confirmed").reduce((t, c) => t + c.quantity, 0);
    return inv ? round3(inv.quantity - used) : 0;
  };

  const v = form?.v ?? blank;
  const inv = invoices.find(i => String(i.id) === v.invoiceId) ?? (d?.invoices ?? []).find(i => String(i.id) === v.invoiceId);
  const orders = allOrders.filter(o => o.status === "Received" && (!inv || norm(o.vendorName) === norm(inv.vendor)));
  const order = allOrders.find(o => o.id === v.orderId);
  const grnReturns = (d?.goodsReturns ?? []).filter(g => inv && order && norm(g.vendor) === norm(inv.vendor) && g.branch === order.branch
    && g.lines.some(l => norm(l.item) === norm(inv.item))
    && !credits.some(c => c.status === "Confirmed" && c.receiptReturnId === g.id && c.id !== form?.edit?.id));
  const remaining = inv ? remainingFor(inv.id) : 0;
  const qty = Number(v.quantity) || 0;
  const net = inv ? round3(qty * inv.unitPrice) : 0;
  const vatRate = inv ? inv.vat : 0; // percent
  const vat = round3(net * vatRate / 100);
  const valid = !!inv && !!order && !!v.date && qty > 0 && qty <= remaining && !!v.reason.trim();

  const shown = credits.filter(c => (!status || c.status === status) &&
    (!q.trim() || [c.no, c.sourceInvoiceNo, c.purchaseOrderNo, c.vendorName, c.item, c.reason].join(" ").toLowerCase().includes(q.trim().toLowerCase())));

  const openForm = (edit: PurchaseCredit | null) => {
    setErr("");
    setForm({
      edit,
      v: edit ? {
        invoiceId: String(edit.sourceInvoiceId), orderId: edit.purchaseOrderId, grnReturnId: edit.receiptReturnId ? String(edit.receiptReturnId) : "",
        date: edit.date.slice(0, 10), quantity: String(edit.quantity), reason: edit.reason, notes: edit.notes,
      } : { ...blank, date: todayDate() },
    });
  };
  const setV = (p: Partial<typeof blank>) => form && setForm({ ...form, v: { ...form.v, ...p } });

  const save = () => {
    if (!form || !inv || !order) return;
    const data: PurchaseCreditInput = {
      sourceInvoiceId: inv.id, purchaseOrderId: order.id, date: v.date, quantity: qty, reason: v.reason.trim(),
      ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
      ...(v.grnReturnId ? { receiptReturnId: Number(v.grnReturnId) } : {}),
    };
    const opts = {
      onSuccess: () => { setForm(null); toast({ title: form.edit ? "Draft updated" : "Draft saved", description: "No payable change until confirmed." }); },
      onError: (e: Error) => setErr(e.message || "Could not save the credit."),
    };
    if (form.edit) update.mutate({ id: form.edit.id, data: { ...data, version: form.edit.version } }, opts);
    else create.mutate({ data }, opts);
  };

  const decide = () => {
    if (!decision) return;
    changeStatus.mutate({ id: decision.c.id, data: { status: decision.status, version: decision.c.version } }, {
      onSuccess: () => { toast({ title: `Credit ${decision.status.toLowerCase()}` }); setDecision(null); setDetail(null); },
      onError: (e: Error) => setErr(e.message || "Could not change status."),
    });
  };

  const busy = create.isPending || update.isPending;

  return (
    <div className="p-4 sm:p-6 space-y-5" data-testid="page-purchase-returns">
      <NavigationContextBreadcrumb destination="Purchase Return" />
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Purchase Return</h1>
          <p className="mt-1 text-sm text-muted-foreground max-w-3xl">
            Supplier credit against a finalized vendor invoice, with its supporting LPO. Confirming reduces the linked invoice payable. It does not adjust stock or refund cash. Finance reverses the verified invoice journal or flags the credit for review.
          </p>
          {d && <p className="mt-1 text-xs text-muted-foreground">Server snapshot {new Date(d.generatedAt).toLocaleString()} - refreshes every 30 seconds</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={() => void ws.refetch()} disabled={ws.isFetching}>
            <RefreshCw className={`h-4 w-4 ${ws.isFetching ? "animate-spin" : ""}`} />Refresh
          </Button>
          <Button size="sm" className="gap-2" onClick={() => openForm(null)} disabled={!d} data-testid="button-new-credit"><Plus className="h-4 w-4" />New Purchase Return</Button>
        </div>
      </header>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Status" id="pc-status">
            <select id="pc-status" className={selectCls} value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">All</option><option>Draft</option><option>Confirmed</option><option>Cancelled</option>
            </select>
          </Field>
          <Field label="Search" id="pc-q"><Input id="pc-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Credit, invoice, LPO, supplier" /></Field>
          <Button variant="ghost" size="sm" onClick={() => { setStatus(""); setQ(""); }}>Reset</Button>
        </div>
      </Card>

      {ws.isLoading ? <Skeleton className="h-64" /> : ws.isError ? (
        <Card className="p-8 text-center" role="alert"><p className="text-sm text-destructive">Could not load purchase returns.</p><Button className="mt-4" onClick={() => void ws.refetch()}>Retry</Button></Card>
      ) : shown.length === 0 ? (
        <Card className="p-10 text-center"><p className="font-medium">No purchase returns</p><p className="mt-1 text-sm text-muted-foreground">{credits.length ? "Nothing matches the filters." : "Create a draft credit from a received invoice."}</p></Card>
      ) : (
        <Card className="p-4">
          <DataTable
            data={shown}
            columns={[
              {
                field: "no",
                headerName: "Credit",
                filterable: true,
                minWidth: 115,
                cellRenderer: ({ data: c }: { data?: PurchaseCredit }) =>
                  c ? (
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => { setErr(""); setDetail(c); }}>
                      {c.no}
                    </button>
                  ) : null,
              },
              { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
              { field: "vendorName", headerName: "Supplier", filterable: true, minWidth: 145, flex: 1.2 },
              { field: "branch", headerName: "Branch", filterable: true, minWidth: 115, cellClass: "text-xs text-muted-foreground" },
              { colId: "invLpo", headerName: "Invoice / LPO", filterable: true, minWidth: 145, valueGetter: ({ data: c }) => (c ? `${c.sourceInvoiceNo} · ${c.purchaseOrderNo}` : "") },
              { field: "item", headerName: "Item", filterable: true, minWidth: 140, flex: 1.1 },
              {
                field: "status",
                headerName: "Status",
                filterable: true,
                minWidth: 120,
                cellRenderer: ({ data: c }: { data?: PurchaseCredit }) =>
                  c ? <Badge variant="outline" className={statusClass(c.status)}>{c.status}</Badge> : null,
              },
              { field: "quantity", headerName: "Qty", dataType: "number", decimals: 3, minWidth: 90 },
              { field: "total", headerName: "Total", dataType: "currency", filterable: true, minWidth: 120, cellClass: "font-semibold" },
            ]}
            exportFilename="purchase_returns"
            ariaLabel="Purchase credits"
            getRowId={(row) => String(row.id)}
          />
        </Card>
      )}

      {/* Create / edit */}
      <Dialog open={!!form} onOpenChange={o => { if (!o && !busy) setForm(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form?.edit ? `Edit ${form.edit.no}` : "New Purchase Return"}</DialogTitle>
            <DialogDescription>Draft only. The server snapshots the authoritative price and VAT on save.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vendor invoice (Received or Paid)" id="pc-inv">
              <SearchableSelect
                id="pc-inv"
                value={v.invoiceId}
                onValueChange={value => setV({ invoiceId: value, orderId: "", grnReturnId: "" })}
                options={[
                  { value: "", label: invoices.length ? "Select invoice" : "No invoice candidates" },
                  ...(inv && !invoices.includes(inv) ? [{ value: String(inv.id), label: `${inv.invoiceNo || inv.no} / row ${inv.no} - ${inv.item} - ${inv.vendor}` }] : []),
                  ...invoices.map(i => ({
                    value: String(i.id),
                    label: `${i.invoiceNo || i.no} / row ${i.no} - ${i.item} - ${i.vendor}`,
                    searchText: `${i.invoiceNo ?? ""} ${i.no} ${i.item} ${i.vendor}`,
                  })),
                ]}
                placeholder={invoices.length ? "Select invoice" : "No invoice candidates"}
                searchPlaceholder="Search invoice, item, or vendor…"
                className={selectCls}
              />
            </Field>
            <Field label="Received LPO (same supplier)" id="pc-lpo">
              <SearchableSelect
                id="pc-lpo"
                value={v.orderId}
                disabled={!inv}
                onValueChange={value => setV({ orderId: value, grnReturnId: "" })}
                options={[
                  { value: "", label: "Select LPO" },
                  ...orders.map(o => ({ value: String(o.id), label: `${o.no} - ${o.branch} - ${fmtBHD(o.total)}`, searchText: `${o.no} ${o.branch}` })),
                ]}
                placeholder="Select LPO"
                searchPlaceholder="Search LPO number or branch…"
                className={selectCls}
              />
            </Field>
            <Field label="Date" id="pc-date"><Input id="pc-date" type="date" value={v.date} onChange={e => setV({ date: e.target.value })} /></Field>
            <Field label="Quantity" id="pc-qty">
              <Input id="pc-qty" type="number" min="0" step="0.001" value={v.quantity} aria-invalid={qty > remaining} aria-describedby="pc-qty-err" onChange={e => setV({ quantity: e.target.value })} />
              {inv && qty > remaining && <p id="pc-qty-err" role="alert" className="text-xs text-red-700">Maximum returnable is {fmtQty(remaining)}.</p>}
            </Field>
            <div className="sm:col-span-2"><Field label="Reason" id="pc-reason"><Input id="pc-reason" maxLength={200} value={v.reason} onChange={e => setV({ reason: e.target.value })} /></Field></div>
            <div className="sm:col-span-2">
              <Field label="Linked goods receipt return (optional)" id="pc-grn">
                <SearchableSelect
                  id="pc-grn"
                  value={v.grnReturnId}
                  disabled={!order}
                  onValueChange={value => setV({ grnReturnId: value })}
                  options={[
                    { value: "", label: "None" },
                    ...grnReturns.map(g => ({ value: String(g.id), label: `${g.no} - ${g.sourceGrnNo} - ${fmtDate(g.date)}`, searchText: `${g.no} ${g.sourceGrnNo}` })),
                  ]}
                  placeholder="None"
                  searchPlaceholder="Search GRN return…"
                  className={selectCls}
                />
              </Field>
            </div>
            <div className="sm:col-span-2"><Field label="Notes (optional)" id="pc-notes"><Textarea id="pc-notes" rows={2} maxLength={2000} value={v.notes} onChange={e => setV({ notes: e.target.value })} /></Field></div>
          </div>
          {invoices.length === 0 && (
            <p role="note" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">No Received or Paid invoices are available to you. Branch-limited users only see legacy invoices without a branch after an all-outlet staff member has explicitly mapped them by saving a draft credit.</p>
          )}
          <p className="text-xs text-muted-foreground">The goods receipt return is supporting evidence only. Its units are not converted into invoice quantity; enter the invoice quantity yourself.</p>
          {inv && (
            <div className="rounded-xl bg-muted/40 p-3 text-sm space-y-1" aria-live="polite">
              <div className="flex justify-between"><span>Invoiced quantity</span><span className="tabular-nums">{fmtQty(inv.quantity)} {inv.item}</span></div>
              <div className="flex justify-between"><span>Remaining (confirmed credits only)</span><span className={`tabular-nums ${qty > remaining ? "text-red-700 font-semibold" : ""}`}>{fmtQty(remaining)}</span></div>
              <div className="flex justify-between"><span>Net estimate</span><span className="tabular-nums">{fmtBHD(net)}</span></div>
              <div className="flex justify-between"><span>VAT estimate ({vatRate.toFixed(1)}%)</span><span className="tabular-nums">{fmtBHD(vat)}</span></div>
              <div className="flex justify-between font-semibold"><span>Total estimate</span><span className="tabular-nums">{fmtBHD(round3(net + vat))}</span></div>
              {order && inv.total > order.total + 0.0005 && (
                <p className="text-xs text-amber-800 pt-1">Invoice total ({fmtBHD(inv.total)}) exceeds LPO total incl. VAT ({fmtBHD(order.total)}). The draft can be saved for review, but the server will block confirmation.</p>
              )}
              {qty > remaining && <p className="text-xs text-red-700">Quantity exceeds what remains. The server will refuse to confirm an overreturn.</p>}
            </div>
          )}
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={!valid || busy} data-testid="button-save-credit">{busy ? "Saving..." : "Save draft"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details */}
      <Dialog open={!!detail && !decision} onOpenChange={o => { if (!o) setDetail(null); }}>
        <DialogContent className="popup-detail-dialog min-w-0 w-[calc(100vw-2rem)] max-w-6xl max-h-[90vh] overflow-x-hidden overflow-y-auto rounded-2xl">
          {detail && <>
            <DialogHeader>
              <NavigationContextBreadcrumb destination="Purchase Return" />
              <DialogTitle>{detail.no}</DialogTitle>
              <DialogDescription>{detail.vendorName} - {detail.branch}</DialogDescription>
            </DialogHeader>
            <PopupDetailRow
              ariaLabel="Purchase return details"
              fields={[
                { label: "Status", value: `${detail.status} (v${detail.version})` },
                { label: "Date", value: fmtDate(detail.date) },
                { label: "Invoice", value: detail.sourceInvoiceNo },
                { label: "LPO", value: detail.purchaseOrderNo },
                { label: "GRN Return", value: detail.receiptReturnId ? `#${detail.receiptReturnId}` : "None" },
                { label: "Item", value: `${detail.item} x ${fmtQty(detail.quantity)}` },
                { label: "Unit Price", value: fmtBHD(detail.unitPrice) },
                { label: "Net", value: fmtBHD(detail.netAmount) },
                { label: `VAT (${detail.vatRate.toFixed(1)}%)`, value: fmtBHD(detail.vatAmount) },
                { label: "Total", value: fmtBHD(detail.total), valueClassName: "text-primary" },
                { label: "Reason", value: detail.reason },
                { label: "Notes", value: detail.notes || "-" },
                { label: "Created", value: `${detail.createdBy} ${detail.createdAt ? new Date(detail.createdAt).toLocaleString() : ""}` },
                { label: "Confirmed", value: detail.confirmedBy ? `${detail.confirmedBy} ${new Date(detail.confirmedAt).toLocaleString()}` : "-" },
                { label: "Finance Status", value: detail.financeStatus || "-" },
                { label: "Finance Reason", value: detail.financeReason || "-" },
              ]}
            />
            {detail.financeStatus === "NeedsReview" && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-800">Finance needs review: the original GL posting is missing.</p>}
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            {detail.status === "Draft" && (
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => { setErr(""); setDecision({ c: detail, status: "Cancelled" }); }}>Cancel draft</Button>
                <Button variant="outline" onClick={() => { const c = detail; setDetail(null); openForm(c); }}>Edit</Button>
                <Button disabled={!d?.canConfirm} title={d?.canConfirm ? undefined : "You do not have permission to confirm"} onClick={() => { setErr(""); setDecision({ c: detail, status: "Confirmed" }); }}>Confirm</Button>
              </DialogFooter>
            )}
            {detail.status !== "Draft" && <p className="text-xs text-muted-foreground">{detail.status} credits are immutable.</p>}
          </>}
        </DialogContent>
      </Dialog>

      {/* Confirm / cancel */}
      <Dialog open={!!decision} onOpenChange={o => { if (!o && !changeStatus.isPending) setDecision(null); }}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          {decision && <>
            <DialogHeader>
              <DialogTitle>{decision.status === "Confirmed" ? `Confirm ${decision.c.no}?` : `Cancel ${decision.c.no}?`}</DialogTitle>
              <DialogDescription>
                {decision.status === "Confirmed"
                  ? `This permanently reduces the payable on ${decision.c.purchaseOrderNo} by ${fmtBHD(decision.c.total)}. A confirmed credit cannot be edited or cancelled. Stock is not adjusted and no cash is refunded.`
                  : "The draft will be cancelled and will not affect any balance."}
              </DialogDescription>
            </DialogHeader>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDecision(null)} disabled={changeStatus.isPending}>Back</Button>
              <Button onClick={decide} disabled={changeStatus.isPending} data-testid="button-confirm-decision">
                {changeStatus.isPending ? "Working..." : decision.status === "Confirmed" ? "Confirm credit" : "Cancel draft"}
              </Button>
            </DialogFooter>
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
