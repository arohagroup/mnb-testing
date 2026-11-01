import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";

export function posAccountingGaps(branch: string, mappings: any, accounts: any[], methods: any[]) {
  const override = mappings?.branchMappings?.[branch] ?? {};
  const resolved = { ...mappings, ...override,
    paymentMethodAccounts: { ...mappings?.paymentMethodAccounts, ...override.paymentMethodAccounts } };
  const parents = new Set(accounts.map(a => a.parentId ?? a.parent_id).filter(Boolean));
  const check = (id: unknown, types: string[]) => {
    const account = accounts.find(a => a.id === id);
    return account && account.status === "Active" && !account.isGroupAccount && !account.is_group_account &&
      !parents.has(account.id) && types.includes(account.type) && [branch, "All Branches"].includes(account.branch);
  };
  const gaps: string[] = [];
  for (const [key, label, type] of [
    ["salesRevenue", "Sales revenue", "Revenue"], ["vatControl", "Output VAT", "Liabilities"],
    ["serviceChargeRevenue", "Service-charge revenue", "Revenue"],
    ["inventoryAsset", "Ingredient inventory", "Assets"], ["costOfSales", "Cost of Sales", "Cost of Goods Sold"],
  ]) if (!check(resolved[key], [type])) gaps.push(label);
  for (const method of methods.filter(m => m.enabled === true)) {
    if (!check(resolved.paymentMethodAccounts?.[method.id], ["Assets", "Liabilities"])) gaps.push(`Tender: ${method.name}`);
  }
  return gaps;
}

export function PosAccountingReadiness({ branches, mappings, accounts, methods, onConfigure, onCheckStock }: {
  branches: string[];
  mappings: any;
  accounts: any[];
  methods: any[];
  onConfigure: (branch: string) => void;
  onCheckStock: (branch: string) => void;
}) {
  return <Card className="p-5 space-y-4">
    <div>
      <h2 className="font-semibold">POS accounting readiness</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        This card checks finance account mappings only; it does not automatically validate live recipes, stock quantities, or ingredient costs. Complete the operational checks below before testing POS costing.
      </p>
    </div>
    <div className="grid gap-3 md:grid-cols-2">
      <div className="rounded-xl border bg-muted/20 p-4">
        <p className="text-sm font-semibold">1. Validate recipes</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Each POS menu item needs exactly one recipe, a positive yield, and ingredients with valid names, units, and positive quantities.
        </p>
        <Link
          href="/inventory/recipes"
          data-testid="link-validate-pos-recipes"
          className="mt-3 inline-flex h-9 items-center justify-center rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted"
        >
          Open Recipe Management
        </Link>
      </div>
      <div className="rounded-xl border bg-muted/20 p-4">
        <p className="text-sm font-semibold">2. Validate stock and costs</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Every recipe ingredient must match an item at the branch, use a compatible unit, have enough on-hand stock, and have a positive unit cost.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Missing recipes, stock, or costs hold the POS ingredient-cost journal for Finance Review; they do not change the sales-revenue posting.
        </p>
      </div>
    </div>
    {branches.map(branch => {
      const gaps = posAccountingGaps(branch, mappings, accounts, methods);
      const branchSlug = branch.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      return <div key={branch} className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-medium">{branch}</p>
          <p
            data-testid={`status-pos-account-mapping-${branchSlug}`}
            className={`mt-1 text-xs ${gaps.length ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}
          >
            {gaps.length ? `Finance accounts need setup: ${gaps.join(", ")}` : "Finance account mappings ready"}
          </p>
          {!gaps.length && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
            Confirm recipes and stock for this branch before testing POS costing.
          </p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {gaps.length > 0 && <Button size="sm" variant="outline" onClick={() => onConfigure(branch)}>Configure finance accounts</Button>}
          <Button
            size="sm"
            variant="outline"
            data-testid={`button-check-stock-${branchSlug}`}
            onClick={() => onCheckStock(branch)}
          >
            Check branch stock
          </Button>
        </div>
      </div>;
    })}
  </Card>;
}
