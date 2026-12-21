import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { groupReportRows } from "@/lib/account-hierarchy";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

/**
 * Statement section body grouped by the stored hierarchy:
 * group and account head subtotals with drill-down to posting accounts,
 * and a further category heading when one statement section spans several categories.
 */
export function HierarchyStatementRows({ rows, amount, format, emptyText }: {
  rows: any[];
  amount: (row: any) => number;
  format: (value: number) => string;
  emptyText: string;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  if (rows.length === 0) return <p className="px-6 py-5 text-sm text-muted-foreground">{emptyText}</p>;
  const categories = groupReportRows(rows);
  const sum = (items: any[]) => items.reduce((total, row) => total + amount(row), 0);
  return (
    <>
      {categories.map(category => (
        <div key={category.key}>
          {(category.code || categories.length > 1) && (
            <div className="flex justify-between bg-muted/30 px-6 py-2 text-xs font-bold uppercase tracking-wide text-foreground/80">
              <span>{category.code && <span className="mr-2 font-mono font-normal text-muted-foreground">{category.code}</span>}{category.name}</span>
              <span>{format(sum(category.rows))}</span>
            </div>
          )}
          {category.classifications.map(classification => {
            const open = !collapsed[classification.key];
            return (
              <div key={classification.key} className="divide-y">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setCollapsed(current => ({ ...current, [classification.key]: open }))}
                  className="flex w-full items-center justify-between bg-muted/10 px-6 py-2 text-left text-sm font-semibold hover:bg-muted/20"
                >
                  <span className="flex items-center gap-2">
                    {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    {classification.code && <span className="font-mono text-xs font-normal text-muted-foreground">{classification.code}</span>}
                    {classification.name}
                    <span className="text-xs font-normal text-muted-foreground">({classification.rows.length})</span>
                  </span>
                  <span>{format(sum(classification.rows))}</span>
                </button>
                {open && classification.heads.map(head => (
                  <Fragment key={head.key}>
                    {head.name && <button type="button" aria-expanded={!collapsed[head.key]}
                      className="flex w-full items-center justify-between py-2 pl-10 pr-6 text-left text-sm font-medium hover:bg-muted/20"
                      onClick={() => setCollapsed(current => ({ ...current, [head.key]: !current[head.key] }))}>
                      <span className="flex items-center gap-2">
                        {collapsed[head.key] ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                        <span className="font-mono text-xs text-muted-foreground">{head.code}</span>{head.name}
                      </span>
                      <span className="tabular-nums">{format(sum(head.rows))}</span>
                    </button>}
                    {!collapsed[head.key] && head.rows.map((row: any) => (
                  <div key={row.id} className="flex justify-between py-2.5 pl-16 pr-6 text-sm hover:bg-muted/20">
                    <div>
                      {row.id && !row.is_calculated ? (
                        <a
                          href={`${basePath}/finance/general-ledger?accountId=${encodeURIComponent(String(row.id))}`}
                          className="font-medium hover:text-primary hover:underline"
                        >
                          {row.name}
                        </a>
                      ) : <p className="font-medium">{row.name}</p>}
                      <p className="text-xs text-muted-foreground">
                        {row.new_code ? `${row.new_code} · old ${row.code}` : row.code}
                      </p>
                    </div>
                    <p className="font-semibold">{format(amount(row))}</p>
                  </div>
                    ))}
                  </Fragment>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
