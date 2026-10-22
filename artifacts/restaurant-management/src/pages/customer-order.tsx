import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Minus, Plus, RefreshCw, ShoppingBag, AlertTriangle, Clock } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const bhd = (v: number) => `BHD ${Number(v).toFixed(3)}`;

export default function CustomerOrder() {
  const table = (new URLSearchParams(window.location.search).get("table") ?? "").trim();
  const [cart, setCart] = useState<Record<string, number>>({});
  const requestId = useRef<string>(crypto.randomUUID());
  const lastSig = useRef("");

  const menu = useQuery({
    queryKey: ["qr-menu", table],
    queryFn: () => api.qrOrders.menu(table),
    enabled: !!table,
    retry: false,
  });

  const submit = useMutation({
    mutationFn: () => {
      const items = Object.entries(cart).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
      const sig = JSON.stringify(items);
      // New cart contents after a failure => new request identity; identical retry reuses the id.
      if (lastSig.current && lastSig.current !== sig) requestId.current = crypto.randomUUID();
      lastSig.current = sig;
      return api.qrOrders.create({ requestId: requestId.current, tableId: menu.data!.tableId, items });
    },
  });

  const items: any[] = menu.data?.items ?? [];
  const lines = useMemo(
    () => items.filter((i) => (cart[i.id] ?? 0) > 0).map((i) => ({ ...i, qty: cart[i.id] })),
    [items, cart],
  );
  const estimate = lines.reduce((s, l) => s + Number(l.price) * l.qty, 0);
  const categories = useMemo(() => Array.from(new Set(items.map((i) => i.category))), [items]);
  const setQty = (id: string, d: number) =>
    setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] ?? 0) + d)) }));

  const shell = (children: React.ReactNode) => (
    <div className="min-h-[100dvh] bg-background">
      <div className="max-w-xl mx-auto p-4 pb-36">{children}</div>
    </div>
  );

  if (!table)
    return shell(
      <Card className="p-8 text-center space-y-2 mt-10" data-testid="state-no-table">
        <AlertTriangle className="h-8 w-8 mx-auto text-amber-500" />
        <h1 className="font-bold text-lg">Table not found</h1>
        <p className="text-sm text-muted-foreground">Please scan the QR code on your table again, or ask a member of staff.</p>
      </Card>,
    );

  if (menu.isLoading)
    return shell(
      <div className="space-y-3 mt-6" data-testid="state-loading">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />)}
      </div>,
    );

  if (menu.isError || !menu.data)
    return shell(
      <Card className="p-8 text-center space-y-3 mt-10" data-testid="state-error">
        <AlertTriangle className="h-8 w-8 mx-auto text-red-500" />
        <h1 className="font-bold text-lg">Menu unavailable</h1>
        <p className="text-sm text-muted-foreground">{(menu.error as Error)?.message || "This table could not be loaded."}</p>
        <Button onClick={() => menu.refetch()} className="gap-2" data-testid="button-retry-menu"><RefreshCw className="h-4 w-4" />Try again</Button>
      </Card>,
    );

  if (submit.isSuccess)
    return shell(
      <Card className="p-8 mt-10 space-y-3" data-testid="state-submitted">
        <Clock className="h-8 w-8 text-primary" />
        <h1 className="font-bold text-xl">Request sent - not yet paid</h1>
        <p className="text-sm text-muted-foreground">
          Your request for table {menu.data.tableNumber} is waiting for staff confirmation. Nothing has been charged. Please wait for a member of staff to confirm it and take payment.
        </p>
        <p className="text-xs text-muted-foreground">Final total, including taxes, is calculated by the restaurant.</p>
        <div className="text-sm border-t pt-3 space-y-1">
          {submit.data.items.map((l) => <div key={l.itemId} className="flex justify-between"><span>{l.quantity} x {l.name}</span></div>)}
          <div className="flex justify-between font-semibold pt-1"><span>Server total</span><span>{bhd(submit.data.total)}</span></div>
        </div>
      </Card>,
    );

  return shell(
    <>
      <header className="py-4">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">{menu.data.branch}</p>
        <h1 className="text-2xl font-bold" data-testid="text-table">Table {menu.data.tableNumber}</h1>
        <p className="text-sm text-muted-foreground">Choose items and send a request to staff. You pay at the table.</p>
      </header>
      {items.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground border-dashed" data-testid="state-empty-menu">No items are available to order right now.</Card>
      ) : (
        categories.map((cat) => (
          <section key={cat} className="mb-5">
            <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">{cat}</h2>
            <div className="space-y-2">
              {items.filter((i) => i.category === cat).map((i) => (
                <Card key={i.id} className="p-3 flex items-center gap-3" data-testid={`item-${i.id}`}>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{i.name}</p>
                    <p className="text-xs text-muted-foreground">{bhd(i.price)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Remove ${i.name}`} disabled={!cart[i.id] || submit.isPending} onClick={() => setQty(i.id, -1)} data-testid={`button-dec-${i.id}`}><Minus className="h-3.5 w-3.5" /></Button>
                    <span className="w-5 text-center text-sm font-semibold" data-testid={`qty-${i.id}`}>{cart[i.id] ?? 0}</span>
                    <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Add ${i.name}`} disabled={(cart[i.id] ?? 0) >= 20 || submit.isPending} onClick={() => setQty(i.id, 1)} data-testid={`button-inc-${i.id}`}><Plus className="h-3.5 w-3.5" /></Button>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        ))
      )}
      {lines.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 border-t bg-background p-4">
          <div className="max-w-xl mx-auto space-y-2">
            {submit.isError && (
              <p className="text-xs text-red-600" role="alert" data-testid="text-submit-error">{(submit.error as Error).message || "Could not send request."} You can retry safely.</p>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Estimate before taxes</span>
              <span className="font-bold" data-testid="text-estimate">{bhd(estimate)}</span>
            </div>
            <Button className="w-full gap-2" disabled={submit.isPending} onClick={() => !submit.isPending && submit.mutate()} data-testid="button-submit-request">
              <ShoppingBag className="h-4 w-4" />{submit.isPending ? "Sending..." : submit.isError ? "Retry request" : "Send request to staff"}
            </Button>
          </div>
        </div>
      )}
    </>,
  );
}
