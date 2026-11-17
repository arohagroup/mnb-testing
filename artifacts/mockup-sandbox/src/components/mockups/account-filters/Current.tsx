import { useState } from "react";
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

export function Current() {
  const [filterType, setFilterType] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [typeCardFilter, setTypeCardFilter] = useState("");
  const filtered = accounts.filter(account =>
    (!filterType || account.type === filterType) &&
    (!filterStatus || account.status === filterStatus) &&
    (!typeCardFilter || account.type === typeCardFilter)
  );

  return (
    <main className="account-filters-preview min-h-[300px] bg-background p-6 text-foreground">
      <h1 className="text-xl font-bold tracking-tight">Chart of Accounts</h1>
      <p className="mt-1 text-sm text-muted-foreground">Account hierarchy and balance management</p>
      <div className="mt-7 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by account type"
          className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          value={filterType}
          onChange={event => setFilterType(event.target.value)}
        >
          <option value="">All Types</option>
          {accountTypes.map(type => <option key={type}>{type}</option>)}
        </select>
        <select
          aria-label="Filter by status"
          className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          value={filterStatus}
          onChange={event => setFilterStatus(event.target.value)}
        >
          <option value="">All Statuses</option>
          <option>Active</option>
          <option>Inactive</option>
        </select>
        {(filterType || filterStatus || typeCardFilter) && (
          <button
            type="button"
            className="text-sm text-muted-foreground underline"
            onClick={() => {
              setFilterType("");
              setFilterStatus("");
              setTypeCardFilter("");
            }}
          >
            Clear
          </button>
        )}
        <span className="ml-auto text-sm text-muted-foreground">
          {filtered.length} account{filtered.length !== 1 ? "s" : ""}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Select an account name to see its posted balance history and linked GRNs.
      </p>
    </main>
  );
}
