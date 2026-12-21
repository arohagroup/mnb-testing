import { useMemo, useState } from "react";
import { Plus, Trash2, Info, Save, X } from "lucide-react";
import type { OpeningBalanceWorkspace } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { accountDisplayLabel } from "@/lib/account-hierarchy";
import {
  ALL_BRANCHES, MAX_OPENING_LINES, OPENING_KIND_LABELS, accountsForBranch, controlTypeFor, draftTotals,
  emptyLine, fmtBHD, glEntityOptions, validateDraft, type DraftHeader, type DraftLine,
} from "@/lib/opening-balance-validation";

const selectCls = "h-9 w-full rounded-lg border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const cellInput = "h-8 rounded-md text-xs px-2";

export function BatchEditor({
  workspace, initial, batchNo, saving, onCancel, onSave,
}: {
  workspace: OpeningBalanceWorkspace;
  initial: DraftHeader;
  batchNo?: string;
  saving: boolean;
  onCancel: () => void;
  onSave: (draft: DraftHeader) => void;
}) {
  const [draft, setDraft] = useState<DraftHeader>(initial);
  const [showErrors, setShowErrors] = useState(false);
  const { kind, branch } = draft;
  const branchAccounts = useMemo(() => accountsForBranch(workspace.accounts, branch), [workspace.accounts, branch]);
  const equityAccounts = branchAccounts.filter(a => a.type === "Equity");
  const controlType = controlTypeFor(kind);
  const controlAccounts = controlType ? branchAccounts.filter(a => a.type === controlType) : [];
  const entityOptions = kind === "vendor" ? workspace.vendors : kind === "customer" ? workspace.customers : glEntityOptions(workspace.accounts, branch, draft.offsetAccountId);
  const entityById = new Map(entityOptions.map(o => [o.id, o]));
  const validation = validateDraft(draft);
  const totals = draftTotals(draft.lines);
  const offsetAccount = workspace.accounts.find(a => a.id === draft.offsetAccountId);
  const actualBranches = workspace.branches.filter(b => b !== ALL_BRANCHES);

  const setBranch = (next: string) => {
    setDraft(d => {
      const valid = new Set(accountsForBranch(workspace.accounts, next).map(a => a.id));
      return {
        ...d,
        branch: next,
        offsetAccountId: valid.has(d.offsetAccountId) ? d.offsetAccountId : "",
        controlAccountId: valid.has(d.controlAccountId) ? d.controlAccountId : "",
        lines: d.kind === "gl" ? d.lines.map(l => (valid.has(l.entityId) ? l : { ...l, entityId: "" })) : d.lines,
      };
    });
  };
  const setOffset = (id: string) =>
    setDraft(d => ({ ...d, offsetAccountId: id, lines: d.kind === "gl" ? d.lines.map(l => (l.entityId === id ? { ...l, entityId: "" } : l)) : d.lines }));
  const patchLine = (key: string, patch: Partial<DraftLine>) =>
    setDraft(d => ({ ...d, lines: d.lines.map(l => (l.key === key ? { ...l, ...patch } : l)) }));
  const addLine = () => setDraft(d => (d.lines.length >= MAX_OPENING_LINES ? d : { ...d, lines: [...d.lines, emptyLine()] }));
  const removeLine = (key: string) => setDraft(d => (d.lines.length <= 1 ? d : { ...d, lines: d.lines.filter(l => l.key !== key) }));

  const submit = () => {
    setShowErrors(true);
    if (validation.header.length || Object.keys(validation.lines).length) return;
    onSave(draft);
  };

  const netSide = totals.net > 0 ? "credit" : "debit";

  return (
    <Card className="rounded-2xl border overflow-hidden" data-testid="card-opening-editor">
      <div className="px-5 py-4 border-b bg-muted/30 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{batchNo ? `Editing ${batchNo}` : "New draft batch"}</p>
          <h2 className="font-semibold text-lg">{OPENING_KIND_LABELS[kind]}</h2>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="rounded-xl" onClick={onCancel} data-testid="button-cancel-batch"><X className="w-4 h-4 mr-1" />Cancel</Button>
          <Button className="rounded-xl" onClick={submit} disabled={saving} data-testid="button-save-batch"><Save className="w-4 h-4 mr-1" />{saving ? "Saving..." : "Save draft"}</Button>
        </div>
      </div>

      <div className="p-5 grid gap-4 md:grid-cols-3">
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          <span>Batch branch</span>
          <select className={selectCls} value={branch} onChange={e => setBranch(e.target.value)} data-testid="select-batch-branch">
            <option value="">Select branch</option>
            {actualBranches.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        {controlType && (
          <label className="text-xs font-medium text-muted-foreground space-y-1">
            <span>{kind === "vendor" ? "Payables control account (Liabilities)" : "Receivables control account (Assets)"}</span>
            <SearchableSelect
              value={draft.controlAccountId}
              disabled={!branch}
              onValueChange={value => setDraft(d => ({ ...d, controlAccountId: value }))}
              options={[
                { value: "", label: branch ? "Select control account" : "Select branch first" },
                ...controlAccounts.map(a => ({ value: String(a.id), label: `${accountDisplayLabel(a)}`, searchText: `${(a as any).new_code ?? (a as any).newCode ?? ""} ${a.name}` })),
              ]}
              placeholder={branch ? "Select control account" : "Select branch first"}
              searchPlaceholder="Search account code or name…"
              className={selectCls}
              data-testid="select-control-account"
            />
          </label>
        )}
        <label className="text-xs font-medium text-muted-foreground space-y-1">
          <span>Equity offset account</span>
          <SearchableSelect
            value={draft.offsetAccountId}
            disabled={!branch}
            onValueChange={setOffset}
            options={[
              { value: "", label: branch ? "Select equity account" : "Select branch first" },
              ...equityAccounts.map(a => ({ value: String(a.id), label: `${accountDisplayLabel(a)}`, searchText: `${(a as any).new_code ?? (a as any).newCode ?? ""} ${a.name}` })),
            ]}
            placeholder={branch ? "Select equity account" : "Select branch first"}
            searchPlaceholder="Search account code or name…"
            className={selectCls}
            data-testid="select-offset-account"
          />
        </label>
      </div>
      {showErrors && validation.header.length > 0 && (
        <div role="alert" className="mx-5 mb-4 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive" data-testid="text-header-errors">
          {validation.header.join(" · ")}
        </div>
      )}

      <div className="native-table-scroll overflow-x-auto border-t">
        <table className="w-full text-xs min-w-[1180px]">
          <thead className="bg-muted/40 border-b">
            <tr>
              {["#", "Date", "Div.", "A/C Code", "Account Name", "Trans#", "Ref", "Description", "Forward Debit", "Forward Credit", ""].map(h => (
                <th key={h} className={`px-2 py-2 text-left font-semibold text-muted-foreground ${h.startsWith("Forward") ? "text-right" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {draft.lines.map((l, i) => {
              const entity = entityById.get(l.entityId);
              const errs = showErrors ? validation.lines[l.key] : undefined;
              return (
                <tr key={l.key} className={errs ? "bg-destructive/5" : ""} data-testid={`row-line-${i}`}>
                  <td className="px-2 py-1.5 text-muted-foreground tabular-nums align-top pt-3">{i + 1}</td>
                  <td className="px-1 py-1.5 align-top w-[140px]"><Input type="date" className={cellInput} value={l.date} onChange={e => patchLine(l.key, { date: e.target.value })} data-testid={`input-line-date-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top w-[110px]"><Input className={cellInput} maxLength={100} placeholder="Division" value={l.division} onChange={e => patchLine(l.key, { division: e.target.value })} data-testid={`input-line-division-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top w-[220px]">
                    <SearchableSelect
                      value={l.entityId}
                      disabled={kind === "gl" && !branch}
                      onValueChange={value => patchLine(l.key, { entityId: value })}
                      options={[
                        { value: "", label: kind === "gl" && !branch ? "Select branch first" : "Select" },
                        ...entityOptions.map(o => ({ value: String(o.id), label: `${o.code} - ${o.name}`, searchText: `${o.code} ${o.name}` })),
                      ]}
                      placeholder={kind === "gl" && !branch ? "Select branch first" : "Select"}
                      searchPlaceholder={kind === "gl" ? "Search account code or name…" : "Search vendor or customer…"}
                      className={`${selectCls} h-8 text-xs`}
                      data-testid={`select-line-entity-${i}`}
                    />
                  </td>
                  <td className="px-2 py-1.5 align-top pt-3 min-w-[140px] font-medium" data-testid={`text-line-name-${i}`}>{entity?.name ?? <span className="text-muted-foreground">-</span>}</td>
                  <td className="px-1 py-1.5 align-top w-[110px]"><Input className={cellInput} maxLength={100} value={l.transactionNo} onChange={e => patchLine(l.key, { transactionNo: e.target.value })} data-testid={`input-line-trans-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top w-[110px]"><Input className={cellInput} maxLength={200} value={l.reference} onChange={e => patchLine(l.key, { reference: e.target.value })} data-testid={`input-line-ref-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top"><Input className={cellInput} maxLength={1000} value={l.description} onChange={e => patchLine(l.key, { description: e.target.value })} data-testid={`input-line-description-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top w-[120px]"><Input inputMode="decimal" className={`${cellInput} text-right tabular-nums`} value={l.debit} onChange={e => patchLine(l.key, { debit: e.target.value })} data-testid={`input-line-debit-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top w-[120px]"><Input inputMode="decimal" className={`${cellInput} text-right tabular-nums`} value={l.credit} onChange={e => patchLine(l.key, { credit: e.target.value })} data-testid={`input-line-credit-${i}`} /></td>
                  <td className="px-1 py-1.5 align-top">
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove row ${i + 1}`} disabled={draft.lines.length <= 1} onClick={() => removeLine(l.key)} data-testid={`button-remove-line-${i}`}><Trash2 className="w-3.5 h-3.5" /></Button>
                  </td>
                </tr>
              );
            }).flatMap((row, i) => {
              const l = draft.lines[i];
              const errs = showErrors ? validation.lines[l.key] : undefined;
              return errs ? [row, <tr key={`${l.key}-err`} className="bg-destructive/5"><td /><td colSpan={10} className="px-2 pb-2 text-[11px] text-destructive" data-testid={`text-line-errors-${i}`}>{errs.join(" · ")}</td></tr>] : [row];
            })}
          </tbody>
          <tfoot className="bg-muted/30 border-t font-semibold">
            <tr>
              <td colSpan={8} className="px-2 py-2">
                <Button size="sm" variant="outline" className="rounded-lg h-7" onClick={addLine} disabled={draft.lines.length >= MAX_OPENING_LINES} data-testid="button-add-line"><Plus className="w-3.5 h-3.5 mr-1" />Add row</Button>
                <span className="ml-3 text-muted-foreground font-normal">{draft.lines.length} / {MAX_OPENING_LINES} rows</span>
              </td>
              <td className="px-2 py-2 text-right tabular-nums" data-testid="text-total-debit">{fmtBHD(totals.debit)}</td>
              <td className="px-2 py-2 text-right tabular-nums" data-testid="text-total-credit">{fmtBHD(totals.credit)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="m-5 flex gap-3 rounded-xl border bg-primary/5 border-primary/20 px-4 py-3 text-sm" data-testid="text-offset-explanation">
        <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
        <p>
          {totals.net === 0
            ? "Rows are balanced against each other. Any rows you enter post to their own accounts; the equity offset absorbs only the net difference."
            : <>The rows net to a {totals.net > 0 ? "debit" : "credit"} of <strong>{fmtBHD(Math.abs(totals.net))}</strong>. On approval, one balancing {netSide} of that amount posts to <strong>{offsetAccount ? `${accountDisplayLabel(offsetAccount)}` : "the selected equity offset account"}</strong> in one journal.</>}
          {kind !== "gl" && " Vendor and customer rows post to the chosen control account, tagged to each party so they remain separately settleable."}
        </p>
      </div>
    </Card>
  );
}
