/** Read-only P2P projections. No journals or historical document statuses are rewritten here. */
const key = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const amount = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const linesOf = (value: any): any[] => {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return Array.isArray(parsed) ? parsed : [];
};

/** Commitments use PO prices, not GRN cost, invoice VAT, supplier credits or payments. */
export function receiptCommitmentValue(order: any, orderLines: any[], receipt: any) {
  if (![String(order.id), String(order.no)].includes(String(receipt.po_ref ?? receipt.poRef))
      || key(order.vendor_name ?? order.vendorName) !== key(receipt.vendor)
      || order.branch !== receipt.branch) return 0;
  let value = 0;
  for (const line of linesOf(receipt.lines)) {
    const matches = orderLines.filter(l => key(l.item) === key(line.item) && key(l.unit) === key(line.unit));
    const prices = new Set(matches.map(l => Number(l.unit_price ?? l.unitPrice)));
    // Ambiguous legacy prices must not be silently averaged.
    if (Number(line.receivedQty ?? line.received_qty ?? 0) > 0 && (matches.length === 0 || prices.size !== 1)) return null;
    value += Number(line.receivedQty ?? line.received_qty ?? 0) * Number(matches[0]?.unit_price ?? matches[0]?.unitPrice ?? 0);
  }
  return amount(value);
}

export function orderReceiptPosition(order: any, orderLines: any[], receipts: any[]) {
  const posted = receipts.filter(r => r.status === "Posted"
    && [String(order.id), String(order.no)].includes(String(r.po_ref ?? r.poRef))
    && key(order.vendor_name ?? order.vendorName) === key(r.vendor) && order.branch === r.branch);
  const values = posted.map(r => receiptCommitmentValue(order, orderLines, r));
  const ambiguous = values.some(v => v === null);
  const receivedAmount = ambiguous ? null : amount(values.reduce<number>((sum, v) => sum + (v ?? 0), 0));
  const total = Number(order.total);
  const remainingCommitment = receivedAmount === null ? null
    : ["Cancelled", "Closed"].includes(order.status) ? 0 : amount(Math.max(0, total - receivedAmount));
  // Quantity, rather than money, determines fully received (including zero-price PO lines).
  const received = new Map<string, number>();
  for (const r of posted) for (const l of linesOf(r.lines)) {
    const k = `${key(l.item)}|${key(l.unit)}`;
    received.set(k, (received.get(k) ?? 0) + Number(l.receivedQty ?? l.received_qty ?? 0));
  }
  const ordered = new Map<string, number>();
  for (const l of orderLines) {
    const k = `${key(l.item)}|${key(l.unit)}`;
    ordered.set(k, (ordered.get(k) ?? 0) + Number(l.qty));
  }
  const complete = ordered.size > 0 && [...ordered].every(([k, qty]) => (received.get(k) ?? 0) >= qty - 0.0005);
  return {
    receivedAmount, remainingCommitment,
    receiptStatus: ambiguous ? "Needs review" : complete ? "Fully Received"
      : posted.length ? "Partially Received" : "Not Received",
  };
}

export function invoicePaymentStatus(invoice: any, paid: number, credit: number, posted: boolean) {
  if (!["Received", "Paid"].includes(invoice.status)) return invoice.status;
  if (!posted) return "Needs review";
  if (amount(paid + credit) >= Number(invoice.total)) return paid > 0 ? "Paid" : "Settled by credit";
  return paid > 0 ? "Partially Paid" : credit > 0 ? "Partially Credited" : "Posted";
}

/** Accounts are taken from the original posted journals, never today's mappings. */
export function journalAudit(event: any, grniAccount?: string, apAccount?: string) {
  const posted = event?.status === "Posted" && event?.journal_status === "Posted";
  const lines = posted ? linesOf(event.journal_lines) : [];
  const sum = (field: string) => amount(lines.reduce((n, l) => n + Number(l[field] ?? 0), 0));
  const impact = (account?: string) => account
    ? amount(lines.filter(l => String(l.accountId) === account)
      .reduce((n, l) => n + Number(l.credit ?? 0) - Number(l.debit ?? 0), 0)) : 0;
  const debit = sum("debit"), credit = sum("credit");
  const balanced = posted && Math.abs(debit - credit) < 0.0005 && debit > 0;
  return {
    postingStatus: balanced ? "Posted" : event ? "Needs review" : "Not posted",
    postingReason: balanced ? "" : String(event?.reason || (posted ? "Journal debits and credits do not balance" : "")),
    journalId: String(event?.journal_id ?? ""), journalNo: String(event?.journal_no ?? ""),
    journalDebit: balanced ? debit : 0, journalCredit: balanced ? credit : 0,
    postedApImpact: balanced ? impact(apAccount) : 0,
    grniImpact: balanced ? impact(grniAccount) : 0,
    postedBy: String(event?.created_by ?? ""),
  };
}

export function originalControlAccount(event: any, side: "debit" | "credit") {
  if (event?.status !== "Posted" || event?.journal_status !== "Posted") return undefined;
  const matches = linesOf(event.journal_lines).filter(l => Number(l[side]) > 0);
  return matches.length === 1 ? String(matches[0].accountId) : undefined;
}

/** Called only in the same transaction that successfully posts new stock and GRNI. */
export async function updateOrderReceiptStatus(client: any, receipt: any) {
  if (!receipt.po_ref) return;
  const order = (await client.query("SELECT * FROM purchase_orders WHERE id=$1 OR no=$1 FOR UPDATE", [receipt.po_ref])).rows[0];
  if (!order || !["Approved", "Sent", "Partially", "Received"].includes(order.status)) return;
  const orderLines = (await client.query("SELECT * FROM purchase_order_lines WHERE po_id=$1", [order.id])).rows;
  const receipts = (await client.query(
    "SELECT * FROM goods_receiving WHERE (po_ref=$1 OR po_ref=$2) AND status='Posted' AND id<>$3",
    [order.id, order.no, receipt.id],
  )).rows;
  const position = orderReceiptPosition(order, orderLines, [...receipts, { ...receipt, status: "Posted" }]);
  if (position.receiptStatus === "Needs review") throw Object.assign(
    new Error("The PO receipt quantities or prices need review before posting."), { statusCode: 409 });
  await client.query("UPDATE purchase_orders SET status=$1 WHERE id=$2",
    [position.receiptStatus === "Fully Received" ? "Received" : "Partially", order.id]);
}
