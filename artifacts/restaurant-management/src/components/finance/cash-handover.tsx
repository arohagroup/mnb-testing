import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { api } from '@/lib/api';
import { accountDisplayLabel, ledgerOptions } from '@/lib/account-hierarchy';
import { businessDay, cashMapping } from '@/lib/cash-book';

export function CashHandover({accounts,branches}:{accounts:any[];branches:string[]}) {
  const [open,setOpen]=useState(false);
  const [branch,setBranch]=useState('');
  const [kind,setKind]=useState('BANK');
  const [target,setTarget]=useState('');
  const [reference,setReference]=useState('');
  const [amount,setAmount]=useState('');
  const [date,setDate]=useState(businessDay);
  const qc=useQueryClient();
  const {toast}=useToast();
  const mappings=useQuery({queryKey:['finance-account-mappings'],queryFn:api.finance.accountMappings,enabled:open});
  const banks=useQuery({queryKey:['bank-accounts'],queryFn:api.finance.bankAccounts,enabled:open && kind==='BANK'});
  const mapping=cashMapping(mappings.data,branch);
  const options=ledgerOptions(accounts,branch);
  const source=accounts.find(a=>a.id===mapping.cashOnHand && a.type==='Assets' && options.some(o=>o.value===a.id));
  const linked=(banks.data??[]).filter(b=>b.status==='Active' && b.currency==='BHD' && [branch,'All Branches'].includes(b.branch)).map(b=>mapping.bankAccounts[b.id]);
  const destinations=options.filter(o=>{
    const type=accounts.find(a=>a.id===o.value)?.type;
    return o.value!==source?.id && (kind==='BANK' ? type==='Assets' && linked.filter(id=>id===o.value).length===1 : type==='Equity');
  });
  const label=kind==='BANK'?'Bank deposit':'Owner handover';
  const ready=source && branches.includes(branch) && destinations.some(o=>o.value===target) && reference.trim() && date && /^\d+(\.\d{1,3})?$/.test(amount) && Number(amount)>0 && !mappings.isError && !(kind==='BANK' && banks.isError);
  const save=useMutation({
    mutationFn:()=>api.journalEntries.create({date,branch,voucherType:'JV',referenceNo:`CASH-${kind}:${reference.trim()}`,description:`${label} · ${reference.trim()}`,
      lines:[{accountId:target,branch,debit:Number(amount),credit:0},{accountId:source.id,branch,debit:0,credit:Number(amount)}]}),
    onSuccess:(entry)=>{qc.invalidateQueries({queryKey:['journal-entries']});qc.invalidateQueries({queryKey:['journal-register']});setOpen(false);toast({title:`${entry.no} saved as draft`,description:'Submit the journal for approval. Cash changes only on posting.'});},
  });
  return <Dialog open={open} onOpenChange={v=>{if(!save.isPending)setOpen(v);}}>
    <Button variant="outline" className="h-9 whitespace-nowrap px-3" onClick={()=>{save.reset();setBranch('');setTarget('');setAmount('');setReference('');setDate(businessDay());setKind('BANK');setOpen(true);}}>Cash handover</Button>
    <DialogContent><DialogHeader><DialogTitle>Cash handover</DialogTitle><DialogDescription>Move branch cash to a bank or an owner account. This is not an expense.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label>Branch<select className="block h-9 w-full rounded-xl border bg-background px-2" value={branch} onChange={e=>{setBranch(e.target.value);setTarget('');}}><option value="">Choose outlet</option>{branches.map(b=><option key={b}>{b}</option>)}</select></label>
        <label>Date<Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label>Transfer type<select className="block h-9 w-full rounded-xl border bg-background px-2" value={kind} onChange={e=>{setKind(e.target.value);setTarget('');}}><option value="BANK">Bank deposit</option><option value="OWNER">Owner handover</option></select></label>
        <label>Amount (BHD)<Input type="number" min="0.001" step="0.001" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <div className="col-span-2">Debit destination<SearchableSelect aria-label="Debit destination" options={destinations} value={target} onValueChange={setTarget} placeholder={kind==='BANK'?'Select mapped bank account':'Select owner equity account'}/></div>
        <label className="col-span-2">Deposit slip or signed handover reference<Input maxLength={80} value={reference} onChange={e=>setReference(e.target.value)}/></label>
      </div>
      {branch && <p className="text-sm">Credit: {source?accountDisplayLabel(source):'Active branch cash mapping required.'}</p>}
      {branch && !destinations.length && !banks.isFetching && <p role="alert" className="text-sm text-destructive">No eligible destination. Check the branch accounts and mappings.</p>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
      <DialogFooter><Button variant="outline" disabled={save.isPending} onClick={()=>setOpen(false)}>Cancel</Button><Button disabled={!ready || save.isPending} onClick={()=>save.mutate()}>Save as draft</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
