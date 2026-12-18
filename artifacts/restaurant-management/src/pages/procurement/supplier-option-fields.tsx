import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupplierOptionInput } from "@workspace/api-client-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { SupplierCategoryPicker } from "./supplier-category-picker";

export const supplierOptionsKey = ["supplier-options"];
export function useSupplierOptions() {
  return useQuery({
    queryKey: supplierOptionsKey,
    queryFn: api.vendors.options,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 30000,
  });
}

type Props = {
  category: string;
  paymentTerms: string;
  onCategoryChange: (name: string) => void;
  onPaymentTermsChange: (name: string) => void;
  onEditingChange?: (editing: boolean) => void;
};

export function SupplierOptionFields({ category, paymentTerms, onCategoryChange, onPaymentTermsChange, onEditingChange }: Props) {
  const queryClient = useQueryClient();
  const options = useSupplierOptions();
  const { toast } = useToast();
  const [adding, setAdding] = useState<SupplierOptionInput["kind"] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [deletingCategory, setDeletingCategory] = useState(false);
  const mutation = useMutation({
    mutationFn: (input: SupplierOptionInput) => api.vendors.addOption(input),
    onSuccess: (updated, input) => {
      queryClient.setQueryData(supplierOptionsKey, updated);
      if (input.kind === "category") onCategoryChange(input.name);
      else onPaymentTermsChange(input.name);
      setAdding(null);
      setName("");
      setError("");
      toast({ title: input.kind === "category" ? "Category added" : "Payment term added" });
    },
    onError: (failure: Error) => setError(failure.message),
  });
  useEffect(() => {
    onEditingChange?.(adding !== null || mutation.isPending || deletingCategory);
    return () => onEditingChange?.(false);
  }, [adding, mutation.isPending, deletingCategory, onEditingChange]);

  const save = (kind: SupplierOptionInput["kind"]) => {
    const normalized = name.trim().replace(/\s+/g, " ");
    if (!normalized || normalized.length > 64) {
      setError("Enter a name between 1 and 64 characters.");
      return;
    }
    setError("");
    mutation.mutate({ kind, name: normalized });
  };

  return <>
    {([
      { kind: "category", label: "Category", value: category, values: options.data?.categories ?? [], change: onCategoryChange },
      { kind: "paymentTerm", label: "Payment Terms", value: paymentTerms, values: options.data?.paymentTerms ?? [], change: onPaymentTermsChange },
    ] as const).map(field => (
      <div key={field.kind} className="space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <Label htmlFor={`supplier-${field.kind}`}>{field.label}{field.kind === "category" ? " *" : ""}</Label>
          <Button type="button" variant="ghost" className="h-7 px-1 text-xs text-primary"
            disabled={options.isLoading || options.isError || mutation.isPending || deletingCategory}
            aria-label={`Add new ${field.label.toLowerCase()}`}
            onClick={() => { setAdding(field.kind); setName(""); setError(""); }}>
            + Add new
          </Button>
        </div>
        {field.kind === "category" ? <SupplierCategoryPicker value={category}
          categories={options.data?.categories ?? []} deletableCategories={options.data?.deletableCategories ?? []}
          disabled={options.isLoading || options.isError || mutation.isPending}
          onChange={onCategoryChange} onBusyChange={setDeletingCategory}
          onDeleted={(updated, removed) => {
            queryClient.setQueryData(supplierOptionsKey, updated);
            if (category === removed) onCategoryChange("");
          }} /> : <select id={`supplier-${field.kind}`} value={field.value} onChange={event => field.change(event.target.value)}
          disabled={options.isLoading || options.isError}
          className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
          {[...new Set([...field.values, ...(field.value ? [field.value] : [])])].map(value => <option key={value} value={value}>{value}</option>)}
        </select>}
        {adding === field.kind && <div className="space-y-2 rounded-xl border p-2">
          <Label htmlFor={`new-${field.kind}`}>New {field.label.toLowerCase()}</Label>
          <Input id={`new-${field.kind}`} autoFocus maxLength={64} value={name} disabled={mutation.isPending}
            onChange={event => { setName(event.target.value); setError(""); }}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (!mutation.isPending) save(field.kind); } }} />
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={mutation.isPending || !name.trim()} onClick={() => save(field.kind)}>
              {mutation.isPending ? "Saving…" : "Save option"}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={mutation.isPending}
              onClick={() => { setAdding(null); setName(""); setError(""); }}>Cancel</Button>
          </div>
        </div>}
      </div>
    ))}
    {options.isLoading && <p role="status" className="text-xs text-muted-foreground sm:col-span-2">Loading supplier options…</p>}
    {options.isError && <div role="alert" className="text-sm text-destructive sm:col-span-2">
      Could not load categories and payment terms.
      <Button type="button" variant="link" onClick={() => options.refetch()}>Retry</Button>
    </div>}
  </>;
}
