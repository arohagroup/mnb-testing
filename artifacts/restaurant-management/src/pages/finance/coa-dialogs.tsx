import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileCheck2 } from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { existingCodeLabel, newCodeLabel } from "@/lib/account-hierarchy";

const FIELD_LABELS: Record<string, string> = {
  code: "Existing code", newCode: "New code", name: "Name", type: "Type", classification: "Classification",
  parentId: "Parent", branch: "Branch", status: "Status", isGroupAccount: "Group account",
  hierarchyLevel: "Level", displayOrder: "Display order", dimensionRules: "Dimension rules",
};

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
          <DialogDescription>{account ? `${newCodeLabel(account) || account.code} — ${account.name}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-2">
          {isLoading ? <p className="text-sm text-muted-foreground">Loading history…</p>
            : isError ? <p role="alert" className="text-sm text-destructive">Unable to load the change history.</p>
            : data.length === 0 ? <p className="text-sm text-muted-foreground">No changes have been recorded for this account.</p>
            : data.map((entry: any) => (
              <div key={entry.id} className="rounded-xl border p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">{entry.action}</span>
                  <span className="text-xs text-muted-foreground">{new Date(entry.created_at).toLocaleString()} · {entry.actor_name || "System"}</span>
                </div>
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  {Object.entries(entry.changes ?? {}).map(([field, change]: [string, any]) => (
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

export function AccountDimensionsDialog({ account, onClose }: { account: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data = [], isLoading } = useQuery({
    queryKey: ["account-dimension-rules", account?.id],
    queryFn: () => api.accounts.dimensionRules(String(account.id)),
    enabled: Boolean(account),
  });
  const [rules, setRules] = useState<Record<string, string>>({});
  useEffect(() => {
    setRules(Object.fromEntries(data.map((rule: any) => [rule.dimension_id, rule.requirement])));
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
      <DialogContent className="max-w-lg rounded-2xl">
        <DialogHeader>
          <DialogTitle>Financial dimensions</DialogTitle>
          <DialogDescription>
            {account ? `${newCodeLabel(account)} — ${account.name}. ` : ""}
            Dimensions are kept separate from the main account code. Choose which ones this account requires or allows.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <div className="space-y-3">
            {data.map((rule: any) => (
              <label key={rule.dimension_id} className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium">{rule.dimension_name}</span>
                <select
                  aria-label={`${rule.dimension_name} requirement`}
                  className="h-9 w-40 rounded-lg border bg-background px-2 text-sm"
                  value={rules[rule.dimension_id] ?? "Allowed"}
                  onChange={event => setRules(current => ({ ...current, [rule.dimension_id]: event.target.value }))}
                >
                  {REQUIREMENTS.map(option => <option key={option}>{option}</option>)}
                </select>
              </label>
            ))}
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
      <DialogContent className="max-w-3xl rounded-2xl">
        <DialogHeader>
          <DialogTitle>Financial dimensions</DialogTitle>
          <DialogDescription>Department, Cost Center, Business Unit and Purpose values are maintained here, separately from main account codes.</DialogDescription>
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

/** Summary of the Excel migration plus the old-to-new code mapping download. */
export function CoaImportReportCard({ accounts }: { accounts: any[] }) {
  const { data: report, isError } = useQuery({ queryKey: ["coa-import-report"], queryFn: api.accounts.importReport, retry: false });
  if (isError || !report) return null;
  const download = () => {
    const posting = accounts.filter(account => !account.is_group_account);
    const parentName = (id: string | null) => accounts.find(account => String(account.id) === String(id))?.name ?? "";
    const mappingSheet = XLSX.utils.aoa_to_sheet([
      ["Existing Code", "New Code", "Account Name", "Type", "Classification", "Category", "Status"],
      ...posting
        .sort((a, b) => String(a.new_code ?? "").localeCompare(String(b.new_code ?? "")))
        .map(account => {
          const parent = accounts.find(item => String(item.id) === String(account.parent_id));
          return [existingCodeLabel(account), newCodeLabel(account), account.name, account.type, account.classification ?? "",
            parentName(parent?.parent_id ?? null), account.status];
        }),
    ]);
    const summarySheet = XLSX.utils.aoa_to_sheet([
      ["Chart of Accounts import validation report"],
      ["Source", report.source],
      ["Imported at", report.generatedAt],
      ["Workbook rows", report.workbookRows],
      ["Successful", report.successful?.length ?? 0],
      ["Duplicates", report.duplicates?.length ?? 0],
      ["Missing mappings", report.missingMappings?.length ?? 0],
      ["Errors", report.errors?.length ?? 0],
      ["Groups created", report.groupsCreated?.length ?? 0],
      [],
      ["Approved new-code overrides (workbook duplicates)"],
      ["Existing Code", "New Code"],
      ...Object.entries(report.approvedOverrides ?? {}),
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, summarySheet, "Validation Report");
    XLSX.utils.book_append_sheet(workbook, mappingSheet, "Old to New Codes");
    XLSX.writeFile(workbook, "coa-import-validation-report.xlsx");
  };
  return (
    <section aria-label="Chart of accounts import report" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 text-sm shadow-sm">
      <div className="flex items-start gap-2">
        <FileCheck2 className="mt-0.5 h-4 w-4 text-emerald-600" aria-hidden="true" />
        <div>
          <p className="font-semibold">Multi-level chart imported from Excel</p>
          <p className="text-xs text-muted-foreground">
            {report.successful?.length ?? 0} accounts linked · {report.groupsCreated?.length ?? 0} groups ·
            {" "}{report.duplicates?.length ?? 0} duplicates · {report.missingMappings?.length ?? 0} missing mappings · {report.errors?.length ?? 0} errors.
            {" "}Existing codes are kept for history; new codes are used for new references.
          </p>
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={download} className="gap-1.5"><Download className="h-3.5 w-3.5" />Validation report &amp; code mapping</Button>
    </section>
  );
}
