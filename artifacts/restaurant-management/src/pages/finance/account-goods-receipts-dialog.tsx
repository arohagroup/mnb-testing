import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";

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

export function AccountGoodsReceiptsDialog({ account, onClose }: Props) {
  const accountId = account ? String(account.id) : "";
  const notesQuery = useQuery<GoodsReceiptNote[]>({
    queryKey: ["account-goods-receipts", accountId],
    queryFn: () => api.accounts.goodsReceipts(accountId),
    enabled: !!accountId,
    staleTime: 0,
  });
  const notes = (Array.isArray(notesQuery.data) ? notesQuery.data : [])
    .filter(note => String(note.accountId ?? "") === accountId);

  return (
    <Dialog open={!!account} onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Goods Receipt Notes — {account?.code} {account?.name}</DialogTitle>
          <DialogDescription>
            Notes are listed here when this account was selected on the GRN. This reference does not change the account balance or post a journal entry.
          </DialogDescription>
        </DialogHeader>

        {notesQuery.isLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading linked goods receipt notes…</p>
        ) : notesQuery.isError ? (
          <div className="py-8 text-center space-y-3">
            <p role="alert" className="text-sm text-destructive">Unable to load goods receipt notes.</p>
            <Button variant="outline" className="rounded-xl" onClick={() => notesQuery.refetch()}>Try again</Button>
          </div>
        ) : notes.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No goods receipt notes are assigned to this account yet. Select it in the Account field when creating a GRN.
          </p>
        ) : (
          <div className="space-y-3">
            {notes.map(note => {
              const lines = receiptLines(note);
              return (
                <Card key={note.id} className="rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-primary">{note.no || `GRN #${note.id}`}</h3>
                      <p className="text-xs text-muted-foreground">{formatDate(note.date)}</p>
                    </div>
                    {note.status && <Badge variant="outline">{note.status}</Badge>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
                    <p><span className="text-muted-foreground">Vendor: </span>{note.vendor || "—"}</p>
                    <p><span className="text-muted-foreground">Branch: </span>{note.branch || "—"}</p>
                    <p><span className="text-muted-foreground">PO Ref: </span>{note.poRef || "—"}</p>
                  </div>
                  {lines.length > 0 && (
                    <div className="rounded-lg border divide-y">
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
                  <div className="border-t pt-2 flex justify-between text-sm font-semibold">
                    <span>Total received</span>
                    <span>BHD {lines.reduce((total, line) => total + lineValues(line).total, 0).toFixed(3)}</span>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="rounded-xl" onClick={onClose}>Close GRN notes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
