import assert from "node:assert/strict";

export function milli(value) {
  const match = String(value).match(/^(-?)(\d+)(?:\.(\d{1,3}))?$/);
  assert(match, `Expected an exact three-decimal amount: ${value}`);
  const number = BigInt(match[2]) * 1000n + BigInt((match[3] || "").padEnd(3, "0"));
  return match[1] ? -number : number;
}

export function decimal(value) {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 1000n}.${String(absolute % 1000n).padStart(3, "0")}`;
}

export function journalMovement(journals, accounts) {
  const result = new Map();
  const debitTypes = ["Assets", "Expenses", "Cost of Goods Sold", "Other Expenses"];
  const creditTypes = ["Liabilities", "Equity", "Revenue", "Other Income"];
  for (const journal of journals) {
    assert.equal(journal.status, "Posted", "Only posted journals may affect balances");
    let debit = 0n, credit = 0n;
    for (const line of journal.lines) {
      const account = accounts.find(a => a.id === line.accountId);
      assert(account, `Missing journal account: ${line.accountId}`);
      assert([...debitTypes, ...creditTypes].includes(account.type), "Unknown account normal side");
      const dr = milli(line.debit ?? 0), cr = milli(line.credit ?? 0);
      assert(dr >= 0n && cr >= 0n && !(dr && cr), "Invalid journal line");
      debit += dr; credit += cr;
      const delta = debitTypes.includes(account.type) ? dr - cr : cr - dr;
      result.set(account.id, (result.get(account.id) || 0n) + delta);
    }
    assert.equal(debit, credit, `Unbalanced journal: ${journal.no}`);
  }
  return result;
}

export function references(value, keys, found = new Set()) {
  if (typeof value === "string") {
    if (keys.has(value)) found.add(value);
    if (/^\s*[\[{]/.test(value)) {
      try { references(JSON.parse(value), keys, found); } catch { /* Ordinary reference text. */ }
    }
    for (const token of value.split(/[\s"'{}\[\],:;=]+/)) if (keys.has(token)) found.add(token);
  } else if (Array.isArray(value)) {
    for (const item of value) references(item, keys, found);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) references(item, keys, found);
  }
  return found;
}
