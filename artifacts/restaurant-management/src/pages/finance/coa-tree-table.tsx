import { ChevronDown, ChevronRight, Edit2, FolderTree, History, Plus, Power, SlidersHorizontal, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AccountNode, existingCodeLabel, isGroupNode, newCodeLabel } from "@/lib/account-hierarchy";

type Props = {
  nodes: AccountNode[];
  expanded: Record<string, boolean>;
  forceExpanded: boolean;
  onToggle: (id: string, open: boolean) => void;
  typeColors: Record<string, string>;
  onOpenDetails: (account: any) => void;
  onEdit: (account: any) => void;
  onToggleStatus: (account: any) => void;
  onDeactivate: (account: any) => void;
  onAddChild: (account: any) => void;
  onHistory: (account: any) => void;
  onDimensions: (account: any) => void;
};

const LEVEL_LABEL: Record<number, string> = { 1: "Category", 2: "Classification", 3: "Posting" };

export function CoaTreeTable(props: Props) {
  const rows: Array<{ node: AccountNode; depth: number }> = [];
  const walk = (nodes: AccountNode[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth });
      const id = String(node.account.id);
      const open = props.forceExpanded || (props.expanded[id] ?? false);
      if (open && node.children.length) walk(node.children, depth + 1);
    }
  };
  walk(props.nodes, 0);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" role="treegrid" aria-label="Chart of accounts hierarchy">
        <thead className="bg-muted/40 border-b">
          <tr>
            {["Account", "Existing Code", "New Code", "Type", "Classification", "Branch", "Balance", "Status", "Actions"].map(h => (
              <th key={h} className={`px-4 py-3 font-medium text-muted-foreground whitespace-nowrap ${h === "Balance" ? "text-right" : "text-left"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.length === 0 ? (
            <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No accounts found</td></tr>
          ) : rows.map(({ node, depth }) => {
            const acc = node.account;
            const id = String(acc.id);
            const group = isGroupNode(acc);
            const level = Number(acc.hierarchy_level ?? depth + 1);
            const open = props.forceExpanded || (props.expanded[id] ?? false);
            const roleLabel = group ? (LEVEL_LABEL[level] ?? "Group") : "Posting";
            return (
              <tr
                key={id}
                role="row"
                aria-level={depth + 1}
                aria-expanded={group ? open : undefined}
                data-testid={`row-account-${id}`}
                className={level === 1 && group ? "bg-muted/30 hover:bg-muted/40" : group ? "bg-muted/10 hover:bg-muted/20" : "hover:bg-muted/20"}
              >
                <td className="px-4 py-2.5" style={{ paddingLeft: 12 + depth * 22 }}>
                  <div className="flex items-center gap-1.5">
                    {group ? (
                      <button
                        type="button"
                        aria-label={`${open ? "Collapse" : "Expand"} ${acc.name}`}
                        data-testid={`button-toggle-${id}`}
                        disabled={props.forceExpanded || node.children.length === 0}
                        onClick={() => props.onToggle(id, !open)}
                        className="flex h-6 w-6 items-center justify-center rounded hover:bg-muted disabled:opacity-40"
                      >
                        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                    ) : <span className="w-6" />}
                    {group && <FolderTree className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
                    <div className="min-w-0">
                      {group ? (
                        <span className={level === 1 ? "font-bold" : "font-semibold"}>{acc.name}</span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`View account activity and linked goods receipt notes for ${acc.name}`}
                          data-testid={`button-account-details-${id}`}
                          onClick={() => props.onOpenDetails(acc)}
                          className="text-left font-medium hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
                        >
                          {acc.name}
                        </button>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {roleLabel} · Level {level}
                        {group && ` · ${node.postingCount} account${node.postingCount === 1 ? "" : "s"}`}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{existingCodeLabel(acc) || "—"}</td>
                <td className={`px-4 py-2.5 font-mono text-xs ${group ? "text-muted-foreground" : "font-semibold text-primary"}`}>{newCodeLabel(acc) || "—"}</td>
                <td className="px-4 py-2.5">
                  <Badge variant="outline" className={`text-xs ${props.typeColors[acc.type] || ""}`}>{acc.type}</Badge>
                </td>
                <td className="px-4 py-2.5 text-xs">{level === 1 && group ? "—" : acc.classification || "Needs classification review"}</td>
                <td className="px-4 py-2.5 text-xs">{acc.branch}</td>
                <td className={`px-4 py-2.5 text-right whitespace-nowrap ${group ? "font-bold" : "font-semibold"}`}>BHD {Number(acc.balance).toFixed(3)}</td>
                <td className="px-4 py-2.5">
                  <Badge variant="outline" className={`text-xs ${acc.status === "Active" ? "bg-emerald-100 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
                    {acc.status}
                  </Badge>
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex gap-1">
                    {group && level < 3 && (
                      <Button size="icon" variant="ghost" title={level === 1 ? "Add classification" : "Add posting account"} aria-label={`Add account under ${acc.name}`} onClick={() => props.onAddChild(acc)} className="h-7 w-7"><Plus className="w-3.5 h-3.5" /></Button>
                    )}
                    <Button size="icon" variant="ghost" title="Edit or move" aria-label={`Edit ${acc.name}`} onClick={() => props.onEdit(acc)} className="h-7 w-7"><Edit2 className="w-3.5 h-3.5" /></Button>
                    {!group && (
                      <Button size="icon" variant="ghost" title="Financial dimensions" aria-label={`Financial dimensions for ${acc.name}`} onClick={() => props.onDimensions(acc)} className="h-7 w-7"><SlidersHorizontal className="w-3.5 h-3.5" /></Button>
                    )}
                    <Button size="icon" variant="ghost" title="Change history" aria-label={`Change history for ${acc.name}`} onClick={() => props.onHistory(acc)} className="h-7 w-7"><History className="w-3.5 h-3.5" /></Button>
                    <Button size="icon" variant="ghost" title={acc.status === "Active" ? "Deactivate" : "Activate"} aria-label={`${acc.status === "Active" ? "Deactivate" : "Activate"} ${acc.name}`} onClick={() => props.onToggleStatus(acc)} className="h-7 w-7">
                      <Power className="w-3.5 h-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" title="Delete (deactivates and keeps history)" aria-label={`Delete ${acc.name}`} onClick={() => props.onDeactivate(acc)} className="h-7 w-7 text-destructive hover:text-destructive"><Trash2 className="w-3.5 h-3.5" /></Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
