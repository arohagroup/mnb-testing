import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, LoaderCircle, RefreshCw, Utensils } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { analyzePosRecipeStock } from "./pos-recipe-stock-readiness";
import { CHART_OF_ACCOUNTS_SECTION_KEYS, isSectionExpanded, setSectionExpanded } from "@/lib/chart-of-accounts-section-state";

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
  branches: string[];
  mappings: any;
  accounts: any[];
  methods: any[];
  onConfigure: (branch: string) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null);
  const [linkingMenuItem, setLinkingMenuItem] = useState<{ id: string; name: string } | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState("");
  const [confirmRecipeMove, setConfirmRecipeMove] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => !isSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.posReadiness));
  const readinessQuery = useQuery({
    queryKey: ["pos-recipe-stock-readiness", selectedBranch],
    queryFn: async () => {
      if (!selectedBranch) throw new Error("Select a branch to check.");
      const [menuItems, recipes, inventory] = await Promise.all([
        api.menu.items(),
        api.recipes.list(),
        api.operations.inventory(selectedBranch),
      ]);
      return {
        checks: analyzePosRecipeStock({ menuItems, recipes, inventory }),
        recipes,
      };
    },
    enabled: Boolean(selectedBranch),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  const readinessItems = readinessQuery.data?.checks ?? [];
  const recipes = readinessQuery.data?.recipes ?? [];
  const selectedRecipe = recipes.find(recipe => String(recipe.id) === selectedRecipeId);
  const currentRecipeMenuItem = String(selectedRecipe?.menuItem ?? selectedRecipe?.menu_item ?? "").trim();
  const isMovingRecipe = Boolean(
    linkingMenuItem &&
    currentRecipeMenuItem &&
    currentRecipeMenuItem.trim().toLowerCase().replace(/\s+/g, " ") !==
      linkingMenuItem.name.trim().toLowerCase().replace(/\s+/g, " "),
  );

  const linkRecipeMutation = useMutation({
    mutationFn: async () => {
      if (!linkingMenuItem || !selectedRecipe) throw new Error("Choose a recipe to link.");
      return api.recipes.update(String(selectedRecipe.id), {
        name: selectedRecipe.name,
        menu_item: linkingMenuItem.name,
        prep_time_mins: selectedRecipe.prepTimeMins ?? selectedRecipe.prep_time_mins ?? 15,
        yield_portions: selectedRecipe.yieldPortions ?? selectedRecipe.yield_portions ?? 1,
        selling_price: selectedRecipe.sellingPrice ?? selectedRecipe.selling_price ?? 0,
        ingredients: selectedRecipe.ingredients ?? [],
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
      queryClient.invalidateQueries({ queryKey: ["pos-recipe-stock-readiness"] });
      setLinkingMenuItem(null);
      setSelectedRecipeId("");
      setConfirmRecipeMove(false);
      toast({ title: "Recipe linked.", description: "The branch readiness check will refresh with the saved recipe." });
    },
    onError: error => {
      toast({
        title: "Could not link recipe",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    },
  });

  const closeRecipeLinker = () => {
    setLinkingMenuItem(null);
    setSelectedRecipeId("");
    setConfirmRecipeMove(false);
  };
  const readyCount = readinessItems.filter(item => item.status === "ready").length;
  const needsAttentionCount = readinessItems.length - readyCount;

  return <Card className="space-y-4 p-5 pb-3">
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="font-semibold">POS accounting readiness</h2>
        {!isCollapsed && <p className="mt-1 text-sm text-muted-foreground">
          Finance account mappings appear below. Run a read-only recipe and stock check for a branch to see recipe coverage, ingredient shortages, and estimated portions available.
        </p>}
      </div>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-expanded={!isCollapsed}
        aria-controls="pos-readiness-details"
        aria-label={`${isCollapsed ? "Expand" : "Minimize"} POS accounting readiness`}
        title={`${isCollapsed ? "Expand" : "Minimize"} POS accounting readiness`}
        data-testid="button-toggle-pos-accounting-readiness"
        onClick={() => {
          if (!isCollapsed) setSelectedBranch(null);
          const nextCollapsed = !isCollapsed;
          setIsCollapsed(nextCollapsed);
          setSectionExpanded(CHART_OF_ACCOUNTS_SECTION_KEYS.posReadiness, !nextCollapsed);
        }}
        className="h-8 w-8 shrink-0"
      >
        {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
      </Button>
    </div>
    {!isCollapsed && <div id="pos-readiness-details" className="space-y-4" data-testid="pos-accounting-readiness-details">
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
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {gaps.length > 0 && <Button size="sm" variant="outline" onClick={() => onConfigure(branch)}>Configure finance accounts</Button>}
          <Button
            size="sm"
            variant="outline"
            data-testid={`button-check-pos-recipes-stock-${branchSlug}`}
            onClick={() => setSelectedBranch(branch)}
          >
            Check recipes &amp; stock
          </Button>
        </div>
      </div>;
      })}
    <Dialog open={Boolean(selectedBranch)} onOpenChange={open => { if (!open) setSelectedBranch(null); }}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>{selectedBranch} recipe &amp; stock check</DialogTitle>
          <DialogDescription>
            Read-only check of active POS menu items against their recipes and this branch’s on-hand stock. No stock or finance records are changed.
          </DialogDescription>
        </DialogHeader>
        {readinessQuery.isLoading || readinessQuery.isFetching && !readinessQuery.data ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground" data-testid="status-pos-stock-check-loading">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Checking recipes and branch stock…
          </div>
        ) : readinessQuery.isError ? (
          <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4" role="alert" data-testid="status-pos-stock-check-error">
            <p className="text-sm text-destructive">
              Could not check recipe and stock data: {readinessQuery.error instanceof Error ? readinessQuery.error.message : "Unknown error"}
            </p>
            <Button size="sm" variant="outline" onClick={() => readinessQuery.refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" /> Retry check
            </Button>
          </div>
        ) : readinessItems.length === 0 ? (
          <div className="rounded-xl border p-4 text-sm text-muted-foreground" data-testid="status-pos-stock-check-empty">
            No active POS menu items were returned for checking.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/20 p-3" data-testid="summary-pos-stock-check">
              <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> {readyCount} ready
              </Badge>
              <Badge variant="outline" className="gap-1 border-amber-300 text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" /> {needsAttentionCount} need attention
              </Badge>
              <span className="text-xs text-muted-foreground">of {readinessItems.length} active menu items</span>
            </div>
            <div className="space-y-3">
              {readinessItems.map(item => (
                <article
                  key={item.menuItemId}
                  className="rounded-xl border p-4"
                  data-testid={`result-pos-stock-${item.menuItemId}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{item.menuItemName}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {item.recipeName ? `${item.recipeName} · yield ${item.yieldPortions ?? "invalid"}` : "Recipe missing"}
                      </p>
                    </div>
                    <Badge variant="outline" className={item.status === "ready"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-amber-300 bg-amber-50 text-amber-900"}>
                      {item.status === "ready" ? "Ready" : "Needs attention"}
                    </Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    <span>
                      Portions possible: <strong>{item.portionsAvailable == null ? "Cannot calculate" : item.portionsAvailable}</strong>
                    </span>
                    <span>
                      Ingredient cost per portion: <strong>{item.costPerPortion == null ? "Unavailable" : `BHD ${item.costPerPortion.toFixed(3)}`}</strong>
                    </span>
                    {item.sellingPrice != null && <span className="text-muted-foreground">Menu price: BHD {item.sellingPrice.toFixed(3)}</span>}
                  </div>
                  {item.issue && (
                    <div className="mt-2 space-y-2">
                      <p className="text-sm text-amber-800">{item.issue}</p>
                      {item.issue === "No recipe is linked to this menu item." && (
                        <div className="space-y-2">
                          {linkingMenuItem?.id === item.menuItemId ? (
                            <div className="max-w-xl space-y-2 rounded-lg border bg-muted/20 p-3">
                              <p className="text-xs text-muted-foreground">
                                Choose the recipe whose ingredients and yield belong to <strong>{item.menuItemName}</strong>.
                                Linking changes the recipe’s menu-item assignment and applies across branches.
                              </p>
                              {recipes.length > 0 ? (
                                <>
                                  <SearchableSelect
                                    value={selectedRecipeId}
                                    onValueChange={value => {
                                      setSelectedRecipeId(value);
                                      setConfirmRecipeMove(false);
                                    }}
                                    options={recipes.map(recipe => {
                                      const assignedMenuItem = String(recipe.menuItem ?? recipe.menu_item ?? "").trim();
                                      return {
                                        value: String(recipe.id),
                                        label: `${recipe.name} ${assignedMenuItem ? `· currently linked to ${assignedMenuItem}` : "· unlinked"}`,
                                        searchText: `${recipe.name} ${assignedMenuItem}`,
                                      };
                                    })}
                                    placeholder="Choose a recipe…"
                                    searchPlaceholder="Search recipes or linked menu items…"
                                    className="h-10"
                                    data-testid={`select-recipe-link-${item.menuItemId}`}
                                    aria-label={`Recipe to link to ${item.menuItemName}`}
                                  />
                                  {isMovingRecipe && (
                                    <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                                      <p>
                                        This will unlink the recipe from <strong>{currentRecipeMenuItem}</strong>. POS costing and
                                        ingredient consumption for that menu item will no longer find this recipe unless another
                                        recipe is linked to it.
                                      </p>
                                      <label className="mt-2 flex items-start gap-2">
                                        <input
                                          type="checkbox"
                                          data-testid={`checkbox-confirm-recipe-move-${item.menuItemId}`}
                                          checked={confirmRecipeMove}
                                          onChange={event => setConfirmRecipeMove(event.target.checked)}
                                          className="mt-0.5"
                                        />
                                        <span>I understand and want to move this recipe.</span>
                                      </label>
                                    </div>
                                  )}
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      data-testid={`button-save-recipe-link-${item.menuItemId}`}
                                      disabled={!selectedRecipe || linkRecipeMutation.isPending || (isMovingRecipe && !confirmRecipeMove)}
                                      onClick={() => linkRecipeMutation.mutate()}
                                    >
                                      {linkRecipeMutation.isPending ? "Linking…" : "Save recipe link"}
                                    </Button>
                                    <Button size="sm" variant="ghost" onClick={closeRecipeLinker}>Cancel</Button>
                                  </div>
                                </>
                              ) : (
                                <div className="space-y-2">
                                  <p className="text-sm text-muted-foreground">
                                    No recipes exist yet. Create a recipe with the menu item name, yield, and ingredients first.
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        closeRecipeLinker();
                                        setLocation("/inventory/recipes");
                                      }}
                                    >
                                      <Utensils className="mr-2 h-4 w-4" /> Open Recipe Management
                                    </Button>
                                    <Button size="sm" variant="ghost" onClick={closeRecipeLinker}>Cancel</Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              data-testid={`button-link-recipe-${item.menuItemId}`}
                              onClick={() => {
                                setLinkingMenuItem({ id: item.menuItemId, name: item.menuItemName });
                                setSelectedRecipeId("");
                                setConfirmRecipeMove(false);
                              }}
                            >
                              Link recipe
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {item.ingredients.length > 0 && (
                    <div className="mt-3 space-y-2 border-t pt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ingredients</p>
                      {item.ingredients.map((ingredient, index) => (
                        <div
                          key={`${ingredient.name}-${index}`}
                          data-testid={`ingredient-check-${item.menuItemId}-${index}`}
                          className="grid gap-1 rounded-lg bg-muted/20 p-2 text-xs sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center"
                        >
                          <span className="font-medium">{ingredient.name}</span>
                          <span>Need: {ingredient.neededPerPortion == null ? "Invalid quantity" : `${ingredient.neededPerPortion.toFixed(3)} ${ingredient.recipeUnit} / portion`}</span>
                          <span>On hand: {ingredient.stock == null ? "No unique match" : `${ingredient.stock.toFixed(3)} ${ingredient.inventoryUnit}`}</span>
                          <Badge variant="outline" className={ingredient.status === "ready"
                            ? "border-emerald-300 text-emerald-700"
                            : "border-amber-300 text-amber-800"}>
                            {ingredient.status === "ready" ? "Ready" : ingredient.status === "short" ? "Short" : "Check"}
                          </Badge>
                          {ingredient.status !== "ready" && <p className="text-amber-800 sm:col-span-4">{ingredient.message}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setSelectedBranch(null)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </div>}
  </Card>;
}
