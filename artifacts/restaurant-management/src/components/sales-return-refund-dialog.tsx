import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";

const num = (...v: any[]) => { for (const x of v) if (x !== undefined && x !== null && x !== "") return Number(x) || 0; return 0; };
const isOn = (m: any) => (m.enabled ?? m.isActive ?? m.is_active ?? true) !== false;
const paymentType = (m: any) => String(m.type ?? "").trim().toLowerCase();
const isCash = (m: any) => paymentType(m) === "cash";

export default function SalesReturnRefundDialog({ salesReturn, onClose, onSuccess }: { salesReturn: any; onClose: () => void; onSuccess: () => void }) {
  const qc = useQueryClient();
  const requestId = useRef(crypto.randomUUID());
  const lastSig = useRef("");
  const entitlement = num(salesReturn.refundableAmount, salesReturn.refundable_amount);
  const paid = num(salesReturn.refundedAmount, salesReturn.refunded_amount);
  const remaining = Math.max(0, Math.round((entitlement - paid) * 1000) / 1000);
  const posting = salesReturn.creditPostingStatus ?? salesReturn.credit_posting_status;
  const ready = salesReturn.status === "Approved" && posting === "Posted" && remaining > 0;

  const [amount, setAmount] = useState(remaining.toFixed(3));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");

  const methods = useQuery({ queryKey: ["payment-methods"], queryFn: () => api.paymentMethods.list() });
  const enabled = (methods.data ?? []).filter((method) => isOn(method) && ["cash", "card", "bank"].includes(paymentType(method)));
  const method = enabled.find((m) => String(m.id) === methodId);
  const amt = Number(amount);
  const amtOk = /^\d+(\.\d{1,3})?$/.test(amount) && amt > 0 && amt <= remaining + 1e-9;
  const refNeeded = !!method && !isCash(method);
  const valid = ready && amtOk && !!method && /^\d{4}-\d{2}-\d{2}$/.test(date) && (!refNeeded || reference.trim().length > 0);

  const refund = useMutation({
    mutationFn: () => {
      const body = { amount: Number(amt.toFixed(3)), date, paymentMethodId: methodId, ...(reference.trim() ? { reference: reference.trim() } : {}) };
      const sig = JSON.stringify(body);
      if (lastSig.current && lastSig.current !== sig) requestId.current = crypto.randomUUID();
      lastSig.current = sig;
      return api.salesReturns.refund(String(salesReturn.id), { requestId: requestId.current, ...body });
    },
    onSuccess: async () => { await qc.invalidateQueries(); onSuccess(); onClose(); },
  });

  return (
    <Dialog open onOpenChange={(v) => !v && !refund.isPending && onClose()}>
      <DialogContent className="sm:max-w-[480px] rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record Refund {salesReturn.no ? `- ${salesReturn.no}` : ""}</DialogTitle>
          <DialogDescription>Record a cash payout already made to the customer. No card or gateway is charged from this screen.</DialogDescription>
        </DialogHeader>
        {!ready ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-800 p-3 text-sm" data-testid="refund-not-ready">
            {remaining <= 0 && posting === "Posted" ? "Nothing remains to refund for this return." : "This return is not ready for a refund. It must be Approved and its sales credit must be Posted first."}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs text-muted-foreground space-y-1">
              <p>Unpaid invoice credit is not a cash refund; only the original cash entitlement can be paid out. Returned cooked food is not restocked.</p>
              <p data-testid="text-remaining">Entitlement BHD {entitlement.toFixed(3)} - already refunded BHD {paid.toFixed(3)} = <b>BHD {remaining.toFixed(3)}</b> remaining</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label htmlFor="rf-amount">Amount (BHD)</Label>
                <Input id="rf-amount" data-testid="input-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="rounded-xl" /></div>
              <div className="space-y-1"><Label htmlFor="rf-date">Date</Label>
                <Input id="rf-date" data-testid="input-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-xl" /></div>
            </div>
            <div className="space-y-1"><Label htmlFor="rf-method">Payment method</Label>
              <select id="rf-method" data-testid="select-method" value={methodId} onChange={(e) => setMethodId(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm">
                <option value="">{methods.isLoading ? "Loading..." : "Select method"}</option>
                {enabled.map((m) => <option key={m.id} value={String(m.id)}>{m.name}</option>)}
              </select>
              {methods.isError && <p className="text-xs text-red-600">Could not load payment methods. <button className="underline" onClick={() => methods.refetch()}>Retry</button></p>}
            </div>
            <div className="space-y-1"><Label htmlFor="rf-ref">Reference{refNeeded ? " (required)" : " (optional)"}</Label>
              <Input id="rf-ref" data-testid="input-reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transfer or slip number" className="rounded-xl" />
              {refNeeded && <p className="text-xs text-muted-foreground">Enter the reference of the payout you made outside this app.</p>}
            </div>
            {!amtOk && amount !== "" && <p className="text-xs text-red-600">Amount must be positive, up to 3 decimals, and not above BHD {remaining.toFixed(3)}.</p>}
            {refund.isError && <p className="text-sm text-red-600" role="alert" data-testid="refund-error">{(refund.error as Error).message}</p>}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="rounded-xl" disabled={refund.isPending} onClick={onClose} data-testid="button-cancel">Cancel</Button>
          {ready && <Button className="rounded-xl" disabled={!valid || refund.isPending} onClick={() => refund.mutate()} data-testid="button-submit-refund">{refund.isPending ? "Recording..." : "Record Refund"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
