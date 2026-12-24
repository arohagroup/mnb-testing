import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

const selectClass = "w-full border rounded-lg px-3 py-2 text-sm bg-background";

function useAssetMutation<T>(mutationFn: (value: T) => Promise<unknown>, success: string, onDone?: () => void) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fixed-assets"] });
      qc.invalidateQueries({ queryKey: ["fixed-asset-numbering"] });
      toast({ title: success });
      onDone?.();
    },
    onError: (error: Error) => toast({ title: "Error", description: error.message, variant: "destructive" }),
  });
}

function CodeRow({ row }: { row: any }) {
  const [code, setCode] = useState<string>(row.code);
  const [active, setActive] = useState<boolean>(row.active);
  const save = useAssetMutation(api.fixedAssets.saveCode, "Code saved");
  const label = row.kind === "company" ? "Company" : row.name;
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      <Input aria-label={`${label} code`} value={code} maxLength={5} onChange={e => setCode(e.target.value.toUpperCase())} className="h-8 w-24 font-mono" />
      <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />Active
      </label>
      <Button size="sm" variant="outline" disabled={save.isPending || (code === row.code && active === row.active)}
        onClick={() => save.mutate({ kind: row.kind, name: row.name, code, active })}>Save</Button>
    </div>
  );
}

function NewCode({ kind }: { kind: "department" | "category" }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const save = useAssetMutation(api.fixedAssets.saveCode, "Code added", () => { setName(""); setCode(""); });
  return (
    <div className="flex gap-2">
      <Input aria-label={`New ${kind} name`} placeholder={`New ${kind}`} value={name} onChange={e => setName(e.target.value)} className="h-8" />
      <Input aria-label={`New ${kind} code`} placeholder="Code" value={code} maxLength={5} onChange={e => setCode(e.target.value.toUpperCase())} className="h-8 w-24 font-mono" />
      <Button size="sm" variant="outline" disabled={!name.trim() || code.length < 2 || save.isPending}
        onClick={() => save.mutate({ kind, name, code })}>Add</Button>
    </div>
  );
}

export function AssetCodesDialog({ open, onOpenChange, codes, branches }: {
  open: boolean; onOpenChange: (open: boolean) => void; codes: any[]; branches: any[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Asset Numbering Codes</DialogTitle>
          <DialogDescription>Company-Branch-Department-Category-Year-Month-Serial. Changes apply to new numbers only.</DialogDescription>
        </DialogHeader>
        {(["company", "department", "category"] as const).map(kind => (
          <section key={kind} className="space-y-2">
            <h3 className="text-sm font-semibold capitalize">{kind}</h3>
            {codes.filter(row => row.kind === kind).map(row => <CodeRow key={`${row.name}-${row.code}-${row.active}`} row={row} />)}
            {kind !== "company" && <NewCode kind={kind} />}
          </section>
        ))}
        <section className="space-y-1">
          <h3 className="text-sm font-semibold">Branch</h3>
          <p className="text-xs text-muted-foreground">Edit branch codes in Settings → Company &amp; Branches.</p>
          {branches.map(branch => (
            <p key={branch.name} className="text-sm">
              {branch.name}: <span className="font-mono">{branch.code || "—"}</span>
              {branch.problem && <span className="block text-xs text-destructive">{branch.problem}</span>}
            </p>
          ))}
        </section>
      </DialogContent>
    </Dialog>
  );
}

export function RenumberAsset({ asset, departments, categories, onDone }: {
  asset: any; departments: string[]; categories: string[]; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [department, setDepartment] = useState<string>(asset.department ?? "");
  const [category, setCategory] = useState<string>(asset.category);
  const [capitalisationDate, setDate] = useState<string>(asset.capitalisationDate ?? asset.capitalisation_date ?? "");
  const [reason, setReason] = useState("");
  const renumber = useAssetMutation(
    (data: any) => api.fixedAssets.renumber(asset.id, data), "Asset re-numbered", onDone,
  );
  if (!open) return <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Correct asset number</Button>;
  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-xs text-muted-foreground">Issues a new number and records the old one in the audit log.</p>
      <select aria-label="Corrected department" className={selectClass} value={department} onChange={e => setDepartment(e.target.value)}>
        <option value="">Select department…</option>
        {departments.map(name => <option key={name}>{name}</option>)}
      </select>
      <select aria-label="Corrected category" className={selectClass} value={category} onChange={e => setCategory(e.target.value)}>
        {categories.map(name => <option key={name}>{name}</option>)}
      </select>
      <Input type="date" aria-label="Corrected capitalisation date" value={capitalisationDate} onChange={e => setDate(e.target.value)} />
      <Input aria-label="Reason for re-number" placeholder="Reason for correction" value={reason} onChange={e => setReason(e.target.value)} />
      <Button size="sm" disabled={reason.trim().length < 5 || renumber.isPending}
        onClick={() => renumber.mutate({ department, category, capitalisationDate, reason })}>Issue new number</Button>
    </div>
  );
}
