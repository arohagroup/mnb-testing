import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote, Check, CheckCheck, CircleHelp,
  FileSpreadsheet, Landmark, LoaderCircle, LockKeyhole, Plus, RefreshCw, Search,
  ShieldCheck, Upload, X,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  getGetBankReconciliationHomeQueryKey, getGetBankReconciliationSessionQueryKey,
  getListBankAccountsQueryKey, useCompleteBankReconciliation, useCreateBankAccount,
  useCreateBankReconciliation, useCreateBankReconciliationStatementLines,
  useDeleteBankReconciliationStatementLine, useGetBankReconciliationHome,
  useGetBankReconciliationSession, useListBankAccounts, useMatchBankReconciliationLine,
  useUnmatchBankReconciliationLine, useUpdateBankReconciliationSession,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { newCodeLabel } from "@/lib/account-hierarchy";
import { LOCATION_NAMES } from "@/context/location-context";
import { SearchableSelect } from "@/components/ui/searchable-select";

const fmt = (value: unknown) => `BHD ${Number(value || 0).toLocaleString("en-BH", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const monthStart = () => `${today().slice(0, 7)}-01`;
const text = (value: unknown) => String(value ?? "");
const number = (value: unknown) => Number(value ?? 0) || 0;
const fieldClass = "h-10 w-full rounded-lg border border-[#d9ded7] bg-[#fffefa] px-3 text-sm text-[#26332e] outline-none transition focus:border-[#688b70] focus:ring-2 focus:ring-[#688b70]/15";
const labelClass = "mb-1.5 block text-[11px] font-semibold uppercase tracking-[.11em] text-[#758078]";

function ModalField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className={labelClass}>{label}</span>{children}</label>;
}

function normalizeHeader(value: unknown) {
  return text(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function importDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  const raw = text(value).trim();
  const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return `${iso[1]}-${String(Number(iso[2])).padStart(2, "0")}-${String(Number(iso[3])).padStart(2, "0")}`;
  const dayFirst = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dayFirst) return `${dayFirst[3]}-${String(Number(dayFirst[2])).padStart(2, "0")}-${String(Number(dayFirst[1])).padStart(2, "0")}`;
  return raw.slice(0, 10);
}

function importAmount(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.abs(value) : 0;
  const cleaned = text(value).replace(/,/g, "").replace(/[^\d.-]/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
}

function parseStatementFile(file: File): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read this file."));
    reader.onload = () => {
      try {
        const bytes = new Uint8Array(reader.result as ArrayBuffer);
        const workbook = XLSX.read(bytes, { type: "array", cellDates: true });
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });
        const keyFor = (row: Record<string, unknown>, choices: string[]) => {
          const keys = Object.keys(row);
          return keys.find(key => choices.includes(normalizeHeader(key)));
        };
        resolve(rows.map(row => {
          const get = (...keys: string[]) => {
            const key = keyFor(row, keys.map(normalizeHeader));
            return key ? row[key] : "";
          };
          const rawDate = get("date", "transactiondate", "valuedate");
          const date = importDate(rawDate);
          return {
            transactionNumber: text(get("transactionnumber", "transno", "trans")),
            reference: text(get("reference", "ref")),
            date,
            description: text(get("description", "details", "narrative")) || "Bank transaction",
            payee: text(get("payee", "beneficiary", "name")),
            debit: importAmount(get("debit", "debitbhd", "debitamount", "debitamountbhd", "amountdebited", "withdrawal", "withdrawals", "withdrawalamount", "localdebit")),
            credit: importAmount(get("credit", "creditbhd", "creditamount", "creditamountbhd", "amountcredited", "deposit", "deposits", "depositamount", "localcredit")),
            chequeNumber: text(get("chequenumber", "cheque", "chq")),
            chequeBank: text(get("chequebank", "bank")),
          };
        }).filter(line => line.date && (line.debit > 0 || line.credit > 0)));
      } catch {
        reject(new Error("This file could not be parsed. Use a CSV or XLSX statement with date, description, debit and credit columns."));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

export default function BankReconciliation() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const homeQuery = useGetBankReconciliationHome();
  const accountsQuery = useListBankAccounts();
  const { data: chartAccounts = [], isLoading: accountsLoading, isError: chartError, refetch: refetchChart } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.accounts.list,
  });
  const [accountId, setAccountId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const sessionQuery = useGetBankReconciliationSession(sessionId, {
    query: { enabled: Boolean(sessionId), queryKey: getGetBankReconciliationSessionQueryKey(sessionId) },
  });
  const [accountDialog, setAccountDialog] = useState(false);
  const [bankBranch, setBankBranch] = useState("");
  const [sessionDialog, setSessionDialog] = useState(false);
  const [lineDialog, setLineDialog] = useState(false);
  const [balanceEdit, setBalanceEdit] = useState(false);
  const [statementSelected, setStatementSelected] = useState("");
  const [bookSelected, setBookSelected] = useState("");
  const [bookSearch, setBookSearch] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const accountCreate = useCreateBankAccount();
  const sessionCreate = useCreateBankReconciliation();
  const lineCreate = useCreateBankReconciliationStatementLines();
  const lineDelete = useDeleteBankReconciliationStatementLine();
  const updateSession = useUpdateBankReconciliationSession();
  const matchLine = useMatchBankReconciliationLine();
  const unmatchLine = useUnmatchBankReconciliationLine();
  const completeSession = useCompleteBankReconciliation();
  const home = homeQuery.data;
  const accounts = home?.accounts ?? accountsQuery.data ?? [];
  const sessions = home?.sessions ?? [];
  const currentLedgerCode = (account: any) => newCodeLabel(
    chartAccounts.find((ledger: any) => String(ledger.id) === String(account?.ledgerAccountId)),
  );
  const activeAccountId = accountId || accounts[0]?.id || "";
  const activeAccount = accounts.find(item => item.id === activeAccountId);
  const accountSessions = sessions.filter(item => item.bankAccountId === activeAccountId);
  const activeSessionId = sessionId && accountSessions.some(item => item.id === sessionId)
    ? sessionId
    : accountSessions[0]?.id ?? "";
  const detail = activeSessionId === sessionId ? sessionQuery.data : undefined;
  const session = detail?.session as any;
  const summary = detail?.summary as any;
  const statementLines = (detail?.statementLines ?? []) as any[];
  const bookLines = (detail?.bookLines ?? []) as any[];
  const isClosed = /reconciled|completed|complete/i.test(text(session?.status));
  const bankAccountCanStart = Boolean(
    activeAccount &&
    text(activeAccount.status).toLowerCase() === "active" &&
    activeAccount.ledgerAccountId,
  );
  const refresh = async (id = activeSessionId) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetBankReconciliationHomeQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListBankAccountsQueryKey() }),
      ...(id ? [queryClient.invalidateQueries({ queryKey: getGetBankReconciliationSessionQueryKey(id) })] : []),
    ]);
  };
  const notifyError = (error: unknown) => toast({
    title: "Could not complete that action",
    description: error instanceof Error ? error.message : "Please try again.",
    variant: "destructive",
  });

  const eligiblePostingAccounts = useMemo(() => (chartAccounts as any[]).filter(item => {
    const category = text(item.type ?? item.accountType ?? item.account_type).toLowerCase();
    const status = text(item.status).toLowerCase();
    const branch = text(item.branch ?? item.branchName ?? item.branch_name);
    const group = item.isGroupAccount ?? item.is_group_account ?? item.isGroup;
    return category === "assets" && status === "active" &&
      Boolean(bankBranch) && [bankBranch, "All Branches"].includes(branch) && !group;
  }), [chartAccounts, bankBranch]);
  const selectedStatement = statementLines.find(line => line.id === statementSelected);
  const filteredBookLines = useMemo(() => {
    const search = bookSearch.trim().toLowerCase();
    return bookLines.filter(line => {
      if (line.matched || line.matchedInThisSession) return false;
      if (selectedStatement) {
        const amount = number(selectedStatement.debit) || number(selectedStatement.credit);
        const correctSide = number(selectedStatement.debit) > 0 ? number(line.credit) > 0 : number(line.debit) > 0;
        if (!correctSide || Math.abs(amount - (number(selectedStatement.debit) > 0 ? number(line.credit) : number(line.debit))) > 0.001) return false;
      }
      return !search || [line.voucher, line.reference, line.description, line.payee, line.branch]
        .some(value => text(value).toLowerCase().includes(search));
    });
  }, [bookLines, bookSearch, selectedStatement]);

  const submitAccount = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const mapping = eligiblePostingAccounts.find(item => item.id === String(form.get("ledgerAccountId")));
    if (!mapping) return;
    accountCreate.mutate({ data: {
      code: String(form.get("code")).trim(),
      name: String(form.get("name")).trim(),
      bankName: String(form.get("bankName")).trim(),
      accountNumber: String(form.get("accountNumber") || "").trim() || undefined,
      branch: bankBranch,
      ledgerAccountId: mapping.id,
    } }, {
      onSuccess: result => {
        setAccountId(result.id);
        setAccountDialog(false);
        toast({ title: "Bank account added", description: `${result.name} is mapped and ready for reconciliation.` });
        void refresh("");
      },
      onError: notifyError,
    });
  };

  const submitSession = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeAccountId) return;
    const form = new FormData(event.currentTarget);
    sessionCreate.mutate({ data: {
      bankAccountId: activeAccountId,
      periodFrom: String(form.get("periodFrom")),
      periodTo: String(form.get("periodTo")),
      statementOpeningBalance: Number(form.get("opening")),
      statementClosingBalance: Number(form.get("closing")),
    } }, {
      onSuccess: result => {
        setSessionId(result.session.id);
        setSessionDialog(false);
        setBalanceEdit(false);
        toast({ title: "Reconciliation started", description: `${result.session.no} is ready for statement matching.` });
        void refresh(result.session.id);
      },
      onError: notifyError,
    });
  };

  const submitLine = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    lineCreate.mutate({ id: activeSessionId, data: { lines: [{
      transactionNumber: text(form.get("transactionNumber")) || undefined,
      reference: text(form.get("reference")) || undefined,
      date: String(form.get("date")),
      description: String(form.get("description")).trim(),
      payee: text(form.get("payee")) || undefined,
      debit: Number(form.get("debit") || 0),
      credit: Number(form.get("credit") || 0),
      chequeNumber: text(form.get("chequeNumber")) || undefined,
      chequeBank: text(form.get("chequeBank")) || undefined,
    }] } }, {
      onSuccess: () => {
        setLineDialog(false);
        toast({ title: "Statement line added" });
        void refresh();
      },
      onError: notifyError,
    });
  };

  const importFile = async (file?: File) => {
    if (!file || !activeSessionId) return;
    try {
      const lines = await parseStatementFile(file);
      if (!lines.length) throw new Error("No usable statement rows found. Include dates and a debit or credit amount.");
      if (lines.length > 500) throw new Error("A single import can contain up to 500 rows.");
      lineCreate.mutate({ id: activeSessionId, data: { lines } }, {
        onSuccess: () => {
          toast({ title: "Statement imported", description: `${lines.length} lines added to ${session?.no ?? "this session"}.` });
          void refresh();
        },
        onError: notifyError,
      });
    } catch (error) {
      notifyError(error);
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const saveBalances = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    updateSession.mutate({ id: activeSessionId, data: {
      statementOpeningBalance: Number(form.get("opening")),
      statementClosingBalance: Number(form.get("closing")),
    } }, {
      onSuccess: () => {
        setBalanceEdit(false);
        toast({ title: "Statement balances updated" });
        void refresh();
      },
      onError: notifyError,
    });
  };

  const matchSelected = () => {
    const statement = statementLines.find(line => line.id === statementSelected);
    const book = bookLines.find(line => `${line.journalEntryId}:${line.journalLineIndex}` === bookSelected);
    if (!statement || !book || !activeSessionId) return;
    matchLine.mutate({ id: activeSessionId, data: {
      statementLineId: statement.id,
      journalEntryId: book.journalEntryId,
      journalLineIndex: Number(book.journalLineIndex),
    } }, {
      onSuccess: () => {
        setStatementSelected("");
        setBookSelected("");
        toast({ title: "Lines matched", description: "Matching verifies records only; no journal entry was created or changed." });
        void refresh();
      },
      onError: notifyError,
    });
  };

  const doUnmatch = (line: any) => {
    const matchId = line.match?.id ?? line.match?.matchId ?? line.matchId;
    if (!matchId) {
      toast({ title: "Match reference unavailable", description: "The server response does not include an unmatch identifier.", variant: "destructive" });
      return;
    }
    unmatchLine.mutate({ id: activeSessionId, matchId }, {
      onSuccess: () => { toast({ title: "Match removed" }); void refresh(); },
      onError: notifyError,
    });
  };

  const statusTone = (status: string) => /reconciled|complete/i.test(status)
    ? "border-[#b7d2bd] bg-[#eaf4ec] text-[#3d704a]"
    : "border-[#e8d6ae] bg-[#fcf3df] text-[#8b6827]";

  useEffect(() => {
    if (!accountId && accounts[0]?.id) setAccountId(accounts[0].id);
  }, [accountId, accounts]);
  useEffect(() => {
    if (!sessionId && accountSessions[0]?.id) setSessionId(accountSessions[0].id);
  }, [sessionId, accountSessions]);

  return (
    <main className="mx-auto min-h-[100dvh] max-w-[1600px] space-y-5 px-4 pb-12 pt-5 text-[#26332e] md:px-7 md:pt-7">
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#748078]">
            <span>Finance</span><span className="text-[#b5bdb6]">/</span><span>Cash controls</span>
          </div>
          <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-.045em] text-[#27362e] md:text-[36px]">Bank reconciliation</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#758078]">Tie each outlet’s statement to posted ledger activity. Matching never posts or edits journals.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="h-10 rounded-lg border-[#d9ded7] bg-[#fffefa] text-[#3c4b41]" onClick={() => { void homeQuery.refetch(); void accountsQuery.refetch(); }} data-testid="button-refresh-bank-data">
            <RefreshCw className="mr-2 h-4 w-4" /> Refresh
          </Button>
          <Button onClick={() => setAccountDialog(true)} className="h-10 rounded-lg bg-[#315d42] px-4 text-white hover:bg-[#254b34]" data-testid="button-add-bank-account">
            <Plus className="mr-2 h-4 w-4" /> Add bank account
          </Button>
        </div>
      </header>

      <section className="rounded-xl border border-[#dce2dc] bg-[#f4f6f0] p-3 shadow-[0_1px_2px_rgba(35,49,40,.03)] md:p-4" aria-label="Bank accounts">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Landmark className="h-4 w-4 text-[#57765e]" /><h2 className="text-xs font-bold uppercase tracking-[.12em] text-[#58655d]">Bank accounts</h2></div>
          <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#768178]">{accounts.length} registered</span>
        </div>
        {homeQuery.isLoading && accountsQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading bank accounts">
            {[1, 2].map(item => <div key={item} className="h-[86px] animate-pulse rounded-lg bg-[#e5eae2]" />)}
          </div>
        ) : accounts.length ? (
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {accounts.map((account, index) => (
              <button key={account.id} type="button" onClick={() => { setAccountId(account.id); setSessionId(""); setStatementSelected(""); }}
                data-testid={`button-bank-account-${account.id}`}
                className={`min-w-[235px] flex-1 rounded-lg border px-3.5 py-3 text-left transition ${account.id === activeAccountId ? "border-[#688b70] bg-white shadow-[0_2px_8px_rgba(51,77,58,.09)] ring-1 ring-[#688b70]/20" : "border-[#e1e5df] bg-[#fbfcf9] hover:border-[#b7c7b8]"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#34443a]">{account.name}</p>
                    <p className="mt-1 truncate text-[11px] text-[#78827a]">{account.bankName} <span className="px-1 text-[#c1c8c1]">/</span> {account.branch}</p>
                  </div>
                  <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${account.id === activeAccountId ? "bg-[#56815e]" : index % 2 ? "bg-[#bba767]" : "bg-[#9faea0]"}`} />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[11px]">
                  <span className="font-mono text-[#778179]">{account.accountNumberMasked || "••••••••"}</span>
                  <span className="font-semibold text-[#67746b]">{currentLedgerCode(account) ? `${currentLedgerCode(account)} · ` : ""}{account.currency}</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-[#cbd5ca] bg-[#fbfcf9] px-5 py-6 sm:flex-row sm:items-center">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#e8efe7] text-[#52735a]"><Landmark className="h-5 w-5" /></div>
            <div className="flex-1">
              <h3 className="font-semibold text-[#35443a]">Start with a mapped BHD account</h3>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-[#758078]">Add a BHD bank account and map it to an active Assets posting account for its branch or All Branches. Then create a statement period to begin matching.</p>
              {chartError && <button onClick={() => void refetchChart()} className="mt-2 text-xs font-semibold text-[#496c51] underline">Retry loading posting accounts</button>}
            </div>
            <Button onClick={() => setAccountDialog(true)} className="shrink-0 rounded-lg bg-[#315d42] text-white hover:bg-[#254b34]"><Plus className="mr-2 h-4 w-4" /> Add BHD account</Button>
          </div>
        )}
        {(homeQuery.isError || accountsQuery.isError) && <div className="mt-3 flex items-center justify-between rounded-lg border border-[#e7c8c1] bg-[#fff5f2] px-3 py-2 text-xs text-[#a44d3d]" role="alert">
          <span>Could not load the bank workspace.</span><button className="font-semibold underline" onClick={() => { void homeQuery.refetch(); void accountsQuery.refetch(); }}>Retry</button>
        </div>}
      </section>

      {activeAccount && (
        <>
          <section className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="font-display text-xl font-semibold tracking-[-.03em] text-[#34443a]">{activeAccount.name}</h2>
                <span className="rounded bg-[#e9eee7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#617268]">{activeAccount.branch}</span>
                {activeAccount.ledgerAccountName && <span className="text-xs text-[#869087]">Mapped to {currentLedgerCode(activeAccount) || "—"} · {activeAccount.ledgerAccountName}</span>}
              </div>
              <p className="mt-1 text-xs text-[#838c84]">{activeAccount.bankName} <span className="px-1">·</span> {activeAccount.accountNumberMasked || "Account number masked"} <span className="px-1">·</span> BHD only</p>
            </div>
            <Button onClick={() => setSessionDialog(true)} disabled={!bankAccountCanStart} className="h-10 rounded-lg bg-[#315d42] text-white hover:bg-[#254b34]" data-testid="button-new-reconciliation">
              <Plus className="mr-2 h-4 w-4" /> New reconciliation
            </Button>
          </section>
          {!bankAccountCanStart && <p className="rounded-lg border border-[#eadbb8] bg-[#fcf7e9] px-3.5 py-2.5 text-xs text-[#816b3f]">
            This bank account is inactive or has no active Assets mapping for its branch or All Branches. Update the account mapping before reconciling.
          </p>}

          <section className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Reconciliation sessions">
            {accountSessions.length ? accountSessions.map(item => (
              <button key={item.id} onClick={() => { setSessionId(item.id); setStatementSelected(""); setBookSelected(""); }}
                data-testid={`button-session-${item.id}`}
                className={`rounded-lg border px-3.5 py-3 text-left transition ${activeSessionId === item.id ? "border-[#688b70] bg-[#fbfdf9] shadow-[0_2px_6px_rgba(50,75,55,.06)]" : "border-[#e1e5df] bg-white hover:border-[#becbbd]"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#3e5145]">{item.no}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${statusTone(text(item.status))}`}>{item.status}</span>
                </div>
                <p className="mt-2 text-sm font-medium text-[#45534a]">{item.periodFrom} <span className="text-[#aab1aa]">—</span> {item.periodTo}</p>
                <p className="mt-0.5 text-[11px] text-[#899189]">{item.bankName} · {item.branch}</p>
              </button>
            )) : <div className="rounded-lg border border-dashed border-[#d8ded6] bg-white px-4 py-3 text-xs text-[#788279] sm:col-span-2 xl:col-span-4">
              No statement periods for this account yet. Start a reconciliation to enter opening and closing statement balances.
            </div>}
          </section>

          {activeSessionId ? (
            sessionQuery.isLoading && !detail ? (
              <div className="space-y-3" aria-label="Loading reconciliation">
                <div className="h-24 animate-pulse rounded-xl bg-[#edf0eb]" />
                <div className="h-72 animate-pulse rounded-xl bg-[#edf0eb]" />
              </div>
            ) : sessionQuery.isError ? (
              <Card className="flex items-center justify-between rounded-xl border-[#ead3cd] bg-[#fff8f5] p-5 text-sm text-[#9c4f40]" role="alert">
                <span>Could not load this reconciliation.</span><Button variant="outline" onClick={() => void sessionQuery.refetch()}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button>
              </Card>
            ) : detail && (
              <>
                <section className="rounded-xl border border-[#dce2dc] bg-white p-4 shadow-[0_1px_2px_rgba(35,49,40,.03)] md:p-5">
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#3d5144]">{session?.no}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${statusTone(text(session?.status))}`}>{session?.status}</span>
                        <span className="text-xs text-[#849087]">{session?.periodFrom} – {session?.periodTo}</span>
                      </div>
                      <div className="mt-4 flex flex-wrap items-end gap-x-7 gap-y-3">
                        {balanceEdit ? (
                          <form onSubmit={saveBalances} className="flex flex-wrap items-end gap-3">
                            <ModalField label="Statement opening">
                              <Input className="h-9 w-40 font-mono" name="opening" type="number" step="0.001" defaultValue={session?.statementOpeningBalance} required />
                            </ModalField>
                            <ModalField label="Statement closing">
                              <Input className="h-9 w-40 font-mono" name="closing" type="number" step="0.001" defaultValue={session?.statementClosingBalance} required />
                            </ModalField>
                            <Button type="submit" disabled={updateSession.isPending} className="h-9 bg-[#315d42] text-white"><Check className="mr-1.5 h-4 w-4" /> Save</Button>
                            <Button type="button" variant="ghost" onClick={() => setBalanceEdit(false)} className="h-9">Cancel</Button>
                          </form>
                        ) : (
                          <>
                            <div><p className={labelClass}>Statement opening</p><p className="font-mono text-sm font-semibold">{fmt(session?.statementOpeningBalance)}</p></div>
                            <div><p className={labelClass}>Statement closing</p><p className="font-mono text-sm font-semibold">{fmt(session?.statementClosingBalance)}</p></div>
                            {!isClosed && <button onClick={() => setBalanceEdit(true)} className="pb-0.5 text-xs font-semibold text-[#527459] underline underline-offset-2" data-testid="button-edit-statement-balances">Edit balances</button>}
                          </>
                        )}
                      </div>
                    </div>
                    <Button disabled={isClosed || !summary?.canComplete || completeSession.isPending} onClick={() => completeSession.mutate({ id: activeSessionId }, {
                      onSuccess: () => { toast({ title: "Reconciliation completed", description: "The session is closed. No journal entries were posted." }); void refresh(); },
                      onError: notifyError,
                    })} className="h-10 rounded-lg bg-[#315d42] px-4 text-white hover:bg-[#254b34]" data-testid="button-complete-reconciliation">
                      {completeSession.isPending ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <CheckCheck className="mr-2 h-4 w-4" />}
                      Complete reconciliation
                    </Button>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#e4e8e2] bg-[#e4e8e2] md:grid-cols-4 xl:grid-cols-7">
                    {[
                      ["Statement debits", fmt(summary?.statementDebit)],
                      ["Statement credits", fmt(summary?.statementCredit)],
                      ["Calculated close", fmt(summary?.calculatedStatementClosing)],
                      ["Statement variance", fmt(summary?.statementClosingDifference)],
                      ["Outstanding book net", fmt(summary?.outstandingBookNet)],
                      ["Adjusted bank", fmt(summary?.adjustedBankBalance)],
                      ["Difference", summary?.bookBalanceAvailable === false ? "Unavailable" : fmt(summary?.difference)],
                    ].map(([title, value]) => (
                      <div key={title} className="min-w-0 bg-[#fbfcf9] px-3 py-2.5">
                        <p className="truncate text-[9px] font-bold uppercase tracking-[.09em] text-[#879188]">{title}</p>
                        <p className={`mt-1 truncate font-mono text-[12px] font-semibold ${title === "Difference" && Math.abs(number(summary?.difference)) < .001 ? "text-[#4e7955]" : "text-[#37473d]"}`}>{value}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7a857c]">
                    <span>{number(summary?.matchedStatementLineCount)} of {number(summary?.statementLineCount)} statement lines matched <span className="px-1 text-[#bbc2bb]">·</span> {number(summary?.outstandingBookLineCount)} outstanding book lines</span>
                    <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-[#67836b]" /> Matching only — no journal posting</span>
                  </div>
                  {summary?.bookBalanceIssue && <p role="alert" className="mt-2 rounded-lg border border-[#eadbb8] bg-[#fcf7e9] px-3 py-2 text-[11px] leading-5 text-[#816b3f]">{summary.bookBalanceIssue}</p>}
                  {!summary?.canComplete && !isClosed && <p className="mt-2 text-[11px] text-[#917642]">Completion is available only when the server confirms this reconciliation is balanced and ready.</p>}
                </section>

                <section className="overflow-hidden rounded-xl border border-[#dce2dc] bg-white shadow-[0_2px_8px_rgba(35,49,40,.035)]">
                  <div className="flex flex-col justify-between gap-3 border-b border-[#dfe4de] bg-[#f7f8f4] px-4 py-3 md:flex-row md:items-center md:px-5">
                    <div>
                      <h3 className="text-sm font-semibold text-[#3b4b40]">Statement & posted ledger</h3>
                      <p className="mt-0.5 text-[11px] text-[#858e86]">Select one statement row, then pair it with its posted book line.</p>
                    </div>
                    {!isClosed && <div className="flex flex-wrap gap-2">
                      <Button variant="outline" onClick={() => setLineDialog(true)} className="h-9 rounded-lg border-[#d5ddd4] bg-white text-xs" data-testid="button-add-statement-line"><Plus className="mr-1.5 h-3.5 w-3.5" /> Add line</Button>
                      <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={lineCreate.isPending} className="h-9 rounded-lg border-[#d5ddd4] bg-white text-xs" data-testid="button-import-statement"><Upload className="mr-1.5 h-3.5 w-3.5" /> Import CSV / XLSX</Button>
                      <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={event => void importFile(event.target.files?.[0])} data-testid="input-statement-file" />
                    </div>}
                  </div>
                  <div className="grid xl:grid-cols-2">
                    <div className="min-w-0 border-b border-[#e0e5df] xl:border-b-0 xl:border-r">
                      <div className="flex items-center justify-between border-b border-[#e8ebe6] px-4 py-2.5">
                        <div className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-[#718270]" /><h4 className="text-xs font-bold uppercase tracking-[.1em] text-[#5b695e]">Bank statement</h4></div>
                        <span className="text-[10px] text-[#89928a]">{statementLines.length} lines · {number(summary?.unmatchedStatementLineCount)} unmatched</span>
                      </div>
                      <div className="p-2">
                        <DataTable
                          data={statementLines.map((line, index) => ({
                            ...line,
                            lineOrder: line.lineNo ?? String(index + 1).padStart(2, "0"),
                            refDisplay: line.reference || line.transactionNumber || "—",
                            descPayee: [line.description, line.payee].filter(Boolean).join(" · "),
                            debitNum: number(line.debit),
                            creditNum: number(line.credit),
                            matchStatus: line.match ? "Matched" : "Open",
                          }))}
                          columns={[
                            { field: "lineOrder", headerName: "#", maxWidth: 55, cellClass: "font-mono text-[#9ba39b]" },
                            { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 95 },
                            { field: "refDisplay", headerName: "Reference", filterable: true, minWidth: 95, cellClass: "font-mono text-[#617468]" },
                            { field: "descPayee", headerName: "Description / payee", filterable: true, minWidth: 155, flex: 1.4 },
                            { field: "debitNum", headerName: "Debit", dataType: "currency", minWidth: 105, cellClass: "text-[#a35746]", valueFormatter: ({ value }) => (Number(value) ? fmt(value) : "—") },
                            { field: "creditNum", headerName: "Credit", dataType: "currency", minWidth: 105, cellClass: "text-[#4d7955]", valueFormatter: ({ value }) => (Number(value) ? fmt(value) : "—") },
                            {
                              field: "matchStatus",
                              headerName: "Status",
                              filterable: true,
                              minWidth: 110,
                              cellRenderer: ({ data: line }: { data?: any }) =>
                                line?.match ? (
                                  <button type="button" disabled={isClosed} onClick={event => { event.stopPropagation(); doUnmatch(line); }}
                                    className="rounded-full bg-[#eaf3e9] px-2 py-0.5 text-[10px] font-semibold text-[#54775a] disabled:opacity-70"
                                    data-testid={`button-unmatch-statement-${line.id}`}>Matched · undo</button>
                                ) : (
                                  <span className="rounded-full bg-[#f4f0e5] px-2 py-0.5 text-[10px] font-semibold text-[#8b7542]">Open</span>
                                ),
                            },
                            {
                              colId: "actions",
                              headerName: "",
                              sortable: false,
                              excludeFromExport: true,
                              maxWidth: 50,
                              cellRenderer: ({ data: line }: { data?: any }) =>
                                line && !line.match && !isClosed ? (
                                  <button type="button" aria-label={`Delete statement line ${line.lineOrder}`} title="Delete unmatched line" onClick={event => {
                                    event.stopPropagation();
                                    if (window.confirm("Delete this unmatched statement line?")) lineDelete.mutate({ id: activeSessionId, lineId: line.id }, {
                                      onSuccess: () => { toast({ title: "Statement line deleted" }); void refresh(); }, onError: notifyError,
                                    });
                                  }} className="rounded p-1 text-[#98a098] hover:bg-[#fbefec] hover:text-[#a44e40]" data-testid={`button-delete-statement-line-${line.id}`}><X className="h-3.5 w-3.5" /></button>
                                ) : null,
                            },
                          ]}
                          exportFilename="bank_statement_lines"
                          emptyMessage="No statement lines yet. Add one manually or import a CSV / XLSX file."
                          ariaLabel="Bank statement lines"
                          onRowClicked={(line) => { if (!line.match && !isClosed) setStatementSelected(line.id); }}
                          getRowId={(row) => String(row.id)}
                        />
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8ebe6] px-4 py-2.5">
                        <div className="flex items-center gap-2"><Banknote className="h-4 w-4 text-[#718270]" /><h4 className="text-xs font-bold uppercase tracking-[.1em] text-[#5b695e]">Posted book lines</h4></div>
                        <div className="relative">
                          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9aa39b]" />
                          <input className="h-8 w-[185px] rounded-md border border-[#e0e5de] bg-[#fffefa] pl-8 pr-2 text-[11px] outline-none focus:border-[#77957a]" placeholder="Find voucher or reference" value={bookSearch} onChange={event => setBookSearch(event.target.value)} data-testid="input-search-book-lines" />
                        </div>
                      </div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-3 pt-2">
                        <span className="text-[10px] text-[#899189]">{selectedStatement ? `Pairing ${number(selectedStatement.debit) ? "withdrawal → book credit" : "deposit → book debit"} · same amount` : "Select a statement row to narrow eligible matches."}</span>
                        {selectedStatement && <Button onClick={matchSelected} disabled={!bookSelected || isClosed || matchLine.isPending} className="h-8 rounded-md bg-[#315d42] px-3 text-[10px] text-white hover:bg-[#254b34]" data-testid="button-match-lines">
                          {matchLine.isPending ? <LoaderCircle className="mr-1 h-3 w-3 animate-spin" /> : <Check className="mr-1 h-3 w-3" />} Match selected
                        </Button>}
                      </div>
                      <div className="p-2">
                        <DataTable
                          data={filteredBookLines.map((line, index) => ({
                            ...line,
                            rowKey: `${line.journalEntryId}:${line.journalLineIndex}`,
                            rowNum: index + 1,
                            detailsDisplay: [line.description, line.branch, line.reference || line.payee].filter(Boolean).join(" · "),
                            debitNum: number(line.debit),
                            creditNum: number(line.credit),
                            matchLabel: line.matched ? (line.matchedInThisSession ? "Matched here" : `Matched · ${line.matchedSessionNo || "another period"}`) : "Open",
                          }))}
                          columns={[
                            { field: "rowNum", headerName: "#", maxWidth: 50, cellClass: "font-mono text-[#9ba39b]" },
                            { field: "date", headerName: "Date", dataType: "date", filterable: true, minWidth: 95 },
                            { field: "voucher", headerName: "Voucher", filterable: true, minWidth: 140, cellClass: "font-mono font-semibold text-[#586a5d]" },
                            { field: "detailsDisplay", headerName: "Branch / details", filterable: true, minWidth: 160, flex: 1.4 },
                            { field: "debitNum", headerName: "Debit", dataType: "currency", minWidth: 105, cellClass: "text-[#4d7955]", valueFormatter: ({ value }) => (Number(value) ? fmt(value) : "—") },
                            { field: "creditNum", headerName: "Credit", dataType: "currency", minWidth: 105, cellClass: "text-[#a35746]", valueFormatter: ({ value }) => (Number(value) ? fmt(value) : "—") },
                            {
                              field: "matchLabel",
                              headerName: "Match",
                              filterable: true,
                              minWidth: 120,
                              cellRenderer: ({ data: line }: { data?: any }) =>
                                line?.matched ? (
                                  <button type="button" disabled={isClosed || !line.matchedInThisSession} onClick={event => { event.stopPropagation(); doUnmatch(statementLines.find(item => item.match?.journalEntryId === line.journalEntryId && Number(item.match?.journalLineIndex) === Number(line.journalLineIndex)) ?? {}); }}
                                    className="rounded-full bg-[#eaf3e9] px-2 py-0.5 text-[10px] font-semibold text-[#54775a] disabled:opacity-70" data-testid={`button-unmatch-book-${line.journalEntryId}-${line.journalLineIndex}`}>
                                    {line.matchedInThisSession ? "Matched here · undo" : `Matched · ${line.matchedSessionNo || "another period"}`}
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-[#9aa29b]">Open</span>
                                ),
                            },
                          ]}
                          exportFilename="posted_book_lines"
                          emptyMessage={selectedStatement ? "No available posted line has the required debit or credit amount." : "No outstanding posted book lines for this account and period."}
                          ariaLabel="Posted book lines"
                          onRowClicked={(line) => {
                            if (Boolean(selectedStatement) && !isClosed) {
                              setBookSelected(bookSelected === line.rowKey ? "" : line.rowKey);
                            }
                          }}
                          getRowId={(row) => String(row.rowKey)}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e9e3] bg-[#fbfcf9] px-4 py-2.5 text-[10px] text-[#7c877e]">
                    <span className="inline-flex items-center gap-1.5"><LockKeyhole className="h-3 w-3" /> Posted book lines are read-only. Reconciliation does not create or modify journal entries.</span>
                    <span>Withdrawals match book credits <span className="px-1">·</span> deposits match book debits</span>
                  </div>
                </section>
              </>
            )
          ) : <div className="rounded-xl border border-dashed border-[#d5ddd4] bg-white px-6 py-12 text-center">
            <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[#edf2eb] text-[#67806a]"><FileSpreadsheet className="h-5 w-5" /></div>
            <h3 className="font-semibold text-[#3b4b40]">No reconciliation period selected</h3>
            <p className="mx-auto mt-1 max-w-lg text-sm text-[#7b857c]">Create a period for this account, enter its statement balances, and compare statement activity with posted ledger lines.</p>
            <Button onClick={() => setSessionDialog(true)} disabled={!bankAccountCanStart} className="mt-4 rounded-lg bg-[#315d42] text-white hover:bg-[#254b34]"><Plus className="mr-2 h-4 w-4" /> Start reconciliation</Button>
          </div>}
        </>
      )}

      <div className="flex items-center justify-center gap-2 py-1 text-[10px] text-[#929a92]"><CircleHelp className="h-3.5 w-3.5" /> Reconciliation is a verification workflow; posting remains in journal entry workflows.</div>

      <Dialog open={accountDialog} onOpenChange={setAccountDialog}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-[#dce2dc] bg-[#fbfcf9] sm:max-w-[560px]">
          <DialogHeader><DialogTitle className="font-display text-xl tracking-[-.03em] text-[#34443a]">Add bank account</DialogTitle><DialogDescription>Register a BHD account and map it to the branch’s active Assets posting account.</DialogDescription></DialogHeader>
          {accountsLoading ? <div className="space-y-3 py-4"><div className="h-9 animate-pulse rounded bg-[#e9ede7]" /><div className="h-9 animate-pulse rounded bg-[#e9ede7]" /><div className="h-9 animate-pulse rounded bg-[#e9ede7]" /></div> : chartError ? <div className="rounded-lg border border-[#e7c8c1] bg-[#fff5f2] p-4 text-sm text-[#9b4e40]">Chart of Accounts could not be loaded. <button onClick={() => void refetchChart()} className="font-semibold underline">Retry</button></div> :
          <form onSubmit={submitAccount} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <ModalField label="Account code"><Input className="h-10" name="code" placeholder="BANK-HOORA-01" required minLength={2} maxLength={32} /></ModalField>
              <ModalField label="Account name"><Input className="h-10" name="name" placeholder="Hoora operating account" required maxLength={120} /></ModalField>
              <ModalField label="Bank name"><Input className="h-10" name="bankName" placeholder="Bank name" required maxLength={120} /></ModalField>
              <ModalField label="Account number · hidden"><Input className="h-10 font-mono" name="accountNumber" type="password" autoComplete="off" placeholder="Optional — only last four stored" maxLength={64} /></ModalField>
              <ModalField label="Branch"><select className={fieldClass} name="branch" value={bankBranch} onChange={event => setBankBranch(event.target.value)} required>
                <option value="" disabled>Select a branch</option>
                {LOCATION_NAMES.map(branch => <option key={branch} value={branch}>{branch}</option>)}
              </select></ModalField>
              <ModalField label="Assets posting account"><SearchableSelect
                key={bankBranch}
                defaultValue=""
                name="ledgerAccountId"
                required
                disabled={!bankBranch}
                options={eligiblePostingAccounts.map((item: any) => ({
                  value: String(item.id),
                  label: `${item.code} — ${item.name}`,
                  searchText: `${item.code} ${item.name}`,
                }))}
                placeholder="Select a posting account"
                searchPlaceholder="Search account code or name…"
                className={fieldClass}
                aria-label="Assets posting account"
              /></ModalField>
              <ModalField label="Currency"><div className={`${fieldClass} flex items-center justify-between bg-[#f1f4ef] font-medium`}><span>BHD · Bahraini dinar</span><LockKeyhole className="h-3.5 w-3.5 text-[#8b948b]" /></div></ModalField>
            </div>
            {!eligiblePostingAccounts.length && <p className="rounded-lg border border-[#eadbb8] bg-[#fcf7e9] p-3 text-xs leading-5 text-[#816b3f]">{bankBranch ? "No active Assets posting accounts are available for this branch or All Branches. Add or activate one in Chart of Accounts first." : "Select the bank account's branch to see its available posting accounts, including All Branches accounts."}</p>}
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setAccountDialog(false)}>Cancel</Button>
              <Button type="submit" disabled={accountCreate.isPending || !eligiblePostingAccounts.length} className="bg-[#315d42] text-white hover:bg-[#254b34]">{accountCreate.isPending && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />} Add account</Button>
            </DialogFooter>
          </form>}
          <p className="flex items-center gap-1.5 text-[10px] text-[#899289]"><LockKeyhole className="h-3 w-3" /> Account identifiers display masked after registration. Currency is fixed to BHD.</p>
        </DialogContent>
      </Dialog>

      <Dialog open={sessionDialog} onOpenChange={setSessionDialog}>
        <DialogContent className="rounded-2xl border-[#dce2dc] bg-[#fbfcf9] sm:max-w-[520px]">
          <DialogHeader><DialogTitle className="font-display text-xl tracking-[-.03em] text-[#34443a]">New reconciliation</DialogTitle><DialogDescription>Set the statement period and its opening and closing balances. No journal entries will be posted.</DialogDescription></DialogHeader>
          <form onSubmit={submitSession} className="space-y-4">
            <div className="rounded-lg border border-[#e0e6df] bg-white px-3.5 py-3">
              <p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#849087]">Bank account</p>
              <p className="mt-1 text-sm font-semibold text-[#405045]">{activeAccount?.name}</p>
              <p className="text-xs text-[#828c83]">{activeAccount?.bankName} · {activeAccount?.branch}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <ModalField label="Period from"><Input className="h-10" type="date" name="periodFrom" defaultValue={monthStart()} required /></ModalField>
              <ModalField label="Period to"><Input className="h-10" type="date" name="periodTo" defaultValue={today()} required /></ModalField>
              <ModalField label="Opening balance · BHD"><Input className="h-10 font-mono" type="number" name="opening" step="0.001" defaultValue="0.000" required /></ModalField>
              <ModalField label="Closing balance · BHD"><Input className="h-10 font-mono" type="number" name="closing" step="0.001" defaultValue="0.000" required /></ModalField>
            </div>
            <DialogFooter className="pt-1">
              <Button type="button" variant="outline" onClick={() => setSessionDialog(false)}>Cancel</Button>
              <Button type="submit" disabled={!activeAccountId || sessionCreate.isPending} className="bg-[#315d42] text-white hover:bg-[#254b34]">{sessionCreate.isPending && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />} Create period</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={lineDialog} onOpenChange={setLineDialog}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-[#dce2dc] bg-[#fbfcf9] sm:max-w-[620px]">
          <DialogHeader><DialogTitle className="font-display text-xl tracking-[-.03em] text-[#34443a]">Add statement line</DialogTitle><DialogDescription>Enter a single BHD statement transaction. Use debit for withdrawals or credit for deposits.</DialogDescription></DialogHeader>
          <form onSubmit={submitLine} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <ModalField label="Date"><Input className="h-10" name="date" type="date" defaultValue={today()} required /></ModalField>
              <ModalField label="Transaction number"><Input className="h-10" name="transactionNumber" maxLength={80} /></ModalField>
              <ModalField label="Reference"><Input className="h-10" name="reference" maxLength={120} /></ModalField>
              <ModalField label="Payee"><Input className="h-10" name="payee" maxLength={160} /></ModalField>
              <div className="sm:col-span-2"><ModalField label="Description"><Input className="h-10" name="description" maxLength={240} required /></ModalField></div>
              <ModalField label="Debit · withdrawal"><Input className="h-10 font-mono" name="debit" type="number" min="0" step="0.001" defaultValue="0.000" required /></ModalField>
              <ModalField label="Credit · deposit"><Input className="h-10 font-mono" name="credit" type="number" min="0" step="0.001" defaultValue="0.000" required /></ModalField>
              <ModalField label="Cheque number"><Input className="h-10" name="chequeNumber" maxLength={80} /></ModalField>
              <ModalField label="Cheque bank"><Input className="h-10" name="chequeBank" maxLength={120} /></ModalField>
            </div>
            <DialogFooter className="pt-1">
              <Button type="button" variant="outline" onClick={() => setLineDialog(false)}>Cancel</Button>
              <Button type="submit" disabled={lineCreate.isPending} className="bg-[#315d42] text-white hover:bg-[#254b34]">{lineCreate.isPending && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />} Add statement line</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
