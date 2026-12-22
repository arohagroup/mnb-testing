import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { AlertTriangle } from 'lucide-react';
import { api } from '@/lib/api';
import { businessDay, cashDay, cashMapping } from '@/lib/cash-book';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useStaffAuth } from '@/context/auth-context';
import { CashHandover } from '@/components/finance/cash-handover';

const money = (n: number) => `BHD ${n.toFixed(3)}`;

function useCashBook() {
  const locations = useQuery({queryKey:['branches'], queryFn:api.config.branches});
  const mappings = useQuery({queryKey:['finance-account-mappings'],queryFn:api.finance.accountMappings,refetchInterval:60000});
  const ledger = useQuery({queryKey:['general-ledger'],queryFn:()=>api.finance.generalLedger(),refetchInterval:60000});
  const queries = [locations, mappings, ledger];
  const error = queries.some(q=>q.isError) ? 'Cash data unavailable. Check the ledger and branch mappings.' :
    queries.some(q=>q.isLoading) ? 'Loading branch cash…' : !ledger.data?.lines || !mappings.data ? 'Cash data unavailable.' : '';
  return { branches: locations.data ?? [], config:mappings.data, lines:ledger.data?.lines ?? [], accounts:ledger.data?.accounts ?? [], error };
}

export function CashAlerts({scope}: {scope?: string[]}) {
  const { branches, config, lines, accounts, error } = useCashBook();
  if (error) return <p role="status" className="text-sm text-muted-foreground">{error}</p>;
  const alerts: string[] = [];
  const day = businessDay();
  for (const branch of branches.filter(b=>!scope || scope.includes(b))) {
    const map = cashMapping(config, branch);
    for (const [name, id] of [['Cash',map.cashOnHand],['Petty cash',map.pettyCash]] as const) {
      if (!id && name==='Petty cash') continue;
      if (!id || !accounts.some((a:any)=>a.id===id && a.status==='Active' && a.type==='Assets')) {
        alerts.push(`${branch} · ${name} mapping unavailable`); continue;
      }
      const balance = cashDay(lines,branch,id,day).closing;
      if (balance < 0) alerts.push(`${branch} · ${name} ${money(balance)}`);
    }
  }
  if (!alerts.length) return null;
  return <Card className="border-amber-300 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle size={16}/>Balances to review</h3>
    <ul className="my-2 flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">{alerts.map(a=><li key={a}>{a}</li>)}</ul>
    <Link href="/finance/cash-bank-ledger" className="text-sm font-medium underline">Review branch cash</Link>
  </Card>;
}

export function CashReconciliation() {
  const {staff, canPath} = useStaffAuth();
  const {branches, config, lines, accounts, error} = useCashBook();
  const [selected,setSelected] = useState('');
  const [date,setDate] = useState(businessDay);
  const [count,setCount] = useState('');
  const [source,setSource] = useState('');
  const allowed = branches.filter(b=>staff?.role==='Super Admin'||staff?.branch==='All Branches'||staff?.branch===b||staff?.outlets?.includes(b));
  const branch = allowed.includes(selected) ? selected : allowed[0] ?? '';
  const canReadCounts = canPath('/finance/cash-closing');
  const counts = useQuery({queryKey:['cash-closings'],queryFn:api.cashClosings.list,enabled:canReadCounts,refetchInterval:60000});
  const matches = (counts.data ?? []).filter((c:any)=>String(c.date).slice(0,10)===date && c.branch===branch);
  const accountId = cashMapping(config,branch).cashOnHand;
  const cash = accounts.find((a:any)=>a.id===accountId && a.type==='Assets' && a.status==='Active');
  const book = accountId && date && cash ? cashDay(lines,branch,accountId,date) : null;
  const reset = () => {setCount('');setSource('');};
  const saved = matches.find(c=>c.id===source);
  const physical = source ? saved?.closingCash ?? saved?.closing_cash : count;
  const valid = physical != null && /^\d+(\.\d{1,3})?$/.test(String(physical));
  if (error) return <p role="status">{error}</p>;
  return <Card className="mx-4 space-y-4 rounded-2xl p-4 md:mx-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Branch cash reconciliation</h2><p className="text-xs text-muted-foreground">Posted cash in hand · BHD · excludes bank and petty cash</p></div>
      <div className={`grid w-full min-w-0 items-center gap-2 sm:w-auto ${canPath('/finance/journal-entries') ? 'grid-cols-[auto_minmax(0,1fr)_minmax(0,9rem)]' : 'grid-cols-[minmax(0,1fr)_minmax(0,9rem)]'}`}>
        {canPath('/finance/journal-entries') && <CashHandover accounts={accounts} branches={allowed}/>}
        <select aria-label="Reconciliation branch" className="h-9 w-full min-w-0 rounded-xl border bg-background px-3 text-sm" value={branch} onChange={e=>{setSelected(e.target.value);reset();}}>{allowed.map(b=><option key={b}>{b}</option>)}</select>
        <Input aria-label="Reconciliation date" className="h-9 w-full min-w-0" type="date" value={date} onChange={e=>{setDate(e.target.value);reset();}}/>
      </div>
    </div>
    {!book || !branch ? <p role="alert">Choose an outlet and date with an active cash mapping.</p> : <>
      <dl className="grid grid-cols-2 gap-4 rounded-xl bg-muted/50 p-3 sm:grid-cols-3 xl:grid-cols-6">
        {Object.entries({'Opening':book.opening,'Receipts / funding':book.receipts,'Payments':book.payments,'Bank deposits':book.deposits,'Owner handovers':book.handovers,'Book closing':book.closing}).map(([k,v])=><div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className={`font-semibold tabular-nums ${v<0?'text-destructive':''}`}>{v.toFixed(3)}</dd></div>)}
      </dl>
      {book.closing<0 && <p className="text-sm text-destructive">Negative cash. Review vouchers and funding before making further payments.</p>}
      <div className="flex flex-wrap items-end gap-3 text-sm">
        {canReadCounts && (
          <label className="block w-full max-w-sm space-y-1 font-medium text-foreground">
            <span>Count source</span>
            <Select
              value={source || "__manual__"}
              onValueChange={value=>{setSource(value === "__manual__" ? '' : value);setCount('');}}
            >
              <SelectTrigger
                aria-label="Count source"
                className="h-10 w-full min-w-[220px] rounded-xl border-input bg-background px-3 text-sm font-normal shadow-sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="__manual__">Compare manually</SelectItem>
                {matches.map(c=><SelectItem key={c.id} value={c.id}>{c.no} · {c.shift}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
        )}
        <label>Physical cash<Input className="mt-1 w-40" type="number" min="0" step="0.001" placeholder="Counted BHD" readOnly={!!source} value={physical ?? ''} onChange={e=>setCount(e.target.value)}/></label>
        <output className="py-2 font-medium tabular-nums">{valid ? `Count − book: ${money((Math.round(Number(physical)*1000)-Math.round(book.closing*1000))/1000)}` : 'Enter a non-negative cash count to compare.'}</output>
      </div>
      {canReadCounts && counts.isError && <p role="alert">Saved closings unavailable.</p>}
      <p className="text-xs text-muted-foreground">Compare the final outlet count, not a partial till or shift. This comparison does not save or post an adjustment. {canReadCounts && <Link className="underline" href="/finance/cash-closing">Daily Cash Closing</Link>}</p>
      <details className="text-sm"><summary className="cursor-pointer font-medium">Posted movements ({book.movements.length})</summary>{book.movements.map((row,i)=><div className="flex justify-between gap-4 border-b py-2" key={i}><span>{row.voucher} · {row.kind}</span><span className="tabular-nums">{money(row.amount)}</span></div>)}</details>
    </>}
  </Card>;
}
