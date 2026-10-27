import assert from "node:assert/strict";
import { money } from "./context.mjs";
export async function validate(client, ctx) {
  const checks = {};
  const check = (label, condition, detail) => {
    assert(condition, `${label} failed${detail ? `: ${JSON.stringify(detail)}` : ""}`);
    checks[label] = "PASS";
  };
  const accounts = (await client.query("SELECT * FROM accounts")).rows;
  const journals = (await client.query("SELECT * FROM journal_entries ORDER BY date,no")).rows;
  const events = (await client.query("SELECT * FROM finance_posting_events")).rows;
  const byAccount = new Map(accounts.map(a => [a.id, a]));
  const movement = new Map();
  const pnlRows = [];
  let debits = 0, credits = 0;
  for (const journal of journals) {
    const lines = journal.lines;
    check("Journal register: every journal is posted and balanced",
      journal.status === "Posted" && Array.isArray(lines) && lines.length >= 2 &&
      money(lines.reduce((n, l) => n + Number(l.debit), 0)) === money(lines.reduce((n, l) => n + Number(l.credit), 0)), journal.no);
    for (const line of lines) {
      const debit = Number(line.debit), credit = Number(line.credit), account = byAccount.get(line.accountId);
      check("GL: valid accounts, branch attribution and nonnegative one-sided lines",
        account && account.branch === journal.branch && Number.isFinite(debit) && Number.isFinite(credit) &&
        debit >= 0 && credit >= 0 && (debit > 0) !== (credit > 0), journal.no);
      movement.set(line.accountId, money((movement.get(line.accountId) ?? 0) + debit - credit));
      debits = money(debits + debit); credits = money(credits + credit);
      if (["Revenue", "Cost of Goods Sold", "Expenses", "Other Income", "Other Expenses"].includes(account.type)) {
        pnlRows.push({ date: journal.date, branch: journal.branch, type: account.type, movement: debit - credit });
      }
    }
  }
  check("Trial Balance: total debits equal credits", debits === credits, { debits, credits });
  for (const account of accounts) {
    const signed = Number(account.balance) * (["Assets", "Cost of Goods Sold", "Expenses", "Other Expenses"].includes(account.type) ? 1 : -1);
    check("GL and Trial Balance: stored balances equal posted movements",
      Math.abs(signed - (movement.get(account.id) ?? 0)) < .0005, account.code);
  }
  const postedIds = new Set(journals.map(j => j.id));
  check("Finance posting queue: no unresolved events", events.every(e => e.status === "Posted" && postedIds.has(e.journal_id)));
  check("No duplicate accounting postings", new Set(events.map(e => `${e.source_type}:${e.source_id}:${e.event_type}`)).size === events.length &&
    new Set(events.map(e => e.journal_id)).size === journals.length && events.length === journals.length);
  const sourceTables = {
    bank_account: "bank_accounts", stock_adjustment: "stock_adjustments", goods_receiving: "goods_receiving",
    purchase_entry: "purchase_entries", vendor_payment: "vendor_payments", stock_transfer: "stock_transfers",
    pos_order: "orders", pos_order_cost: "orders", invoice: "back_office_invoices", invoice_receipt: null,
    invoice_dispatch: "invoice_dispatches", wastage: "wastage", expense: "expenses",
    petty_cash: "petty_cash_vouchers", payroll: "payroll_entries", sales_return: "sales_returns",
    sales_return_refund: "sales_return_refunds",
  };
  for (const [type, table] of Object.entries(sourceTables)) {
    if (!table) continue;
    const ids = new Set((await client.query(`SELECT id::text AS id FROM "${table}"`)).rows.map(r => r.id));
    check(`Source linkage: ${type}`, events.filter(e => e.source_type === type).every(e => ids.has(String(e.source_id))));
  }
  check("All accounting source types are explicitly supported", events.every(e => Object.hasOwn(sourceTables, e.source_type)));
  const items = (await client.query("SELECT * FROM inventory_items")).rows;
  const movements = (await client.query("SELECT * FROM inventory_transactions")).rows;
  check("Inventory Ledger: all movements posted with original cost",
    movements.every(m => m.status === "Posted" && m.inventory_item_id && m.unit_cost !== null && Number(m.unit_cost) > 0));
  const itemValues = new Map(), itemQty = new Map();
  for (const row of movements) {
    itemValues.set(row.inventory_item_id, money((itemValues.get(row.inventory_item_id) ?? 0) + Number(row.quantity) * Number(row.unit_cost)));
    itemQty.set(row.inventory_item_id, money((itemQty.get(row.inventory_item_id) ?? 0) + Number(row.quantity)));
  }
  const stockByBranch = {};
  for (const item of items) {
    const qty = Number(item.current_stock), value = money(qty * Number(item.unit_cost));
    check("Inventory Ledger: quantities reconcile without negative stock",
      qty >= 0 && money(qty) === (itemQty.get(item.id) ?? 0), { item: item.id, qty, movementQty: itemQty.get(item.id) });
    check("Stock valuation: original movement values equal current stock cost",
      Math.abs(value - (itemValues.get(item.id) ?? 0)) < .0011, { item: item.id, value, movementValue: itemValues.get(item.id) });
    stockByBranch[item.location] = money((stockByBranch[item.location] ?? 0) + value);
  }
  const inventoryReconciliation = [];
  for (const branch of ctx.branches) {
    const map = ctx.maps[branch.id];
    const ledgerValue = Number(byAccount.get(map.inventoryAsset).balance), stockValue = stockByBranch[branch.name] ?? 0;
    check("Inventory control: every branch reconciles to GL", Math.abs(ledgerValue - stockValue) < .0011,
      { branch: branch.name, ledgerValue, stockValue });
    inventoryReconciliation.push({ branch: branch.name, stockValue, ledgerValue, difference: money(stockValue - ledgerValue) });
    check("GRNI: matched receipts fully cleared", Math.abs(Number(byAccount.get(map.grniClearing).balance)) < .0005, branch.name);
    check("Interbranch settlements: no unexplained transfer balances",
      Math.abs(Number(byAccount.get(map.interbranchPayable).balance)) < .0005 &&
      Math.abs(Number(byAccount.get(map.interbranchReceivable).balance)) < .0005, branch.name);
  }
  const transfers = (await client.query("SELECT * FROM stock_transfers")).rows;
  for (const transfer of transfers) {
    const dispatch = events.find(e => e.source_type === "stock_transfer" && e.source_id === String(transfer.id) && e.event_type === "dispatched");
    const receipt = events.find(e => e.source_type === "stock_transfer" && e.source_id === String(transfer.id) && e.event_type === "received");
    check("Stock transfers: paired source-linked dispatch and receipt", transfer.status === "Received" && dispatch && receipt, transfer.no);
  }
  const invoices = (await client.query("SELECT * FROM back_office_invoices")).rows;
  let arDocuments = 0;
  for (const invoice of invoices) {
    const receipts = events.filter(e => e.source_type === "invoice_receipt" && e.source_payload.invoiceId === invoice.id);
    const paid = money(receipts.reduce((n, e) => n + Number(e.source_payload.amount), 0));
    check("Customer subledger: invoice totals less allocated payments equal amount due",
      money(Number(invoice.total) - paid) === Number(invoice.amount_due), invoice.no);
    check("Invoice receipts: real invoice references", receipts.every(e => e.source_payload.sourceType === "back_office"));
    arDocuments = money(arDocuments + Number(invoice.amount_due));
  }
  const arLedger = money(ctx.branches.reduce((n, b) => n + Number(byAccount.get(ctx.maps[b.id].accountsReceivable).balance), 0));
  check("Accounts Receivable Ageing reconciles with GL", arDocuments === arLedger, { arDocuments, arLedger });
  const payables = await ctx.engine.supplierPayableReport(client, () => true, true);
  check("Accounts Payable Ageing reconciles with GL", payables.reconciliation.reconciled, payables.reconciliation);
  const banks = (await client.query("SELECT * FROM bank_accounts")).rows;
  const bankRows = (await client.query("SELECT * FROM bank_transactions ORDER BY date,id")).rows;
  for (const branch of ctx.branches) {
    const bank = banks.find(b => b.id === ctx.bank[branch.id].id), map = ctx.maps[branch.id];
    const tx = bankRows.filter(r => r.bank_account_id === bank.id);
    const subledger = money(tx.reduce((n, r) => n + Number(r.debit) - Number(r.credit), Number(bank.opening_balance)));
    const ledger = Number(byAccount.get(map.bankLedger).balance);
    check("Cash and Bank Ledgers: bank subledgers reconcile with GL",
      subledger === ledger && Number(bank.current_balance) === ledger, { branch: branch.name, subledger, ledger });
    check("Cash and Bank Ledgers: no negative funding balances",
      ledger >= 0 && tx.every(t => Number(t.balance) >= 0) && Number(byAccount.get(map.cashOnHand).balance) >= 0 &&
      Number(byAccount.get(map.pettyCash).balance) >= 0, branch.name);
  }
  const outputTax = money(events.reduce((n, e) => {
    if (e.source_type === "pos_order") return n + Number(e.source_payload.vat);
    if (e.source_type === "invoice") return n + Number(e.source_payload.vat);
    if (e.source_type === "sales_return") {
      const original = events.find(o => o.source_type === "pos_order" && o.source_id === e.source_payload.invoiceId);
      return n - Number(original.source_payload.vat);
    }
    return n;
  }, 0));
  const outputTaxLedger = money(ctx.branches.reduce((n, b) => n + Number(byAccount.get(ctx.maps[b.id].vatControl).balance), 0));
  check("VAT: output control equals source sales less original return tax", outputTax === outputTaxLedger,
    { outputTax, outputTaxLedger });
  const supplierInvoices = (await client.query("SELECT * FROM purchase_entries")).rows;
  const inputTax = money(supplierInvoices.reduce((n, i) => n + Number(i.total) - Number(i.quantity) * Number(i.unit_price), 0) +
    events.filter(e => e.source_type === "expense" && e.event_type === "approved").reduce((n, e) => n + Number(e.source_payload.vat), 0) +
    events.filter(e => e.source_type === "petty_cash").reduce((n, e) => n + Number(e.source_payload.vatAmount), 0));
  const inputTaxLedger = money(ctx.branches.reduce((n, b) => n + Number(byAccount.get(ctx.maps[b.id].vatInputControl).balance), 0));
  check("VAT: input control equals supplier invoices and expense tax", inputTax === inputTaxLedger, { inputTax, inputTaxLedger });
  const total = type => money(accounts.filter(a => a.type === type).reduce((n, a) => n + Number(a.balance), 0));
  const profit = money(total("Revenue") - total("Cost of Goods Sold") - total("Expenses") + total("Other Income") - total("Other Expenses"));
  const assets = total("Assets"), liabilities = total("Liabilities"), equity = total("Equity");
  check("Balance Sheet: assets equal liabilities plus equity and unclosed profit",
    money(assets - liabilities - equity - profit) === 0, { assets, liabilities, equity, profit });
  const overall = ctx.engine.summarizePnl(pnlRows);
  check("Profit and Loss reconciles with GL", overall.netProfit === profit, { overall, profit });
  const referenceRows = pnlRows.filter(r => r.date >= "2026-09-01" && r.date <= "2026-09-30");
  const referenceMonth = ctx.engine.summarizePnl(referenceRows);
  const branchProfit = ctx.branches.map(b => ({ branch: b.name,
    ...ctx.engine.summarizePnl(referenceRows.filter(r => r.branch === b.name)) }));
  check("Branch totals reconcile with consolidated P&L",
    money(branchProfit.reduce((n, b) => n + b.revenue, 0)) === referenceMonth.revenue &&
    money(branchProfit.reduce((n, b) => n + b.netProfit, 0)) === referenceMonth.netProfit);
  const periods = [...new Set(pnlRows.map(r => r.date.slice(0, 7)))].sort().map(month => ({
    month, ...ctx.engine.summarizePnl(pnlRows.filter(r => r.date.startsWith(month))),
  }));
  check("Daily, weekly, monthly and year-on-year comparison history",
    periods.length === 13 && pnlRows.some(r => r.date.startsWith("2025-10")) && pnlRows.some(r => r.date === "2026-10-27"));
  const columns = (await client.query(`SELECT table_name,column_name,data_type,is_nullable,column_default
    FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`)).rows;
  const { readFile } = await import("node:fs/promises");
  const original = JSON.parse(await readFile("generated-artifacts/demo-reset/schema.json", "utf8"));
  check("Existing database schema preserved", JSON.stringify(columns) === JSON.stringify(original.columns));
  return { checks, referenceMonth: { month: "2026-09", ...referenceMonth }, periods, branchProfit,
    inventoryReconciliation, trialBalance: { debits, credits, difference: money(debits - credits) },
    receivables: { documentBalance: arDocuments, ledgerBalance: arLedger },
    payables: payables.reconciliation, vat: { outputTax, inputTax },
    balanceSheet: { assets, liabilities, equity, unclosedProfit: profit, difference: money(assets - liabilities - equity - profit) },
    overallPnl: overall };
}
