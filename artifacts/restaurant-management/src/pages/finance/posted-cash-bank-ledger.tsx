import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { accountDisplayLabel, accountPaths, isGroupNode } from "@/lib/account-hierarchy";

const money = (value: unknown) => `BHD ${Number(value ?? 0).toFixed(3)}`;
const FlexibleDataTable: any = DataTable;

/** Book entries come from the same posted journals as Trial Balance, not bank statements. */
export function PostedCashBankLedger() {
  const [selected, setSelected] = useState("");
  const ledger = useQuery({
    queryKey: ["general-ledger"], queryFn: () => api.finance.generalLedger(), refetchInterval: 30000,
  });
  const mappings = useQuery({
    queryKey: ["finance-account-mappings"], queryFn: api.finance.accountMappings, refetchInterval: 30000,
  });
  const ids = new Set<string>();
  const cashIds = new Set<string>();
  const include = (mapping: any) => {
    const cash = [mapping?.cashOnHand, mapping?.pettyCash, ...Object.values(mapping?.bankAccounts ?? {})].flat();
    for (const id of cash) if (typeof id === "string" && id) cashIds.add(id);
    for (const id of [...cash, ...Object.values(mapping?.paymentMethodAccounts ?? {})]) {
      if (typeof id === "string" && id) ids.add(id);
    }
  };
  include(mappings.data);
  Object.values((mappings.data as any)?.branchMappings ?? {}).forEach(include);
  const chart = (ledger.data as any)?.accounts ?? [];
  const paths = accountPaths(chart);
  const accounts = chart.filter((a: any) => ids.has(String(a.id)) && !isGroupNode(a) &&
    Number(a.hierarchyLevel ?? a.hierarchy_level ?? 4) === 4);
  const active = accounts.find((a: any) => a.id === selected) ?? accounts[0];
  const lines = ((ledger.data as any)?.lines ?? []).filter((line: any) =>
    String(line.accountId ?? line.account_id) === active?.id);
  const isCash = active?.type === "Assets" && cashIds.has(String(active.id));
  const movement = (side: "debit" | "credit") => lines.reduce((total: number, line: any) => total + Number(line[side] ?? 0), 0);
  if (ledger.isLoading || mappings.isLoading) return <p className="p-6">Loading posted cash and payment ledger…</p>;
  if (ledger.isError || mappings.isError) return <p role="alert" className="p-6 text-destructive">
    Unable to load the posted ledger or account mappings. No balances have been substituted.
  </p>;
  return <section className="p-4 md:p-8 max-w-[1400px] mx-auto space-y-4">
    <div>
      <h1 className="text-3xl font-bold">Cash &amp; Bank Ledger</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Posted cash and payment-account entries, including POS receipts. These are the same book balances used in Trial Balance.
        Card clearing, corporate, and voucher accounts follow your selected mappings; they are not all cash available in the bank.
      </p>
    </div>
    {!accounts.length ? <Card className="p-6">No payment accounts are configured. Set the branch mappings in Chart of Accounts.</Card> : <>
      <label className="block text-sm font-medium">Posted payment account
        <SearchableSelect
          className="mt-2 h-11 rounded-xl px-3"
          value={active?.id ?? ""}
          onValueChange={setSelected}
          options={accounts.map((a: any) => ({
            value: String(a.id),
            label: `${accountDisplayLabel(a)}`,
            description: paths.get(String(a.id)),
            searchText: `${a.new_code ?? a.newCode ?? ""} ${a.name}`,
          }))}
          placeholder="Select payment account"
          searchPlaceholder="Search account code or name…"
          aria-label="Posted payment account"
        />
      </label>
      <Card className="p-4">
        <p className="text-sm text-muted-foreground">Book balance — debit positive / credit negative</p>
        {isCash ? <p className="text-sm tabular-nums">Posted inflows {money(movement("debit"))} · Outflows {money(movement("credit"))} · Net movement {money(movement("debit") - movement("credit"))}</p>
          : <p className="text-xs text-muted-foreground">Not classified as cash or bank by the cash and bank account mappings.</p>}
        <p className="text-xl font-bold">{money(active?.closingBalance ?? active?.closing_balance)}</p>
      </Card>
      <Card className="p-4">
        <FlexibleDataTable
          data={lines.map((line: any) => ({ ...line, account: accountDisplayLabel(active), path: paths.get(String(active.id)) }))}
          columns={[
            { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 110 },
            { field: "voucher", headerName: "Journal", filterable: true, minWidth: 140, cellClass: "font-mono text-xs text-primary" },
            { colId: "referenceNo", headerName: "Source reference", filterable: true, minWidth: 130, valueGetter: ({ data }: any) => data?.referenceNo ?? data?.reference_no ?? "" },
            { field: "account", headerName: "Account", minWidth: 170 },
            { field: "path", tooltipField: "path", headerName: "Class / Group / Head", minWidth: 190, hide: true },
            { field: "branch", headerName: "Branch", filterable: true, minWidth: 115 },
            { field: "description", headerName: "Description", filterable: true, minWidth: 180, flex: 1.5 },
            { field: "debit", headerName: "Debit", dataType: "currency", filterable: true, minWidth: 115 },
            { field: "credit", headerName: "Credit", dataType: "currency", filterable: true, minWidth: 115 },
            { field: "balance", headerName: "Running balance", dataType: "currency", minWidth: 130, cellClass: "font-semibold" },
          ]}
          gridId="finance.posted-cash-bank-ledger"
          exportFilename={`posted_cash_bank_ledger_${active?.new_code ?? active?.name ?? "account"}`}
          emptyMessage="No posted entries for this account."
          ariaLabel="Posted cash and bank ledger"
          getRowId={(row: any) => String(row.id)}
        />
      </Card>
    </>}
  </section>;
}
