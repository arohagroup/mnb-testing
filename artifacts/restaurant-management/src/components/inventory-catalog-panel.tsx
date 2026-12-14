import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, BookOpen, Edit, Info, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  createInventoryCatalogItem,
  deleteInventoryCatalogItem,
  getGetInventoryCatalogQueryKey,
  updateInventoryCatalogItem,
  useGetInventoryCatalog,
} from "@workspace/api-client-react";

type CatalogForm = { item: string; category: string; unit: string };

interface Props {
  categoryOptions: string[];
  unitOptions: string[];
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
  selectedBranch: string;
}

export function InventoryCatalogPanel({ categoryOptions, unitOptions, createOpen, onCreateOpenChange, selectedBranch }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ id: string } & CatalogForm | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; item: string } | null>(null);
  const [form, setForm] = useState<CatalogForm>({ item: "", category: categoryOptions[0] ?? "", unit: unitOptions[0] ?? "" });
  const [formError, setFormError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useGetInventoryCatalog({
    query: {
      queryKey: getGetInventoryCatalogQueryKey(),
      refetchOnMount: "always",
      refetchInterval: 30000,
      staleTime: 0,
    },
  });
  const items = data?.items ?? [];
  const needsReview = data?.needsReview ?? [];
  const visible = items
    .filter(item => !search || item.item.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.item.localeCompare(b.item));

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: getGetInventoryCatalogQueryKey() }),
      qc.invalidateQueries({ queryKey: ["inv-items"] }),
      qc.invalidateQueries({ queryKey: ["purchase-orders"] }),
      qc.invalidateQueries({ queryKey: ["grn-inventory-items"] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: (input: CatalogForm) => createInventoryCatalogItem(input),
    onSuccess: async saved => {
      await refreshAll();
      closeForm();
      toast({ title: "Catalog item added", description: `${saved.item} is available to every outlet. Branch stock is assigned when a PO or direct GRN is created.` });
    },
    onError: (e: Error) => setFormError(e.message),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: CatalogForm }) => updateInventoryCatalogItem(id, input),
    onSuccess: async () => {
      await refreshAll();
      closeForm();
      toast({ title: "Catalog item updated" });
    },
    onError: (e: Error) => setFormError(e.message),
  });
  const archiveMutation = useMutation({
    mutationFn: (id: string) => deleteInventoryCatalogItem(id),
    onSuccess: async () => {
      await refreshAll();
      toast({ title: "Catalog item archived" });
      setArchiveTarget(null);
    },
    onError: (e: Error) => toast({ title: "Could not archive", description: e.message, variant: "destructive" }),
  });

  function closeForm() {
    onCreateOpenChange(false);
    setEditing(null);
    setFormError(null);
    setForm({ item: "", category: categoryOptions[0] ?? "", unit: unitOptions[0] ?? "" });
  }

  const dialogOpen = createOpen || !!editing;
  const current = editing ?? form;
  const setField = (key: keyof CatalogForm) => (value: string) => {
    setFormError(null);
    if (editing) setEditing({ ...editing, [key]: value });
    else setForm(previous => ({ ...previous, [key]: value }));
  };
  const submit = () => {
    const input = { item: current.item.trim().replace(/\s+/g, " "), category: current.category.trim(), unit: current.unit.trim() };
    if (!input.item || !input.category || !input.unit) {
      setFormError("Item name, category, and unit are required.");
      return;
    }
    const duplicate = items.find(item => item.item.toLowerCase() === input.item.toLowerCase() && item.id !== editing?.id);
    if (duplicate) {
      setFormError(`${duplicate.item} already exists in the shared catalog.`);
      return;
    }
    if (editing) updateMutation.mutate({ id: editing.id, input });
    else createMutation.mutate(input);
  };
  const pending = createMutation.isPending || updateMutation.isPending;
  const withCurrent = (options: string[], value: string) =>
    value && !options.some(option => option.toLowerCase() === value.toLowerCase()) ? [value, ...options] : options;

  const catalogColumns = useMemo<DataTableColumn<any>[]>(() => [
    { field: "item", headerName: "Item", filterable: true, minWidth: 165, flex: 1.5, cellClass: "font-medium" },
    { field: "category", headerName: "Category", filterable: true, minWidth: 120, cellClass: "text-xs text-muted-foreground" },
    { field: "unit", headerName: "Unit", minWidth: 85, cellClass: "text-xs" },
    {
      field: "stockCount",
      headerName: "Outlets with stock",
      dataType: "number",
      minWidth: 135,
      valueFormatter: ({ value }) => (Number(value) === 0 ? "Unused" : `${value} branch${Number(value) === 1 ? "" : "es"}`),
      cellRenderer: ({ value }: { value?: number }) => {
        const unused = Number(value) === 0;
        return <Badge variant="outline" className="text-[10px]">{unused ? "Unused" : `${value} branch${Number(value) === 1 ? "" : "es"}`}</Badge>;
      },
    },
    {
      colId: "actions",
      headerName: "",
      sortable: false,
      excludeFromExport: true,
      maxWidth: 95,
      headerClass: "ag-right-aligned-header",
      cellRenderer: ({ data: item }: { data?: any }) => {
        if (!item) return null;
        const unused = Number(item.stockCount) === 0;
        return (
          <div className="flex justify-end items-center gap-0.5 h-full">
            <Button size="icon" variant="ghost" className="h-6 w-6" disabled={!unused}
              title={unused ? "Edit catalog item" : "Allocated to branch stock; edit branch stock instead"}
              onClick={() => { setFormError(null); setEditing({ id: item.id, item: item.item, category: item.category, unit: item.unit }); }}
              data-testid={`button-edit-catalog-${item.id}`}>
              <Edit className="h-3.5 w-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="h-6 w-6 text-red-600" disabled={!unused}
              title={unused ? "Archive catalog item" : "Allocated items cannot be archived"}
              onClick={() => setArchiveTarget({ id: item.id, item: item.item })}
              data-testid={`button-archive-catalog-${item.id}`}>
              <Archive className="h-3.5 w-3.5" />
            </Button>
          </div>
        );
      },
    },
  ], []);

  return (
    <Card className="p-4 space-y-3" data-testid="card-inventory-catalog">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><BookOpen className="h-4 w-4 text-primary" /> Shared Item Catalog</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Create an item once for all eight outlets. Each outlet keeps its own stock and valuation
            {selectedBranch !== "all" ? `; ${selectedBranch} can order any catalog item even before it holds stock.` : "."}
          </p>
        </div>
        <div className="relative w-full sm:w-56">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search catalog…" className="pl-9 h-9" value={search} onChange={e => setSearch(e.target.value)} data-testid="input-search-catalog" />
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2" data-testid="status-catalog-loading">
          {[0, 1, 2].map(i => <div key={i} className="h-8 rounded-md bg-muted animate-pulse" />)}
        </div>
      ) : isError ? (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <span>Catalog could not be loaded. {(error as Error | null)?.message ?? ""}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()} data-testid="button-retry-catalog">Retry</Button>
        </div>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center" data-testid="text-catalog-empty">
          {items.length ? "No catalog items match your search." : "The catalog is empty. Use Add Item to create the first shared item."}
        </p>
      ) : (
        <DataTable
          data={visible}
          columns={catalogColumns}
          maxHeight={300}
          exportFilename="inventory_catalog"
          ariaLabel="Shared item catalog"
          getRowId={(row) => String(row.id)}
        />
      )}

      {needsReview.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="text-catalog-needs-review">
          <p className="font-semibold flex items-center gap-1.5"><Info className="h-3.5 w-3.5" /> {needsReview.length} legacy stock row{needsReview.length === 1 ? "" : "s"} need separate review</p>
          <p className="mt-0.5">These older branch records could not be matched to a single catalog item. They remain intact with their stock and value; linking or merging them is handled separately and is not done here.</p>
          <p className="mt-1 text-amber-700">{needsReview.slice(0, 6).map(row => `${row.item} (${row.location})`).join(", ")}{needsReview.length > 6 ? ", …" : ""}</p>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={open => { if (!open) closeForm(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Catalog Item" : "Add Catalog Item"}</DialogTitle>
            <DialogDescription>
              Catalog only: no branch, quantity, cost, or minimum. Branch stock starts at zero when a PO or direct GRN names the outlet, and only a posted GRN changes quantity.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1">
              <Label htmlFor="catalog-item" className="text-xs">Item Name</Label>
              <Input id="catalog-item" value={current.item} onChange={e => setField("item")(e.target.value)} placeholder="e.g. Chicken Breast" data-testid="input-catalog-item" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select value={current.category} onValueChange={setField("category")}>
                  <SelectTrigger data-testid="select-catalog-category"><SelectValue placeholder="Category" /></SelectTrigger>
                  <SelectContent>{withCurrent(categoryOptions, current.category).map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Stock Unit</Label>
                <Select value={current.unit} onValueChange={setField("unit")}>
                  <SelectTrigger data-testid="select-catalog-unit"><SelectValue placeholder="Unit" /></SelectTrigger>
                  <SelectContent>{withCurrent(unitOptions, current.unit).map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {formError && <p role="alert" className="text-xs text-destructive" data-testid="text-catalog-error">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeForm}>Cancel</Button>
            <Button onClick={submit} disabled={pending || !current.item.trim()} data-testid="button-save-catalog">
              {pending ? "Saving…" : editing ? "Save Changes" : "Add Item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!archiveTarget} onOpenChange={open => { if (!open) setArchiveTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Archive {archiveTarget?.item}?</DialogTitle>
            <DialogDescription>Only unused catalog items can be archived. Items allocated to branch stock are rejected by the server.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveTarget(null)}>Cancel</Button>
            <Button variant="destructive" disabled={archiveMutation.isPending}
              onClick={() => archiveTarget && archiveMutation.mutate(archiveTarget.id)} data-testid="button-confirm-archive-catalog">
              {archiveMutation.isPending ? "Archiving…" : "Archive"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
