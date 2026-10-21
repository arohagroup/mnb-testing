import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { SupplierOptions } from "@workspace/api-client-react";
import { Check, ChevronDown, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

type Props = {
  value: string;
  categories: string[];
  deletableCategories: string[];
  disabled: boolean;
  onChange: (value: string) => void;
  onDeleted: (options: SupplierOptions, category: string) => void;
  onBusyChange: (busy: boolean) => void;
};

export function SupplierCategoryPicker({ value, categories, deletableCategories, disabled, onChange, onDeleted, onBusyChange }: Props) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const { toast } = useToast();
  const deletion = useMutation({
    mutationFn: (name: string) => api.vendors.deleteCategory(name),
    onSuccess: (options, name) => {
      onDeleted(options, name);
      setTarget(null);
      toast({ title: "Category deleted", description: `${name} removed from the category list.` });
    },
    onError: (failure: Error) => setError(failure.message),
  });
  useEffect(() => {
    onBusyChange(target !== null || deletion.isPending);
    return () => onBusyChange(false);
  }, [target, deletion.isPending, onBusyChange]);

  return <>
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id="supplier-category" ref={trigger} type="button" variant="outline" disabled={disabled || deletion.isPending}
          className="w-full justify-between rounded-xl px-3 font-normal">
          <span className="truncate">{value || "Select category…"}</span><ChevronDown className="ml-2 size-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Choose supplier category"
        className="w-[var(--radix-popover-trigger-width)] rounded-xl p-1">
        <div className="max-h-64 overflow-y-auto overscroll-contain">
          {categories.map(category => <div key={category} className="flex items-center gap-1 rounded-lg hover:bg-accent">
            <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Select category ${category}`} aria-pressed={value === category}
              onClick={() => { onChange(category); setOpen(false); }}>
              <Check className={`size-3.5 shrink-0 ${value === category ? "" : "invisible"}`} /><span className="break-words">{category}</span>
            </button>
            {deletableCategories.includes(category) && <Button type="button" size="icon" variant="ghost"
              className="mr-1 size-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
              title={`Delete ${category}`} aria-label={`Delete category ${category}`}
              onClick={() => { setOpen(false); setError(""); setTarget(category); }}>
              <Trash2 className="size-3.5" />
            </Button>}
          </div>)}
        </div>
        <p className="border-t px-2 py-2 text-xs text-muted-foreground">Only unused custom categories can be deleted.</p>
      </PopoverContent>
    </Popover>
    {!disabled && value && !categories.includes(value) && <p role="alert" className="text-xs text-destructive">
      This category is no longer available. Select another category.
    </p>}
    <AlertDialog open={target !== null} onOpenChange={next => { if (!next && !deletion.isPending) setTarget(null); }}>
      <AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete category?</AlertDialogTitle>
          <AlertDialogDescription>Remove “{target}” from the category list? Existing supplier records will not be changed.</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deletion.isPending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={deletion.isPending}
            onClick={() => { if (target) { setError(""); deletion.mutate(target); } }}>
            {deletion.isPending ? "Deleting…" : "Delete category"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
