import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocationContext } from "@/context/location-context";
import { LocationGuard } from "@/components/location-guard";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Utensils, Flame, UtensilsCrossed, Leaf, Droplets, Sandwich, IceCream, Coffee, Plus, Pencil, Trash2, ImageIcon } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";
import { ExcelBulkImport } from "@/components/excel-bulk-import";
import { menuImportDefinition } from "@/lib/excel-import-master-data";

// ─── Types ───────────────────────────────────────────────────────────────────
type VatTreatment = "" | "standard" | "zero";
type MenuItem = { id: string; name: string; price: number; image: string | null; categoryName?: string; available?: boolean; vatTreatment?: "standard" | "zero" | null };

// ─── Category emoji + gradient helpers ───────────────────────────────────────
const CATEGORY_META: Record<string, { emoji: string; bg: string }> = {
  'Grills':      { emoji: '🔥', bg: 'linear-gradient(135deg, #FEE2E2 0%, #FED7AA 100%)' },
  'Main Course': { emoji: '🍛', bg: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)' },
  'Appetizers':  { emoji: '🥙', bg: 'linear-gradient(135deg, #D1FAE5 0%, #A7F3D0 100%)' },
  'Salads':      { emoji: '🥗', bg: 'linear-gradient(135deg, #DCFCE7 0%, #BBF7D0 100%)' },
  'Soups':       { emoji: '🍲', bg: 'linear-gradient(135deg, #FEF9C3 0%, #FDE68A 100%)' },
  'Sandwiches':  { emoji: '🌯', bg: 'linear-gradient(135deg, #FFEDD5 0%, #FED7AA 100%)' },
  'Desserts':    { emoji: '🍮', bg: 'linear-gradient(135deg, #FCE7F3 0%, #FBCFE8 100%)' },
  'Beverages':   { emoji: '☕', bg: 'linear-gradient(135deg, #DBEAFE 0%, #BFDBFE 100%)' },
  'Offers':      { emoji: '🏷️', bg: 'linear-gradient(135deg, #EDE9FE 0%, #DDD6FE 100%)' },
  'Favorites':   { emoji: '⭐', bg: 'linear-gradient(135deg, #FEF9C3 0%, #FEF08A 100%)' },
};

const getCategoryMeta = (category: string) =>
  CATEGORY_META[category] ?? { emoji: '🍽️', bg: 'linear-gradient(135deg, #F3F4F6 0%, #E5E7EB 100%)' };

// ─── Empty form state ─────────────────────────────────────────────────────────
const emptyForm = () => ({ name: '', price: '', image: '', vatTreatment: '' as VatTreatment });

export default function Pos() {
  const { selectedLocation } = useLocationContext();
  const queryClient = useQueryClient();
  const { data: allCategories = [] } = useQuery({ queryKey: ["menu-categories"], queryFn: api.menu.categories });
  const { data: allItems = [] }      = useQuery({ queryKey: ["menu-items"],      queryFn: api.menu.items });

  const categories = (allCategories as any[]).map((c: any) => c.name as string);
  const [activeCategory, setActiveCategory] = useState<string>("");
  const activecat = activeCategory || categories[0] || "";

  const items = (allItems as MenuItem[]).filter(i => i.categoryName === activecat);

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null); // null = adding new
  const [form, setForm] = useState(emptyForm());
  const [formError, setFormError] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const createMutation = useMutation({
    mutationFn: (data: any) => api.menu.createItem(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu-items"] }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.menu.updateItem(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu-items"] }),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.menu.deleteItem(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu-items"] }),
  });

  if (selectedLocation === 'all') return <LocationGuard module="POS" />;

  // ── Open add dialog ──────────────────────────────────────────────────────
  const openAdd = () => {
    setEditingItem(null);
    setForm(emptyForm());
    setFormError('');
    setDeleteConfirm(false);
    setDialogOpen(true);
  };

  // ── Open edit dialog ─────────────────────────────────────────────────────
  const openEdit = (item: MenuItem) => {
    setEditingItem(item);
    setForm({ name: item.name, price: String(item.price), image: item.image ?? '', vatTreatment: item.vatTreatment ?? '' });
    setFormError('');
    setDeleteConfirm(false);
    setDialogOpen(true);
  };

  // ── Save (add or update) ─────────────────────────────────────────────────
  const handleSave = () => {
    if (!form.name.trim()) { setFormError('Name is required.'); return; }
    const price = parseFloat(form.price);
    if (isNaN(price) || price < 0) { setFormError('Enter a valid price.'); return; }
    if (!form.vatTreatment) { setFormError('Choose Standard Rated or Zero Rated for this item.'); return; }

    if (editingItem) {
      // Update existing
      updateMutation.mutate({
        id: editingItem.id,
        data: { name: form.name.trim(), price, image: form.image.trim() || null, vatTreatment: form.vatTreatment },
      }, { onSuccess: () => setDialogOpen(false) });
    } else {
      // Add new
      const cat = (allCategories as any[]).find((c: any) => c.name === activecat);
      createMutation.mutate({
        name: form.name.trim(),
        price,
        image: form.image.trim() || null,
          vatTreatment: form.vatTreatment,
        categoryId: cat?.id,
        categoryName: activecat,
        available: true,
      }, { onSuccess: () => setDialogOpen(false) });
    }
  };

  // ── Delete item ──────────────────────────────────────────────────────────
  const handleDelete = () => {
    if (!editingItem) return;
    deleteMutation.mutate(editingItem.id, { onSuccess: () => setDialogOpen(false) });
  };

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background">

      {/* LEFT: Category Sidebar */}
      <div className="w-28 md:w-40 flex flex-col bg-card border-r border-border shrink-0 z-10 shadow-sm">
        <ScrollArea className="flex-1 px-3 py-4">
          <div className="space-y-3">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`w-full flex flex-col items-center justify-center gap-2 p-3 md:py-4 rounded-xl transition-all duration-200 ${
                  activecat === cat
                    ? "bg-gradient-to-b from-primary to-violet-600 text-white shadow-lg shadow-primary/25 scale-[1.02]"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground active:scale-95"
                }`}
              >
                <span className="text-2xl">{getCategoryMeta(cat).emoji}</span>
                <span className="text-[10px] md:text-xs font-bold uppercase tracking-wider text-center leading-tight">
                  {cat}
                </span>
                <div className={`text-[9px] px-2 py-0.5 rounded-full mt-1 ${activecat === cat ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'}`}>
                  {(allItems as MenuItem[]).filter(i => i.categoryName === cat).length}
                </div>
              </button>
            ))}
          </div>
        </ScrollArea>
      </div>

      {/* CENTER: Item Grid */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-background/50">
        {/* Header */}
        <div className="h-20 px-6 border-b border-border flex items-center justify-between bg-card shrink-0">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{activecat}</h2>
            <p className="text-sm text-muted-foreground">{items.length} item{items.length !== 1 ? 's' : ''}</p>
          </div>
          <div className="flex items-center gap-2">
            <ExcelBulkImport
              {...menuImportDefinition(allCategories as any[], allItems as MenuItem[])}
              title="Import Menu Items"
              description="Upload new menu items. Each accepted row is checked against your existing categories and items before saving."
              filename="menu-items-sample"
              notice="Imported items are enabled for new POS orders immediately. Review the preview before confirming."
              confirmationText="I reviewed the menu item preview and understand these items will become available in POS."
              onImport={data => api.menu.createItem(data)}
              onComplete={() => queryClient.invalidateQueries({ queryKey: ["menu-items"] })}
            />
            <Button
              onClick={openAdd}
              className="h-10 px-4 rounded-xl font-semibold gap-2 bg-primary hover:bg-primary/90 text-white shadow-sm shadow-primary/25"
            >
              <Plus className="w-4 h-4" />
              Add Item
            </Button>
          </div>
        </div>

        {/* Grid */}
        <ScrollArea className="flex-1 px-6 py-6">
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5 pb-8">
            <AnimatePresence mode="popLayout">
              {items.map(item => (
                <motion.div
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.2 }}
                  key={item.id}
                >
                  {/* Full-bleed card — image fills entire card, text overlaid at bottom */}
                  <div
                    className="relative overflow-hidden rounded-2xl shadow-sm hover:shadow-lg transition-all duration-200 group cursor-pointer aspect-[4/3]"
                    style={{ background: getCategoryMeta(item.categoryName ?? activecat).bg }}
                  >
                    {/* Photo or emoji */}
                    {item.image ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-7xl select-none group-hover:scale-110 transition-transform duration-300 drop-shadow-sm">
                          {getCategoryMeta(item.categoryName ?? activecat).emoji}
                        </span>
                      </div>
                    )}

                    {/* Bottom gradient overlay with name + price */}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent pt-8 pb-3 px-3">
                      <div className="font-semibold text-[13px] leading-tight text-white truncate drop-shadow">{item.name}</div>
                      <div className="text-white font-bold text-sm mt-0.5 drop-shadow">
                        <span className="text-white/70 text-[10px] font-medium mr-0.5">BHD</span>
                        {Number(item.price).toFixed(3)}
                      </div>
                      <div className="mt-1 text-[10px] font-medium text-white/80">
                        {item.vatTreatment === "standard" ? "Standard Rated" : item.vatTreatment === "zero" ? "Zero Rated" : "Tax rate not set"}
                      </div>
                    </div>

                    {/* Edit button */}
                    <button
                      onClick={() => openEdit(item)}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/40 backdrop-blur text-white flex items-center justify-center opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-all duration-200 hover:bg-primary"
                      title="Edit item"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </ScrollArea>
      </div>

      {/* ── Add / Edit Dialog ───────────────────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[440px] rounded-2xl border-border bg-card p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/50">
            <DialogTitle className="text-xl font-bold">
              {editingItem ? 'Edit Item' : `Add Item · ${activecat}`}
            </DialogTitle>
          </DialogHeader>

          <div className="px-6 py-5 space-y-5">
            {/* Name */}
            <div className="space-y-1.5">
              <Label htmlFor="item-name" className="font-semibold text-sm">Item Name</Label>
              <Input
                id="item-name"
                placeholder="e.g. Chicken Shawarma"
                value={form.name}
                onChange={e => { setForm(f => ({ ...f, name: e.target.value })); setFormError(''); }}
                className="rounded-xl border-border bg-background h-11"
              />
            </div>

            {/* Price */}
            <div className="space-y-1.5">
              <Label htmlFor="item-price" className="font-semibold text-sm">Price (BHD)</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground">BHD</span>
                <Input
                  id="item-price"
                  placeholder="0.000"
                  value={form.price}
                  onChange={e => { setForm(f => ({ ...f, price: e.target.value })); setFormError(''); }}
                  className="rounded-xl border-border bg-background h-11 pl-12"
                  type="number"
                  min="0"
                  step="0.001"
                />
              </div>
            </div>

            {/* Item tax treatment */}
            <div className="space-y-1.5">
              <Label htmlFor="item-vat-treatment" className="font-semibold text-sm">Tax Rate *</Label>
              <select
                id="item-vat-treatment"
                value={form.vatTreatment}
                onChange={e => { setForm(f => ({ ...f, vatTreatment: e.target.value as VatTreatment })); setFormError(''); }}
                className="w-full rounded-xl border border-border bg-background px-3 h-11 text-sm"
              >
                <option value="">Choose tax rate</option>
                <option value="standard">Standard Rated</option>
                <option value="zero">Zero Rated</option>
              </select>
              <p className="text-xs text-muted-foreground">Standard uses the configured VAT rate; Zero Rated applies 0%.</p>
            </div>

            {/* Image URL */}
            <div className="space-y-1.5">
              <Label htmlFor="item-image" className="font-semibold text-sm flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-muted-foreground" /> Image URL
                <span className="text-muted-foreground font-normal text-xs">(optional)</span>
              </Label>
              <Input
                id="item-image"
                placeholder="https://example.com/image.jpg"
                value={form.image}
                onChange={e => setForm(f => ({ ...f, image: e.target.value }))}
                className="rounded-xl border-border bg-background h-11"
              />
              {/* Preview */}
              {form.image.trim() && (
                <div className="mt-2 h-20 w-full rounded-xl border border-border bg-muted flex items-center justify-center overflow-hidden">
                  <img
                    src={form.image.trim()}
                    alt="preview"
                    className="h-full object-contain"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                  />
                </div>
              )}
            </div>

            {formError && (
              <p className="text-destructive text-sm font-medium">{formError}</p>
            )}
          </div>

          <DialogFooter className="px-6 pb-6 flex gap-3">
            {/* Delete (edit mode only) */}
            {editingItem && !deleteConfirm && (
              <Button
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive rounded-xl gap-2 mr-auto"
                onClick={() => setDeleteConfirm(true)}
              >
                <Trash2 className="w-4 h-4" /> Delete
              </Button>
            )}
            {editingItem && deleteConfirm && (
              <Button
                variant="destructive"
                className="rounded-xl gap-2 mr-auto"
                onClick={handleDelete}
              >
                Confirm Delete
              </Button>
            )}

            <Button
              variant="outline"
              className="rounded-xl flex-1"
              onClick={() => setDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-xl flex-1 bg-primary hover:bg-primary/90 text-white"
              onClick={handleSave}
            >
              {editingItem ? 'Save Changes' : 'Add Item'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
