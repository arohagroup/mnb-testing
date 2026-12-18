import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Plus, ChefHat, Activity, Calculator, Beaker, Play, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

type Unit = "g" | "kg" | "ml" | "L" | "pcs";

interface Ingredient {
  id: string; name: string; quantity: number; unit: Unit; unitCost: number; stockOnHand?: number;
}
interface Recipe {
  id: string; name: string; menuItem: string; prepTimeMins: number;
  yieldPortions: number; ingredients: Ingredient[]; sellingPrice: number;
}

export default function Recipes() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const detailPanelRef = useRef<HTMLDivElement>(null);
  const selectedRecipeId = selectedRecipe?.id;
  const [editorOpen, setEditorOpen] = useState(false);
  const [simQty, setSimQty] = useState("1");
  const [form, setForm] = useState<Recipe>({
    id: "", name: "", menuItem: "", prepTimeMins: 15, yieldPortions: 1, sellingPrice: 0, ingredients: [],
  });

  const { data: recipes = [], isLoading } = useQuery<Recipe[]>({
    queryKey: ["recipes"],
    queryFn: () => api.recipes.list(),
  });

  useEffect(() => {
    if (!selectedRecipeId) return;
    detailPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedRecipeId]);

  const createMutation = useMutation({
    mutationFn: (data: any) => api.recipes.create(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["recipes"] }); setEditorOpen(false); toast({ title: "Recipe saved." }); },
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.recipes.update(id, data),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["recipes"] });
      setSelectedRecipe(prev => prev?.id === updated.id ? updated : prev);
      setEditorOpen(false);
      toast({ title: "Recipe updated." });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.recipes.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["recipes"] }); setSelectedRecipe(null); toast({ title: "Recipe deleted." }); },
  });

  const filtered = recipes.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase()) || r.menuItem.toLowerCase().includes(search.toLowerCase())
  );

  const calcRecipeCost = (recipe: Recipe) => recipe.ingredients.reduce((s, i) => s + Number(i.quantity) * Number(i.unitCost), 0);
  const getCostingMetrics = (recipe: Recipe) => {
    const totalCost = calcRecipeCost(recipe);
    const sp = Number(recipe.sellingPrice);
    const gp = sp - totalCost;
    const fcPercent = sp > 0 ? (totalCost / sp) * 100 : 0;
    return { totalCost, gp, fcPercent, sp };
  };

  const openCreate = () => {
    setForm({ id: "", name: "", menuItem: "", prepTimeMins: 15, yieldPortions: 1, sellingPrice: 0,
      ingredients: [{ id: `i${Date.now()}`, name: "", quantity: 1, unit: "pcs", unitCost: 0, stockOnHand: 100 }] });
    setEditorOpen(true);
  };
  const openEdit = (recipe: Recipe) => { setForm(JSON.parse(JSON.stringify(recipe))); setEditorOpen(true); };

  const addIngredientRow = () => setForm(p => ({ ...p, ingredients: [...p.ingredients, { id: `i${Date.now()}`, name: "", quantity: 1, unit: "pcs", unitCost: 0, stockOnHand: 100 }] }));
  const removeIngredientRow = (id: string) => setForm(p => ({ ...p, ingredients: p.ingredients.filter(i => i.id !== id) }));
  const updateIngredient = (id: string, field: keyof Ingredient, value: any) =>
    setForm(p => ({ ...p, ingredients: p.ingredients.map(i => i.id === id ? { ...i, [field]: value } : i) }));

  const handleSave = () => {
    if (!form.name.trim() || !form.menuItem.trim()) {
      toast({ title: "Validation Error", description: "Recipe Name and Menu Item are required.", variant: "destructive" }); return;
    }
    const payload = { name: form.name, menu_item: form.menuItem, prep_time_mins: form.prepTimeMins, yield_portions: form.yieldPortions, selling_price: form.sellingPrice, ingredients: form.ingredients };
    if (form.id) { updateMutation.mutate({ id: form.id, data: payload }); }
    else { createMutation.mutate(payload); }
  };

  const handleSimulate = () => {
    if (!selectedRecipe) return;
    const qty = parseInt(simQty) || 1;
    const deductions = selectedRecipe.ingredients.map(i => `${i.quantity * qty}${i.unit} ${i.name}`).join(", ");
    toast({ title: `${qty}x ${selectedRecipe.name} Sold`, description: `Deducted: ${deductions}` });
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-400 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Recipe Master</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Manage recipes, costing, and inventory consumption</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search recipes..." className="pl-9 w-full rounded-xl" />
          </div>
          <Button onClick={openCreate} className="rounded-xl gap-2 bg-primary hover:bg-primary/90 flex-1 sm:flex-none">
            <Plus className="w-4 h-4" /> New Recipe
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Recipe List */}
        <div className="lg:col-span-1 space-y-4">
          <h2 className="text-lg font-bold flex items-center gap-2 mb-2">
            <ChefHat className="w-5 h-5 text-primary" /> Active Recipes
          </h2>
          {isLoading ? (
            <div className="p-8 text-center text-muted-foreground text-sm">Loading recipes…</div>
          ) : (
            <div className="space-y-3">
              {filtered.map(recipe => {
                const { totalCost, fcPercent } = getCostingMetrics(recipe);
                const isSelected = selectedRecipe?.id === recipe.id;
                return (
                  <Card key={recipe.id} onClick={() => setSelectedRecipe(recipe)}
                    className={`rounded-2xl border p-4 cursor-pointer transition-all ${isSelected ? "ring-2 ring-primary border-transparent bg-primary/5" : "hover:border-primary/40"}`}>
                    <div className="flex justify-between items-start mb-2">
                      <h3 className="font-bold leading-tight pr-2">{recipe.name}</h3>
                      <Badge variant="outline" className={`text-[10px] uppercase font-bold shrink-0 ${fcPercent > 35 ? "text-amber-600 border-amber-200 bg-amber-50" : "text-emerald-600 border-emerald-200 bg-emerald-50"}`}>
                        {fcPercent.toFixed(1)}% FC
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3">
                      <span className="flex items-center gap-1"><Beaker className="w-3 h-3" /> {recipe.ingredients.length} items</span>
                      <span>•</span>
                      <span>{recipe.prepTimeMins} mins</span>
                    </div>
                    <div className="flex items-center justify-between text-sm pt-2 border-t border-border/50">
                      <div><span className="text-muted-foreground text-xs block">Cost</span><span className="font-semibold">BHD {totalCost.toFixed(3)}</span></div>
                      <div className="text-right"><span className="text-muted-foreground text-xs block">Price</span><span className="font-bold text-primary">BHD {Number(recipe.sellingPrice).toFixed(3)}</span></div>
                    </div>
                  </Card>
                );
              })}
              {filtered.length === 0 && (
                <div className="p-8 text-center border border-dashed rounded-2xl text-muted-foreground">
                  <ChefHat className="w-8 h-8 mx-auto mb-2 opacity-20" />
                  <p className="text-sm">No recipes found</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Recipe Detail */}
        <div ref={detailPanelRef} className="lg:col-span-2 min-w-0 scroll-mt-4">
          {selectedRecipe ? (
            <div className="space-y-6 animate-in fade-in zoom-in-95 duration-300">
              <Card className="rounded-2xl border border-border/50 overflow-hidden shadow-sm">
                <div className="p-6 bg-card">
                  <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-6 pb-6 border-b border-border/50">
                    <div>
                      <Badge variant="secondary" className="mb-2 text-xs font-semibold uppercase bg-muted/60">{selectedRecipe.menuItem}</Badge>
                      <h2 className="text-2xl font-bold">{selectedRecipe.name}</h2>
                      <p className="text-sm text-muted-foreground mt-1">Yields: {selectedRecipe.yieldPortions} portion(s) · Prep: {selectedRecipe.prepTimeMins} mins</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => openEdit(selectedRecipe)} className="rounded-xl shrink-0">Edit Recipe</Button>
                      <Button variant="ghost" size="sm" onClick={() => deleteMutation.mutate(selectedRecipe.id)} className="rounded-xl text-red-600 hover:text-red-700 hover:bg-red-50 shrink-0">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  <h3 className="font-bold text-sm text-muted-foreground uppercase tracking-wider mb-4">Costing & Profitability</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
                    <div className="bg-muted/30 rounded-xl p-4 border border-border/50">
                      <p className="text-xs text-muted-foreground mb-1">Total Cost</p>
                      <p className="text-lg font-bold tabular-nums">BHD {getCostingMetrics(selectedRecipe).totalCost.toFixed(3)}</p>
                    </div>
                    <div className="bg-primary/5 rounded-xl p-4 border border-primary/20">
                      <p className="text-xs text-primary mb-1">Selling Price</p>
                      <p className="text-lg font-bold text-primary tabular-nums">BHD {Number(selectedRecipe.sellingPrice).toFixed(3)}</p>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-900/10 rounded-xl p-4 border border-emerald-200/50">
                      <p className="text-xs text-emerald-600 mb-1">Gross Profit</p>
                      <p className="text-lg font-bold text-emerald-600 tabular-nums">BHD {getCostingMetrics(selectedRecipe).gp.toFixed(3)}</p>
                    </div>
                    <div className={`rounded-xl p-4 border ${getCostingMetrics(selectedRecipe).fcPercent > 35 ? "bg-amber-50 border-amber-200/50 text-amber-600" : "bg-emerald-50 border-emerald-200/50 text-emerald-600"}`}>
                      <p className="text-xs mb-1 opacity-80">Food Cost %</p>
                      <p className="text-lg font-bold tabular-nums">{getCostingMetrics(selectedRecipe).fcPercent.toFixed(1)}%</p>
                    </div>
                  </div>

                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">Bill of Materials</h3>
                    <Badge variant="outline" className="text-[10px] bg-muted/20 border-border/50 text-muted-foreground font-normal">Auto-deducted from Recipe Master</Badge>
                  </div>
                  <div className="rounded-xl border border-border/50 overflow-hidden">
                    <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-4 py-3 bg-muted/40 border-b border-border/50 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                      <span>Ingredient</span><span>Qty</span><span className="text-right">Unit Cost</span><span className="text-right">Total Cost</span><span className="text-right">In Stock</span>
                    </div>
                    <div className="divide-y divide-border/50">
                      {selectedRecipe.ingredients.map(ing => (
                        <div key={ing.id} className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-4 py-3 items-center text-sm">
                          <span className="font-medium">{ing.name}</span>
                          <span className="tabular-nums">{ing.quantity} {ing.unit}</span>
                          <span className="text-right text-muted-foreground tabular-nums">BHD {Number(ing.unitCost).toFixed(3)}</span>
                          <span className="text-right font-medium tabular-nums">BHD {(ing.quantity * Number(ing.unitCost)).toFixed(3)}</span>
                          <div className="text-right flex justify-end">
                            {typeof ing.stockOnHand === "number" ? (
                              <Badge variant="secondary" className={`tabular-nums bg-transparent border-0 px-0 font-mono ${ing.stockOnHand < ing.quantity * 5 ? "text-red-500" : "text-muted-foreground"}`}>
                                {ing.stockOnHand} {ing.unit}
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="bg-transparent border-0 px-0 text-muted-foreground">
                                Branch-specific
                              </Badge>
                            )}
                          </div>
                        </div>
                      ))}
                      <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-4 py-3 items-center text-sm bg-muted/10 font-bold border-t border-border">
                        <span className="col-span-3 text-right text-muted-foreground">Total Recipe Cost:</span>
                        <span className="text-right text-primary tabular-nums">BHD {getCostingMetrics(selectedRecipe).totalCost.toFixed(3)}</span>
                        <span></span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Simulation Panel */}
                <div className="bg-slate-900 dark:bg-slate-950 text-slate-50 p-6">
                  <div className="flex items-center gap-2 mb-4 text-slate-300">
                    <Activity className="w-5 h-5 text-blue-400" />
                    <h3 className="font-bold text-white">Inventory Consumption Simulator</h3>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center gap-4 bg-slate-800/50 p-4 rounded-xl border border-slate-700">
                    <div className="flex-1">
                      <p className="text-sm text-slate-300 mb-1">Simulate POS Sale</p>
                      <p className="text-xs text-slate-500">Test how a sale reduces ingredient stock based on the exact recipe quantities.</p>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <div className="relative w-24">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs">Qty:</span>
                        <Input type="number" min="1" value={simQty} onChange={e => setSimQty(e.target.value)}
                          className="pl-9 h-10 bg-slate-900 border-slate-700 text-white rounded-lg focus-visible:ring-blue-500 font-mono" />
                      </div>
                      <Button onClick={handleSimulate} className="h-10 rounded-lg bg-blue-600 hover:bg-blue-500 text-white border-0 shadow-lg shadow-blue-900/20">
                        <Play className="w-4 h-4 mr-2" /> Record Sale
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          ) : (
            <div className="min-h-[320px] flex flex-col items-center justify-center border-2 border-dashed border-border/50 rounded-2xl bg-muted/10 text-muted-foreground p-8 lg:sticky lg:top-6 lg:self-start">
              <Calculator className="w-16 h-16 opacity-20 mb-4" />
              <p className="font-medium text-lg text-foreground mb-1">No Recipe Selected</p>
              <p className="text-sm text-center max-w-sm mb-6">Select a recipe from the list to view costing and simulate inventory consumption, or create a new one.</p>
              <Button onClick={openCreate} className="rounded-xl">Create Recipe</Button>
            </div>
          )}
        </div>
      </div>

      {/* Editor Dialog */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="sm:max-w-[700px] rounded-2xl max-h-[90vh] overflow-y-auto p-0 gap-0">
          <div className="p-6 pb-4 border-b border-border/50 sticky top-0 bg-background/95 backdrop-blur z-10">
            <DialogHeader>
              <DialogTitle>{form.id ? "Edit Recipe" : "New Recipe"}</DialogTitle>
              <DialogDescription info>Define recipe ingredients and yield for accurate costing.</DialogDescription>
            </DialogHeader>
          </div>
          <div className="p-6 space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2 sm:col-span-1">
                <Label>Recipe Name</Label>
                <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Classic Chicken Burger" className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2 sm:col-span-1">
                <Label>Linked Menu Item</Label>
                <Input value={form.menuItem} onChange={e => setForm({ ...form, menuItem: e.target.value })} placeholder="e.g. Chicken Burger" className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Prep Time (mins)</Label>
                <Input type="number" value={form.prepTimeMins} onChange={e => setForm({ ...form, prepTimeMins: parseInt(e.target.value) || 0 })} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <Label>Yield (Portions)</Label>
                <Input type="number" value={form.yieldPortions} onChange={e => setForm({ ...form, yieldPortions: parseInt(e.target.value) || 1 })} className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2 pt-2 border-t border-border/50">
                <Label className="text-primary font-bold">Selling Price (BHD)</Label>
                <Input type="number" step="0.001" value={form.sellingPrice} onChange={e => setForm({ ...form, sellingPrice: parseFloat(e.target.value) || 0 })} className="rounded-xl bg-primary/5 border-primary/20 text-lg font-bold" />
              </div>
            </div>
            <div className="space-y-3 pt-4 border-t border-border/50">
              <div className="flex items-center justify-between">
                <Label className="text-base font-bold">Ingredients</Label>
                <Button variant="outline" size="sm" onClick={addIngredientRow} className="rounded-lg h-8 px-2 text-xs">
                  <Plus className="w-3 h-3 mr-1" /> Add Ingredient
                </Button>
              </div>
              <div className="bg-muted/30 rounded-xl border border-border/50 p-1 space-y-1">
                {form.ingredients.map((ing) => (
                  <div key={ing.id} className="grid grid-cols-[2fr_1fr_1fr_1.5fr_auto] gap-2 items-center bg-card p-2 rounded-lg border border-border/50 shadow-sm">
                    <Input placeholder="Ingredient Name" value={ing.name} onChange={e => updateIngredient(ing.id, "name", e.target.value)} className="h-8 text-xs rounded-md" />
                    <Input type="number" placeholder="Qty" value={ing.quantity} onChange={e => updateIngredient(ing.id, "quantity", parseFloat(e.target.value) || 0)} className="h-8 text-xs rounded-md font-mono" />
                    <select value={ing.unit} onChange={e => updateIngredient(ing.id, "unit", e.target.value)} className="h-8 text-xs rounded-md border border-input bg-background px-2">
                      <option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option><option value="L">L</option><option value="pcs">pcs</option>
                    </select>
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">BHD</span>
                      <Input type="number" step="0.001" placeholder="Cost" value={ing.unitCost} onChange={e => updateIngredient(ing.id, "unitCost", parseFloat(e.target.value) || 0)} className="h-8 text-xs pl-8 rounded-md font-mono" />
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => removeIngredientRow(ing.id)} className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50 rounded-md">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
                {form.ingredients.length === 0 && <div className="p-6 text-center text-muted-foreground text-sm">No ingredients added yet.</div>}
              </div>
              <div className="bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200/50 rounded-xl p-4 mt-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-emerald-600 font-medium mb-1">Estimated Total Cost</p>
                  <p className="text-lg font-bold text-emerald-700 tabular-nums">BHD {calcRecipeCost(form).toFixed(3)}</p>
                </div>
                {form.sellingPrice > 0 && (
                  <div className="text-right">
                    <p className="text-xs text-emerald-600 font-medium mb-1">Estimated FC %</p>
                    <p className="text-lg font-bold text-emerald-700 tabular-nums">{((calcRecipeCost(form) / form.sellingPrice) * 100).toFixed(1)}%</p>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="p-6 pt-4 border-t border-border/50 sticky bottom-0 bg-background/95 backdrop-blur z-10 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditorOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleSave} disabled={createMutation.isPending || updateMutation.isPending} className="rounded-xl bg-primary hover:bg-primary/90">
              <Save className="w-4 h-4 mr-2" /> {createMutation.isPending || updateMutation.isPending ? "Saving…" : "Save Recipe"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
