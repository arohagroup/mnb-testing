import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { accountDisplayLabel } from "@/lib/account-hierarchy";

const FIELD_LABELS: Record<string, string> = {
  newCode: "Account code", name: "Name", type: "Type", classification: "Classification",
  parentId: "Parent", branch: "Branch", status: "Status", isGroupAccount: "Group account",
  hierarchyLevel: "Level", displayOrder: "Display order", dimensionRules: "Dimension rules",
};

function formatAuditDate(value: unknown) {
  if (value == null || value === "") return "Date unavailable";
  const date = new Date(value as string | number);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Date unavailable";
}

export function AccountHistoryDialog({ account, accounts, onClose }: { account: any | null; accounts: any[]; onClose: () => void }) {
  const { data = [], isLoading, isError } = useQuery({
    queryKey: ["account-audit", account?.id],
    queryFn: () => api.accounts.audit(String(account.id)),
    enabled: Boolean(account),
  });
  const nameFor = (value: unknown) => {
    if (value == null || value === "") return "—";
    const match = accounts.find(item => String(item.id) === String(value));
    return match ? match.name : typeof value === "object" ? JSON.stringify(value) : String(value);
  };
  return (
    <Dialog open={Boolean(account)} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-2xl rounded-2xl">
        <DialogHeader>
          <DialogTitle>Change history</DialogTitle>
        <DialogDescription>{account ? accountDisplayLabel(account) : ""}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-2">
          {isLoading ? <p className="text-sm text-muted-foreground">Loading history…</p>
            : isError ? <p role="alert" className="text-sm text-destructive">Unable to load the change history.</p>
            : data.length === 0 ? <p className="text-sm text-muted-foreground">No changes have been recorded for this account.</p>
            : data.map((entry: any) => (
              <div key={entry.id} className="rounded-xl border p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">{entry.action}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatAuditDate(entry.createdAt ?? entry.created_at)} · {entry.actorName || entry.actor_name || "System"}
                  </span>
                </div>
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  {Object.entries(entry.changes ?? {}).filter(([field]) => field !== "code").map(([field, change]: [string, any]) => (
                    <li key={field}>
                      <span className="font-medium text-foreground">{FIELD_LABELS[field] ?? field}:</span>{" "}
                      {field === "parentId" ? `${nameFor(change?.from)} → ${nameFor(change?.to)}`
                        : field === "dimensionRules" ? `${(change?.to ?? []).map((rule: any) => rule.requirement).join(", ")}`
                        : `${change?.from ?? "—"} → ${change?.to ?? "—"}`}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} className="rounded-xl">Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REQUIREMENTS = ["Required", "Allowed", "Not allowed"];
const REQUIREMENT_HELP: Record<string, string> = {
  Required: "Entries to this account must include a value for the dimension.",
  Allowed: "A value may be added, but it is optional.",
  "Not allowed": "Entries to this account must not carry the dimension.",
};

export function AccountDimensionsDialog({ account, onClose }: { account: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["account-dimension-rules", account?.id],
    queryFn: () => api.accounts.dimensionRules(String(account.id)),
    enabled: Boolean(account),
  });
  const [rules, setRules] = useState<Record<string, string>>({});
  useEffect(() => {
    // Depend on the query result itself: a `data = []` default is a new array every render and loops.
    // API responses are camelCased by the shared request helper.
    setRules(Object.fromEntries((data ?? []).map((rule: any) => [String(rule.dimensionId), rule.requirement])));
  }, [data]);
  const save = useMutation({
    mutationFn: () => api.accounts.saveDimensionRules(String(account.id),
      Object.entries(rules).map(([dimensionId, requirement]) => ({ dimensionId, requirement }))),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["account-dimension-rules", account?.id] });
      qc.invalidateQueries({ queryKey: ["account-audit", account?.id] });
      toast({ title: "Dimension rules saved" });
      onClose();
    },
    onError: (error: any) => toast({ title: "Rules not saved", description: error.message, variant: "destructive" }),
  });
  return (
    <Dialog open={Boolean(account)} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Financial dimensions</DialogTitle>
          <DialogDescription info>
            {account ? `${accountDisplayLabel(account)}. ` : ""}
            Dimensions are kept separate from the main account code. Choose which ones this account requires or allows.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : (data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No active financial dimensions are set up yet.</p>
          : (
          <div className="space-y-3">
            <div className="rounded-xl border divide-y">
              <div className="grid grid-cols-[1fr_11rem] gap-3 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <span>Dimension</span><span>Rule for this account</span>
              </div>
              {(data ?? []).map((rule: any) => {
                const id = String(rule.dimensionId);
                const fieldId = `dimension-rule-${id}`;
                return (
                  <div key={id} className="grid grid-cols-[1fr_11rem] items-center gap-3 px-3 py-2.5">
                    <label htmlFor={fieldId} className="text-sm font-medium">{rule.dimensionName}</label>
                    <Select value={rules[id] ?? "Allowed"} onValueChange={value => setRules(current => ({ ...current, [id]: value }))}>
                      <SelectTrigger id={fieldId} aria-label={`${rule.dimensionName} rule`} className="h-9 rounded-lg">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REQUIREMENTS.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {REQUIREMENTS.map(option => (
                <div key={option} className="contents">
                  <dt className="font-semibold text-foreground">{option}</dt>
                  <dd>{REQUIREMENT_HELP[option]}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="rounded-xl">Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || isLoading} className="rounded-xl">{save.isPending ? "Saving…" : "Save rules"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FinancialDimensionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data = [], isLoading } = useQuery({ queryKey: ["financial-dimensions"], queryFn: api.accounts.dimensions, enabled: open });
  const [drafts, setDrafts] = useState<Record<string, { code: string; name: string }>>({});
  const add = useMutation({
    mutationFn: ({ dimensionId, code, name }: { dimensionId: string; code: string; name: string }) =>
      api.accounts.addDimensionValue(dimensionId, { code, name }),
    onSuccess: (_result, variables) => {
      qc.invalidateQueries({ queryKey: ["financial-dimensions"] });
      setDrafts(current => ({ ...current, [variables.dimensionId]: { code: "", name: "" } }));
    },
    onError: (error: any) => toast({ title: "Value not added", description: error.message, variant: "destructive" }),
  });
  const update = useMutation({
    mutationFn: ({ id, name, status }: { id: string; name: string; status: string }) => api.accounts.updateDimensionValue(id, { name, status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["financial-dimensions"] }),
    onError: (error: any) => toast({ title: "Value not updated", description: error.message, variant: "destructive" }),
  });
  return (
    <Dialog open={open} onOpenChange={value => !value && onClose()}>
      <DialogContent className="max-w-3xl rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Financial dimensions</DialogTitle>
          <DialogDescription info>Department, Cost Center, Business Unit and Purpose values are maintained here, separately from main account codes.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] overflow-y-auto grid gap-3 sm:grid-cols-2">
          {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : data.map((dimension: any) => {
            const draft = drafts[dimension.id] ?? { code: "", name: "" };
            return (
              <Card key={dimension.id} className="rounded-xl p-3 space-y-2">
                <p className="font-semibold text-sm">{dimension.name}</p>
                {dimension.values.length === 0 && <p className="text-xs text-muted-foreground">No values yet.</p>}
                <ul className="space-y-1">
                  {dimension.values.map((value: any) => (
                    <li key={value.id} className="flex items-center justify-between gap-2 text-xs">
                      <span><span className="font-mono">{value.code}</span> — {value.name}</span>
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => update.mutate({ id: value.id, name: value.name, status: value.status === "Active" ? "Inactive" : "Active" })}
                      >
                        {value.status === "Active" ? "Deactivate" : "Activate"}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-1.5">
                  <Input aria-label={`${dimension.name} value code`} placeholder="Code" value={draft.code} className="h-8 w-24 text-xs"
                    onChange={event => setDrafts(current => ({ ...current, [dimension.id]: { ...draft, code: event.target.value } }))} />
                  <Input aria-label={`${dimension.name} value name`} placeholder="Name" value={draft.name} className="h-8 text-xs"
                    onChange={event => setDrafts(current => ({ ...current, [dimension.id]: { ...draft, name: event.target.value } }))} />
                  <Button size="sm" className="h-8" disabled={!draft.code.trim() || !draft.name.trim() || add.isPending}
                    onClick={() => add.mutate({ dimensionId: dimension.id, code: draft.code.trim(), name: draft.name.trim() })}>Add</Button>
                </div>
              </Card>
            );
          })}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} className="rounded-xl">Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

