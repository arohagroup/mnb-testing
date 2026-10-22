import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { QrCode, X, ArrowRight, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function QrRequestQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["qr-order-requests"], queryFn: () => api.qrOrders.list(), refetchInterval: 10_000 });
  const reject = useMutation({
    mutationFn: (id: string) => api.qrOrders.reject(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["qr-order-requests"] }),
  });
  const pending = (q.data ?? []).filter((r) => r.status === "Pending");

  return (
    <Card className="border-border/60" data-testid="panel-qr-requests">
      <CardHeader className="pb-3 flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <QrCode className="h-4 w-4 text-primary" />QR Requests
          <Badge variant="outline" className="text-[10px]" data-testid="count-pending">{pending.length}</Badge>
        </CardTitle>
        <Button size="sm" variant="ghost" onClick={() => q.refetch()} aria-label="Refresh" data-testid="button-refresh-qr"><RefreshCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} /></Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {q.isError && (
          <div className="text-xs text-red-600 flex items-center justify-between" role="alert" data-testid="error-qr">
            <span>{(q.error as Error).message}</span>
            <Button size="sm" variant="outline" onClick={() => q.refetch()} data-testid="button-retry-qr">Retry</Button>
          </div>
        )}
        {reject.isError && <p className="text-xs text-red-600" role="alert" data-testid="error-reject">{(reject.error as Error).message}</p>}
        {q.isLoading && <div className="h-14 rounded-lg bg-muted animate-pulse" />}
        {!q.isLoading && !q.isError && pending.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-6" data-testid="empty-qr">No pending customer requests.</p>
        )}
        {pending.map((r) => (
          <div key={r.id} className="rounded-lg border p-3 space-y-2" data-testid={`request-${r.id}`}>
            <div className="flex justify-between text-sm">
              <span className="font-semibold">Table {r.tableNumber} <span className="text-xs font-normal text-muted-foreground">{r.branch}</span></span>
              <span className="font-bold">BHD {Number(r.total).toFixed(3)}</span>
            </div>
            <ul className="text-xs text-muted-foreground">
              {r.items.map((i) => <li key={i.itemId}>{i.quantity} x {i.name}</li>)}
            </ul>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="gap-1" disabled={reject.isPending} onClick={() => reject.mutate(r.id)} data-testid={`button-reject-${r.id}`}><X className="h-3.5 w-3.5" />Reject</Button>
              <Link href={`/pos-terminal?qrRequest=${encodeURIComponent(r.id)}`} className="inline-flex items-center gap-1 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm" data-testid={`link-checkout-${r.id}`}>Checkout<ArrowRight className="h-3.5 w-3.5" /></Link>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
