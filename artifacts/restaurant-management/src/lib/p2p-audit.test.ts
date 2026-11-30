import { describe, expect, it } from "vitest";
import { invoicePaymentStatus, journalAudit, orderReceiptPosition, receiptCommitmentValue } from "../../../api-server/src/lib/p2p-audit";
import { assertUniquePaymentReference, assertUniqueSupplierInvoice } from "../../../api-server/src/lib/purchase-duplicate-controls";
import { buildLedger, buildP2PPositions } from "./procurement-utils";
import type { ProcurementActivity } from "@workspace/api-client-react";

const order = { id: "po", no: "PO-2026-003", total: 100, vendor_name: "Supplier", branch: "Hoora", status: "Approved" };
const lines = [{ item: "Rice", unit: "kg", qty: 100, unit_price: 1 }];
const receipt = { id: 4, no: "GRN-2026-004", po_ref: order.no, vendor: "Supplier", branch: "Hoora", status: "Posted",
  lines: [{ item: "Rice", unit: "kg", receivedQty: 50, unitCost: 1 }] };
const event = (journalLines: any[], status = "Posted") => ({
  status, journal_status: "Posted", journal_lines: journalLines, journal_no: "JV-2026-001", journal_id: "internal-journal",
});
const grn = journalAudit(event([{ accountId: "inventory", debit: 50, credit: 0 }, { accountId: "grni", debit: 0, credit: 50 }]), "grni", "ap");
const inv = journalAudit(event([{ accountId: "grni", debit: 50, credit: 0 }, { accountId: "ap", debit: 0, credit: 50 }]), "grni", "ap");
const payment = (amount: number) => journalAudit(event([{ accountId: "ap", debit: amount, credit: 0 }, { accountId: "bank", debit: 0, credit: amount }]), "grni", "ap");
const row = (kind: ProcurementActivity["kind"], id: string, values: Partial<ProcurementActivity> = {}): ProcurementActivity => ({
  id: `${kind}:${id}`, kind, reference: id, date: "2026-11-11", vendorId: "supplier", vendorName: "Supplier", branch: "Hoora",
  amount: 50, balanceImpact: 0, status: "Posted", sourcePath: "/procurement/orders", description: "", currency: "BHD",
  flowReference: order.no, ...values,
});

describe("P2P accounting projections", () => {
  it("keeps PO commitments separate from journals, VAT, invoices and payments", () => {
    expect(orderReceiptPosition(order, lines, [])).toEqual({ receivedAmount: 0, remainingCommitment: 100, receiptStatus: "Not Received" });
    expect(orderReceiptPosition(order, lines, [receipt])).toEqual({ receivedAmount: 50, remainingCommitment: 50, receiptStatus: "Partially Received" });
    expect(receiptCommitmentValue(order, lines, { ...receipt, lines: [{ ...receipt.lines[0], unitCost: 5 }] })).toBe(50);
    expect(orderReceiptPosition(order, lines, [{ ...receipt, status: "Draft" }]).remainingCommitment).toBe(100);
    expect(orderReceiptPosition(order, lines, [{ ...receipt, vendor: "Another Supplier" }]).remainingCommitment).toBe(100);
    expect(orderReceiptPosition(order, lines, [{ ...receipt, branch: "Riffa" }]).remainingCommitment).toBe(100);
  });
  it("marks full quantity received and preserves explicit closed/cancelled commitment treatment", () => {
    expect(orderReceiptPosition(order, lines, [receipt, { ...receipt, id: 5 }]).receiptStatus).toBe("Fully Received");
    expect(orderReceiptPosition({ ...order, status: "Closed" }, lines, [receipt]).remainingCommitment).toBe(0);
    expect(orderReceiptPosition({ ...order, status: "Cancelled" }, lines, []).remainingCommitment).toBe(0);
  });
  it("flags unmatched and ambiguous legacy receipt lines instead of fabricating values", () => {
    expect(orderReceiptPosition(order, [{ ...lines[0], unit: "bag" }], [receipt]).remainingCommitment).toBeNull();
    expect(orderReceiptPosition(order, [...lines, { ...lines[0], unit_price: 2 }], [receipt]).receiptStatus).toBe("Needs review");
  });
  it("uses original journal accounts and balanced posted journals only", () => {
    expect(grn).toMatchObject({ journalDebit: 50, journalCredit: 50, grniImpact: 50, postedApImpact: 0 });
    expect(inv).toMatchObject({ journalDebit: 50, journalCredit: 50, grniImpact: -50, postedApImpact: 50 });
    expect(payment(50)).toMatchObject({ journalDebit: 50, journalCredit: 50, grniImpact: 0, postedApImpact: -50 });
    expect(journalAudit(event([{ accountId: "grni", debit: 50, credit: 0 }]), "grni")).toMatchObject({ postingStatus: "Needs review", grniImpact: 0 });
    expect(journalAudit(event([{ accountId: "ap", credit: 50 }], "NeedsReview"), undefined, "ap").postedApImpact).toBe(0);
  });
  it("includes VAT in AP, not in GRNI or PO commitment", () => {
    expect(journalAudit(event([{ accountId: "grni", debit: 50 }, { accountId: "vat", debit: 5 }, { accountId: "ap", credit: 55 }]), "grni", "ap"))
      .toMatchObject({ grniImpact: -50, postedApImpact: 55, journalDebit: 55, journalCredit: 55 });
  });
  it("shows 100/0/0 → 50/50/0 → 50/0/50 → 50/0/0 on the same date, regardless of source query ordering", () => {
    const po = row("PurchaseOrder", "po", { commitmentImpact: 100 });
    const receiving = row("Receipt", "grn", { ...grn, commitmentImpact: -50 });
    const invoice = row("Invoice", "inv", { ...inv, balanceImpact: 50 });
    const paid = row("Payment", "paid", { ...payment(50), paymentImpact: 50, balanceImpact: -50 });
    const rows = [paid, invoice, receiving, po];
    const positions = buildP2PPositions(rows);
    expect(positions.get(po.id)).toEqual({ commitment: 100, grni: 0, ap: 0, paid: 0 });
    expect(positions.get(receiving.id)).toEqual({ commitment: 50, grni: 50, ap: 0, paid: 0 });
    expect(positions.get(invoice.id)).toEqual({ commitment: 50, grni: 0, ap: 50, paid: 0 });
    expect(positions.get(paid.id)).toEqual({ commitment: 50, grni: 0, ap: 0, paid: 50 });
    expect(buildLedger(rows, { from: "", to: "", supplier: "", branch: "" }).rows.map(r => r.kind))
      .toEqual(["PurchaseOrder", "Receipt", "Invoice", "Payment"]);
  });
  it("isolates orders and branches, supports partial payments and dated reversals", () => {
    const partial = row("Payment", "part", { ...payment(20), paymentImpact: 20, date: "2026-11-12" });
    const reversal = row("Payment", "rev", { ...journalAudit(event([{ accountId: "ap", credit: 20 }, { accountId: "bank", debit: 20 }]), "grni", "ap"),
      paymentImpact: -20, date: "2026-11-13" });
    const positions = buildP2PPositions([
      row("PurchaseOrder", "po", { commitmentImpact: 100 }),
      row("Receipt", "r", { ...grn, commitmentImpact: -50 }), row("Invoice", "i", inv), partial, reversal,
      row("Invoice", "other", { ...inv, flowReference: "PO-OTHER" }),
      row("Invoice", "branch", { ...inv, branch: "Riffa" }),
    ]);
    expect(positions.get(partial.id)).toMatchObject({ commitment: 50, grni: 0, ap: 30, paid: 20 });
    expect(positions.get(reversal.id)).toMatchObject({ commitment: 50, grni: 0, ap: 50, paid: 0 });
    expect(positions.get("Invoice:other")?.ap).toBe(50);
    expect(positions.get("Invoice:branch")?.ap).toBe(50);
  });
  it("does not call a posted invoice Paid without settlement", () => {
    const invoice = { status: "Received", total: 50 };
    expect(invoicePaymentStatus(invoice, 0, 0, true)).toBe("Posted");
    expect(invoicePaymentStatus(invoice, 20, 0, true)).toBe("Partially Paid");
    expect(invoicePaymentStatus(invoice, 50, 0, true)).toBe("Paid");
    expect(invoicePaymentStatus({ ...invoice, status: "Paid" }, 0, 0, true)).toBe("Posted");
    expect(invoicePaymentStatus(invoice, 0, 50, true)).toBe("Settled by credit");
    expect(invoicePaymentStatus(invoice, 50, 0, false)).toBe("Needs review");
  });
});

describe("P2P duplicate reference guards", () => {
  it("serializes normalized supplier invoice checks without blocking other suppliers", async () => {
    const calls: any[] = [];
    const client = { async query(sql: string, params: any[]) { calls.push([sql, params]); return { rows: sql.startsWith("SELECT no")
      && params[0] === "supplier" && params[1] === "inv 01" ? [{ no: "PUR-0004" }] : [] }; } };
    await expect(assertUniqueSupplierInvoice(client, " Supplier ", "INV   01")).rejects.toThrow("PUR-0004");
    expect(calls[0][0]).toContain("pg_advisory_xact_lock");
    await expect(assertUniqueSupplierInvoice(client, "Other supplier", "INV 01")).resolves.toBeUndefined();
  });
  it("blocks a repeated bank reference and excludes the payment being edited", async () => {
    const client = { async query(sql: string, params: any[]) { return { rows: sql.startsWith("SELECT id,no")
      && params[1] !== "existing" ? [{ id: "existing", no: "VP-2026-003", method: "Bank Transfer", bank: "bank", vendor_name: "Supplier" }] : [] }; } };
    const payment = { reference: " TRF-01 ", method: "Bank Transfer", bank: "bank", vendorName: "Supplier", status: "Completed" };
    await expect(assertUniquePaymentReference(client, payment)).rejects.toThrow("VP-2026-003");
    await expect(assertUniquePaymentReference(client, payment, "existing")).resolves.toBeUndefined();
    await expect(assertUniquePaymentReference(client, { ...payment, bank: "other" })).resolves.toBeUndefined();
  });
});
