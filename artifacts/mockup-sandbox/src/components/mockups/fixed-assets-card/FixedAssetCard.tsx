import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CheckCircle2, History, Monitor, PackageX, Wrench } from "lucide-react";

const asset = {
  code: "FA-0002",
  name: "Test asset",
  status: "Under Maintenance",
  approvalStatus: "Approved",
  category: "Laptop",
  branch: "Hoora",
  vendor: "Dell",
  purchaseDate: "2026-11-02",
  purchaseValue: 260,
  warrantyExpiry: "2027-11-02",
  assignedTo: "Restaurant office",
};

export function FixedAssetCard({ fixedFooter = false }: { fixedFooter?: boolean }) {
  const buttonClass = "h-9 w-full min-w-0 justify-center gap-1 rounded-lg text-xs";

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
      <Card className={`w-full max-w-md rounded-2xl border p-5 transition-shadow hover:shadow-md ${fixedFooter ? "flex min-h-[450px] flex-col" : ""}`}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted">
              <Monitor className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <p className="font-mono text-xs text-muted-foreground">{asset.code}</p>
              <p className="break-words text-sm font-semibold">{asset.name}</p>
            </div>
          </div>
          <Badge variant="outline" className="shrink-0 border-amber-200 bg-amber-100 text-xs text-amber-700">
            {asset.status}
          </Badge>
        </div>

        <Badge variant="outline" className="mb-3 w-fit border-emerald-200 bg-emerald-100 text-[10px] text-emerald-700">
          Purchase: {asset.approvalStatus}
        </Badge>

        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Category</span><span className="min-w-0 break-words text-right">{asset.category}</span></div>
          <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Branch</span><span className="min-w-0 break-words text-right">{asset.branch}</span></div>
          <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Vendor</span><span className="min-w-0 break-words text-right">{asset.vendor}</span></div>
          <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Purchase Date</span><span className="min-w-0 break-words text-right">{asset.purchaseDate}</span></div>
          <div className="flex justify-between gap-3 font-semibold"><span className="shrink-0 text-muted-foreground">Value</span><span className="min-w-0 text-right">BHD {asset.purchaseValue.toFixed(3)}</span></div>
          <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Warranty</span><span className="min-w-0 break-words text-right text-xs">{asset.warrantyExpiry}</span></div>
          <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Assigned To</span><span className="min-w-0 break-words text-right text-xs">{asset.assignedTo}</span></div>
        </div>

        <div className={fixedFooter ? "mt-auto grid grid-cols-2 gap-2 border-t pt-3" : "mt-4 flex gap-2 border-t pt-3"}>
          <Button size="sm" variant="outline" className={fixedFooter ? buttonClass : "h-8 flex-1 gap-1 rounded-lg text-xs"}>
            <History className="h-3.5 w-3.5" /> History (3)
          </Button>
          <Button size="sm" variant="outline" className={fixedFooter ? buttonClass : "h-8 flex-1 gap-1 rounded-lg text-xs text-emerald-600"}>
            <CheckCircle2 className="h-3.5 w-3.5" /> Activate
          </Button>
          <Button size="sm" variant="outline" aria-label="Dispose asset" className={fixedFooter ? `${buttonClass} text-destructive` : "h-8 rounded-lg px-2 text-xs text-destructive"}>
            <PackageX className="h-3.5 w-3.5" />
            {fixedFooter && <span>Dispose</span>}
          </Button>
        </div>
      </Card>
    </main>
  );
}
