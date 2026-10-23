import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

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

export function PosAccountingReadiness({ branches, mappings, accounts, methods, onConfigure }: {
  branches: string[]; mappings: any; accounts: any[]; methods: any[]; onConfigure: (branch: string) => void;
}) {
  return <Card className="p-5 space-y-3">
    <h2 className="font-semibold">POS accounting readiness</h2>
    <p className="text-sm text-muted-foreground">
      Checks saved branch accounts for sales, VAT, service charges, enabled tenders, inventory and Cost of Sales.
      VAT/service accounts are used only when charged. Recipes, stock and verified costs are also required for ingredient posting.
      Missing setup creates Needs Review; a balanced Trial Balance alone does not prove all sales were posted.
    </p>
    {branches.map(branch => {
      const gaps = posAccountingGaps(branch, mappings, accounts, methods);
      return <div key={branch} className="flex items-start justify-between gap-3 border-t pt-3">
        <div><p className="text-sm font-medium">{branch}</p>
          <p className={`text-xs mt-1 ${gaps.length ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}>
            {gaps.length ? `Missing or incompatible: ${gaps.join(", ")}` : "Account mappings ready — recipes and stock still require validation"}
          </p>
        </div>
        {gaps.length > 0 && <Button size="sm" variant="outline" onClick={() => onConfigure(branch)}>Configure {branch}</Button>}
      </div>;
    })}
  </Card>;
}
