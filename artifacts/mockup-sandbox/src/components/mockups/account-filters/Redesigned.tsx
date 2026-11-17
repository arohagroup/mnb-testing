import { useState } from "react";
import { CircleHelp, ListFilter, RotateCcw } from "lucide-react";
import "./_group.css";

const accountTypes = [
  "Assets",
  "Liabilities",
  "Equity",
  "Revenue",
  "Cost of Goods Sold",
  "Expenses",
  "Other Income",
  "Other Expenses",
];
const accounts = [
  { type: "Assets", status: "Active" },
  { type: "Assets", status: "Active" },
  { type: "Assets", status: "Inactive" },
  { type: "Liabilities", status: "Active" },
  { type: "Liabilities", status: "Active" },
  { type: "Equity", status: "Active" },
  { type: "Revenue", status: "Active" },
  { type: "Revenue", status: "Inactive" },
  { type: "Cost of Goods Sold", status: "Active" },
  { type: "Expenses", status: "Active" },
  { type: "Expenses", status: "Active" },
  { type: "Expenses", status: "Inactive" },
  { type: "Other Income", status: "Active" },
  { type: "Other Expenses", status: "Active" },
];

export function Redesigned() {
  const [filterType, setFilterType] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [typeCardFilter, setTypeCardFilter] = useState("");
  const filtered = accounts.filter(account =>
    (!filterType || account.type === filterType) &&
    (!filterStatus || account.status === filterStatus) &&
    (!typeCardFilter || account.type === typeCardFilter)
  );
  const hasFilters = Boolean(filterType || filterStatus || typeCardFilter);
  const clearFilters = () => {
    setFilterType("");
    setFilterStatus("");
    setTypeCardFilter("");
  };

  return (
    <main className="account-filters-preview min-h-[300px] bg-background p-6 text-foreground">
      <h1 className="text-xl font-bold tracking-tight">Chart of Accounts</h1>
      <p className="mt-1 text-sm text-muted-foreground">Account hierarchy and balance management</p>

      <section aria-label="Account filters" className="mt-6 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="flex items-center gap-2 lg:mr-1 lg:pb-1">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ListFilter className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold">Filter accounts</p>
              <p className="text-xs text-muted-foreground">Narrow the account list</p>
            </div>
          </div>

          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Account type
              <select
                aria-label="Filter by account type"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                value={filterType}
                onChange={event => setFilterType(event.target.value)}
              >
                <option value="">All types</option>
                {accountTypes.map(type => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Status
              <select
                aria-label="Filter by status"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                value={filterStatus}
                onChange={event => setFilterStatus(event.target.value)}
              >
                <option value="">All statuses</option>
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 lg:pb-0.5">
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Clear filters
              </button>
            ) : <span />}
            <span className="whitespace-nowrap rounded-full bg-muted px-3 py-1.5 text-xs font-semibold text-foreground">
              {filtered.length} account{filtered.length !== 1 ? "s" : ""}
            </span>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 border-t border-border/70 pt-3 text-xs leading-5 text-muted-foreground">
          <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p>Select an account name to view its posted balance history and linked GRNs.</p>
        </div>
      </section>
    </main>
  );
}
